// 정부24 공공서비스(혜택) 카드 핸들러 (블록 ④b, 2026-12-24).
// 공공데이터포털 15113968, 이용허락범위 제한 없음, 자동승인.
// 같은 일반 인증키(MOLIT_SERVICE_KEY)를 재사용하되 활용신청은 API별로
// 따로다. 미신청이면 status="not_registered"를 돌려주고 화면은 카드를
// 숨긴다 — Kim이 활용신청하면 코드 변경 없이 점등된다. 실패는 캐시하지
// 않아 신청 직후 바로 동작한다. 키 값은 응답·오류 어디에도 노출하지 않는다.

export interface GovBenefit {
  name: string;
  summary: string;
  target: string;
  agency: string;
  deadline: string;
  url: string | null;
  /** 정부24 조회수. 표시 순서용, 화면에는 안 나온다. */
  views: number;
}

export interface GovBenefitsResult {
  ok: boolean;
  status: "ok" | "not_registered" | "key_not_set" | "error";
  items: GovBenefit[];
  fetchedAt: string | null;
  applyUrl: string;
  note?: string;
}

const ENDPOINT = "https://api.odcloud.kr/api/gov24/v3/serviceList";
const APPLY_URL = "https://www.data.go.kr/data/15113968/openapi.do";
const FETCH_TIMEOUT_MS = 10000;
const PAGE_SIZE = 1000;
/** 전체 약 1만 건이라 20쪽이면 충분하다. 그 이상은 받지 않는다. */
const MAX_PAGES = 20;

/**
 * 신혼·무주택·주거 관련만 남긴다 (2026-12-24 실측 수정).
 * 기존 필터는 요약문까지 키워드를 봐서 "수산장비 임대"(임대),
 * "유해생물 구제"(요약의 장비 임대), "귀어 창업 및 주택구입"(주택)이
 * 섞였다. 그래서 ① 소관기관 화이트리스트(전국 단위 주거·신혼 기관만,
 * 지자체 지역 혜택은 제외) ② 혜택 이름에 키워드가 있을 때만
 * ③ 제외어가 이름·요약에 있으면 탈락, 세 겹으로 거른다.
 * 점수는 표시 순서용이다 — 신혼·전월세가 출산·양육보다 앞선다.
 */
const AGENCY_WHITELIST = [
  "국토교통부",
  "보건복지부",
  "한국주택금융공사",
  "금융위원회",
  "성평등가족부",
  "고용노동부",
  "한국토지주택공사",
  "주택도시보증공사",
];
const NAME_KEYWORD_SCORES: Array<[string, number]> = [
  ["신혼", 100],
  ["무주택", 90],
  ["전세", 80],
  ["월세", 80],
  ["청약", 70],
  ["주택", 60],
  ["주거", 60],
  ["디딤돌", 60],
  ["버팀목", 60],
  ["보금자리", 60],
  ["임대주택", 50],
  ["청년", 45],
  ["출산", 40],
  ["첫만남", 40],
  ["부모급여", 40],
  ["아동수당", 40],
  ["양육", 30],
  ["육아휴직", 30],
  ["아이돌봄", 30],
];
const EXCLUDE_WORDS = [
  "귀어", "귀농", "어업", "수산", "농업", "농어촌", "영농",
  "축산", "산림", "임업",
  // 신혼·일반 무주택과 거리가 먼 특수 상황 (2026-12-24 실측 상위 노출)
  "부도", "퇴거",
];

