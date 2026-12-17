// P0: 사용자 유형·예시 지역 오염·소득 분리·현금 출처·자격 공유 로직 고정.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CONDITIONS,
  applyUserTypeDefaults,
  cashBreakdown,
  ceilingForConditions,
  combinedIncomeOf,
  combinedIncomeSource,
  effectiveCashMan,
  evaluateCandidate,
  evaluatePaths,
  evaluatePolicyLoans,
  jeonseInputFromConditions,
  orderPathsByUserType,
  recommendPath,
  resolveConditions,
} from '../src/calc.ts';
import { exampleCandidatesMatchRegion } from '../src/data.ts';

const EX = DEFAULT_CONDITIONS; // 예시: 현금 5,000만·본인 소득 6,000만·대출 0

test('유형 기본값: 기존 보유는 생애최초 해제·주택 1채, 입력값은 안 덮음', () => {
  const owner = applyUserTypeDefaults(EX, 'owner');
  assert.equal(owner.userType, 'owner');
  assert.equal(owner.firstHome, false);
  assert.equal(owner.homeCount, 1);
  const owner2 = applyUserTypeDefaults({ ...EX, homeCount: 2 }, 'owner');
  assert.equal(owner2.homeCount, 2);
  const wolse = applyUserTypeDefaults(EX, 'wolse');
  assert.equal(wolse.homeCount, 0);
  assert.equal(wolse.firstHome, true);
  const newlywed = applyUserTypeDefaults(EX, 'newlywed-buy');
  assert.equal(newlywed.newlywedOrMultiChild, true);
  const kept = applyUserTypeDefaults(
    { ...EX, newlywedOrMultiChild: false },
    'newlywed-buy',
  );
  assert.equal(kept.newlywedOrMultiChild, false);
});

test('유형별 경로 순서: 월세는 전세·월세→청약, 기존 보유는 전세 후순위', () => {
  const paths = evaluatePaths(EX, [56500]);
  assert.deepEqual(
    orderPathsByUserType(paths, 'wolse').map((p) => p.id),
    ['jeonse', 'cheongyak', 'save', 'now'],
  );
  assert.deepEqual(
    orderPathsByUserType(paths, 'jeonse').map((p) => p.id),
    ['jeonse', 'now', 'save', 'cheongyak'],
  );
  assert.deepEqual(
    orderPathsByUserType(paths, 'owner').map((p) => p.id),
    ['now', 'save', 'cheongyak', 'jeonse'],
  );
  assert.deepEqual(
    orderPathsByUserType(paths, undefined).map((p) => p.id),
    ['now', 'save', 'jeonse', 'cheongyak'],
  );
});

test('유형 추천 가중: 월세·전세 거주면 전세 경로 우선, 매수 가능은 안 뒤집음', () => {
  // 예시 조건: 지금 불가, 저축 장기/현실적, 전세 자격확인 수준에서 가중 확인.
  const paths = evaluatePaths(
    { ...EX, marriageStatus: 'married', marriageYears: 2, combinedIncomeMan: 6000, netAssetsMan: 10000, homeCount: 0, jeonseDepositMan: 20000 },
    [56500],
  );
  const jeonse = paths.find((p) => p.id === 'jeonse');
  assert.equal(jeonse.verdict.text, '가능권 있음');
  const recWolse = recommendPath(paths, 'wolse');
  assert.equal(recWolse.pathId, 'jeonse');
  assert.match(recWolse.reason, /무주택 월세 기준 가중/);
  // 현금이 충분해 지금 가능이면 월세 유형이어도 지금 사기가 추천.
  const richPaths = evaluatePaths({ ...EX, cashMan: 50000 }, [56500]);
  assert.equal(recommendPath(richPaths, 'wolse').pathId, 'now');
  // 유형 없으면 기존 동작(청약 제외) 유지.
  assert.notEqual(recommendPath(paths, undefined).pathId, 'cheongyak');
});

test('예시 후보 지역 일치: 서울 전역·관악구만 결론 분모, 그 외 제외', () => {
  assert.equal(exampleCandidatesMatchRegion('seoul', []), true);
  assert.equal(exampleCandidatesMatchRegion('seoul', ['관악구']), true);
  assert.equal(exampleCandidatesMatchRegion('seoul', ['강남구']), false);
  assert.equal(exampleCandidatesMatchRegion('gyeonggi', []), false);
  assert.equal(exampleCandidatesMatchRegion('busan', ['해운대구']), false);
  assert.equal(exampleCandidatesMatchRegion(undefined, []), true);
});

