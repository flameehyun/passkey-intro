import { now } from './util';
import { cleanupRateLimits } from '../middleware/ratelimit';

/** 챌린지 유효 시간: 5분 */
export const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export type ChallengeRow = {
  challenge: string;
  type: 'register' | 'login' | 'reauth';
  user_id: string | null;
  new_user_id: string | null;
  webauthn_user_id: string | null;
  display_name: string | null;
  label: string | null;
  expires_at: number;
};

/** 발급: 서버가 만든 챌린지를 검증 때까지 DB에 보관한다 (T08-C19, C27) */
export async function storeChallenge(
  db: D1Database,
  row: Omit<ChallengeRow, 'expires_at'>,
): Promise<void> {
  // 만료된 챌린지는 발급할 때마다 정리한다
  await db.prepare('DELETE FROM challenges WHERE expires_at < ?').bind(now()).run();
  await cleanupRateLimits(db);
  await db
    .prepare(
      `INSERT INTO challenges (challenge, type, user_id, new_user_id, webauthn_user_id, display_name, label, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      row.challenge, row.type, row.user_id, row.new_user_id,
      row.webauthn_user_id, row.display_name, row.label, now() + CHALLENGE_TTL_MS,
    )
    .run();
}

/**
 * 소비: 챌린지를 "지우면서" 꺼낸다. 서명 검증보다 먼저 지우므로
 * 검증이 성공하든 실패하든 같은 챌린지는 두 번 다시 통과하지 못한다 (T08-C31).
 */
export async function consumeChallenge(
  db: D1Database,
  challenge: string,
  type: ChallengeRow['type'],
): Promise<ChallengeRow | null> {
  const row = await db
    .prepare('DELETE FROM challenges WHERE challenge = ? AND type = ? RETURNING *')
    .bind(challenge, type)
    .first<ChallengeRow>();
  if (!row) return null;
  if (row.expires_at < now()) return null; // 만료된 챌린지도 거절
  return row;
}
