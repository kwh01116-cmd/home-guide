// 서울시 신혼 이자지원 규칙과 "화면끼리 같은 답" 테스트 (단위: 만원)
// 기준: 서울특별시 사업 안내, 은행연합회 2026년 11월 신잔액 코픽스 3.02%
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DEFAULT_CONDITIONS,
  evaluatePaths,
  formatEokMan,
  jeonseCalcInputFromConditions,
} from "../src/calc.ts";
import { jeonseCashSentence } from "../src/fit.ts";
import { evaluateJeonseLoans } from "../src/jeonse.ts";
import { evaluateJeonseCalc, seoulInterestSupport } from "../src/jeonseCalc.ts";

const TODAY = "2026-12-26";
const COUPLE = {
  ...DEFAULT_CONDITIONS,
  region: "seoul", cashMan: 15_000, incomeMan: 4_500, spouseIncomeMan: 4_000,
  marriageStatus: "married", marriageYears: 2, ageYears: 34, childCount: 0,
  homeCount: 0, netAssetsMan: 15_000, jeonseDepositMan: 45_000,
};
const calc = (patch = {}, input = {}) =>
  evaluateJeonseCalc(
    { ...jeonseCalcInputFromConditions({ ...COUPLE, ...patch }, TODAY), ...input },
    TODAY,
  );
const pick = (r, id) => r.products.find((p) => p.id === id);
const cashOf = (conditions) =>
  evaluatePaths(conditions, [56_500]).find((p) => p.id === "jeonse").jeonseCashMan;

test("합산 8,500만·보증금 4.5억: 계산기가 '없음' 대신 서울시 이자지원을 고른다", () => {
  const r = calc();
  assert.equal(r.status, "confirmed");
  assert.equal(r.conclusion.id, "seoul");
  assert.equal(r.conclusion.loanMan, 30_000);
  assert.equal(r.conclusion.requiredCashMan, 15_000);
  // 3.02 + 1.45 - 2.0
  assert.equal(r.conclusion.finalRatePct, 2.47);
  assert.equal(r.conclusion.monthlyInterestWon, 617_500);
});

test("서울시 지원금리: 소득 구간 경계와 추가 지원(하나만), 본인부담 최저 1.0%", () => {
  const rate = (...a) => seoulInterestSupport(...a).ratePct;
  assert.equal(rate(3_000, 0, false), 1.47);
  assert.equal(rate(3_001, 0, false), 1.97);
  assert.equal(rate(6_000, 0, false), 1.97);
  assert.equal(rate(9_000, 0, false), 2.47);
  assert.equal(rate(11_000, 0, false), 2.97);
  assert.equal(rate(13_000, 0, false), 3.47);
  assert.equal(rate(13_000, 1, false), 2.97);
  assert.equal(rate(13_000, 5, false), 1.97); // 자녀 3명 이상 1.5%p
  assert.equal(rate(13_000, 0, true), 3.27);
  assert.equal(rate(13_000, 1, true), 2.97); // 예비신혼과 자녀는 겹치지 않는다
  assert.equal(rate(3_000, 3, false), 1);
});

test("서울시 요건: 소득 1.3억·보증금 7억·무주택·혼인 7년·서울", () => {
  const ok = (patch, input) => pick(calc(patch, input), "seoul")?.eligible;
  assert.equal(ok({ incomeMan: 9_000, spouseIncomeMan: 4_000 }), true);
  assert.equal(ok({ incomeMan: 9_000, spouseIncomeMan: 4_001 }), false);
  assert.equal(ok({ jeonseDepositMan: 70_000 }), true);
  assert.equal(ok({ jeonseDepositMan: 70_001 }), false);
  assert.equal(ok({ homeCount: 1 }), false);
  assert.equal(ok({ marriageYears: 8 }), false);
  assert.equal(ok({ marriageStatus: "unmarried", spouseIncomeMan: undefined }), false);
  assert.equal(ok({ marriageStatus: "planned", marriageYears: undefined }), true);
  // 순자산·면적 기준은 없다
  assert.equal(ok({ netAssetsMan: 90_000 }, { exclusiveAreaM2: 114 }), true);
  // 서울이 아니면 상품 목록에 아예 없다
  assert.equal(pick(calc({ region: "capital" }), "seoul"), undefined);
  assert.equal(pick(calc({ region: "other" }), "seoul"), undefined);
});

test("서울과 경기·인천은 버팀목 결과가 같다", () => {
  for (const id of ["general", "newlywed", "youth", "newborn", "bank"]) {
    const a = pick(calc({ jeonseDepositMan: 33_000 }), id);
    const b = pick(calc({ jeonseDepositMan: 33_000, region: "capital" }), id);
    assert.deepEqual(a, b, id);
  }
});

