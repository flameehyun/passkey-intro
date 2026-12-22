import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { requireSession } from '../middleware/session';
import { fail, cleanName } from '../lib/util';
import { deviceLabel, recordEvent } from '../lib/activity';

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

/* ── 쓰기·고치기·지우기 (업그레이드) ──────────────────────
 * 주인은 언제나 세션의 사용자. 본문에 user_id 를 넣어 보내도 읽지 않는다.
 * 고치기·지우기는 SQL 에 user_id = 내 id 조건을 함께 걸어, 남의 메모는 바뀌지 않는다 (404/403).
 */
const KINDS = ['MEMO', 'LIST', 'TODO', 'RETRO', 'RESUME'];
const MAX_ITEMS = 50;
function readItem(body: any): { kind: string; title: string; body: string } | null {
  const kind = KINDS.includes(body?.kind) ? body.kind : 'MEMO';
  const title = cleanName(body?.title, 60);
  if (!title) return null;
  if (Array.isArray(body?.list)) {
    const list = body.list.map((l: unknown) => cleanName(l, 120)).filter(Boolean).slice(0, 20);
    if (!list.length) return null;
    return { kind, title, body: JSON.stringify({ list }) };
  }
  const text = typeof body?.text === 'string' ? body.text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, 2000) : '';
  if (!text) return null;
  return { kind, title, body: JSON.stringify({ text }) };
}
const today = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10); // 한국 날짜

async function myItem(c: any, id: string): Promise<ItemRow | Response> {
  const row = await c.env.DB.prepare('SELECT * FROM items WHERE id = ?').bind(id).first() as ItemRow | null;
  if (!row) return fail(c, 404, 'not_found');
  if (row.user_id !== c.get('user').id) return fail(c, 403, 'forbidden');
  return row;
}

priv.post('/items', async (c) => {
  const me = c.get('user');
  const it = readItem(await c.req.json().catch(() => null));
  if (!it) return fail(c, 400, 'invalid_item');
  const cnt = await c.env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(MIN(sort), 0) AS s FROM items WHERE user_id = ?').bind(me.id).first<{ n: number; s: number }>();
  if ((cnt?.n ?? 0) >= MAX_ITEMS) return fail(c, 409, 'too_many_items');
  const id = 'u-' + crypto.randomUUID();
  await c.env.DB.batch([
    // 새 메모는 맨 위에 오도록 지금 가장 작은 sort 보다 1 작게
    c.env.DB.prepare('INSERT INTO items (id, user_id, kind, title, body, item_date, sort) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(id, me.id, it.kind, it.title, it.body, today(), (cnt?.s ?? 0) - 1),
    ...recordEvent(c.env.DB, { userId: me.id, kind: 'add_item', ok: true, label: it.title, device: deviceLabel(c.req.header('User-Agent')) }),
  ]);
  const row = await c.env.DB.prepare('SELECT * FROM items WHERE id = ?').bind(id).first<ItemRow>();
  return c.json({ ok: true, item: toItem(row!) }, 201);
});

priv.patch('/items/:id', async (c) => {
  const me = c.get('user');
  const row = await myItem(c, c.req.param('id'));
  if (row instanceof Response) return row;
  const it = readItem(await c.req.json().catch(() => null));
  if (!it) return fail(c, 400, 'invalid_item');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE items SET kind = ?, title = ?, body = ? WHERE id = ? AND user_id = ?').bind(it.kind, it.title, it.body, row.id, me.id),
    ...recordEvent(c.env.DB, { userId: me.id, kind: 'edit_item', ok: true, label: it.title, device: deviceLabel(c.req.header('User-Agent')) }),
  ]);
  return c.json({ ok: true });
});

priv.delete('/items/:id', async (c) => {
  const me = c.get('user');
  const row = await myItem(c, c.req.param('id'));
  if (row instanceof Response) return row;
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM items WHERE id = ? AND user_id = ?').bind(row.id, me.id),
    ...recordEvent(c.env.DB, { userId: me.id, kind: 'delete_item', ok: true, label: row.title, device: deviceLabel(c.req.header('User-Agent')) }),
  ]);
  return c.json({ ok: true });
});

export default priv;
