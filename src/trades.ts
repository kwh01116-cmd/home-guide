// 실거래(국토교통부 아파트 매매 실거래가) 클라이언트 헬퍼 + 순수 계산.
// import 없는 순수 모듈이라 tests/trades.test.mjs가 그대로 import해 검증한다.
// 금액 단위는 만원, 날짜는 YYYY-MM-DD.

/** 서버(POST /api/trades)가 돌려주는 실거래 한 건. */
export interface Trade {
  date: string; // 계약일 YYYY-MM-DD
  floor: number | null; // 층. 신고자료에 없으면 null
  priceMan: number; // 거래금액(만원)
  areaSqm: number; // 전용면적 ㎡. 없으면 0
  aptNm: string; // 신고자료 단지명
  dong: string; // 법정동명 (예: 봉천동)
  buildYear: number | null; // 건축년도
  /** 지번 (예: "123-4"). 구버전 캐시·저장값에는 없을 수 있다. */
  jibun?: string;
  /** 단지 정보(건축물대장·공동주택) 조회용 코드. 구버전 캐시에는 없을 수 있다. */
  sggCd?: string;
  umdCd?: string;
  bonbun?: string;
  bubun?: string;
  landCd?: string;
}

/** 서버가 안전하게 추려 준 업스트림 진단. 인증키는 들어 있지 않다. */
export interface TradeDiagnostic {
  stage?: string;
  httpStatus?: number | null;
  contentType?: string | null;
  resultCode?: string | null;
  resultMsg?: string | null;
  returnReasonCode?: string | null;
  errMsg?: string | null;
  rootTag?: string | null;
  bodyLength?: number | null;
  lawdCd?: string;
  dealYmd?: string;
  pageNo?: number;
}

/** 서버가 알려주는 단지명·법정동 매칭 상태. */
export interface TradeMatchInfo {
  /** exact: 정규화 후 같은 단지명 / partial: 부분일치로 찾음 / none: 결과 없음 */
  kind: "exact" | "partial" | "none";
  queryName: string;
  matchedNames: string[];
  /** 주소에서 읽은 법정동. 없으면 "" */
  requestedDong: string;
  tradeDongs: string[];
  /** match: 법정동 일치 / mismatch: 다른 동 거래만 있음 / unknown: 비교 불가 */
  dongStatus: "match" | "mismatch" | "unknown";
}

export interface TradesResult {
  trades: Trade[];
  source: string;
  fetchedAt: string; // ISO 8601
  lawdCd: string; // 조회한 시군구 코드
  months: number; // 조회한 개월 수
  match?: TradeMatchInfo;
  warnings?: {
    failedMonths: number;
    diagnostic?: TradeDiagnostic;
  };
}

/** 서버 오류를 코드와 함께 전달한다. code 예: TRADE_KEY_NOT_SET. */
export class TradesError extends Error {
  code: string;
  status: number;
  diagnostic: TradeDiagnostic | null;
  constructor(
    code: string,
    message: string,
    status: number,
    diagnostic: TradeDiagnostic | null = null,
  ) {
    super(message);
    this.name = "TradesError";
    this.code = code;
    this.status = status;
    this.diagnostic = diagnostic;
  }
}

/**
 * 진단 정보를 사용자 문구로 바꾼다. 단계·HTTP·응답 코드는 화면에 내보내지 않는다.
 * (원본 진단은 서버 로그와 오류 객체에만 남는다.)
 */
export function formatTradeDiagnostic(
  diagnostic: TradeDiagnostic | null | undefined,
): string {
  if (!diagnostic) return "";
  const code = diagnostic.returnReasonCode ?? diagnostic.resultCode;
  if (code === "30" || diagnostic.stage === "auth") {
    return "공공데이터 조회 권한이 아직 확인되지 않았습니다. 잠시 후 다시 시도하거나 실거래를 직접 입력해 주시기 바랍니다.";
  }
  if (diagnostic.stage === "timeout" || diagnostic.stage === "network") {
    return "공공데이터 응답이 늦거나 연결이 끊겼습니다. 잠시 후 다시 시도해 주시기 바랍니다.";
  }
  if (diagnostic.stage === "http") {
    return "공공데이터 서버가 잠시 응답하지 않습니다. 잠시 후 다시 시도해 주시기 바랍니다.";
  }
  return "실거래 자료를 불러오지 못했습니다. 잠시 후 다시 시도하거나 실거래를 직접 입력해 주시기 바랍니다.";
}

