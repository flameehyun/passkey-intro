-- 지원 현황 카드 시드. 회사·직무·일정 모두 과제용으로 지어낸 가상의 내용이다.
-- 이미 있는 카드는 건드리지 않는다 (INSERT OR IGNORE).
INSERT OR IGNORE INTO applications (id, user_id, company, role, stage, due_on, focus, updated_at)
SELECT 'ap-a1', id, '가상보안 주식회사', '보안관제 (신입)', 'applied', '2027-01-08',
  '로그 분석 실습과 탐지 규칙 3개를 앞에 둔다', 1766300000000 FROM users WHERE display_name IN ('본인', '주인');
INSERT OR IGNORE INTO applications (id, user_id, company, role, stage, due_on, focus, updated_at)
SELECT 'ap-a2', id, '예시클라우드', '클라우드 보안 엔지니어', 'interest', NULL,
  '패스키 인증 구현(이 과제)과 Cloudflare 배포 경험', 1766200000000 FROM users WHERE display_name IN ('본인', '주인');
INSERT OR IGNORE INTO applications (id, user_id, company, role, stage, due_on, focus, updated_at)
SELECT 'ap-a3', id, '테스트네트웍스', '보안 솔루션 엔지니어', 'interview', '2026-12-29',
  '고객 응대 경험 + 네트워크 기초 자격증 준비 과정', 1766400000000 FROM users WHERE display_name IN ('본인', '주인');
INSERT OR IGNORE INTO applications (id, user_id, company, role, stage, due_on, focus, updated_at)
SELECT 'ap-b1', id, '샘플소프트', 'QA 엔지니어', 'applied', '2027-01-05',
  '테스트 자동화 스크립트 작성 경험', 1766300000000 FROM users WHERE display_name = '테스터';
