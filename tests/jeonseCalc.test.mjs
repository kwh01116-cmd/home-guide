// 전세대출 계산기 규칙 테스트 (단위: 만원)
// 시계를 TODAY로 고정해 날짜가 지나도 같은 결과를 낸다.
// 기준: KB국민은행 주택도시기금 수탁은행 상품안내 대조(2026-12-25)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as calc from "../src/jeonseCalc.ts";
import { evaluateJeonseLoans } from "../src/jeonse.ts";

const { formatManWon } = calc;
const TODAY = "2026-12-25";
const evaluateJeonseCalc = (input, today = TODAY) =>
  calc.evaluateJeonseCalc(input, today);

const base = {
  applicationDate: "2026-12-31",
  depositMan: 33_000,
  cashMan: 8_000,
  applicantIncomeMan: 4_500,
  spouseIncomeMan: 2_500,
  marriageDate: "2024-12-31",
  marriagePlannedWithin3Months: false,
  ageYears: 32,
  homeless: true,
  region: "capital",
  guaranteeType: "HUG",
  exclusiveAreaM2: 59,
  childrenCount: 0,
  newbornBirthDate: null,
  netAssetsMan: 15_000,
  youthSingleHousehold: null,
  // 확인표는 전자계약 우대를 직접 켠 상태로 검증한다. 기본값은 꺼짐이다.
  preferential: { electronicContract: true },
};
const run = (patch = {}) =>
  evaluateJeonseCalc({
    ...base,
    ...patch,
    preferential: { ...(base.preferential ?? {}), ...(patch.preferential ?? {}) },
  });
const product = (result, id) => result.products.find((p) => p.id === id);
const withCombined = (combined, patch = {}) =>
  run({ applicantIncomeMan: combined, spouseIncomeMan: 0, ...patch });

// --- 수정 요청 통과 테스트 표 ----------------------------------------------
// 기본: 수도권, 보증금 3.3억, 현금 8,000만, 순자산 1.5억, 무주택,
// 혼인 2년(2024-12-31 신고), 자녀 0, HUG, 전자계약, 2026-12-31 접수.

test("표1: 합산 7,000만·HUG·전자계약·2026-12-31 → 신혼 2.5억, 3.20%, 월 666,667원, 필요 현금 8,000만", () => {
  const r = run();
  assert.equal(r.combinedIncomeMan, 7_000);
  assert.equal(r.conclusion.id, "newlywed");
  assert.equal(r.conclusion.loanMan, 25_000);
  assert.equal(r.conclusion.baseRatePct, 3.3);
  assert.equal(r.conclusion.preferentialDiscountPct, 0.1);
  assert.equal(r.conclusion.finalRatePct, 3.2);
  assert.equal(r.conclusion.monthlyInterestWon, 666_667);
  assert.equal(r.conclusion.requiredCashMan, 8_000);
  assert.equal(r.conclusion.cashShortfallMan, 0);
  assert.equal(product(r, "youth").eligible, false);
  assert.match(product(r, "youth").failReasons.join(" "), /보증금.*상한 4억원 초과|보증금.*상한 3억원 초과/);
  assert.equal(product(r, "newborn").eligible, false);
});

test("표2: HF → 2.22억, 3.20%, 월 592,000원, 필요 현금 1억 800만, 부족 2,800만", () => {
  const r = run({ guaranteeType: "HF" });
  const p = product(r, "newlywed");
  assert.equal(p.loanMan, 22_200);
  assert.equal(p.finalRatePct, 3.2);
  assert.equal(p.monthlyInterestWon, 592_000);
  assert.equal(p.requiredCashMan, 10_800);
  assert.equal(p.cashShortfallMan, 2_800);
});

test("표3: 2027-01-01 접수 → 전자계약 우대 없음, 2.5억, 3.30%, 월 687,500원", () => {
  const r = run({ applicationDate: "2027-01-01" });
  const p = product(r, "newlywed");
  assert.equal(p.loanMan, 25_000);
  assert.equal(p.preferentialDiscountPct, 0);
  assert.equal(p.finalRatePct, 3.3);
  assert.equal(p.monthlyInterestWon, 687_500);
  assert.match(p.preferentialLines.join(" "), /2026년 12월 31일 접수까지만/);
});

test("표4: 신청인 4,500만+배우자 4,000만 → 신혼 소득 예외 가능, 3.50%, 월 729,167원", () => {
  const r = run({ applicantIncomeMan: 4_500, spouseIncomeMan: 4_000 });
  const p = product(r, "newlywed");
  assert.equal(p.eligible, true);
  assert.equal(p.baseRatePct, 3.6); // 최고 소득구간 3.3 + 0.3
  assert.equal(p.finalRatePct, 3.5); // 전자계약 -0.1
  assert.equal(p.monthlyInterestWon, 729_167);
  assert.match(p.warnings.join(" "), /임대차계약서에 신청인 이름이 있는지 확인이 필요합니다/);
  // 예외는 신혼 전용에만 — 일반·청년은 합산 상한 초과로 불가
  assert.equal(product(r, "general").eligible, false);
  assert.equal(product(r, "youth").eligible, false);
});

test("표5: 신청인 5,001만+배우자 4,000만 → 신혼 불가", () => {
  const r = run({ applicantIncomeMan: 5_001, spouseIncomeMan: 4_000 });
  assert.equal(product(r, "newlywed").eligible, false);
});

test("표6: 신생아 추가 출산 2명+기존 자녀 2명+전자계약 → 우대 0.5%p에서 멈춤, 2.00%, 2.4억, 월 400,000원", () => {
  const r = run({
    childrenCount: 5,
    newbornBirthDate: "2026-06-01",
    preferential: { newbornAdditionalChildren: 2, newbornOlderMinorChildren: 2 },
  });
  const p = product(r, "newborn");
  assert.equal(p.eligible, true);
  assert.equal(p.preferentialDiscountPct, 0.5); // 0.4+0.2+0.1=0.7 → 상한 0.5
  assert.equal(p.finalRatePct, 2.0);
  assert.equal(p.loanMan, 24_000);
  assert.equal(p.monthlyInterestWon, 400_000);
});

