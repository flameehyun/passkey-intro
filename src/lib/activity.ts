import { now } from './util';

/** User-Agent 를 "Edge · Windows" 처럼 짧게 줄인다. 전체 문자열은 저장하지 않는다 */
export function deviceLabel(ua: string | undefined | null): string {
  if (!ua) return '알 수 없는 기기';
  const browser =
    /Edg\//.test(ua) ? 'Edge'
    : /SamsungBrowser\//.test(ua) ? 'Samsung Internet'
    : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : /node|undici/i.test(ua) ? '스크립트'
    : '브라우저';
  const os =
    /iPhone/.test(ua) ? 'iPhone'
    : /iPad/.test(ua) ? 'iPad'
    : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X/.test(ua) ? 'macOS'
    : /Linux/.test(ua) ? 'Linux'
    : '';
  return os ? `${browser} · ${os}` : browser;
}

export type AuthEvent = {
  userId: string;
  kind: 'login' | 'register' | 'add_passkey' | 'delete_passkey' | 'rename_passkey' | 'logout' | 'end_session' | 'add_item' | 'edit_item' | 'delete_item'
    | 'reauth' | 'extend_session' | 'add_app' | 'edit_app' | 'delete_app';
  ok: boolean;
  reason?: string | null;
  credentialId?: string | null;
  label?: string | null;
  device?: string | null;
};

/** 보안 기록을 남긴다. 계정마다 최근 100건만 남기고 오래된 것은 지운다 */
export function recordEvent(db: D1Database, e: AuthEvent): D1PreparedStatement[] {
  return [
    db.prepare(
      `INSERT INTO auth_events (user_id, kind, ok, reason, credential_id, label, device, at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(e.userId, e.kind, e.ok ? 1 : 0, e.reason ?? null, e.credentialId ?? null, e.label ?? null, e.device ?? null, now()),
    db.prepare(
      `DELETE FROM auth_events WHERE user_id = ? AND id NOT IN
         (SELECT id FROM auth_events WHERE user_id = ? ORDER BY id DESC LIMIT 100)`,
    ).bind(e.userId, e.userId),
  ];
}

export async function logEvent(db: D1Database, e: AuthEvent): Promise<void> {
  await db.batch(recordEvent(db, e));
}
