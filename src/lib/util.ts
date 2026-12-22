import type { Context } from 'hono';
import { isoBase64URL } from '@simplewebauthn/server/helpers';

export const now = () => Date.now();
export const isoNow = () => new Date().toISOString();

export function randomB64url(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return isoBase64URL.fromBuffer(buf);
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 모든 오류 응답은 { "error": "<코드>" } 한 가지 모양으로 보낸다 */
export function fail(c: Context, status: 400 | 401 | 403 | 404 | 409 | 413 | 429, code: string) {
  return c.json({ error: code }, status);
}

/** 사람이 입력한 이름: 앞뒤 공백 제거, 길이 제한, 제어 문자 제거 */
export function cleanName(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}

/** 인증기 응답의 clientDataJSON에서 서버가 보냈던 챌린지 값을 꺼낸다 */
export function challengeFromResponse(response: any): string | null {
  try {
    const raw = isoBase64URL.toUTF8String(response.response.clientDataJSON);
    const challenge = JSON.parse(raw).challenge;
    return typeof challenge === 'string' && challenge.length > 0 ? challenge : null;
  } catch {
    return null;
  }
}

/**
 * 패스키 저장 위치 표시 (T08-C26).
 * AAGUID는 인증기 종류마다 정해진 식별자로, 공개 목록(passkey-authenticator-aaguids)에 나온 값이다.
 */
const KNOWN_AAGUID: Record<string, string> = {
  'ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4': 'Google 비밀번호 관리자',
  'd3452668-01fd-4c12-926c-83a4204853aa': 'Microsoft 암호 관리자',
  '08987058-cadc-4b81-b6e1-30de50dcbe96': 'Windows Hello (이 기기)',
  '9ddd1817-af5a-4672-a2b9-3e3dd95000a9': 'Windows Hello (이 기기)',
  '6028b017-b1d4-4c02-b4b3-afcdafc96bb2': 'Windows Hello (이 기기)',
  'fbfc3007-154e-4ecc-8c0b-6e020557d7bd': 'iCloud 키체인',
  'dd4ec289-e01d-41c9-bb89-70fa845d4bf2': 'iCloud 키체인',
  'adce0002-35bc-c60a-648b-0b25f1f05503': 'Chrome (Mac)',
  '53414d53-554e-4700-0000-000000000000': 'Samsung Pass',
  'bada5566-a7aa-401f-bd96-45619a55120d': '1Password',
  'd548826e-79b4-db40-a3d8-11116f7e8349': 'Bitwarden',
};

export function storageLabel(aaguid: string | null, deviceType: string | null, backedUp: number | boolean): string {
  const known = aaguid ? KNOWN_AAGUID[aaguid] : undefined;
  const synced = deviceType === 'multiDevice' || !!backedUp;
  if (known) return synced ? `${known} (동기화됨)` : known;
  if (synced) return '동기화되는 패스키 (제공자 알 수 없음)';
  return '이 기기 또는 보안 키 (제공자 알 수 없음)';
}

export const toBuffer = (b64url: string) => isoBase64URL.toBuffer(b64url);
export const fromBuffer = (buf: Uint8Array) => isoBase64URL.fromBuffer(new Uint8Array(buf));