test("표7: 순자산 34,501만 — 2026-12-31 불가 / 2027-01-01 가능", () => {
  assert.equal(
    product(run({ netAssetsMan: 34_501 }), "newlywed").eligible,
    false,
  );
  assert.equal(
    product(
      run({ netAssetsMan: 34_501, applicationDate: "2027-01-01" }),
      "newlywed",
    ).eligible,
    true,
  );
  assert.equal(product(run({ netAssetsMan: 34_500 }), "newlywed").eligible, true);
});

test("표8: 순자산 37,401만, 2027-01-01 → 불가", () => {
  const r = run({ netAssetsMan: 37_401, applicationDate: "2027-01-01" });
  assert.equal(product(r, "newlywed").eligible, false);
  assert.match(
    product(r, "newlywed").failReasons.join(" "),
    /순자산 3억\u00a07,401만원이 상한 3억\u00a07,400만원 초과/,
  );
});

test("표9(2차 교체): 신청인 1.5억+배우자 3,000만, 신생아 가구 → 한 명만 1.3억 초과라 확인 필요", () => {
  const r = run({
    applicantIncomeMan: 15_000,
    spouseIncomeMan: 3_000,
    childrenCount: 1,
    newbornBirthDate: "2026-06-01",
  });
  const p = product(r, "newborn");
  assert.equal(p.eligible, false);
  assert.equal(p.needsCheck, true);
  assert.match(p.checkReasons.join(" "), /맞벌이 소득 기준 확인 필요/);
  const both = run({
    applicantIncomeMan: 15_000,
    spouseIncomeMan: 14_000,
    childrenCount: 1,
    newbornBirthDate: "2026-06-01",
  });
  assert.equal(product(both, "newborn").needsCheck, false);
  assert.equal(product(both, "newborn").eligible, false);
});

test("표10: 유주택 또는 소득 0원 → 은행은 가능도 결론도 아님", () => {
  const homeless = run({ homeless: false });
  const bank = product(homeless, "bank");
  assert.equal(bank.eligible, false);
  assert.equal(bank.needsCheck, true);
  assert.equal(homeless.status, "ineligible");
  assert.equal(homeless.conclusion, null);
  assert.equal(
    homeless.conclusionReason,
    "정책대출 자격에 맞지 않습니다. 은행 상담이 필요합니다",
  );

  const zeroIncome = run({
    applicantIncomeMan: 0,
    spouseIncomeMan: 0,
    homeless: false,
  });
  assert.equal(product(zeroIncome, "bank").eligible, false);
  assert.equal(product(zeroIncome, "bank").needsCheck, true);
  assert.notEqual(zeroIncome.conclusion?.id, "bank");
});

test("표11: 순자산 NaN, 소득 음수, 보증금 0 → 확인 필요, 결론 없음", () => {
  for (const patch of [
    { netAssetsMan: NaN },
    { applicantIncomeMan: -1_000 },
    { spouseIncomeMan: NaN },
    { depositMan: 0 },
    { depositMan: -10_000 },
    { cashMan: -1 },
  ]) {
    const r = run(patch);
    assert.ok(r.inputIssues.length > 0, JSON.stringify(patch));
    assert.equal(r.status, "inputError");
    assert.equal(r.conclusion, null);
    assert.match(r.conclusionReason, /입력이 필요해요/);
    assert.equal(r.products.length, 0);
  }
});

// --- 금리표 68칸 고정 -------------------------------------------------------
// 각 칸은 구간 상한값(소득·보증금)으로 조회해 기본금리를 고정한다.

const RATE_TABLES = {
  general: {
    incomeCaps: [2_000, 4_000, 6_000, 7_500],
    depositCaps: [5_000, 10_000, 20_000],
    rates: [
      [2.5, 2.6, 2.7],
      [2.7, 2.8, 2.9],
      [3.0, 3.1, 3.2],
      [3.3, 3.4, 3.5],
    ],
  },
  newlywed: {
    incomeCaps: [2_000, 4_000, 6_000, 7_500],
    depositCaps: [5_000, 10_000, 15_000, 20_000],
    rates: [
      [1.9, 2.0, 2.1, 2.2],
      [2.2, 2.3, 2.4, 2.5],
      [2.6, 2.7, 2.8, 2.9],
      [3.0, 3.1, 3.2, 3.3],
    ],
  },
  youth: {
    incomeCaps: [2_000, 4_000, 6_000, 7_500],
    depositCaps: [20_000],
    rates: [[2.2], [2.5], [2.9], [3.3]],
  },
  newborn: {
    incomeCaps: [2_000, 4_000, 6_000, 7_500, 10_000, 13_000, 15_000, 17_000, 20_000],
    depositCaps: [5_000, 10_000, 15_000, 20_000],
    rates: [
      [1.3, 1.4, 1.5, 1.6],
      [1.6, 1.7, 1.8, 1.9],
      [1.9, 2.0, 2.1, 2.2],
      [2.2, 2.3, 2.4, 2.5],
      [2.55, 2.65, 2.75, 2.85],
      [2.9, 3.0, 3.1, 3.2],
      [3.25, 3.35, 3.45, 3.55],
      [3.6, 3.7, 3.8, 3.9],
      [4.0, 4.1, 4.2, 4.3],
    ],
  },
};

