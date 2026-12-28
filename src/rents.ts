// 전월세 실거래·청약홈 분양정보 클라이언트 헬퍼 + 순수 계산.
// 서버(POST /api/rents, /api/applyhome)는 같은 공공데이터 키를 재사용한다.
// 활용신청 전이면 status="not_registered"와 신청 링크가 오므로, 화면은
// 오류로 죽지 않고 신청 안내를 그대로 보여준다. 금액 단위는 만원.

import { medianMan, type TradeMatchInfo } from "./trades.ts";
import { userFacingErrorMessage } from "./userError.ts";
import { formatDateKo, formatDateRangeShort } from "./format.ts";

export const RENT_APPLY_URL = "https://www.data.go.kr/data/15126474/openapi.do";
export const APPLYHOME_APPLY_URL = "https://www.data.go.kr/data/15098547/openapi.do";

export interface Rent {
  date: string;
  floor: number | null;
  depositMan: number;
  monthlyRentMan: number; // 0이면 전세
  areaSqm: number;
  aptNm: string;
  dong: string;
  buildYear: number | null;
  jibun: string;
  contractType: string; // "신규" | "갱신" | ""
  contractTerm: string;
  /** 갱신요구권 사용 여부 원문. 구버전 캐시에는 없을 수 있다. */
  useRRRight?: string;
  /** 종전계약 보증금(만원). 없으면 null/undefined */
  preDepositMan?: number | null;
  /** 종전계약 월세(만원). 없으면 null/undefined */
  preMonthlyRentMan?: number | null;
}

export interface RentSuggestion {
  name: string;
  district: string;
  dong: string;
  areaSqm: number;
  buildYear: number | null;
  /** 지번(예: "123-4"). 구버전 캐시에는 없을 수 있다. */
  jibun?: string;
  jeonseCount: number;
  wolseCount: number;
  latestDate: string;
  latestDepositMan: number;
  medianDepositMan: number;
  minDepositMan: number;
  maxDepositMan: number;
  medianWolseDepositMan: number | null;
  medianMonthlyRentMan: number | null;
  /** 구버전 캐시에는 없을 수 있다 */
  jeonseNewCount?: number;
  jeonseRenewalCount?: number;
  medianBasis?: "new" | "renewal-only";
  rentalLikely?: boolean;
}

/** 갱신 계약만으로 낸 중앙값인지 (구버전 캐시는 신규 건수 0으로 추정) */
export function isRenewalOnly(s: RentSuggestion): boolean {
  return s.medianBasis === "renewal-only" || s.jeonseNewCount === 0;
}

/** 전세 중앙값 칸 라벨 — 계약 1건은 중앙값이라 부르지 않는다 */
export function jeonseMedianLabel(s: RentSuggestion): string {
  if (s.jeonseCount <= 1) return "전세 계약 1건";
  return `전세 중앙값 · ${s.jeonseCount}건`;
}

export type SupplyStatus = "ok" | "not_registered" | "key_not_set" | "error";

export interface RentsResult {
  status: SupplyStatus;
  mode: "complex" | "aggregate";
  rents: Rent[];
  suggestions: RentSuggestion[];
  match?: TradeMatchInfo;
  source: string;
  applyUrl: string;
  fetchedAt: string;
  districts: string[];
  /** 실제로 집계한 시군구 수 — 전역이면 시도 전체 개수. */
  districtCount?: number;
  budgetMan?: number;
  months: number;
  /** 요청한 개월 수 — 넓은 지역이면 months가 이보다 짧을 수 있다. */
  requestedMonths?: number;
  note?: string;
  /** 이전 조회 결과를 보여주는 중이면 true (전 API 공통 표기) */
  stale?: boolean;
  warnings?: { failedMonths: number; failedDistricts?: string[] };
}

export class SupplyError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "SupplyError";
    this.code = code;
    this.status = status;
  }
}

