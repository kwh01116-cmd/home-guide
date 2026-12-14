-- 0001_init.sql — home-guide D1 스키마
-- 금액 단위는 전부 만원(KRW 10,000) 정수다. 예: 70000 = 7억원.
-- 소프트삭제: candidates.deleted_at 이 NULL이 아닌 행은 조회에서 제외한다.
-- 감사: 모든 쓰기는 audit_log 에 함께 기록한다 (worker/index.ts).

CREATE TABLE IF NOT EXISTS candidates (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  price_manwon     INTEGER NOT NULL CHECK (price_manwon >= 0),
  area_m2          REAL NOT NULL CHECK (area_m2 > 0),
  address          TEXT NOT NULL,
  station_walk_min INTEGER CHECK (station_walk_min IS NULL OR station_walk_min >= 0),
  gap_percent      REAL,
  source           TEXT,
  source_id        TEXT,
  lat              REAL CHECK (lat IS NULL OR (lat >= -90 AND lat <= 90)),
  lng              REAL CHECK (lng IS NULL OR (lng >= -180 AND lng <= 180)),
  triage           TEXT NOT NULL DEFAULT 'none'
                     CHECK (triage IN ('none', 'saved', 'rejected')),
  stage            TEXT NOT NULL DEFAULT 'reviewing'
                     CHECK (stage IN ('reviewing', 'visit_planned', 'visit_done', 'contract_review')),
  deleted_at       TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 프로필은 단일 행(id = 1)만 쓴다. 개인용 앱이라 사용자 테이블은 두지 않는다.
CREATE TABLE IF NOT EXISTS profile (
  id                     INTEGER PRIMARY KEY CHECK (id = 1),
  cash_manwon            INTEGER NOT NULL DEFAULT 0 CHECK (cash_manwon >= 0),
  income_manwon          INTEGER NOT NULL DEFAULT 0 CHECK (income_manwon >= 0),
  debt_manwon            INTEGER NOT NULL DEFAULT 0 CHECK (debt_manwon >= 0),
  -- 검색 조건
  districts_json         TEXT NOT NULL DEFAULT '[]',
  max_price_manwon       INTEGER CHECK (max_price_manwon IS NULL OR max_price_manwon >= 0),
  rooms                  INTEGER CHECK (rooms IS NULL OR rooms >= 0),
  station_walk_max_min   INTEGER CHECK (station_walk_max_min IS NULL OR station_walk_max_min >= 0),
  avoid_hill             INTEGER NOT NULL DEFAULT 0 CHECK (avoid_hill IN (0, 1)),
  created_at             TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at             TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 후보별 체크리스트 항목. (candidate_id, item_key) 조합당 한 행.
CREATE TABLE IF NOT EXISTS checks (
  candidate_id TEXT NOT NULL REFERENCES candidates(id),
  item_key     TEXT NOT NULL,
  checked      INTEGER NOT NULL DEFAULT 0 CHECK (checked IN (0, 1)),
  note         TEXT,
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (candidate_id, item_key)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  entity       TEXT NOT NULL,
  entity_id    TEXT NOT NULL,
  action       TEXT NOT NULL,
  payload_json TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_candidates_active
  ON candidates (deleted_at, triage);
CREATE INDEX IF NOT EXISTS idx_checks_candidate
  ON checks (candidate_id);
CREATE INDEX IF NOT EXISTS idx_audit_entity
  ON audit_log (entity, entity_id, created_at);
