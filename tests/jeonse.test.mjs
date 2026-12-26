// 전세대출 개인별 판정 테스트 (단위: 만원)
// 기준: seoul-home-intel/jeonse-loan-research.md (2026-12-15),
// 소득 상한·한도·금리표는 src/jeonseCalc.ts(2026-12-25 원문 대조)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateJeonseLoans,
  evaluateReturnGuarantee,
  jeonseDepositExample,
} from '../src/jeonse.ts';
import { DEFAULT_CONDITIONS, evaluatePaths, resolveConditions } from '../src/calc.ts';

const BASE = {
  region: 'seoul',
  marriageStatus: 'married',
  marriageYears: 3,
  ageYears: 30,
  combinedIncomeMan: 5000,
  applicantIncomeMan: 4000,
  netAssetsMan: 10000,
  homeCount: 0,
  depositMan: 30000,
};
const TODAY = '2026-12-25';
const row = (input, id) => evaluateJeonseLoans(input, TODAY).find((r) => r.id === id);

test('입력 없으면 전부 확인 필요, 대출액은 null로 둔다', () => {
  for (const r of evaluateJeonseLoans({})) {
    assert.equal(r.status, 'check', r.id);
    assert.equal(r.loanMan, null, r.id);
    assert.equal(r.requiredCashMan, null, r.id);
  }
});

test('일반 버팀목 소득 상한: 일반 5,000만 / 2자녀 6,000만 / 신혼 7,500만', () => {
  const at = (combinedIncomeMan, patch) => row({ ...BASE, combinedIncomeMan, ...patch }, 'general').status;
  const plain = { marriageYears: 10, childCount: 0 };
  assert.equal(at(5000, plain), 'eligible');
  assert.equal(at(5001, plain), 'ineligible');
  const twoKids = { marriageYears: 10, childCount: 2 };
  assert.equal(at(6000, twoKids), 'eligible');
  assert.equal(at(6001, twoKids), 'ineligible');
  assert.equal(at(7500, {}), 'eligible');
  assert.equal(at(7501, {}), 'ineligible');
  // 혼인·자녀를 안 넣었으면 바로 불가로 두지 않고 확인 필요
  assert.equal(at(5001, { marriageStatus: undefined }), 'check');
  assert.equal(at(5001, { marriageYears: 10 }), 'check');
  assert.equal(at(7501, { marriageStatus: undefined }), 'ineligible');
  // 신혼·2자녀 완화 한도: 수도권 보증금 4억·2.5억·80%
  const newlywed = row({ ...BASE, depositMan: 40000 }, 'general');
  assert.equal(newlywed.status, 'eligible');
  assert.equal(newlywed.loanMan, 25000);
  assert.equal(row({ ...BASE, depositMan: 40001 }, 'general').status, 'ineligible');
});

test('일반 버팀목 경계(신혼·2자녀 아님): 순자산 3.45억·보증금 3억·무주택', () => {
  const PLAIN = { ...BASE, marriageYears: 10, childCount: 0 };
  assert.equal(row(PLAIN, 'general').status, 'eligible');
  assert.equal(row({ ...PLAIN, netAssetsMan: 34500 }, 'general').status, 'eligible');
  assert.equal(row({ ...PLAIN, netAssetsMan: 34501 }, 'general').status, 'ineligible');
  assert.equal(row({ ...PLAIN, depositMan: 30001 }, 'general').status, 'ineligible');
  assert.equal(row({ ...PLAIN, homeCount: 1 }, 'general').status, 'ineligible');
  // 대출액 = min(보증금 70%, 수도권 최대 1.2억)
  const g = row(PLAIN, 'general');
  assert.equal(g.loanMan, 12000);
  assert.equal(g.requiredCashMan, 18000);
  assert.equal(g.monthlyInterestLowMan, 25);
  assert.equal(g.monthlyInterestHighMan, 35);
  // 합산 5,000만·보증금 3억 구간의 금리표 값
  assert.equal(g.rateFromIncome, true);
  assert.equal(g.exampleRatePct, 3.2);
  // 비수도권: 보증금 상한 2억·최대 0.8억
  const other = row({ ...PLAIN, region: 'other', depositMan: 20000 }, 'general');
  assert.equal(other.status, 'eligible');
  assert.equal(other.loanMan, 8000);
  assert.equal(row({ ...PLAIN, region: 'other' }, 'general').status, 'ineligible');
});

