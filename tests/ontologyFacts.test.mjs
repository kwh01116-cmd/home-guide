// 정보 연결층 ③: 어긋난 숫자 3건의 사실 레지스트리와 단일 원천 검사.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ASSUMPTIONS, DEFAULT_CONDITIONS, evaluateCandidate } from '../src/calc.ts';
import { FACTS, FACT_SOURCES } from '../src/ontology/facts.ts';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('세 사실에 출처 URL과 확인일이 붙어 있다', () => {
  assert.deepEqual(Object.keys(FACTS).sort(), [
    'fact:closing-costs.range',
    'fact:credit-over-1eok.threshold',
    'fact:mcg.fee-rate',
  ]);
  for (const fact of Object.values(FACTS)) {
    assert.match(fact.id, /^fact:[a-z0-9.-]+$/);
    assert.ok(fact.about.length > 0, fact.id);
    assert.match(fact.checkedAt, /^\d{4}-\d{2}-\d{2}$/, fact.id);
    assert.ok(fact.source.length > 0, fact.id);
    for (const sourceId of fact.source) {
      const source = FACT_SOURCES[sourceId];
      assert.ok(source, `${fact.id} 출처 ${sourceId}가 레지스트리에 있어야 한다`);
      assert.match(source.url, /^https:\/\//, sourceId);
      assert.match(source.checkedAt, /^\d{4}-\d{2}-\d{2}$/, sourceId);
    }
  }
});

test('공식 원문으로 확정한 값: MCG 상단 0.30%, 신용대출 기준 1억, 부대비용 하단 253만', () => {
  assert.deepEqual(FACTS['fact:mcg.fee-rate'].value, [0.05, 0.3]);
  assert.equal(FACTS['fact:credit-over-1eok.threshold'].value, 10000);
  assert.deepEqual(FACTS['fact:closing-costs.range'].value, [253, 380]);
  // 계산 상수는 사실 레지스트리에서 온다.
  assert.equal(ASSUMPTIONS.registrationCostsLowMan, 253);
  assert.equal(ASSUMPTIONS.registrationCostsHighMan, 380);
});

test('옛 어긋난 숫자가 화면 문구에 남아 있지 않다', () => {
  const guide = read('src/guide.tsx');
  const loan = read('src/loan.tsx');
  assert.doesNotMatch(guide, /0\.05~0\.35|19\.25만/);
  assert.doesNotMatch(guide, /약 270~380만/);
  assert.doesNotMatch(guide + loan, /\(약정액 기준\)/);
  // 세 숫자는 사실 레지스트리를 참조한다.
  assert.match(guide, /FACTS\["fact:mcg\.fee-rate"\]/);
  assert.match(guide, /FACTS\["fact:closing-costs\.range"\]/);
  assert.match(loan, /FACTS\["fact:mcg\.fee-rate"\]/);
});

test('신용대출 제한: 잔액 1억 이하면 통과, 마이너스통장 약정한도 1억 초과면 제한', () => {
  const base = {
    ...DEFAULT_CONDITIONS, cashMan: 100000, incomeMan: 20000,
    existingDebtType: 'credit', bangGongjeExempt: true,
  };
  const codes = (ev) => ev.eligibilityRestrictions.map((r) => r.code);
  // 일반 신용대출 잔액 9,000만: 제한 없음
  assert.ok(!codes(evaluateCandidate(55000, { ...base, existingDebtMan: 9000 }))
    .includes('reason:credit-over-1eok'));
  // 잔액은 0이어도 마이너스통장 약정한도 1.2억: 제한
  const limitEv = evaluateCandidate(55000, {
    ...base, existingDebtMan: 0, existingDebtLimitMan: 12000,
  });
  assert.ok(codes(limitEv).includes('reason:credit-over-1eok'));
  assert.equal(limitEv.verdict, 'borderline');
  // 약정한도가 정확히 1억이면 초과가 아니라 제한 없음
  assert.ok(!codes(evaluateCandidate(55000, {
    ...base, existingDebtMan: 0, existingDebtLimitMan: 10000,
  })).includes('reason:credit-over-1eok'));
});