test('소득 분리: 합산은 직접 입력 우선, 없으면 본인+배우자 자동, 둘 다 없으면 미입력', () => {
  assert.equal(combinedIncomeOf(EX), undefined);
  assert.equal(combinedIncomeSource(EX), 'none');
  const auto = { ...EX, spouseIncomeMan: 4000 };
  assert.equal(combinedIncomeOf(auto), 10000);
  assert.equal(combinedIncomeSource(auto), 'auto');
  const manual = { ...auto, combinedIncomeMan: 9000 };
  assert.equal(combinedIncomeOf(manual), 9000);
  assert.equal(combinedIncomeSource(manual), 'manual');
  // 배우자 0 입력은 합산=본인으로 확정(미입력과 구분).
  assert.equal(combinedIncomeOf({ ...EX, spouseIncomeMan: 0 }), 6000);
});

test('소득 분리: 매수 상한은 본인 기준, 정책·전세 판정은 합산 기준', () => {
  // 배우자 소득이 늘어도 매수 상한(본인 DSR)은 그대로.
  assert.equal(
    ceilingForConditions({ ...EX, spouseIncomeMan: 9000 }),
    ceilingForConditions(EX),
  );
  // 합산 자동값이 전세대출 입력으로 흘러간다.
  const input = jeonseInputFromConditions({ ...EX, spouseIncomeMan: 4000 });
  assert.equal(input.combinedIncomeMan, 10000);
  assert.equal(input.applicantIncomeMan, 6000);
  // 정책대출: 본인 6,000만은 보금자리 기본 상한 안이지만
  // 합산 1억(자동)이면 상향 상한 경계로 판정이 바뀐다.
  const solo = evaluatePolicyLoans(EX).find((r) => r.id === 'bogeumjari');
  assert.equal(solo.incomeStatus, 'within-base');
  const couple = evaluatePolicyLoans({ ...EX, spouseIncomeMan: 4000 }).find(
    (r) => r.id === 'bogeumjari',
  );
  assert.equal(couple.incomeStatus, 'needs-raised-check');
  assert.match(couple.verdict.text, /합산 소득/);
});

test('구버전 저장값 마이그레이션: 연소득=본인 소득, 새 필드는 미입력', () => {
  const legacy = resolveConditions({ cashMan: 5000, incomeMan: 6000, existingDebtMan: 0 });
  assert.equal(legacy.incomeMan, 6000);
  assert.equal(legacy.spouseIncomeMan, undefined);
  assert.equal(legacy.userType, undefined);
  assert.equal(effectiveCashMan(legacy), 5000);
});

test('현금 출처: 반환·매도 포함 시 상한·부족액 반영, 토글 끄면 제외', () => {
  const withReturn = { ...EX, userType: 'jeonse', jeonseReturnMan: 20000 };
  const bd = cashBreakdown(withReturn);
  assert.equal(bd.heldMan, 5000);
  assert.equal(bd.jeonseReturnIncludedMan, 20000);
  assert.equal(bd.totalMan, 25000);
  assert.ok(ceilingForConditions(withReturn) > ceilingForConditions(EX));
  assert.ok(
    evaluateCandidate(56500, withReturn).shortfallMan <
      evaluateCandidate(56500, EX).shortfallMan,
  );
  const excluded = { ...withReturn, includeJeonseReturn: false };
  assert.equal(cashBreakdown(excluded).totalMan, 5000);
  assert.equal(cashBreakdown(excluded).excludedMan, 20000);
  assert.equal(ceilingForConditions(excluded), ceilingForConditions(EX));

  const withSale = { ...EX, userType: 'owner', firstHome: false, homeSaleNetMan: 30000 };
  assert.equal(cashBreakdown(withSale).homeSaleNetIncludedMan, 30000);
  assert.equal(effectiveCashMan(withSale), 35000);
  const saleExcluded = { ...withSale, includeHomeSaleNet: false };
  assert.equal(effectiveCashMan(saleExcluded), 5000);
});

test('자격 공유: 같은 조건 객체가 전세·정책 판정에 함께 쓰인다', () => {
  const c = {
    ...EX,
    marriageStatus: 'married',
    marriageYears: 3,
    ageYears: 32,
    spouseIncomeMan: 1000,
    netAssetsMan: 20000,
    homeCount: 0,
  };
  const input = jeonseInputFromConditions(c);
  assert.equal(input.combinedIncomeMan, 7000);
  assert.equal(input.ageYears, 32);
  assert.equal(input.homeCount, 0);
  const resolved = resolveConditions(c);
  assert.equal(resolved.marriageYears, 3);
  assert.equal(resolved.netAssetsMan, 20000);
});
