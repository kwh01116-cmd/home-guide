/**
 * 검색 조건·후보 필터·초안 저장 테스트 (src/find.ts 순수 함수).
 * 실행: npm test
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  candidateMatchesPrefs,
  chipsFromPrefs,
  districtLabel,
  hillOfCandidate,
  parseAddDraftSnapshot,
  prefsFromChips,
  searchPhrase,
} from "../src/find.ts";

test("검색 조건 칩 인코딩 왕복 (무관 포함)", () => {
  const prefs = {
    sido: "seoul",
    districts: ["동작구", "관악구"],
    budgetMinMan: 0,
    budgetMan: 65_000,
    rooms: 3,
    walkMin: 10,
    avoids: ["언덕"],
    housingTypes: ["apartment"],
  };
  assert.deepEqual(prefsFromChips(chipsFromPrefs(prefs)), prefs);

  const any = { sido: "seoul", districts: [], budgetMinMan: 0, budgetMan: 0, rooms: 0, walkMin: 0, avoids: [], housingTypes: [] };
  assert.deepEqual(prefsFromChips(chipsFromPrefs(any)), any);

  // 상담 확장 피할 조건도 보존된다.
  const consultAvoid = { ...prefs, avoids: ["언덕", "소음"] };
  assert.deepEqual(prefsFromChips(chipsFromPrefs(consultAvoid)).avoids, ["언덕", "소음"]);

  // 만원 단위 예산도 손실 없이 돌아온다.
  const odd = { ...prefs, budgetMan: 65_432 };
  assert.equal(prefsFromChips(chipsFromPrefs(odd)).budgetMan, 65_432);
});

test("구버전 칩도 그대로 읽힌다", () => {
  const prefs = prefsFromChips(["동작·관악", "7억 이하", "방 3개", "역 도보 10분", "언덕 기피"]);
  assert.deepEqual(prefs.districts, ["동작구", "관악구"]);
  assert.equal(prefs.budgetMan, 70_000);
  assert.equal(prefs.rooms, 3);
  assert.equal(prefs.walkMin, 10);
  assert.deepEqual(prefs.avoids, ["언덕"]);
  // 유형 칩이 없던 기존 조건은 전체로 읽힌다.
  assert.deepEqual(prefs.housingTypes, []);
});

const PREFS = {
  districts: ["관악구"],
  budgetMan: 70_000,
  rooms: 3,
  walkMin: 10,
  avoids: ["언덕"],
  housingTypes: [],
};

test("필터: 확정 위반만 숨기고 미확인은 표시하며 통과", () => {
  const ok = candidateMatchesPrefs(
    { priceMan: 65_000, rooms: 3, stationWalkMin: 5, address: "관악구 봉천동", hill: false },
    PREFS,
  );
  assert.equal(ok.matches, true);
  assert.deepEqual(ok.failures, []);

  const over = candidateMatchesPrefs(
    { priceMan: 80_000, rooms: 2, stationWalkMin: 15, address: "강남구 역삼동", hill: true },
    PREFS,
  );
  assert.equal(over.matches, false);
  assert.equal(over.failures.length, 5);

  const unknown = candidateMatchesPrefs(
    { priceMan: 65_000, address: "관악구 봉천동" },
    PREFS,
  );
  assert.equal(unknown.matches, true);
  assert.ok(unknown.unknowns.map((f) => f.text).includes("방 수 미확인"));
  assert.ok(unknown.unknowns.map((f) => f.text).includes("역 도보 미확인"));
  assert.ok(unknown.unknowns.map((f) => f.text).includes("언덕 여부 미확인"));
});

test("언덕 추정: 명시값 우선, 설명 표기 보조", () => {
  assert.equal(hillOfCandidate({ hill: false, weakness: "언덕" }), false);
  assert.equal(hillOfCandidate({ weakness: "언덕 최상단 · 역 11분" }), true);
  assert.equal(hillOfCandidate({ strength: "평지 · 초등학교 인접" }), false);
  assert.equal(hillOfCandidate({ strength: "역 도보 5분" }), null);
});

test("초안 스냅샷: 복원·빈 초안·깨진 JSON", () => {
  const raw = JSON.stringify({
    v: 1,
    mode: "link",
    paste: "",
    link: "https://example.com/a",
    priceText: "6억5천",
    tradeText: "",
    draft: { name: "○○아파트", priceMan: 65_000 },
    savedAt: "2026-12-14T00:00:00.000Z",
  });
  const snap = parseAddDraftSnapshot(raw);
  assert.equal(snap.mode, "link");
  assert.equal(snap.draft.name, "○○아파트");

  assert.equal(parseAddDraftSnapshot(null), null);
  assert.equal(parseAddDraftSnapshot("{깨진"), null);
  assert.equal(
    parseAddDraftSnapshot(JSON.stringify({ mode: "text", paste: "", link: "", priceText: "", draft: {} })),
    null,
  );
});


test("검색 문구: 방 무관이면 방0이 들어가지 않는다", () => {
  const phrase = searchPhrase({
    districts: ["관악구"], budgetMan: 0, rooms: 0, walkMin: 0, avoids: [],
  });
  assert.ok(!phrase.includes("방0"));
});

test("피할 조건 저층·북향이 후보 필터에 반영된다", () => {
  const prefs = {
    districts: [], budgetMan: 0, rooms: 0, walkMin: 0, avoids: ["저층", "북향"],
  };
  const low = candidateMatchesPrefs(
    { address: "관악구 봉천동", priceMan: 50_000, floor: "저층/14층", orientation: "남동향" },
    prefs,
  );
  assert.equal(low.matches, false);
  assert.ok(low.failures.map((f) => f.text).includes("저층"));
  const north = candidateMatchesPrefs(
    { address: "관악구 봉천동", priceMan: 50_000, floor: "10층/14층", orientation: "북향" },
    prefs,
  );
  assert.equal(north.matches, false);
  assert.ok(north.failures.map((f) => f.text).includes("북향"));
});


test("지역 미선택은 서울 전역이다 (관악 기본값 강제 없음)", () => {
  assert.deepEqual(prefsFromChips([]).districts, []);
  assert.deepEqual(prefsFromChips(["지역 서울 전역", "7억 이하"]).districts, []);
  assert.deepEqual(prefsFromChips(["지역 무관"]).districts, []);
  assert.equal(districtLabel([]), "서울 전역");
  assert.equal(districtLabel(["관악구"]), "관악구");
  const any = { sido: "seoul", districts: [], budgetMinMan: 0, budgetMan: 70_000, rooms: 3, walkMin: 10, avoids: [], housingTypes: [] };
  assert.ok(chipsFromPrefs(any).includes("지역 서울 전역"));
  assert.deepEqual(prefsFromChips(chipsFromPrefs(any)), any);
  assert.ok(searchPhrase(any).startsWith("서울 전역 "));
});

test("필터: 서울 전역이면 서울 어느 구든 통과, 서울 밖은 위반", () => {
  const prefs = { districts: [], budgetMan: 0, rooms: 0, walkMin: 0, avoids: [], housingTypes: [] };
  assert.equal(
    candidateMatchesPrefs({ address: "강남구 역삼동", priceMan: 50_000 }, prefs).matches,
    true,
  );
  const outside = candidateMatchesPrefs(
    { address: "경기도 성남시 분당구", priceMan: 50_000 },
    prefs,
  );
  assert.equal(outside.matches, false);
  assert.ok(outside.failures.map((f) => f.text).includes("서울 전역 밖"));
  const unknown = candidateMatchesPrefs({ address: "", priceMan: 50_000 }, prefs);
  assert.equal(unknown.matches, true);
  assert.ok(unknown.unknowns.map((f) => f.text).includes("지역 미확인"));
});
