import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { requireSession, requireRecentAuth } from '../middleware/session';
import { fail, now } from '../lib/util';
import { deviceLabel, recordEvent } from '../lib/activity';

/**
 * 로그인한 기기 관리와 보안 기록 (업그레이드)
 * - GET    /api/sessions               내 계정으로 로그인된 기기 목록
 * - DELETE /api/sessions/:id           기기 하나 로그아웃 (지금 기기는 /api/logout 사용)
 * - POST   /api/sessions/revoke-others 지금 기기 말고 모두 로그아웃
 * - GET    /api/activity               최근 보안 기록 20건
 * 세션 ID로는 쿠키 값이 아니라 "쿠키 값 해시의 앞 16글자"를 쓴다. 이것으로는 쿠키를 되살릴 수 없다.
 */
const sessions = new Hono<AppEnv>();
// 이 라우터는 /api 아래에 붙으므로, 문지기를 '*'가 아니라 경로마다 붙인다

const publicId = (idHash: string) => idHash.slice(0, 16);

sessions.get('/sessions', requireSession, async (c) => {
  const me = c.get('user');
  const rows = await c.env.DB
    .prepare(
      `SELECT s.id_hash, s.device, s.created_at, s.last_seen_at, s.expires_at, k.label AS passkey
         FROM sessions s LEFT JOIN credentials k ON k.id = s.credential_id
        WHERE s.user_id = ? AND s.expires_at > ?
        ORDER BY (s.id_hash = ?) DESC, s.last_seen_at DESC`,
    )
    .bind(me.id, now(), me.idHash)
    .all<{ id_hash: string; device: string | null; created_at: number; last_seen_at: number | null; expires_at: number; passkey: string | null }>();
  return c.json({
    count: rows.results.length,
    sessions: rows.results.map((r) => ({
      id: publicId(r.id_hash),
      device: r.device || '알 수 없는 기기',
      passkey: r.passkey || '(지운 패스키)',
      createdAt: r.created_at,
      lastSeenAt: r.last_seen_at ?? r.created_at,
      expiresAt: r.expires_at,
      current: r.id_hash === me.idHash,
    })),
  });
});

sessions.delete('/sessions/:id', requireSession, requireRecentAuth, async (c) => {
  const me = c.get('user');
  const id = c.req.param('id');
  if (!/^[0-9a-f]{16}$/.test(id)) return fail(c, 400, 'bad_request');
  if (publicId(me.idHash) === id) return fail(c, 409, 'current_session');
  // user_id 조건이 있어서 남의 세션은 지울 수 없다 (없는 것과 똑같이 404)
  const res = await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND substr(id_hash, 1, 16) = ?').bind(me.id, id).run();
  if (!res.meta.changes) return fail(c, 404, 'not_found');
  await c.env.DB.batch(recordEvent(c.env.DB, { userId: me.id, kind: 'end_session', ok: true, label: '기기 하나 로그아웃', device: deviceLabel(c.req.header('User-Agent')) }));
  return c.json({ ok: true });
});

sessions.post('/sessions/revoke-others', requireSession, requireRecentAuth, async (c) => {
  const me = c.get('user');
  const res = await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id_hash != ?').bind(me.id, me.idHash),
    ...recordEvent(c.env.DB, { userId: me.id, kind: 'end_session', ok: true, label: '다른 기기 모두 로그아웃', device: deviceLabel(c.req.header('User-Agent')) }),
  ]);
  return c.json({ ok: true, ended: res[0].meta.changes ?? 0 });
});

sessions.get('/activity', requireSession, async (c) => {
  const me = c.get('user');
  const rows = await c.env.DB
    .prepare('SELECT kind, ok, reason, label, device, at FROM auth_events WHERE user_id = ? ORDER BY id DESC LIMIT 20')
    .bind(me.id)
    .all<{ kind: string; ok: number; reason: string | null; label: string | null; device: string | null; at: number }>();
  // 바로 전 로그인(지금 로그인의 한 번 앞) 이후에 거절된 로그인 시도 수
  const prev = await c.env.DB
    .prepare(`SELECT at FROM auth_events WHERE user_id = ? AND ok = 1 AND kind IN ('login', 'register')
              ORDER BY id DESC LIMIT 1 OFFSET 1`)
    .bind(me.id).first<{ at: number }>();
  const failed = await c.env.DB
    .prepare(`SELECT COUNT(*) AS n FROM auth_events WHERE user_id = ? AND ok = 0 AND kind = 'login' AND at > ?`)
    .bind(me.id, prev?.at ?? 0).first<{ n: number }>();
  return c.json({
    events: rows.results.map((r) => ({ ...r, ok: !!r.ok })),
    failedSinceLastLogin: failed?.n ?? 0,
    lastLoginAt: prev?.at ?? null,
  });
});

export default sessions;
