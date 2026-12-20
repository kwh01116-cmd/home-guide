// 전월세 실거래·청약홈 분양정보 클라이언트 헬퍼 + 순수 계산.
// 전월세(POST /api/rents)는 공공데이터 키를 서버에서 재사용한다.
// 청약(POST /api/applyhome)은 수집 Worker가 30분마다 모아 둔 D1
// 저장소만 읽는다. 금액 단위는 만원.

import { medianMan, type TradeMatchInfo } from "./trades.ts";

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
}

export interface RentSuggestion {
  name: string;
  district: string;
  dong: string;
  areaSqm: number;
  buildYear: number | null;
  jeonseCount: number;
  wolseCount: number;
  latestDate: string;
  latestDepositMan: number;
  medianDepositMan: number;
  minDepositMan: number;
  maxDepositMan: number;
  medianWolseDepositMan: number | null;
  medianMonthlyRentMan: number | null;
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
): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetchFn(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  } catch {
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
    throw new SupplyError(
      typeof error?.code === "string" ? error.code : "SUPPLY_FETCH_FAILED",
      typeof error?.message === "string" ? error.message : fallbackMessage,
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
  months?: number;
  /** 집계 모드 전세 보증금 중앙값 상한(만원). 0/미지정이면 무관. */
  budgetMan?: number;
}

export async function fetchRents(
  input: FetchRentsInput,
  fetchFn: typeof fetch = fetch,
): Promise<RentsResult> {
  const record = await postJson(
    "/api/rents",
    input,
    fetchFn,
    "전월세 실거래를 조회하지 못했어요. 잠시 후 다시 시도해 주세요.",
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
        `전세가율 ${jeonseRatioPct}% — 전세금이 매매가에 붙어 있어요. 역전세·보증 반환 위험과 임차 승계 조건을 먼저 확인하세요`,
      );
    } else if (jeonseRatioPct >= 70) {
      signals.push(
        `전세가율 ${jeonseRatioPct}% — 높은 편이에요. 전세 안고 사는 경우 만기·명도 일정 확인이 필요해요`,
      );
    } else {
      signals.push(`전세가율 ${jeonseRatioPct}% — 전세금이 매매가보다 낮게 형성돼 있어요`);
    }
  }
  if (jeonseAll.length > 0 && jeonseNew.length === 0) {
    signals.push("전세 표본이 갱신 계약뿐이라 보증금이 현재 시세보다 낮을 수 있어요");
  }
  if (areaFallback) {
    signals.push("전용면적 ±3㎡ 전세 표본이 없어 다른 면적 계약을 섞었어요. 전세가율은 참고만 하세요");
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
/* 청약홈 분양정보                                                     */
/* ------------------------------------------------------------------ */

export type ApplyhomeCategory = "apt" | "remndr" | "urbty";
export type ApplyhomeNoticeStatus =
  | "closing"
  | "open"
  | "upcoming"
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

export type ApplyhomeReceiptPhaseId =
  | "special"
  | "rank1_local"
  | "rank1_other"
  | "rank2_local"
  | "rank2_other"
  | "remndr";

/** 구분별 접수 일정 1줄. 날짜는 YYYY-MM-DD, 없으면 null. */
export interface ApplyhomeReceiptPhase {
  id: ApplyhomeReceiptPhaseId;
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
  /** 전체 접수기간 시작(구분 중 가장 이른 날). */
  receiptBegin: string | null;
  /** 전체 접수기간 종료(구분 중 가장 늦은 날). */
  receiptEnd: string | null;
  /** 구분별 접수 일정. 변경 감지로 숨겨졌으면 null. */
  receiptPhases: ApplyhomeReceiptPhase[] | null;
  winnerDate: string | null;
  contractBegin: string | null;
  contractEnd: string | null;
  totalHouseholds: number | null;
  builder: string;
  url: string | null;
  /** 주택형별 분양 최고가 중 가장 낮은 값(만원). */
  minPriceMan: number | null;
  /** 주택형별 분양 최고가 중 가장 높은 값(만원). */
  maxPriceMan: number | null;
  houseTypes: string[];
  /** 주택형별 세대·분양 최고가. 숨겨졌으면 null. */
  houseTypeDetails: ApplyhomeHouseTypeDetail[] | null;
  /** 변경 감지로 숨긴 필드 이름. 비어 있으면 숨긴 것 없음. */
  hiddenFields?: string[];
  /** 청약홈 목록에서 사라진 시각. 담은 공고에만 실려 온다. */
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
  open: number;
  upcoming: number;
  unknown: number;
  remndr: number;
}

export interface ApplyhomeResult {
  status: SupplyStatus;
  /** "nationwide" 또는 시도 id */
  scope: string;
  notices: ApplyhomeNotice[];
  /** 담은 공고 중 청약홈 목록에서 사라진 것. */
  missingNotices: ApplyhomeNotice[];
  counts: ApplyhomeCounts | null;
  /** 범위 안 현재 공고 전체 건수(표시 상한 적용 전). */
  totalCount: number;
  /** 이번 응답에 실린 건수. */
  shownCount: number;
  source: string;
  applyUrl: string;
  /** 청약홈 메인 링크. 수집이 오래 멈추면 목록 대신 이 링크만 보여준다. */
  homeUrl: string;
  /** 마지막 수집 성공 시각(ISO). 한 번도 성공 못 했으면 null. */
  collectedAt: string | null;
  /** 최근 수집에서 실패한 작업 이름. 비어 있으면 전부 성공. */
  failedOps: string[];
  fetchedAt: string;
  areaName: string;
  /** 수집 주기(분). Worker Cron과 같은 값. */
  refreshMinutes: number;
  /** 마지막 수집 성공이 2시간을 넘었으면 true. */
  stale: boolean;
  /** 최근 수집 일부가 실패해 빠진 공고가 있을 수 있으면 true */
  partial: boolean;
  note?: string;
}

export const APPLYHOME_HOME_URL = "https://www.applyhome.co.kr/";

/**
 * scope: "nationwide"(전국 일괄) 또는 시도 id(예: "seoul").
 * savedKeys를 보내면 담은 공고 중 청약홈 목록에서 사라진 것을
 * missingNotices로 따로 돌려받는다. 서버는 D1 저장소만 읽는다.
 */
export async function fetchApplyhome(
  scope = "nationwide",
  opts: { savedKeys?: string[]; fetchFn?: typeof fetch } = {},
): Promise<ApplyhomeResult> {
  const fetchFn = opts.fetchFn ?? fetch;
  const record = await postJson(
    "/api/applyhome",
    {
      ...(scope === "nationwide" ? { scope: "nationwide" } : { sido: scope }),
      ...(opts.savedKeys && opts.savedKeys.length > 0
        ? { savedKeys: opts.savedKeys }
        : {}),
    },
    fetchFn,
    "분양정보를 조회하지 못했어요. 잠시 후 다시 시도해 주세요.",
  );
  const status = record.status;
  const counts =
    record.counts !== null &&
    typeof record.counts === "object" &&
    typeof (record.counts as ApplyhomeCounts).total === "number"
      ? (record.counts as ApplyhomeCounts)
      : null;
  const normalize = (value: unknown): ApplyhomeNotice[] =>
    Array.isArray(value)
      ? (value as ApplyhomeNotice[]).map((n) => ({
          ...n,
          category: n.category ?? "apt",
          categoryLabel: n.categoryLabel ?? "APT 분양",
          status: n.status ?? "unknown",
          statusLabel: n.statusLabel ?? "",
          receiptDays: n.receiptDays ?? null,
          // null은 변경 감지로 숨긴 상태라 빈 배열로 바꾸지 않는다.
          receiptPhases: n.receiptPhases === null ? null : (n.receiptPhases ?? []),
          houseTypeDetails:
            n.houseTypeDetails === null ? null : (n.houseTypeDetails ?? []),
          hiddenFields: n.hiddenFields ?? [],
          changeHistory: n.changeHistory ?? [],
        }))
      : [];
  const notices = normalize(record.notices);
  return {
    status:
      status === "not_registered" || status === "key_not_set" || status === "error"
        ? status
        : "ok",
    scope: typeof record.scope === "string" ? record.scope : scope,
    notices,
    missingNotices: normalize(record.missingNotices),
    counts,
    totalCount:
      typeof record.totalCount === "number" ? record.totalCount : notices.length,
    shownCount:
      typeof record.shownCount === "number" ? record.shownCount : notices.length,
    source: typeof record.source === "string" ? record.source : "",
    applyUrl:
      typeof record.applyUrl === "string" ? record.applyUrl : APPLYHOME_APPLY_URL,
    homeUrl:
      typeof record.homeUrl === "string" ? record.homeUrl : APPLYHOME_HOME_URL,
    collectedAt:
      typeof record.collectedAt === "string" ? record.collectedAt : null,
    failedOps: Array.isArray(record.failedOps)
      ? record.failedOps.filter((v): v is string => typeof v === "string")
      : [],
    fetchedAt: typeof record.fetchedAt === "string" ? record.fetchedAt : "",
    areaName: typeof record.areaName === "string" ? record.areaName : scope,
    refreshMinutes:
      typeof record.refreshMinutes === "number" ? record.refreshMinutes : 30,
    stale: record.stale === true,
    partial: record.partial === true,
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
  if (receiptBegin && today < receiptBegin) return `접수 예정 ${receiptBegin}부터`;
  if (receiptEnd && today > receiptEnd) return `접수 종료 ${receiptEnd}`;
  return `접수 중${receiptEnd ? ` ~${receiptEnd}` : ""}`;
}

/** 접수 기간 짧은 표기: "12.15~12.17" / "12.16 하루" / "일정 미확인". */
export function noticeReceiptRange(
  notice: Pick<ApplyhomeNotice, "receiptBegin" | "receiptEnd" | "receiptDays">,
): string {
  const short = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;
  if (notice.receiptBegin && notice.receiptEnd) {
    if (notice.receiptBegin === notice.receiptEnd) {
      return `${short(notice.receiptBegin)} 하루`;
    }
    return `${short(notice.receiptBegin)}~${short(notice.receiptEnd)}`;
  }
  if (notice.receiptBegin) return `${short(notice.receiptBegin)}부터`;
  if (notice.receiptEnd) return `~${short(notice.receiptEnd)}`;
  return "일정 미확인";
}

/**
 * 청약 정렬 기준. 이름 자체에 기준을 드러낸다. 기본(deadlineRemndr)은
 * 마감 임박 → 무순위·잔여 → 접수 중 → 예정 → 미확인 순이며, 화면이
 * 기준 문구를 병기한다(유료 노출·순위 개입 없음).
 */
export type ApplyhomeSortMode =
  | "deadlineRemndr"
  | "deadline"
  | "start"
  | "priceAsc"
  | "householdsDesc"
  | "name";

export const APPLYHOME_SORT_LABELS: Record<ApplyhomeSortMode, string> = {
  deadlineRemndr: "마감 임박·무순위·잔여 먼저",
  deadline: "전체 접수 마감 빠른 순",
  start: "전체 접수 시작 빠른 순",
  priceAsc: "주택형별 분양 최고가 낮은 순",
  householdsDesc: "공급세대 많은 순",
  name: "단지명 순",
};

/**
 * 청약 피드 정렬. 서버 정렬과 별개로 클라이언트에서도 같은 규칙을 보장한다.
 * 가격·세대 미확인 공고는 해당 정렬에서 뒤로 보낸다(0으로 치지 않는다).
 */
export function sortApplyhomeNotices(
  notices: ApplyhomeNotice[],
  mode: ApplyhomeSortMode = "deadlineRemndr",
): ApplyhomeNotice[] {
  const rank = (n: ApplyhomeNotice): number => {
    if (n.status === "closing") return 0;
    if (n.category === "remndr") return 1;
    if (n.status === "open") return 2;
    if (n.status === "upcoming") return 3;
    if (n.status === "closed") return 5;
    return 4;
  };
  const dateKey = (n: ApplyhomeNotice): string =>
    n.status === "upcoming"
      ? (n.receiptBegin ?? "9999-12-31")
      : (n.receiptEnd ?? n.receiptBegin ?? n.recruitDate ?? "9999-12-31");
  const byName = (a: ApplyhomeNotice, b: ApplyhomeNotice) =>
    a.name.localeCompare(b.name);
  const sorted = [...notices];
  switch (mode) {
    case "deadline":
      return sorted.sort(
        (a, b) =>
          (a.receiptEnd ?? "9999-12-31").localeCompare(b.receiptEnd ?? "9999-12-31") ||
          byName(a, b),
      );
    case "start":
      return sorted.sort(
        (a, b) =>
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
    case "name":
      return sorted.sort(byName);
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
  | "remndr";

export interface ApplyhomeFilters {
  status: ApplyhomeStatusFilter;
  /** 지역명(areaName). 빈 문자열이면 전체. */
  area: string;
  /** 유형: category 값 또는 주택유형명. 빈 문자열이면 전체. */
  type: string;
  /** 주택형별 분양 최고가(가장 낮은 주택형) 상한(만원). null이면 무관. */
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
    "공공임대 공고를 조회하지 못했어요. 잠시 후 다시 시도해 주세요.",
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

/** 원 단위 금액 짧은 표기: 34700000 → "3,470만원", 149500 → "14.9만원". */
export function formatWonShort(won: number | null): string {
  if (won === null || !Number.isFinite(won) || won <= 0) return "공고 확인";
  const man = won / 10_000;
  if (man >= 10_000) {
    const eok = man / 10_000;
    return `${Number.isInteger(eok) ? eok : eok.toFixed(2).replace(/0$/, "")}억`;
  }
  const rounded = Math.round(man * 10) / 10;
  return `${rounded.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}만원`;
}
