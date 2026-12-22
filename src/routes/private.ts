import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { requireSession } from '../middleware/session';
import { fail } from '../lib/util';

/**
 * 비공개 자료 조회 (카드 1, 5)
 * - 세션이 없으면 requireSession이 401로 막는다 (T08-C16, C17)
 * - 누구의 자료인지는 오직 세션으로 정한다. 주소·본문의 user 값은 읽지 않는다 (T08-C40)
 * - 다른 계정 항목을 id로 직접 요청하면 403 (T08-C37, C38)
 */
const priv = new Hono<AppEnv>();
priv.use('*', requireSession);

type ItemRow = { id: string; user_id: string; kind: string; title: string; body: string; item_date: string };
const toItem = (r: ItemRow) => ({ id: r.id, kind: r.kind, title: r.title, date: r.item_date, ...JSON.parse(r.body) });

priv.get('/items', async (c) => {
  const me = c.get('user');
  // ?user=... 같은 값은 일부러 쓰지 않는다. 항상 세션의 사용자 것만 돌려준다
  const rows = await c.env.DB
    .prepare('SELECT * FROM items WHERE user_id = ? ORDER BY sort')
    .bind(me.id).all<ItemRow>();
  return c.json({ owner: me.displayName, count: rows.results.length, items: rows.results.map(toItem) });
});

priv.get('/items/:id', async (c) => {
  const me = c.get('user');
  const row = await c.env.DB.prepare('SELECT * FROM items WHERE id = ?').bind(c.req.param('id')).first<ItemRow>();
  if (!row) return fail(c, 404, 'not_found');
  if (row.user_id !== me.id) return fail(c, 403, 'forbidden'); // ← 다른 계정 자료 거절 (T08-C41)
  return c.json({ owner: me.displayName, item: toItem(row) });
});

export default priv;