async function postJson(
  path: string,
  input: unknown,
  fetchFn: typeof fetch,
  fallbackMessage: string,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetchFn(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new SupplyError("NETWORK_ERROR", fallbackMessage, 0);
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const record =
    typeof body === "object" && body !== null ? (body as Record<string, unknown>) : null;
  if (!res.ok || !record || record.ok !== true) {
    const error =
      record && typeof record.error === "object" && record.error !== null
        ? (record.error as Record<string, unknown>)
        : null;
    const code =
      typeof error?.code === "string" ? error.code : "SUPPLY_FETCH_FAILED";
    throw new SupplyError(
      code,
      userFacingErrorMessage({ code }, fallbackMessage),
      res.status,
    );
  }
  return record;
}

export interface FetchRentsInput {
  /** 단지 모드: 단지명. 비우면 구 집계 모드(districts 필요). */
  name?: string;
  district?: string;
  /** 집계 모드 시도 id. districts가 비면 이 시도 전역으로 집계한다. */
  sido?: string;
  /** 집계 모드 시군구 여러 개. 비우면 sido 전역(전체). */
  districts?: string[];
  address?: string;
  /** 단지 모드 법정동. 같은 동 계약을 우선 매칭한다. */
  dong?: string;
  months?: number;
  /** 집계 모드 전세 보증금 중앙값 상한(만원). 0/미지정이면 무관. */
  budgetMan?: number;
}

export async function fetchRents(
  input: FetchRentsInput,
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<RentsResult> {
  const record = await postJson(
    "/api/rents",
    input,
    fetchFn,
    "전월세 실거래를 조회하지 못했어요. 잠시 뒤 다시 조회하면 볼 수 있어요.",
    signal,
  );
  const status = record.status;
  return {
    status:
      status === "not_registered" || status === "key_not_set" || status === "error"
        ? status
        : "ok",
    mode: record.mode === "aggregate" ? "aggregate" : "complex",
    rents: Array.isArray(record.rents) ? (record.rents as Rent[]) : [],
    suggestions: Array.isArray(record.suggestions)
      ? (record.suggestions as RentSuggestion[])
      : [],
    ...(record.match && typeof record.match === "object"
      ? { match: record.match as TradeMatchInfo }
      : {}),
    source: typeof record.source === "string" ? record.source : "",
    applyUrl: typeof record.applyUrl === "string" ? record.applyUrl : RENT_APPLY_URL,
    fetchedAt: typeof record.fetchedAt === "string" ? record.fetchedAt : "",
    stale: record.stale === true,
    districts: Array.isArray(record.districts)
      ? record.districts.filter((d): d is string => typeof d === "string")
      : [],
    ...(typeof record.districtCount === "number"
      ? { districtCount: record.districtCount }
      : {}),
    ...(typeof record.budgetMan === "number" ? { budgetMan: record.budgetMan } : {}),
    months: typeof record.months === "number" ? record.months : 12,
    ...(typeof record.requestedMonths === "number"
      ? { requestedMonths: record.requestedMonths }
      : {}),
    ...(typeof record.note === "string" ? { note: record.note } : {}),
    ...(record.warnings && typeof record.warnings === "object"
      ? { warnings: record.warnings as RentsResult["warnings"] }
      : {}),
  };
}

/**
 * 구를 나눠 조회한 집계 결과를 하나로 합친다. 단지는 한 구에만 속해
 * 그룹이 겹치지 않으므로 제안 목록 합치기는 정확하다(중앙값 재계산
 * 없음). 정렬은 서버와 같은 전세 계약 많은 순, 상한 30개.
 * 실패 구는 합쳐서 드러낸다 — 부분 결과를 전체처럼 보이지 않게.
 */
export function mergeRentResults(
  results: RentsResult[],
  districtCount: number,
): RentsResult | null {
  const ok = results.filter((r) => r.status === "ok");
  if (ok.length === 0) return results[0] ?? null;
  const trustRank = (s: RentSuggestion) =>
    s.rentalLikely ? 2 : isRenewalOnly(s) ? 1 : 0;
  const suggestions = ok
    .flatMap((r) => r.suggestions)
    .sort(
      (a, b) => trustRank(a) - trustRank(b) || b.jeonseCount - a.jeonseCount,
    )
    .slice(0, 30);
  const failedDistricts = [
    ...new Set(ok.flatMap((r) => r.warnings?.failedDistricts ?? [])),
  ];
  const failedMonths = ok.reduce(
    (sum, r) => sum + (r.warnings?.failedMonths ?? 0),
    0,
  );
  const first = ok[0]!;
  return {
    ...first,
    suggestions,
    districts: [...new Set(ok.flatMap((r) => r.districts))],
    districtCount,
    // 낡은 청크가 하나라도 섞이면 전체를 이전 조회 결과로 표시한다(C3).
    stale: ok.some((r) => r.stale),
    fetchedAt: ok.map((r) => r.fetchedAt).sort().at(0) ?? first.fetchedAt,
    ...(failedDistricts.length > 0 || failedMonths > 0
      ? { warnings: { failedMonths, failedDistricts } }
      : { warnings: undefined }),
  };
}

/* ------------------------------------------------------------------ */
/* 전세가율·갭 신호 (순수 계산)                                        */
/* ------------------------------------------------------------------ */

export interface RentSummary {
  /** 전세(월세 0) 계약 수 — 면적 필터 적용 후 */
  jeonseCount: number;
  /** 그중 신규 계약 수 (갱신 제외) */
  jeonseNewCount: number;
  wolseCount: number;
  /** 전세 보증금 중앙값. 신규가 있으면 신규만, 없으면 전체. 표본 없으면 null */
  medianJeonseMan: number | null;
  latestJeonse: Rent | null;
  medianWolseDepositMan: number | null;
  medianMonthlyRentMan: number | null;
  /** 전세가율(%) = 전세 중앙값 / 기준가(호가 또는 실거래). 기준가 없으면 null */
  jeonseRatioPct: number | null;
  /** 갭(만원) = 기준가 − 전세 중앙값. 전세 안고 살 때 필요한 현금의 하한 신호 */
  gapMan: number | null;
  /** 면적 ±3㎡ 표본이 없어 다른 면적을 섞은 경우 true */
  areaFallback: boolean;
  /** 신호 문구. 표본이 없으면 빈 배열 */
  signals: string[];
}

/**
 * 단지 전월세 계약을 요약한다. 전용면적이 주어지면 ±3㎡ 표본을 우선하고,
 * 없으면 전체를 쓰되 areaFallback으로 드러낸다. 갱신 계약은 보증금이
 * 과거 수준일 수 있어 중앙값은 신규 계약 우선으로 낸다.
 * 전세가율이 높을수록(80% 이상) 역전세·보증 사고 위험 신호로 표시한다 —
 * 갭투자를 권하는 신호가 아니다.
 */
export function summarizeRents(
  rents: Rent[],
  options: { areaSqm?: number | null; basePriceMan?: number | null } = {},
): RentSummary {
  const areaSqm = options.areaSqm ?? 0;
  const sameArea =
    areaSqm > 0
      ? rents.filter((r) => r.areaSqm > 0 && Math.abs(r.areaSqm - areaSqm) <= 3)
      : [];
  const areaFallback = areaSqm > 0 && rents.length > 0 && sameArea.length === 0;
  const pool = sameArea.length > 0 ? sameArea : rents;

  const jeonseAll = pool.filter((r) => r.monthlyRentMan === 0 && r.depositMan > 0);
  const jeonseNew = jeonseAll.filter((r) => r.contractType !== "갱신");
  const jeonseBasis = jeonseNew.length > 0 ? jeonseNew : jeonseAll;
  const wolse = pool.filter((r) => r.monthlyRentMan > 0 && r.depositMan > 0);

  const medianJeonseMan = medianMan(jeonseBasis.map((r) => r.depositMan));
  const latestJeonse =
    [...jeonseBasis].sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;
  const basePriceMan = options.basePriceMan ?? 0;
  const jeonseRatioPct =
    medianJeonseMan !== null && basePriceMan > 0
      ? Math.round((medianJeonseMan / basePriceMan) * 1000) / 10
      : null;
  const gapMan =
    medianJeonseMan !== null && basePriceMan > 0
      ? basePriceMan - medianJeonseMan
      : null;

  const signals: string[] = [];
  if (jeonseRatioPct !== null) {
    if (jeonseRatioPct >= 80) {
      signals.push(
        `※ 전세가율 ${jeonseRatioPct}% — 전세금이 매매가에 붙어 있습니다. 역전세·보증 반환 위험과 임차 승계 조건 확인이 필요합니다`,
      );
    } else if (jeonseRatioPct >= 70) {
      signals.push(
        `전세가율 ${jeonseRatioPct}% — 높은 편. 전세 안고 사는 경우 만기·명도 일정 확인 필요`,
      );
    } else {
      signals.push(`전세가율 ${jeonseRatioPct}% — 전세금이 매매가보다 낮게 형성`);
    }
  }
  if (jeonseAll.length > 0 && jeonseNew.length === 0) {
    signals.push("전세 표본이 갱신 계약뿐이라 보증금이 현재 시세보다 낮을 수 있어요");
  }
  if (areaFallback) {
    signals.push("전용면적 ±3㎡ 전세 표본 없음 · 다른 면적 계약 혼합. 전세가율은 참고용");
  }
  if (jeonseBasis.length > 0 && jeonseBasis.length < 3) {
    signals.push(`전세 표본 ${jeonseBasis.length}건뿐이라 중앙값이 흔들릴 수 있어요`);
  }

  return {
    jeonseCount: jeonseAll.length,
    jeonseNewCount: jeonseNew.length,
    wolseCount: wolse.length,
    medianJeonseMan,
    latestJeonse,
    medianWolseDepositMan: medianMan(wolse.map((r) => r.depositMan)),
    medianMonthlyRentMan: medianMan(wolse.map((r) => r.monthlyRentMan)),
    jeonseRatioPct,
    gapMan,
    areaFallback,
    signals,
  };
}

/* ------------------------------------------------------------------ */
/* 전세 단지 상세: 추이·표기 헬퍼 (순수 계산)                          */
/* ------------------------------------------------------------------ */

/**
 * 같은 면적형(±3㎡) 표본만 남긴다. 면적이 없으면 전체를 그대로 준다.
 * 전세가율은 면적이 섞이면 거짓이 되므로 상세에서는 폴백 없이 이걸 쓴다 —
 * 표본이 모자라면 화면이 숫자를 비운다.
 */
export function sameAreaRents<T extends { areaSqm: number }>(
  rows: T[],
  areaSqm: number,
): T[] {
  if (!(areaSqm > 0)) return rows;
  return rows.filter((r) => r.areaSqm > 0 && Math.abs(r.areaSqm - areaSqm) <= 3);
}

export interface RentTrendPoint {
  /** YYYY-MM */
  month: string;
  /** 중앙값 기준 표본 수(신규 우선) */
  count: number;
  medianDepositMan: number;
  /** 그 달 표본이 갱신 계약뿐이면 true — 시세보다 낮을 수 있다 */
  renewalOnly: boolean;
}

/**
 * 월별 전세 보증금 중앙값 추이. 가장 최근 계약 달을 끝으로 months개월
 * 구간만 본다(신고 지연으로 이번 달이 비어도 구간이 밀리지 않는다).
 * 계약 없는 달은 만들지 않는다. 중앙값은 summarizeRents와 같은 신규 우선.
 */
export function jeonseMonthlyTrend(
  rents: Rent[],
  areaSqm: number,
  months = 6,
): RentTrendPoint[] {
  const jeonse = sameAreaRents(rents, areaSqm).filter(
    (r) => r.monthlyRentMan === 0 && r.depositMan > 0,
  );
  if (jeonse.length === 0) return [];
  const monthIndex = (date: string) => {
    const [y, m] = date.slice(0, 7).split("-").map(Number);
    return (y as number) * 12 + (m as number);
  };
  const base = Math.max(...jeonse.map((r) => monthIndex(r.date)));
  const byMonth = new Map<string, Rent[]>();
  for (const r of jeonse) {
    if (base - monthIndex(r.date) >= months) continue;
    const month = r.date.slice(0, 7);
    const list = byMonth.get(month) ?? [];
    list.push(r);
    byMonth.set(month, list);
  }
  return [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, list]) => {
      const fresh = list.filter((r) => r.contractType !== "갱신");
      const basis = fresh.length > 0 ? fresh : list;
      return {
        month,
        count: basis.length,
        medianDepositMan: medianMan(basis.map((r) => r.depositMan)) as number,
        renewalOnly: fresh.length === 0,
      };
    });
}

