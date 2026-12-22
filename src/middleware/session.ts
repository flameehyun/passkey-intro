import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { AppEnv, SessionUser } from '../types';
import { now, randomB64url, sha256Hex, fail } from '../lib/util';
import { deviceLabel } from '../lib/activity';

/**
 * 로그인 뒤 사용자 식별: 서버 세션 방식 (T08-C32).
 * - 쿠키에는 32바이트 난수만 담고, DB에는 그 값의 SHA-256 해시만 저장한다.
 * - 로그아웃하면 DB 행을 지우므로, 같은 쿠키로 다시 요청하면 401이 된다 (T08-C33).
 */
export const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2시간
const COOKIE = 'sid'; // 실제 이름은 __Host-sid (prefix: 'host')

/** 로그인(또는 가입)할 때 새 세션을 연다. 어떤 패스키로 열었는지도 함께 남긴다 */
export async function createSession(c: Context<AppEnv>, userId: string, credentialId: string): Promise<void> {
  const token = randomB64url(32);
  const t = now();
  await c.env.DB.batch([
    // 끝난 세션은 새로 열 때마다 정리한다
    c.env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(t),
    c.env.DB
      .prepare('INSERT INTO sessions (id_hash, user_id, credential_id, device, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(await sha256Hex(token), userId, credentialId, deviceLabel(c.req.header('User-Agent')), t, t, t + SESSION_TTL_MS),
  ]);
  setCookie(c, COOKIE, token, {
    prefix: 'host',          // __Host- : Secure, Path=/, Domain 없음이 강제됨
    httpOnly: true,          // 스크립트에서 읽을 수 없음
    secure: true,
    sameSite: 'Strict',      // 다른 사이트에서 보낸 요청에는 실리지 않음
    path: '/',
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export async function readSession(c: Context<AppEnv>): Promise<SessionUser | null> {
  const token = getCookie(c, COOKIE, 'host');
  if (!token) return null;
  const idHash = await sha256Hex(token);
  const row = await c.env.DB
    .prepare(
      `SELECT u.id AS id, u.display_name AS displayName, s.expires_at AS sessionExpiresAt,
              s.credential_id AS credentialId, s.last_seen_at AS lastSeenAt
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.id_hash = ? AND s.expires_at > ?`,
    )
    .bind(idHash, now())
    .first<Omit<SessionUser, 'idHash'>>();
  return row ? { ...row, idHash } : null;
}

export async function destroySession(c: Context<AppEnv>): Promise<void> {
  const token = getCookie(c, COOKIE, 'host');
  if (token) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(await sha256Hex(token)).run();
  }
  deleteCookie(c, COOKIE, { prefix: 'host', path: '/', secure: true });
}

/** 비공개 API 앞에 붙는 문지기: 세션이 없거나 끝났으면 401 (T08-C16, C17) */
export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = await readSession(c);
  if (!user) return fail(c, 401, 'unauthenticated');
  // 마지막으로 쓴 시각: 5분에 한 번만 갱신 (요청마다 쓰지 않도록)
  if (!user.lastSeenAt || now() - user.lastSeenAt > 5 * 60 * 1000) {
    await c.env.DB.prepare('UPDATE sessions SET last_seen_at = ? WHERE id_hash = ?').bind(now(), user.idHash).run();
  }
  c.set('user', user);
  await next();
};