test('청년전용 경계: 만 19~34세, 최대 1.5억·80%', () => {
  assert.equal(row({ ...BASE, ageYears: 19 }, 'youth').status, 'eligible');
  assert.equal(row({ ...BASE, ageYears: 34 }, 'youth').status, 'eligible');
  assert.equal(row({ ...BASE, ageYears: 18 }, 'youth').status, 'ineligible');
  assert.equal(row({ ...BASE, ageYears: 35 }, 'youth').status, 'ineligible');
  const y = row(BASE, 'youth');
  assert.equal(y.loanMan, 15000);
  assert.equal(y.requiredCashMan, 15000);
  assert.equal(y.monthlyInterestLowMan, 27.5);
  assert.equal(y.monthlyInterestHighMan, 41.3);
});

test('신혼 버팀목 경계: 혼인 7년·합산 7,500만·신청인 5,000만 예외·보증금 4억', () => {
  assert.equal(row({ ...BASE, marriageYears: 6 }, 'newlywed').status, 'eligible');
  // 7년째는 혼인신고일에 따라 갈려 확인 필요
  assert.equal(row({ ...BASE, marriageYears: 7 }, 'newlywed').status, 'check');
  assert.equal(row({ ...BASE, marriageYears: 8 }, 'newlywed').status, 'ineligible');
  assert.equal(
    row({ ...BASE, marriageStatus: 'planned', marriageYears: undefined }, 'newlywed').status,
    'eligible',
  );
  assert.equal(row({ ...BASE, marriageStatus: 'unmarried' }, 'newlywed').status, 'ineligible');
  assert.equal(row({ ...BASE, combinedIncomeMan: 7500 }, 'newlywed').status, 'eligible');
  // 합산 초과여도 신청인 5,000만 이하면 가능
  assert.equal(
    row({ ...BASE, combinedIncomeMan: 9000, applicantIncomeMan: 5000 }, 'newlywed').status,
    'eligible',
  );
  // 신청인이 넘어도 배우자가 5,000만 이하면 배우자 신청 가능성이 남는다
  assert.equal(
    row({ ...BASE, combinedIncomeMan: 9000, applicantIncomeMan: 5001 }, 'newlywed').status,
    'check',
  );
  assert.equal(
    row({ ...BASE, combinedIncomeMan: 10002, applicantIncomeMan: 5001 }, 'newlywed').status,
    'ineligible',
  );
  // 합산 초과 + 신청인 미입력은 확정 불가
  assert.equal(
    row({ ...BASE, combinedIncomeMan: 9000, applicantIncomeMan: undefined }, 'newlywed').status,
    'check',
  );
  assert.equal(row({ ...BASE, depositMan: 40000 }, 'newlywed').status, 'eligible');
  assert.equal(row({ ...BASE, depositMan: 40001 }, 'newlywed').status, 'ineligible');
  // 비수도권 최대 1.6억
  const other = row({ ...BASE, region: 'other' }, 'newlywed');
  assert.equal(other.loanMan, 16000);
});

test('전세 3.3억 예시 분리: 서울시 3,300만·약 67만 / 신혼 8,000만·60.4만 / 은행 6,600만·101.9만', () => {
  const ex = jeonseDepositExample(33000);
  assert.equal(ex.seoul.loanMan, 29700);
  assert.equal(ex.seoul.requiredCashMan, 3300);
  assert.equal(ex.seoul.monthlyInterestExampleMan, 66.8);
  assert.equal(ex.newlywed.loanMan, 25000);
  assert.equal(ex.newlywed.requiredCashMan, 8000);
  assert.equal(ex.newlywed.monthlyInterestExampleMan, 60.4);
  assert.equal(ex.bank.loanMan, 26400);
  assert.equal(ex.bank.requiredCashMan, 6600);
  assert.equal(ex.bank.monthlyInterestExampleMan, 101.9);
  assert.equal(ex.bank.monthlyInterestLowMan, 96.8);
  assert.equal(ex.bank.monthlyInterestHighMan, 107.8);
});

test('은행: 주택 보유는 불가로 확정하지 않고 한도 축소 확인 필요', () => {
  assert.equal(row(BASE, 'bank').status, 'eligible');
  assert.equal(row({ ...BASE, homeCount: 1 }, 'bank').status, 'check');
  assert.equal(row({ ...BASE, depositMan: 50000 }, 'bank').loanMan, 40000);
});

