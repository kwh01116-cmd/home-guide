/**
 * 경기 확장 테스트: 지역 표·칩 왕복·전제 연동·백엔드 코드 해소·discover 경기.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  districtSelectionCount,
  districtSelectionLabel,
  GYEONGGI_ENTRIES,
  normalizeDistrictSelection,
  SEOUL_ENTRIES,
  entryByName,
  premiseForSelection,
} from "../src/regions.ts";
import {
  candidateMatchesPrefs,
  chipsFromPrefs,
  parseListing,
  platformSearches,
  prefsFromChips,
  searchPhrase,
} from "../src/find.ts";
import {
  bangGongjeManFor,
  conditionsForRegionSelection,
  evaluatePaths,
  priceLoanCapMan,
} from "../src/calc.ts";
import {
  GYEONGGI_LAWD_CODES,
  handleApiRequest,
  resolveLawdCd,
} from "../functions/_lib/api.ts";

const BASE = { cashMan: 5000, incomeMan: 6000, existingDebtMan: 0 };

test("지역 표: 서울 25 + 경기 47, 코드 중복 없음, 백엔드 표와 일치", () => {
  assert.equal(SEOUL_ENTRIES.length, 25);
  assert.equal(GYEONGGI_ENTRIES.length, 47);
  const codes = [...SEOUL_ENTRIES, ...GYEONGGI_ENTRIES].map((e) => e.code);
  assert.equal(new Set(codes).size, codes.length);
  for (const e of GYEONGGI_ENTRIES) {
    assert.equal(GYEONGGI_LAWD_CODES[e.name], e.code, e.name);
    assert.match(e.code, /^41\d{3}$/);
  }
  assert.equal(entryByName("성남 분당구").code, "41135");
  assert.equal(entryByName("수원 영통구").code, "41117");
  assert.equal(entryByName("화성 동탄구").code, "41597");
});

test("규제 판정: 경기 15곳만 규제, 나머지 비규제", () => {
  const regulated = GYEONGGI_ENTRIES.filter((e) => e.regulated).map((e) => e.name);
  assert.equal(regulated.length, 15);
  for (const name of ["과천시", "광명시", "의왕시", "하남시", "성남 분당구", "성남 수정구",
    "성남 중원구", "수원 영통구", "수원 장안구", "수원 팔달구", "안양 동안구",
    "용인 수지구", "화성 동탄구", "용인 기흥구", "구리시"]) {
    assert.ok(regulated.includes(name), name);
  }
  assert.equal(entryByName("수원 권선구").regulated, false);
  assert.equal(entryByName("고양 일산동구").regulated, false);
  assert.ok(SEOUL_ENTRIES.every((e) => e.regulated));
});

test("방공제 지역별 금액과 남양주·시흥 미확정", () => {
  const bang = (districtName) => bangGongjeManFor({ ...BASE, districtName });
  assert.equal(bang("관악구"), 5500);
  assert.equal(bang("서울 전역"), 5500);
  assert.equal(bang("성남 분당구"), 4800);
  assert.equal(bang("용인 수지구"), 4800);
  assert.equal(bang("김포시"), 4800);
  assert.equal(bang("안산 상록구"), 2800);
  assert.equal(bang("광주시"), 2800);
  assert.equal(bang("파주시"), 2800);
  assert.equal(bang("양평군"), 2500);
  assert.equal(bang("연천군"), 2500);
  assert.equal(bang("남양주시"), null); // 동 단위로 갈림
  assert.equal(bang("시흥시"), null);
  assert.equal(bang("경기 전역"), null);
});

test("전제 연동: 선택 지역이 region/regulated/districtName을 정한다", () => {
  const bundang = conditionsForRegionSelection(BASE, "gyeonggi", ["성남 분당구"]);
  assert.equal(bundang.region, "capital");
  assert.equal(bundang.regulated, true);
  assert.equal(bundang.districtName, "성남 분당구");

  const goyang = conditionsForRegionSelection(BASE, "gyeonggi", ["고양 일산동구"]);
  assert.equal(goyang.regulated, false);

  // 혼합·전역은 규제 확정 불가라 기존 값을 유지한다(수동 override 자리).
  const mixed = conditionsForRegionSelection(
    { ...BASE, regulated: false }, "gyeonggi", ["성남 분당구", "고양 일산동구"],
  );
  assert.equal(mixed.regulated, false);
  assert.equal(premiseForSelection("gyeonggi", []).regulated, null);
  assert.equal(premiseForSelection("seoul", []).regulated, true);
});

test("가격별 상한은 경기 비규제에도 적용, 전세 이자지원은 서울 전용", () => {
  assert.equal(priceLoanCapMan(140000, false, "capital"), 60000);
  assert.equal(priceLoanCapMan(200000, false, "capital"), 40000);
  const gyeonggi = conditionsForRegionSelection(BASE, "gyeonggi", ["고양 일산동구"]);
  const jeonse = evaluatePaths(gyeonggi, []).find((p) => p.id === "jeonse");
  // 보증금 미입력 시 3.3억 예시로 신혼 버팀목·은행을 분리해 보여주고,
  // 서울시 이자지원은 서울 전용이라 제외했다고 명시한다.
  assert.equal(jeonse.numberMan, 33000);
  assert.match(jeonse.numberLabel, /^보증금 /);
  assert.match(jeonse.detail, /신혼 현금/);
  assert.match(jeonse.detail, /서울 전용/);
  const seoul = evaluatePaths({ ...BASE, region: "seoul" }, []).find((p) => p.id === "jeonse");
  assert.ok(seoul.numberMan > 0);
});

test("칩 왕복: 경기 전역·시군구, 기존 서울 칩 하위호환", () => {
  const gyeonggiAll = {
    sido: "gyeonggi", districts: [], budgetMinMan: 0, budgetMan: 70000, rooms: 3,
    walkMin: 10, avoids: ["언덕"], housingTypes: [],
  };
  assert.ok(chipsFromPrefs(gyeonggiAll).includes("지역 경기 전역"));
  assert.deepEqual(prefsFromChips(chipsFromPrefs(gyeonggiAll)), gyeonggiAll);

  const bundang = { ...gyeonggiAll, districts: ["성남 분당구", "수원 영통구"] };
  assert.deepEqual(prefsFromChips(chipsFromPrefs(bundang)), bundang);

  // 기존 저장 칩은 그대로 서울로 읽힌다.
  const legacy = prefsFromChips(["지역 서울 전역", "7억 이하", "방 3개", "역 도보 10분", "언덕 기피"]);
  assert.equal(legacy.sido, "seoul");
  assert.deepEqual(legacy.districts, []);
  const legacyGu = prefsFromChips(["지역 동작구·관악구", "7억 이하"]);
  assert.equal(legacyGu.sido, "seoul");
  assert.deepEqual(legacyGu.districts, ["동작구", "관악구"]);
  const legacyBare = prefsFromChips(["동작·관악", "7억 이하", "방 3개", "역 도보 10분", "언덕 기피"]);
  assert.equal(legacyBare.sido, "seoul");
  assert.deepEqual(legacyBare.districts, ["동작구", "관악구"]);
});

test("검색 문구·플랫폼 링크 경기 반영", () => {
  const prefs = {
    sido: "gyeonggi", districts: ["성남 분당구"], budgetMinMan: 0, budgetMan: 70000,
    rooms: 3, walkMin: 10, avoids: [], housingTypes: [],
  };
  assert.ok(searchPhrase(prefs).startsWith("성남 분당구 "));
  const naver = platformSearches(prefs)[0];
  assert.match(decodeURIComponent(naver.href), /성남 분당구 아파트 네이버부동산 매물/);
  const all = platformSearches({ ...prefs, districts: [] })[0];
  assert.equal(all.label, "네이버 매물 검색 경기 전역");
});

test("후보 필터: 타 시도 위반, 행정주소 매칭", () => {
  const prefs = {
    sido: "gyeonggi", districts: ["성남 분당구"], budgetMinMan: 0, budgetMan: 0,
    rooms: 0, walkMin: 0, avoids: [], housingTypes: [],
  };
  assert.equal(candidateMatchesPrefs({ address: "경기도 성남시 분당구 정자동" }, prefs).matches, true);
  assert.equal(candidateMatchesPrefs({ address: "성남 분당구 정자동" }, prefs).matches, true);
  assert.equal(candidateMatchesPrefs({ address: "서울특별시 관악구 봉천동" }, prefs).matches, false);
  assert.equal(candidateMatchesPrefs({ address: "경기도 수원시 영통구" }, prefs).matches, false);

  const gyeonggiAll = { ...prefs, districts: [] };
  assert.equal(candidateMatchesPrefs({ address: "경기도 양평군 양평읍" }, gyeonggiAll).matches, true);
  assert.equal(candidateMatchesPrefs({ address: "관악구 봉천동" }, gyeonggiAll).matches, false);

  const seoulAll = { ...prefs, sido: "seoul", districts: [] };
  assert.equal(candidateMatchesPrefs({ address: "경기도 성남시 분당구" }, seoulAll).matches, false);
  assert.equal(candidateMatchesPrefs({ address: "관악구 봉천동" }, seoulAll).matches, true);
});

test("붙여넣기 파서: 경기 주소 인식, 광주광역시 오인 없음", () => {
  const parsed = parseListing("경기도 성남시 분당구 정자동 파크뷰아파트 매매 9억 전용 84㎡ 방3");
  assert.equal(parsed.district, "성남 분당구");
  assert.match(parsed.address, /경기도 성남시 분당구/);
  const gwangjuMetro = parseListing("광주광역시 서구 치평동 아파트 매매 5억 전용 84㎡");
  assert.notEqual(gwangjuMetro.district, "광주시");
});

test("백엔드 resolveLawdCd: 경기 이름·행정주소·코드·이름 충돌", () => {
  assert.deepEqual(resolveLawdCd("성남 분당구"), { lawdCd: "41135", district: "성남 분당구" });
  assert.deepEqual(resolveLawdCd(undefined, "경기도 수원시 영통구 영통동"), { lawdCd: "41117", district: "수원 영통구" });
  assert.deepEqual(resolveLawdCd("41135"), { lawdCd: "41135", district: "성남 분당구" });
  assert.deepEqual(resolveLawdCd("과천시"), { lawdCd: "41290", district: "과천시" });
  assert.deepEqual(resolveLawdCd("관악구"), { lawdCd: "11620", district: "관악구" });
  assert.deepEqual(resolveLawdCd("화성 동탄구"), { lawdCd: "41597", district: "화성 동탄구" });
  assert.deepEqual(resolveLawdCd("광주광역시 서구"), { lawdCd: "12240", district: "광주 서구" }); // 전남광주통합특별시 코드로 해소, 경기 광주시 아님
  assert.equal(resolveLawdCd("없는구"), null);
});

function apiRequest(path, body) {
  return new Request(`https://example.test${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("discover 경기: 전역·시군구 모두 키 없음 503까지 도달, 잘못된 지역만 400", async () => {
  const all = await handleApiRequest(
    apiRequest("/api/discover", { sido: "gyeonggi", districts: [], budgetMinMan: 0, budgetMan: 70000 }), {},
  );
  assert.equal(all.status, 503);
  const named = await handleApiRequest(
    apiRequest("/api/discover", { sido: "gyeonggi", districts: ["성남 분당구"], budgetMinMan: 0, budgetMan: 70000 }), {},
  );
  assert.equal(named.status, 503);
  const bad = await handleApiRequest(
    apiRequest("/api/discover", { districts: ["없는구"] }), {},
  );
  assert.equal(bad.status, 400);
});

test("trades/rents 경기 지역 해소 (키 없음 상태까지)", async () => {
  const trades = await handleApiRequest(
    apiRequest("/api/trades", { name: "파크뷰", district: "성남 분당구", months: 1 }), {},
  );
  assert.equal(trades.status, 503); // 지역 해소 성공 → 키 없음
  const rents = await handleApiRequest(
    apiRequest("/api/rents", { districts: ["수원 영통구"], budgetMan: 40000, months: 1 }), {},
  );
  assert.equal(rents.status, 200);
  const body = await rents.json();
  assert.deepEqual(body.districts, ["수원 영통구"]);
});

test("시군구 다중 선택 정규화: 빈 배열=전체, 중복·시도 밖 제거, 전부 고르면 전체로 접힘", () => {
  assert.deepEqual(normalizeDistrictSelection("seoul", []), []);
  assert.equal(districtSelectionLabel("seoul", []), "서울 전역");
  assert.equal(districtSelectionCount("seoul", []), 25);
  // 중복·시도 밖 이름은 버리고 시도 표 순서를 따른다.
  assert.deepEqual(
    normalizeDistrictSelection("seoul", ["동작구", "관악구", "동작구", "해운대구"]),
    ["동작구", "관악구"],
  );
  assert.equal(
    districtSelectionLabel("seoul", ["관악구", "동작구", "강남구", "서초구"]),
    "동작구 외 3개",
  );
  assert.equal(districtSelectionCount("seoul", ["관악구", "동작구"]), 2);
  // 25개를 전부 골라도 전역(빈 배열)과 같은 선택이다.
  const all = SEOUL_ENTRIES.map((e) => e.name);
  assert.deepEqual(normalizeDistrictSelection("seoul", all), []);
  assert.equal(districtSelectionCount("gyeonggi", []), 47);
});
