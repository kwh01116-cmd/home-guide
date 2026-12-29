// 정보 연결층 ③: 어긋난 숫자 3건의 사실 레지스트리와 단일 원천 검사.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ASSUMPTIONS, DEFAULT_CONDITIONS, evaluateCandidate } from '../src/calc.ts';
import {
  EXAMPLE_PERSONA,
  FACTS,
  FACT_SOURCES,
  expiredFactNotice,
  factIdsInText,
  factNeedsOriginalLink,
  factNeedsRecheck,
  fillFactPlaceholders,
  marriageTaxLine,
  unconfirmedFactIds,
} from '../src/ontology/facts.ts';
import { SEOUL_ENTRIES, premiseForSelection } from '../src/regions.ts';
import { evaluateJeonseLoans } from '../src/jeonse.ts';
import { evaluateWolseSupport } from '../src/wolseCalc.ts';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('모든 사실에 출처 URL과 확인일이 붙어 있다', () => {
  // ③ 세 사실 + ⑥ 중복 숫자 확장. 목록이 바뀌면 의도된 추가인지 확인한다.
  assert.ok(Object.keys(FACTS).length >= 40);
  for (const id of [
    'fact:closing-costs.range',
    'fact:credit-over-1eok.threshold',
    'fact:mcg.fee-rate',
    'fact:bang-gongje.seoul',
    'fact:bogeumjari.income-cap.base',
    'fact:didimdol.loan-limit.raised',
    'fact:seoul-newlywed-interest.loan-ratio',
  ]) assert.ok(FACTS[id], id);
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
  // ⑥부터 카드 문구는 자리표시자로 사실을 참조한다.
  assert.match(guide, /\{fact:closing-costs\.range\}/);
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

test('신용대출 제한 출처는 규정 자체를 다룬 자료이고, 문구는 실행일 기준이다', () => {
  const fact = FACTS['fact:credit-over-1eok.threshold'];
  // 2021 DSR 총대출액 문답(fsc.credit-loan-faq)은 이 제한의 근거가 아니다.
  assert.ok(!fact.source.includes('source:fsc.credit-loan-faq'));
  assert.equal(FACT_SOURCES['source:fsc.credit-loan-faq'], undefined);
  assert.deepEqual(fact.source, [
    'source:law.bank-supervision-appendix6',
    'source:fsc.regulated-area-credit-loan',
  ]);
  assert.match(FACT_SOURCES['source:fsc.regulated-area-credit-loan'].url, /fsc\.go\.kr/);
  assert.match(fact.scope.when, /실행일부터 1년간/);
  assert.match(fact.scope.when, /갚아도 유지/);
  // 마이너스통장 약정한도 산정은 공식 원문 미확인이라 값은 그대로 두고
  // 재확인 필요로 남긴다.
  assert.match(fact.scope.when, /마이너스통장을 약정한도로 세는 기준은 공식 원문 미확인/);
  assert.equal(fact.value, 10000);

  const guide = read('src/guide.tsx');
  const loan = read('src/loan.tsx');
  const calc = read('src/calc.ts');
  for (const src of [guide, loan, calc]) {
    assert.match(src, /실행일부터 1년/);
    assert.match(src, /갚아도/);
    assert.doesNotMatch(src, /상환 시점 확인 필요/);
  }
});

test('⑥ 방공제 서울 상수는 한 곳에서 온다', () => {
  assert.equal(FACTS['fact:bang-gongje.seoul'].value, 5500);
  assert.equal(ASSUMPTIONS.bangGongjeSeoulMan, 5500);
  assert.ok(SEOUL_ENTRIES.every((e) => e.bangGongjeMan === 5500));
  assert.match(premiseForSelection('seoul', []).note, /방공제 5,500만원/);
  const regions = read('src/regions.ts');
  const calc = read('src/calc.ts');
  assert.doesNotMatch(regions, /bangGongjeMan: 5500/);
  assert.doesNotMatch(calc, /bangGongjeSeoulMan: 5_500/);
});

test('⑥ 카드 자리표시자는 사실 값으로 채워지고 옛 표기와 같다', () => {
  assert.equal(fillFactPlaceholders('{fact:bang-gongje.seoul}'), '5,500만');
  assert.equal(fillFactPlaceholders('{fact:bogeumjari.income-cap.newlywed}'), '8,500만');
  assert.equal(fillFactPlaceholders('{fact:didimdol.loan-limit.raised}원'), '3.2억원');
  assert.equal(fillFactPlaceholders('{fact:bogeumjari.income-cap.two-children}'), '1억');
  assert.equal(fillFactPlaceholders('{fact:mcg.fee-rate:2}'), '0.05~0.30%');
  assert.equal(fillFactPlaceholders('{fact:newborn.rate-range}'), '1.8~4.5%');
  assert.equal(fillFactPlaceholders('{fact:youth-dream.rate-range.newlywed:2}'), '2.40~4.15%');
  assert.equal(fillFactPlaceholders('약 {fact:closing-costs.range}'), '약 253~380만');
  assert.equal(fillFactPlaceholders('월 {persona:monthlySaving}'), '월 200만');
  // 등록되지 않은 사실은 지어내지 않되 내부 식별자를 새지 않게 한다(B3).
  assert.equal(fillFactPlaceholders('{fact:nope}'), '확인 필요');
  assert.equal(fillFactPlaceholders('{persona:nope}'), '확인 필요');
  // 가이드·대출·앱 문구의 자리표시자는 모두 등록된 사실이다.
  for (const file of ['src/guide.tsx', 'src/loan.tsx', 'src/App.tsx', 'src/calc.ts', 'src/jeonse.ts', 'src/regions.ts']) {
    for (const id of factIdsInText(read(file))) {
      assert.ok(FACTS[id], `${file} ${id}`);
    }
  }
});

test('⑥ 중복 숫자는 사실 참조로 바뀌고 가이드 카드 기준 표기가 없다', () => {
  const loan = read('src/loan.tsx');
  assert.doesNotMatch(loan, /\(가이드 카드 기준\)/);
  const jeonse = read('src/jeonse.ts');
  assert.doesNotMatch(jeonse, /가이드 카드 기준/);
  const guide = read('src/guide.tsx');
  assert.match(guide, /\{fact:bang-gongje\.seoul\}/);
  assert.match(guide, /\{fact:bogeumjari\.income-cap\.newlywed\}/);
  assert.match(guide, /재확인 필요 \(유효기간 지남\)/);
});

test('예시 인물 등록: 앱 기본값과 카드 예시 월 저축이 200만 하나로 통일', () => {
  assert.equal(EXAMPLE_PERSONA.id, 'persona:example');
  assert.equal(DEFAULT_CONDITIONS.cashMan, EXAMPLE_PERSONA.cashMan);
  assert.equal(DEFAULT_CONDITIONS.incomeMan, EXAMPLE_PERSONA.incomeMan);
  assert.equal(DEFAULT_CONDITIONS.monthlySavingMan, 200);
  assert.equal(EXAMPLE_PERSONA.monthlySavingMan, 200);
  assert.equal(EXAMPLE_PERSONA.appMonthlySavingMan, undefined);
  assert.equal(EXAMPLE_PERSONA.cardMonthlySavingMan, undefined);
});

test('⑥ 만료된 사실은 재확인 필요로 판정된다', () => {
  const land = FACTS['fact:land-permit.seoul.valid-until'];
  // 국토부 2026-12-18 발표로 2027-06-30까지 연장·재지정.
  assert.equal(land.validUntil, '2027-06-30');
  assert.equal(factNeedsRecheck(land, '2026-12-31'), false);
  assert.equal(factNeedsRecheck(land, '2027-07-01'), true);
  assert.equal(factNeedsRecheck(FACTS['fact:bang-gongje.seoul'], '2027-01-01'), false);
  // scope: 방공제 영향 없음은 조건부라는 범위가 붙어 있다.
  assert.match(FACTS['fact:bang-gongje.seoul'].scope.when, /DSR/);
  assert.deepEqual(FACTS['fact:bang-gongje.seoul'].scope.region, ['region:sido.seoul']);
});

test('step6-fix: 출처는 기관 첫 화면이 아니라 원문 주소이고, 미확인 출처는 필드로 표시', () => {
  const homepages = new Set([
    'https://www.hf.go.kr',
    'https://nhuf.molit.go.kr',
    'https://housing.seoul.go.kr',
    'https://www.bokjiro.go.kr',
    'https://www.law.go.kr',
  ]);
  for (const source of Object.values(FACT_SOURCES)) {
    if (homepages.has(source.url)) {
      assert.equal(source.needsOriginalLink, true, `${source.id} 첫 화면 주소면 원문 확인 필요 표시가 있어야 한다`);
    }
  }
  // 보금자리론 출처는 HF 상품 페이지 본문 열람 실패로 2026-12-19 유지,
  // 서울시 이자지원 공고 PDF는 이번 회차에 열지 않아 2026-12-22 유지,
  // 나머지 7개는 2026-12-29 원문 재대조(월세는 국토부·서울시 분리).
  assert.equal(FACT_SOURCES['source:hf.bogeumjari-guide'].checkedAt, '2026-12-19');
  assert.equal(FACT_SOURCES['source:seoul.newlywed-interest'].checkedAt, '2026-12-22');
  for (const id of [
    'source:nhuf.didimdol',
    'source:nhuf.newborn',
    'source:nhuf.youth-dream',
    'source:nhuf.beotimmok',
    'source:wolse-support.2026',
    'source:wolse-support.seoul-2026',
    'source:molit.land-permit',
  ]) {
    assert.equal(FACT_SOURCES[id].checkedAt, '2026-12-29', id);
    assert.ok(!homepages.has(FACT_SOURCES[id].url), id);
  }
  assert.equal(factNeedsOriginalLink(FACTS['fact:bang-gongje.seoul']), false);
  const guide = read('src/guide.tsx');
  assert.match(guide, /needsOriginalLink/);
  assert.match(guide, /원문 링크 확인 필요/);
});

test('공식 원문 미확인 사실은 필드로 정확히 2건 (디딤돌 평가액 6억은 2026-12-22 마이홈 원문 확인으로 해소)', () => {
  assert.deepEqual(unconfirmedFactIds().sort(), [
    'fact:credit-over-1eok.threshold',
    // 2027 혼인지원금은 예산안 안내라 신청 방법·최종 확정이 공고 전이다.
    'fact:marriage-grant.amount',
  ]);
});

test('step6-fix: 연도 공고 사실은 validUntil이 있다', () => {
  for (const id of [
    'fact:wolse-support.national.monthly-cap',
    'fact:wolse-support.national.months',
    'fact:wolse-support.seoul.monthly-cap',
    'fact:wolse-support.seoul.months',
    'fact:beotimmok.net-asset-cap',
  ]) assert.equal(FACTS[id].validUntil, '2026-12-31', id);
  assert.equal(FACTS['fact:wolse-support.seoul.months'].source[0], 'source:wolse-support.seoul-2026');
});

test('step6-fix: 숫자 사본 제거 — fit 절벽 경계와 regions 방공제', () => {
  const fit = read('src/fit.ts');
  assert.doesNotMatch(fit, /\[7_000, 8_500, 13_000\]/);
  assert.match(fit, /fact:bogeumjari\.income-cap\.base/);
  assert.match(fit, /fact:didimdol\.income-cap\.raised/);
  assert.match(fit, /fact:newborn\.income-cap\.base/);
  const regions = read('src/regions.ts');
  assert.doesNotMatch(regions, /, 4800[,\]]/);
  assert.doesNotMatch(regions, /, 2800[,\]]/);
  assert.doesNotMatch(regions, /, 2500[,\]]/);
  assert.match(regions, /fact:bang-gongje\.overcrowded/);
  assert.match(regions, /fact:bang-gongje\.metro/);
  assert.match(regions, /fact:bang-gongje\.other/);
  // 값 자체는 그대로다.
  assert.equal(FACTS['fact:bang-gongje.overcrowded'].value, 4800);
  assert.equal(FACTS['fact:bang-gongje.metro'].value, 2800);
  assert.equal(FACTS['fact:bang-gongje.other'].value, 2500);
});