test("금리표 68칸 전체 고정 (일반 12 + 신혼 16 + 청년 4 + 신생아 36)", () => {
  let cells = 0;
  for (const [id, table] of Object.entries(RATE_TABLES)) {
    table.incomeCaps.forEach((income, i) => {
      table.depositCaps.forEach((deposit, j) => {
        const r = run({
          applicantIncomeMan: income,
          spouseIncomeMan: 0,
          depositMan: deposit,
          preferential: { electronicContract: false },
        });
        assert.equal(
          product(r, id).baseRatePct,
          table.rates[i][j],
          `${id} 소득 ${income} 보증금 ${deposit}`,
        );
        cells += 1;
      });
    });
  }
  assert.equal(cells, 68);
});

test("구간 경계 ±1만원: 소득 2,000·4,000·6,000·7,500만 (신혼, 보증금 5,000만)", () => {
  const rate = (combined) =>
    product(
      run({
        applicantIncomeMan: combined,
        spouseIncomeMan: 0,
        depositMan: 5_000,
        preferential: { electronicContract: false },
      }),
      "newlywed",
    ).baseRatePct;
  assert.equal(rate(1_999), 1.9);
  assert.equal(rate(2_000), 1.9);
  assert.equal(rate(2_001), 2.2);
  assert.equal(rate(3_999), 2.2);
  assert.equal(rate(4_000), 2.2);
  assert.equal(rate(4_001), 2.6);
  assert.equal(rate(5_999), 2.6);
  assert.equal(rate(6_000), 2.6);
  assert.equal(rate(6_001), 3.0);
  assert.equal(rate(7_499), 3.0);
  assert.equal(rate(7_500), 3.0);
  // 7,501만은 배우자 소득 0이라 배우자 신청 확인 필요로 가고,
  // 예상 금리는 최고 소득구간 3.0 + 0.3%p다. 금리표 자체는 위 68칸 고정.
  assert.equal(rate(7_501), 3.3);
});

test("구간 경계 ±1만원: 보증금 5,000만·1억·1.5억 (신혼, 소득 2,000만)", () => {
  const rate = (deposit) =>
    product(
      run({
        applicantIncomeMan: 2_000,
        spouseIncomeMan: 0,
        depositMan: deposit,
        preferential: { electronicContract: false },
      }),
      "newlywed",
    ).baseRatePct;
  assert.equal(rate(4_999), 1.9);
  assert.equal(rate(5_000), 1.9);
  assert.equal(rate(5_001), 2.0);
  assert.equal(rate(9_999), 2.0);
  assert.equal(rate(10_000), 2.0);
  assert.equal(rate(10_001), 2.1);
  assert.equal(rate(14_999), 2.1);
  assert.equal(rate(15_000), 2.1);
  assert.equal(rate(15_001), 2.2);
});

// --- 보증 종류·범위 ---------------------------------------------------------

test("보증 종류 모름: 한도 2.22억~2.5억 범위와 필요 현금 범위 동시 표시", () => {
  const r = run({ guaranteeType: "unknown" });
  const p = product(r, "newlywed");
  assert.deepEqual(p.loanCapRangeMan, [22_200, 25_000]);
  assert.deepEqual(p.loanRangeMan, [22_200, 25_000]);
  assert.deepEqual(p.requiredCashRangeMan, [8_000, 10_800]);
  assert.equal(p.loanMan, 22_200); // 결론 계산은 보수적인 쪽
  assert.match(p.warnings.join(" "), /범위로 표시합니다/);
  // 비수도권은 보증 종류와 무관하게 1.6억
  const local = product(
    run({ guaranteeType: "unknown", region: "local", depositMan: 30_000 }),
    "newlywed",
  );
  assert.deepEqual(local.loanCapRangeMan, [16_000, 16_000]);
  assert.equal(local.loanMan, 16_000);
});

// --- 혼인·출생 날짜 판정 -----------------------------------------------------

test("혼인신고일 기준 7년: 정확히 7년 통과, 하루 지나면 불가", () => {
  assert.equal(
    product(run({ marriageDate: "2019-12-31" }), "newlywed").eligible,
    true,
  );
  assert.equal(
    product(run({ marriageDate: "2019-12-30" }), "newlywed").eligible,
    false,
  );
  assert.equal(product(run({ marriageDate: null }), "newlywed").eligible, false);
  const planned = run({
    marriageDate: null,
    marriagePlannedWithin3Months: true,
  });
  assert.equal(product(planned, "newlywed").eligible, true);
  // 결혼 예정은 미혼일 때만 — 혼인신고일이 있으면 입력 오류
  const conflict = run({ marriagePlannedWithin3Months: true });
  assert.ok(conflict.inputIssues.length > 0);
  assert.equal(conflict.conclusion, null);
});

test("신생아 출생일 기준 2년: 정확히 2년 통과, 하루 지나면 불가, 임신 중 불가", () => {
  const patch = { childrenCount: 1, depositMan: 30_000 };
  assert.equal(
    product(run({ ...patch, newbornBirthDate: "2024-12-31" }), "newborn")
      .eligible,
    true,
  );
  assert.equal(
    product(run({ ...patch, newbornBirthDate: "2024-12-30" }), "newborn")
      .eligible,
    false,
  );
  const pregnant = product(
    run({ ...patch, newbornBirthDate: "2027-06-01" }),
    "newborn",
  );
  assert.equal(pregnant.eligible, false);
  assert.match(pregnant.failReasons.join(" "), /임신 중은.*대상이 아닙니다/);
  // 출생일 있는데 자녀 0명이면 입력 오류
  const noChild = run({ childrenCount: 0, newbornBirthDate: "2026-06-01" });
  assert.ok(noChild.inputIssues.length > 0);
  assert.equal(noChild.conclusion, null);
});

test("신생아 기존 자녀 우대: 1명 0.1, 2명 0.2, 3명 0.4(셋째부터 0.2), 4명은 상한 0.5", () => {
  const discount = (older) =>
    product(
      run({
        childrenCount: older + 1,
        newbornBirthDate: "2026-06-01",
        preferential: {
          electronicContract: false,
          newbornOlderMinorChildren: older,
        },
      }),
      "newborn",
    ).preferentialDiscountPct;
  assert.equal(discount(1), 0.1);
  assert.equal(discount(2), 0.2);
  assert.equal(discount(3), 0.4);
  assert.equal(discount(4), 0.5);
});

