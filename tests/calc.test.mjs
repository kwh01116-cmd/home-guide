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
// - 2026-12-15 (교육 1일차 지적 반영): 방공제는 LTV 항에서만 차감
//   (DSR 병목인 5.5억 예시는 구간 상단에서 5,500만원이 빠짐),
//   신용대출은 공식 산정(2,000만 → 차감 5,398만에서 5,959만으로),
//   DTI·서민실수요 60%·지방 생애최초 80%·시가 기준·자격 제한 추가.
//   예시 조건 점값(상한 16,315만, 5.5억 필요현금 등)은 그대로다.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ASSUMPTIONS,
  DEFAULT_CONDITIONS,
  RATE_TYPES,
  assumptionText,
  ceilingForConditions,
  ceilingMan,
  bangGongjeManFor,
  bangGongjeTotalManFor,
  ceilingRangeForConditions,
  closingCosts,
  diagnose,
  dsrCapBreakdown,
  dsrCapMan,
  dtiCapMan,
  effectiveDsrCapMan,
  evaluateCandidate,
  evaluatePaths,
  evaluatePolicyLoans,
  heavyAcquisitionTaxRate,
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
  // 공식 산정: 연 상환 2,000/5 + 2,000*5% = 500만 → 주담대 원금 환산 약 5,959만
  // > 잔액 > 장기 주담대 환산 약 1,449만. 구간 상단도 공식값이다.
  assert.equal(debt.highMan, 5959);
  assert.equal(debt.lowMan, 1449);
  assert.match(debt.note, /종류 미입력 — 차감 구간/);
  const ev = evaluateCandidate(55000, cond);
  assert.equal(ev.debtDeductionMan, 2000);
  assert.equal(ev.debtDeduction.highMan, 5959);
  // 상한을 넘는 기존대출이면 유효 상한은 0 아래로 내려가지 않는다.
  assert.equal(effectiveDsrCapMan({ ...EXAMPLE, existingDebtMan: 99999 }), 0);
});

test('C1 기존대출: 종류를 알면 원리금 환산으로 차감한다', () => {
  const credit = { ...EXAMPLE, existingDebtMan: 2000, existingDebtType: 'credit' };
  // 신용대출 공식 산정: 2,000/5 + 2,000*5% = 연 500만 → 차감 약 5,959만
  assert.equal(existingDebtDeduction(credit).appliedMan, 5959);
  assert.equal(effectiveDsrCapMan(credit), DSR_CAP - 5959);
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
  assert.match(debt.explanation, /기존대출 차감으로 대출상한이/);
  // 현금 0 → 현금 병목
  assert.equal(diagnose({ cashMan: 0, incomeMan: 6000, existingDebtMan: 0 }).bottleneck, 'cash');
});

test('4경로 판정: 후보 없음이면 부족액을 0으로 만들지 않는다', () => {
  const paths = evaluatePaths(EXAMPLE, []);
  const now = paths.find((p) => p.id === 'now');
  const save = paths.find((p) => p.id === 'save');
  assert.equal(now.verdict.text, '후보 없음');
  assert.equal(now.numberMan, null);
  assert.equal(save.verdict.text, '후보 없음');
  assert.equal(save.numberMan, null);
});

test('4경로 판정: 실제 입력 반영', () => {
  const paths = evaluatePaths(EXAMPLE, [56500, 67000]);
  const now = paths.find((p) => p.id === 'now');
  assert.equal(now.verdict.text, '불가');
  assert.equal(now.numberMan, evaluateCandidate(56500, EXAMPLE).shortfallMan);
  const save = paths.find((p) => p.id === 'save');
  assert.match(save.numberLabel, /개월/);
  // 현금이 충분하면 지금 가능
  const rich = evaluatePaths({ ...EXAMPLE, cashMan: 50000 }, [56500]);
  assert.equal(rich.find((p) => p.id === 'now').verdict.text, '가능');
  assert.equal(rich.find((p) => p.id === 'save').verdict.text, '지금 가능');
  // 전세 경로는 상품을 분리해 보여준다(90% 숫자는 서울시 이자지원 전용).
  const jeonse = paths.find((p) => p.id === 'jeonse');
  assert.match(jeonse.numberLabel, /^보증금 /);
  assert.match(jeonse.detail, /신혼 현금 8,000만원/);
  assert.match(jeonse.detail, /은행 6,600만원/);
  assert.match(jeonse.detail, /서울시 이자지원/);
});

