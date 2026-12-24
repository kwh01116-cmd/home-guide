// KOSIS 주택가격지수 카드 핸들러 (2026-12-24).
// 한국부동산원 전국주택가격동향조사의 매매·전세·월세 가격지수를
// 통계청 KOSIS OpenAPI로 읽어 지표명·수치·기준시점·출처·원문 링크만
// 보여준다. KOSIS 이용지침상 영리 목적 포함 자유 활용이 가능하고
// 출처 명시가 의무라, 카드에 작성기관·조사명·기준시점·원문 링크를
// 함께 둔다. 원자료 재배포는 하지 않는다(지표 3건의 최신값만).
//
// 통계표 ID는 하드코딩하지 않는다. 기준시점 개편 등으로 표가 바뀌어도
// 깨지지 않게, 서버가 KOSIS 통합검색(statisticsSearch)으로 정확한
// 통계표명을 찾아 표를 확정한 뒤 자료를 조회한다. 분류 코드도
// 하드코딩하지 않고 전체(ALL)로 받아 행의 분류명(전국·종합)으로
// 골라낸다. KOSIS_API_KEY Secret이 없으면 status="key_not_set"으로
// 카드가 조용히 숨는다. 키 값은 응답·오류 어디에도 노출하지 않는다.

export interface KosisIndicator {
  /** 화면 표시명 (예: 매매가격지수) */
  name: string;
  /** 최신 지수값 */
  value: number;
  /** 기준시점 (YYYY-MM) */
  period: string;
  /** 전월 대비 변동률(%). 공식 변동률 행이 있으면 그 값, 없으면 지수 2개월로 계산 */
  changePct: number | null;
  /** 단위·기준 표기 (예: 2026.6=100). 응답에 있을 때만 */
  unit: string | null;
  /** 확정된 통계표명 (출처 표기용) */
  tableName: string;
  /** KOSIS 통계표 원문 링크 */
  url: string | null;
}

export interface KosisResult {
  ok: boolean;
  status: "ok" | "key_not_set" | "key_invalid" | "table_not_found" | "error";
  items: KosisIndicator[];
  fetchedAt: string | null;
  /** 운영 진단용(화면 미표시): 지표별 확정 표와 실패 단계. 키는 담지 않는다. */
  detail?: Array<{ name: string; stage: string; tableName?: string }>;
}

interface IndicatorSpec {
  name: string;
  /** 통합검색어 후보 (앞쪽 우선) */
  searchTerms: string[];
  /** 통계표명에 반드시 들어 있어야 하는 핵심어 중 하나 */
  tableKeywords: string[];
}

const INDICATORS: IndicatorSpec[] = [
  {
    name: "매매가격지수",
    searchTerms: ["유형별 매매가격지수", "매매가격지수"],
    tableKeywords: ["매매가격지수"],
  },
  {
    name: "전세가격지수",
    searchTerms: ["유형별 전세가격지수", "전세가격지수"],
    tableKeywords: ["전세가격지수"],
  },
  {
    name: "월세가격지수",
    searchTerms: ["유형별 월세가격지수", "월세통합가격지수", "월세가격지수"],
    tableKeywords: ["월세가격지수", "월세통합가격지수"],
  },
];

/** 한국부동산원 기관코드. 통합검색 좁히기용이며 표 ID가 아니다. */
const ORG_ID = "408";
const ORG_NAME = "한국부동산원";
const SURVEY_NAME = "전국주택가격동향조사";
// KOSIS 응답이 실측 13~15초라 20초 제한은 여유가 작다(2026-12-24 라이브).
const FETCH_TIMEOUT_MS = 30000;
const CACHE_MS = 12 * 60 * 60 * 1000;
const FAIL_CACHE_MS = 5 * 60 * 1000;
let memoryCache: { at: number; payload: KosisResult } | null = null;