test("신생아 최종 하한 1.0%: 최저구간 + 우대 상한이어도 1.0% 밑으로 안 감", () => {
  const r = run({
    applicantIncomeMan: 2_000,
    spouseIncomeMan: 0,
    depositMan: 5_000,
    childrenCount: 5,
    newbornBirthDate: "2026-06-01",
    preferential: { newbornAdditionalChildren: 2, newbornOlderMinorChildren: 2 },
  });
  const p = product(r, "newborn");
  assert.equal(p.baseRatePct, 1.3);
  assert.equal(p.preferentialDiscountPct, 0.5);
  assert.equal(p.finalRatePct, 1.0);
});

// --- 청년 경계 ---------------------------------------------------------------

test("청년 중소기업 만 35~39세: 복무기간 없으면 확인 필요, 있으면 그만큼만 연장", () => {
  const patch = {
    marriageDate: null,
    depositMan: 20_000,
    preferential: { youthSmeWorker: true },
  };
  const noService = product(
    withCombined(4_000, { ...patch, ageYears: 36 }),
    "youth",
  );
  assert.equal(noService.eligible, false);
  assert.equal(noService.needsCheck, true);
  assert.match(noService.checkReasons.join(" "), /복무기간 확인 필요/);

  const served = product(
    withCombined(4_000, { ...patch, ageYears: 36, militaryServiceMonths: 24 }),
    "youth",
  );
  assert.equal(served.eligible, true);
  const shortService = product(
    withCombined(4_000, { ...patch, ageYears: 37, militaryServiceMonths: 24 }),
    "youth",
  );
  assert.equal(shortService.eligible, false);
  const age40 = product(
    withCombined(4_000, { ...patch, ageYears: 40, militaryServiceMonths: 60 }),
    "youth",
  );
  assert.equal(age40.eligible, false);
  // 중소기업이 아니면 만 35세부터 불가
  assert.equal(
    product(
      withCombined(4_000, { marriageDate: null, depositMan: 20_000, ageYears: 35 }),
      "youth",
    ).eligible,
    false,
  );
});

test("만 25세 미만 단독세대주: 우대 체크와 상관없이 한도 1.2억·전용 60㎡", () => {
  const patch = {
    marriageDate: null,
    depositMan: 30_000,
    ageYears: 24,
    youthSingleHousehold: true,
    preferential: { electronicContract: false },
  };
  const p = product(withCombined(3_000, { ...patch, exclusiveAreaM2: 60 }), "youth");
  assert.equal(p.eligible, true);
  assert.equal(p.loanMan, 12_000);
  assert.equal(p.preferentialDiscountPct, 0.3);
  assert.equal(
    product(withCombined(3_000, { ...patch, exclusiveAreaM2: 61 }), "youth")
      .eligible,
    false,
  );
  // 배우자·자녀가 있으면 단독세대주로 켤 수 없음
  assert.ok(run({ youthSingleHousehold: true }).inputIssues.length > 0);
  assert.ok(
    run({
      marriageDate: null,
      childrenCount: 1,
      youthSingleHousehold: true,
    }).inputIssues.length > 0,
  );
});

test("전용면적: 비수도권 85㎡ 초과~100㎡ 이하는 확인 필요(읍·면), 수도권·100㎡ 초과는 불가", () => {
  const local90 = product(
    run({ region: "local", depositMan: 30_000, exclusiveAreaM2: 90 }),
    "newlywed",
  );
  assert.equal(local90.eligible, false);
  assert.equal(local90.needsCheck, true);
  assert.match(local90.checkReasons.join(" "), /읍·면 여부 확인 필요/);
  assert.equal(
    product(run({ exclusiveAreaM2: 90 }), "newlywed").needsCheck,
    false,
  );
  assert.equal(
    product(run({ exclusiveAreaM2: 90 }), "newlywed").eligible,
    false,
  );
  assert.equal(
    product(
      run({ region: "local", depositMan: 30_000, exclusiveAreaM2: 101 }),
      "newlywed",
    ).eligible,
    false,
  );
  assert.equal(product(run({ exclusiveAreaM2: 85 }), "newlywed").eligible, true);
});

// --- 소득 상한·한도·우대 (기존 규칙 유지) ------------------------------------

test("일반 소득 상한: 미혼·무자녀 5,000만 통과 / 5,001만 불가, 2자녀 6,000만 완화", () => {
  const patch = { marriageDate: null, depositMan: 20_000 };
  assert.equal(product(withCombined(5_000, patch), "general").eligible, true);
  assert.equal(product(withCombined(5_001, patch), "general").eligible, false);
  const twoKids = { marriageDate: null, childrenCount: 2, depositMan: 40_000 };
  const ok = product(withCombined(6_000, twoKids), "general");
  assert.equal(ok.eligible, true);
  assert.equal(ok.loanMan, 25_000);
  assert.equal(product(withCombined(6_001, twoKids), "general").eligible, false);
});

test("신혼 소득 상한: 합산 7,500만 통과, 신청인 5,000만+배우자 2,501만은 예외로 가능", () => {
  assert.equal(product(withCombined(7_500), "newlywed").eligible, true);
  const exception = product(
    run({ applicantIncomeMan: 5_000, spouseIncomeMan: 2_501 }),
    "newlywed",
  );
  assert.equal(exception.eligible, true);
  assert.equal(exception.baseRatePct, 3.6);
});

