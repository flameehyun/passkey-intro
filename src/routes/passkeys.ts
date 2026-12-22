import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { requireSession } from '../middleware/session';
import { fail, storageLabel } from '../lib/util';

/**
 * 패스키 관리 (카드 4)
 * - 목록: 이름, 저장 위치, 등록한 날짜, 마지막 사용 (T08-C43)
 * - 삭제: 남의 패스키는 403, 마지막 하나는 409로 막는다 (T08-C46)
 */
const passkeys = new Hono<AppEnv>();
passkeys.use('*', requireSession);

passkeys.get('/', async (c) => {
  const me = c.get('user');
  const rows = await c.env.DB
    .prepare(
      `SELECT id, label, aaguid, device_type, backed_up, created_at, last_used_at
         FROM credentials WHERE user_id = ? ORDER BY created_at`,
    )
    .bind(me.id)
    .all<{ id: string; label: string; aaguid: string | null; device_type: string | null; backed_up: number; created_at: string; last_used_at: string | null }>();
  return c.json({
    count: rows.results.length,
    passkeys: rows.results.map((r) => ({
      id: r.id,
      label: r.label,
      where: storageLabel(r.aaguid, r.device_type, r.backed_up),
      createdAt: r.created_at,
      lastUsedAt: r.last_used_at,
    })),
  });
});

passkeys.delete('/:id', async (c) => {
  const me = c.get('user');
  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT user_id FROM credentials WHERE id = ?').bind(id).first<{ user_id: string }>();
  if (!row) return fail(c, 404, 'not_found');
  if (row.user_id !== me.id) return fail(c, 403, 'forbidden');

  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM credentials WHERE user_id = ?').bind(me.id).first<{ n: number }>();
  if ((n?.n ?? 0) <= 1) return fail(c, 409, 'last_passkey');

  await c.env.DB.prepare('DELETE FROM credentials WHERE id = ? AND user_id = ?').bind(id, me.id).run();
  return c.json({ ok: true, remaining: (n!.n - 1) });
});

export default passkeys;