function json(payload: KosisResult): Response {
  return new Response(JSON.stringify(payload), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

type Row = Record<string, unknown>;

function str(row: Row, key: string): string {
  const value = row[key];
  return typeof value === "string" ? value.trim() : "";
}

function normalize(name: string): string {
  return name.replace(/[\s·・]/g, "");
}

/** KOSIS 오류 봉투 판정. 실패도 HTTP 200 + {err, errMsg}로 온다. */
export function kosisError(body: unknown): { code: string; message: string } | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const row = body as Row;
  const code = row.err ?? row.errCd ?? row.errorCode;
  if (code === undefined || code === null || String(code) === "") return null;
  return {
    code: String(code),
    message: String(row.errMsg ?? row.errMessage ?? row.message ?? ""),
  };
}

function isKeyError(error: { code: string; message: string }): boolean {
  return /인증|apiKey|key|권한|승인/i.test(error.message) || error.code === "10";
}

/** 통합검색 행 → 후보 통계표. 한국부동산원 표만 남긴다. */
export interface KosisTableCandidate {
  orgId: string;
  tblId: string;
  tableName: string;
  surveyName: string;
  url: string | null;
  score: number;
}

const TABLE_PENALTIES: Array<[string, number]> = [
  ["준전세", 60],
  ["주간", 60],
  ["규모별", 40],
  ["연령별", 40],
  ["시군구", 40],
  ["읍면동", 40],
  ["수급", 40],
  ["전세가율", 40],
  ["전환율", 40],
  ["거래", 30],
  ["평균", 20],
  ["중위", 20],
  ["변동률", 15],
];

export function rankKosisTables(
  rows: Row[],
  spec: IndicatorSpec,
): KosisTableCandidate[] {
  const candidates: KosisTableCandidate[] = [];
  rows.forEach((row, index) => {
    const orgId = str(row, "ORG_ID");
    const tblId = str(row, "TBL_ID");
    const tableName = str(row, "TBL_NM");
    const orgName = str(row, "ORG_NM");
    const surveyName = str(row, "STAT_NM");
    if (!orgId || !tblId || !tableName) return;
    if (orgId !== ORG_ID && !orgName.includes(ORG_NAME)) return;
    const normalized = normalize(tableName);
    if (!spec.tableKeywords.some((k) => normalized.includes(normalize(k)))) {
      return;
    }
    let score = 100 - index;
    if (surveyName.includes(SURVEY_NAME)) score += 30;
    if (normalized.includes("유형별")) score += 20;
    if (normalized.includes("주택종합")) score += 15;
    if (
      spec.tableKeywords.some((k) => normalized.endsWith(normalize(k)))
    ) {
      score += 10;
    }
    for (const [word, penalty] of TABLE_PENALTIES) {
      if (normalized.includes(word)) score -= penalty;
    }
    candidates.push({
      orgId,
      tblId,
      tableName,
      surveyName,
      url: kosisUrl(str(row, "LINK_URL") || str(row, "TBL_VIEW_URL")),
      score,
    });
  });
  return candidates.sort((a, b) => b.score - a.score);
}

/** 원문 링크는 kosis.kr 주소만, https로 올려 쓴다. */
export function kosisUrl(raw: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.startsWith("//") ? `https:${raw}` : raw);
    if (parsed.hostname !== "kosis.kr" && !parsed.hostname.endsWith(".kosis.kr")) {
      return null;
    }
    parsed.protocol = "https:";
    return parsed.toString();
  } catch {
    return null;
  }
}

/** 자료 행의 분류명 목록 (C1_NM~C8_NM). */
function classNames(row: Row): string[] {
  const names: string[] = [];
  for (let i = 1; i <= 8; i += 1) {
    const name = str(row, `C${i}_NM`);
    if (name) names.push(name);
  }
  return names;
}

function periodLabel(raw: string): string | null {
  const digits = raw.replace(/[^0-9]/g, "");
  if (/^\d{6}$/.test(digits)) return `${digits.slice(0, 4)}-${digits.slice(4, 6)}`;
  return null;
}

function numeric(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw !== "string") return null;
  const value = Number(raw.replace(/,/g, ""));
  return Number.isFinite(value) ? value : null;
}

/**
 * 자료 행들에서 전국·주택종합 지수의 최신값과 전월 대비를 고른다.
 * 분류명을 보고 고르므로 분류 코드 개편에 영향받지 않는다.
 * 전국·종합 행을 특정할 수 없으면 null — 지어내지 않는다.
 */
