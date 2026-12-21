// 부동산 정책·금융 뉴스 서버 핸들러 — 공식(A등급) 보도자료 목록을
// 요청 시 조회해 제목·날짜·원문 링크만 돌려준다. 본문 수집·복제 금지,
// 숫자 요약 금지. Pages Functions에는 Cron이 없어 정기 수집은 하지
// 않으며, 화면 표기도 "조회 시점 기준"으로 정직하게 둔다.
// 소스 실측(2026-12-21): 정책브리핑 국토교통부·금융위·재정경제부·서울시·
// 한국부동산원·한국은행·주택금융공사 목록 HTML 200 확인. 정책브리핑 RSS는
// 2026-07-01 중단 공지, 금융위 RSS는 503 점검 중, 국토부 직접 목록은
// 실측 환경에서 응답 없음(정책브리핑 경유로 대체). PR #52(수집 Worker·
// D1 마이그레이션·ADMIN_TOKEN)와 무관하게 자립한다 — 새 Secret·바인딩 없음.

import {
  classifyTitle,
  cleanTitle,
  dedupePolicyNews,
  isPolicyNewsTitle,
  parsePolicyDate,
  sortPolicyNews,
  type PolicyNewsItem,
  type PolicyNewsResult,
} from "../../src/policyNews.ts";

const REFRESH_MINUTES = 60;
const MAX_ITEMS = 20;
const FETCH_TIMEOUT_MS = 8000;
const STALE_MAX_MS = 24 * 60 * 60 * 1000;

interface RawItem {
  title: string;
  publishedAt: string | null;
  url: string;
}

interface SourceDef {
  id: string;
  source: string;
  listUrls: string[];
  allowedHosts: string[];
  parse: (html: string) => RawItem[];
}

function firstDateNear(html: string, from: number, window = 1200): string | null {
  const slice = html.slice(from, from + window);
  const m = slice.match(/20\d\d[-./]\d{1,2}[-./]\d{1,2}/);
  return m ? parsePolicyDate(m[0]) : null;
}

// 정책브리핑 보도자료 목록(부처 필터 repCode=A00006 국토교통부).
// <strong>제목</strong> … <span>날짜</span> <span>부처</span> 구조.
// lead(본문 발췌)는 읽지 않는다.
function parseKorea(html: string): RawItem[] {
  const items: RawItem[] = [];
  const re =
    /href="\/briefing\/pressReleaseView\.do\?newsId=(\d+)[^"]*"[^>]*>\s*<span class="text">\s*<strong>(.*?)<\/strong>[\s\S]*?<span class="source">\s*<span>([^<]+)<\/span>/g;
  for (const m of html.matchAll(re)) {
    items.push({
      title: cleanTitle(m[2]),
      publishedAt: parsePolicyDate(m[3]),
      url: `https://www.korea.kr/briefing/pressReleaseView.do?newsId=${m[1]}`,
    });
  }
  return items;
}

