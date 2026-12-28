// 월세(반전세 포함) 구별 집계 — 순수 함수 + 클라이언트 fetch 헬퍼.
// 금액 단위는 만원. 서버(POST /api/wolse, functions/_lib/api.ts)가
// 전월세 실거래 원본을 구·월 단위로 모아 이 파일의 집계 함수를 그대로
// import해 쓴다. 그래서 이 파일은 다른 모듈을 import하지 않는다
// (서버 번들·Node 타입 스트리핑 테스트 양쪽에서 단독으로 읽혀야 한다).
//
// 집계 정의
// - 월세 계약 = monthlyRentMan > 0 (보증금 0인 계약도 포함한다. 단,
//   공공데이터 파서(parseMolitRentsXml)가 보증금 0 행을 버리므로 실제
//   데이터에서는 보증금 없는 월세가 잡히지 않는다 — 알려진 한계).
// - 전세 계약 = monthlyRentMan === 0 && depositMan > 0. 월세 중앙값에는
//   섞지 않고, 전월세전환율의 기준(전세 보증금)으로만 쓴다.
// - 갱신 계약도 월세 표본에 포함한다(제외하면 표본이 크게 줄고, 갱신
//   월세도 실제 거주 비용이다). 대신 wolseNewCount를 함께 내보내
//   화면이 "갱신 포함"을 드러낼 수 있게 한다.
// - 중앙값은 짝수 표본이면 가운데 두 값의 평균을 만원 단위로 반올림한다
//   (기존 medianOf/medianMan과 같은 규칙). 표본이 없으면 null — 0으로
//   위장하지 않는다.
//
// 전월세전환율 추정
// - 같은 구·법정동·단지(정규화 이름)·전용면적형(㎡ 반올림) 그룹에서
//   전세 보증금 중앙값(신규 계약이 있으면 신규만, 없으면 전체 —
//   aggregateRentSuggestions와 같은 규칙)을 기준으로, 월세 계약마다
//   (월세×12) / (전세중앙값 − 월세보증금) × 100(%)를 구해 구 단위
//   중앙값을 낸다.
// - 분모가 1,000만원 미만이거나 전환율이 30%를 넘는 계약은 제외한다.
//   전세 중앙값이 그 월세 계약과 같은 집의 전세가가 아니어서 생기는
//   극단값을 막기 위해서다. 제외 건수는 excludedCount로 드러낸다.
// - 유효 표본이 최소 건수(기본 10건) 미만이면 ratePct는 null이고
//   sampleCount만 남는다. 적은 표본의 중앙값을 확정값처럼 보여주지
//   않기 위해서다.
// - 이 값은 법정 전월세전환율 상한(기준금리+대통령령 이율)과 다르다.
//   실거래에서 역산한 시장 추정치일 뿐이다.

import { userFacingErrorMessage } from "./userError.ts";

export interface WolseRentInput {
  /** 보증금(만원). 전세면 전세가 */
  depositMan: number;
  /** 월세(만원). 0이면 전세 */
  monthlyRentMan: number;
  /** 전용면적 ㎡. 없으면 0 */
  areaSqm: number;
  aptNm: string;
  /** 법정동명 */
  dong: string;
  /** "신규" | "갱신" | "" */
  contractType?: string;
}

export interface WolseBucketStat {
  id: string;
  label: string;
  count: number;
  /** 구 월세 전체 대비 비중(%). 소수 1자리. 월세가 없으면 0 */
  sharePct: number;
  /** 구간 내 월세 중앙값(만원). 표본 없으면 null */
  medianMonthlyRentMan: number | null;
  /** 구간 내 보증금 중앙값(만원). 표본 없으면 null */
  medianDepositMan: number | null;
}

export interface WolseConversionStat {
  /** 전월세전환율 추정 중앙값(%). 표본 부족이면 null */
  ratePct: number | null;
  /** 전환율 계산에 실제로 쓰인 월세 계약 수 */
  sampleCount: number;
  /** 분모 부족·극단값으로 제외된 월세 계약 수 (전세 기준이 있던 것만) */
  excludedCount: number;
  /** ratePct를 내기 위한 최소 표본 수 */
  minSample: number;
}

