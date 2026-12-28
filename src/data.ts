// 후보 시드 데이터. /api/state 응답이 있으면 그쪽으로 교체되고,
// 실패하면 이 시드로 폴백한다. 금액 단위는 만원.

import type { Trade, TradeMatchInfo } from "./trades";
import { formatDateKoYear } from "./format.ts";
import type { CoordPrecision } from "./transport";

export type { CoordPrecision } from "./transport";

export type { Trade } from "./trades";

/**
 * 예시 후보인가. 직접 담은 후보만 id가 "custom-"으로 시작하고, 시드
 * 예시 후보는 그렇지 않다. 지도 핀·카드에서 내 후보로 오인하지 않게
 * 예시 표시를 붙일 때 이 판정을 쓴다.
 */
export function isExampleCandidateId(id: string): boolean {
  return !id.startsWith("custom-");
}

/**
 * 실거래 단지 제안에서 온 후보인가. 기준가(priceMan)가 호가가 아니라
 * 최근 실거래가라서, 호가 vs 실거래 괴리를 계산할 수 없다(gapPct 0은
 * "괴리 없음"이 아니라 미확인이다). 예시 후보 태그와도 구분한다.
 */
export function isDiscoverCandidateId(id: string): boolean {
  return id.startsWith("custom-discover-");
}

/** 가격 괴리를 숫자로 보여줘도 되는 후보인가 (호가와 실거래가 둘 다 있을 때만). */
export function hasKnownGap(candidate: {
  id: string;
  lastTradeMan: number;
}): boolean {
  return candidate.lastTradeMan > 0 && !isDiscoverCandidateId(candidate.id);
}

export interface Candidate {
  id: string;
  name: string;
  priceMan: number;
  areaSqm: number;
  address: string;
  stationWalkMin: number;
  stationName?: string;
  /** 실거래 대비 괴리율(%). 양수면 호가가 실거래보다 높다. */
  gapPct: number;
  gapNote?: string;
  lastTradeMan: number;
  lastTradeDate: string;
  builtYear: number;
  households?: number;
  orientation: string;
  floor: string;
  strength: string;
  weakness: string;
  detail: {
    verdict: string;
    priceBasis: string;
    neighborhood: string;
    risk: string;
    nextAction: string;
  };
  source: string;
  sourceId: string;
  /** 매물 정보를 마지막으로 확인한 날짜 (YYYY-MM-DD). 근거 없으면 비운다. */
  checkedAt?: string;
  /** 매물 만료일 (YYYY-MM-DD). 이 날짜가 지나면 만료로 본다. */
  expiresAt?: string;
  /** 매물 원본 링크. 확인된 URL만 넣는다(추측 URL 금지). */
  sourceUrl?: string;
  lat?: number;
  lng?: number;
  coordApprox?: boolean;
  /**
   * 좌표 정밀도 (단지/주소/직접 입력/동 중심점/구 중심점/등급 미상).
   * 동·구 중심점과 등급 미상 좌표로는 최근접 역 거리를 계산하지 않는다.
   * 없으면 과거 규칙으로 해석한다 (transport.resolveCoordPrecision).
   */
  coordPrecision?: CoordPrecision;
  /** 직접 추가 후보의 확장 필드 (시드 후보는 비어 있을 수 있음) */
  rooms?: number;
  baths?: number;
  memo?: string;
  url?: string;
  maintenanceFeeMan?: number;
  hill?: boolean | null;
  signals?: string[];
  addedAt?: string;
  /** 자동 조회한 실거래 목록 (국토교통부 신고자료). 없으면 미조회. */
  trades?: Trade[];
  /** 실거래 자동 조회 시각 ISO 8601. */
  tradesFetchedAt?: string;
  /** 실거래 매칭 상태(부분일치·법정동 등). 조회 결과를 저장할 때 함께 남긴다. */
  tradesMatch?: TradeMatchInfo;
}

