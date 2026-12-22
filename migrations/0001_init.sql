-- 사용자: 비밀번호 칸이 없다
CREATE TABLE users (
  id               TEXT PRIMARY KEY,           -- 내부 사용자 ID (난수)
  webauthn_user_id TEXT NOT NULL UNIQUE,       -- 인증기에 넘기는 사용자 핸들 (난수, 개인정보 아님)
  display_name     TEXT NOT NULL,
  created_at       TEXT NOT NULL
);

-- 패스키: 서버에는 공개키와 공개 메타데이터만 저장한다. 개인키는 받지도 저장하지도 않는다.
CREATE TABLE credentials (
  id           TEXT PRIMARY KEY,               -- 자격 증명 ID (base64url)
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key   TEXT NOT NULL,                  -- 공개키 (COSE 형식, base64url)
  counter      INTEGER NOT NULL DEFAULT 0,     -- 서명 횟수 (sign count)
  transports   TEXT,                           -- usb, internal, hybrid 등 (JSON 배열)
  aaguid       TEXT,                           -- 인증기 종류 식별자 → 저장 위치 표시에 씀
  device_type  TEXT,                           -- singleDevice | multiDevice
  backed_up    INTEGER NOT NULL DEFAULT 0,     -- 동기화(백업) 여부
  label        TEXT NOT NULL,                  -- 사람이 알아볼 이름
  created_at   TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX idx_credentials_user ON credentials(user_id);

-- 일회용 챌린지: 검증할 때 먼저 지우고(DELETE ... RETURNING) 그 값으로 검증한다
CREATE TABLE challenges (
  challenge    TEXT PRIMARY KEY,               -- base64url
  type         TEXT NOT NULL,                  -- register | login
  user_id      TEXT,                           -- 기존 사용자의 패스키 추가일 때
  new_user_id  TEXT,                           -- 가입일 때 만들 사용자 ID
  webauthn_user_id TEXT,
  display_name TEXT,
  label        TEXT,
  expires_at   INTEGER NOT NULL                -- 유닉스 시각(ms)
);

-- 세션: 쿠키 값의 SHA-256 해시만 저장한다
CREATE TABLE sessions (
  id_hash    TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

-- 비공개 항목: 모두 직접 만든 가상의 내용
CREATE TABLE items (
  id       TEXT PRIMARY KEY,
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind     TEXT NOT NULL,
  title    TEXT NOT NULL,
  body     TEXT NOT NULL,                      -- JSON: {"list":[...]} 또는 {"text":"..."}
  item_date TEXT NOT NULL,
  sort     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_items_user ON items(user_id);
