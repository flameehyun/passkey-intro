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
/** 아무 요청 없이 이만큼 지나면 세션을 끝낸다 (자리 비움 자동 잠금) */
export const IDLE_TIMEOUT_MS = 15 * 60 * 1000;
/** 중요한 작업은 지문·얼굴 확인 뒤 이 시간 안에만 허락한다 (한 번 더 확인) */
export const STEP_UP_MS = 5 * 60 * 1000;
/** 연장해도 세션은 처음 연 때부터 8시간을 넘지 못한다 */
export const SESSION_MAX_MS = 8 * 60 * 60 * 1000;
const cookieOptions = {
  prefix: 'host' as const, // __Host- : Secure, Path=/, Domain 없음이 강제됨
  httpOnly: true,          // 스크립트에서 읽을 수 없음
  secure: true,
  sameSite: 'Strict' as const, // 다른 사이트에서 보낸 요청에는 실리지 않음
  path: '/',
};

/** 로그인(또는 가입)할 때 새 세션을 연다. 어떤 패스키로 열었는지도 함께 남긴다 */
export async function createSession(c: Context<AppEnv>, userId: string, credentialId: string): Promise<void> {
  const token = randomB64url(32);
  const t = now();
  await c.env.DB.batch([
    // 끝난 세션은 새로 열 때마다 정리한다
    c.env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(t),
    c.env.DB
      .prepare('INSERT INTO sessions (id_hash, user_id, credential_id, device, created_at, last_seen_at, verified_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(await sha256Hex(token), userId, credentialId, deviceLabel(c.req.header('User-Agent')), t, t, t, t + SESSION_TTL_MS),
  ]);
  setCookie(c, COOKIE, token, { ...cookieOptions, maxAge: SESSION_TTL_MS / 1000 });
}

export async function readSession(c: Context<AppEnv>): Promise<SessionUser | null> {
  const token = getCookie(c, COOKIE, 'host');
  if (!token) return null;
  const idHash = await sha256Hex(token);
  const row = await c.env.DB
    .prepare(
      `SELECT u.id AS id, u.display_name AS displayName, s.expires_at AS sessionExpiresAt,
              s.credential_id AS credentialId, s.last_seen_at AS lastSeenAt,
              s.created_at AS createdAt, s.verified_at AS verifiedAt
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.id_hash = ? AND s.expires_at > ?`,
    )
    .bind(idHash, now())
    .first<Omit<SessionUser, 'idHash'>>();
  if (!row) return null;
  // 자리 비움: 마지막 요청 뒤 15분이 지났으면 세션을 지우고 로그인 안 된 것으로 본다
  if (row.lastSeenAt && now() - row.lastSeenAt > IDLE_TIMEOUT_MS) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(idHash).run();
    return null;
  }
  return { ...row, idHash };
}

/** 한 번 더 확인이 아직 유효한지 (로그인 또는 재인증 뒤 5분 안) */
export function recentlyVerified(u: SessionUser): boolean {
  return now() - (u.verifiedAt ?? u.createdAt) <= STEP_UP_MS;
}

/** 패스키 추가·삭제, 기기 로그아웃, 세션 연장 앞에 붙는다. 확인한 지 5분이 지났으면 401 reauth_required */
export const requireRecentAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!recentlyVerified(c.get('user'))) return fail(c, 401, 'reauth_required');
  await next();
};

/** 세션 연장: 지금부터 2시간. 단, 처음 연 때부터 8시간을 넘지 않는다. 쿠키 만료도 같이 맞춘다 */
export async function extendSession(c: Context<AppEnv>, u: SessionUser): Promise<number> {
  const until = Math.min(now() + SESSION_TTL_MS, u.createdAt + SESSION_MAX_MS);
  await c.env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE id_hash = ?').bind(until, u.idHash).run();
  const token = getCookie(c, COOKIE, 'host');
  if (token) setCookie(c, COOKIE, token, { ...cookieOptions, maxAge: Math.max(0, Math.floor((until - now()) / 1000)) });
  return until;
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
  // 마지막으로 쓴 시각: 1분에 한 번만 갱신 (요청마다 쓰지 않도록). 자리 비움 판단에 쓴다
  if (!user.lastSeenAt || now() - user.lastSeenAt > 60 * 1000) {
    await c.env.DB.prepare('UPDATE sessions SET last_seen_at = ? WHERE id_hash = ?').bind(now(), user.idHash).run();
  }
  c.set('user', user);
  await next();
};
