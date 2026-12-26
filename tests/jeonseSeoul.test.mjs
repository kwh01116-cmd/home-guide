// 서울시 신혼 이자지원 규칙과 "화면끼리 같은 답" 테스트 (단위: 만원)
// 기준: 서울특별시 사업 안내, 은행연합회 2026년 11월 신잔액 코픽스 3.02%
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  applyUserTypeDefaults,
  DEFAULT_CONDITIONS,
  evaluatePaths,
  formatEokMan,
  jeonseCalcInputFromConditions,
  jeonseInputFromConditions,
} from "../src/calc.ts";
import { CASH_SHORT_HEADLINE, guideFit, jeonseCashSentence } from "../src/fit.ts";
import { evaluateJeonseLoans } from "../src/jeonse.ts";
import { evaluateJeonseCalc, seoulInterestSupport } from "../src/jeonseCalc.ts";
import { plainPathText } from "../src/plainWords.ts";
import {
  calcInputOf,
  changedConditions,
  conditionsWithQual,
  emptyCalcEdits,
  EXAMPLE_FIELDS,
  marriageYearsFrom,
  nextExampleFields,
  parseExampleFields,
  registeredOf,
  sourceOf,
  withRegistered,
} from "../src/qualSync.ts";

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

/* ---------- 자격 상태는 하나: 계산기 · 내 정보 · 홈 · 방법 ---------- */

const jeonseOf = (conditions) =>
  evaluatePaths(conditions, [56_500]).find((p) => p.id === "jeonse");
const homeSentence = (conditions) => {
  const path = jeonseOf(conditions);
  return jeonseCashSentence(path.jeonseCashMan, path.jeonseQual);
};
const fill = (conditions, ...patches) =>
  patches.reduce((c, patch) => conditionsWithQual(c, patch, TODAY), conditions);

test("계산기에 미혼·만 32세·자녀 0명·무주택을 넣으면 홈·방법도 정책대출 불가가 된다", () => {
  const before = jeonseOf(DEFAULT_CONDITIONS);
  assert.equal(before.jeonseQual.state, "missing");
  assert.equal(before.jeonseCashMan.seoulMan, 3_300);

  const after = fill(
    DEFAULT_CONDITIONS,
    { marital: "single" },
    { ageYears: 32 },
    { childrenCount: 0 },
    { homeless: true },
  );
  const calculator = evaluateJeonseCalc(
    calcInputOf(after, emptyCalcEdits(), "null", undefined, TODAY),
    TODAY,
  );
  assert.equal(calculator.products.filter((p) => p.id !== "bank" && (p.eligible || p.needsCheck)).length, 0);

  const path = jeonseOf(after);
  assert.equal(path.jeonseQual.state, "ineligible");
  assert.deepEqual(path.jeonseQual.missing, []);
  assert.equal(path.verdict.text, "정책대출 불가");
  assert.equal(path.jeonseCashMan.seoulMan, null);
  assert.equal(path.jeonseCashMan.newlywedMan, null);
  assert.doesNotMatch(path.nextAction, /자격 정보 채우기/);
  for (const text of [homeSentence(after), plainPathText(path).reason]) {
    assert.doesNotMatch(text, /이자지원/);
    assert.match(text, /되는 정책대출은 없어요/);
  }
});

test("전세로도 현금이 모자라면 홈 제목도 방법 탭과 같다", () => {
  const headline = (conditions) =>
    guideFit({
      conditions, ceilingMan: 16_300, regionLabel: "서울", candidateKind: "예시 후보",
      candidates: [{ id: "a", name: "예시 단지", address: "", priceMan: 56_500, lat: 37.5, lng: 127 }],
      fit: {}, stations: [], now: new Date("2026-12-26T12:00:00+09:00"),
    }).headline;
  assert.equal(headline(DEFAULT_CONDITIONS), "지금은 전세 먼저가 맞아요");
  assert.equal(
    headline(fill(DEFAULT_CONDITIONS, { marital: "single" }, { ageYears: 32 }, { childrenCount: 0 }, { homeless: true })),
    CASH_SHORT_HEADLINE,
  );
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /jeonseCashShort\(recommended\.jeonseCashMan\)\s*\? CASH_SHORT_HEADLINE/);
});

test("온보딩 신혼: '자격이 되면'으로 돌아가지 않고 안 넣은 칸을 말한다", () => {
  const text = homeSentence(applyUserTypeDefaults(DEFAULT_CONDITIONS, "newlywed-buy"));
  assert.doesNotMatch(text, /자격이 되면/);
  assert.match(text, /신혼이라 서울시 전세 이자지원을 볼 수 있어요/);
  assert.match(text, /혼인신고 여부·배우자 소득·주택 수 입력이 아직 없어요/);
});