// 금융위원회 보도자료 목록. 제목 앵커 뒤 <div class="day">날짜</div>.
function parseFsc(html: string): RawItem[] {
  const items: RawItem[] = [];
  const re =
    /href="\/no010101\/(\d+)\?[^"]*"[^>]*title="([^"]+)"/g;
  const matches = [...html.matchAll(re)];
  matches.forEach((m, i) => {
    // 첨부파일이 많으면 날짜 div가 멀어져 다음 항목 전까지에서 찾는다.
    const segment = html.slice(
      m.index ?? 0,
      matches[i + 1]?.index ?? html.length,
    );
    const day = segment.match(/<div class="day">(\d{4}-\d{2}-\d{2})<\/div>/);
    items.push({
      title: cleanTitle(m[2]),
      publishedAt: day ? parsePolicyDate(day[1]) : null,
      url: `https://www.fsc.go.kr/no010101/${m[1]}`,
    });
  });
  return items;
}

// 재정경제부 보도·참고자료 목록. fn_egov_select('MOSF_…') + span.date.
function parseMofe(html: string): RawItem[] {
  const items: RawItem[] = [];
  const re =
    /href="javascript:fn_egov_select\('([^']+)'\);">([^<]+)<\/a>[\s\S]*?<span class="date">([^<]+)<\/span>/g;
  for (const m of html.matchAll(re)) {
    items.push({
      title: cleanTitle(m[2]),
      publishedAt: parsePolicyDate(m[3]),
      url:
        "https://mofe.go.kr/nw/nes/detailNesDtaView.do" +
        `?searchBbsId1=MOSFBBS_000000000028&searchNttId1=${m[1]}&menuNo=4010100`,
    });
  }
  return items;
}

// 서울시 보도자료 목록. fnTbbsView('id') + 같은 행의 날짜 td.
function parseSeoul(html: string): RawItem[] {
  const items: RawItem[] = [];
  const re = /href="javascript:fnTbbsView\('(\d+)'\);"[^>]*>(.*?)<\/a>/g;
  for (const m of html.matchAll(re)) {
    items.push({
      title: cleanTitle(m[2]),
      publishedAt: firstDateNear(html, m.index ?? 0, 600),
      url: `https://www.seoul.go.kr/news/news_report.do?bbsNo=158&nttNo=${m[1]}`,
    });
  }
  return items;
}

// 한국부동산원 보도자료 목록. data-id + 다음 td 날짜.
function parseReb(html: string): RawItem[] {
  const items: RawItem[] = [];
  const re =
    /data-id="(\d+)" class="nttInfoBtn">\s*([^<]+?)\s*<\/a>\s*<\/td>\s*<td>([^<]+)<\/td>/g;
  for (const m of html.matchAll(re)) {
    items.push({
      title: cleanTitle(m[2]),
      publishedAt: parsePolicyDate(m[3]),
      url:
        "https://www.reb.or.kr/reb/na/ntt/selectNttInfo.do" +
        `?mi=9565&bbsId=1154&nttSn=${m[1]}`,
    });
  }
  return items;
}

// 한국은행 보도자료 목록 조각(listCont.do). 날짜 span이 제목 앵커보다
// 앞에 있어 행(<li class="bbsRowCls">) 단위로 자른다.
function parseBok(html: string): RawItem[] {
  const items: RawItem[] = [];
  for (const row of html.split('<li class="bbsRowCls">').slice(1)) {
    const link = row.match(
      /href="(\/portal\/bbs\/[A-Z0-9]+\/view\.do\?nttId=\d+)[^"]*" class="title">([\s\S]*?)<\/a>/,
    );
    if (!link) continue;
    const date = row.match(/<span class="date">[\s\S]*?(\d{4}\.\d{2}\.\d{2})/);
    items.push({
      title: cleanTitle(link[2]),
      publishedAt: date ? parsePolicyDate(date[1]) : null,
      url: `https://www.bok.or.kr${link[1]}`,
    });
  }
  return items;
}

// 한국주택금융공사 보도자료 목록. articleNo 앵커 + 행 안 날짜.
function parseHf(html: string): RawItem[] {
  const items: RawItem[] = [];
  const re =
    /href="\?mode=view&amp;articleNo=(\d+)&amp;article\.offset=\d+&amp;articleLimit=\d+"[^>]*>\s*<span>\s*([^<]+?)\s*(?:<|$)/g;
  for (const m of html.matchAll(re)) {
    items.push({
      title: cleanTitle(m[2]),
      publishedAt: firstDateNear(html, m.index ?? 0, 4000),
      url:
        "https://corp.hf.go.kr/ko/sub05/KO5_0201_01S.do" +
        `?mode=view&articleNo=${m[1]}`,
    });
  }
  return items;
}

