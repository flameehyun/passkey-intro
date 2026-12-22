import { Hono } from 'hono';
import { generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import type { AppEnv } from '../types';
import { storeChallenge, consumeChallenge } from '../lib/challenge';
import { requireSession, requireRecentAuth, extendSession } from '../middleware/session';
import { fail, challengeFromResponse, isoNow, now, toBuffer } from '../lib/util';
import { deviceLabel, logEvent, recordEvent } from '../lib/activity';

/**
 * 한 번 더 확인 (재인증, step-up)
 * 로그인해 있어도 패스키 추가·삭제, 기기 로그아웃, 세션 연장은 지문·얼굴 확인 뒤 5분 안에만 된다.
 * 자리를 비운 사이 누가 열린 화면으로 패스키를 지우거나 늘리는 것을 막기 위해서다.
 *
 * 1) POST /api/reauth/options : 이 계정의 패스키만 고를 수 있게(allowCredentials) 새 챌린지를 만든다.
 *    챌린지에는 이 사용자와 이 세션을 함께 적어 둔다.
 * 2) POST /api/reauth/verify  : 챌린지를 지우면서 꺼내고, 같은 세션·같은 계정의 패스키 서명인지 확인한 뒤
 *    세션의 verified_at 만 지금으로 바꾼다. 새 세션은 열지 않는다.
 * 다른 계정의 패스키로 서명하면 403 (계정이 섞이지 않게).
 */
const reauth = new Hono<AppEnv>();
reauth.use('*', requireSession);

reauth.post('/options', async (c) => {
  const me = c.get('user');
  const creds = await c.env.DB.prepare('SELECT id, transports FROM credentials WHERE user_id = ?')
    .bind(me.id).all<{ id: string; transports: string | null }>();
  const options = await generateAuthenticationOptions({
    rpID: c.env.RP_ID,
    userVerification: 'required',
    allowCredentials: creds.results.map((r) => ({ id: r.id, transports: JSON.parse(r.transports || '[]') })),
  });
  await storeChallenge(c.env.DB, {
    challenge: options.challenge, type: 'reauth', user_id: me.id,
    // label 칸에 세션 식별 값을 적어, 다른 세션(다른 기기)에서 쓰지 못하게 한다
    new_user_id: null, webauthn_user_id: null, display_name: null, label: me.idHash,
  });
  return c.json(options);
});

type CredRow = { id: string; user_id: string; public_key: string; counter: number; transports: string | null; label: string };

reauth.post('/verify', async (c) => {
  const env = c.env;
  const me = c.get('user');
  const body = await c.req.json().catch(() => null);
  const response = body?.response;
  const challenge = challengeFromResponse(response);
  if (!challenge || typeof response?.id !== 'string') return fail(c, 400, 'bad_request');
  const device = deviceLabel(c.req.header('User-Agent'));

  // 챌린지를 먼저 지운다: 같은 응답을 다시 보내도 통과하지 못한다
  const row = await consumeChallenge(env.DB, challenge, 'reauth');
  if (!row || row.user_id !== me.id || row.label !== me.idHash) return fail(c, 400, 'challenge_not_found');

  const cred = await env.DB
    .prepare('SELECT id, user_id, public_key, counter, transports, label FROM credentials WHERE id = ?')
    .bind(response.id).first<CredRow>();
  if (!cred) return fail(c, 400, 'unknown_credential');
  if (cred.user_id !== me.id) {
    // 다른 계정의 패스키: 이 계정 기록에 남기고 거절
    await logEvent(env.DB, { userId: me.id, kind: 'reauth', ok: false, reason: 'wrong_account', device });
    return fail(c, 403, 'wrong_account');
  }

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: row.challenge,
      expectedOrigin: env.ORIGIN,
      expectedRPID: env.RP_ID,
      credential: { id: cred.id, publicKey: toBuffer(cred.public_key), counter: cred.counter, transports: JSON.parse(cred.transports || '[]') },
      requireUserVerification: true,
    });
  } catch {
    verification = null;
  }
  if (!verification?.verified) {
    await logEvent(env.DB, { userId: me.id, kind: 'reauth', ok: false, reason: 'verification_failed', credentialId: cred.id, label: cred.label, device });
    return fail(c, 400, 'verification_failed');
  }

  const t = now();
  await env.DB.batch([
    env.DB.prepare('UPDATE credentials SET counter = ?, last_used_at = ? WHERE id = ?').bind(verification.authenticationInfo.newCounter, isoNow(), cred.id),
    env.DB.prepare('UPDATE sessions SET verified_at = ? WHERE id_hash = ? AND user_id = ?').bind(t, me.idHash, me.id),
    ...recordEvent(env.DB, { userId: me.id, kind: 'reauth', ok: true, credentialId: cred.id, label: cred.label, device }),
  ]);
  return c.json({ ok: true, verifiedAt: t });
});

/** 세션 연장 (한 번 더 확인 필요). 지금부터 2시간, 처음 연 때부터 최대 8시간 */
reauth.post('/extend', requireRecentAuth, async (c) => {
  const me = c.get('user');
  const until = await extendSession(c, me);
  await logEvent(c.env.DB, { userId: me.id, kind: 'extend_session', ok: true, device: deviceLabel(c.req.header('User-Agent')) });
  return c.json({ ok: true, sessionExpiresAt: until });
});

export default reauth;
