// 실거래 단지 제안의 "닿는 범위" 판정.
//
// 근본 원인(2026-12-19 Kim 지적): 찾기 예산 기본값이 "예산 무관"
// (budgetMan=0)이라 서버 집계(aggregateDiscoverTrades)의 중앙값 예산
// 필터가 꺼졌고, 거래 건수순 상위 30곳만 내려와 리센츠·잠실엘스처럼
// 부족액이 수십억인 단지가 "제안"으로 떴다. 클라이언트 부족액순 정렬은
// 이미 잘린 30곳 안에서만 일어났다.
//
// 그래서 제안 범위를 내 조건에 묶는다:
// - 찾기 예산을 직접 정했으면 그 값을 서버 조회 예산으로 존중한다.
// - "예산 무관"이면 무제한이 아니라, 지금 살 수 있거나 월 저축
//   36개월분으로 부족액을 메울 수 있는 가격까지만 조회한다.
//   (저축 후 사기 경로의 후보는 남기고, 수십 년 저축해야 닿는 단지는
//   추천에서 뺀다. 36개월은 전세 먼저·저축 후 매수 계획 구간과 맞춘
//   판단값이다.)
// - 조회 결과가 와도 부족액이 그 범위를 넘는 단지(중앙값은 예산 안인데
//   최근 실거래가 튄 경우, 찾기 예산을 상한보다 훨씬 높게 잡은 경우)는
//   추천 목록·지도 핀에서 빼고, 닿는 범위 후보가 없을 때만 "예산 밖"
//   구간으로 분리해 보여준다.
//
// 계산 자체(calc.ts 판정 숫자)는 바꾸지 않는다. evaluateCandidate의
// 부족액을 그대로 읽어 선정·표시만 가른다.

import {
  ceilingForConditions,
  evaluateCandidate,
  resolveConditions,
  type Conditions,
} from "./calc.ts";

/** 부족액을 저축으로 메우는 허용 기간(개월). */
export const DISCOVER_SAVING_MONTHS = 36;

/** 추천 범위로 보는 부족액 상한(만원) = 월 저축 × 36개월. */
export function discoverShortfallCapMan(conditions: Conditions): number {
  const monthlySavingMan = resolveConditions(conditions).monthlySavingMan;
  return Math.max(0, monthlySavingMan) * DISCOVER_SAVING_MONTHS;
}

/** 이 가격(최근 실거래가)이 지금·저축으로 닿는 범위인가. */
export function withinDiscoverRange(
  priceMan: number,
  conditions: Conditions,
): boolean {
  if (!Number.isFinite(priceMan) || priceMan <= 0) return false;
  return (
    evaluateCandidate(priceMan, conditions).shortfallMan <=
    discoverShortfallCapMan(conditions)
  );
}

/**
 * 부족액이 범위 안에 드는 가장 비싼 가격(만원). 서버 조회 예산
 * (중앙값 상한)으로 쓴다. 부족액은 가격에 단조증가하므로 이분탐색한다.
 */
export function discoverPriceCapMan(conditions: Conditions): number {
  const capMan = discoverShortfallCapMan(conditions);
  const shortfallAt = (priceMan: number) =>
    evaluateCandidate(priceMan, conditions).shortfallMan;
  let lo = 0;
  let hi = Math.max(ceilingForConditions(conditions), 10_000);
  // 서버가 받는 예산 상한(100억)까지만 넓힌다.
  while (shortfallAt(hi) <= capMan && hi < 1_000_000) hi *= 2;
  hi = Math.min(hi, 1_000_000);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (shortfallAt(mid) <= capMan) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * 실거래 제안 조회에 보낼 예산(만원).
 * 직접 정한 찾기 예산이 있으면 존중하고, "예산 무관"(0)이면 내 조건의
 * 닿는 범위 가격 상한으로 바꾼다. 0을 그대로 보내면 서버 필터가 꺼져
 * 예산과 동떨어진 단지가 거래 건수순으로 올라온다.
 * 현금·저축이 모두 0이라 상한이 0이면 1만원으로 보내 무제한 조회를
 * 막는다(닿는 범위 단지가 없다는 결론이 정직하다).
 */
export function discoverBudgetMan(
  prefsBudgetMan: number,
  conditions: Conditions,
): number {
  if (prefsBudgetMan > 0) return prefsBudgetMan;
  return Math.max(1, discoverPriceCapMan(conditions));
}

/**
 * 제안 목록 제목. 닿는 범위(지금 가능 + 저축 36개월분 이내)를 전부
 * "닿는 단지"로 부르면, 둘 다 현금이 부족한데도 지금 살 수 있는 것처럼
 * 읽힌다. 보이는 단지의 실제 판정 구성대로 제목을 가른다.
 */
export function discoverHeadline(counts: {
  /** 보이는 단지 수 */
  shown: number;
  /** 지금 살 수 있는 단지 수 */
  affordable: number;
  /** 경계 단지 수 */
  borderline: number;
}): { title: string; note: string | null } {
  const { shown, affordable, borderline } = counts;
  if (shown <= 0) return { title: "보이는 단지 0곳", note: null };
  if (affordable >= shown) {
    return { title: `지금 살 수 있는 단지 ${shown}곳`, note: null };
  }
  // 경계는 "저축하면 닿는 단지"가 아니다. 지금 살 수 있는지 확인이 남은 곳이라
  // 따로 센다. 합쳐 부르면 현금이 남는 단지에도 "살 수 없다"고 말하게 된다.
  const later = shown - affordable - borderline;
  if (affordable > 0) {
    return {
      title: [
        `지금 살 수 있는 단지 ${affordable}곳`,
        borderline > 0 ? `경계 ${borderline}곳` : "",
        later > 0 ? `저축하면 닿는 단지 ${later}곳` : "",
      ]
        .filter(Boolean)
        .join(" · "),
      note: null,
    };
  }
  if (borderline >= shown) {
    return {
      title: `빠듯한 단지 ${shown}곳`,
      note: "현금이 필요현금 구간에 걸쳐 있습니다. 방공제·등기비용 확인 전에는 확정할 수 없습니다.",
    };
  }
  if (borderline > 0) {
    return {
      title: `경계 ${borderline}곳 · 저축하면 닿는 단지 ${later}곳`,
      note: `경계인 곳은 지금 살 수 있는지 확인이 필요합니다. 나머지는 부족액이 월 저축 ${DISCOVER_SAVING_MONTHS}개월분 이내라, 그만큼 모으면 닿습니다.`,
    };
  }
  return {
    title: `저축하면 닿는 단지 ${shown}곳`,
    note: `지금 바로 살 수 있는 곳은 없습니다. 부족액이 월 저축 ${DISCOVER_SAVING_MONTHS}개월분 이내라, 그만큼 모으면 닿습니다.`,
  };
}