/** 계약기간 원문 "202601~202801" → "2026.01~2028.01". 형식이 다르면 ""(비움). */
export function contractTermLabel(term: string | undefined): string {
  const m = /^(\d{4})(\d{2})~(\d{4})(\d{2})$/.exec((term ?? "").trim());
  if (!m) return "";
  const [, y1, m1, y2, m2] = m;
  if (Number(m1) < 1 || Number(m1) > 12 || Number(m2) < 1 || Number(m2) > 12) {
    return "";
  }
  return `${y1}.${m1}~${y2}.${m2}`;
}

/* ------------------------------------------------------------------ */
/* 청약홈 분양정보                                                     */
/* ------------------------------------------------------------------ */

export type ApplyhomeCategory = "apt" | "remndr" | "urbty";
export type ApplyhomeNoticeStatus =
  | "closing"
  | "open"
  | "upcoming"
  | "waiting"
  | "closed"
  | "unknown";

/** 주택형별 상세(기관 제공값). 세대수·금액은 API에 없으면 null — 비운다. */
export interface ApplyhomeHouseTypeDetail {
  /** 주택형 원문 코드. 예: "084.9800A" */
  type: string;
  /** 공급세대수. 필드가 없거나 0이면 null */
  households: number | null;
  /** 분양최고금액(만원). 없으면 null */
  topAmountMan: number | null;
}

