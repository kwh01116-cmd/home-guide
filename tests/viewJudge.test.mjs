// 단지 조망·일조·소음 판정 (2026-12-24 Kim 지시 3단계)
// 근거 없는 판정은 지어내지 않고 "확인 필요"로 남기는지, 태양 위치 근사가
// 알려진 값(서울 동지 정오 고도 약 29도, 방위 남쪽)과 맞는지 검증한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  directSunHours,
  floorBand,
  judgeViewSunNoise,
  parseFloor,
  parseOrientation,
  sunPosition,
} from "../src/viewJudge.ts";
import { dongsFromTitleItems } from "../functions/_lib/api.ts";

const SEOUL = { lat: 37.57, lng: 126.98 };
const base = {
  orientation: null,
  floor: null,
  totalFloor: null,
  buildingCoverageRatio: null,
  households: null,
  buildings: null,
  stationWalkMin: null,
  lat: null,
  lng: null,
};

test("향·층 표기 파싱", () => {
  assert.equal(parseOrientation("남동향"), "남동향");
  assert.equal(parseOrientation("남향(거실 기준)"), "남향");
  assert.equal(parseOrientation(""), null);
  assert.equal(parseOrientation("미확인"), null);
  assert.deepEqual(parseFloor("3층/7층"), { floor: 3, total: 7, band: "mid" });
  assert.deepEqual(parseFloor("저층/14층"), { floor: null, total: 14, band: "low" });
  assert.deepEqual(parseFloor("고층/18층"), { floor: null, total: 18, band: "high" });
  assert.deepEqual(parseFloor(""), { floor: null, total: null, band: null });
  assert.equal(floorBand(2, 14), "low");
  assert.equal(floorBand(12, 15), "high");
});

test("태양 위치 근사: 서울 동지 정오 고도·방위", () => {
  const noon = sunPosition(SEOUL.lat, SEOUL.lng, 355, 12);
  assert.ok(noon.altitudeDeg > 26 && noon.altitudeDeg < 32, `고도 ${noon.altitudeDeg}`);
  assert.ok(noon.azimuthDeg > 160 && noon.azimuthDeg < 185, `방위 ${noon.azimuthDeg}`);
  const morning = sunPosition(SEOUL.lat, SEOUL.lng, 80, 9);
  assert.ok(morning.azimuthDeg > 100 && morning.azimuthDeg < 130);
  // 북향 창은 동지 직사광 0, 남향이 가장 길다
  assert.equal(directSunHours(SEOUL.lat, SEOUL.lng, 0, 355), 0);
  assert.ok(
    directSunHours(SEOUL.lat, SEOUL.lng, 180, 355) >
      directSunHours(SEOUL.lat, SEOUL.lng, 90, 355),
  );
});

test("근거 없으면 확인 필요, 결론은 해요체 한 줄", () => {
  const r = judgeViewSunNoise(base);
  assert.equal(r.conclusion, "향·층 정보가 없어 조망·일조는 현장 확인이 필요해요.");
  assert.ok(r.rows.every((row) => row.chip === "확인 필요" || row.key === "noise"));
  assert.equal(r.sunHours, null);
});

test("남동향 저층: 오전 일조·조망 가림·소음 포인트", () => {
  const r = judgeViewSunNoise({
    ...base,
    orientation: "남동향",
    floor: 2,
    totalFloor: 14,
    buildingCoverageRatio: 22,
    households: 800,
    buildings: 8,
    stationWalkMin: 4,
    ...SEOUL,
  });
  assert.match(r.conclusion, /오전이 강하고 오후가 약하고, 조망은 저층이라/);
  const byKey = Object.fromEntries(r.rows.map((row) => [row.key, row]));
  assert.equal(byKey.view.chip, "가림 가능성");
  assert.match(byKey.sun.basis, /동지 직사광 약 [0-9.]+시간/);
  assert.match(byKey.sun.basis, /앞동 차폐 미반영 근사/);
  assert.equal(byKey.noise.chip, "확인 포인트");
});

test("층·향을 바꾸면 판정이 바뀐다 (3단계 인터랙션 근거)", () => {
  const low = judgeViewSunNoise({ ...base, orientation: "북향", floor: 2, totalFloor: 15, ...SEOUL });
  const high = judgeViewSunNoise({ ...base, orientation: "남향", floor: 13, totalFloor: 15, ...SEOUL });
  assert.equal(low.rows.find((r) => r.key === "sun").chip, "약함");
  assert.equal(high.rows.find((r) => r.key === "sun").chip, "트임");
  assert.equal(high.rows.find((r) => r.key === "view").chip, "트일 가능성");
  assert.notEqual(low.conclusion, high.conclusion);
});

test("좌표 없으면 직사광 시간을 지어내지 않는다", () => {
  const r = judgeViewSunNoise({ ...base, orientation: "남향", floor: 8, totalFloor: 15 });
  assert.equal(r.sunHours, null);
  assert.match(r.rows.find((row) => row.key === "sun").basis, /계산하지 않음/);
});

test("건축물대장 표제부 동별 행 정규화", () => {
  const dongs = dongsFromTitleItems([
    { dongNm: "102동", grndFlrCnt: "15", heit: "44.5" },
    { dongNm: "101동", grndFlrCnt: "12", heit: "0" },
    { dongNm: "관리동", grndFlrCnt: "", heit: "" },
  ]);
  assert.deepEqual(dongs, [
    { name: "101동", floors: 12, heightM: null },
    { name: "102동", floors: 15, heightM: 44.5 },
  ]);
});
