// 실거래 제안 거르기: 목록과 덱이 같은 공유 함수를 쓰고, 덱 기본은
// 40㎡ 이상·유형 확인된 그룹만 대표 40㎡ 이상 변형으로 보여준다.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DISCOVER_MIN_AREA_SQM,
  defaultSuggestionFilter,
  representativeAtLeast,
} from "../src/discoverFilter.ts";

// 부족액 비교자 대역: 가격이 쌀수록 부족액이 적다고 본다.
const byShortfall = (a, b) => a.priceMan - b.priceMan;
const variant = (name, areaSqm, priceMan) => ({ name, areaSqm, priceMan });
const group = (...variants) => ({ variants });

const deckHidden = (g) =>
  defaultSuggestionFilter(g, {
    minAreaOn: true,
    knownTypeOn: true,
    byShortfall,
    representativeMode: "atLeast",
  });
const listHidden = (g) =>
  defaultSuggestionFilter(g, { minAreaOn: true, knownTypeOn: true, byShortfall });

test("기준 면적은 40㎡", () => {
  assert.equal(DISCOVER_MIN_AREA_SQM, 40);
});

test("15/13/59/84 혼합: 덱에는 59/84만 부족액순으로 남는다", () => {
  const groups = [
    group(variant("강동큐브2차", 15.12, 21000)),
    group(variant("연희자이엘라", 13.642, 24000)),
    group(variant("무학아파트", 59.9, 52000)),
    group(variant("신봉아파트", 84.9, 61000)),
  ];
  const shown = groups
    .filter((g) => !deckHidden(g))
    .map((g) => representativeAtLeast(g, DISCOVER_MIN_AREA_SQM, byShortfall))
    .sort(byShortfall);
  assert.deepEqual(shown.map((s) => s.areaSqm), [59.9, 84.9]);
});

test("한 단지 33/59: 덱 대표는 40㎡ 이상인 59㎡형", () => {
  const g = group(
    variant("무학아파트", 33.1, 39000),
    variant("무학아파트", 59.9, 52000),
  );
  assert.equal(deckHidden(g), false);
  assert.equal(
    representativeAtLeast(g, DISCOVER_MIN_AREA_SQM, byShortfall).areaSqm,
    59.9,
  );
});

test("24㎡ 단일 유형 미확인: 기본 제외, 소형 포함 토글에서는 포함", () => {
  const g = group(variant("작은집", 24.5, 26000));
  assert.equal(deckHidden(g), true);
  assert.equal(
    defaultSuggestionFilter(g, {
      minAreaOn: false,
      knownTypeOn: false,
      byShortfall,
      representativeMode: "atLeast",
    }),
    false,
  );
  assert.equal(representativeAtLeast(g, DISCOVER_MIN_AREA_SQM, byShortfall), null);
});

test("목록 기존 동작 유지: 대표(부족액 최소)가 33㎡면 목록에서는 숨김", () => {
  const g = group(
    variant("무학아파트", 33.1, 39000),
    variant("무학아파트", 59.9, 52000),
  );
  assert.equal(listHidden(g), true);
  // 목록 거르기 토글을 끄면 보인다 (기존 칩 동작)
  assert.equal(
    defaultSuggestionFilter(g, { minAreaOn: false, knownTypeOn: true, byShortfall }),
    false,
  );
});

test("목록 hiddenByFilter와 덱이 동일 공유 함수를 쓴다 (회귀)", () => {
  const discover = readFileSync(
    new URL("../src/discover.tsx", import.meta.url),
    "utf8",
  );
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const deck = readFileSync(
    new URL("../src/swipeDeck.tsx", import.meta.url),
    "utf8",
  );
  assert.match(discover, /defaultSuggestionFilter\(group, \{ minAreaOn, knownTypeOn, byShortfall \}\)/);
  assert.match(app, /defaultSuggestionFilter\(group, \{/);
  assert.match(app, /representativeMode: "atLeast"/);
  assert.match(app, /representativeAtLeast\(/);
  assert.match(app, /㎡ 미만·유형 미확인 \$\{deckHiddenSmallCount\}곳은 제외했습니다/);
  // 소형 토글은 저장하지 않는 지역 상태, 카드에 소형 칩
  assert.match(app, /useState\(false\)/);
  assert.ok(!app.includes("deckIncludeSmall") || !/localStorage[^\n]*deckIncludeSmall/.test(app));
  assert.match(deck, /소형까지 포함해서 보기/);
  assert.match(deck, /목록에서 조건 바꾸기/);
  assert.match(deck, /소형 \{c\.areaSqm\}㎡/);
});