export const SEED_CANDIDATES: Candidate[] = [
  {
    id: "coscosu",
    name: "코스코 수 아파트",
    priceMan: 70_000,
    areaSqm: 75.65,
    address: "관악구 봉천동 1616-11",
    stationWalkMin: 11,
    gapPct: 35.9,
    lastTradeMan: 51_500,
    lastTradeDate: "2024-09-06",
    builtYear: 2007,
    households: 19,
    orientation: "남향",
    floor: "3층/7층",
    strength: "남향, 75.65㎡",
    weakness: "언덕 최상단 · 역 11분",
    detail: {
      verdict: "역 도보 11분 · 언덕 최상단 · 호가·실거래 차이 최대.",
      priceBasis: "호가 7억 vs 실거래 5.15억 (2024년 9월 6일), +35.9%.",
      neighborhood: "봉천동 언덕 최상단. 역 도보 11분.",
      risk: "임차인 승계 여부 확인 필요. 19세대 소규모.",
      nextAction: "임차인·명도 조건을 중개사에 먼저 확인.",
    },
    source: "집품",
    sourceId: "12875426",
    checkedAt: "2026-12-13",
    lat: 37.484665,
    lng: 126.9484961,
    coordApprox: true,
    coordPrecision: "unknown",
  },
  {
    id: "muhak",
    name: "무학아파트",
    priceMan: 67_000,
    areaSqm: 75.23,
    address: "관악구 봉천동",
    stationWalkMin: 5,
    gapPct: 13.6,
    gapNote: "상승률 적용 시 +1.1%",
    lastTradeMan: 59_000,
    lastTradeDate: "2024-02-19",
    builtYear: 1998,
    households: 81,
    orientation: "동향",
    floor: "6층/10층",
    strength: "역 도보 5분",
    weakness: "언덕",
    detail: {
      verdict: "호가·실거래 차이는 상승률로 대부분 설명됨. 언덕만 감수하면 후보.",
      priceBasis: "호가 6.7억 vs 실거래 5.9억 (2024년 2월 19일), +13.6%. 상승률 적용 시 +1.1%.",
      neighborhood: "봉천동, 역 도보 5분. 다만 언덕.",
      risk: "1998년식 81세대. 언덕 체감은 임장 확인 필요.",
      nextAction: "언덕 경사·겨울 동선을 임장에서 확인.",
    },
    source: "피터팬",
    sourceId: "20245268",
    checkedAt: "2026-12-13",
    lat: 37.48118676,
    lng: 126.93864759,
    coordPrecision: "exact",
  },
  {
    id: "sinbong",
    name: "신봉아파트",
    priceMan: 70_000,
    areaSqm: 59.75,
    address: "관악구 봉천동",
    stationWalkMin: 9,
    gapPct: 11.1,
    lastTradeMan: 63_000,
    lastTradeDate: "2025-11-13",
    builtYear: 1999,
    households: 277,
    orientation: "남동향",
    floor: "저층/14층",
    strength: "평지 · 신봉초 인접",
    weakness: "주차 0.51대/세대 · 저층",
    detail: {
      verdict: "유일한 평지 후보. 주차와 저층이 약점.",
      priceBasis: "호가 7억 vs 실거래 6.3억 (2025년 11월 13일), +11.1%.",
      neighborhood: "봉천동 평지, 신봉초 인접, 역 도보 9분.",
      risk: "주차 0.51대/세대. 남동향 저층 채광 확인 필요.",
      nextAction: "저층 채광·주차 실태를 임장에서 확인.",
    },
    source: "피터팬",
    sourceId: "20184761",
    checkedAt: "2026-12-13",
    expiresAt: "2026-12-18",
    lat: 37.4850304,
    lng: 126.9497805,
    coordPrecision: "exact",
  },
  {
    id: "sindonga",
    name: "신동아아파트",
    priceMan: 56_500,
    areaSqm: 84.3,
    address: "관악구 신림동 산28-9",
    stationWalkMin: 10,
    gapPct: 13.0,
    lastTradeMan: 50_000,
    lastTradeDate: "2026-08-30",
    builtYear: 1994,
    orientation: "남서향",
    floor: "2층/18층",
    strength: "84.30㎡, 후보 중 최저가",
    weakness: "급경사",
    detail: {
      verdict: "필요현금이 가장 적음. 급경사가 대가.",
      priceBasis: "호가 5.65억 vs 실거래 5억 (2026년 8월 30일), +13.0%.",
      neighborhood: "신림동, 역 도보 10분. 급경사 구간 있음.",
      risk: "급경사 입지. 같은 단지 다른 매물과 가격·수리 상태 비교 필요.",
      nextAction: "급경사 동선·실거래 대비 호가 근거 확인",
    },
    source: "집품",
    sourceId: "12887334",
    checkedAt: "2026-12-13",
    lat: 37.4642826,
    lng: 126.9401899,
    coordApprox: true,
    coordPrecision: "unknown",
  },
  {
    id: "namhyeon-centum",
    name: "남현동 센텀아파트(연립)",
    priceMan: 68_500,
    areaSqm: 79.4,
    address: "관악구 남현동 남현3길 63",
    stationWalkMin: 3,
    stationName: "사당역",
    gapPct: 2.2,
    lastTradeMan: 67_000,
    lastTradeDate: "2026-05-22",
    builtYear: 2012,
    households: 12,
    orientation: "남동향",
    floor: "4층/7층",
    strength: "사당역 3분 · 평지 · 호가·실거래 차이 +2.2%",
    weakness: "연립 · 세입자 거주",
    detail: {
      verdict: "호가·실거래 차이 가장 작고 입지 최상. 단, 연립이고 실거래·좌표 미검증.",
      priceBasis: "호가 6.85억 vs 실거래 6.7억 (2026년 5월 22일), +2.2%. 실거래 검증 전.",
      neighborhood: "남현동 평지, 사당역 도보 3분.",
      risk: "12세대 연립, 세입자 거주 중. 좌표 미확인.",
      nextAction: "실거래 원본과 좌표, 세입자 만기부터 확인.",
    },
    source: "당근부동산",
    sourceId: "4800764",
    checkedAt: "2026-12-14",
  },
];

