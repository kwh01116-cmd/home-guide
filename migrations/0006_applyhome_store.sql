-- 0006_applyhome_store.sql — 청약홈 공고 수집 저장소
-- PR #52 선별 이식 A블록(2026-12-26): 테이블 뼈대만 먼저 들여왔다.
-- 수집 Worker(workers/applyhome-collector, 30분 Cron)가 전국 공고를 모아
-- 여기에 쌓고, 앱 API는 이 테이블을 읽게 전환할 예정이다(E블록).
-- 그 전까지 라이브 조회 경로는 바뀌지 않는다.
-- 운영 D1 적용은 수집 켜기 단계(C블록)에서 한다. 이 파일이 있다고
-- 자동으로 적용되지 않는다.
--
-- applyhome_notices: 공고 1건 = 1행. notice_key는 주택관리번호:공고번호.
--   data_json은 정규화된 공고 전체(구분별 접수 일정 포함),
--   field_hashes_json은 추적 필드(접수/발표/계약/총세대/주택형별
--   세대·금액) 해시, hidden_fields_json은 변경 감지로 숨긴 필드 목록.
--   missing_since는 청약홈 목록에서 사라진 시각(일반 목록 제외,
--   담은 사용자에게만 안내). quarantine_reason이 있으면 이상값 격리
--   상태로 일반 목록에서 빠지고 운영자 화면(#/ops)에 사유가 보인다.
-- applyhome_changes: 추적 필드 변경 기록. confirmed_at이 찍히기 전까지
--   해당 필드는 공개 응답에서 null로 비운다(옛 숫자 게시 금지).
-- applyhome_runs: 수집 실행 기록. api_calls는 공공 API 호출 수,
--   failed_ops_json은 실패한 작업 이름 목록(키·URL은 넣지 않는다).
-- 인증키·토큰 등 비밀값은 어느 테이블에도 넣지 않는다.

CREATE TABLE IF NOT EXISTS applyhome_notices (
  notice_key         TEXT PRIMARY KEY,
  category           TEXT NOT NULL,
  data_json          TEXT NOT NULL,
  field_hashes_json  TEXT NOT NULL DEFAULT '{}',
  hidden_fields_json TEXT NOT NULL DEFAULT '[]',
  first_seen_at      TEXT NOT NULL,
  last_seen_at       TEXT NOT NULL,
  missing_since      TEXT,
  quarantine_reason  TEXT,
  quarantined_at     TEXT
);

CREATE INDEX IF NOT EXISTS idx_applyhome_notices_category
  ON applyhome_notices (category);
CREATE INDEX IF NOT EXISTS idx_applyhome_notices_missing
  ON applyhome_notices (missing_since);

CREATE TABLE IF NOT EXISTS applyhome_changes (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  notice_key   TEXT NOT NULL,
  field        TEXT NOT NULL,
  old_value    TEXT,
  new_value    TEXT,
  detected_at  TEXT NOT NULL,
  confirmed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_applyhome_changes_notice
  ON applyhome_changes (notice_key, field);
CREATE INDEX IF NOT EXISTS idx_applyhome_changes_unconfirmed
  ON applyhome_changes (confirmed_at);

CREATE TABLE IF NOT EXISTS applyhome_runs (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at      TEXT NOT NULL,
  finished_at     TEXT,
  status          TEXT NOT NULL,
  api_calls       INTEGER NOT NULL DEFAULT 0,
  failed_ops_json TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_applyhome_runs_started
  ON applyhome_runs (started_at);
