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
    return "공공데이터 조회 권한이 아직 확인되지 않았어요. 잠시 후 다시 시도하거나 실거래를 직접 입력해 주세요.";
  }
  if (diagnostic.stage === "timeout" || diagnostic.stage === "network") {
    return "공공데이터 응답이 늦거나 연결이 끊겼어요. 잠시 후 다시 시도해 주세요.";
  }
  if (diagnostic.stage === "http") {
    return "공공데이터 서버가 잠시 응답하지 않아요. 잠시 후 다시 시도해 주세요.";
  }
  return "실거래 자료를 불러오지 못했어요. 잠시 후 다시 시도하거나 실거래를 직접 입력해 주세요.";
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
      "실거래 조회에 연결하지 못했어요. 수동 입력을 이용해 주세요.",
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
        : "실거래를 조회하지 못했어요. 수동 입력을 이용해 주세요.";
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
      "아파트 실거래만 조회돼요. 연립·빌라·다세대는 이 조회에 나오지 않을 수 있어 실거래를 직접 입력해 주세요.",
    );
  }
  const match = result.match;
  if (result.trades.length > 0 && match?.kind === "partial") {
    warnings.push(
      `단지명이 정확히 같은 거래를 못 찾아 이름이 비슷한 단지(${match.matchedNames.join(", ")}) 거래를 보여줘요. 같은 단지인지 확인하세요.`,
    );
  }
  if (result.trades.length > 0 && match?.dongStatus === "mismatch") {
    warnings.push(
      `주소 법정동(${match.requestedDong}) 거래가 없어 다른 동(${match.tradeDongs.join(", ")}) 거래를 보여줘요. 같은 단지인지 확인하세요.`,
    );
  }
  const { reference, areaFallback } = referenceTradeInfo(result.trades, areaSqm);
  if (reference && areaFallback) {
    warnings.push(
      `전용면적 ±3㎡ 거래가 없어 ${reference.areaSqm > 0 ? `${reference.areaSqm}㎡` : "면적 미상"} 거래를 기준으로 썼어요. 괴리율은 참고만 하세요.`,
    );
  }
  return warnings;
}
