-- 로그인한 기기 관리와 보안 기록
-- 세션마다 어떤 기기(브라우저·OS 요약)인지와 마지막으로 쓴 시각을 남긴다
ALTER TABLE sessions ADD COLUMN device TEXT;
ALTER TABLE sessions ADD COLUMN last_seen_at INTEGER;

-- 보안 기록: 로그인 성공·실패, 패스키 추가·삭제, 로그아웃, 다른 기기 로그아웃
-- IP 주소와 전체 User-Agent 는 저장하지 않는다 (브라우저·OS 이름만)
CREATE TABLE auth_events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL,      -- login | register | add_passkey | delete_passkey | rename_passkey | logout | end_session
  ok            INTEGER NOT NULL,   -- 1 성공, 0 실패(거절)
  reason        TEXT,               -- 실패 이유 코드
  credential_id TEXT,
  label         TEXT,               -- 그때의 패스키 이름 (지워진 뒤에도 기록이 읽히도록)
  device        TEXT,
  at            INTEGER NOT NULL
);
CREATE INDEX idx_events_user ON auth_events(user_id, at);