test("신생아 소득: 합산 1.3억 통과, 외벌이 초과 불가, 맞벌이 2억·각 1.3억", () => {
  const patch = {
    childrenCount: 1,
    newbornBirthDate: "2026-06-01",
    depositMan: 30_000,
  };
  assert.equal(product(withCombined(13_000, patch), "newborn").eligible, true);
  assert.equal(product(withCombined(13_001, patch), "newborn").eligible, false);
  const dual = run({ applicantIncomeMan: 10_000, spouseIncomeMan: 10_000, ...patch });
  assert.equal(product(dual, "newborn").eligible, true);
  assert.equal(product(dual, "newborn").incomeCapMan, 20_000);
  const oneOver = product(
    run({ applicantIncomeMan: 13_001, spouseIncomeMan: 6_000, ...patch }),
    "newborn",
  );
  assert.equal(oneOver.eligible, false);
  assert.equal(oneOver.needsCheck, true);
  assert.equal(
    product(run({ applicantIncomeMan: 10_001, spouseIncomeMan: 10_000, ...patch }), "newborn")
      .eligible,
    false,
  );
});

test("보증금 상한·한도 캡: 신혼 수도권 4억, 일반 70%·1.2억, 청년 1.5억, 신생아 2.4억", () => {
  assert.equal(product(run({ depositMan: 40_000 }), "newlywed").eligible, true);
  assert.equal(product(run({ depositMan: 40_001 }), "newlywed").eligible, false);
  const general = product(
    withCombined(4_000, { marriageDate: null, depositMan: 30_000 }),
    "general",
  );
  assert.equal(general.loanMan, 12_000);
  const youth = product(
    withCombined(4_000, { marriageDate: null, depositMan: 30_000, ageYears: 30 }),
    "youth",
  );
  assert.equal(youth.loanMan, 15_000);
  const newborn = product(
    run({ childrenCount: 1, newbornBirthDate: "2026-06-01", depositMan: 50_000 }),
    "newborn",
  );
  assert.equal(newborn.loanMan, 24_000);
});

test("우대 택1·상한: 기초 1.0만, 2자녀+전자계약 0.5 상한, 다자녀 0.7 상한", () => {
  const pickOne = product(
    withCombined(3_000, {
      marriageDate: null,
      depositMan: 20_000,
      childrenCount: 1,
      preferential: {
        electronicContract: false,
        basicLivingOrNearPoor: true,
        vulnerableHousehold: true,
      },
    }),
    "general",
  );
  assert.equal(pickOne.preferentialDiscountPct, 1.0);
  assert.equal(product(run({ childrenCount: 2 }), "newlywed").preferentialDiscountPct, 0.5);
  assert.equal(product(run({ childrenCount: 3 }), "newlywed").preferentialDiscountPct, 0.7);
});

test("지방 -0.2%p는 기본금리 차감이라 우대 상한 밖", () => {
  const p = product(
    run({ region: "local", depositMan: 30_000, childrenCount: 3 }),
    "newlywed",
  );
  assert.equal(p.baseRatePct, 3.3);
  assert.equal(p.localDiscountPct, 0.2);
  assert.equal(p.preferentialDiscountPct, 0.7);
  assert.equal(p.finalRatePct, 2.4);
  assert.doesNotMatch(p.warnings.join(" "), /2차|미확인/);
});

// --- 은행·결론·대안 ----------------------------------------------------------

test("은행은 10월 평균만·항상 확인 필요: 한국은행 4.63%, 범위 화면 표시 없음, HF 보증한도 4억", () => {
  const p = product(run({ depositMan: 60_000 }), "bank");
  assert.equal(p.finalRatePct, 4.63);
  assert.equal(p.loanMan, 40_000);
  assert.equal(p.eligible, false);
  assert.equal(p.needsCheck, true);
  assert.match(p.warnings.join(" "), /한국은행 2026년 10월 금융기관 가중평균금리/);
  assert.doesNotMatch(p.warnings.join(" "), /4\.04~4\.93%/);
  assert.match(p.warnings.join(" "), /HF 보증한도 4억원\(무주택\), 실제 대출액은 소득·부채 심사에 따라 다릅니다/);
  assert.doesNotMatch(p.warnings.join(" "), /4억 4,400만원/);
});

test("순자산 미입력: needsCheck 후보를 보여주고 안 맞아요 문구는 없음", () => {
  const r = run({ netAssetsMan: null });
  assert.equal(r.status, "needsCheck");
  assert.equal(product(r, "newlywed").needsCheck, true);
  assert.equal(r.conclusion, null);
  assert.equal(r.pendingConclusion.id, "newlywed");
  assert.equal(r.pendingConclusion.loanMan, 25_000);
  assert.match(r.pendingCheckReasons.join(" "), /순자산 확인 필요/);
  assert.doesNotMatch(r.conclusionReason, /안 맞아요/);
});

test("현금 조금 모자란 더 싼 상품 동시 표시: 신혼 2.9% 결론, 현금 1,000만 더 있으면 신생아 2.4%", () => {
  const r = run({ childrenCount: 1, newbornBirthDate: "2026-06-01" });
  assert.equal(r.conclusion.id, "newlywed");
  assert.equal(r.conclusion.finalRatePct, 2.9);
  assert.equal(r.conclusion.monthlyInterestWon, 604_167);
  assert.ok(r.cheaperAlternative);
  assert.equal(r.cheaperAlternative.product.id, "newborn");
  assert.equal(r.cheaperAlternative.product.finalRatePct, 2.4);
  assert.equal(r.cheaperAlternative.product.monthlyInterestWon, 480_000);
  assert.equal(r.cheaperAlternative.extraCashMan, 1_000);
});

test("결론: 현금 전부 부족이면 부족액 가장 작은 정책상품 (은행 제외)", () => {
  const r = run({ cashMan: 1_000 });
  assert.equal(r.conclusion.id, "newlywed"); // 필요 8,000만, 부족 7,000만
  assert.match(r.conclusionReason, /현금이 가장 적게 드는 상품/);
  // 부족액은 문장이 아니라 화면의 '내 현금' 줄이 이 값으로 보여준다.
  assert.equal(r.conclusion.cashShortfallMan, 7_000);
});