export interface FetchTradesInput {
  name: string;
  district?: string;
  address?: string;
  months?: number;
}

/**
 * POST /api/trades 호출. 게스트도 허용되므로 인증 헤더는 붙이지 않는다.
 * 실패하면 서버가 준 안내 메시지를 담은 TradesError를 던진다.
 * (키 미등록 503이면 code가 TRADE_KEY_NOT_SET — 화면은 수동 입력을 유지한다.)
 */
export async function fetchTrades(
  input: FetchTradesInput,
  fetchFn: typeof fetch = fetch,
): Promise<TradesResult> {
  let res: Response;
  try {
    res = await fetchFn("/api/trades", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  } catch {
    throw new TradesError(
      "NETWORK_ERROR",
      "실거래 조회에 연결하지 못했습니다. 수동 입력을 이용해 주시기 바랍니다.",
      0,
    );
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
    const code = typeof error?.code === "string" ? error.code : "TRADE_FETCH_FAILED";
    const message =
      typeof error?.message === "string"
        ? error.message
        : "실거래를 조회하지 못했습니다. 수동 입력을 이용해 주시기 바랍니다.";
    const details =
      error && typeof error.details === "object" && error.details !== null
        ? (error.details as Record<string, unknown>)
        : null;
    const diagnostic =
      details && typeof details.diagnostic === "object" && details.diagnostic !== null
        ? (details.diagnostic as TradeDiagnostic)
        : null;
    throw new TradesError(code, message, res.status, diagnostic);
  }
  const warnings =
    typeof record.warnings === "object" && record.warnings !== null
      ? (record.warnings as TradesResult["warnings"])
      : undefined;
  const match =
    typeof record.match === "object" && record.match !== null
      ? (record.match as TradeMatchInfo)
      : undefined;
  return {
    trades: Array.isArray(record.trades) ? (record.trades as Trade[]) : [],
    source: typeof record.source === "string" ? record.source : "",
    fetchedAt: typeof record.fetchedAt === "string" ? record.fetchedAt : "",
    lawdCd: typeof record.lawdCd === "string" ? record.lawdCd : "",
    months: typeof record.months === "number" ? record.months : 12,
    ...(match ? { match } : {}),
    ...(warnings ? { warnings } : {}),
  };
}

/** 날짜 내림차순 정렬 사본. 같은 날짜면 비싼 거래 먼저. */
export function sortTradesDesc(trades: Trade[]): Trade[] {
  return [...trades].sort(
    (a, b) => b.date.localeCompare(a.date) || b.priceMan - a.priceMan,
  );
}

/**
 * 기준 거래 선정: 후보 전용면적 ±3㎡ 안의 거래 중 최신,
 * 없으면 전체 중 최신. 거래가 없으면 null.
 * 면적이 없거나 0이면 면적 조건 없이 최신을 고른다.
 */
export function pickReferenceTrade(
  trades: Trade[],
  areaSqm?: number | null,
): Trade | null {
  if (trades.length === 0) return null;
  const sorted = sortTradesDesc(trades);
  if (areaSqm && areaSqm > 0) {
    const sameType = sorted.find(
      (t) => t.areaSqm > 0 && Math.abs(t.areaSqm - areaSqm) <= 3,
    );
    if (sameType) return sameType;
  }
  return sorted[0] ?? null;
}

/**
 * 호가 괴리율(%). 양수면 호가가 실거래보다 높다. 소수 1자리.
 * 가격·실거래가 없거나 0 이하면 null.
 */
export function tradeGapPct(
  priceMan: number | null | undefined,
  tradePriceMan: number | null | undefined,
): number | null {
  if (!priceMan || !tradePriceMan || priceMan <= 0 || tradePriceMan <= 0) return null;
  const raw = ((priceMan - tradePriceMan) / tradePriceMan) * 100;
  // -0.0 표기 방지
  return Math.round(raw * 10) / 10 + 0;
}

/** 괴리율 표기: "+13.0%" / "-2.5%" / "0.0%". 부호가 겹치지 않는다. */
export function formatGapPct(gapPct: number): string {
  const rounded = Math.round(gapPct * 10) / 10 + 0;
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(1)}%`;
}

/** 연립·빌라 등 아파트 실거래 API가 다루지 않는 주택 형태인가. */
export function isNonApartmentName(name: string): boolean {
  return /연립|빌라|다세대|다가구|오피스텔|타운하우스/.test(name ?? "");
}

export interface ReferenceTradeInfo {
  reference: Trade | null;
  /** 면적 ±3㎡ 거래가 없어 다른 면적 거래를 기준으로 쓴 경우 true */
  areaFallback: boolean;
}

/** 기준 거래와 면적 폴백 여부를 함께 돌려준다. */
export function referenceTradeInfo(
  trades: Trade[],
  areaSqm?: number | null,
): ReferenceTradeInfo {
  const reference = pickReferenceTrade(trades, areaSqm);
  const areaFallback = Boolean(
    reference &&
      areaSqm &&
      areaSqm > 0 &&
      (reference.areaSqm <= 0 || Math.abs(reference.areaSqm - areaSqm) > 3),
  );
  return { reference, areaFallback };
}

/**
 * 조회 결과의 매칭 경고를 사용자 문구로 만든다.
 * 부분일치·법정동 불일치·면적 폴백·연립 미지원을 숨기지 않는다.
 */
export function tradeMatchWarnings(input: {
  result: Pick<TradesResult, "trades" | "match">;
  name: string;
  areaSqm?: number | null;
}): string[] {
  const warnings: string[] = [];
  const { result, name, areaSqm } = input;
  if (isNonApartmentName(name)) {
    warnings.push(
      "아파트 실거래만 조회됩니다. 연립·빌라·다세대는 이 조회에 나오지 않을 수 있어 실거래 직접 입력이 필요합니다.",
    );
  }
  const match = result.match;
  if (result.trades.length > 0 && match?.kind === "partial") {
    warnings.push(
      `단지명이 정확히 같은 거래를 못 찾아 이름이 비슷한 단지(${match.matchedNames.join(", ")}) 거래를 표시합니다. 같은 단지인지 확인이 필요합니다.`,
    );
  }
  if (result.trades.length > 0 && match?.dongStatus === "mismatch") {
    warnings.push(
      `주소 법정동(${match.requestedDong}) 거래가 없어 다른 동(${match.tradeDongs.join(", ")}) 거래를 표시합니다. 같은 단지인지 확인이 필요합니다.`,
    );
  }
  const { reference, areaFallback } = referenceTradeInfo(result.trades, areaSqm);
  if (reference && areaFallback) {
    warnings.push(
      `전용면적 ±3㎡ 거래가 없어 ${reference.areaSqm > 0 ? `${reference.areaSqm}㎡` : "면적 미상"} 거래를 기준으로 썼습니다. 괴리율은 참고용입니다.`,
    );
  }
  return warnings;
}

/* ------------------------------------------------------------------ */
/* 단지 상세 집계: 추세·면적형별 가격·평당가 (순수 함수)               */
/* ------------------------------------------------------------------ */

/** 중앙값(만원). 빈 배열이면 null — 0으로 위장하지 않는다. */
export function medianMan(values: number[]): number | null {
  const sorted = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : Math.round(((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2);
}

export interface MonthlyTrendPoint {
  /** YYYY-MM */
  month: string;
  count: number;
  medianPriceMan: number;
}

/** 월별 거래 건수·중앙값. 거래 없는 달은 만들지 않는다(없는 추세를 그리지 않음). */
export function monthlyTrend(trades: Trade[]): MonthlyTrendPoint[] {
  const byMonth = new Map<string, number[]>();
  for (const t of trades) {
    const month = t.date.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month) || t.priceMan <= 0) continue;
    const list = byMonth.get(month) ?? [];
    list.push(t.priceMan);
    byMonth.set(month, list);
  }
  return [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, prices]) => ({
      month,
      count: prices.length,
      medianPriceMan: medianMan(prices) as number,
    }));
}

export interface TrendComparison {
  /** 최근 6개월(기준일 포함) 거래 수·중앙값 */
  recentCount: number;
  recentMedianMan: number | null;
  /** 그 이전 6개월 거래 수·중앙값 */
  previousCount: number;
  previousMedianMan: number | null;
  /** 최근 중앙값의 이전 대비 변화율(%). 한쪽이라도 표본이 부족하면 null. */
  changePct: number | null;
}

/**
 * 최근 6개월 vs 이전 6개월 중앙값 비교.
 * 각 구간 거래가 2건 미만이면 변화율을 만들지 않는다(표본 부족을 숨기지 않음).
 * 기준일은 가장 최근 거래일 — 신고 지연으로 이번 달이 비어도 구간이 밀리지 않는다.
 */
export function trendComparison(trades: Trade[]): TrendComparison {
  const sorted = sortTradesDesc(trades.filter((t) => t.priceMan > 0));
  const latest = sorted[0]?.date ?? "";
  const monthIndex = (date: string) => {
    const [y, m] = date.slice(0, 7).split("-").map(Number);
    return (y as number) * 12 + (m as number);
  };
  const base = latest ? monthIndex(latest) : 0;
  const recent: number[] = [];
  const previous: number[] = [];
  for (const t of sorted) {
    const diff = base - monthIndex(t.date);
    if (diff >= 0 && diff < 6) recent.push(t.priceMan);
    else if (diff >= 6 && diff < 12) previous.push(t.priceMan);
  }
  const recentMedianMan = medianMan(recent);
  const previousMedianMan = medianMan(previous);
  const changePct =
    recent.length >= 2 && previous.length >= 2 && recentMedianMan && previousMedianMan
      ? Math.round(((recentMedianMan - previousMedianMan) / previousMedianMan) * 1000) / 10 + 0
      : null;
  return {
    recentCount: recent.length,
    recentMedianMan,
    previousCount: previous.length,
    previousMedianMan,
    changePct,
  };
}

export interface AreaGroupStat {
  /** 전용면적 대표값(㎡, 소수 1자리 반올림 그룹) */
  areaSqm: number;
  count: number;
  medianPriceMan: number;
  latestDate: string;
  latestPriceMan: number;
  /** 전용면적 기준 평당가 중앙값(만원/평). 면적 없으면 null. */
  medianPerPyeongMan: number | null;
}

const PYEONG_SQM = 3.305785;

/** 전용 평당가(만원/평). 가격·면적이 없으면 null. */
export function pricePerPyeongMan(priceMan: number, areaSqm: number): number | null {
  if (!priceMan || priceMan <= 0 || !areaSqm || areaSqm <= 0) return null;
  return Math.round(priceMan / (areaSqm / PYEONG_SQM));
}

/**
 * 면적형별 집계: 전용면적을 내림한 ㎡대로 묶는다(84.97·84.30을 같은 84㎡대로).
 * 면적 미상 거래는 그룹을 만들지 않는다. 건수 많은 순, 같으면 면적 큰 순.
 */
export function areaGroupStats(trades: Trade[]): AreaGroupStat[] {
  const groups = new Map<number, Trade[]>();
  for (const t of trades) {
    if (t.priceMan <= 0 || t.areaSqm <= 0) continue;
    const key = Math.floor(t.areaSqm);
    const list = groups.get(key) ?? [];
    list.push(t);
    groups.set(key, list);
  }
  return [...groups.entries()]
    .map(([areaSqm, list]) => {
      const sorted = sortTradesDesc(list);
      const latest = sorted[0] as Trade;
      return {
        areaSqm,
        count: list.length,
        medianPriceMan: medianMan(list.map((t) => t.priceMan)) as number,
        latestDate: latest.date,
        latestPriceMan: latest.priceMan,
        medianPerPyeongMan: medianMan(
          list
            .map((t) => pricePerPyeongMan(t.priceMan, t.areaSqm))
            .filter((v): v is number => v !== null),
        ),
      };
    })
    .sort((a, b) => b.count - a.count || b.areaSqm - a.areaSqm);
}