function normalizeServiceKey(key: string): string {
  const cleaned = key.trim().replace(/^["']|["']$/g, "").replace(/\s+/g, "");
  if (!/%[0-9A-Fa-f]{2}/.test(cleaned)) return cleaned;
  try {
    return decodeURIComponent(cleaned);
  } catch {
    return cleaned;
  }
}

function text(row: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

/**
 * 상세조회URL은 실제로 "http://www.gov.kr/portal/rcvfvrSvc/dtlEx/…"로
 * 온다(2026-12-24 실측: https만 허용하던 검사가 전부 버려 url이
 * 전부 null이었다). 그래도 라이브에서 여전히 null이라, 후보 필드를
 * 차례로 시도하고 공식 도메인(gov.kr·go.kr·or.kr)까지 받는다.
 * 주소는 응답에 있는 것만 쓰고, http는 https로 올려 쓴다 —
 * 같은 주소가 https로 열리는 것을 확인했다. 그 밖의 주소는 버린다.
 */
const URL_FIELDS = [
  "상세조회URL",
  "상세조회Url",
  "서비스상세URL",
  "온라인신청사이트URL",
  "detailUrl",
  "url",
];

function detailUrl(raw: string): string | null {
  const cleaned = raw.trim();
  if (!cleaned || cleaned === "-") return null;
  const withProtocol = cleaned.startsWith("//")
    ? `https:${cleaned}`
    : /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(cleaned)
      ? `https://${cleaned}`
      : cleaned;
  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const host = parsed.hostname;
    const official =
      host === "gov.kr" ||
      host.endsWith(".gov.kr") ||
      host.endsWith(".go.kr") ||
      host.endsWith(".or.kr");
    if (!official) return null;
    parsed.protocol = "https:";
    return parsed.toString();
  } catch {
    return null;
  }
}

function rowUrl(row: Record<string, unknown>): string | null {
  for (const field of URL_FIELDS) {
    const value = row[field];
    if (typeof value !== "string") continue;
    const url = detailUrl(value);
    if (url) return url;
  }
  return null;
}

/** 정부24 목록 행 → 혜택 카드. 이름 없는 행은 버린다(지어내지 않음). */
export function parseGovBenefitRow(
  row: Record<string, unknown>,
): GovBenefit | null {
  const name = text(row, ["서비스명", "serviceName"]);
  if (!name) return null;
  return {
    name: name.slice(0, 120),
    summary: text(row, ["서비스목적요약", "summary"]).slice(0, 200),
    target: text(row, ["지원대상", "target"]).slice(0, 160),
    agency: text(row, ["소관기관명", "agency"]).slice(0, 60),
    deadline: text(row, ["신청기한", "deadline"]).slice(0, 60),
    url: rowUrl(row),
    views:
      typeof row["조회수"] === "number" && Number.isFinite(row["조회수"])
        ? row["조회수"]
        : 0,
  };
}

function benefitScore(item: GovBenefit): number | null {
  if (!AGENCY_WHITELIST.some((agency) => item.agency.includes(agency))) {
    return null;
  }
  const haystack = `${item.name} ${item.summary}`;
  if (EXCLUDE_WORDS.some((word) => haystack.includes(word))) return null;
  // 합산하면 "기존주택 전세임대주택"처럼 키워드가 겹친 항목이 신혼
  // 항목을 밀어낸다(2026-12-24 실측). 최고점 하나만 쓰고, 신혼이
  // 이름에 있으면 가산한다.
  let score = 0;
  for (const [keyword, points] of NAME_KEYWORD_SCORES) {
    if (item.name.includes(keyword)) score = Math.max(score, points);
  }
  if (score === 0) return null;
  if (item.name.includes("신혼")) score += 20;
  return score;
}

export function filterGovBenefits(items: GovBenefit[], limit = 4): GovBenefit[] {
  const seen = new Set<string>();
  return items
    .map((item, index) => ({ item, index, score: benefitScore(item) }))
    .filter(
      (entry): entry is { item: GovBenefit; index: number; score: number } =>
        entry.score !== null,
    )
    .sort(
      (a, b) =>
        b.score - a.score ||
        (b.item.views ?? 0) - (a.item.views ?? 0) ||
        a.index - b.index,
    )
    .filter(({ item }) => {
      if (seen.has(item.name)) return false;
      seen.add(item.name);
      return true;
    })
    .slice(0, limit)
    .map(({ item }) => item);
}

function json(payload: GovBenefitsResult): Response {
  return new Response(JSON.stringify(payload), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

let memoryCache: { at: number; payload: GovBenefitsResult } | null = null;
const CACHE_MS = 6 * 60 * 60 * 1000;

export async function handleGovBenefits(
  _request: Request,
  env: { MOLIT_SERVICE_KEY?: string },
): Promise<Response> {
  if (memoryCache && Date.now() - memoryCache.at < CACHE_MS) {
    return json(memoryCache.payload);
  }
  const key = env.MOLIT_SERVICE_KEY?.trim();
  if (!key) {
    return json({
      ok: false,
      status: "key_not_set",
      items: [],
      fetchedAt: null,
      applyUrl: APPLY_URL,
    });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  const fetchPage = async (page: number) => {
    const url =
      `${ENDPOINT}?page=${page}&perPage=${PAGE_SIZE}` +
      `&serviceKey=${encodeURIComponent(normalizeServiceKey(key))}`;
    const res = await fetch(url, { signal: controller.signal });
    const body = (await res.json().catch(() => null)) as {
      data?: Array<Record<string, unknown>>;
      totalCount?: number;
      matchCount?: number;
      code?: number | string;
      msg?: string;
    } | null;
    return { res, body };
  };
  try {
    const first = await fetchPage(1);
    if (!first.res.ok || !first.body || !Array.isArray(first.body.data)) {
      // 미신청·키 거부는 일반 오류와 구분한다(진단 코드는 노출하지 않음).
      const denied =
        first.res.status === 401 ||
        first.res.status === 403 ||
        String(first.body?.code ?? "") === "-4" ||
        /등록|권한|인증|SERVICE_KEY|PERMISSION/i.test(first.body?.msg ?? "");
      return json({
        ok: false,
        status: denied ? "not_registered" : "error",
        items: [],
        fetchedAt: null,
        applyUrl: APPLY_URL,
      });
    }
    // 전체가 약 1만 건이라 첫 1,000건만 보면 API 순서에 끌려다닌다
    // (실측: 해양수산부 3건이 앞자리를 차지). 나머지 쪽을 병렬로 받아
    // 전체에서 거른다. 일부 쪽이 실패하면 받은 만큼으로 거른다.
    const total =
      first.body.totalCount ?? first.body.matchCount ?? first.body.data.length;
    const pageCount = Math.min(
      MAX_PAGES,
      Math.max(1, Math.ceil(total / PAGE_SIZE)),
    );
    const rest =
      pageCount > 1
        ? await Promise.all(
            Array.from({ length: pageCount - 1 }, (_, i) =>
              fetchPage(i + 2).catch(() => null),
            ),
          )
        : [];
    const rows = [
      ...first.body.data,
      ...rest.flatMap((page) =>
        page?.res.ok && Array.isArray(page.body?.data) ? page.body.data : [],
      ),
    ];
    const items = filterGovBenefits(
      rows
        .map(parseGovBenefitRow)
        .filter((item): item is GovBenefit => item !== null),
    );
    const payload: GovBenefitsResult = {
      ok: true,
      status: "ok",
      items,
      fetchedAt: new Date().toISOString(),
      applyUrl: APPLY_URL,
    };
    memoryCache = { at: Date.now(), payload };
    return json(payload);
  } catch {
    return json({
      ok: false,
      status: "error",
      items: [],
      fetchedAt: null,
      applyUrl: APPLY_URL,
    });
  } finally {
    clearTimeout(timer);
  }
}