/** 구분별 접수 일정 한 구간(특별공급·1순위 등). 수집 저장소 이식(A블록)용. */
export interface ApplyhomeReceiptPhase {
  /** 수집 저장소에서만 채운다. 옛 저장 데이터에는 없을 수 있다. */
  id?: string;
  label: string;
  begin: string | null;
  end: string | null;
}

export interface ApplyhomeNotice {
  houseManageNo: string;
  pblancNo: string;
  category: ApplyhomeCategory;
  categoryLabel: string;
  status: ApplyhomeNoticeStatus;
  statusLabel: string;
  receiptDays: number | null;
  name: string;
  areaName: string;
  address: string;
  houseTypeName: string;
  recruitDate: string | null;
  receiptBegin: string | null;
  receiptEnd: string | null;
  winnerDate: string | null;
  contractBegin: string | null;
  contractEnd: string | null;
  totalHouseholds: number | null;
  builder: string;
  url: string | null;
  minPriceMan: number | null;
  maxPriceMan: number | null;
  houseTypes: string[];
  /** 주택형별 세대·분양최고금액. 구버전 캐시에는 없을 수 있다. */
  houseTypeDetails?: ApplyhomeHouseTypeDetail[];
  /**
   * 구분별 접수 일정. 수집 저장소(PR #52 선별 이식)에서만 채워지며,
   * 변경 확인 전이면 null로 숨긴다. 지금 라이브 응답에는 없다.
   */
  receiptPhases?: ApplyhomeReceiptPhase[] | null;
  /** 변경 감지로 숨긴 필드 이름. 수집 저장소 공개 응답에만 붙는다. */
  hiddenFields?: string[];
  /** 청약홈 목록에서 사라진 시각. */
  missingSince?: string | null;
  /** 운영자가 원문 확인을 마친 변경 이력만. */
  changeHistory?: { field: string; detectedAt: string; confirmedAt: string }[];
}

