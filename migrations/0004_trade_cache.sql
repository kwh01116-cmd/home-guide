-- 0004_trade_cache.sql — 실거래 자동 조회 캐시
-- POST /api/trades 결과를 시군구+단지명+개월 수 단위로 24시간 캐시해
-- 공공데이터포털 호출(일 10,000건 한도)을 아낀다.
-- 이 마이그레이션이 적용되지 않아도 API는 캐시 없이 동작한다
-- (functions/_lib/api.ts가 조회·저장 실패를 조용히 무시한다).
-- payload_json은 응답 본문 전체({ok,trades,source,fetchedAt,lawdCd,months}),
-- fetched_at은 ISO 8601 UTC 문자열을 앱이 기록한다. 인증키 등 비밀값은 넣지 않는다.

CREATE TABLE IF NOT EXISTS trade_cache (
  cache_key    TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  fetched_at   TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_trade_cache_fetched_at
  ON trade_cache (fetched_at);
