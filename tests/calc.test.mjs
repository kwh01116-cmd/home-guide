// 계산 검산 테스트 (단위: 만원)
//
// 실행: npm test  또는  node --test tests/calc.test.mjs
// 실제 src/calc.ts를 직접 import해 검증한다(Node 24의 타입 스트리핑 사용.
// calc.ts는 erasable 문법만 써야 한다 — enum 등 런타임 TS 문법 금지).
//
// 기대값 변경 이력:
// - 기존 검산 케이스(필요 자기자본·부족액)는 세금·수수료 제외 기준이었다.
//   필요현금 정의가 취득세(생애최초 감면)·지방교육세·중개보수 추정 포함으로
//   바뀌어, 제외 기준 값은 requiredCashExclCostsMan으로 그대로 유지하고
//   포함 기준 값을 새로 추가했다. 등기·채권 등 부대비용은 여전히 제외다.
// - 매수 상한 예시 16,667만원은 세금 제외 값으로 유지하고, 포함 기준
//   16,315만원을 추가했다.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ASSUMPTIONS,
  DEFAULT_CONDITIONS,
  RATE_TYPES,
  assumptionText,
  ceilingForConditions,
  ceilingMan,
  ceilingRangeForConditions,
  closingCosts,
  diagnose,
  dsrCapBreakdown,
  dsrCapMan,
  effectiveDsrCapMan,
  evaluateCandidate,
  evaluatePaths,
  evaluatePolicyLoans,
  existingDebtDeduction,
  loanFor,
  ltvFor,
  priceLoanCapMan,
  rateTypeLimits,
  requiredCashMan,
  shortfallMan,
} from '../src/calc.ts';

const EXAMPLE = DEFAULT_CONDITIONS; // 현금 5,000 · 소득 6,000 · 기존대출 0 (예시)
const DSR_CAP = 25380; // 소득 6,000만원, 변동(스트레스 +3.00%p) 기준

test('DSR 상한: 소득 비례 + 금리 유형별 스트레스 환산', () => {
  assert.equal(dsrCapMan(6000), DSR_CAP);
  assert.equal(dsrCapMan(10000), 42300);
  assert.equal(dsrCapMan(0), 0);
  const byName = Object.fromEntries(
    RATE_TYPES.map((r) => [r.name, dsrCapMan(6000, r.stressAddonPp)]),
  );
  // 고정 > 주기 > 혼합 > 변동 순으로 한도가 커야 한다.
  assert.ok(byName['고정'] > byName['주기 5년']);
  assert.ok(byName['주기 5년'] > byName['혼합 5년']);
  assert.ok(byName['혼합 5년'] > byName['변동']);
  assert.equal(byName['변동'], DSR_CAP);
});

test('C1 기존대출: 종류 미입력 시 잔액 임시 차감 + 환산 구간(보수적 주장 없음)', () => {
  const cond = { ...EXAMPLE, existingDebtMan: 2000 };
  // 점값은 잔액 차감 임시값이지만, 구간은 잔액 양쪽으로 갈린다.
  assert.equal(effectiveDsrCapMan(cond), DSR_CAP - 2000);
  const debt = existingDebtDeduction(cond);
  assert.equal(debt.known, false);
  assert.equal(debt.appliedMan, 2000);
  // 감사 재계산: 신용대출 5년 환산 약 5,398만 > 잔액 > 장기 주담대 환산 약 1,449만
  assert.equal(debt.highMan, 5398);
  assert.equal(debt.lowMan, 1449);
  assert.match(debt.note, /신용대출이면 잔액보다 큼/);
  const ev = evaluateCandidate(55000, cond);
  assert.equal(ev.debtDeductionMan, 2000);
  assert.equal(ev.debtDeduction.highMan, 5398);
  // 상한을 넘는 기존대출이면 유효 상한은 0 아래로 내려가지 않는다.
  assert.equal(effectiveDsrCapMan({ ...EXAMPLE, existingDebtMan: 99999 }), 0);
});