/** 담은 공고·목록 키. 관리번호가 없으면 유형+이름+주소로 구분한다. */
export function applyhomeNoticeKey(
  notice: Pick<ApplyhomeNotice, "houseManageNo" | "pblancNo" | "category" | "name" | "address">,
): string {
  return notice.houseManageNo
    ? `${notice.houseManageNo}:${notice.pblancNo}`
    : `${notice.category}:${notice.name}:${notice.address}`;
}

export interface ApplyhomeCounts {
  total: number;
  closing: number;
  /** 마감 임박을 뺀 접수 중 구간. 접수 중 전체는 closing+open이다. */
  open: number;
  upcoming: number;
  /** 접수 종료 후 발표·계약 일정이 남은 공고. 구버전 캐시에는 없을 수 있다. */
  waiting?: number;
  unknown: number;
  remndr: number;
}

export interface ApplyhomeResult {
  status: SupplyStatus;
  /** "nationwide" 또는 시도 id */
  scope: string;
  notices: ApplyhomeNotice[];
  counts: ApplyhomeCounts | null;
  source: string;
  applyUrl: string;
  fetchedAt: string;
  areaName: string;
  /** 서버가 공공 API를 다시 검색하는 주기(분) */
  refreshMinutes: number;
  /** 업스트림 실패로 이전 조회 결과를 보여주는 중이면 true */
  stale: boolean;
  /** 일부 오퍼레이션·페이지 조회가 실패해 빠진 공고가 있을 수 있으면 true */
  partial: boolean;
  /** 수집 저장소를 읽은 경우 마지막 수집 성공 시각. 직접 조회면 "" */
  collectedAt: string;
  /** 마지막 수집 성공이 2시간을 넘겼으면 true */
  collectDelayed: boolean;
  /** "store"=수집 저장소, "live"=직접 조회(폴백 포함) */
  dataSource: "store" | "live";
  note?: string;
}