test('서울시 이자지원: 서울 전용·합산 1.3억 경계', () => {
  assert.equal(row({ ...BASE, combinedIncomeMan: 13000 }, 'seoul').status, 'eligible');
  assert.equal(row({ ...BASE, combinedIncomeMan: 13001 }, 'seoul').status, 'ineligible');
  assert.equal(row({ ...BASE, region: 'capital' }, 'seoul').status, 'ineligible');
  assert.equal(row({ ...BASE, region: 'other' }, 'seoul').status, 'ineligible');
});

test('보증료 추정·전세가율', () => {
  const r = row({ ...BASE, depositMan: 33000, homePriceMan: 55000 }, 'bank');
  // HUG 연 0.097~0.211% × 보증금 × 2년
  assert.equal(r.guaranteeFee2yLowMan, 64);
  assert.equal(r.guaranteeFee2yHighMan, 139.3);
  assert.equal(r.jeonseRatioPct, 60);
  assert.equal(row(BASE, 'bank').jeonseRatioPct, null);
});

test('반환보증 90% 규칙: 이내·초과·입력 부족', () => {
  const ok = evaluateReturnGuarantee({ depositMan: 33000, homePriceMan: 40000, seniorDebtMan: 3000 });
  assert.equal(ok.status, 'eligible');
  assert.equal(ok.debtRatioPct, 90);
  assert.equal(ok.maxDepositMan, 33000);

  const over = evaluateReturnGuarantee({ depositMan: 33000, homePriceMan: 40000, seniorDebtMan: 3001 });
  assert.equal(over.status, 'ineligible');
  assert.match(over.message, /계약 제외/);

  // 보증금만으로 90% 초과면 선순위 미입력이어도 초과 확정
  const depositOnly = evaluateReturnGuarantee({ depositMan: 37000, homePriceMan: 40000 });
  assert.equal(depositOnly.status, 'ineligible');

  // 선순위 미입력은 0으로 가정하지 않는다
  assert.equal(
    evaluateReturnGuarantee({ depositMan: 30000, homePriceMan: 40000 }).status,
    'check',
  );
  assert.equal(evaluateReturnGuarantee({ depositMan: 30000 }).status, 'check');
  assert.equal(evaluateReturnGuarantee({}).status, 'check');

  const low = evaluateReturnGuarantee({ depositMan: 20000, homePriceMan: 40000, seniorDebtMan: 0 });
  assert.equal(low.riskLabel, '낮음');
});

test('조건 상태: 전세 입력이 resolveConditions에 남고 미입력은 undefined', () => {
  const c = resolveConditions({
    ...DEFAULT_CONDITIONS,
    marriageStatus: 'planned',
    combinedIncomeMan: 7000,
    jeonseDepositMan: 33000,
    homeCount: 0,
  });
  assert.equal(c.marriageStatus, 'planned');
  assert.equal(c.combinedIncomeMan, 7000);
  assert.equal(c.jeonseDepositMan, 33000);
  assert.equal(c.homeCount, 0);
  assert.equal(c.netAssetsMan, undefined);
});

test('4경로 전세: 상품 분리 숫자와 개인별 판정 반영', () => {
  const paths = evaluatePaths(DEFAULT_CONDITIONS, [56500]);
  const jeonse = paths.find((p) => p.id === 'jeonse');
  assert.equal(jeonse.verdict.text, '자격 확인 필요');
  assert.match(jeonse.numberLabel, /^보증금 /);
  assert.match(jeonse.detail, /신혼 현금 8,000만원/);
  assert.match(jeonse.detail, /은행 6,600만원/);
  assert.match(jeonse.detail, /서울시 이자지원\(서울 전용\)/);

  const eligible = evaluatePaths(
    {
      ...DEFAULT_CONDITIONS,
      marriageStatus: 'married',
      marriageYears: 2,
      combinedIncomeMan: 6000,
      netAssetsMan: 10000,
      homeCount: 0,
      jeonseDepositMan: 33000,
    },
    [56500],
  ).find((p) => p.id === 'jeonse');
  assert.equal(eligible.verdict.text, '가능권 있음');
  assert.equal(eligible.ok, true);
});