export interface WolseDistrictStat {
  district: string;
  /**
   * 조회 상태. "missing"=전부 실패(0건으로 읽으면 안 됨),
   * "partial"=일부 달 실패(건수는 최소값), "ok"=전부 조회됨(0건이면 실제 0건).
   * 구버전 캐시에는 없을 수 있어 optional이다.
   */
  dataStatus?: "ok" | "partial" | "missing";
  /** 실패한 구·월 수 (dataStatus 근거) */
  failedMonths?: number;
  /** 월세 계약 수 (갱신 포함) */
  wolseCount: number;
  /** 그중 신규 계약 수 (contractType !== "갱신") */
  wolseNewCount: number;
  /** 전세 계약 수 — 전환율 기준 표본 규모 참고용 */
  jeonseCount: number;
  medianMonthlyRentMan: number | null;
  medianDepositMan: number | null;
  /** 보증금 구간별 분포 (항상 4구간, 빈 구간은 count 0) */
  depositBuckets: WolseBucketStat[];
  /** 전용면적 구간별 중앙값 (항상 4구간). 면적 0인 계약은 제외 */
  areaBuckets: WolseBucketStat[];
  /** 전용면적을 몰라 면적 구간에 못 들어간 월세 계약 수 */
  unknownAreaCount: number;
  conversion: WolseConversionStat;
}

/** 보증금 구간 정의. 상한 포함(만원). 마지막 구간은 상한 없음. */
export const WOLSE_DEPOSIT_BUCKETS: { id: string; label: string; maxMan: number }[] = [
  { id: "deposit_le_1000", label: "1천만원 이하", maxMan: 1_000 },
  { id: "deposit_1000_5000", label: "1천~5천만원", maxMan: 5_000 },
  { id: "deposit_5000_10000", label: "5천만원~1억원", maxMan: 10_000 },
  { id: "deposit_gt_10000", label: "1억원 초과", maxMan: Number.POSITIVE_INFINITY },
];

/** 전용면적 구간 정의. 상한 포함(㎡). 마지막 구간은 상한 없음. */
export const WOLSE_AREA_BUCKETS: { id: string; label: string; maxSqm: number }[] = [
  { id: "area_le_40", label: "40㎡ 이하", maxSqm: 40 },
  { id: "area_40_60", label: "40~60㎡", maxSqm: 60 },
  { id: "area_60_85", label: "60~85㎡", maxSqm: 85 },
  { id: "area_gt_85", label: "85㎡ 초과", maxSqm: Number.POSITIVE_INFINITY },
];

/** 전환율 중앙값을 내기 위한 구 단위 최소 표본. */
export const WOLSE_CONVERSION_MIN_SAMPLE = 10;
/** 전환율 분모(전세중앙값−월세보증금) 하한(만원). 이보다 작으면 제외. */
export const WOLSE_CONVERSION_MIN_DENOMINATOR_MAN = 1_000;
/** 전환율 상한(%). 이보다 크면 같은 집 비교가 아니라고 보고 제외. */
export const WOLSE_CONVERSION_MAX_RATE_PCT = 30;

