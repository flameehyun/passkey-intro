import { Hono } from 'hono';
import { generateRegistrationOptions, verifyRegistrationResponse } from '@simplewebauthn/server';
import type { AppEnv } from '../types';
import { storeChallenge, consumeChallenge } from '../lib/challenge';
import { createSession, readSession, recentlyVerified } from '../middleware/session';
import {
  fail, cleanName, challengeFromResponse, randomB64url, isoNow,
  storageLabel, toBuffer, fromBuffer,
} from '../lib/util';
import { deviceLabel, logEvent, recordEvent } from '../lib/activity';

/**
 * 등록 흐름 (카드 2)
 * 1) POST /api/register/options : 서버가 일회용 챌린지를 만들어 보관하고 등록 옵션을 보낸다
 *    - 로그인 상태면 "패스키 추가", 아니면 "새 계정 가입"(가입이 열려 있을 때만)
 * 2) 브라우저가 인증기에 키 쌍 생성을 요청한다. 개인키는 인증기 안에 남는다
 * 3) POST /api/register/verify : 챌린지를 지우면서 꺼내 응답을 검증하고, 공개키만 저장한다
 */
const register = new Hono<AppEnv>();

register.post('/options', async (c) => {
  const env = c.env;
  const body = await c.req.json().catch(() => ({} as any));
  const session = await readSession(c);

  if (session) {
    // 패스키 추가는 한 번 더 확인(지문·얼굴) 뒤 5분 안에만 된다
    if (!recentlyVerified(session)) return fail(c, 401, 'reauth_required');
    // 패스키 추가: 이미 등록된 패스키는 excludeCredentials로 알려 같은 인증기 중복 등록을 막는다
    const user = await env.DB
      .prepare('SELECT id, webauthn_user_id, display_name FROM users WHERE id = ?')
      .bind(session.id).first<{ id: string; webauthn_user_id: string; display_name: string }>();
    if (!user) return fail(c, 401, 'unauthenticated');
    const creds = await env.DB
      .prepare('SELECT id, transports FROM credentials WHERE user_id = ?')
      .bind(user.id).all<{ id: string; transports: string | null }>();

    const options = await generateRegistrationOptions({
      rpName: env.RP_NAME,
      rpID: env.RP_ID,
      userName: user.display_name,
      userDisplayName: user.display_name,
      userID: toBuffer(user.webauthn_user_id),
      attestationType: 'none',
      excludeCredentials: creds.results.map((r) => ({ id: r.id, transports: JSON.parse(r.transports || '[]') })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    await storeChallenge(env.DB, {
      challenge: options.challenge, type: 'register', user_id: user.id,
      new_user_id: null, webauthn_user_id: null, display_name: null,
      label: cleanName(body.label, 30) || null,
    });
    return c.json(options);
  }

  // 새 계정 가입
  if (env.REGISTRATION_OPEN !== 'true') return fail(c, 403, 'registration_closed');
  const displayName = cleanName(body.displayName, 20);
  if (!displayName) return fail(c, 400, 'invalid_display_name');
  const taken = await env.DB.prepare('SELECT 1 FROM users WHERE display_name = ?').bind(displayName).first();
  if (taken) return fail(c, 409, 'display_name_taken');

  const webauthnUserId = randomB64url(16);
  const options = await generateRegistrationOptions({
    rpName: env.RP_NAME,
    rpID: env.RP_ID,
    userName: displayName,
    userDisplayName: displayName,
    userID: toBuffer(webauthnUserId),
    attestationType: 'none',
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  await storeChallenge(env.DB, {
    challenge: options.challenge, type: 'register', user_id: null,
    new_user_id: crypto.randomUUID(), webauthn_user_id: webauthnUserId,
    display_name: displayName, label: cleanName(body.label, 30) || null,
  });
  return c.json(options);
});

register.post('/verify', async (c) => {
  const env = c.env;
  const body = await c.req.json().catch(() => null);
  const response = body?.response;
  const challenge = challengeFromResponse(response);
  if (!challenge) return fail(c, 400, 'bad_request');

  // 검증보다 먼저 챌린지를 지운다: 재사용 불가
  const row = await consumeChallenge(env.DB, challenge, 'register');
  if (!row) return fail(c, 400, 'challenge_not_found');

  // 패스키 추가용 챌린지는 그 계정으로 로그인한 상태에서만 쓸 수 있다
  const session = await readSession(c);
  if (row.user_id && session?.id !== row.user_id) return fail(c, 403, 'forbidden');

  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: row.challenge,
      expectedOrigin: env.ORIGIN,
      expectedRPID: env.RP_ID,
      requireUserVerification: true,
    });
  } catch {
    if (row.user_id) await logEvent(env.DB, { userId: row.user_id, kind: 'add_passkey', ok: false, reason: 'verification_failed', label: row.label, device: deviceLabel(c.req.header('User-Agent')) });
    return fail(c, 400, 'verification_failed');
  }
  if (!verification.verified || !verification.registrationInfo) return fail(c, 400, 'verification_failed');

  const { credential, aaguid, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
  const exists = await env.DB.prepare('SELECT 1 FROM credentials WHERE id = ?').bind(credential.id).first();
  if (exists) return fail(c, 409, 'already_registered');

  const userId = row.user_id ?? row.new_user_id!;
  const where = storageLabel(aaguid, credentialDeviceType, credentialBackedUp);
  const label = row.label || where;
  const t = isoNow();

  const stmts = [];
  if (!row.user_id) {
    stmts.push(env.DB
      .prepare('INSERT INTO users (id, webauthn_user_id, display_name, created_at) VALUES (?, ?, ?, ?)')
      .bind(userId, row.webauthn_user_id, row.display_name, t));
  }
  // 저장하는 것: 자격 증명 ID, 공개키, 서명 횟수, 전송 방식, AAGUID, 동기화 여부, 이름. 개인키는 없다 (T08-C21~C23)
  stmts.push(env.DB
    .prepare(
      `INSERT INTO credentials (id, user_id, public_key, counter, transports, aaguid, device_type, backed_up, label, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      credential.id, userId, fromBuffer(credential.publicKey), credential.counter,
      JSON.stringify(credential.transports ?? []), aaguid, credentialDeviceType,
      credentialBackedUp ? 1 : 0, label, t,
    ));
  stmts.push(...recordEvent(env.DB, {
    userId, kind: row.user_id ? 'add_passkey' : 'register', ok: true,
    credentialId: credential.id, label, device: deviceLabel(c.req.header('User-Agent')),
  }));
  await env.DB.batch(stmts);

  if (!row.user_id) await createSession(c, userId, credential.id);
  return c.json({
    ok: true,
    user: { id: userId, displayName: row.display_name ?? session?.displayName },
    passkey: { id: credential.id, label, where },
  });
});

export default register;
