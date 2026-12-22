import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../types';
import { requireSession } from '../middleware/session';
import { fail, cleanName, now } from '../lib/util';
import { deviceLabel, recordEvent } from '../lib/activity';

/**
 * 지원 현황 보드 (업그레이드)
 * 회사·직무·단계·다음 일정·"이 회사에 맞춰 이력서에서 앞세울 점"을 카드로 관리한다. 내용은 모두 가상.
 * 메모와 같은 규칙: 주인은 언제나 세션의 사용자, 남의 카드는 403, 본문의 user_id 는 읽지 않는다.
 */
const apps = new Hono<AppEnv>();
apps.use('*', requireSession);

export const STAGES = ['interest', 'applied', 'interview', 'offer', 'closed'] as const;
const STAGE_KO: Record<string, string> = { interest: '관심', applied: '지원함', interview: '면접', offer: '합격', closed: '마감' };
type AppRow = { id: string; user_id: string; company: string; role: string; stage: string; due_on: string | null; focus: string | null; updated_at: number };
const toApp = (r: AppRow) => ({ id: r.id, company: r.company, role: r.role, stage: r.stage, dueOn: r.due_on, focus: r.focus, updatedAt: r.updated_at });

/** 입력 검사. partial=true 면 보낸 칸만 검사한다 (단계만 바꿀 때) */
function readApp(body: any, partial: boolean): { ok: true; v: Partial<AppRow> } | { ok: false; code: string } {
  const v: Partial<AppRow> = {};
  if (!partial || 'company' in body) { v.company = cleanName(body.company, 40); if (!v.company) return { ok: false, code: 'invalid_company' }; }
  if (!partial || 'role' in body) { v.role = cleanName(body.role, 40); if (!v.role) return { ok: false, code: 'invalid_role' }; }
  if (!partial || 'stage' in body) {
    v.stage = body.stage ?? 'interest';
    if (!STAGES.includes(v.stage as any)) return { ok: false, code: 'invalid_stage' };
  }
  if (!partial || 'dueOn' in body) {
    const d = body.dueOn;
    if (d == null || d === '') v.due_on = null;
    else if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d))) v.due_on = d;
    else return { ok: false, code: 'invalid_date' };
  }
  if (!partial || 'focus' in body) v.focus = cleanName(body.focus, 120) || null;
  return { ok: true, v };
}

async function myApp(c: Context<AppEnv>, id: string): Promise<AppRow | Response> {
  const row = await c.env.DB.prepare('SELECT * FROM applications WHERE id = ?').bind(id).first<AppRow>();
  if (!row) return fail(c, 404, 'not_found');
  if (row.user_id !== c.get('user').id) return fail(c, 403, 'forbidden'); // 다른 계정 카드
  return row;
}

apps.get('/', async (c) => {
  const me = c.get('user');
  const rows = await c.env.DB.prepare('SELECT * FROM applications WHERE user_id = ? ORDER BY updated_at DESC').bind(me.id).all<AppRow>();
  return c.json({ stages: STAGES, applications: rows.results.map(toApp) });
});

apps.post('/', async (c) => {
  const me = c.get('user');
  const r = readApp(await c.req.json().catch(() => ({})), false);
  if (!r.ok) return fail(c, 400, r.code);
  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM applications WHERE user_id = ?').bind(me.id).first<{ n: number }>();
  if ((n?.n ?? 0) >= 30) return fail(c, 409, 'too_many_applications');
  const id = 'ap-' + crypto.randomUUID();
  const t = now();
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO applications (id, user_id, company, role, stage, due_on, focus, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, me.id, r.v.company, r.v.role, r.v.stage, r.v.due_on, r.v.focus, t),
    ...recordEvent(c.env.DB, { userId: me.id, kind: 'add_app', ok: true, label: `${r.v.company} · ${r.v.role}`, device: deviceLabel(c.req.header('User-Agent')) }),
  ]);
  const row = await c.env.DB.prepare('SELECT * FROM applications WHERE id = ?').bind(id).first<AppRow>();
  return c.json({ ok: true, application: toApp(row!) }, 201);
});

apps.patch('/:id', async (c) => {
  const me = c.get('user');
  const cur = await myApp(c, c.req.param('id'));
  if (cur instanceof Response) return cur;
  const r = readApp(await c.req.json().catch(() => ({})), true);
  if (!r.ok) return fail(c, 400, r.code);
  const next = { ...cur, ...r.v };
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE applications SET company = ?, role = ?, stage = ?, due_on = ?, focus = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .bind(next.company, next.role, next.stage, next.due_on, next.focus, now(), cur.id, me.id),
    ...recordEvent(c.env.DB, { userId: me.id, kind: 'edit_app', ok: true, label: `${next.company} · ${STAGE_KO[next.stage!] ?? next.stage}`, device: deviceLabel(c.req.header('User-Agent')) }),
  ]);
  return c.json({ ok: true });
});

apps.delete('/:id', async (c) => {
  const me = c.get('user');
  const cur = await myApp(c, c.req.param('id'));
  if (cur instanceof Response) return cur;
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM applications WHERE id = ? AND user_id = ?').bind(cur.id, me.id),
    ...recordEvent(c.env.DB, { userId: me.id, kind: 'delete_app', ok: true, label: `${cur.company} · ${cur.role}`, device: deviceLabel(c.req.header('User-Agent')) }),
  ]);
  return c.json({ ok: true });
});

export default apps;