export const POLICY_NEWS_SOURCES: SourceDef[] = [
  {
    id: "korea-molit",
    source: "정책브리핑 · 국토교통부",
    listUrls: [
      "https://www.korea.kr/briefing/pressReleaseList.do?pageIndex=1&repCode=A00006&period=month",
      "https://www.korea.kr/briefing/pressReleaseList.do?pageIndex=2&repCode=A00006&period=month",
    ],
    allowedHosts: ["www.korea.kr", "korea.kr"],
    parse: parseKorea,
  },
  {
    id: "fsc",
    source: "금융위원회",
    listUrls: ["https://www.fsc.go.kr/no010101", "https://www.fsc.go.kr/no010101?curPage=2"],
    allowedHosts: ["www.fsc.go.kr", "fsc.go.kr"],
    parse: parseFsc,
  },
  {
    id: "mofe",
    source: "재정경제부",
    listUrls: [
      "https://mofe.go.kr/nw/nes/nesdta.do?bbsId=MOSFBBS_000000000028&menuNo=4010100",
      "https://mofe.go.kr/nw/nes/nesdta.do?bbsId=MOSFBBS_000000000028&menuNo=4010100&pageIndex=2",
    ],
    allowedHosts: ["mofe.go.kr", "www.mofe.go.kr"],
    parse: parseMofe,
  },
  {
    id: "seoul",
    source: "서울시",
    listUrls: [
      "https://www.seoul.go.kr/news/news_report.do?bbsNo=158&curPage=1",
      "https://www.seoul.go.kr/news/news_report.do?bbsNo=158&curPage=2",
    ],
    allowedHosts: ["www.seoul.go.kr", "seoul.go.kr"],
    parse: parseSeoul,
  },
  {
    id: "reb",
    source: "한국부동산원",
    listUrls: ["https://www.reb.or.kr/reb/na/ntt/selectNttList.do?mi=9565&bbsId=1154"],
    allowedHosts: ["www.reb.or.kr", "reb.or.kr"],
    parse: parseReb,
  },
  {
    id: "bok",
    source: "한국은행",
    listUrls: [
      "https://www.bok.or.kr/portal/singl/newsData/listCont.do?pageIndex=1&targetDepth=3&menuNo=201263&syncMenuChekKey=1",
      "https://www.bok.or.kr/portal/singl/newsData/listCont.do?pageIndex=2&targetDepth=3&menuNo=201263&syncMenuChekKey=1",
    ],
    allowedHosts: ["www.bok.or.kr", "bok.or.kr"],
    parse: parseBok,
  },
  {
    id: "hf",
    source: "한국주택금융공사",
    listUrls: [
      "https://corp.hf.go.kr/ko/sub05/KO5_0201_01S.do",
      "https://corp.hf.go.kr/ko/sub05/KO5_0201_01S.do?article.offset=10&articleLimit=10",
    ],
    allowedHosts: ["corp.hf.go.kr", "www.hf.go.kr", "hf.go.kr"],
    parse: parseHf,
  },
];

function isAllowedUrl(url: string, hosts: string[]): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && hosts.includes(u.hostname);
  } catch {
    return false;
  }
}

async function fetchSourcePage(
  def: SourceDef,
  listUrl: string,
  today: string,
): Promise<PolicyNewsItem[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(listUrl, {
      signal: controller.signal,
      headers: {
        accept: "text/html",
        "user-agent": "home-guide-policy-news/1.0 (+https://home-guide-b6q.pages.dev)",
      },
    });
    if (!res.ok) throw new Error(`${def.id} ${res.status}`);
    const html = await res.text();
    const items: PolicyNewsItem[] = [];
    for (const raw of def.parse(html)) {
      if (!isPolicyNewsTitle(raw.title)) continue;
      if (!isAllowedUrl(raw.url, def.allowedHosts)) continue;
      // 미래 날짜(조회일 +1일 초과)는 버린다. 날짜 미확인은 남기되 뒤로.
      if (raw.publishedAt && raw.publishedAt > addDays(today, 1)) continue;
      items.push({
        title: raw.title,
        source: def.source,
        sourceId: def.id,
        trust: "A",
        publishedAt: raw.publishedAt,
        url: raw.url,
        ...classifyTitle(raw.title),
      });
    }
    return items;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSource(
  def: SourceDef,
  today: string,
): Promise<PolicyNewsItem[]> {
  // 목록 1~2페이지. 한 페이지가 실패해도 다른 페이지로 버틴다.
  const settled = await Promise.allSettled(
    def.listUrls.map((url) => fetchSourcePage(def, url, today)),
  );
  const ok = settled.filter((s) => s.status === "fulfilled");
  if (ok.length === 0) throw new Error(`${def.id} all pages failed`);
  return settled.flatMap((s) => (s.status === "fulfilled" ? s.value : []));
}

function addDays(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * 86400000)
    .toISOString()
    .slice(0, 10);
}