test("자격 상태는 미입력·불가·가능으로 갈리고, 미입력일 때만 채우기를 권한다", () => {
  const cases = [
    [DEFAULT_CONDITIONS, "missing"],
    [{ ...COUPLE, homeCount: undefined }, "missing"],
    [{ ...COUPLE, homeCount: 1 }, "ineligible"],
    [COUPLE, "eligible"],
    // 다 넣었지만 신고일에 따라 갈리는 경우는 미입력이 아니다
    [{ ...COUPLE, marriageYears: 7 }, "confirm"],
  ];
  for (const [conditions, state] of cases) {
    const path = jeonseOf(conditions);
    assert.equal(path.jeonseQual.state, state);
    assert.equal(path.jeonseQual.missing.length > 0 && state !== "eligible", state === "missing");
    assert.equal(/자격 정보 채우기/.test(path.nextAction), state === "missing", state);
  }
  assert.deepEqual(jeonseOf({ ...COUPLE, homeCount: undefined }).jeonseQual.seoul, {
    state: "missing",
    missing: ["주택 수"],
  });
  assert.match(homeSentence({ ...COUPLE, cashMan: 5_000, jeonseDepositMan: 33_000 }), /이자지원 기준으로 현금 3,300만원이 필요해요/);
});

test("넣은 조건이 같으면 상품별 판정도 계산기와 홈·방법이 같다", () => {
  let compared = 0;
  for (const marriageStatus of ["unmarried", "planned", "married"])
    for (const marriageYears of marriageStatus === "married" ? [2, 7, 8] : [undefined])
      for (const homeCount of [0, 1])
        for (const childCount of [0, 1, 2])
          for (const incomeMan of [3_000, 6_000, 14_000])
            for (const spouseIncomeMan of marriageStatus === "unmarried" ? [undefined] : [0, 4_000])
              for (const ageYears of [28, 40]) {
                const c = {
                  ...DEFAULT_CONDITIONS, marriageStatus, marriageYears, homeCount, childCount,
                  incomeMan, spouseIncomeMan, ageYears, netAssetsMan: 15_000,
                };
                const label = JSON.stringify(c);
                const { products } = evaluateJeonseCalc(jeonseCalcInputFromConditions(c, TODAY), TODAY);
                const policies = products.filter((p) => p.id !== "bank");
                const rows = evaluateJeonseLoans(jeonseInputFromConditions(c, 33_000), TODAY);
                for (const id of ["general", "youth", "newlywed", "seoul"]) {
                  const p = pick({ products }, id);
                  assert.equal(
                    rows.find((r) => r.id === id).status,
                    p.eligible ? "eligible" : p.needsCheck ? "check" : "ineligible",
                    `${id} ${label}`,
                  );
                }
                const { state } = jeonseOf(c).jeonseQual;
                assert.notEqual(state, "missing", label);
                assert.equal(state === "eligible", policies.some((p) => p.eligible), label);
                // 계산기에서 막내 생년월일을 넣기 전에는 신생아 특례가 빠져 있다
                if (!childCount)
                  assert.equal(
                    state === "ineligible",
                    policies.every((p) => !p.eligible && !p.needsCheck),
                    label,
                  );
                compared++;
              }
  assert.equal(compared, 324);
});

test("자녀가 있으면 신생아 특례를 확인하기 전에 불가로 닫지 않는다", () => {
  const c = { ...COUPLE, marriageYears: 9, childCount: 1, incomeMan: 7_000, spouseIncomeMan: 5_000 };
  const qual = jeonseOf(c).jeonseQual;
  assert.equal(qual.state, "confirm");
  assert.match(qual.confirm.join(" "), /신생아 특례/);
  assert.equal(jeonseOf({ ...c, homeCount: 1 }).jeonseQual.state, "ineligible");
});

test("계산기 입력은 다른 단지·다른 화면에 다녀와도 남는다", () => {
  const A = { depositMan: 32_214, areaM2: 59, region: "seoul" };
  const B = { depositMan: 17_324, areaM2: 49, region: "capital" };
  const conditions = fill(DEFAULT_CONDITIONS, { marital: "married" }, { ageYears: 32 }, { childrenCount: 0 }, { homeless: true });
  const edits = {
    ...emptyCalcEdits(),
    house: { A: { depositMan: 30_000 } },
    loan: { guaranteeType: "HUG" },
  };
  const at = (key, seed) => calcInputOf(conditions, edits, key, seed, TODAY);
  for (const input of [at("A", A), at("B", B), at("null", undefined)]) {
    assert.equal(input.ageYears, 32);
    assert.equal(input.childrenCount, 0);
    assert.equal(input.homeless, true);
    assert.equal(input.guaranteeType, "HUG");
  }
  // 보증금은 단지마다 따로: 고친 단지만 고친 값, 나머지는 그 단지 값
  assert.equal(at("A", A).depositMan, 30_000);
  assert.equal(at("B", B).depositMan, 17_324);
  assert.equal(at("B", B).region, "capital");
  assert.equal(at("null", undefined).depositMan, 33_000);
  // 단지 보증금은 자격 값에 섞이지 않는다
  assert.equal(conditions.jeonseDepositMan, undefined);
  assert.equal(conditions.region, "seoul");
});