test('C1 기존대출: 종류를 알면 원리금 환산으로 차감한다', () => {
  const credit = { ...EXAMPLE, existingDebtMan: 2000, existingDebtType: 'credit' };
  assert.equal(existingDebtDeduction(credit).appliedMan, 5398);
  assert.equal(effectiveDsrCapMan(credit), DSR_CAP - 5398);
  const mortgage = { ...EXAMPLE, existingDebtMan: 2000, existingDebtType: 'mortgage' };
  assert.equal(existingDebtDeduction(mortgage).appliedMan, 1449);
  assert.equal(effectiveDsrCapMan(mortgage), DSR_CAP - 1449);
  // 신용대출이면 잔액 전액 차감보다 상한이 더 작아진다(방향이 갈림).
  // DSR이 병목인 현금 구간에서 비교한다.
  const rich = { ...EXAMPLE, cashMan: 20000, existingDebtMan: 2000 };
  assert.ok(ceilingForConditions({ ...rich, existingDebtType: 'credit' }) < ceilingForConditions(rich));
  assert.ok(ceilingForConditions({ ...rich, existingDebtType: 'mortgage' }) > ceilingForConditions(rich));
});

// ---- 기존 검산 케이스: [가격, 필요 자기자본(세금 제외), 부족액(세금 제외)] ----
const legacyCases = [
  [70000, 44620, 39620],
  [56500, 31120, 26120],
  [67000, 41620, 36620],
  [68500, 43120, 38120],
];

for (const [price, requiredExcl, shortfallExcl] of legacyCases) {
  test(`가격 ${price}만원 → 세금 제외 필요현금 ${requiredExcl}만원 (기존 기대값 유지)`, () => {
    const ev = evaluateCandidate(price, EXAMPLE);
    assert.equal(ev.loanMan, Math.min(Math.round(price * 0.7), DSR_CAP));
    assert.equal(ev.requiredCashExclCostsMan, requiredExcl);
    assert.equal(ev.shortfallExclCostsMan, shortfallExcl);
    assert.equal(ev.loanMan + ev.requiredCashExclCostsMan, price);
    // 포함 기준은 제외 기준 + 세금·중개 추정과 정확히 같아야 한다.
    assert.equal(ev.requiredCashMan, requiredExcl + ev.closingCostsMan);
    assert.equal(ev.shortfallMan, shortfallExcl + ev.closingCostsMan);
    assert.equal(ev.includesClosingCosts, true);
    assert.equal(ev.affordable, false);
  });
}

test('세금·중개 추정 분리: 5.5억 생애최초', () => {
  const costs = closingCosts(55000, EXAMPLE);
  // 취득세 550만 - 생애최초 감면 200만 = 350만, 교육세 55만, 중개 0.4%*1.1=242만
  assert.equal(costs.acquisitionTaxMan, 350);
  assert.equal(costs.localEducationTaxMan, 55);
  assert.equal(costs.brokerageMan, 242);
  assert.equal(costs.totalMan, 647);
  assert.equal(costs.excludesRegistrationCosts, true);
  // 생애최초가 아니면 감면이 없다.
  assert.equal(
    closingCosts(55000, { ...EXAMPLE, firstHome: false }).acquisitionTaxMan,
    550,
  );
});

test('필요현금·부족액 저수준 함수는 포함 여부를 옵션으로 분리한다', () => {
  assert.equal(requiredCashMan(55000, DSR_CAP), 29620);
  assert.equal(
    requiredCashMan(55000, DSR_CAP, { includeClosingCosts: true, conditions: EXAMPLE }),
    30267,
  );
  assert.equal(shortfallMan(55000, 5000, DSR_CAP), 24620);
  assert.equal(
    shortfallMan(55000, 5000, DSR_CAP, { includeClosingCosts: true, conditions: EXAMPLE }),
    25267,
  );
});

test('매수 상한: 세금 제외 16,667만원 유지, 포함 16,315만원', () => {
  assert.equal(ceilingMan(5000, DSR_CAP), 16667);
  assert.equal(ceilingForConditions(EXAMPLE), 16315);
  // 상한 가격에서는 포함 기준 필요현금이 현금 이내여야 한다.
  const ev = evaluateCandidate(ceilingForConditions(EXAMPLE), EXAMPLE);
  assert.ok(ev.requiredCashMan <= EXAMPLE.cashMan);
  // C2: 방공제 면제 미확인 + 등기비용 미반영이라 점값 가능이어도 경계다.
  assert.equal(ev.affordablePointEstimate, true);
  assert.equal(ev.verdict, 'borderline');
  assert.equal(ev.affordable, false);
  assert.equal(ceilingForConditions({ ...EXAMPLE, cashMan: 0 }), 0);
});

