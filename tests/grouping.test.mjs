import assert from "node:assert/strict";
import test from "node:test";

import { groupByComplex, normalizeComplexName } from "../src/grouping.ts";

test("같은 단지 면적형은 하나로 묶이고 면적 오름차순이다", () => {
  const items = [
    { name: "THE청아진", district: "관악구", dong: "봉천동", areaSqm: 59 },
    { name: "THE 청아진", district: "관악구", dong: "봉천동", areaSqm: 39 },
    { name: "다른단지", district: "관악구", dong: "봉천동", areaSqm: 84 },
    { name: "THE청아진", district: "동작구", dong: "상도동", areaSqm: 59 },
  ];
  const groups = groupByComplex(items, {
    name: (x) => x.name,
    district: (x) => x.district,
    dong: (x) => x.dong,
    areaSqm: (x) => x.areaSqm,
  });
  assert.equal(groups.length, 3);
  assert.deepEqual(groups[0].variants.map((x) => x.areaSqm), [39, 59]);
});

test("아파트 접미사 차이는 같은 단지로 본다", () => {
  assert.equal(normalizeComplexName("신봉아파트"), normalizeComplexName("신봉"));
});