/** scope: "nationwide"(전국 일괄) 또는 시도 id(예: "seoul"). */
export async function fetchApplyhome(
  scope = "nationwide",
  fetchFn: typeof fetch = fetch,
): Promise<ApplyhomeResult> {
  const record = await postJson(
    "/api/applyhome",
    scope === "nationwide" ? { scope: "nationwide" } : { sido: scope },
    fetchFn,
    "분양정보를 조회하지 못했어요. 잠시 뒤 다시 조회하면 볼 수 있어요.",
  );
  const status = record.status;
  const counts =
    record.counts !== null &&
    typeof record.counts === "object" &&
    typeof (record.counts as ApplyhomeCounts).total === "number"
      ? (record.counts as ApplyhomeCounts)
      : null;
  return {
    status:
      status === "not_registered" || status === "key_not_set" || status === "error"
        ? status
        : "ok",
    scope: typeof record.scope === "string" ? record.scope : scope,
    notices: Array.isArray(record.notices)
      ? (record.notices as ApplyhomeNotice[]).map((n) => ({
          ...n,
          category: n.category ?? "apt",
          categoryLabel: n.categoryLabel ?? "APT 분양",
          status: n.status ?? "unknown",
          statusLabel: n.statusLabel ?? "",
          receiptDays: n.receiptDays ?? null,
        }))
      : [],
    counts,
    source: typeof record.source === "string" ? record.source : "",
    applyUrl:
      typeof record.applyUrl === "string" ? record.applyUrl : APPLYHOME_APPLY_URL,
    fetchedAt: typeof record.fetchedAt === "string" ? record.fetchedAt : "",
    areaName: typeof record.areaName === "string" ? record.areaName : scope,
    refreshMinutes:
      typeof record.refreshMinutes === "number" ? record.refreshMinutes : 30,
    stale: record.stale === true,
    partial: record.partial === true,
    collectedAt: typeof record.collectedAt === "string" ? record.collectedAt : "",
    collectDelayed: record.collectDelayed === true,
    dataSource: record.dataSource === "store" ? "store" : "live",
    ...(typeof record.note === "string" ? { note: record.note } : {}),
  };
}

/**
 * 공고 접수 상태 문구. today는 YYYY-MM-DD.
 * 일정이 없으면 지어내지 않고 "일정 미확인"으로 둔다.
 * 서버 statusLabel이 있으면 그걸 우선한다(마감 임박 구분 포함).
 */
export function noticeReceiptLabel(
  notice: Pick<ApplyhomeNotice, "receiptBegin" | "receiptEnd"> &
    Partial<Pick<ApplyhomeNotice, "statusLabel">>,
  today: string,
): string {
  if (notice.statusLabel) return notice.statusLabel;
  const { receiptBegin, receiptEnd } = notice;
  if (!receiptBegin && !receiptEnd) return "접수 일정 미확인";
  if (receiptBegin && today < receiptBegin)
    return `접수 예정 ${formatDateKo(receiptBegin)}부터`;
  if (receiptEnd && today > receiptEnd)
    return `접수 종료 ${formatDateKo(receiptEnd)}`;
  return `접수 중${receiptEnd ? ` ~${formatDateKo(receiptEnd)}` : ""}`;
}

/** 접수 기간 짧은 표기: "12.15~12.17" / "12.16 하루" / "일정 미확인" (format.ts 규칙). */
export function noticeReceiptRange(
  notice: Pick<ApplyhomeNotice, "receiptBegin" | "receiptEnd" | "receiptDays">,
): string {
  return formatDateRangeShort(notice.receiptBegin, notice.receiptEnd);
}

/**
 * 청약 정렬 기준. 기본(recommended)은 마감 임박 → 신청 가능한 무순위·잔여
 * → 접수 중 → 예정 → 미확인 → 발표·계약 대기 → 접수 종료. 접수 끝난
 * 무순위를 무순위라는 이유만으로 끌어올리지 않는다(C1 — 검수 중요 4).
 * 정렬이 추천으로 읽히지 않게 화면이 기준 문구를 병기한다
 * (운영 프로토콜 §6.1 — 유료 노출·순위 개입 없음).
 */
export type ApplyhomeSortMode =
  | "recommended"
  | "deadline"
  | "start"
  | "priceAsc"
  | "householdsDesc";

export const APPLYHOME_SORT_LABELS: Record<ApplyhomeSortMode, string> = {
  recommended: "마감 임박·무순위 먼저",
  deadline: "접수 마감 빠른 순",
  start: "접수 시작 빠른 순",
  priceAsc: "최저 분양가 낮은 순",
  householdsDesc: "공급세대 많은 순",
};

