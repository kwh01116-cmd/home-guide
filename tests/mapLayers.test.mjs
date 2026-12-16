import assert from "node:assert/strict";
import test from "node:test";
import {
  nearestSchoolsByLevel,
  nearestStationMarkers,
  schoolsInBounds,
} from "../src/mapLayers.ts";

const bounds = { south: 37.47, west: 126.93, north: 37.49, east: 126.96 };

test("nearestStationMarkers: 단지별 최근접 역만, 같은 역은 합침", () => {
  const stations = [
    ["봉천", "2호선", 37.4823, 126.9419],
    ["봉천", "신림선", 37.4825, 126.9421],
    ["서울대입구", "2호선", 37.4812, 126.9527],
    ["강남", "2호선", 37.4979, 127.0276],
  ];
  const markers = nearestStationMarkers(stations, [
    { name: "단지A", lat: 37.482, lng: 126.942 },
    { name: "단지B", lat: 37.483, lng: 126.943 },
    { name: "단지C", lat: 37.481, lng: 126.953 },
  ]);
  // 화면 안 역 전부가 아니라 단지 기준 최근접 2곳만 남는다.
  assert.equal(markers.length, 2);
  const bongcheon = markers.find((m) => m.name === "봉천");
  assert.deepEqual(bongcheon.lines, ["2호선", "신림선"]);
  assert.equal(bongcheon.forName, "단지A");
  assert.equal(bongcheon.extraCount, 1);
  assert.ok(bongcheon.distanceM < 200);
  assert.equal(markers.find((m) => m.name === "서울대입구").extraCount, 0);
});

test("nearestStationMarkers: 단지가 없으면 역 핀도 없음", () => {
  assert.deepEqual(
    nearestStationMarkers([["봉천", "2호선", 37.4823, 126.9419]], []),
    [],
  );
});

test("nearestSchoolsByLevel: 학교급별 최근접, 없는 급은 제외", () => {
  const schools = [
    ["가까운초", "초", 37.481, 126.945],
    ["먼초", "초", 37.49, 126.96],
    ["가까운중", "중", 37.482, 126.946],
    ["특수학교", "특수", 37.4801, 126.9451],
  ];
  const result = nearestSchoolsByLevel(schools, 37.48, 126.945);
  assert.deepEqual(
    result.map((s) => s.name),
    ["가까운초", "가까운중"],
  );
  assert.ok(result[0].distanceM < 200);
});

test("schoolsInBounds: 범위 안만, cap 적용", () => {
  const schools = [
    ["안초", "초", 37.481, 126.945],
    ["밖초", "초", 37.6, 127.1],
  ];
  assert.deepEqual(
    schoolsInBounds(schools, bounds).map((s) => s.name),
    ["안초"],
  );
});

import schoolsData from "../src/schools-data.json" with { type: "json" };

test("schools-data.json: 실제 표준데이터 형식 [이름, 0/1/2, 위도, 경도]", () => {
  assert.ok(schoolsData.schools.length > 10000);
  assert.match(schoolsData.url, /15021148/);
  const levels = new Set(schoolsData.schools.map((s) => s[1]));
  assert.deepEqual([...levels].sort(), [0, 1, 2]);
  for (const [name, , lat, lng] of schoolsData.schools.slice(0, 50)) {
    assert.ok(name.length > 0 && lat > 33 && lat < 39 && lng > 124 && lng < 132);
  }
});
