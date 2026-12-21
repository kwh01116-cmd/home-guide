// 정보 연결층 ①: 판정 사유·판정어 코드 연결 완전성과 문자열 분기 부재.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_CONDITIONS,
  evaluateCandidate,
  evaluatePaths,
  evaluatePolicyLoans,
  formatMan,
} from '../src/calc.ts';
import {
  PATH_VERDICT_TEXT,
  REASON_CODES,
  REASON_LINKS,
} from '../src/ontology/reasons.ts';
import { plainPathText } from '../src/plainWords.ts';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('모든 사유 코드에 개념이 있고 대표 카드나 입력칸이 있다', () => {
  const guide = read('src/guide.tsx');
  const cardIds = new Set(
    [...guide.matchAll(/^\s{2}\["([a-z0-9-]+)",/gm)].map((m) => m[1]),
  );
  assert.ok(cardIds.size >= 50, `카드 id 추출 ${cardIds.size}장`);
  for (const code of REASON_CODES) {
    const link = REASON_LINKS[code];
    assert.equal(link.code, code);
    assert.match(link.concept, /^concept:[a-z0-9-]+$/, code);
    if (link.card) {
      assert.match(link.card, /^card:[a-z0-9-]+$/, code);
      assert.ok(
        cardIds.has(link.card.slice('card:'.length)),
        `${code} 대표 카드 ${link.card}가 guide.tsx에 있어야 한다`,
      );
    } else {
      // 카드 없는 줄은 신설 단계 표시와 해결 입력칸이 있어야 한다.
      assert.equal(link.cardPlannedStep, '⑨', code);
      assert.ok(link.inputs.length > 0, code);
    }
    for (const input of link.inputs) {
      assert.match(input, /^input:[A-Za-z][A-Za-z0-9]*$/, `${code} ${input}`);
    }
  }
});

test('계산이 내는 사유가 전부 레지스트리에 있고 13코드가 모두 나온다', () => {
  const scenarios = [
    evaluateCandidate(55000, DEFAULT_CONDITIONS),
    evaluateCandidate(55000, {
      ...DEFAULT_CONDITIONS,
      existingDebtMan: 15000,
      existingDebtType: 'credit',
      hasJeonseLoan: true,
    }),
    evaluateCandidate(55000, {
      ...DEFAULT_CONDITIONS,
      existingDebtMan: 2000,
      firstHome: false,
    }),
    evaluateCandidate(55000, {
      ...DEFAULT_CONDITIONS,
      homeCount: 1,
      firstHome: false,
    }),
    evaluateCandidate(55000, {
      ...DEFAULT_CONDITIONS,
      region: 'other',
      regulated: false,
      bangGongjeExempt: false,
    }),
    evaluateCandidate(55000, {
      ...DEFAULT_CONDITIONS,
      bangGongjeExempt: false,
    }),
  ];
  const produced = new Set();
  for (const ev of scenarios) {
    for (const reason of [...ev.verdictReasons, ...ev.eligibilityRestrictions]) {
      assert.ok(REASON_LINKS[reason.code], `미등록 사유 코드 ${reason.code}`);
      assert.ok(reason.text.length > 0, reason.code);
      produced.add(reason.code);
    }
  }
  assert.deepEqual([...produced].sort(), [...REASON_CODES].sort());
});

test('경로 판정어는 코드와 표시 문구가 짝을 이룬다', () => {
  const paths = evaluatePaths(DEFAULT_CONDITIONS, [56500]);
  for (const path of paths) {
    assert.equal(path.verdict.text, PATH_VERDICT_TEXT[path.verdict.code], path.id);
  }
  assert.equal(paths.find((p) => p.id === 'now').verdict.code, 'verdict:impossible');
  assert.equal(
    paths.find((p) => p.id === 'cheongyak').verdict.code,
    'verdict:eligibility-check',
  );
});

test('전세 필요현금은 숫자 필드로 넘어가 쉬운 말 변환에 쓰인다', () => {
  const jeonse = evaluatePaths(DEFAULT_CONDITIONS, [56500]).find(
    (p) => p.id === 'jeonse',
  );
  assert.deepEqual(jeonse.jeonseCashMan, { newlywedMan: 8000, bankMan: 6600, seoulMan: 3300, cashMan: 5000 });
  const plain = plainPathText(jeonse);
  assert.match(plain.reason, new RegExp(`신혼 대출이면 ${formatMan(8000)}`));
  assert.match(plain.reason, new RegExp(`은행 대출이면 ${formatMan(6600)}`));
});

test('정책대출 판정은 코드로 갈리고 문구는 표시로 남는다', () => {
  for (const row of evaluatePolicyLoans(DEFAULT_CONDITIONS)) {
    assert.equal(row.verdict.code, 'policy-verdict:within-base-limit', row.id);
    assert.ok(row.verdict.text.length > 0, row.id);
  }
  const over = evaluatePolicyLoans({
    ...DEFAULT_CONDITIONS,
    incomeMan: 21000,
    combinedIncomeMan: 21000,
    newlywed: true,
    spouseIncomeMan: 0,
  });
  assert.equal(
    over.find((p) => p.id === 'newborn').verdict.code,
    'policy-verdict:over-limit',
  );
  assert.equal(
    over.find((p) => p.id === 'bogeumjari').verdict.code,
    'policy-verdict:single-income-exception',
  );
});

test('판정 사유·판정어 문장으로 분기하는 코드가 남아 있지 않다', () => {
  const banned = [
    // 브리프 3.4 여덟 곳
    ['src/calc.ts', /includes\("신용대출 잔액 1억원 초과"\)/],
    ['src/calc.ts', /includes\("전세대출 보유자"\)/],
    ['src/detail.tsx', /startsWith\("토지거래허가구역"\)/],
    ['src/homeFocus.ts', /includes\("밖"\)/],
    ['src/homeFocus.ts', /includes\("지역"\)/],
    ['src/plainWords.ts', /필요현금 신혼 현금/],
    ['src/calc.ts', /verdict === "(가능|지금 가능|현실적|장기|후보 없음|월저축 입력 필요|가능권 있음|현금 없음)"/],
    ['src/calc.ts', /verdict\.startsWith\("경계"\)/],
    ['src/App.tsx', /\["불가", "현금 없음", "후보 없음"\]\.includes/],
    ['src/loan.tsx', /verdict === "주력"/],
    // 같은 종류의 잔재
    ['src/plainWords.ts', /numberLabel\.includes\(/],
    ['src/calc.ts', /p\.verdict === "/],
    ['src/App.tsx', /path\.verdict\)/],
    ['src/firstFlow.ts', /bottleneckLabel\s*===\s*"(현금|기존대출)"/],
    ['src/App.tsx', /conclusionWhyLine\([^)]*bottleneckLabel\)/],
  ];
  for (const [rel, pattern] of banned) {
    assert.doesNotMatch(read(rel), pattern, `${rel} ${pattern}`);
  }
});
