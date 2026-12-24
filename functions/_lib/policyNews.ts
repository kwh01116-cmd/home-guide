// 부동산 정책·금융 뉴스 서버 핸들러 — 공식(A등급) 보도자료 목록을
// 요청 시 조회해 제목·날짜·원문 링크만 돌려준다. 본문 수집·복제 금지,
// 숫자 요약 금지. Pages Functions에는 Cron이 없어 정기 수집은 하지
// 않으며, 화면 표기도 "조회 시점 기준"으로 정직하게 둔다.
// 소스 실측(2026-12-21): 정책브리핑 국토교통부·금융위·재정경제부·서울시·
// 한국부동산원·한국은행·주택금융공사 목록 HTML 200 확인. 2026-12-23
// 추가: 정책브리핑 보건복지부·국세청(같은 파서), SH공사 공고 RSS(공식
// RSS 안내 페이지 주소, EUC-KR). robots.txt 직접 확인(2026-12-23):
// korea.kr은 Allow:/ (fcatalog만 제외), i-sh.co.kr은 일반 에이전트에
// 관리자·일부 게시판 경로만 제외하고 RSS 경로는 허용. 정책브리핑 RSS는
// 2026-07-01 중단 공지, 금융위 RSS는 503 점검 중, 국토부 직접 목록은
// 실측 환경에서 응답 없음(정책브리핑 경유로 대체). PR #52(수집 Worker·
// D1 마이그레이션·ADMIN_TOKEN)와 무관하게 자립한다 — 새 Secret·바인딩 없음.

