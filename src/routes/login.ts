import { Hono } from 'hono';
import { generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import type { AppEnv } from '../types';
import { storeChallenge, consumeChallenge } from '../lib/challenge';
import { createSession } from '../middleware/session';
import { fail, challengeFromResponse, isoNow, toBuffer } from '../lib/util';
import { deviceLabel, logEvent, recordEvent } from '../lib/activity';

/**
 * 로그인 흐름 (카드 3)
 * 1) POST /api/login/options : 매번 새 챌린지를 만들어 보관한다 (T08-C27)
 * 2) 인증기가 개인키로 챌린지에 서명한다
 * 3) POST /api/login/verify : 챌린지를 지우면서 꺼내고, 저장된 공개키로 서명을 확인한 뒤에만 세션을 연다 (T08-C29)
 */
const login = new Hono<AppEnv>();

login.post('/options', async (c) => {
  const options = await generateAuthenticationOptions({
    rpID: c.env.RP_ID,
    userVerification: 'required',
    // allowCredentials를 비워 두면 기기에 저장된 이 사이트의 패스키 중에서 고르게 된다
  });
  await storeChallenge(c.env.DB, {
    challenge: options.challenge, type: 'login', user_id: null,
    new_user_id: null, webauthn_user_id: null, display_name: null, label: null,
  });
  return c.json(options);
});

type CredRow = { id: string; user_id: string; public_key: string; counter: number; transports: string | null; label: string };

login.post('/verify', async (c) => {
  const env = c.env;
  const body = await c.req.json().catch(() => null);
  const response = body?.response;
  const challenge = challengeFromResponse(response);
  if (!challenge || typeof response?.id !== 'string') return fail(c, 400, 'bad_request');

  // 1. 챌린지를 먼저 지운다. 같은 응답을 다시 보내면 여기서 거절된다 (T08-C31)
  const row = await consumeChallenge(env.DB, challenge, 'login');
  const cred = await env.DB
    .prepare('SELECT id, user_id, public_key, counter, transports, label FROM credentials WHERE id = ?')
    .bind(response.id).first<CredRow>();
  const device = deviceLabel(c.req.header('User-Agent'));
  const failed = async (code: string) => {
    // 등록된 패스키로 시도했다가 거절된 것은 그 계정의 보안 기록에 남긴다
    if (cred) await logEvent(env.DB, { userId: cred.user_id, kind: 'login', ok: false, reason: code, credentialId: cred.id, label: cred.label, device });
    return fail(c, 400, code);
  };
  if (!row) return failed('challenge_not_found');

  // 2. 이 자격 증명 ID로 저장된 공개키를 찾는다. 지운 패스키는 여기서 거절된다 (T08-C45)
  if (!cred) return fail(c, 400, 'unknown_credential');

  // 3. 저장된 공개키로 서명을 검증한다. 결과가 verified일 때만 통과 (T08-C29, C30)
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: row.challenge,
      expectedOrigin: env.ORIGIN,
      expectedRPID: env.RP_ID,
      credential: {
        id: cred.id,
        publicKey: toBuffer(cred.public_key),
        counter: cred.counter,
        transports: JSON.parse(cred.transports || '[]'),
      },
      requireUserVerification: true,
    });
  } catch {
    return failed('verification_failed');
  }
  if (!verification.verified) return failed('verification_failed');

  await env.DB.batch([
    env.DB.prepare('UPDATE credentials SET counter = ?, last_used_at = ? WHERE id = ?')
      .bind(verification.authenticationInfo.newCounter, isoNow(), cred.id),
    ...recordEvent(env.DB, { userId: cred.user_id, kind: 'login', ok: true, credentialId: cred.id, label: cred.label, device }),
  ]);

  const user = await env.DB
    .prepare('SELECT id, display_name AS displayName FROM users WHERE id = ?')
    .bind(cred.user_id).first<{ id: string; displayName: string }>();
  if (!user) return fail(c, 400, 'unknown_credential');

  await createSession(c, user.id, cred.id);
  return c.json({ ok: true, user });
});

export default login;
