// 계산 검산 테스트 (단위: 만원)
//
// 실행: npm test  또는  node --test tests/calc.test.mjs
// 네트워크·DB 없이 단독 실행된다.
//
// TODO: src/calc.ts 가 생기면 아래 규칙 직접 구현을 지우고
//       실제 계산 함수를 import 해서 검산하도록 바꿀 것. 예:
//         import { loanFor, requiredCashMan, shortfallMan, ceilingMan }
//           from '../src/calc.ts';
//       (src/calc.ts 의 LTV 0.7, 소득 1억 기준 상한 42300을
//        소득 6,000만원 예시값으로 비례한 25380과 일치함)
//       (TypeScript 직접 import 가 안 되는 환경이면 빌드 산출물을
//        import 하거나, 계산 로직을 순수 JS 모듈로 분리할 것.)
//       그때도 아래 기대값(검산 케이스)은 그대로 유지한다 —
//       기대값이 바뀌면 계산 규칙이 바뀐 것이므로 이유를 남길 것.

import { test } from 'node:test';
import assert from 'node:assert/strict';

// ---- 계산 규칙 (src/calc.ts 도입 전까지 여기서 직접 구현해 검산) ----
// 공개용 예시 프로필: LTV 70%, 소득 6,000만원 → DSR 상한 25,380만원, 보유 현금 5,000만원.
const LTV = 0.7;
const DSR_CAP = 25380; // 만원 (소득 6,000만원 예시값)
const CASH = 5000; // 만원 (예시값)

function calc(price) {
  const loan = Math.min(price * LTV, DSR_CAP);
  const required = price - loan; // 필요 자기자본
  const shortfall = Math.max(0, required - CASH); // 부족액
  return { loan, required, shortfall };
}

// 현금만으로 살 수 있는 상한:
// ceiling = cash + min(cash / (1 - LTV) * LTV, DSR_CAP)
//         = 5000 + min(5000 / 0.3 * 0.7, 25380) = 16666.66... → 16667만원
function ceiling(cash = CASH) {
  return cash + Math.min((cash / (1 - LTV)) * LTV, DSR_CAP);
}

// ---- 검산 케이스: [가격, 필요 자기자본, 부족액] (만원) ----
const cases = [
  [70000, 44620, 39620], // LTV 대출 49000 > DSR 상한 → 대출 25380
  [56500, 31120, 26120], // LTV 대출 39550 > DSR 상한 → 대출 25380
  [67000, 41620, 36620], // LTV 대출 46900 > DSR 상한 → 대출 25380
  [68500, 43120, 38120], // LTV 대출 47950 > DSR 상한 → 대출 25380
];

for (const [price, required, shortfall] of cases) {
  test(`가격 ${price}만원 → 필요 자기자본 ${required}만원, 부족액 ${shortfall}만원`, () => {
    const result = calc(price);
    assert.equal(result.required, required);
    assert.equal(result.shortfall, shortfall);
    // 대출액은 LTV 한도와 DSR 상한 중 작은 값이어야 한다.
    assert.equal(result.loan, Math.min(price * LTV, DSR_CAP));
    assert.equal(result.loan + result.required, price);
  });
}

test('예시 현금 5000만원 기준 매수 상한은 약 16667만원', () => {
  assert.equal(Math.round(ceiling()), 16667);
  // 상한 가격에서는 필요 자기자본이 현금과 (반올림 오차 내에서) 같아야 한다.
  const { required, shortfall } = calc(ceiling());
  assert.ok(Math.abs(required - CASH) < 1, `required=${required}`);
  assert.equal(shortfall, 0);
});

test('DSR 상한이 LTV보다 먼저 걸리는 경계', () => {
  // price * 0.7 = 25380 이 되는 가격 = 약 36257.14만원.
  // 그보다 비싸면 대출은 25380에서 멈추고, 필요 자기자본이 가격만큼 늘어난다.
  const boundary = DSR_CAP / LTV;
  assert.ok(Math.abs(calc(boundary).loan - DSR_CAP) < 1e-9);
  assert.equal(calc(boundary + 10000).loan, DSR_CAP);
  assert.equal(calc(30000).loan, 21000); // 상한 아래에서는 LTV가 결정
});

test('부족액은 음수가 되지 않는다', () => {
  // 필요 자기자본이 현금보다 적으면 부족액은 0.
  const { required, shortfall } = calc(10000);
  assert.equal(required, 3000);
  assert.equal(shortfall, 0);
});