import {
  classifyTitle,
  cleanTitle,
  dedupePolicyNews,
  detectKoglType1,
  extractHwpxParagraphs,
  extractPressParagraphs,
  findHwpxAttachmentUrl,
  summarizePressBody,
  isPolicyNewsTitle,
  parsePolicyDate,
  sortPolicyNews,
  titleMatchesAny,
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
  /** 넓은 출처를 좁히는 필수 키워드(하나라도 있어야 게시 후보). */
  requiredKeywords?: string[];
  /** 출처 특성상 빼는 제목 키워드(입찰·당첨발표 등). */
  excludeKeywords?: string[];
  /** 응답 인코딩이 UTF-8이 아닌 출처(SH RSS는 EUC-KR). */
  encoding?: string;
  accept?: string;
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

// SH공사(서울주택도시개발공사) 공고 RSS. 공식 RSS 안내 페이지가 주는
// 주소이며 제목·날짜·링크만 읽는다 — 피드 본문(content:encoded)은
// 통째로 지우고 파싱하지 않는다(무단배포 금지 문구 실재, 2026-12-23
// 계획서 확인). 링크가 http로 와서 같은 호스트·경로의 https로 바꾼다.
function parseShRss(xml: string): RawItem[] {
  const withoutBody = xml.replace(
    /<content:encoded>[\s\S]*?<\/content:encoded>/g,
    "",
  );
  const items: RawItem[] = [];
  const unwrap = (raw: string) =>
    raw.replace(/^<!\[CDATA\[|\]\]>$/g, "").trim();
  for (const m of withoutBody.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const block = m[1];
    const title = block.match(/<title>([\s\S]*?)<\/title>/);
    const link = block.match(/<link>([\s\S]*?)<\/link>/);
    const pubDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
    if (!title || !link) continue;
    items.push({
      title: cleanTitle(unwrap(title[1])),
      publishedAt: pubDate ? parsePolicyDate(unwrap(pubDate[1])) : null,
      url: unwrap(link[1]).replace(/^http:\/\//, "https://"),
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
    // 서울시는 하루 발표량이 많아 관련 발표가 하루 만에 3페이지로
    // 밀린다(2026-12-23 실측: 12-22 신혼 이자 지원이 3페이지).
    listUrls: [
      "https://www.seoul.go.kr/news/news_report.do?bbsNo=158&curPage=1",
      "https://www.seoul.go.kr/news/news_report.do?bbsNo=158&curPage=2",
      "https://www.seoul.go.kr/news/news_report.do?bbsNo=158&curPage=3",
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
  {
    // 보건복지부: 출산·혼인·아동수당·신생아·신혼 발표만 좁게 받는다.
    // 의료·요양 등 나머지 복지 발표는 주거 소식에 넣지 않는다.
    id: "korea-mohw",
    source: "정책브리핑 · 보건복지부",
    listUrls: [
      "https://www.korea.kr/briefing/pressReleaseList.do?pageIndex=1&repCode=A00012&period=month",
      "https://www.korea.kr/briefing/pressReleaseList.do?pageIndex=2&repCode=A00012&period=month",
    ],
    allowedHosts: ["www.korea.kr", "korea.kr"],
    parse: parseKorea,
    requiredKeywords: ["출산", "혼인", "아동수당", "신생아", "신혼"],
  },
  {
    // 국세청: 주택 세금 키워드만 좁게 받는다(연말정산·체납 명단 등 제외).
    id: "korea-nts",
    source: "정책브리핑 · 국세청",
    listUrls: [
      "https://www.korea.kr/briefing/pressReleaseList.do?pageIndex=1&repCode=B00004&period=month",
      "https://www.korea.kr/briefing/pressReleaseList.do?pageIndex=2&repCode=B00004&period=month",
    ],
    allowedHosts: ["www.korea.kr", "korea.kr"],
    parse: parseKorea,
    requiredKeywords: [
      "종부세", "종합부동산세", "양도세", "양도소득세", "기준시가",
      "취득세", "재산세", "보유세",
    ],
  },
  {
    // 고용노동부: 육아휴직·출산휴가 등 신혼 가구 소득 축만 좁게.
    // 공공누리 표시는 표본 5건 모두 미부착(2026-12-24)이라 요약은
    // 붙지 않고 제목+링크만 나간다 — 판별이 자동으로 막는다.
    id: "korea-moel",
    source: "정책브리핑 · 고용노동부",
    listUrls: [
      "https://www.korea.kr/briefing/pressReleaseList.do?pageIndex=1&repCode=A00001&period=month",
      "https://www.korea.kr/briefing/pressReleaseList.do?pageIndex=2&repCode=A00001&period=month",
    ],
    allowedHosts: ["www.korea.kr", "korea.kr"],
    parse: parseKorea,
    requiredKeywords: ["육아휴직", "출산휴가", "육아기 근로시간"],
  },
  {
    // 성평등가족부: 신혼·양육 지원만 좁게(가족센터 행사류 제외).
    id: "korea-mogef",
    source: "정책브리핑 · 성평등가족부",
    listUrls: [
      "https://www.korea.kr/briefing/pressReleaseList.do?pageIndex=1&repCode=A00013&period=month",
      "https://www.korea.kr/briefing/pressReleaseList.do?pageIndex=2&repCode=A00013&period=month",
    ],
    allowedHosts: ["www.korea.kr", "korea.kr"],
    parse: parseKorea,
    requiredKeywords: ["신혼", "양육수당", "부모급여", "혼인", "아이돌봄"],
  },
  {
    // 국무조정실: 범부처 부동산·전세사기 대응만. 빈도는 낮지만
    // 본문 텍스트 등록률이 높아 요약이 붙는 출처다(2026-12-24 실측).
    id: "korea-opm",
    source: "정책브리핑 · 국무조정실",
    listUrls: [
      "https://www.korea.kr/briefing/pressReleaseList.do?pageIndex=1&repCode=A00004&period=month",
      "https://www.korea.kr/briefing/pressReleaseList.do?pageIndex=2&repCode=A00004&period=month",
    ],
    allowedHosts: ["www.korea.kr", "korea.kr"],
    parse: parseKorea,
    requiredKeywords: ["부동산", "전세사기", "주택시장"],
  },
  {
    // SH공사 공고 RSS: 미리내집·장기전세 등 서울 모집공고 직결.
    // 입찰·개찰·당첨/입주대상자 발표·경쟁률·선정 결과류는 뺀다.
    id: "sh",
    source: "SH공사",
    listUrls: [
      "https://www.i-sh.co.kr/main/lay2/program/S1T294C295/www/rss/rssNoticeWrite.do",
    ],
    allowedHosts: ["www.i-sh.co.kr", "i-sh.co.kr"],
    parse: parseShRss,
    excludeKeywords: [
      "입찰", "개찰", "당첨", "입주대상자 발표", "경쟁률", "수의계약",
      "선정 결과", "선정결과", "심사결과", "보상계획", "안전점검", "용역",
    ],
    encoding: "euc-kr",
    accept: "application/rss+xml, application/xml, text/xml",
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

interface SourceFetchResult {
  items: PolicyNewsItem[];
  /** 필터 전 파싱 건수. 0이면 목록 구조가 바뀐 것으로 본다. */
  parsedCount: number;
}

async function fetchSourcePage(
  def: SourceDef,
  listUrl: string,
  today: string,
): Promise<SourceFetchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(listUrl, {
      signal: controller.signal,
      headers: {
        accept: def.accept ?? "text/html",
        "user-agent": "home-guide-policy-news/1.0 (+https://home-guide-b6q.pages.dev)",
      },
    });
    if (!res.ok) throw new Error(`${def.id} ${res.status}`);
    const html = def.encoding
      ? new TextDecoder(def.encoding).decode(await res.arrayBuffer())
      : await res.text();
    const parsed = def.parse(html);
    const items: PolicyNewsItem[] = [];
    for (const raw of parsed) {
      if (
        def.requiredKeywords &&
        !titleMatchesAny(raw.title, def.requiredKeywords)
      ) {
        continue;
      }
      if (
        def.excludeKeywords &&
        titleMatchesAny(raw.title, def.excludeKeywords)
      ) {
        continue;
      }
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
    return { items, parsedCount: parsed.length };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSource(
  def: SourceDef,
  today: string,
): Promise<SourceFetchResult> {
  // 목록 1~2페이지. 한 페이지가 실패해도 다른 페이지로 버틴다.
  const settled = await Promise.allSettled(
    def.listUrls.map((url) => fetchSourcePage(def, url, today)),
  );
  const ok = settled.filter(
    (s): s is PromiseFulfilledResult<SourceFetchResult> =>
      s.status === "fulfilled",
  );
  if (ok.length === 0) throw new Error(`${def.id} all pages failed`);
  return {
    items: ok.flatMap((s) => s.value.items),
    parsedCount: ok.reduce((sum, s) => sum + s.value.parsedCount, 0),
  };
}

/**
 * 정책브리핑 건별 공공누리 제1유형 표시 판별(블록 ①, 2026-12-24).
 * 최종 목록에 오른 정책브리핑 건만 상세(m.korea.kr — 본문 텍스트와
 * 공공누리 블록이 함께 있는 공식 모바일 상세)를 읽어 표시 유무를
 * 붙인다. 판별 실패·시간 초과는 undefined로 남겨 요약 후보에서 뺀다.
 * 목록 조회 자체를 막지 않는다(실패해도 제목+링크는 그대로).
 */
async function markKoglType1(items: PolicyNewsItem[]): Promise<void> {
  const targets = items.filter((item) =>
    /^https:\/\/www\.korea\.kr\/briefing\/pressReleaseView\.do\?newsId=\d+$/.test(
      item.url,
    ),
  );
  await Promise.allSettled(
    targets.map(async (item) => {
      const newsId = item.url.match(/newsId=(\d+)/)?.[1];
      if (!newsId) return;
      const controller = new AbortController();
      // 상세+첨부까지 읽으므로 목록보다 길게 잡는다. 60분 캐시 뒤라
      // 조회 1회에만 비용이 들고, 실패해도 제목+링크는 그대로다.
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        const res = await fetch(
          `https://m.korea.kr/briefing/pressReleaseView.do?newsId=${newsId}`,
          {
            signal: controller.signal,
            headers: {
              accept: "text/html",
              "user-agent":
                "home-guide-policy-news/1.0 (+https://home-guide-b6q.pages.dev)",
            },
          },
        );
        if (!res.ok) return;
        const html = await res.text();
        item.koglType1 = detectKoglType1(html);
        // 요약은 공공누리 1유형 확인 건만. 본문 텍스트가 있으면 그걸,
        // 없으면(대부분의 부처) 첨부 HWPX 본문 XML을 읽는다. 둘 다
        // 실패하면 요약 없이 제목+링크만 남는다.
        if (item.koglType1) {
          let made = summarizePressBody(
            extractPressParagraphs(html),
            item.title,
          );
          if (!made) {
            const hwpxUrl = findHwpxAttachmentUrl(html);
            if (hwpxUrl) {
              const fileRes = await fetch(hwpxUrl, {
                signal: controller.signal,
                headers: {
                  "user-agent":
                    "home-guide-policy-news/1.0 (+https://home-guide-b6q.pages.dev)",
                },
              });
              if (fileRes.ok) {
                const buffer = await fileRes.arrayBuffer();
                if (buffer.byteLength <= 4_000_000) {
                  made = summarizePressBody(
                    await extractHwpxParagraphs(buffer),
                    item.title,
                  );
                }
              }
            }
          }
          if (made) {
            item.summary = made.summary;
            if (made.keyNumbers.length > 0) {
              item.keyNumbers = made.keyNumbers;
            }
          }
        }
      } catch {
        // 판별 불가 — undefined 유지(요약 없음이 기본값이다).
      } finally {
        clearTimeout(timer);
      }
    }),
  );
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
    const hit = await cache.match("https://policy-news-cache.internal/v6");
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
      "https://policy-news-cache.internal/v6",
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
  // 조회 실패뿐 아니라 "응답은 왔는데 파싱 0건"도 부분 실패다 — 목록
  // 구조가 바뀌어 파서가 깨진 상태를 "뉴스 없음"으로 숨기지 않는다.
  // (관련 제목이 없어 필터에서 0건이 되는 건 정상이라 parsedCount로 가른다.)
  const unavailableSources = POLICY_NEWS_SOURCES.filter((_, i) => {
    const s = settled[i];
    return s.status === "rejected" || s.value.parsedCount === 0;
  }).map((def) => def.source);
  const okSources = POLICY_NEWS_SOURCES.length - unavailableSources.length;
  const items = sortPolicyNews(
    dedupePolicyNews(
      settled.flatMap((s) =>
        s.status === "fulfilled" ? s.value.items : [],
      ),
    ),
    today,
  ).slice(0, MAX_ITEMS);
  await markKoglType1(items);

  if (okSources === 0) {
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
      unavailableSources,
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
    partial: unavailableSources.length > 0,
    unavailableSources:
      unavailableSources.length > 0 ? unavailableSources : undefined,
    note:
      unavailableSources.length > 0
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