test("결론 없음: 보증금 8억이면 정책상품 전부 불가", () => {
  const r = run({ depositMan: 80_000 });
  assert.equal(r.conclusion, null);
  assert.equal(
    r.conclusionReason,
    "정책대출 자격에 맞지 않습니다. 은행 상담이 필요합니다",
  );
});

test("공통 확인사항: 계약금 5%, 3개월 신청, 세대원 기존 대출", () => {
  const r = run();
  const text = r.commonChecks.join(" ");
  assert.match(text, /계약금.*5% 이상/);
  assert.match(text, /잔금일과 전입일 중 빠른 날부터 3개월/);
  assert.match(text, /세대원의 기존 전세·주택담보대출/);
});

test("금액 표시: 억으로 딱 떨어지지 않으면 '3억 4,501만원' 형식", () => {
  assert.equal(formatManWon(30_000), "3억원");
  assert.equal(formatManWon(34_501), "3억\u00a04,501만원");
  assert.equal(formatManWon(40_000), "4억원");
  assert.equal(formatManWon(8_000), "8,000만원");
  assert.equal(formatManWon(22_200), "2억\u00a02,200만원");
  assert.equal(formatManWon(25_000), "2억\u00a05,000만원");
});

// --- 2차 수정 확인표 ----------------------------------------------------------
// 기본값은 1차 표와 같다. 2·3번 화면 빈칸은 Playwright 검수에서 확인한다.

test("2차 표1: 기본값 → confirmed, 신혼 2.5억, 3.20%, 월 666,667원", () => {
  const r = run();
  assert.equal(r.status, "confirmed");
  assert.equal(r.conclusion.id, "newlywed");
  assert.equal(r.conclusion.loanMan, 25_000);
  assert.equal(r.conclusion.finalRatePct, 3.2);
  assert.equal(r.conclusion.monthlyInterestWon, 666_667);
  assert.match(r.conclusionReason, /보유 현금으로 가능한 상품 중 금리가 가장 낮아요/);
  assert.doesNotMatch(r.conclusionReason, /이자가 가장 적은/);
});

test("2차 표2·3 계산부: 신청인 소득 빈칸은 inputError, 순자산 빈칸은 needsCheck 후보 신혼", () => {
  const blankIncome = run({ applicantIncomeMan: null });
  assert.equal(blankIncome.status, "inputError");
  assert.equal(blankIncome.conclusion, null);
  assert.equal(blankIncome.pendingConclusion, null);
  assert.equal(blankIncome.products.length, 0);
  assert.match(blankIncome.inputIssues.join(" "), /입력이 필요해요: 신청인 연소득/);

  const blankAssets = run({ netAssetsMan: null });
  assert.equal(blankAssets.status, "needsCheck");
  assert.equal(blankAssets.pendingConclusion.id, "newlywed");

  // 직접 넣은 0은 빈칸이 아니라 0으로 계산한다.
  const zeroIncome = run({ applicantIncomeMan: 0, spouseIncomeMan: 0 });
  assert.notEqual(zeroIncome.status, "inputError");
  assert.equal(zeroIncome.combinedIncomeMan, 0);
  for (const patch of [
    { depositMan: null },
    { cashMan: null },
    { spouseIncomeMan: null },
    { ageYears: null },
    { exclusiveAreaM2: null },
    { childrenCount: null },
    { applicationDate: null },
    { preferential: { newbornAdditionalChildren: null } },
  ]) {
    assert.equal(run(patch).status, "inputError", JSON.stringify(patch));
  }
});

test("2차 표4·5: 순자산 모름은 needsCheck, 유주택까지 겹치면 ineligible", () => {
  const unknown = run({ netAssetsMan: null });
  assert.equal(unknown.status, "needsCheck");
  assert.equal(unknown.pendingConclusion.id, "newlywed");
  assert.equal(unknown.pendingConclusion.loanMan, 25_000);
  assert.doesNotMatch(unknown.conclusionReason, /안 맞아요/);
  const homeless = run({ netAssetsMan: null, homeless: false });
  assert.equal(homeless.status, "ineligible");
  assert.equal(homeless.pendingConclusion, null);
  assert.equal(
    homeless.conclusionReason,
    "정책대출 자격에 맞지 않습니다. 은행 상담이 필요합니다",
  );
});

test("2차 표6: 지방·보증금 2억·90㎡ → needsCheck, 후보 신혼 1.6억, 3.00%, 월 400,000원", () => {
  const r = run({ region: "local", depositMan: 20_000, exclusiveAreaM2: 90 });
  assert.equal(r.status, "needsCheck");
  assert.equal(r.conclusion, null);
  assert.equal(r.pendingConclusion.id, "newlywed");
  assert.equal(r.pendingConclusion.loanMan, 16_000);
  assert.equal(r.pendingConclusion.finalRatePct, 3.0);
  assert.equal(r.pendingConclusion.monthlyInterestWon, 400_000);
  assert.match(r.pendingCheckReasons.join(" "), /읍·면 여부 확인 필요/);
});

test("2차 표7: HF → confirmed, 2.22억, 부족 2,800만, 이자가 가장 적은 문구 없음", () => {
  const r = run({ guaranteeType: "HF" });
  assert.equal(r.status, "confirmed");
  assert.equal(r.conclusion.loanMan, 22_200);
  assert.equal(r.conclusion.cashShortfallMan, 2_800);
  assert.doesNotMatch(r.conclusionReason, /이자가 가장 적은/);
  assert.match(r.conclusionReason, /현금이 가장 적게 드는 상품/);
});

