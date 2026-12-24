import assert from "node:assert/strict";
import test from "node:test";

import { budgetChoicesForCeiling } from "../src/budgetChoices.ts";

test("찾기 예산 선택지는 앱 계산 기준 상한부터 근처 금액만 제시한다", () => {
  assert.deepEqual(budgetChoicesForCeiling(16_315), [
    16_315,
    14_500,
    13_000,
    11_500,
  ]);
  assert.deepEqual(budgetChoicesForCeiling(70_000), [
    70_000,
    63_000,
    56_000,
    49_000,
  ]);
});

test("상한이 낮아도 선택지가 상한의 70% 아래로 내려가지 않는다", () => {
  assert.deepEqual(budgetChoicesForCeiling(9_000), [9_000, 8_000, 7_000]);
  assert.deepEqual(budgetChoicesForCeiling(6_000), [6_000, 5_000]);
});

test("상한을 계산할 수 없으면 선택지를 만들지 않는다", () => {
  assert.deepEqual(budgetChoicesForCeiling(0), []);
  assert.deepEqual(budgetChoicesForCeiling(Number.NaN), []);
});
