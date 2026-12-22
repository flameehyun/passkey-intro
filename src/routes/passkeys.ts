import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../types';
import { requireSession, requireRecentAuth } from '../middleware/session';
import { fail, storageLabel, cleanName } from '../lib/util';
import { deviceLabel, recordEvent } from '../lib/activity';

/**
 * 패스키 관리 (카드 4)
 * - 목록: 이름, 저장 위치, 등록한 날짜, 마지막 사용 (T08-C43)
 * - 이름 바꾸기: 내 패스키만 (남의 것은 403)
 * - 삭제: 남의 패스키는 403, 마지막 하나는 409로 막는다 (T08-C46)
 */
const passkeys = new Hono<AppEnv>();
passkeys.use('*', requireSession);

type KeyRow = { id: string; user_id: string; label: string };
/** 이 패스키가 지금 로그인한 사람의 것인지 확인한다. 아니면 오류 응답을 돌려준다 */
async function ownKey(c: Context<AppEnv>, id: string): Promise<KeyRow | Response> {
  const row = await c.env.DB.prepare('SELECT id, user_id, label FROM credentials WHERE id = ?').bind(id).first<KeyRow>();
  if (!row) return fail(c, 404, 'not_found');
  if (row.user_id !== c.get('user').id) return fail(c, 403, 'forbidden');
  return row;
}

passkeys.get('/', async (c) => {
  const me = c.get('user');
  const rows = await c.env.DB
    .prepare(
      `SELECT id, label, aaguid, device_type, backed_up, created_at, last_used_at
         FROM credentials WHERE user_id = ? ORDER BY created_at`,
    )
    .bind(me.id)
    .all<{ id: string; label: string; aaguid: string | null; device_type: string | null; backed_up: number; created_at: string; last_used_at: string | null }>();
  // 기기(비밀번호 관리자)에 "이 계정의 패스키는 이것들뿐"이라고 알릴 때 쓰는 값 (Signal API).
  // userHandle 은 가입 때 만든 무작위 ID라 개인정보가 아니고, 로그인한 본인에게만 준다.
  const u = await c.env.DB.prepare('SELECT webauthn_user_id FROM users WHERE id = ?').bind(me.id).first<{ webauthn_user_id: string }>();
  return c.json({
    count: rows.results.length,
    device: { userHandle: u?.webauthn_user_id, name: me.displayName },
    passkeys: rows.results.map((r) => ({
      id: r.id,
      label: r.label,
      where: storageLabel(r.aaguid, r.device_type, r.backed_up),
      createdAt: r.created_at,
      lastUsedAt: r.last_used_at,
      current: r.id === me.credentialId, // 지금 이 세션을 연 패스키
    })),
  });
});

passkeys.patch('/:id', async (c) => {
  const me = c.get('user');
  const key = await ownKey(c, c.req.param('id'));
  if (key instanceof Response) return key;
  const body = await c.req.json().catch(() => ({} as any));
  const label = cleanName(body.label, 30);
  if (!label) return fail(c, 400, 'invalid_label');
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE credentials SET label = ? WHERE id = ? AND user_id = ?').bind(label, key.id, me.id),
    ...recordEvent(c.env.DB, { userId: me.id, kind: 'rename_passkey', ok: true, credentialId: key.id, label: `${key.label} → ${label}`, device: deviceLabel(c.req.header('User-Agent')) }),
  ]);
  return c.json({ ok: true, label });
});

// 지우기는 한 번 더 확인(지문·얼굴) 뒤 5분 안에만 된다
passkeys.delete('/:id', requireRecentAuth, async (c) => {
  const me = c.get('user');
  const key = await ownKey(c, c.req.param('id'));
  if (key instanceof Response) return key;

  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM credentials WHERE user_id = ?').bind(me.id).first<{ n: number }>();
  if ((n?.n ?? 0) <= 1) return fail(c, 409, 'last_passkey');

  // 패스키를 지우면, 그 패스키로 열어 둔 다른 세션(다른 기기·브라우저)도 함께 끝낸다.
  // 지금 이 요청을 보낸 세션은 남겨 둔다.
  const res = await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM credentials WHERE id = ? AND user_id = ?').bind(key.id, me.id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND credential_id = ? AND id_hash != ?').bind(me.id, key.id, me.idHash),
    ...recordEvent(c.env.DB, { userId: me.id, kind: 'delete_passkey', ok: true, credentialId: key.id, label: key.label, device: deviceLabel(c.req.header('User-Agent')) }),
  ]);
  return c.json({ ok: true, remaining: n!.n - 1, endedSessions: res[1].meta.changes ?? 0 });
});

export default passkeys;