test("홈·방법·단지 상세와 계산기: 서울시·은행의 판정·대출액·금리가 같다", () => {
  let compared = 0;
  for (const jeonseDepositMan of [20_000, 33_000, 45_000, 70_000, 80_000])
    for (const spouseIncomeMan of [0, 4_000, 8_500, 9_000])
      for (const marriageYears of [2, 8])
        for (const childCount of [0, 2])
          for (const homeCount of [0, 1]) {
            const c = { ...COUPLE, jeonseDepositMan, spouseIncomeMan, marriageYears, childCount, homeCount };
            const full = calc(c);
            const rows = evaluateJeonseLoans({
              region: "seoul", marriageStatus: "married", marriageYears, childCount, homeCount,
              ageYears: 34, netAssetsMan: 15_000, depositMan: jeonseDepositMan,
              applicantIncomeMan: 4_500, combinedIncomeMan: 4_500 + spouseIncomeMan,
            }, TODAY);
            const label = JSON.stringify({ jeonseDepositMan, spouseIncomeMan, marriageYears, childCount, homeCount });
            const seoul = rows.find((r) => r.id === "seoul");
            const calcSeoul = pick(full, "seoul");
            assert.equal(seoul.status === "eligible", calcSeoul.eligible, label);
            assert.equal(seoul.loanMan, calcSeoul.loanMan, label);
            if (calcSeoul.eligible) assert.equal(seoul.exampleRatePct, calcSeoul.finalRatePct, label);
            assert.equal(rows.find((r) => r.id === "bank").loanMan, pick(full, "bank").loanMan, label);
            compared++;
          }
  assert.equal(compared, 160);
});

test("주택이 있으면 은행 한도는 수도권 2억, 비수도권은 확인 필요로만", () => {
  assert.equal(pick(calc({ homeCount: 1 }), "bank").loanMan, 20_000);
  assert.match(pick(calc({ homeCount: 1 }), "bank").checkReasons.join(" "), /2억원 수준/);
  assert.equal(pick(calc({ homeCount: 1, region: "other" }), "bank").loanMan, 36_000);
});

test("계산기 현금은 홈과 같다: 돌려받을 보증금까지 합친다", () => {
  const c = { ...COUPLE, cashMan: 5_000, jeonseReturnMan: 20_000 };
  assert.equal(jeonseCalcInputFromConditions(c, TODAY).cashMan, 25_000);
  assert.equal(cashOf(c).cashMan, 25_000);
  assert.equal(jeonseCalcInputFromConditions({ ...c, includeJeonseReturn: false }, TODAY).cashMan, 5_000);
});

test("홈 문장: 되는 대출이 하나라도 있으면 부족하다고 하지 않는다", () => {
  // 은행이면 9,000만으로 닿는데 "신혼·은행 대출만으로는 부족"이라던 오류
  assert.doesNotMatch(jeonseCashSentence(cashOf(COUPLE)), /부족/);
  assert.match(jeonseCashSentence(cashOf(COUPLE)), /은행 대출 기준으로 현금 9,000만원/);
  const poor = jeonseCashSentence(cashOf({ ...COUPLE, cashMan: 5_000, jeonseDepositMan: 33_000 }));
  assert.match(poor, /이자지원 자격이 되면 현금 3,300만원/);
  assert.match(poor, /은행 대출만으로는 현금 6,600만원이 필요해서 부족/);
  assert.match(jeonseCashSentence(cashOf({ ...COUPLE, cashMan: 1_000 })), /전세도 지금 현금으로는 부족/);
});

test("못 받는 상품의 필요현금은 내보내지 않는다", () => {
  // 보증금 4.5억은 신혼 버팀목 상한 4억 초과
  assert.equal(cashOf(COUPLE).newlywedMan, null);
  // 보증금 8억은 서울시 상한 7억 초과
  assert.equal(cashOf({ ...COUPLE, jeonseDepositMan: 80_000 }).seoulMan, null);
});

test("화면 문구: 심사 전 숫자를 확정처럼 쓰지 않는다", () => {
  const panel = readFileSync(new URL("../src/jeonseCalcPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /상품 최대 한도/);
  assert.match(panel, /"조건 충족"/);
  assert.match(panel, /기존 대출에 따라 줄어들 수 있어요/);
  assert.doesNotMatch(panel, /p\.eligible \? "가능"/);
  assert.doesNotMatch(panel, /저장되지 않아요/);
});

test("금액 표기: 1억을 넘으면 억과 만으로 나눠 적는다", () => {
  assert.equal(formatEokMan(15_000), "1억\u00a05,000만원");
  assert.equal(formatEokMan(30_000), "3억원");
  assert.equal(formatEokMan(8_000), "8,000만원");
  assert.equal(formatEokMan(0), "0만원");
  assert.equal(formatEokMan(-12_345), "-1억\u00a02,345만원");
  // 방법 탭 첫 카드가 "15,000만원"이라고 적던 것
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(app, /formatManFull/);
});