/**
 * 청약 피드 정렬. 서버 정렬과 별개로 클라이언트에서도 같은 규칙을 보장한다.
 * 가격·세대 미확인 공고는 해당 정렬에서 뒤로 보낸다(0으로 치지 않는다).
 */
export function sortApplyhomeNotices(
  notices: ApplyhomeNotice[],
  mode: ApplyhomeSortMode = "recommended",
): ApplyhomeNotice[] {
  // 접수 끝난 공고(waiting·closed)는 무순위여도 맨 뒤다. 신청 가능한
  // 무순위만 접수 중 공고보다 먼저 둔다(순간 공고라 놓치면 끝이다).
  const ended = (n: ApplyhomeNotice) =>
    n.status === "waiting" || n.status === "closed";
  const rank = (n: ApplyhomeNotice): number => {
    if (n.status === "closing") return 0;
    if (n.category === "remndr" && !ended(n)) return 1;
    if (n.status === "open") return 2;
    if (n.status === "upcoming") return 3;
    if (n.status === "waiting") return 5;
    if (n.status === "closed") return 6;
    return 4;
  };
  const dateKey = (n: ApplyhomeNotice): string =>
    n.status === "upcoming"
      ? (n.receiptBegin ?? "9999-12-31")
      : n.status === "waiting"
        ? (n.winnerDate ?? n.contractBegin ?? n.contractEnd ?? "9999-12-31")
        : (n.receiptEnd ?? n.receiptBegin ?? n.recruitDate ?? "9999-12-31");
  const byName = (a: ApplyhomeNotice, b: ApplyhomeNotice) =>
    a.name.localeCompare(b.name);
  const sorted = [...notices];
  switch (mode) {
    case "deadline":
      // 접수 마감 빠른 순은 아직 마감 전 공고가 먼저다. 접수 종료
      // (발표·계약 대기·담은 종료 공고)는 뒤로 보낸다.
      return sorted.sort(
        (a, b) =>
          Number(ended(a)) - Number(ended(b)) ||
          (a.receiptEnd ?? "9999-12-31").localeCompare(
            b.receiptEnd ?? "9999-12-31",
          ) ||
          byName(a, b),
      );
    case "start":
      // 접수 시작 빠른 순도 접수 끝난 공고는 뒤로 보낸다. 지난 시작일이
      // 가장 빠르다는 이유로 발표·계약 대기가 맨 위에 오면 안 된다(C1).
      return sorted.sort(
        (a, b) =>
          Number(ended(a)) - Number(ended(b)) ||
          (a.receiptBegin ?? "9999-12-31").localeCompare(b.receiptBegin ?? "9999-12-31") ||
          byName(a, b),
      );
    case "priceAsc":
      return sorted.sort(
        (a, b) =>
          (a.minPriceMan ?? Number.POSITIVE_INFINITY) -
            (b.minPriceMan ?? Number.POSITIVE_INFINITY) || byName(a, b),
      );
    case "householdsDesc":
      return sorted.sort(
        (a, b) => (b.totalHouseholds ?? -1) - (a.totalHouseholds ?? -1) || byName(a, b),
      );
    default:
      return sorted.sort(
        (a, b) =>
          rank(a) - rank(b) ||
          dateKey(a).localeCompare(dateKey(b)) ||
          byName(a, b),
      );
  }
}

export type ApplyhomeStatusFilter =
  | "all"
  | "closing"
  | "open"
  | "upcoming"
  | "waiting"
  | "unknown"
  | "remndr";

export interface ApplyhomeFilters {
  status: ApplyhomeStatusFilter;
  /** 지역명(areaName). 빈 문자열이면 전체. */
  area: string;
  /** 유형: category 값 또는 주택유형명. 빈 문자열이면 전체. */
  type: string;
  /** 최저 분양가 상한(만원). null이면 무관, 미확인 공고는 제외된다. */
  priceCapMan: number | null;
  /** 검색어(단지명·주소·지역·시공사). 없거나 빈 문자열이면 전체. */
  query?: string;
  /** 담은 공고만 보기. savedKeys와 함께 쓴다. */
  savedOnly?: boolean;
  savedKeys?: ReadonlySet<string>;
}

