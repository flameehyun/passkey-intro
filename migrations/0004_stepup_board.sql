-- 업그레이드 4: 한 번 더 확인(재인증)과 지원 현황 보드

-- 이 세션에서 마지막으로 지문·얼굴 확인을 한 시각 (로그인, 또는 한 번 더 확인)
ALTER TABLE sessions ADD COLUMN verified_at INTEGER;

-- 지원 현황 카드: 모두 직접 지어낸 가상의 회사·직무
CREATE TABLE applications (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company     TEXT NOT NULL,
  role        TEXT NOT NULL,
  stage       TEXT NOT NULL,            -- interest | applied | interview | offer | closed
  due_on      TEXT,                     -- 다음 일정 날짜 (YYYY-MM-DD)
  focus       TEXT,                     -- 이 회사에 맞춰 이력서에서 앞세울 점
  updated_at  INTEGER NOT NULL
);
CREATE INDEX idx_apps_user ON applications(user_id, updated_at);
