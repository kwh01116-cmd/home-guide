/**
 * 교통 레이어 테스트: 좌표 정밀도 판정 + 최근접 역 직선거리.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  canComputeStationDistance,
  formatDistanceM,
  haversineM,
  nearestStation,
  resolveCoordPrecision,
  stationDisplayName,
} from "../src/transport.ts";
import { classifyGeocodePrecision } from "../src/find.ts";

test("동·구 중심점과 등급 미상은 거리 계산 금지", () => {
  assert.equal(canComputeStationDistance("exact"), true);
  assert.equal(canComputeStationDistance("address"), true);
  assert.equal(canComputeStationDistance("manual"), true);
  assert.equal(canComputeStationDistance("dong"), false);
  assert.equal(canComputeStationDistance("district"), false);
  assert.equal(canComputeStationDistance("unknown"), false);
  assert.equal(canComputeStationDistance(null), false);
  assert.equal(canComputeStationDistance(undefined), false);
});

test("과거 저장분 정밀도 복원: 근사 표시는 등급 미상", () => {
  assert.equal(resolveCoordPrecision({}), null);
  assert.equal(
    resolveCoordPrecision({ lat: 37.48, lng: 126.93, coordPrecision: "dong" }),
    "dong",
  );
  assert.equal(
    resolveCoordPrecision({ lat: 37.48, lng: 126.93, coordApprox: true }),
    "unknown",
  );
  assert.equal(
    resolveCoordPrecision({ lat: 37.48, lng: 126.93 }),
    "exact",
  );
});

test("지오코딩 정밀도: 행정구역 결과는 중심점으로 강등", () => {
  assert.equal(
    classifyGeocodePrecision("address", { class: "building", type: "apartments", addresstype: "building" }),
    "address",
  );
  assert.equal(
    classifyGeocodePrecision("address", { class: "place", type: "suburb", addresstype: "suburb" }),
    "dong",
  );
  assert.equal(
    classifyGeocodePrecision("address", { class: "place", type: "city_district", addresstype: "city_district" }),
    "district",
  );
  assert.equal(
    classifyGeocodePrecision("address", { class: "boundary", type: "administrative" }),
    "dong",
  );
  assert.equal(classifyGeocodePrecision("dong", {}), "dong");
  assert.equal(classifyGeocodePrecision("district", {}), "district");
});

test("haversine: 같은 점 0, 강남역-양재역 약 2.5km", () => {
  assert.equal(haversineM(37.49805, 127.02795, 37.49805, 127.02795), 0);
  const d = haversineM(37.49805, 127.02795, 37.48445, 127.0341);
  assert.ok(d > 1500 && d < 2000, `distance=${d}`);
});

test("최근접 역: 환승 노선 합치고 동명 이역은 제외", () => {
  const stations = [
    ["강남", "2호선", 37.49805, 127.02795],
    ["강남", "신분당선", 37.49739, 127.02788],
    ["양재(서초구청)", "신분당선", 37.48445, 127.0341],
    ["종합운동장", "부산 도시철도 3호선", 35.189, 129.06],
    ["종합운동장", "9호선", 37.511, 127.073],
  ];
  const near = nearestStation(stations, 37.498, 127.028);
  assert.equal(near.name, "강남");
  assert.deepEqual(near.lines.sort(), ["2호선", "신분당선"]);
  assert.ok(near.distanceM < 200);
  const busan = nearestStation(stations, 35.189, 129.06);
  assert.deepEqual(busan.lines, ["부산 도시철도 3호선"]);
  assert.equal(nearestStation([], 37.5, 127), null);
  assert.equal(nearestStation(stations, Number.NaN, 127), null);
});

test("거리·역명 표시", () => {
  assert.equal(formatDistanceM(643), "약 640m");
  assert.equal(formatDistanceM(2540), "약 2.5km");
  assert.equal(stationDisplayName("강남"), "강남역");
  assert.equal(stationDisplayName("광주송정역"), "광주송정역");
  assert.equal(stationDisplayName("양재(서초구청)"), "양재(서초구청)");
});

test("stations-data.json: 출처 메타와 좌표 범위", () => {
  const data = JSON.parse(
    readFileSync(new URL("../src/stations-data.json", import.meta.url), "utf8"),
  );
  assert.match(data.meta.source, /전국도시철도역사정보표준데이터/);
  assert.equal(data.meta.asOf, "2026-06-30");
  assert.ok(data.stations.length > 1000, `stations=${data.stations.length}`);
  for (const [name, line, lat, lng] of data.stations) {
    assert.ok(name && line, "역명·노선 비어 있음");
    assert.ok(lat >= 33 && lat <= 39.5 && lng >= 124 && lng <= 132,
      `좌표 범위 밖: ${name} ${lat},${lng}`);
  }
  // 무학아파트 시드 좌표(37.48118676, 126.93864759) 최근접은 봉천역이어야 한다.
  const near = nearestStation(data.stations, 37.48118676, 126.93864759);
  assert.equal(near.name, "봉천");
  assert.ok(near.distanceM > 100 && near.distanceM < 1500, `distance=${near.distanceM}`);
});
