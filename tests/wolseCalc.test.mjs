// 월세 총비용·전세 비교·청년 월세 지원 간이 판정 테스트 (단위: 만원)
// 기준: seoul-home-intel/wolse-support-research.md (2026-12-15)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareWolseJeonse, evaluateWolseSupport } from '../src/wolseCalc.ts';

const row = (input, id) => evaluateWolseSupport(input).find((r) => r.id === id);

test('예시: 보증금 5,000만·월세 60만 vs 전세 2억·자금비용률 4.6%', () => {
  const r = compareWolseJeonse({
    wolseDepositMan: 5000,
    monthlyRentMan: 60,
    jeonseDepositMan: 20000,
    fundingRatePct: 4.6,
  });
  assert.equal(r.wolseMonthlyTotalMan, 79.2); // 60 + 5000*4.6%/12=19.2
  assert.equal(r.jeonseLoanMan, 16000); // 80%
  assert.equal(r.jeonseLoanInterestMan, 61.3);
  assert.equal(r.jeonseMonthlyTotalMan, 76.7);
  assert.equal(r.conversionRatePct, 4.8); // 720/15000
  assert.equal(r.breakevenRentMan, 57.5);
  assert.equal(r.diffMonthlyMan, -2.5);
  assert.equal(r.verdict, 'jeonse');
});

test('월세가 손익분기보다 싸면 월세 유리, 전환율 < 자금비용률', () => {
  const r = compareWolseJeonse({
    wolseDepositMan: 1000,
    monthlyRentMan: 50,
    jeonseDepositMan: 20000,
    fundingRatePct: 4.6,
  });
  assert.equal(r.conversionRatePct, 3.2); // 600/19000
  assert.equal(r.verdict, 'wolse');
  assert.ok(r.diffMonthlyMan > 0);
  assert.equal(r.diff24Man, Math.round(r.diffMonthlyMan * 24 * 10) / 10);
});

test('전세 보증금이 월세 보증금 이하이면 전환율 null', () => {
  const r = compareWolseJeonse({
    wolseDepositMan: 20000,
    monthlyRentMan: 60,
    jeonseDepositMan: 20000,
    fundingRatePct: 4.6,
  });
  assert.equal(r.conversionRatePct, null);
  assert.equal(r.breakevenRentMan, null);
});

test('연소득 6,000만 예시는 두 제도 모두 소득 상한 초과로 불가', () => {
  const input = {
    region: 'seoul', ageYears: 30, incomeMan: 6000,
    netAssetsMan: 5000, homeCount: 0, depositMan: 5000, monthlyRentMan: 60,
  };
  assert.equal(row(input, 'national').status, 'ineligible');
  assert.equal(row(input, 'seoul').status, 'ineligible');
});

test('연소득 2,400만·28세: 국토부 불가(중위 60% 초과), 서울시 가능권', () => {
  const input = {
    region: 'seoul', ageYears: 28, incomeMan: 2400,
    netAssetsMan: 5000, homeCount: 0, depositMan: 1000, monthlyRentMan: 50,
  };
  assert.equal(row(input, 'national').status, 'ineligible');
  const seoul = row(input, 'seoul');
  assert.equal(seoul.status, 'eligible');
  assert.equal(seoul.supportMonthlyMan, 20);
  assert.equal(seoul.supportTotalMan, 240);
});

test('연소득 1,800만·26세: 국토부는 원가구 확인 필요, 지원액 월세 상한 적용', () => {
  const input = {
    region: 'seoul', ageYears: 26, incomeMan: 1800,
    netAssetsMan: 3000, homeCount: 0, depositMan: 500, monthlyRentMan: 15,
  };
  const national = row(input, 'national');
  assert.equal(national.status, 'check'); // 만 30세 미만 원가구 확인
  assert.equal(national.supportMonthlyMan, 15); // 실제 월세 범위 내
  assert.equal(national.supportTotalMan, 360);
  // 월환산 150만 > 중위 48%(123.1만)이라 서울시는 가능권
  assert.equal(row(input, 'seoul').status, 'eligible');
});

test('서울시 주택 조건: 보증금 8,000만 초과 불가, 월세 60만 초과 환산 합계 판정', () => {
  const base = {
    region: 'seoul', ageYears: 28, incomeMan: 2400,
    netAssetsMan: 5000, homeCount: 0,
  };
  assert.equal(row({ ...base, depositMan: 8001, monthlyRentMan: 50 }, 'seoul').status, 'ineligible');
  // 보증금 1,000만·월세 70만: 환산 합계 70+3.75=73.75 ≤ 90 가능권
  assert.equal(row({ ...base, depositMan: 1000, monthlyRentMan: 70 }, 'seoul').status, 'eligible');
  // 보증금 8,000만·월세 70만: 환산 합계 70+30=100 > 90 불가
  assert.equal(row({ ...base, depositMan: 8000, monthlyRentMan: 70 }, 'seoul').status, 'ineligible');
  // 국토부는 보증금·월세 상한이 없어 주택 조건으로 탈락하지 않는다(소득으로만 불가)
  const national = row({ ...base, depositMan: 20000, monthlyRentMan: 100 }, 'national');
  assert.ok(!national.reasons.some((r) => r.includes('상한 8,000')));
});

test('서울시 소득 하한: 중위 48% 이하면 서울시 불가, 주거급여 안내', () => {
  const input = {
    region: 'seoul', ageYears: 25, incomeMan: 1200, // 월 100만 ≤ 123.1만
    netAssetsMan: 1000, homeCount: 0, depositMan: 500, monthlyRentMan: 40,
  };
  const seoul = row(input, 'seoul');
  assert.equal(seoul.status, 'ineligible');
  assert.ok(seoul.reasons.some((r) => r.includes('주거급여')));
});

test('미입력은 확인 필요, 서울 외 지역은 서울시 불가, 신청 마감 표기 유지', () => {
  const empty = evaluateWolseSupport({ region: 'capital' });
  assert.equal(empty.find((r) => r.id === 'national').status, 'check');
  assert.equal(empty.find((r) => r.id === 'seoul').status, 'ineligible');
  for (const r of empty) assert.ok(r.windowLabel.includes('마감'));
});
