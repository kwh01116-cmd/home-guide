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
/** 신혼·주거 관련 혜택만 좁힌다. */
const BENEFIT_KEYWORDS = [
  "신혼", "주택", "주거", "전세", "월세", "임대", "청약", "출산",
  "양육", "아동수당", "부모급여", "육아휴직",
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

/** 정부24 목록 행 → 혜택 카드. 이름 없는 행은 버린다(지어내지 않음). */
export function parseGovBenefitRow(
  row: Record<string, unknown>,
): GovBenefit | null {
  const name = text(row, ["서비스명", "serviceName"]);
  if (!name) return null;
  const url = text(row, ["상세조회URL", "detailUrl", "url"]);
  return {
    name: name.slice(0, 120),
    summary: text(row, ["서비스목적요약", "summary"]).slice(0, 200),
    target: text(row, ["지원대상", "target"]).slice(0, 160),
    agency: text(row, ["소관기관명", "agency"]).slice(0, 60),
    deadline: text(row, ["신청기한", "deadline"]).slice(0, 60),
    url: /^https:\/\/(www\.)?gov\.kr\//.test(url) ? url : null,
  };
}

export function filterGovBenefits(items: GovBenefit[], limit = 4): GovBenefit[] {
  return items
    .filter((item) =>
      BENEFIT_KEYWORDS.some(
        (k) => item.name.includes(k) || item.summary.includes(k),
      ),
    )
    .slice(0, limit);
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
  try {
    const url =
      `${ENDPOINT}?page=1&perPage=1000` +
      `&serviceKey=${encodeURIComponent(normalizeServiceKey(key))}`;
    const res = await fetch(url, { signal: controller.signal });
    const body = (await res.json().catch(() => null)) as {
      data?: Array<Record<string, unknown>>;
      code?: number | string;
      msg?: string;
    } | null;
    if (!res.ok || !body || !Array.isArray(body.data)) {
      // 미신청·키 거부는 일반 오류와 구분한다(진단 코드는 노출하지 않음).
      const denied =
        res.status === 401 ||
        res.status === 403 ||
        String(body?.code ?? "") === "-4" ||
        /등록|권한|인증|SERVICE_KEY|PERMISSION/i.test(body?.msg ?? "");
      return json({
        ok: false,
        status: denied ? "not_registered" : "error",
        items: [],
        fetchedAt: null,
        applyUrl: APPLY_URL,
      });
    }
    const items = filterGovBenefits(
      body.data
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