test("2차 표8·9: 배우자 신청 안내 needsCheck, 둘 다 5,500만이면 ineligible", () => {
  const swap = run({ applicantIncomeMan: 5_500, spouseIncomeMan: 3_000 });
  assert.equal(swap.status, "needsCheck");
  assert.equal(swap.conclusion, null);
  assert.equal(swap.pendingConclusion.id, "newlywed");
  assert.equal(swap.pendingConclusion.finalRatePct, 3.5);
  assert.equal(swap.pendingConclusion.monthlyInterestWon, 729_167);
  assert.match(
    swap.pendingCheckReasons.join(" "),
    /배우자가 신청하면 가능할 수 있습니다\. 배우자가 임대차계약의 계약자인지 은행 확인이 필요합니다/,
  );
  assert.equal(product(swap, "newlywed").eligible, false);

  const both = run({ applicantIncomeMan: 5_500, spouseIncomeMan: 5_500 });
  assert.equal(both.status, "ineligible");
  assert.equal(both.pendingConclusion, null);
});

test("2차 표10~13: 중소기업 청년 병역 연장 경계", () => {
  const patch = {
    marriageDate: null,
    applicantIncomeMan: 4_000,
    spouseIncomeMan: 0,
    depositMan: 20_000,
    preferential: { youthSmeWorker: true },
  };
  const youth = (ageYears, militaryServiceMonths) =>
    product(run({ ...patch, ageYears, militaryServiceMonths }), "youth");
  const t10 = youth(35, 6);
  assert.equal(t10.needsCheck, true);
  assert.equal(t10.eligible, false);
  assert.equal(youth(35, 12).eligible, true);
  const t12 = youth(36, 18);
  assert.equal(t12.needsCheck, true);
  assert.equal(t12.eligible, false);
  const t13 = youth(37, 24);
  assert.equal(t13.eligible, false);
  assert.equal(t13.needsCheck, false);
  assert.equal(youth(40, 60).eligible, false);
});

test("2차 표14: 접수일 2020-01-01은 inputError, 2028-01-01 이후는 확인 필요", () => {
  const past = run({ applicationDate: "2020-01-01" });
  assert.equal(past.status, "inputError");
  assert.equal(past.conclusion, null);
  const future = run({ applicationDate: "2028-01-01" });
  assert.equal(future.status, "needsCheck");
  assert.equal(future.conclusion, null);
  assert.equal(future.pendingConclusion.id, "newlywed");
  assert.match(future.pendingCheckReasons.join(" "), /그때 기준은 아직 확인 전입니다/);
});

test("2차 표15·16: 단독세대주 모름은 청년 확인 필요, 지방 90㎡ 청년은 불가", () => {
  const patch = {
    marriageDate: null,
    applicantIncomeMan: 4_000,
    spouseIncomeMan: 0,
    depositMan: 20_000,
  };
  const unknown = product(
    run({ ...patch, ageYears: 24, youthSingleHousehold: null }),
    "youth",
  );
  assert.equal(unknown.eligible, false);
  assert.equal(unknown.needsCheck, true);
  assert.match(unknown.checkReasons.join(" "), /단독세대주 여부 확인 필요/);
  assert.deepEqual(unknown.loanCapRangeMan, [12_000, 15_000]);
  const local90 = product(
    run({ ...patch, region: "local", exclusiveAreaM2: 90, ageYears: 30 }),
    "youth",
  );
  assert.equal(local90.eligible, false);
  assert.equal(local90.needsCheck, false);
});

test("2차 A3: 금리 동률이면 대출 더 받는 쪽을 골랐다고 알린다", () => {
  const r = run({
    ageYears: 30,
    marriageDate: "2024-05-01",
    depositMan: 29_861,
    cashMan: 28_983,
    applicantIncomeMan: 1_272,
    spouseIncomeMan: 5_751,
  });
  assert.equal(r.status, "confirmed");
  assert.equal(r.conclusion.id, "newlywed");
  assert.equal(r.conclusion.monthlyInterestWon, 637_013);
  assert.equal(product(r, "youth").finalRatePct, r.conclusion.finalRatePct);
  assert.equal(product(r, "youth").monthlyInterestWon, 400_000);
  assert.match(r.conclusionReason, /보유 현금으로 가능한 상품 중 금리가 가장 낮아요/);
  assert.match(r.conclusionReason, /금리가 같아 대출을 더 받을 수 있는 쪽을 골랐어요/);
});

test("2차 A2: confirmed인데 확인 남은 더 낮은 금리가 있으면 같이 보여준다", () => {
  const r = run({
    marriageDate: null,
    ageYears: 36,
    militaryServiceMonths: 18,
    depositMan: 20_000,
    applicantIncomeMan: 4_000,
    spouseIncomeMan: 0,
    preferential: { youthSmeWorker: true },
  });
  assert.equal(r.status, "confirmed");
  assert.equal(r.conclusion.id, "general");
  assert.ok(r.pendingCheaperAlternative);
  assert.equal(r.pendingCheaperAlternative.id, "youth");
  assert.ok(r.pendingCheaperAlternative.finalRatePct < r.conclusion.finalRatePct);
});

test("2차 B3·B7: 신생아 우대 자녀 수 합계 검증, HF 주의 문구", () => {
  const mismatch = run({
    childrenCount: 1,
    newbornBirthDate: "2026-06-01",
    preferential: { newbornAdditionalChildren: 3, newbornOlderMinorChildren: 3 },
  });
  assert.equal(mismatch.status, "inputError");
  const onlyOne = run({
    childrenCount: 1,
    newbornBirthDate: "2026-06-01",
    preferential: { newbornAdditionalChildren: 1 },
  });
  assert.equal(onlyOne.status, "inputError");
  for (const guaranteeType of ["HF", "unknown"]) {
    const p = product(
      run({
        guaranteeType,
        childrenCount: 1,
        newbornBirthDate: "2026-06-01",
        depositMan: 50_000,
      }),
      "newborn",
    );
    assert.equal(p.loanMan, 24_000);
    assert.match(p.warnings.join(" "), /보증 종류별 한도 확인 필요/);
  }
});

