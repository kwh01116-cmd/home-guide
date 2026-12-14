-- 0002_seed.sql — 후보 5곳 + 프로필 시드
-- 금액 단위: 만원. gap_percent = 호가 대비 실거래 괴리율(%).
-- INSERT OR IGNORE 라서 다시 실행해도 기존 행(사용자 triage/단계 등)을 덮지 않는다.

INSERT OR IGNORE INTO candidates
  (id, name, price_manwon, area_m2, address, station_walk_min, gap_percent, source, source_id, lat, lng)
VALUES
  ('coscosu',        '코스코수',       70000, 75.65, '봉천동 1616-11', 11, 35.9, '집품',   '12875426', 37.484665,   126.9484961),
  ('muhak',          '무학',           67000, 75.23, '봉천동',          5, 13.6, '피터팬', '20245268', 37.48118676, 126.93864759),
  ('sinbong',        '신봉',           70000, 59.75, '봉천동',          9, 11.1, '피터팬', '20184761', 37.4850304,  126.9497805),
  ('sindonga',       '신동아',         56500, 84.30, '신림동 산28-9',  10, 13.0, '집품',   '12887334', 37.4642826,  126.9401899),
  ('namhyeon-centum','남현동 센텀 연립', 68500, 79.4,  '남현3길 63',      3,  2.2, '당근',   '4800764',  NULL,        NULL);

-- 프로필 시드 (공개용 예시값): 현금 5,000만 / 소득 6,000만 / 기존대출 0
-- 조건 예시: 동작·관악, 7억 이하, 방 3, 역 도보 10분, 언덕 기피
INSERT OR IGNORE INTO profile
  (id, cash_manwon, income_manwon, debt_manwon,
   districts_json, max_price_manwon, rooms, station_walk_max_min, avoid_hill)
VALUES
  (1, 5000, 6000, 0,
   '["동작구","관악구"]', 70000, 3, 10, 1);