function medianOrNull(values: number[]): number | null {
  const sorted = values
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : Math.round(((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2);
}

function medianRateOrNull(values: number[]): number | null {
  const sorted = values
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? (sorted[mid] as number)
      : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
  return Math.round(median * 100) / 100;
}

/** 단지명 정규화 — 서버 normalizeAptName과 같은 규칙(괄호·공백·"아파트" 제거). */
function normalizeAptName(name: string): string {
  let normalized = name
    .replace(/\([^)]*\)/g, "")
    .replace(/[\s·\-_.,/]/g, "")
    .toLowerCase();
  while (normalized.endsWith("아파트")) {
    normalized = normalized.slice(0, -"아파트".length);
  }
  return normalized;
}

function bucketStats(
  wolse: WolseRentInput[],
  defs: { id: string; label: string }[],
  bucketIndexOf: (rent: WolseRentInput) => number,
): WolseBucketStat[] {
  const groups: WolseRentInput[][] = defs.map(() => []);
  for (const rent of wolse) {
    const index = bucketIndexOf(rent);
    if (index >= 0) (groups[index] as WolseRentInput[]).push(rent);
  }
  return defs.map((def, i) => {
    const group = groups[i] as WolseRentInput[];
    return {
      id: def.id,
      label: def.label,
      count: group.length,
      sharePct:
        wolse.length > 0
          ? Math.round((group.length / wolse.length) * 1000) / 10
          : 0,
      medianMonthlyRentMan: medianOrNull(group.map((r) => r.monthlyRentMan)),
      medianDepositMan: medianOrNull(group.map((r) => r.depositMan)),
    };
  });
}

function conversionStat(
  rents: WolseRentInput[],
  minSample: number,
): WolseConversionStat {
  // 같은 단지·면적형 그룹의 전세 보증금 중앙값을 기준으로 잡는다.
  const groups = new Map<string, WolseRentInput[]>();
  for (const rent of rents) {
    if (!rent.aptNm) continue;
    const areaKey = rent.areaSqm > 0 ? String(Math.round(rent.areaSqm)) : "0";
    const key = [rent.dong, normalizeAptName(rent.aptNm), areaKey].join("|");
    const group = groups.get(key) ?? [];
    group.push(rent);
    groups.set(key, group);
  }
  const rates: number[] = [];
  let excludedCount = 0;
  for (const group of groups.values()) {
    const jeonseAll = group.filter(
      (r) => r.monthlyRentMan === 0 && r.depositMan > 0,
    );
    if (jeonseAll.length === 0) continue;
    const jeonseNew = jeonseAll.filter((r) => r.contractType !== "갱신");
    const jeonseBasis = jeonseNew.length > 0 ? jeonseNew : jeonseAll;
    const jeonseMedian = medianOrNull(jeonseBasis.map((r) => r.depositMan));
    if (jeonseMedian === null) continue;
    for (const rent of group) {
      if (rent.monthlyRentMan <= 0) continue;
      const denominator = jeonseMedian - rent.depositMan;
      const ratePct =
        denominator > 0
          ? ((rent.monthlyRentMan * 12) / denominator) * 100
          : Number.POSITIVE_INFINITY;
      if (
        denominator < WOLSE_CONVERSION_MIN_DENOMINATOR_MAN ||
        ratePct > WOLSE_CONVERSION_MAX_RATE_PCT
      ) {
        excludedCount += 1;
        continue;
      }
      rates.push(ratePct);
    }
  }
  return {
    ratePct: rates.length >= minSample ? medianRateOrNull(rates) : null,
    sampleCount: rates.length,
    excludedCount,
    minSample,
  };
}

/**
 * 구별 전월세 원본을 월세 중심으로 집계한다. 입력 rows의 구 순서를
 * 그대로 유지하고, 월세가 0건인 구도 count 0·중앙값 null로 포함한다
 * (지도·목록에서 구가 사라지지 않게).
 */
export function aggregateWolseByDistrict(
  rows: {
    district: string;
    rents: WolseRentInput[];
    /** 조회 시도한 달 수와 실패한 달 수. 없으면 전부 성공으로 본다 */
    totalMonths?: number;
    failedMonths?: number;
  }[],
  options: { minConversionSample?: number } = {},
): WolseDistrictStat[] {
  const minSample =
    typeof options.minConversionSample === "number" &&
    Number.isInteger(options.minConversionSample) &&
    options.minConversionSample >= 1
      ? options.minConversionSample
      : WOLSE_CONVERSION_MIN_SAMPLE;
  return rows.map((row) => {
    const valid = row.rents.filter(
      (r) =>
        Number.isFinite(r.depositMan) &&
        r.depositMan >= 0 &&
        Number.isFinite(r.monthlyRentMan) &&
        r.monthlyRentMan >= 0,
    );
    const wolse = valid.filter((r) => r.monthlyRentMan > 0);
    const jeonseCount = valid.filter(
      (r) => r.monthlyRentMan === 0 && r.depositMan > 0,
    ).length;
    const failedMonths = row.failedMonths ?? 0;
    return {
      district: row.district,
      dataStatus:
        failedMonths === 0
          ? ("ok" as const)
          : row.totalMonths !== undefined && failedMonths >= row.totalMonths
            ? ("missing" as const)
            : ("partial" as const),
      failedMonths,
      wolseCount: wolse.length,
      wolseNewCount: wolse.filter((r) => r.contractType !== "갱신").length,
      jeonseCount,
      medianMonthlyRentMan: medianOrNull(wolse.map((r) => r.monthlyRentMan)),
      medianDepositMan: medianOrNull(wolse.map((r) => r.depositMan)),
      depositBuckets: bucketStats(wolse, WOLSE_DEPOSIT_BUCKETS, (rent) =>
        WOLSE_DEPOSIT_BUCKETS.findIndex((b) => rent.depositMan <= b.maxMan),
      ),
      areaBuckets: bucketStats(wolse, WOLSE_AREA_BUCKETS, (rent) =>
        rent.areaSqm > 0
          ? WOLSE_AREA_BUCKETS.findIndex((b) => rent.areaSqm <= b.maxSqm)
          : -1,
      ),
      unknownAreaCount: wolse.filter((r) => !(r.areaSqm > 0)).length,
      conversion: conversionStat(valid, minSample),
    };
  });
}

/* ------------------------------------------------------------------ */
/* 클라이언트 헬퍼 (POST /api/wolse)                                   */
/* ------------------------------------------------------------------ */

export const WOLSE_APPLY_URL = "https://www.data.go.kr/data/15126474/openapi.do";

export type WolseStatus = "ok" | "not_registered" | "key_not_set";

export interface WolseStatsResult {
  status: WolseStatus;
  stats: WolseDistrictStat[];
  source: string;
  applyUrl: string;
  fetchedAt: string;
  /** 조회한 시군구 이름. 시도 전역이면 그 시도 전부 */
  districts: string[];
  districtCount: number;
  /** 실제 조회 개월 수 (넓은 지역이면 서버가 줄였을 수 있다) */
  months: number;
  /** 요청한 개월 수. months와 다르면 호출량 제한으로 줄인 것이다 */
  requestedMonths: number;
  note?: string;
  /** 이전 조회 결과를 보여주는 중이면 true (전 API 공통 표기) */
  stale?: boolean;
  warnings?: { failedMonths: number };
}

export class WolseError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "WolseError";
    this.code = code;
    this.status = status;
  }
}

