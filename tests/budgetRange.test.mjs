import assert from "node:assert/strict";
import test from "node:test";

import {
  budgetHandleValues,
  budgetRangeDomain,
  budgetValueAtRatio,
  commitBudgetRange,
  snapBudgetValue,
} from "../src/budgetRange.ts";
import {
  candidateMatchesPrefs,
  chipsFromPrefs,
  prefsFromChips,
  searchPhrase,
} from "../src/find.ts";

test("슬라이더 구간은 앱 계산 기준 상한이 오른쪽 끝, 왼쪽 끝은 상한의 70% 아래로 안 내려간다", () => {
  assert.deepEqual(budgetRangeDomain(70_000), {
    floorMan: 49_000,
    ceilingMan: 70_000,
  });
  // 16,315의 70% = 11,420.5 → 500만원 단위로 올린 11,500이 왼쪽 끝.
  assert.deepEqual(budgetRangeDomain(16_315), {
    floorMan: 11_500,
    ceilingMan: 16_315,
  });
  assert.equal(budgetRangeDomain(0), null);
  assert.equal(budgetRangeDomain(undefined), null);
  assert.equal(budgetRangeDomain(Number.NaN), null);
});

test("드래그 위치는 500만원 단위로 맞추고 구간 밖으로 나가지 않는다", () => {
  const domain = budgetRangeDomain(70_000);
  assert.equal(budgetValueAtRatio(0, domain), 49_000);
  assert.equal(budgetValueAtRatio(1, domain), 70_000);
  assert.equal(budgetValueAtRatio(0.5, domain), 59_500);
  assert.equal(budgetValueAtRatio(-1, domain), 49_000);
  assert.equal(budgetValueAtRatio(2, domain), 70_000);
  assert.equal(snapBudgetValue(59_740, domain), 59_500);
  assert.equal(snapBudgetValue(59_760, domain), 60_000);
});

test("무관 조건은 손잡이를 움직이지 않으면 끝에 닿아 있어도 무관 그대로다", () => {
  const domain = budgetRangeDomain(70_000);
  const any = { budgetMinMan: 0, budgetMan: 0 };
  assert.deepEqual(budgetHandleValues(any, domain), {
    minMan: 49_000,
    maxMan: 70_000,
  });
  assert.deepEqual(
    commitBudgetRange(any, { minMan: 49_000, maxMan: 70_000 }, domain, {
      min: false,
      max: false,
    }),
    any,
  );
  // 한쪽만 움직이면 다른 쪽 무관은 그대로 남는다.
  assert.deepEqual(
    commitBudgetRange(any, { minMan: 56_000, maxMan: 70_000 }, domain, {
      min: true,
      max: false,
    }),
    { budgetMinMan: 56_000, budgetMan: 0 },
  );
  assert.deepEqual(
    commitBudgetRange(any, { minMan: 49_000, maxMan: 63_000 }, domain, {
      min: false,
      max: true,
    }),
    { budgetMinMan: 0, budgetMan: 63_000 },
  );
  // 움직였다가 끝까지 되돌리면 끝값이 명시 조건이 된다.
  assert.deepEqual(
    commitBudgetRange(any, { minMan: 49_000, maxMan: 70_000 }, domain, {
      min: true,
      max: true,
    }),
    { budgetMinMan: 49_000, budgetMan: 70_000 },
  );
});

test("구간 밖 직접 입력값은 슬라이더를 건드리지 않으면 보존된다", () => {
  const domain = budgetRangeDomain(70_000);
  const outside = { budgetMinMan: 30_000, budgetMan: 90_000 };
  // 표시 위치는 끝에 붙지만 값 자체는 그대로다.
  assert.deepEqual(budgetHandleValues(outside, domain), {
    minMan: 49_000,
    maxMan: 70_000,
  });
  assert.deepEqual(
    commitBudgetRange(outside, { minMan: 49_000, maxMan: 63_000 }, domain, {
      min: false,
      max: true,
    }),
    { budgetMinMan: 30_000, budgetMan: 63_000 },
  );
});

test("하한 칩이 없는 기존 저장 조건은 하한 없음으로 읽히고, 하한은 왕복 보존된다", () => {
  const legacy = prefsFromChips(["지역 서울 전역", "7억 이하", "방 무관", "도보 무관"]);
  assert.equal(legacy.budgetMinMan, 0);
  assert.equal(legacy.budgetMan, 70_000);

  const prefs = {
    sido: "seoul",
    districts: ["관악구"],
    budgetMinMan: 49_000,
    budgetMan: 70_000,
    rooms: 3,
    walkMin: 10,
    avoids: [],
    housingTypes: [],
  };
  assert.deepEqual(prefsFromChips(chipsFromPrefs(prefs)), prefs);

  // 상한 무관 + 하한만 있는 조건도 왕복된다.
  const minOnly = { ...prefs, budgetMan: 0 };
  assert.deepEqual(prefsFromChips(chipsFromPrefs(minOnly)), minOnly);

  // 하한이 상한을 넘은 저장값은 상한까지로 맞춰 읽는다.
  const inverted = prefsFromChips(["7억 이하", "예산 하한 90000만원"]);
  assert.equal(inverted.budgetMinMan, 70_000);
});

test("예산 하한보다 싼 후보는 조건 불일치, 하한이 없으면 기존처럼 통과한다", () => {
  const base = {
    sido: "seoul",
    districts: [],
    budgetMinMan: 49_000,
    budgetMan: 70_000,
    rooms: 0,
    walkMin: 0,
    avoids: [],
    housingTypes: [],
  };
  const cheap = { name: "싼집", address: "서울 관악구", priceMan: 40_000 };
  const inRange = { name: "범위집", address: "서울 관악구", priceMan: 60_000 };
  assert.equal(candidateMatchesPrefs(cheap, base).matches, false);
  assert.equal(
    candidateMatchesPrefs(cheap, base).failures[0].code,
    "match:under-budget-min",
  );
  assert.equal(candidateMatchesPrefs(inRange, base).matches, true);
  assert.equal(
    candidateMatchesPrefs(cheap, { ...base, budgetMinMan: 0 }).matches,
    true,
  );
});

test("검색 문구에 예산 범위가 들어간다", () => {
  const prefs = {
    sido: "seoul",
    districts: ["관악구"],
    budgetMinMan: 49_000,
    budgetMan: 70_000,
    rooms: 3,
    walkMin: 10,
    avoids: [],
    housingTypes: [],
  };
  assert.ok(searchPhrase(prefs).includes("4.9억~7억"));
  assert.ok(searchPhrase({ ...prefs, budgetMan: 0 }).includes("4.9억 이상"));
  assert.ok(
    searchPhrase({ ...prefs, budgetMinMan: 0 }).includes("7억 이하"),
  );
});