/** 청약 필터(지역·유형·상태·분양가·검색·담은 공고). 정렬은 sortApplyhomeNotices가 맡는다. */
export function filterApplyhomeNotices(
  notices: ApplyhomeNotice[],
  filters: ApplyhomeFilters,
): ApplyhomeNotice[] {
  const query = (filters.query ?? "").trim().toLowerCase();
  return notices.filter((n) => {
    if (filters.status === "remndr") {
      if (n.category !== "remndr") return false;
    } else if (filters.status === "open") {
      // 접수 중 건수는 마감 임박을 포함한다(온도계 구간만 임박을 뺀다).
      if (n.status !== "open" && n.status !== "closing") return false;
    } else if (filters.status !== "all" && n.status !== filters.status) {
      return false;
    }
    if (filters.area && n.areaName !== filters.area) return false;
    if (
      filters.type &&
      n.category !== filters.type &&
      n.categoryLabel !== filters.type &&
      n.houseTypeName !== filters.type
    ) {
      return false;
    }
    if (filters.priceCapMan !== null) {
      if (n.minPriceMan === null || n.minPriceMan > filters.priceCapMan) {
        return false;
      }
    }
    if (filters.savedOnly) {
      if (!filters.savedKeys?.has(applyhomeNoticeKey(n))) return false;
    }
    if (query) {
      const haystack =
        `${n.name} ${n.address} ${n.areaName} ${n.builder} ${n.categoryLabel}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

/* ------------------------------------------------------------------ */
/* 공공임대 공고 (LH·마이홈)                                            */
/* ------------------------------------------------------------------ */

export const PUBLIC_RENTAL_APPLY_URL =
  "https://www.data.go.kr/data/15108420/openapi.do";

export interface PublicRentalNotice {
  id: string;
  source: "lh" | "myhome";
  sourceLabel: string;
  title: string;
  complexName: string;
  supplyType: string;
  houseType: string;
  institution: string;
  regionLabel: string;
  address: string;
  status: "open" | "upcoming" | "unknown";
  statusLabel: string;
  recruitDate: string | null;
  beginDate: string | null;
  endDate: string | null;
  winnerDate: string | null;
  supplyCount: number | null;
  totalHouseholds: number | null;
  /** 최소/기본 임대보증금(원). 구조화 필드가 없으면 null. */
  minDepositWon: number | null;
  /** 최소/기본 월임대료(원). */
  minMonthlyWon: number | null;
  amountNote: string;
  url: string | null;
}

export interface PublicRentalResult {
  status: SupplyStatus;
  sido: string;
  areaName: string;
  notices: PublicRentalNotice[];
  counts: { total: number; open: number; upcoming: number; withAmount: number } | null;
  sources: { id: string; label: string; status: string; count: number }[];
  source: string;
  applyUrl: string;
  fetchedAt: string;
  refreshMinutes: number;
  stale: boolean;
  note?: string;
}

/** 시도 id(예: "seoul") 기준 공공임대 공고 조회. */
export async function fetchPublicRental(
  sido = "seoul",
  fetchFn: typeof fetch = fetch,
): Promise<PublicRentalResult> {
  const record = await postJson(
    "/api/public-rental",
    { sido },
    fetchFn,
    "공공임대 공고를 조회하지 못했어요. 잠시 뒤 다시 조회하면 볼 수 있어요.",
  );
  const status = record.status;
  const counts =
    record.counts !== null &&
    typeof record.counts === "object" &&
    typeof (record.counts as { total?: unknown }).total === "number"
      ? (record.counts as PublicRentalResult["counts"])
      : null;
  return {
    status:
      status === "not_registered" || status === "key_not_set" || status === "error"
        ? status
        : "ok",
    sido: typeof record.sido === "string" ? record.sido : sido,
    areaName: typeof record.areaName === "string" ? record.areaName : sido,
    notices: Array.isArray(record.notices)
      ? (record.notices as PublicRentalNotice[])
      : [],
    counts,
    sources: Array.isArray(record.sources)
      ? (record.sources as PublicRentalResult["sources"])
      : [],
    source: typeof record.source === "string" ? record.source : "",
    applyUrl:
      typeof record.applyUrl === "string"
        ? record.applyUrl
        : PUBLIC_RENTAL_APPLY_URL,
    fetchedAt: typeof record.fetchedAt === "string" ? record.fetchedAt : "",
    refreshMinutes:
      typeof record.refreshMinutes === "number" ? record.refreshMinutes : 30,
    stale: record.stale === true,
    ...(typeof record.note === "string" ? { note: record.note } : {}),
  };
}

/** 원 단위 금액 짧은 표기 — src/format.ts 별칭(D2). */
export { formatWonShort } from "./format.ts";