test('LTV·가격별 상한 전제', () => {
  assert.equal(ltvFor(EXAMPLE), 0.7);
  assert.equal(ltvFor({ ...EXAMPLE, firstHome: false }), 0.4);
  assert.equal(ltvFor({ ...EXAMPLE, regulated: false, firstHome: false }), 0.7);
  assert.equal(priceLoanCapMan(150000), 60000);
  assert.equal(priceLoanCapMan(200000), 40000);
  assert.equal(priceLoanCapMan(300000), 20000);
  // 가격별 상한은 수도권·규제 전체 적용: 경기 비규제도 상한이 있고,
  // 그 외 지역 비규제만 상한이 없다.
  assert.equal(priceLoanCapMan(300000, false, "capital"), 20000);
  assert.equal(priceLoanCapMan(300000, false, "seoul"), 20000);
  assert.equal(priceLoanCapMan(300000, false, "other"), Infinity);
  // 고가 주택은 가격별 상한이 LTV보다 먼저 묶인다.
  assert.equal(loanFor(300000, 999999, EXAMPLE), 20000);
});

test('병목 판정: 현금 / DSR / 기존대출', () => {
  // 예시 조건: LTV 대출 여력 11,667 < 상한 25,380 → 현금 병목
  assert.equal(diagnose(EXAMPLE).bottleneck, 'cash');
  // 현금 충분 + 소득 상한이 먼저 묶임 → DSR 병목
  assert.equal(
    diagnose({ cashMan: 20000, incomeMan: 6000, existingDebtMan: 0 }).bottleneck,
    'dsr',
  );
  // 기존대출 차감 때문에 상한이 여력 아래로 내려감 → 기존대출 병목
  const debt = diagnose({ cashMan: 10000, incomeMan: 6000, existingDebtMan: 5000 });
  assert.equal(debt.bottleneck, 'existingDebt');
  assert.equal(debt.effectiveCapMan, DSR_CAP - 5000);
  assert.match(debt.explanation, /종류 미입력/);
  // 현금 0 → 현금 병목
  assert.equal(diagnose({ cashMan: 0, incomeMan: 6000, existingDebtMan: 0 }).bottleneck, 'cash');
});

test('4경로 판정: 후보 없음이면 부족액을 0으로 만들지 않는다', () => {
  const paths = evaluatePaths(EXAMPLE, []);
  const now = paths.find((p) => p.id === 'now');
  const save = paths.find((p) => p.id === 'save');
  assert.equal(now.verdict, '후보 없음');
  assert.equal(now.numberMan, null);
  assert.equal(save.verdict, '후보 없음');
  assert.equal(save.numberMan, null);
});

test('4경로 판정: 실제 입력 반영', () => {
  const paths = evaluatePaths(EXAMPLE, [56500, 67000]);
  const now = paths.find((p) => p.id === 'now');
  assert.equal(now.verdict, '불가');
  assert.equal(now.numberMan, evaluateCandidate(56500, EXAMPLE).shortfallMan);
  const save = paths.find((p) => p.id === 'save');
  assert.match(save.numberLabel, /개월/);
  // 현금이 충분하면 지금 가능
  const rich = evaluatePaths({ ...EXAMPLE, cashMan: 50000 }, [56500]);
  assert.equal(rich.find((p) => p.id === 'now').verdict, '가능');
  assert.equal(rich.find((p) => p.id === 'save').verdict, '지금 가능');
  // 전세 경로는 상품을 분리해 보여준다(90% 숫자는 서울시 이자지원 전용).
  const jeonse = paths.find((p) => p.id === 'jeonse');
  assert.match(jeonse.numberLabel, /신혼 현금 8,000만원/);
  assert.match(jeonse.numberLabel, /은행 6,600만원/);
  assert.match(jeonse.detail, /서울시 이자지원/);
});

test('정책대출 판정: 고정 예시가 아니라 입력 소득 기준', () => {
  const at6000 = evaluatePolicyLoans(EXAMPLE);
  assert.equal(at6000.find((p) => p.id === 'bogeumjari').incomeOk, true);
  const at9000 = evaluatePolicyLoans({ ...EXAMPLE, incomeMan: 9000 });
  // C3: 보금자리론은 상향 상한(1억) 안이라 확정 초과가 아니라 확인 필요.
  assert.equal(at9000.find((p) => p.id === 'bogeumjari').incomeOk, null);
  assert.equal(at9000.find((p) => p.id === 'bogeumjari').incomeStatus, 'needs-raised-check');
  // 디딤돌은 상향 상한(8,500만)까지 넘어 확정 초과.
  assert.equal(at9000.find((p) => p.id === 'didimdol').incomeOk, false);
  // 신생아 특례는 1.3억 상한이라 9,000만에서는 소득 구간 안.
  assert.equal(at9000.find((p) => p.id === 'newborn').incomeOk, true);
  assert.match(at9000.find((p) => p.id === 'bogeumjari').verdict, /9,000만원/);
  // 생애최초가 아니면 디딤돌 소득 기준은 확정 판정하지 않는다.
  const notFirst = evaluatePolicyLoans({ ...EXAMPLE, firstHome: false });
  assert.equal(notFirst.find((p) => p.id === 'didimdol').incomeOk, null);
});

