-- 보안 보강
-- 1) 세션이 어떤 패스키로 열렸는지 기록 → 그 패스키를 지우면 그 패스키로 연 세션도 함께 끝낸다
ALTER TABLE sessions ADD COLUMN credential_id TEXT;
CREATE INDEX idx_sessions_credential ON sessions(credential_id);

-- 2) 인증 요청 횟수 제한 (IP 주소는 그대로 저장하지 않고 해시만 저장)
CREATE TABLE rate_limits (
  key          TEXT PRIMARY KEY,   -- '<구분>:<IP 해시>'
  window_start INTEGER NOT NULL,   -- 분 단위 창 번호 (unix ms / 60000)
  count        INTEGER NOT NULL
);