export function pickKosisIndicator(
  rows: Row[],
  spec: IndicatorSpec,
  table: KosisTableCandidate,
): KosisIndicator | null {
  interface Point {
    period: string;
    value: number;
    unit: string | null;
    itemName: string;
    classes: string[];
  }
  const points: Point[] = [];
  const changes: Array<{ period: string; value: number; classes: string[] }> = [];
  for (const row of rows) {
    const period = periodLabel(str(row, "PRD_DE"));
    const value = numeric(row.DT);
    if (!period || value === null) continue;
    const classes = classNames(row);
    const itemName = str(row, "ITM_NM");
    const isChange =
      itemName.includes("변동률") || itemName.includes("증감률");
    if (isChange) {
      if (itemName.includes("전년")) continue;
      changes.push({ period, value, classes });
      continue;
    }
    // 지수 항목만 받는다. 실측(2026-12-24 라이브 trace) 항목명은
    // "매매가격지수"가 아니라 "매매가격"처럼 지수 없는 이름이라,
    // 핵심어와 핵심어에서 지수를 뗀 이름을 모두 받는다. 준전세가격처럼
    // 앞에 다른 말이 붙은 항목은 핵심어와 정확히 같지 않아 걸러진다.
    if (itemName) {
      const item = normalize(itemName);
      const accepted = spec.tableKeywords.some((k) => {
        const keyword = normalize(k);
        return (
          item === keyword ||
          item === keyword.replace(/지수$/, "") ||
          item.includes(keyword)
        );
      });
      if (!accepted && item !== "지수") continue;
    }
    points.push({
      period,
      value,
      unit: str(row, "UNIT_NM") || null,
      itemName,
      classes,
    });
  }
  const isNationwideTotal = (classes: string[]) => {
    const joined = classes.map(normalize);
    const nationwide = joined.some(
      (c) => c === "전국" || c.startsWith("전국(") || c === "전국합계",
    );
    const total = joined.some(
      (c) =>
        c === "종합" ||
        c === "주택종합" ||
        c === "전체" ||
        c === "합계" ||
        c.includes("주택종합"),
    );
    return { nationwide, total };
  };
  // 전국+종합을 최우선, 없으면 전국만(유형 축이 없는 표), 그다음 종합만.
  const tiers = [
    points.filter((p) => {
      const t = isNationwideTotal(p.classes);
      return t.nationwide && t.total;
    }),
    points.filter((p) => isNationwideTotal(p.classes).nationwide),
    points.filter((p) => isNationwideTotal(p.classes).total),
  ];
  const picked = tiers.find((tier) => tier.length > 0);
  if (!picked) return null;
  const sorted = [...picked].sort((a, b) => a.period.localeCompare(b.period));
  const latest = sorted[sorted.length - 1];
  const previous = sorted[sorted.length - 2];
  // 공식 전월 변동률 행이 같은 분류로 있으면 그 값을 쓴다.
  const officialChange = changes
    .filter(
      (c) =>
        c.period === latest.period &&
        c.classes.join("|") === latest.classes.join("|"),
    )
    .at(-1);
  const changePct = officialChange
    ? officialChange.value
    : previous && previous.value !== 0
      ? Math.round(((latest.value - previous.value) / previous.value) * 10000) /
        100
      : null;
  return {
    name: spec.name,
    value: Math.round(latest.value * 100) / 100,
    period: latest.period,
    changePct,
    unit: latest.unit,
    tableName: table.tableName,
    url: table.url,
  };
}