export interface FetchWolseInput {
  /** 시도 id. districts가 비면 이 시도 전역(생략하면 서울 전역) */
  sido?: string;
  /** 시군구 이름 목록. 비우거나 생략하면 sido 전역 */
  districts?: string[];
  /** 조회 개월 수. 넓은 지역은 시군구·월 총량 약 50 이내로 서버가 줄인다 */
  months?: number;
}

export async function fetchWolseStats(
  input: FetchWolseInput = {},
  fetchFn: typeof fetch = fetch,
): Promise<WolseStatsResult> {
  const fallbackMessage =
    "월세 실거래 집계를 조회하지 못했어요. 잠시 뒤 다시 조회하면 볼 수 있어요.";
  let res: Response;
  try {
    res = await fetchFn("/api/wolse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  } catch {
    throw new WolseError("NETWORK_ERROR", fallbackMessage, 0);
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const record =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)
      : null;
  if (!res.ok || !record || record.ok !== true) {
    const error =
      record && typeof record.error === "object" && record.error !== null
        ? (record.error as Record<string, unknown>)
        : null;
    const code =
      typeof error?.code === "string" ? error.code : "WOLSE_FETCH_FAILED";
    throw new WolseError(
      code,
      userFacingErrorMessage({ code }, fallbackMessage),
      res.status,
    );
  }
  const districts = Array.isArray(record.districts)
    ? record.districts.filter((d): d is string => typeof d === "string")
    : [];
  const months = typeof record.months === "number" ? record.months : 0;
  return {
    status:
      record.status === "not_registered" || record.status === "key_not_set"
        ? record.status
        : "ok",
    stats: Array.isArray(record.stats)
      ? (record.stats as WolseDistrictStat[])
      : [],
    source: typeof record.source === "string" ? record.source : "",
    applyUrl:
      typeof record.applyUrl === "string" ? record.applyUrl : WOLSE_APPLY_URL,
    fetchedAt: typeof record.fetchedAt === "string" ? record.fetchedAt : "",
    stale: record.stale === true,
    districts,
    districtCount:
      typeof record.districtCount === "number"
        ? record.districtCount
        : districts.length,
    months,
    requestedMonths:
      typeof record.requestedMonths === "number"
        ? record.requestedMonths
        : months,
    ...(typeof record.note === "string" ? { note: record.note } : {}),
    ...(record.warnings && typeof record.warnings === "object"
      ? { warnings: record.warnings as WolseStatsResult["warnings"] }
      : {}),
  };
}