// 기본 검색 조건은 지역만 건다. 예산·방·역도보·언덕은 사용자가 고른
// 적 없는데 걸려 있으면 매수 상한과 충돌해 후보가 사라져 보인다.
export const CONDITION_CHIPS = [
  "지역 서울 전역",
  "예산 무관",
  "방 무관",
  "도보 무관",
] as const;

/* ---------------- 매물 신선도 ---------------- */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDateString(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** 오늘 날짜 (로컬 기준 YYYY-MM-DD). */
export function todayString(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** 만료일이 지났는가. 만료일 당일은 아직 유효로 본다. */
export function isCandidateExpired(
  candidate: Pick<Candidate, "expiresAt">,
  today: string = todayString(),
): boolean {
  return isValidDateString(candidate.expiresAt) && candidate.expiresAt < today;
}

/** 확인일이 30일 넘게 지났는가 (만료일 정보가 없을 때의 오래됨 신호). */
export function isCandidateStale(
  candidate: Pick<Candidate, "checkedAt" | "expiresAt">,
  today: string = todayString(),
): boolean {
  if (!isValidDateString(candidate.checkedAt)) return false;
  const diffDays =
    (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${candidate.checkedAt}T00:00:00Z`)) /
    86_400_000;
  return diffDays > 30;
}

/** 카드·상세에 쓰는 출처·확인일 한 줄. */
export function candidateSourceLine(candidate: Candidate): string {
  const parts = [`출처 ${candidate.source}`];
  if (candidate.sourceId && !candidate.sourceId.startsWith("http")) {
    parts.push(candidate.sourceId);
  }
  parts.push(
    isValidDateString(candidate.checkedAt)
      ? `${formatDateKoYear(candidate.checkedAt)} 확인`
      : "확인일 미입력",
  );
  if (isValidDateString(candidate.expiresAt)) {
    parts.push(
      isCandidateExpired(candidate)
        ? `${formatDateKoYear(candidate.expiresAt)} 만료됨`
        : `${formatDateKoYear(candidate.expiresAt)} 만료 예정`,
    );
  }
  return parts.join(" · ");
}

/* ---------------- 예시 후보 지역 일치 ---------------- */

/** 예시 후보(시드)는 전부 서울 관악구 매물이다. */
export const EXAMPLE_CANDIDATE_REGION = { sido: "seoul", district: "관악구" } as const;

/**
 * 예시 후보가 선택 지역과 맞는가. 맞을 때만 홈 결론 분모에 넣는다.
 * 서울 전역(시군구 미선택)이거나 관악구를 골랐을 때만 일치로 본다.
 * 다른 지역·다른 구를 골랐으면 예시 후보는 결론에서 제외해야 한다.
 */
export function exampleCandidatesMatchRegion(
  sido: string | undefined,
  districts: string[],
): boolean {
  if ((sido ?? "seoul") !== EXAMPLE_CANDIDATE_REGION.sido) return false;
  return districts.length === 0 || districts.includes(EXAMPLE_CANDIDATE_REGION.district);
}