async function kosisGet(
  path: string,
  params: Record<string, string>,
  key: string,
  signal: AbortSignal,
): Promise<unknown> {
  const query = new URLSearchParams({
    method: "getList",
    format: "json",
    jsonVD: "Y",
    ...params,
    apiKey: key,
  });
  const res = await fetch(`https://kosis.kr/openapi/${path}?${query}`, {
    signal,
  });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

type FetchOutcome =
  | { kind: "ok"; indicator: KosisIndicator; stage: string }
  | { kind: "key_invalid" | "table_not_found" | "error"; stage: string };

/** 같은 이름의 표가 기준시점 개편으로 여럿이면 가장 최근 시점의 표를 쓴다. */
export function latestKosisIndicator(
  indicators: KosisIndicator[],
): KosisIndicator | null {
  if (indicators.length === 0) return null;
  return [...indicators].sort((a, b) => b.period.localeCompare(a.period))[0];
}

async function fetchIndicator(
  spec: IndicatorSpec,
  key: string,
  signal: AbortSignal,
): Promise<FetchOutcome> {
  let sawTable = false;
  let stage = "search_empty";
  for (const term of spec.searchTerms) {
    // 기관코드로 좁혀 찾고, 비면 기관 제한 없이 다시 찾는다.
    for (const orgFilter of [ORG_ID, ""]) {
      const body = await kosisGet(
        "statisticsSearch.do",
        {
          searchNm: term,
          ...(orgFilter ? { orgId: orgFilter } : {}),
          resultCount: "20",
          startCount: "1",
        },
        key,
        signal,
      );
      const error = kosisError(body);
      if (error) {
        if (isKeyError(error)) return { kind: "key_invalid", stage: "search_key" };
        stage = `search_err_${error.code}`;
        continue;
      }
      if (!Array.isArray(body) || body.length === 0) continue;
      const candidates = rankKosisTables(body as Row[], spec).slice(0, 3);
      // 같은 이름의 표가 기준시점 개편으로 여럿(예: 2025.3=100,
      // 2026.1=100, 2026.6=100)이라 후보를 모두 보고 가장 최근
      // 시점의 값을 쓴다. 찾으면 다음 검색어로 넘어가지 않는다
      // (호출 수를 줄여 20초 제한 안에 끝내기 위함).
      // 후보 표 조회는 병렬로 한다. 순차 조회는 실측 20초 제한에
      // 닿아(2026-12-24 라이브 20.4초) 간헐적으로 타임아웃났다.
      if (candidates.length > 0) sawTable = true;
      const results = await Promise.all(
        candidates.map((table) => fetchTableData(spec, table, key, signal)),
      );
      if (results.some((result) => result === "key_invalid")) {
        return { kind: "key_invalid", stage: "data_key" };
      }
      const found: KosisIndicator[] = [];
      let foundStage = "";
      for (const result of results) {
        if (result === "key_invalid") continue;
        if (result.indicator) {
          found.push(result.indicator);
          foundStage = result.stage;
        } else {
          stage = result.stage;
        }
      }
      const latest = latestKosisIndicator(found);
      if (latest) return { kind: "ok", indicator: latest, stage: foundStage };
      if (candidates.length > 0) break;
    }
  }
  return { kind: sawTable ? "error" : "table_not_found", stage };
}

async function fetchTableData(
  spec: IndicatorSpec,
  table: KosisTableCandidate,
  key: string,
  signal: AbortSignal,
): Promise<
  | { indicator: KosisIndicator; stage: string }
  | { indicator: null; stage: string }
  | "key_invalid"
> {
  // 분류축 개수는 표마다 다르다. 유형별 표는 보통 2축이라 2부터 시도한다.
  let stage = "data_empty";
  for (const axes of [2, 1, 3, 4]) {
    const objParams: Record<string, string> = {};
    for (let i = 1; i <= 8; i += 1) {
      objParams[`objL${i}`] = i <= axes ? "ALL" : "";
    }
    const body = await kosisGet(
      "Param/statisticsParameterData.do",
      {
        orgId: table.orgId,
        tblId: table.tblId,
        ...objParams,
        itmId: "ALL",
        prdSe: "M",
        newEstPrdCnt: "2",
      },
      key,
      signal,
    );
    const error = kosisError(body);
    if (error) {
      if (isKeyError(error)) return "key_invalid";
      stage = `data_err_${error.code}_axes${axes}`;
      continue;
    }
    if (!Array.isArray(body) || body.length === 0) continue;
    const indicator = pickKosisIndicator(body as Row[], spec, table);
    if (indicator) return { indicator, stage: `ok_axes${axes}` };
    return { indicator: null, stage: `pick_fail_axes${axes}` };
  }
  return { indicator: null, stage };
}

export async function handleKosisIndicators(
  _request: Request,
  env: { KOSIS_API_KEY?: string },
): Promise<Response> {
  if (memoryCache) {
    const ttl =
      memoryCache.payload.status === "ok" ? CACHE_MS : FAIL_CACHE_MS;
    if (Date.now() - memoryCache.at < ttl) return json(memoryCache.payload);
  }
  const key = env.KOSIS_API_KEY?.trim();
  if (!key) {
    return json({ ok: false, status: "key_not_set", items: [], fetchedAt: null });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const outcomes = await Promise.all(
      INDICATORS.map((spec) =>
        fetchIndicator(spec, key, controller.signal).catch(
          (): FetchOutcome => ({ kind: "error", stage: "exception" }),
        ),
      ),
    );
    const items = outcomes.flatMap((outcome) =>
      outcome.kind === "ok" ? [outcome.indicator] : [],
    );
    const status: KosisResult["status"] =
      items.length > 0
        ? "ok"
        : outcomes.some((o) => o.kind === "key_invalid")
          ? "key_invalid"
          : outcomes.every((o) => o.kind === "table_not_found")
            ? "table_not_found"
            : "error";
    const payload: KosisResult = {
      ok: items.length > 0,
      status,
      items,
      fetchedAt: items.length > 0 ? new Date().toISOString() : null,
      detail: outcomes.map((outcome, i) => ({
        name: INDICATORS[i].name,
        stage: outcome.stage,
        ...(outcome.kind === "ok"
          ? { tableName: outcome.indicator.tableName }
          : {}),
      })),
    };
    memoryCache = { at: Date.now(), payload };
    return json(payload);
  } catch {
    return json({ ok: false, status: "error", items: [], fetchedAt: null });
  } finally {
    clearTimeout(timer);
  }
}