test("2차 B8: 금지 문구 없음", () => {
  const r = run({ netAssetsMan: null });
  const allText = [
    r.conclusionReason,
    ...r.commonChecks,
    ...r.products.flatMap((p) => [
      ...p.failReasons,
      ...p.checkReasons,
      ...p.warnings,
      ...p.preferentialLines,
    ]),
  ].join(" ");
  assert.doesNotMatch(allText, /하세요|보세요|주세요|두세요/);
});

// --- 앱에 합치면서 고친 다섯 가지 -------------------------------------------

test("합치기 1: 시계가 2027·2028년이어도 오늘을 넘겨주면 같은 결과, 지난 접수일만 막는다", () => {
  assert.equal(evaluateJeonseCalc(base, "2026-12-31").status, "confirmed");
  const late = evaluateJeonseCalc(base, "2027-01-01");
  assert.equal(late.status, "inputError");
  assert.match(late.inputIssues.join(" "), /접수/);
});

test("합치기 2: 큰아이 생년월일을 넣어도 신생아 자녀 수 검증이 전체를 막지 않는다", () => {
  const older = run({
    childrenCount: 1,
    newbornBirthDate: "2020-06-01",
    preferential: { newbornOlderMinorChildren: 1 },
  });
  assert.equal(older.status, "confirmed");
  assert.equal(older.conclusion.id, "newlywed");
  // 진짜 신생아 집에서 자녀 수 합이 안 맞으면 그대로 알린다.
  const mismatch = run({
    childrenCount: 1,
    newbornBirthDate: "2026-06-01",
    preferential: { newbornOlderMinorChildren: 1 },
  });
  assert.equal(mismatch.status, "inputError");
});

test("합치기 3: 입력 안내에 '입력이 필요해요'가 두 번 붙지 않는다", () => {
  const r = run({ applicantIncomeMan: null, ageYears: null, homeless: null });
  assert.equal(r.status, "inputError");
  assert.deepEqual(r.products, []);
  for (const issue of r.inputIssues)
    assert.equal(issue.split("입력이 필요해요").length, 2, issue);
  assert.ok(r.inputIssues.some((i) => i.includes("무주택")));
});

test("합치기 4: 유주택이면 2028년 접수여도 확인 필요가 아니라 불가", () => {
  const r = run({ homeless: false, applicationDate: "2028-01-01" });
  assert.equal(r.status, "ineligible");
  assert.equal(r.pendingConclusion, null);
  assert.match(r.conclusionReason, /아직 확인 전입니다/);
});

test("혼인신고일을 모르면 혼인기간으로 보고 7년째만 확인 필요로 둔다", () => {
  const years = (marriageYears, patch = {}) =>
    run({ marriageDate: undefined, marriageYears, ...patch });
  assert.equal(years(3).conclusion.id, "newlywed");
  assert.equal(product(years(7), "newlywed").needsCheck, true);
  assert.equal(product(years(7), "newlywed").eligible, false);
  assert.match(years(7).pendingCheckReasons.join(" "), /혼인신고일/);
  assert.equal(product(years(8), "newlywed").needsCheck, false);
  assert.equal(product(years(8), "newlywed").eligible, false);
  assert.equal(years(undefined).status, "inputError");
});

test("순자산 상한은 접수일에 맞는 사실 값을 쓴다", () => {
  assert.equal(calc.netAssetCapFactId("2026-12-31"), "fact:beotimmok.net-asset-cap");
  assert.equal(calc.netAssetCapFactId("2027-01-01"), "fact:beotimmok.net-asset-cap-2027");
  assert.equal(calc.netAssetCapFactId("2028-01-01"), "fact:beotimmok.net-asset-cap-2027");
});

test("내 정보 판정과 계산기가 같은 상품에 같은 대출액·금리·판정을 낸다", () => {
  let compared = 0;
  for (const region of ["capital", "other"])
    for (const deposit of [9_000, 20_000, 30_000, 33_000, 40_000, 45_000])
      for (const [mine, spouse] of [[2_000, 0], [3_000, 2_000], [4_500, 2_500], [4_500, 4_000], [6_000, 5_500], [5_500, 3_000]])
        for (const marriageYears of [2, 7, 9])
          for (const childCount of [0, 2])
            for (const netAssetsMan of [10_000, 36_000]) {
              const rows = evaluateJeonseLoans(
                {
                  region, marriageStatus: "married", marriageYears, childCount,
                  ageYears: 30, combinedIncomeMan: mine + spouse,
                  applicantIncomeMan: mine, netAssetsMan, homeCount: 0, depositMan: deposit,
                },
                "2026-12-25",
              );
              const full = run({
                applicationDate: "2026-12-25",
                region: region === "other" ? "local" : "capital",
                depositMan: deposit, applicantIncomeMan: mine, spouseIncomeMan: spouse,
                marriageDate: undefined, marriageYears, childrenCount: childCount,
                ageYears: 30, netAssetsMan, preferential: { electronicContract: false },
              });
              for (const id of ["general", "youth", "newlywed"]) {
                const a = rows.find((r) => r.id === id);
                const b = product(full, id);
                const label = JSON.stringify({ id, region, deposit, mine, spouse, marriageYears, childCount, netAssetsMan });
                assert.equal(a.status, b.eligible ? "eligible" : b.needsCheck || b.checkReasons.some((r) => r.includes("배우자가 신청")) && b.failReasons.length === 0 ? "check" : a.status, label);
                if (a.status === "eligible") assert.equal(b.eligible, true, label);
                if (a.status === "ineligible") assert.equal(b.eligible || b.needsCheck, false, label);
                // 7년째는 신혼 한도로 볼지 갈려 확인 필요로만 맞춘다.
                if (a.loanMan !== null) assert.equal(a.loanMan, b.loanMan, label);
                if (a.status === "eligible" && b.preferentialDiscountPct === 0)
                  assert.equal(a.exampleRatePct, b.finalRatePct, label);
                compared++;
              }
            }
  assert.ok(compared > 1_000);
});
