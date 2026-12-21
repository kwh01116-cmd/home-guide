/**
 * 실거래 단지 제안 범위 테스트 — "예산 무관"이 무제한 조회로 이어져
 * 부족액 수십억 단지가 추천되던 버그(2026-12-19) 재발 방지.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  ceilingForConditions,
  DEFAULT_CONDITIONS,
  evaluateCandidate,
} from "../src/calc.ts";
import {
  DISCOVER_SAVING_MONTHS,
  discoverBudgetMan,
  discoverHeadline,
  discoverPriceCapMan,
  discoverShortfallCapMan,
  withinDiscoverRange,
} from "../src/discoverRange.ts";

// 공개 예시 조건(현금 5,000만·연소득 6,000만·월 저축 200만)
const example = DEFAULT_CONDITIONS;

test("부족액 상한은 월 저축 36개월분이다", () => {
  assert.equal(DISCOVER_SAVING_MONTHS, 36);
  assert.equal(discoverShortfallCapMan(example), 200 * 36);
  assert.equal(
    discoverShortfallCapMan({ ...example, monthlySavingMan: 0 }),
    0,
  );
});

test("예산 무관(0)이어도 조회 예산은 닿는 범위 상한으로 바뀐다", () => {
  const budget = discoverBudgetMan(0, example);
  assert.ok(budget > 0, "0을 보내면 서버 중앙값 필터가 꺼진다");
  assert.equal(budget, discoverPriceCapMan(example));
  // 상한 가격은 부족액이 범위 안에 드는 가장 비싼 가격이다.
  assert.ok(
    evaluateCandidate(budget, example).shortfallMan <=
      discoverShortfallCapMan(example),
  );
  assert.ok(
    evaluateCandidate(budget + 1, example).shortfallMan >
      discoverShortfallCapMan(example),
  );
  // 매수 상한보다는 높다(저축 후 사기 후보를 남긴다).
  assert.ok(budget > ceilingForConditions(example));
});

test("직접 정한 찾기 예산은 존중한다", () => {
  assert.equal(discoverBudgetMan(70_000, example), 70_000);
  assert.equal(discoverBudgetMan(310_000, example), 310_000);
});

test("부족액 수십억 단지는 닿는 범위 밖이다", () => {
  // 리센츠·잠실엘스급 가격(31억·33.4억)은 예시 조건에서 범위 밖.
  assert.equal(withinDiscoverRange(310_000, example), false);
  assert.equal(withinDiscoverRange(334_000, example), false);
  // 지금 살 수 있는 가격과 저축으로 닿는 가격은 범위 안.
  assert.equal(
    withinDiscoverRange(ceilingForConditions(example), example),
    true,
  );
  assert.equal(withinDiscoverRange(23_900, example), true);
  // 중앙값이 조회 예산 안이어도 최근 실거래가 튀면 범위 밖으로 가른다.
  assert.equal(withinDiscoverRange(43_000, example), false);
});

test("현금·저축이 모두 0이면 무제한 조회로 새지 않는다", () => {
  const zero = { ...example, cashMan: 0, monthlySavingMan: 0 };
  assert.equal(discoverBudgetMan(0, zero), 1);
  assert.equal(withinDiscoverRange(310_000, zero), false);
});

test("계산 숫자는 바뀌지 않는다(선정·표시만 가른다)", () => {
  // 범위 판정은 evaluateCandidate 부족액을 읽기만 한다.
  const ev = evaluateCandidate(310_000, example);
  assert.equal(ev.requiredCashMan, 302_617);
  assert.equal(ev.shortfallMan, ev.requiredCashMan - example.cashMan);
  assert.equal(ceilingForConditions(example), 16_315);
});

test("제목은 실제 판정 구성대로: 전부 부족이면 닿는 단지가 아니다", () => {
  const allShort = discoverHeadline({ shown: 2, affordable: 0, borderline: 0 });
  assert.equal(allShort.title, "저축하면 닿는 단지 2곳");
  assert.match(allShort.note, /지금 바로 살 수 있는 곳은 없습니다/);
  assert.equal(
    discoverHeadline({ shown: 2, affordable: 2, borderline: 0 }).title,
    "지금 살 수 있는 단지 2곳",
  );
  assert.equal(
    discoverHeadline({ shown: 3, affordable: 1, borderline: 0 }).title,
    "지금 살 수 있는 단지 1곳 · 저축하면 닿는 단지 2곳",
  );
  assert.equal(
    discoverHeadline({ shown: 1, affordable: 0, borderline: 1 }).title,
    "빠듯한 단지 1곳",
  );
  assert.equal(
    discoverHeadline({ shown: 0, affordable: 0, borderline: 0 }).title,
    "보이는 단지 0곳",
  );
});
