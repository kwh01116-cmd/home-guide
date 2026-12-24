/**
 * 주거 유형 분류·필터 테스트 (src/housingType.ts 순수 함수).
 * 실행: npm test
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  classifyHousingType,
  housingTypeChipText,
  housingTypeMatches,
  needsNonApartmentCaution,
} from "../src/housingType.ts";
import { chipsFromPrefs, prefsFromChips } from "../src/find.ts";

test("전용 18㎡ + 타워 명칭은 오피스텔 추정", () => {
  const c = classifyHousingType("한강더퍼스트타워", 18.5);
  assert.equal(c.type, "officetel");
  assert.equal(c.estimated, true);
  assert.equal(housingTypeChipText(c), "오피스텔 추정");
  assert.equal(needsNonApartmentCaution(c), true);
});

test("일반 단지명 + 84㎡는 아파트", () => {
  const c = classifyHousingType("신봉아파트", 84.9);
  assert.equal(c.type, "apartment");
  assert.equal(c.estimated, false);
  assert.equal(housingTypeChipText(c), "아파트");
});

test("이름에 유형이 적혀 있으면 확정 표기", () => {
  assert.equal(classifyHousingType("역삼오피스텔", 40).type, "officetel");
  assert.equal(classifyHousingType("역삼오피스텔", 40).estimated, false);
  assert.equal(classifyHousingType("행복연립", 59).type, "villa");
  assert.equal(classifyHousingType("행복빌라", 59).type, "villa");
  assert.equal(classifyHousingType("행복다세대", 49).type, "multiplex");
  assert.equal(classifyHousingType("행복원룸", 20).type, "oneroom");
});

test("근거 약하면 유형 미확인으로 둔다", () => {
  // 소형이지만 명칭 신호 없음: 소형 아파트일 수도 있다.
  assert.equal(classifyHousingType("무학", 18).type, "unknown");
  // 타워 명칭이지만 면적 미상.
  assert.equal(classifyHousingType("한강타워", 0).type, "unknown");
  assert.equal(housingTypeChipText(classifyHousingType("무학", 18)), "유형 미확인");
});

test("유형 필터: 빈 선택은 전체, 미확인은 숨기지 않는다", () => {
  const apt = classifyHousingType("신봉아파트", 84);
  const offi = classifyHousingType("한강더퍼스트타워", 18.5);
  const unknown = classifyHousingType("무학", 18);
  assert.equal(housingTypeMatches(offi, []), true);
  assert.equal(housingTypeMatches(offi, undefined), true);
  assert.equal(housingTypeMatches(apt, ["apartment"]), true);
  assert.equal(housingTypeMatches(offi, ["apartment"]), false);
  assert.equal(housingTypeMatches(unknown, ["apartment"]), true);
});

test("유형 조건 칩 왕복 + 기존 저장 조건은 전체로 읽힌다", () => {
  const prefs = {
    sido: "seoul",
    districts: ["관악구"],
    budgetMinMan: 0,
    budgetMan: 70_000,
    rooms: 3,
    walkMin: 10,
    avoids: ["언덕"],
    housingTypes: ["apartment", "officetel"],
  };
  assert.deepEqual(prefsFromChips(chipsFromPrefs(prefs)), prefs);

  const all = { ...prefs, housingTypes: [] };
  assert.deepEqual(prefsFromChips(chipsFromPrefs(all)), all);

  // 유형 칩이 없던 구버전 저장 조건: 전체로 마이그레이션된다.
  const legacy = prefsFromChips(["동작·관악", "7억 이하", "방 3개", "역 도보 10분"]);
  assert.deepEqual(legacy.housingTypes, []);
});
