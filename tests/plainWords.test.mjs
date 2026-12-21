// 쉬운 문구 변환: 개월 → 연, 전세 필요현금 풀어쓰기.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  humanizeMonths,
  humanizeMonthsInText,
  plainPathText,
} from '../src/plainWords.ts';

test('134개월은 약 11년으로 읽힌다', () => {
  assert.equal(humanizeMonths(134), '약 11년');
  assert.equal(humanizeMonthsInText('약 134개월'), '약 11년');
});

test('짧은 기간은 개월, 중간은 년+개월', () => {
  assert.equal(humanizeMonths(8), '약 8개월');
  assert.equal(humanizeMonths(30), '약 2년 6개월');
  assert.equal(humanizeMonths(36), '약 3년');
});

test('저축 경로는 기간 숫자를 한 번만 보여준다', () => {
  const out = plainPathText({
    id: 'save',
    name: '저축 후 사기',
    verdict: { code: 'verdict:reconsider', text: '재검토' },
    ok: false,
    numberMan: 10000,
    numberLabel: '약 134개월',
    reason: '월 저축 가정으로 6년 넘게 걸려요',
    nextAction: '목표 가격·지역을 낮춰 다시 계산',
    detail: '',
  });
  assert.match(out.numberLabel, /약 11년/);
  assert.doesNotMatch(out.reason, /11년|6년 넘게/);
});

test('전세 경로는 상품별 필요현금을 한 줄로 풀어 쓴다', () => {
  const out = plainPathText({
    id: 'jeonse',
    name: '전세·월세',
    verdict: { code: 'verdict:eligibility-check-needed', text: '자격 확인 필요' },
    jeonseCashMan: { newlywedMan: 8000, bankMan: 6600, seoulMan: 3300, cashMan: 5000 },
    ok: false,
    numberMan: 33000,
    numberLabel: '보증금 3.3억 예시',
    reason: '혼인·합산소득·순자산 입력이 부족해요',
    nextAction: '내 정보 자격 정보 채우기',
    detail:
      '상품별 판정 — 신혼 버팀목 확인 필요(월 60만), 은행 가능권(월 101만). ' +
      '필요현금 신혼 현금 8,000만원 · 은행 6,600만원. ',
  });
  assert.match(out.reason, /신혼 대출이면 8,000만원/);
  assert.match(out.reason, /은행 대출이면 6,600만원/);
});

test('주택형 코드는 ㎡로 보여준다', async () => {
  const { formatHouseType } = await import('../src/plainWords.ts');
  assert.equal(formatHouseType('059.9960A'), '59㎡');
  assert.equal(formatHouseType('084.9900B'), '84㎡');
  assert.equal(formatHouseType('아파트'), '아파트');
});
