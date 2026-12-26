// 첫 화면 A→B: 3문항 표시 조건, 예시 표시, 쉬운 결론 문구.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SITUATION_OPTIONS,
  conclusionWhyLine,
  exampleBannerText,
  shouldShowFirstFlow,
} from '../src/firstFlow.ts';
import { USER_TYPES } from '../src/calc.ts';
import { EXAMPLE_FIELDS, sourceOf } from '../src/qualSync.ts';

test('처음 온 사람은 상황·지역·돈 3문항을 본다', () => {
  assert.equal(
    shouldShowFirstFlow({ regionChosen: false, hasSavedUserConditions: false }),
    true,
  );
});

test('재방문자는 3문항을 건너뛰고 바로 결론으로 간다', () => {
  // 지역을 고른 기록이 있는 경우
  assert.equal(
    shouldShowFirstFlow({ regionChosen: true, hasSavedUserConditions: false }),
    false,
  );
  // 자기 숫자를 저장한 경우(지역 기록이 없어도)
  assert.equal(
    shouldShowFirstFlow({ regionChosen: false, hasSavedUserConditions: true }),
    false,
  );
});

test('돈을 안 건드린 칸은 예시로 남고, 건드린 칸만 내 숫자가 된다', () => {
  const after = (fields, touched) => fields.filter((f) => !touched.includes(f));
  assert.equal(sourceOf(after(EXAMPLE_FIELDS, [])), 'example');
  assert.equal(sourceOf(after(EXAMPLE_FIELDS, ['cashMan', 'incomeMan'])), 'user');
  // 현금만 고치면 소득은 계속 예시다
  assert.deepEqual(after(EXAMPLE_FIELDS, ['cashMan']), ['incomeMan']);
  assert.equal(sourceOf(['incomeMan']), 'example');
  // 다시 하기에서 안 건드리면 내 숫자가 예시로 강등되지 않는다
  assert.equal(sourceOf(after([], [])), 'user');
});

test('예시 경고는 예시임과 기준 금액을 함께 말한다', () => {
  const text = exampleBannerText(5000, 6000);
  assert.match(text, /예시 숫자 기준 계산/);
  assert.match(text, /내 숫자 아님/);
  assert.match(text, /5,000만원/);
  assert.match(text, /6,000만원/);
  assert.match(exampleBannerText(5500, 6000, ['incomeMan']), /^연소득은 아직 예시 숫자예요/);
});

test('상황 선택지는 기존 사용자 유형과 1:1이고 미정 선택지가 있다', () => {
  const typeIds = new Set(USER_TYPES.map((t) => t.id));
  for (const opt of SITUATION_OPTIONS) {
    assert.ok(opt.id === 'undecided' || typeIds.has(opt.id), opt.id);
    assert.ok(opt.label.length > 0 && opt.hint.length > 0);
  }
  assert.ok(SITUATION_OPTIONS.some((o) => o.id === 'undecided'));
});

test('결론 왜 한 줄에는 전문용어가 없다', () => {
  for (const code of ['cash', 'dsr', 'existingDebt']) {
    const line = conclusionWhyLine(code);
    assert.ok(line.length > 0);
    assert.doesNotMatch(line, /LTV|DSR|DTI|병목/);
  }
});