test('전제 상수 공개', () => {
  assert.equal(ASSUMPTIONS.contractRatePct, 4.5);
  assert.equal(ASSUMPTIONS.stressAddonPp, 3.0);
  assert.equal(ASSUMPTIONS.termYears, 30);
  assert.equal(ASSUMPTIONS.ltvFirstHomeRegulated, 0.7);
});

test('부족액은 음수가 되지 않고, 세금 포함 시 구매가능이 더 엄격하다', () => {
  const ev = evaluateCandidate(10000, EXAMPLE);
  assert.equal(ev.shortfallExclCostsMan, 0);
  assert.ok(ev.shortfallMan >= 0);
  // 세금 제외로는 가능하지만 포함으로는 부족한 경계
  const edge = evaluateCandidate(16316, EXAMPLE);
  assert.equal(edge.affordable, false);
});

test('C2 방공제·등기비용: 구간이 현금을 걸치면 경계, 상단까지 닿으면 가능', () => {
  // 점값 필요현금 = 현금인 가격(상한가) — 방공제 미확인이라 경계.
  const edge = evaluateCandidate(16315, EXAMPLE);
  assert.equal(edge.verdict, 'borderline');
  assert.equal(edge.requiredCashRangeMan.highMan, edge.requiredCashMan + 5500 + 380);
  assert.match(edge.verdictReasons.join(' '), /방공제 면제 미확인/);
  assert.match(edge.verdictReasons.join(' '), /MCI·MCG/);
  assert.match(edge.verdictReasons.join(' '), /등기·채권/);
  // 면제 확인 + 등기비용 상단까지 현금이 닿으면 가능으로 확정.
  const confirmed = { ...EXAMPLE, cashMan: 6000, bangGongjeExempt: true };
  const ok = evaluateCandidate(16315, confirmed);
  assert.equal(ok.requiredCashRangeMan.highMan, ok.requiredCashMan + 380);
  assert.equal(ok.verdict, 'affordable');
  // 면제 불가 확인이면 점값 대출에서 방공제가 차감된다.
  const deducted = evaluateCandidate(55000, { ...EXAMPLE, bangGongjeExempt: false });
  const exempt = evaluateCandidate(55000, { ...EXAMPLE, bangGongjeExempt: true });
  assert.equal(deducted.bangGongjeAppliedMan, 5500);
  assert.equal(deducted.loanMan, exempt.loanMan - 5500);
  assert.equal(deducted.requiredCashMan, exempt.requiredCashMan + 5500);
  // 구간 하단도 못 닿으면 현금 부족.
  assert.equal(evaluateCandidate(55000, EXAMPLE).verdict, 'unaffordable');
  // 점값 여유가 등기비용 상단(380만) 이내면 경계로 강등된다.
  const nearCash = { ...EXAMPLE, bangGongjeExempt: true, cashMan: 5300 };
  assert.equal(evaluateCandidate(16315, nearCash).verdict, 'borderline');
});

test('C2 상한 구간: 미확인 항목이 상한 하단을 만든다', () => {
  const range = ceilingRangeForConditions(EXAMPLE);
  assert.equal(range.pointMan, 16315);
  assert.ok(range.lowMan < range.pointMan);
  assert.match(range.note, /방공제/);
  assert.match(range.note, /등기/);
  const confirmed = ceilingRangeForConditions({ ...EXAMPLE, bangGongjeExempt: true });
  assert.ok(confirmed.lowMan > range.lowMan);
});

