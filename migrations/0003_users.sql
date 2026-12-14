-- 0003_users.sql — 자체 세션 인증 + 사용자별 상태 동기화
-- 기존 테이블(candidates/profile/checks/audit_log)은 건드리지 않는다.
-- 비밀번호 평문은 저장하지 않는다: password_hash는
--   'pbkdf2-sha256$<반복횟수>$<해시 base64url>' 형식, salt는 별도 컬럼(base64url).
-- 세션 토큰 원본도 저장하지 않는다: token_hash는 토큰의 SHA-256 해시(base64url)다.
-- 시각은 ISO 8601 UTC 문자열로 앱(functions/_lib/api.ts)이 기록한다.

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE CHECK (length(email) <= 254),
  password_hash TEXT NOT NULL,
  salt          TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

-- 프로필·후보·체크 등 앱 상태 전체를 사용자별 JSON 한 행으로 동기화한다.
CREATE TABLE IF NOT EXISTS user_state (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  state_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id
  ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at
  ON sessions (expires_at);
