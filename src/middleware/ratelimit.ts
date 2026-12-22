import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../types';
import { now, sha256Hex } from '../lib/util';

/**
 * 인증 요청 횟수 제한 (보안 보강)
 * 로그인하지 않아도 부를 수 있는 /api/register/*, /api/login/* 는
 * 누군가 계속 부르면 챌린지 행이 끝없이 쌓이고, 서명 검증을 무한히 시도할 수 있다.
 * 그래서 IP 하나당 1분에 AUTH_RATE_LIMIT번(기본 30)까지만 받고, 넘으면 429로 거절한다.
 */
export const DEFAULT_RATE_LIMIT = 30;

export const rateLimitAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const ip = c.req.header('CF-Connecting-IP') || 'local';
  const key = 'auth:' + (await sha256Hex('rl:' + ip)).slice(0, 32);
  const win = Math.floor(now() / 60000);

  const row = await c.env.DB
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN window_start = excluded.window_start THEN count + 1 ELSE 1 END,
         window_start = excluded.window_start
       RETURNING count`,
    )
    .bind(key, win)
    .first<{ count: number }>();

  const limit = Number(c.env.AUTH_RATE_LIMIT) || DEFAULT_RATE_LIMIT;
  if ((row?.count ?? 0) > limit) {
    c.header('Retry-After', String(60 - Math.floor((now() % 60000) / 1000)));
    return c.json({ error: 'rate_limited' }, 429);
  }
  await next();
};

/** 지난 창의 기록은 필요 없으므로 가끔 정리한다 */
export async function cleanupRateLimits(db: D1Database): Promise<void> {
  await db.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(Math.floor(now() / 60000) - 1).run();
}
