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
  ceilingForConditions,
  ceilingMan,
  closingCosts,
  diagnose,
  dsrCapMan,
  effectiveDsrCapMan,
  evaluateCandidate,
  evaluatePaths,
  evaluatePolicyLoans,
  loanFor,
  ltvFor,
  priceLoanCapMan,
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

test('기존대출은 DSR 상한에서 전액 차감된다(보수적 가정)', () => {
  const cond = { ...EXAMPLE, existingDebtMan: 2000 };
  assert.equal(effectiveDsrCapMan(cond), DSR_CAP - 2000);
  const ev = evaluateCandidate(55000, cond);
  assert.equal(ev.dsrCapMan, DSR_CAP);
  assert.equal(ev.effectiveCapMan, DSR_CAP - 2000);
  assert.equal(ev.debtDeductionMan, 2000);
  assert.equal(ev.loanMan, DSR_CAP - 2000);
  // 상한을 넘는 기존대출이면 유효 상한은 0 아래로 내려가지 않는다.
  assert.equal(effectiveDsrCapMan({ ...EXAMPLE, existingDebtMan: 99999 }), 0);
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
  assert.equal(ev.affordable, true);
  assert.equal(ceilingForConditions({ ...EXAMPLE, cashMan: 0 }), 0);
});

test('LTV·가격별 상한 전제', () => {
  assert.equal(ltvFor(EXAMPLE), 0.7);
  assert.equal(ltvFor({ ...EXAMPLE, firstHome: false }), 0.4);
  assert.equal(ltvFor({ ...EXAMPLE, regulated: false, firstHome: false }), 0.7);
  assert.equal(priceLoanCapMan(150000), 60000);
  assert.equal(priceLoanCapMan(200000), 40000);
  assert.equal(priceLoanCapMan(300000), 20000);
  assert.equal(priceLoanCapMan(300000, false), Infinity);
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
  assert.match(debt.explanation, /전액 차감/);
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
  // 소득이 합산 상한을 넘으면 전세 이자지원 초과로 바뀐다.
  const high = evaluatePaths({ ...EXAMPLE, incomeMan: 14000 }, [56500]);
  assert.equal(high.find((p) => p.id === 'jeonse').verdict, '이자지원 소득 초과');
});

test('정책대출 판정: 고정 예시가 아니라 입력 소득 기준', () => {
  const at6000 = evaluatePolicyLoans(EXAMPLE);
  assert.equal(at6000.find((p) => p.id === 'bogeumjari').incomeOk, true);
  const at9000 = evaluatePolicyLoans({ ...EXAMPLE, incomeMan: 9000 });
  assert.equal(at9000.find((p) => p.id === 'bogeumjari').incomeOk, false);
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