test('정책대출 판정: 고정 예시가 아니라 입력 소득 기준', () => {
  const at6000 = evaluatePolicyLoans(EXAMPLE);
  assert.equal(at6000.find((p) => p.id === 'bogeumjari').incomeOk, true);
  const at9000 = evaluatePolicyLoans({ ...EXAMPLE, incomeMan: 9000 });
  // C3: 보금자리론은 상향 상한(1억) 안이라 확정 초과가 아니라 확인 필요.
  assert.equal(at9000.find((p) => p.id === 'bogeumjari').incomeOk, null);
  assert.equal(at9000.find((p) => p.id === 'bogeumjari').incomeStatus, 'needs-raised-check');
  // 디딤돌은 합산 상향 상한(8,500만)을 넘지만, 신혼 여부 미입력이면
  // 1인 소득특례(신청인 6,000만 이하) 경로가 남아 확정 초과로 닫지 않는다.
  assert.equal(at9000.find((p) => p.id === 'didimdol').incomeOk, null);
  assert.match(at9000.find((p) => p.id === 'didimdol').verdict.text, /1인 소득특례/);
  // 신생아 특례는 1.3억 상한이라 9,000만에서는 소득 구간 안.
  assert.equal(at9000.find((p) => p.id === 'newborn').incomeOk, true);
  assert.match(at9000.find((p) => p.id === 'bogeumjari').verdict.text, /9,000만원/);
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
  assert.match(edge.verdictReasons.map((r) => r.text).join(' '), /방공제 면제 미확인/);
  assert.match(edge.verdictReasons.map((r) => r.text).join(' '), /MCI·MCG/);
  assert.match(edge.verdictReasons.map((r) => r.text).join(' '), /등기·채권/);
  // 면제 확인 + 등기비용 상단까지 현금이 닿으면 가능으로 확정.
  const confirmed = { ...EXAMPLE, cashMan: 6000, bangGongjeExempt: true };
  const ok = evaluateCandidate(16315, confirmed);
  assert.equal(ok.requiredCashRangeMan.highMan, ok.requiredCashMan + 380);
  assert.equal(ok.verdict, 'affordable');
  // 면제 불가 확인이면 방공제를 LTV 한도에서 차감한다. 5.5억은 DSR
  // 병목(LTV 3.85억-5,500만=3.30억 > DSR 2.538억)이라 대출이 줄지 않는다.
  const deducted = evaluateCandidate(55000, { ...EXAMPLE, bangGongjeExempt: false });
  const exempt = evaluateCandidate(55000, { ...EXAMPLE, bangGongjeExempt: true });
  assert.equal(deducted.bangGongjeAppliedMan, 5500);
  assert.equal(deducted.bangGongjeImpactMan, 0);
  assert.equal(deducted.loanMan, exempt.loanMan);
  assert.equal(deducted.requiredCashMan, exempt.requiredCashMan);
  // LTV 병목 가격에서는 차감이 그대로 대출 감소가 된다.
  const deductedLtv = evaluateCandidate(16315, { ...EXAMPLE, bangGongjeExempt: false });
  assert.equal(deductedLtv.bangGongjeImpactMan, 5500);
  assert.equal(deductedLtv.loanMan, 11421 - 5500);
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
  assert.match(at8000.find((p) => p.id === 'didimdol').verdict.text, /확인 필요/);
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
    ...EXAMPLE, incomeMan: 8000, combinedIncomeMan: 8000, newlywed: true, childCount: 0,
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
  // 추정 구간: 약정 4.98% 모델값(하단) ~ 4.5% 모델값(상단)
  assert.equal(b.estimate, true);
  assert.equal(b.rangeLowMan, 40385);
  assert.equal(b.rangeHighMan, 42300);
  assert.ok(b.rangeLowMan < b.rangeHighMan);
});