function kstToday(now: Date): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

// isolate 메모리 캐시 + 엣지 캐시(기존 청약 패널과 같은 2층, 자립 복제).
let memoryCache: { fetchedAtMs: number; payload: PolicyNewsResult } | null =
  null;

async function readEdgeCache(): Promise<PolicyNewsResult | null> {
  try {
    const cache = (globalThis as { caches?: CacheStorage }).caches?.default;
    if (!cache) return null;
    const hit = await cache.match("https://policy-news-cache.internal/v1");
    if (!hit) return null;
    return (await hit.json()) as PolicyNewsResult;
  } catch {
    return null;
  }
}

async function writeEdgeCache(payload: PolicyNewsResult): Promise<void> {
  try {
    const cache = (globalThis as { caches?: CacheStorage }).caches?.default;
    if (!cache) return;
    await cache.put(
      "https://policy-news-cache.internal/v1",
      new Response(JSON.stringify(payload), {
        headers: {
          "content-type": "application/json",
          "cache-control": "max-age=86400",
        },
      }),
    );
  } catch {
    // 캐시 실패는 응답을 막지 않는다.
  }
}

function json(payload: PolicyNewsResult): Response {
  return new Response(JSON.stringify(payload), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export async function handlePolicyNews(): Promise<Response> {
  const now = new Date();
  const fresh = (p: PolicyNewsResult | null): p is PolicyNewsResult =>
    !!p?.fetchedAt &&
    now.getTime() - Date.parse(p.fetchedAt) < REFRESH_MINUTES * 60000;

  if (memoryCache && fresh(memoryCache.payload)) {
    return json(memoryCache.payload);
  }
  const edge = await readEdgeCache();
  if (fresh(edge)) {
    memoryCache = { fetchedAtMs: Date.parse(edge.fetchedAt!), payload: edge };
    return json(edge);
  }

  const today = kstToday(now);
  const settled = await Promise.allSettled(
    POLICY_NEWS_SOURCES.map((def) => fetchSource(def, today)),
  );
  const okSources = settled.filter((s) => s.status === "fulfilled");
  const items = sortPolicyNews(
    dedupePolicyNews(
      settled.flatMap((s) => (s.status === "fulfilled" ? s.value : [])),
    ),
  ).slice(0, MAX_ITEMS);

  if (okSources.length === 0) {
    // 전부 실패: 캐시하지 않고, 24시간 이내 이전 결과가 있으면 stale로.
    const stalePayload = memoryCache?.payload ?? edge;
    if (
      stalePayload?.fetchedAt &&
      now.getTime() - Date.parse(stalePayload.fetchedAt) < STALE_MAX_MS
    ) {
      return json({
        ...stalePayload,
        stale: true,
        note: "공식 출처 조회에 실패해 마지막으로 확인한 목록을 보여드려요.",
      });
    }
    return json({
      ok: false,
      status: "error",
      items: [],
      fetchedAt: null,
      refreshMinutes: REFRESH_MINUTES,
      stale: false,
      partial: false,
      note: "공식 출처를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.",
    });
  }

  const payload: PolicyNewsResult = {
    ok: true,
    status: "ok",
    items,
    fetchedAt: now.toISOString(),
    refreshMinutes: REFRESH_MINUTES,
    stale: false,
    partial: okSources.length < POLICY_NEWS_SOURCES.length,
    note:
      okSources.length < POLICY_NEWS_SOURCES.length
        ? "일부 공식 출처를 불러오지 못해 확인된 목록만 보여드려요."
        : undefined,
  };
  // 부분 실패 결과는 캐시하지 않는다(다음 조회에서 바로 회복되게).
  if (!payload.partial) {
    memoryCache = { fetchedAtMs: now.getTime(), payload };
    await writeEdgeCache(payload);
  }
  return json(payload);
}