test("혼인신고일은 기간으로만 남고, 7년이 지난 날은 7년째와 섞이지 않는다", () => {
  assert.equal(marriageYearsFrom("2024-12-26", TODAY), 2);
  assert.equal(marriageYearsFrom("2024-12-27", TODAY), 1);
  assert.equal(marriageYearsFrom("2019-12-27", TODAY), 6);
  assert.equal(marriageYearsFrom("2019-12-26", TODAY), 7);
  assert.equal(marriageYearsFrom("2019-12-25", TODAY), 8);
  const c = fill(DEFAULT_CONDITIONS, { marital: "married" }, { marriageDate: "2022-05-01" });
  assert.equal(c.marriageYears, 4);
  assert.equal(c.newlywed, true);
  const edits = { ...emptyCalcEdits(), marriage: { date: "2022-05-01", years: 4 } };
  assert.equal(calcInputOf(c, edits, "null", undefined, TODAY).marriageDate, "2022-05-01");
  // 내 정보에서 기간을 고치면 예전 신고일은 버린다
  assert.equal(calcInputOf({ ...c, marriageYears: 9 }, edits, "null", undefined, TODAY).marriageDate, undefined);
});

test("혼인신고 여부와 혼인 상태는 같은 답이 된다", () => {
  const married = withRegistered(DEFAULT_CONDITIONS, true);
  assert.equal(married.marriageStatus, "married");
  assert.equal(registeredOf(married), true);
  assert.equal(withRegistered(married, false).marriageStatus, "planned");
  // "아직 전"만으로 미혼·결혼 예정을 지어내지 않는다
  assert.equal(withRegistered(DEFAULT_CONDITIONS, false).marriageStatus, undefined);
});

test("소득: 합산을 직접 넣어 둔 상태에서 본인 소득을 고쳐도 배우자 몫이 그대로다", () => {
  const c = fill({ ...COUPLE, spouseIncomeMan: undefined, combinedIncomeMan: 9_000 }, { applicantIncomeMan: 5_000 });
  assert.equal(c.incomeMan, 5_000);
  assert.equal(jeonseCalcInputFromConditions(c, TODAY).spouseIncomeMan, 4_500);
  // 미혼으로 바꾸면 배우자 소득이 다른 판정에 남지 않는다
  assert.equal(fill(COUPLE, { marital: "single" }).spouseIncomeMan, undefined);
});

test("예시 표시는 칸마다: 하나를 바꿔도 나머지는 예시로 남는다", () => {
  const age = fill(DEFAULT_CONDITIONS, { ageYears: 32 });
  assert.deepEqual(nextExampleFields(EXAMPLE_FIELDS, DEFAULT_CONDITIONS, age), EXAMPLE_FIELDS);
  const cash = fill(DEFAULT_CONDITIONS, { heldCashMan: 7_000 });
  const left = nextExampleFields(EXAMPLE_FIELDS, DEFAULT_CONDITIONS, cash);
  assert.deepEqual(left, ["incomeMan"]);
  assert.equal(sourceOf(left), "example");
  // 예시와 같은 숫자라도 직접 넣었으면 내 숫자다
  assert.deepEqual(nextExampleFields(left, cash, cash, ["incomeMan"]), []);
  assert.equal(sourceOf([]), "user");
});

test("예시 표시는 저장해도 남고, 예전 저장분은 전체 표시를 따른다", () => {
  assert.deepEqual(parseExampleFields(["incomeMan"], "example"), ["incomeMan"]);
  assert.deepEqual(parseExampleFields(undefined, "example"), EXAMPLE_FIELDS);
  assert.deepEqual(parseExampleFields(undefined, "user"), []);
  assert.deepEqual(parseExampleFields("엉뚱한 값", "example"), EXAMPLE_FIELDS);
});

test("적용 전 초안에는 바뀐 칸만 얹는다", () => {
  const after = fill(COUPLE, { ageYears: 35 });
  assert.deepEqual(changedConditions(COUPLE, after), { ageYears: 35 });
});

test("화면 문구: 보증금 출처는 예시 검사보다 먼저 본다", () => {
  const panel = readFileSync(new URL("../src/jeonseCalcPanel.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(panel, /현금·소득·보증금은 예시 숫자예요/);
  assert.doesNotMatch(panel, /바꾼 값으로 계산했어요/);
  assert.match(panel, /depositNote === "예시" && "보증금"/);
  // 방법 탭을 조건이 바뀔 때마다 새로 만들면 입력하던 칸의 포커스가 사라진다
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(app, /key=\{currentSettingKey/);
});