test('step6-fix: 토허 카드 유효기간은 사실 레지스트리에서 가져온다', () => {
  const guide = read('src/guide.tsx');
  assert.match(guide, /"land-permit": FACTS\["fact:land-permit\.seoul\.valid-until"\]\.validUntil/);
  assert.doesNotMatch(guide, /연장 발표 대기|현재 미발표/);
  assert.match(guide, /2027년 1월 1일~2027년 6월 30일 연장·재지정/);
});

test('⑧ 만료 표시는 카드 밖 판정·패널·안내 줄에도 붙는다 (시계 2027-01-02)', () => {
  const expired = '2027-01-02';
  const alive = '2026-12-19';
  // 버팀목 순자산 상한(validUntil 2026-12-31)
  assert.equal(
    expiredFactNotice(['fact:beotimmok.net-asset-cap'], expired),
    '2026년 기준 · 재확인 필요',
  );
  assert.equal(expiredFactNotice(['fact:beotimmok.net-asset-cap'], alive), '');
  // 2027년 상한(validUntil 2027-12-31)은 공지로 이미 알고 있다.
  assert.equal(expiredFactNotice(['fact:beotimmok.net-asset-cap-2027'], expired), '');

  // jeonse.ts 판정 줄: 2027년에는 3.74억으로 바뀌고, 아는 값의 기한이
  // 모두 지난 2028년에 재확인 표시가 붙는다.
  const input = {
    region: 'seoul',
    marriageStatus: 'married',
    marriageYears: 3,
    combinedIncomeMan: 6000,
    netAssetsMan: 30000,
    homeCount: 0,
    depositMan: 30000,
  };
  const after = evaluateJeonseLoans(input, expired).find((r) => r.id === 'newlywed');
  assert.ok(after.reasons.some((r) => r.includes('순자산 3.74억 이하')), after.reasons.join(' / '));
  assert.ok(!after.reasons.some((r) => r.includes('재확인 필요')));
  const unknownYear = evaluateJeonseLoans(input, '2028-01-02').find((r) => r.id === 'newlywed');
  assert.ok(
    unknownYear.reasons.some((r) => r.includes('2027년 기준 · 재확인 필요')),
    unknownYear.reasons.join(' / '),
  );
  const before = evaluateJeonseLoans(input, alive).find((r) => r.id === 'newlywed');
  assert.ok(!before.reasons.some((r) => r.includes('재확인 필요')));
  // 계산값은 시계와 무관하게 같다.
  assert.equal(after.loanMan, before.loanMan);
  assert.equal(after.status, before.status);

  // wolseCalc.ts 패널 줄(지원액)
  for (const row of evaluateWolseSupport({}, expired)) {
    assert.equal(row.expiredNotice, '2026년 기준 · 재확인 필요', row.id);
  }
  for (const row of evaluateWolseSupport({}, alive)) {
    assert.equal(row.expiredNotice, '', row.id);
  }

  // App.tsx 순자산 안내 줄도 같은 표시를 쓴다.
  const app = read('src/App.tsx');
  assert.match(app, /withExpiredFactNotice\(fillFactPlaceholders\(`버팀목 상한 \{\$\{netAssetCapFactId\(\)\}\}/);
  const panel = read('src/wolsePanel.tsx');
  assert.match(panel, /r\.expiredNotice/);
});

test('⑨ 혼인·증여 사실: 세액공제 유효기한, 공제 금액, 혼인지원금 미확정', () => {
  assert.equal(FACTS['fact:marriage-tax-credit.amount'].value, 50);
  assert.equal(FACTS['fact:marriage-tax-credit.amount'].validUntil, '2026-12-31');
  assert.equal(FACTS['fact:marriage-grant.amount'].unconfirmed, true);
  assert.equal(FACTS['fact:gift-deduction.parent'].value, 5000);
  assert.equal(FACTS['fact:gift-deduction.marriage-birth'].value, 10000);
  assert.equal(FACTS['fact:gift-deduction.spouse'].value, 60000);
  assert.equal(FACTS['fact:family-loan.appropriate-rate'].value, 4.6);
  assert.equal(FACTS['fact:jeonse-loan-holder.price-threshold'].value, 30000);
  // 카드 문구는 자리표시자로 사실을 참조한다.
  const guide = read('src/guide.tsx');
  for (const id of [
    'fact:marriage-tax-credit.amount',
    'fact:gift-deduction.marriage-birth',
    'fact:gift-deduction.spouse',
    'fact:jeonse-loan-holder.price-threshold',
  ]) {
    assert.ok(guide.includes(`{${id}}`), id);
  }
});

test('step9-fix: 결혼세액공제 자동 전환, 다른 만료 사실은 재확인 유지 (시계 2027-01-02)', () => {
  const after = '2027-01-02';
  assert.match(marriageTaxLine('2026-12-31'), /2026년 12월 31일까지 혼인신고하면/);
  assert.match(marriageTaxLine(after), /2026년 혼인신고분까지/);
  assert.match(marriageTaxLine(after), /혼인지원금.*확정으로 볼 수 없습니다/);
  // 끝난 제도라 이 사실 때문에 재확인 필요가 뜨지 않는다.
  assert.equal(FACTS['fact:marriage-tax-credit.amount'].ended, true);
  assert.equal(factNeedsRecheck(FACTS['fact:marriage-tax-credit.amount'], after), false);
  assert.equal(expiredFactNotice(['fact:marriage-tax-credit.amount'], after), '');
  // 혼인지원금 미확인 표시는 그대로다.
  assert.equal(FACTS['fact:marriage-grant.amount'].unconfirmed, true);
  // 버팀목 순자산·청년월세는 새 공고까지 재확인 필요를 유지한다.
  for (const id of [
    'fact:beotimmok.net-asset-cap',
    'fact:wolse-support.national.monthly-cap',
    'fact:wolse-support.national.months',
    'fact:wolse-support.seoul.monthly-cap',
    'fact:wolse-support.seoul.months',
  ]) {
    assert.equal(factNeedsRecheck(FACTS[id], after), true, id);
    assert.equal(expiredFactNotice([id], after), '2026년 기준 · 재확인 필요', id);
  }
  const guide = read('src/guide.tsx');
  assert.match(guide, /marriageTaxLine\(\)/);
});
