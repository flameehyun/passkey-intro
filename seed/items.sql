-- 비공개 항목 시드 데이터. 모두 과제용으로 직접 지어낸 가상의 내용이다.
-- (실제 회사·연락처·지원 내역·신분증 번호 없음)
-- 계정 A(표시 이름 '본인', 로컬 검증 스크립트에서는 '주인')와 계정 B('테스터')를 패스키로 만든 뒤 실행한다:
--   npx wrangler d1 execute passkey-intro --local --file seed/items.sql

DELETE FROM items WHERE id IN ('a-1','a-2','a-3','a-4','b-1','b-2','b-3');

INSERT INTO items (id, user_id, kind, title, body, item_date, sort)
SELECT 'a-1', id, 'MEMO', '준비 중인 프로젝트 메모: 로그 분석 대시보드',
  '{"list":["방화벽 로그 샘플(가상) 1,000줄로 탐지 규칙 3개 시험","대시보드는 시간대별 차단 건수부터","다음 할 일: 오탐 사례 정리"]}',
  '2026-12-15', 1 FROM users WHERE display_name IN ('본인', '주인');

INSERT INTO items (id, user_id, kind, title, body, item_date, sort)
SELECT 'a-2', id, 'LIST', '지원하려는 곳 목록',
  '{"list":["가상보안 주식회사 · 보안관제 · 서류 준비 중","예시클라우드 · 클라우드 보안 · 관심","테스트네트웍스 · 보안 솔루션 엔지니어 · 포트폴리오 정리"]}',
  '2026-12-18', 2 FROM users WHERE display_name IN ('본인', '주인');

INSERT INTO items (id, user_id, kind, title, body, item_date, sort)
SELECT 'a-3', id, 'RETRO', '개인 회고: 12월 셋째 주',
  '{"text":"잘한 것은 매일 1시간씩 실습 기록을 남긴 것. 아쉬운 것은 계획보다 공부 범위를 넓게 잡은 것. 다음 주에는 범위를 하나로 줄인다."}',
  '2026-12-20', 3 FROM users WHERE display_name IN ('본인', '주인');

INSERT INTO items (id, user_id, kind, title, body, item_date, sort)
SELECT 'a-4', id, 'RESUME', '직무별 이력서 방향 메모',
  '{"list":["보안관제: 로그 분석·탐지 실습을 맨 앞에","보안 솔루션 엔지니어: 구축·고객 응대 경험을 앞에","정보보호 컨설팅: 문서화·기획서 작성 경험을 앞에"]}',
  '2026-12-21', 4 FROM users WHERE display_name IN ('본인', '주인');

INSERT INTO items (id, user_id, kind, title, body, item_date, sort)
SELECT 'b-1', id, 'TODO', '테스트용 할 일 목록',
  '{"list":["테스트 항목 1 확인","테스트 항목 2 확인"]}',
  '2026-12-19', 1 FROM users WHERE display_name = '테스터';

INSERT INTO items (id, user_id, kind, title, body, item_date, sort)
SELECT 'b-2', id, 'LIST', '읽을 책 목록',
  '{"list":["가상의 책 「로그는 말한다」","가상의 책 「작은 서버 운영기」"]}',
  '2026-12-19', 2 FROM users WHERE display_name = '테스터';

INSERT INTO items (id, user_id, kind, title, body, item_date, sort)
SELECT 'b-3', id, 'MEMO', '여행 계획 메모',
  '{"text":"가상의 도시로 2박 3일. 일정은 아직 정하지 않음."}',
  '2026-12-20', 3 FROM users WHERE display_name = '테스터';
