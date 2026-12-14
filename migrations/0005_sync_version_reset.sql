-- 0005_sync_version_reset.sql — 동기화 버전 검사 + 비밀번호 재설정 토큰
-- user_state.version: 저장할 때마다 +1. 클라이언트가 baseVersion을 보내면
-- 서버 버전과 다를 때 API가 409를 반환해 동시편집 덮어쓰기를 막는다.
-- 이 마이그레이션이 적용되지 않아도 API는 updated_at 조건부 업데이트로
-- 폴백하고, 재설정 API만 503을 반환한다(기존 기능은 깨지지 않는다).
-- 재설정 토큰 원본은 저장하지 않는다: token_hash는 SHA-256 해시(base64url).
-- 이메일 발송 인프라는 아직 없어 토큰 링크는 발송되지 않는다.

ALTER TABLE user_state ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  used_at    TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_id
  ON password_reset_tokens (user_id);