test('C3 정책대출: 상향 구간은 확인 필요, 상향 상한 초과만 확정', () => {
  const at8000 = evaluatePolicyLoans({ ...EXAMPLE, incomeMan: 8000 });
  // 신혼 디딤돌 8,500만 안 — 초과 확정 금지.
  assert.equal(at8000.find((p) => p.id === 'didimdol').incomeOk, null);
  assert.match(at8000.find((p) => p.id === 'didimdol').verdict, /확인 필요/);
  assert.equal(at8000.find((p) => p.id === 'didimdol').incomeLimitRaisedMan, 8500);
  // 신생아 맞벌이 2억: 1.5억은 확인 필요, 2.1억은 확정 초과.
  const at15000 = evaluatePolicyLoans({ ...EXAMPLE, incomeMan: 15000 });
  assert.equal(at15000.find((p) => p.id === 'newborn').incomeOk, null);
  assert.equal(at15000.find((p) => p.id === 'newborn').incomeLimitRaisedMan, 20000);
  const at21000 = evaluatePolicyLoans({ ...EXAMPLE, incomeMan: 21000 });
  assert.equal(at21000.find((p) => p.id === 'newborn').incomeOk, false);
  // 청년 주택드림 신혼 합산 1억.
  assert.equal(at8000.find((p) => p.id === 'youth-dream').incomeOk, null);
  // 상향 요건·합산 소득을 입력하면 확정 판정한다.
  const newlywed = evaluatePolicyLoans({
    ...EXAMPLE, incomeMan: 8000, combinedIncomeMan: 8000, newlywedOrMultiChild: true,
  });
  assert.equal(newlywed.find((p) => p.id === 'didimdol').incomeOk, true);
  const notEligible = evaluatePolicyLoans({
    ...EXAMPLE, incomeMan: 8000, newlywedOrMultiChild: false,
  });
  assert.equal(notEligible.find((p) => p.id === 'didimdol').incomeOk, false);
});

test('H1 DSR 상한: 순수 환산값과 할인 폭 공개', () => {
  const b = dsrCapBreakdown(10000);
  assert.equal(b.modelCapMan, 42300);
  assert.equal(b.pureCapMan, 47673);
  assert.equal(b.modelRatioPct, 88.7);
});

test('H2 전제 문구는 실제 조건을 반영한다', () => {
  const text = assumptionText({ ...EXAMPLE, firstHome: false, regulated: false, region: 'other' });
  assert.match(text, /그 외 지역·비규제지역·생애최초 아님/);
  assert.match(text, /LTV 70%/);
  assert.doesNotMatch(text, /서울·규제지역·생애최초 전제/);
  const regulatedNotFirst = assumptionText({ ...EXAMPLE, firstHome: false });
  assert.match(regulatedNotFirst, /LTV 40%/);
  assert.match(regulatedNotFirst, /방공제 면제 미확인/);
  assert.match(regulatedNotFirst, /88\.7%/);
});

test('H3 금리 유형별 한도는 가격별 상한과 min이다', () => {
  const limits = rateTypeLimits({ ...EXAMPLE, incomeMan: 15000 });
  const fixed = limits.find((r) => r.id === 'fixed');
  assert.ok(fixed.effectiveCapMan > 60000);
  assert.equal(fixed.loanCapMan, 60000);
  assert.equal(fixed.bottleneck, 'priceCap');
  const low = rateTypeLimits(EXAMPLE).find((r) => r.id === 'variable');
  assert.equal(low.loanCapMan, DSR_CAP);
  assert.equal(low.bottleneck, 'dsr');
});

test('H4 금리 유형별 약정금리 차등 민감도', () => {
  const limits = rateTypeLimits(EXAMPLE);
  const fixed = limits.find((r) => r.id === 'fixed');
  // 같은 약정금리 4.5% 가정 고정 상한 35,024만, 평균 5.13% 적용 시 약 32,574만.
  assert.equal(fixed.effectiveCapMan, 35024);
  assert.equal(fixed.referenceContractRatePct, 5.13);
  assert.equal(fixed.referenceRateCapMan, 32574);
  const variable = limits.find((r) => r.id === 'variable');
  assert.equal(variable.referenceContractRatePct, 4.9);
  assert.ok(variable.referenceRateCapMan < variable.effectiveCapMan);
});

test('4경로: 경계 후보만 있으면 가능으로 확정하지 않는다', () => {
  const paths = evaluatePaths(EXAMPLE, [16315]);
  assert.equal(paths.find((p) => p.id === 'now').verdict, '경계 · 확인 필요');
  assert.equal(paths.find((p) => p.id === 'now').ok, false);
  assert.equal(paths.find((p) => p.id === 'save').verdict, '경계 · 확인 필요');
});