test('H2 전제 문구는 한 줄 요약으로 실제 조건을 반영한다', () => {
  const text = assumptionText({ ...EXAMPLE, firstHome: false, regulated: false, region: 'other' });
  assert.match(text, /그 외 지역·비규제지역·생애최초 아님/);
  assert.match(text, /LTV 70%/);
  assert.doesNotMatch(text, /서울·규제지역·생애최초/);
  const regulatedNotFirst = assumptionText({ ...EXAMPLE, firstHome: false });
  assert.match(regulatedNotFirst, /LTV 40%/);
  assert.match(regulatedNotFirst, /방공제 면제 미확인/);
  const example = assumptionText(EXAMPLE);
  assert.match(example, /서울·규제지역·생애최초/);
  assert.match(example, /2026년 12월 29일 기준/);
  // 공식·모델값·출처 줄글은 화면 문구에 넣지 않는다.
  for (const t of [text, regulatedNotFirst, example]) {
    assert.ok(t.length < 80, `전제 문구가 한 줄을 넘음: ${t.length}자`);
    assert.doesNotMatch(t, /min\(|88\.7%|모델값|출처|공식 산정/);
  }
  assert.equal(ASSUMPTIONS.asOf, '2026-12-29');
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
  assert.equal(paths.find((p) => p.id === 'now').verdict.text, '경계 · 확인 필요');
  assert.equal(paths.find((p) => p.id === 'now').ok, false);
  assert.equal(paths.find((p) => p.id === 'save').verdict.text, '경계 · 확인 필요');
});

test('지적1 방공제: DSR 병목이면 구간 상단에서 5,500만원이 빠진다', () => {
  const ev = evaluateCandidate(55000, EXAMPLE);
  // LTV 3.85억 - 방공제 5,500만 = 3.30억 > DSR 2.538억 → 영향 0.
  assert.equal(ev.bangGongjeImpactMan, 0);
  assert.equal(ev.requiredCashRangeMan.highMan, ev.requiredCashMan + 380);
  assert.match(ev.verdictReasons.map((r) => r.text).join(' '), /DSR가 먼저 막혀.*실제 대출 감소 영향 없음/);
  // loanDeductionMan(구 이름)도 LTV 항 차감으로 재해석된다.
  assert.equal(
    requiredCashMan(55000, DSR_CAP, { conditions: EXAMPLE, loanDeductionMan: 5500 }),
    29620,
  );
  assert.equal(
    requiredCashMan(55000, DSR_CAP, { conditions: EXAMPLE, ltvDeductionMan: 5500 }),
    29620,
  );
});

test('지적1 방공제: LTV 병목이면 실제 영향액만큼 구간이 벌어진다', () => {
  const ev = evaluateCandidate(16315, EXAMPLE);
  assert.equal(ev.bangGongjeImpactMan, 5500);
  assert.equal(ev.requiredCashRangeMan.highMan, ev.requiredCashMan + 5500 + 380);
  assert.match(ev.verdictReasons.map((r) => r.text).join(' '), /필요현금 \+5,500만원/);
  // 방 수: 1방 금액은 유지, 실제 차감은 방 수만큼 곱한다.
  const rooms2 = { ...EXAMPLE, bangGongjeRooms: 2 };
  assert.equal(bangGongjeManFor(rooms2), 5500);
  assert.equal(bangGongjeTotalManFor(rooms2), 11000);
  const ev2 = evaluateCandidate(16315, rooms2);
  assert.equal(ev2.bangGongjeMan, 11000);
  assert.equal(ev2.bangGongjeImpactMan, 11000);
});

test('지적3 DTI: 비율·기타대출 이자·loanFor min 반영', () => {
  // 생애최초 60%: 소득 6,000만*60%/12를 약정 4.5%·30년으로 환산
  assert.equal(dtiCapMan(EXAMPLE), 59208);
  // 규제 일반 40%
  assert.equal(dtiCapMan({ ...EXAMPLE, firstHome: false }), 39472);
  // 서민·실수요 60%, 비규제 60%
  assert.equal(dtiCapMan({ ...EXAMPLE, firstHome: false, seominRealDemand: true }), 59208);
  assert.equal(dtiCapMan({ ...EXAMPLE, firstHome: false, regulated: false }), 59208);
  // 기타대출 연이자 차감: 일반 2,400만 - 신용 2억*5%=1,000만 → 1,400만 환산
  assert.equal(
    dtiCapMan({ ...EXAMPLE, firstHome: false, existingDebtMan: 20000, existingDebtType: 'credit' }),
    23025,
  );
  // DTI가 LTV보다 먼저 묶이는 경우
  assert.equal(loanFor(100000, 999999, { ...EXAMPLE, firstHome: false }), 39472);
  assert.equal(evaluateCandidate(55000, EXAMPLE).dtiCapMan, 59208);
});

test('지적3 총대출 1억원 이하면 DSR 미적용, DTI는 적용', () => {
  // DSR 상한 5,000만이어도 총대출 1억까지는 DSR에 막히지 않는다.
  assert.equal(loanFor(20000, 5000, EXAMPLE), 10000);
  // 기존대출 6,000만이면 신규 4,000만까지만 면제 구간이라 상한 5,000만이 묶는다.
  assert.equal(loanFor(20000, 5000, { ...EXAMPLE, existingDebtMan: 6000 }), 5000);
  assert.equal(effectiveDsrCapMan({ ...EXAMPLE, incomeMan: 1000 }), 10000);
});

test('지적5 서민·실수요 LTV 60%와 지방 생애최초 80%', () => {
  const seomin = { ...EXAMPLE, firstHome: false, combinedIncomeMan: 9000 };
  assert.equal(ltvFor(seomin, 80000), 0.6);
  assert.equal(ltvFor(seomin, 80001), 0.4); // 가격 8억 초과
  assert.equal(ltvFor({ ...EXAMPLE, firstHome: false, seominRealDemand: true }, 55000), 0.6);
  assert.equal(ltvFor({ ...seomin, seominRealDemand: false }, 55000), 0.4);
  assert.equal(ltvFor({ ...seomin, homeCount: 1 }, 55000), 0.4); // 무주택 요건
  // 합산소득 미입력 시 입력 소득으로 대신 판정하지 않는다.
  assert.equal(ltvFor({ ...EXAMPLE, firstHome: false }, 55000), 0.4);
  assert.equal(loanFor(55000, 999999, { ...EXAMPLE, firstHome: false, seominRealDemand: true }), 33000);
  // 서민 우대가 상한을 실제로 올린다.
  assert.ok(
    ceilingForConditions({ ...EXAMPLE, cashMan: 20000, firstHome: false, combinedIncomeMan: 9000 }) >
      ceilingForConditions({ ...EXAMPLE, cashMan: 20000, firstHome: false }),
  );
  // 지방(그 외 지역) 비규제 생애최초 80%, 비생애최초·수도권 비규제는 70%
  assert.equal(ltvFor({ ...EXAMPLE, region: 'other', regulated: false }), 0.8);
  assert.equal(ltvFor({ ...EXAMPLE, region: 'other', regulated: false, firstHome: false }), 0.7);
  assert.equal(ltvFor({ ...EXAMPLE, region: 'capital', regulated: false }), 0.7);
  assert.equal(loanFor(55000, 999999, { ...EXAMPLE, region: 'other', regulated: false }), 44000);
  // 규제지역 2주택 이상 추가구입 LTV 0%
  assert.equal(ltvFor({ ...EXAMPLE, homeCount: 2 }, 55000), 0);
  assert.equal(loanFor(55000, 999999, { ...EXAMPLE, homeCount: 2 }), 0);
});

test('지적6 신용대출 공식 산정: 약정한도·1억 초과 스트레스·분할상환 유지', () => {
  const credit = { ...EXAMPLE, existingDebtMan: 2000, existingDebtType: 'credit' };
  assert.equal(existingDebtDeduction(credit).appliedMan, 5959);
  // 마이너스통장: 잔액 2,000만·약정한도 5,000만 → 연 5,000/5+2,000*5%=1,100만
  const minus = existingDebtDeduction({ ...credit, existingDebtLimitMan: 5000 });
  assert.equal(minus.appliedMan, 13110);
  // 잔액 1.2억: 금리 5%+1.5%p → 연 12,000/5+12,000*6.5%=3,180만
  const stressed = existingDebtDeduction({ ...credit, existingDebtMan: 12000 });
  assert.equal(stressed.appliedMan, 37900);
  assert.match(stressed.note, /신용대출 차감 .*잔액보다 큼/);
  // 남은 만기 입력 시 분할상환 환산 유지(구 5년 환산 5,398만)
  assert.equal(
    existingDebtDeduction({ ...credit, existingDebtTermYears: 5 }).appliedMan,
    5398,
  );
});

test('지적4 시가 기준: 가격상한 구간과 LTV가 시가로 정해진다', () => {
  const rich = { ...EXAMPLE, cashMan: 200000, incomeMan: 30000 };
  // 호가 15.2억(상한 4억) vs 시가 14.8억(상한 6억)
  assert.equal(loanFor(152000, 999999, rich), 40000);
  assert.equal(loanFor(152000, 999999, rich, { valuationPriceMan: 148000 }), 60000);
  const ev = evaluateCandidate(152000, rich, { valuationPriceMan: 148000 });
  assert.equal(ev.loanMan, 60000);
  assert.equal(ev.valuationPriceMan, 148000);
  assert.doesNotMatch(ev.verdictReasons.map((r) => r.text).join(' '), /시가\(담보평가액\) 미입력/);
  // 시가가 호가보다 낮으면 LTV 한도도 시가 기준
  assert.equal(loanFor(55000, 999999, EXAMPLE, { valuationPriceMan: 40000 }), 28000);
  // 시가 미입력 시 호가 기준 경고 사유
  const noVal = evaluateCandidate(55000, EXAMPLE);
  assert.equal(noVal.valuationPriceMan, 55000);
  assert.match(noVal.verdictReasons.map((r) => r.text).join(' '), /시가\(담보평가액\) 미입력 — 호가 기준/);
});

test('지적7 자격 제한: 돈이 맞아도 경계로 강등, 토허 안내는 강등 없음', () => {
  const creditRich = {
    ...EXAMPLE, cashMan: 100000, incomeMan: 20000,
    existingDebtMan: 12000, existingDebtType: 'credit', bangGongjeExempt: true,
  };
  const creditEv = evaluateCandidate(55000, creditRich);
  assert.equal(creditEv.verdict, 'borderline');
  assert.equal(creditEv.affordable, false);
  const creditText = creditEv.eligibilityRestrictions.map((r) => r.text).join(' ');
  assert.match(creditText, /신용대출 잔액\(마이너스통장은 약정한도\) 1억원 초과/);
  // 제한은 상환 시점이 아니라 실행일부터 1년, 그 안에 갚아도 유지된다.
  assert.match(creditText, /신용대출 실행일 확인 필요/);
  assert.match(creditText, /실행일부터 1년, 그 안에 갚아도 규제지역 구입 제한 유지/);
  assert.doesNotMatch(creditText, /상환 시점 확인 필요/);

  const jeonseRich = { ...EXAMPLE, cashMan: 100000, bangGongjeExempt: true, hasJeonseLoan: true };
  const jeonseEv = evaluateCandidate(55000, jeonseRich);
  assert.equal(jeonseEv.verdict, 'borderline');
  assert.match(jeonseEv.eligibilityRestrictions.map((r) => r.text).join(' '), /전세대출 보유자.*3억원 초과/);
  // 3억 이하면 제한 없음
  assert.equal(evaluateCandidate(25000, jeonseRich).verdict, 'affordable');

  // 토허 실거주·전입 안내는 restrictions에 있지만 판정은 강등하지 않는다.
  const ok = evaluateCandidate(16315, { ...EXAMPLE, cashMan: 6000, bangGongjeExempt: true });
  assert.equal(ok.verdict, 'affordable');
  assert.match(ok.eligibilityRestrictions.map((r) => r.text).join(' '), /토지거래허가구역.*2년 실거주/);

  // 4경로도 자격 제한 후보를 가능으로 확정하지 않는다.
  const paths = evaluatePaths(jeonseRich, [55000]);
  assert.equal(paths.find((p) => p.id === 'now').verdict.text, '경계 · 확인 필요');
  assert.match(paths.find((p) => p.id === 'now').detail, /자격 제한/);
});

test('교육2일차① 신혼 1인 소득특례: 합산 초과를 불가로 닫지 않는다', () => {
  // 신혼 합산 1억(5,000만+5,000만): 디딤돌·보금자리 모두 1인 특례로 가능.
  const couple = evaluatePolicyLoans({
    ...EXAMPLE, incomeMan: 5000, spouseIncomeMan: 5000, newlywed: true, childCount: 0,
  });
  const didim = couple.find((p) => p.id === 'didimdol');
  assert.equal(didim.incomeOk, true);
  assert.equal(didim.incomeStatus, 'single-income-exception');
  assert.match(didim.verdict.text, /0\.3%p/);
  const bogeum = couple.find((p) => p.id === 'bogeumjari');
  assert.equal(bogeum.incomeOk, true);
  assert.equal(bogeum.incomeStatus, 'single-income-exception');
  assert.match(bogeum.verdict.text, /2026년 10월 19일/);
  // 부부 모두 1인 상한 초과면 특례도 닫힌다.
  const both = evaluatePolicyLoans({
    ...EXAMPLE, incomeMan: 9000, spouseIncomeMan: 9000, newlywed: true, childCount: 0,
  });
  assert.equal(both.find((p) => p.id === 'didimdol').incomeOk, false);
  assert.equal(both.find((p) => p.id === 'bogeumjari').incomeOk, false);
  // 배우자 소득 미입력이면 배우자 신청 경로를 확인 필요로 남긴다.
  const unknownSpouse = evaluatePolicyLoans({
    ...EXAMPLE, incomeMan: 9000, newlywed: true, childCount: 0,
  });
  assert.equal(unknownSpouse.find((p) => p.id === 'didimdol').incomeOk, null);
  // 신혼이 아니면 특례가 없어 합산 초과는 확정 초과.
  const notNewlywed = evaluatePolicyLoans({
    ...EXAMPLE, incomeMan: 5000, spouseIncomeMan: 5000, newlywed: false, childCount: 0,
  });
  assert.equal(notNewlywed.find((p) => p.id === 'didimdol').incomeOk, false);
});

test('교육2일차② 디딤돌 신혼·2자녀 한도 3.2억, 평가액 6억 확정 (2026-12-22 마이홈 원문)', () => {
  const newlywed = evaluatePolicyLoans({ ...EXAMPLE, newlywed: true, childCount: 0 });
  const didim = newlywed.find((p) => p.id === 'didimdol');
  assert.equal(didim.loanLimitMan, 32000);
  assert.equal(didim.priceLimitMan, 60000);
  assert.equal(didim.priceLimitConfirmed, true);
  assert.doesNotMatch(didim.note, /재확인 필요/);
  const twoKids = evaluatePolicyLoans({ ...EXAMPLE, newlywed: false, childCount: 2 });
  assert.equal(twoKids.find((p) => p.id === 'didimdol').loanLimitMan, 32000);
  // 일반 생애최초는 기존 한도·가격 상한 유지.
  const plain = evaluatePolicyLoans({ ...EXAMPLE, newlywed: false, childCount: 0 });
  assert.equal(plain.find((p) => p.id === 'didimdol').loanLimitMan, 24000);
  assert.equal(plain.find((p) => p.id === 'didimdol').priceLimitMan, 50000);
});

test('교육2일차③ 보금자리 상향 3단계: 신혼 무자녀 8,500만/1자녀 9,000만/2자녀 1억', () => {
  const noKid = evaluatePolicyLoans({
    ...EXAMPLE, incomeMan: 4750, spouseIncomeMan: 4750, newlywed: true, childCount: 0,
  });
  // 합산 9,500만은 무자녀 상한 8,500만 초과 — 1인 특례(4,750만)로만 가능.
  assert.equal(noKid.find((p) => p.id === 'bogeumjari').incomeLimitRaisedMan, 8500);
  assert.equal(noKid.find((p) => p.id === 'bogeumjari').incomeStatus, 'single-income-exception');
  const oneKid = evaluatePolicyLoans({
    ...EXAMPLE, incomeMan: 4500, spouseIncomeMan: 4500, newlywed: true, childCount: 1,
  });
  assert.equal(oneKid.find((p) => p.id === 'bogeumjari').incomeLimitRaisedMan, 9000);
  assert.equal(oneKid.find((p) => p.id === 'bogeumjari').incomeOk, true);
  assert.equal(oneKid.find((p) => p.id === 'bogeumjari').incomeStatus, 'within-base');
  const twoKids = evaluatePolicyLoans({
    ...EXAMPLE, incomeMan: 5000, spouseIncomeMan: 5000, newlywed: false, childCount: 2,
  });
  assert.equal(twoKids.find((p) => p.id === 'bogeumjari').incomeLimitRaisedMan, 10000);
  assert.equal(twoKids.find((p) => p.id === 'bogeumjari').incomeOk, true);
});

test('교육2일차④ 취득세 농특세·중과·지방교육세', () => {
  // 중과세율 표(지방세법 제13조의2).
  assert.equal(heavyAcquisitionTaxRate(2, true), 0.08);
  assert.equal(heavyAcquisitionTaxRate(2, true, true), null); // 일시적 2주택 제외
  assert.equal(heavyAcquisitionTaxRate(3, false), 0.08);
  assert.equal(heavyAcquisitionTaxRate(3, true), 0.12);
  assert.equal(heavyAcquisitionTaxRate(4, false), 0.12);
  assert.equal(heavyAcquisitionTaxRate(2, false), null);
  assert.equal(heavyAcquisitionTaxRate(1, true), null);
  // 전용 85㎡ 이하 농특세 비과세, 초과 시 가격의 0.2% + 감면액의 20%.
  const small = closingCosts(70000, EXAMPLE, { exclusiveAreaSqm: 84 });
  assert.equal(small.ruralSpecialTaxMan, 0);
  const big = closingCosts(70000, EXAMPLE, { exclusiveAreaSqm: 101 });
  // 취득세 7억×(7×2/3-3)%=1.6667% → 1,167만, 감면 200만.
  assert.equal(big.ruralSpecialTaxMan, 140 + 40);
  assert.equal(big.totalMan, small.totalMan + 180);
  // 면적 미입력은 농특세 미반영을 명시한다.
  const unknownArea = closingCosts(70000, EXAMPLE);
  assert.equal(unknownArea.ruralSpecialTaxMan, null);
  assert.match(unknownArea.taxNotes.map((r) => r.text).join(' '), /농어촌특별세/);
  // 조정지역 2주택 중과 8%: 5.5억 취득세 4,400만, 지방교육세 가격의 0.4%=220만,
  // 농특세(101㎡) 가격의 0.6%=330만. 생애최초 감면 없음.
  const heavy = closingCosts(
    55000,
    { ...EXAMPLE, firstHome: false, homeCount: 1, regulated: true },
    { exclusiveAreaSqm: 101 },
  );
  assert.equal(heavy.heavyTaxApplied, true);
  assert.equal(heavy.acquisitionTaxRateApplied, 0.08);
  assert.equal(heavy.acquisitionTaxMan, 4400);
  assert.equal(heavy.localEducationTaxMan, 220);
  assert.equal(heavy.ruralSpecialTaxMan, 330);
  // 일시적 2주택이면 표준세율로 돌아간다.
  const temp = closingCosts(
    55000,
    { ...EXAMPLE, firstHome: false, homeCount: 1, regulated: true, temporaryTwoHome: true },
    { exclusiveAreaSqm: 84 },
  );
  assert.equal(temp.heavyTaxApplied, false);
  assert.equal(temp.acquisitionTaxMan, 550);
  // 12% 중과 농특세는 가격의 1.0%.
  const heavy12 = closingCosts(
    55000,
    { ...EXAMPLE, firstHome: false, homeCount: 2, regulated: true },
    { exclusiveAreaSqm: 101 },
  );
  assert.equal(heavy12.acquisitionTaxRateApplied, 0.12);
  assert.equal(heavy12.ruralSpecialTaxMan, 550);
  assert.equal(heavy12.localEducationTaxMan, 220);
  // 후보 평가에도 면적이 흘러 필요현금에 농특세가 들어간다.
  const evSmall = evaluateCandidate(70000, EXAMPLE, { exclusiveAreaSqm: 84 });
  const evBig = evaluateCandidate(70000, EXAMPLE, { exclusiveAreaSqm: 101 });
  assert.equal(evBig.requiredCashMan - evSmall.requiredCashMan, 180);
  assert.equal(evBig.closingCostBreakdown.ruralSpecialTaxMan, 180);
});
