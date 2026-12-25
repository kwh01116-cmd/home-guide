/**
 * 부동산 정책·금융 뉴스 테스트 — 분야 분류·등급 판정·영향 대상·방향
 * 미표기·자극어/동정 제외·날짜 파싱·A/B 중복 대표·필터·서버 파서.
 * 네트워크 없음(fetch 스텁). 실행: npm test
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  audiencesForSituation,
  audiencesForTitle,
  classifyTitle,
  dedupePolicyNews,
  detectKoglType1,
  extractPressParagraphs,
  summarizePressBody,
  directionForTitle,
  fieldsForTitle,
  filterPolicyNews,
  gradeForTitle,
  effectiveGradeRank,
  groupPolicyNewsByDate,
  newCoreItems,
  sortPolicyNews,
  isPolicyNewsTitle,
  normalizeUrlKey,
  parsePolicyDate,
  titleDedupKey,
} from "../src/policyNews.ts";
import { handlePolicyNews } from "../functions/_lib/policyNews.ts";
import {
  selectShorttentsPool,
  SHORTENTS_POOL_SIZE,
} from "../src/policyNewsPool.ts";

test("분야 분류: 중복 분야 허용, 사전 밖 제목은 게시 불가", () => {
  assert.deepEqual(
    fieldsForTitle("신생아 특례 디딤돌 대출 소득기준 완화"),
    ["대출·금리"],
  );
  assert.ok(fieldsForTitle("전세자금대출 금리 조정").includes("대출·금리"));
  assert.ok(fieldsForTitle("전세자금대출 금리 조정").includes("전월세"));
  assert.ok(fieldsForTitle("서울 투기과열지구 지정").includes("규제지역"));
  assert.ok(fieldsForTitle("주간 아파트가격동향 발표").includes("시장·가격지표"));
  assert.equal(isPolicyNewsTitle("국토교통부 장관, 현장 방문"), false);
});

test("등급 판정: 핵심/주요/참고와 근거 키워드", () => {
  assert.equal(gradeForTitle("한국은행 기준금리 인상 결정").grade, "핵심");
  assert.ok(
    gradeForTitle("한국은행 기준금리 인상 결정").reasons.includes("기준금리"),
  );
  assert.equal(gradeForTitle("토지거래허가구역 연장 고시").grade, "핵심");
  assert.equal(gradeForTitle("공공분양 공급계획 발표").grade, "주요");
  assert.equal(gradeForTitle("주간 아파트가격동향").grade, "참고");
});

test("영향 대상 태그", () => {
  assert.deepEqual(audiencesForTitle("신혼부부 청약 특별공급 확대"), [
    "신혼",
    "매수 예정자",
  ]);
  assert.ok(audiencesForTitle("청년안심주택 입주자모집").includes("청년"));
  assert.ok(audiencesForTitle("전세 반환보증 가입 확대").includes("전세 세입자"));
});

test("방향: 명백할 때만, 양쪽 신호면 미표기", () => {
  assert.equal(directionForTitle("보금자리론 금리 동결"), "중립");
  assert.equal(directionForTitle("DSR 규제 강화 방안"), "강화");
  assert.equal(directionForTitle("신혼특공 소득기준 완화"), "완화");
  assert.equal(directionForTitle("금리 인상과 대출한도 완화 동시 발표"), null);
  assert.equal(directionForTitle("주간 아파트가격동향"), null);
});

test("자극어·동정 제외", () => {
  assert.equal(isPolicyNewsTitle("충격! 집값 폭등, 지금 사야 한다"), false);
  assert.equal(isPolicyNewsTitle("[차관동정] 청약 현장 방문"), false);
  assert.equal(isPolicyNewsTitle("청약제도 개선 방안 발표"), true);
});

test("날짜 파싱: 형식별 변환, 비실재·실패는 null", () => {
  assert.equal(parsePolicyDate("2026-12-21"), "2026-12-21");
  assert.equal(parsePolicyDate("2026.12.21."), "2026-12-21");
  assert.equal(parsePolicyDate("2026/12/21"), "2026-12-21");
  assert.equal(parsePolicyDate("2026-02-30"), null);
  assert.equal(parsePolicyDate("날짜 없음"), null);
  assert.equal(parsePolicyDate(null), null);
});

const item = (over) => ({
  title: "신생아 특례 디딤돌 소득기준 완화",
  source: "국토교통부",
  sourceId: "korea-molit",
  trust: "A",
  publishedAt: "2026-12-21",
  url: "https://www.korea.kr/briefing/pressReleaseView.do?newsId=1",
  ...classifyTitle("신생아 특례 디딤돌 소득기준 완화"),
  ...over,
});

test("중복: URL 정규화 1차 + 날짜·제목 토큰 2차", () => {
  assert.equal(
    normalizeUrlKey("https://www.fsc.go.kr/no010101/1?utm_source=x&curPage=2"),
    "https://www.fsc.go.kr/no010101/1",
  );
  assert.equal(
    titleDedupKey("2026-12-21", "[보도자료] 신생아 특례 디딤돌 소득기준 완화"),
    titleDedupKey("2026-12-21", "신생아 특례 디딤돌 소득기준 완화"),
  );
  const dup = dedupePolicyNews([item({}), item({})]);
  assert.equal(dup.length, 1);
});

test("A/B 중복: A 대표 + B 출처 병기, B 단독은 게시 금지", () => {
  const merged = dedupePolicyNews([
    item({ source: "연합뉴스", sourceId: "yna", trust: "B", url: "https://www.yna.co.kr/view/1" }),
    item({}),
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].trust, "A");
  assert.deepEqual(merged[0].alsoFrom, ["연합뉴스"]);
  const bOnly = dedupePolicyNews([
    item({ source: "연합뉴스", sourceId: "yna", trust: "B" }),
  ]);
  assert.equal(bOnly.length, 0);
});

test("필터: 기본 핵심+주요·공식만, 분야 칩", () => {
  const items = [
    item({}),
    item({
      title: "주간 아파트가격동향",
      url: "https://www.reb.or.kr/x",
      ...classifyTitle("주간 아파트가격동향"),
    }),
  ];
  assert.equal(
    filterPolicyNews(items, {
      field: "전체",
      grades: ["핵심", "주요"],
      officialOnly: true,
    }).length,
    1,
  );
  assert.equal(
    filterPolicyNews(items, {
      field: "시장·가격지표",
      grades: ["핵심", "주요", "참고"],
      officialOnly: true,
    }).length,
    1,
  );
});

test("서버 핸들러: 부분 실패·파싱 0건 partial·신규 출처 게이트", async () => {
  const originalFetch = globalThis.fetch;
  const koreaPage = (title, date, id) =>
    `<a href="/briefing/pressReleaseView.do?newsId=${id}"><span class="text"><strong>${title}</strong></span>` +
    `<span class="source"><span>${date}</span><span>부처</span></span></a>`;
  // SH RSS 실응답 모양(EUC-KR 바이트). 모집공고 1건만 남고 당첨자 발표·
  // 입찰공고는 걸러져야 한다. 본문(content:encoded)은 읽지 않는다.
  const shRssBytes = Buffer.from(
    "PD94bWwgdmVyc2lvbj0iMS4wIiBlbmNvZGluZz0iRVVDLUtSIj8+Cjxyc3MgdmVyc2lvbj0iMi4wIj48Y2hhbm5lbD48dGl0bGU+sPiw7SC51yCw+MH2PC90aXRsZT4KPGl0ZW0+PHRpdGxlPjIwMjaz4iAzwvcgx+C6ucHWxcMgwNTB1sDaILjwwf2w+LDtPC90aXRsZT48bGluaz5odHRwOi8vd3d3Lmktc2guY28ua3IvbWFpbi9sYXkyL3Byb2dyYW0vUzFUMjk0QzI5NS93d3cvYnJkL21fMjQxL3ZpZXcuZG8/c2VxPTMxNTMxNjwvbGluaz48cHViRGF0ZT5UdWUsIDIyIERlYyAyMDI2IDAwOjM1OjQzIEdNVDwvcHViRGF0ZT48Y29udGVudDplbmNvZGVkPrq7ua7AuiDA0MH2IL7KtMK02TwvY29udGVudDplbmNvZGVkPjwvaXRlbT4KPGl0ZW0+PHRpdGxlPjIwMjWz4iAzwvcgw7uz4r7IvcnB1sXDIL+5uvE2wvcgtOfDt8DaILnfx6U8L3RpdGxlPjxsaW5rPmh0dHA6Ly93d3cuaS1zaC5jby5rci9tYWluL2xheTIvcHJvZ3JhbS9TMVQyOTRDMjk1L3d3dy9icmQvbV8yNDEvdmlldy5kbz9zZXE9MzE1MTU3PC9saW5rPjxwdWJEYXRlPkZyaSwgMTggRGVjIDIwMjYgMDc6Mjk6NDUgR01UPC9wdWJEYXRlPjxjb250ZW50OmVuY29kZWQ+uru5rjwvY29udGVudDplbmNvZGVkPjwvaXRlbT4KPGl0ZW0+PHRpdGxlPsDTtOu787ChIMDUwvuw+LDtPC90aXRsZT48bGluaz5odHRwOi8vd3d3Lmktc2guY28ua3IvbWFpbi9sYXkyL3Byb2dyYW0vUzFUMjk0QzI5NS93d3cvYnJkL21fMjQxL3ZpZXcuZG8/c2VxPTE8L2xpbms+PHB1YkRhdGU+RnJpLCAxOCBEZWMgMjAyNiAwNzoyOTo0NSBHTVQ8L3B1YkRhdGU+PGNvbnRlbnQ6ZW5jb2RlZD66u7muPC9jb250ZW50OmVuY29kZWQ+PC9pdGVtPgo8L2NoYW5uZWw+PC9yc3M+",
    "base64",
  );
  const fixtures = (seoulHtml) => async (url) => {
    const u = String(url);
    if (u.includes("i-sh.co.kr")) {
      return new Response(shRssBytes, { status: 200 });
    }
    if (u.includes("repCode=A00006")) {
      return new Response(
        koreaPage("인천 제물포역 공공주택 3,497호 첫 삽", "2026-12-23", 101),
        { status: 200 },
      );
    }
    if (u.includes("repCode=A00012")) {
      return new Response(
        koreaPage("출산지원금 확대, 신혼부부 지원 강화", "2026-12-23", 102) +
          koreaPage("의료급여 수급자 일상 복귀 우수사례 선정", "2026-12-23", 103),
        { status: 200 },
      );
    }
    if (u.includes("repCode=B00004")) {
      return new Response(
        koreaPage("2026년 종합부동산세, 12월 15일까지 납부하세요", "2026-12-23", 104) +
          koreaPage("연말정산 꼼꼼하게 챙겨서 혜택으로 돌려받으세요", "2026-12-23", 105),
        { status: 200 },
      );
    }
    if (u.includes("repCode=A00001")) {
      return new Response(
        koreaPage("육아휴직 급여 상한 인상 방안", "2026-12-23", 106) +
          koreaPage("중대재해 사고백서 발간", "2026-12-23", 107),
        { status: 200 },
      );
    }
    if (u.includes("repCode=A00013")) {
      return new Response(
        koreaPage("신혼부부 양육수당 확대 방안", "2026-12-23", 108),
        { status: 200 },
      );
    }
    if (u.includes("repCode=A00004")) {
      return new Response(
        koreaPage("부동산 불법행위 대응협의회 개최", "2026-12-23", 109),
        { status: 200 },
      );
    }
    if (u.includes("m.korea.kr")) {
      // 상세: 공공누리 미부착 응답(요약 없음이 정상 경로)
      return new Response("<div>공공누리가 부착되지 않은 자료</div>", {
        status: 200,
      });
    }
    if (u.includes("fsc.go.kr")) {
      return new Response(
        '<a href="/no010101/88433?curPage=" title="가계대출 DSR 규제 강화 방안">x</a>' +
          '<div class="day">2026-12-21</div>',
        { status: 200 },
      );
    }
    if (u.includes("mofe.go.kr")) {
      return new Response(
        `<a href="javascript:fn_egov_select('MOSF_1');">세제개편 방안 발표</a>` +
          '<span class="date">2026-12-23</span>',
        { status: 200 },
      );
    }
    if (u.includes("seoul.go.kr")) {
      return new Response(seoulHtml, { status: 200 });
    }
    if (u.includes("reb.or.kr")) {
      return new Response(
        '<td><a data-id="123" class="nttInfoBtn">주간 아파트가격동향</a></td><td>2026-12-23</td>',
        { status: 200 },
      );
    }
    if (u.includes("bok.or.kr")) {
      return new Response(
        '<li class="bbsRowCls"><span class="date">2026.12.23</span>' +
          '<a href="/portal/bbs/P0000559/view.do?nttId=123" class="title">기준금리 동결 결정</a></li>',
        { status: 200 },
      );
    }
    if (u.includes("hf.go.kr")) {
      return new Response(
        '<a href="?mode=view&amp;articleNo=123&amp;article.offset=0&amp;articleLimit=10">' +
          "<span>12월 보금자리론 금리 동결</span></a><span>2026-12-23</span>",
        { status: 200 },
      );
    }
    throw new Error(`unexpected url ${u}`);
  };
  try {
    // 1) 금융위만 성공, 나머지 조회 실패 → partial
    globalThis.fetch = async (url) => {
      if (String(url).includes("fsc.go.kr")) {
        return new Response(
          '<a href="/no010101/88433?curPage=" title="가계대출 DSR 규제 강화 방안">x</a>' +
            '<div class="day">2026-12-21</div>',
          { status: 200 },
        );
      }
      throw new Error("down");
    };
    const res = await handlePolicyNews();
    const body = await res.json();
    assert.equal(body.status, "ok");
    assert.equal(body.partial, true);
    assert.equal(body.items.length, 1);
    assert.equal(body.items[0].grade, "핵심");
    assert.equal(body.items[0].url, "https://www.fsc.go.kr/no010101/88433");

    // 2) 전부 실패 → error (부분 실패 결과는 캐시하지 않으므로 재조회)
    globalThis.fetch = async () => {
      throw new Error("down");
    };
    const res2 = await handlePolicyNews();
    const body2 = await res2.json();
    assert.equal(body2.status, "error");
    assert.deepEqual(body2.items, []);

    // 3) 서울시 응답은 왔지만 파싱 0건(목록 구조 변경 가정) → partial로
    //    표시하고, 신규 출처(복지부·국세청·SH)는 게이트대로 걸러진다.
    globalThis.fetch = fixtures("<html><body>구조가 바뀐 목록</body></html>");
    const res3 = await handlePolicyNews();
    const body3 = await res3.json();
    assert.equal(body3.status, "ok");
    assert.equal(body3.partial, true);
    assert.deepEqual(body3.unavailableSources, ["서울시"]);
    const titles3 = body3.items.map((i) => i.title);
    assert.ok(titles3.some((t) => t.includes("공공주택")), "국토부 공공주택 포함");
    assert.ok(titles3.some((t) => t.includes("출산지원금")), "복지부 출산 포함");
    assert.ok(!titles3.some((t) => t.includes("의료급여")), "복지부 비관련 제외");
    assert.ok(titles3.some((t) => t.includes("종합부동산세")), "국세청 종부세 포함");
    assert.ok(!titles3.some((t) => t.includes("연말정산")), "국세청 비주택 제외");
    assert.ok(titles3.some((t) => t.includes("육아휴직")), "고용부 육아휴직 포함");
    assert.ok(!titles3.some((t) => t.includes("중대재해")), "고용부 비관련 제외");
    assert.ok(titles3.some((t) => t.includes("양육수당")), "성평등부 양육 포함");
    assert.ok(titles3.some((t) => t.includes("부동산 불법행위")), "국무조정실 포함");
    const shItems = body3.items.filter((i) => i.sourceId === "sh");
    assert.equal(shItems.length, 1, "SH 모집공고만 남음");
    assert.equal(shItems[0].grade, "주요");
    assert.equal(shItems[0].publishedAt, "2026-12-22");
    assert.ok(shItems[0].url.startsWith("https://www.i-sh.co.kr/"));
    assert.ok(!titles3.some((t) => t.includes("당첨자")), "SH 당첨발표 제외");
    assert.ok(!titles3.some((t) => t.includes("입찰")), "SH 입찰 제외");
    // 동결 강등이 서버 분류에도 적용된다
    assert.equal(
      body3.items.find((i) => i.title.includes("보금자리론 금리 동결")).grade,
      "주요",
    );
    assert.equal(
      body3.items.find((i) => i.title.includes("기준금리 동결")).grade,
      "주요",
    );

    // 4) 전 출처 파싱 성공 → partial 아님. 서울시 신혼 이자 지원 승격 확인.
    globalThis.fetch = fixtures(
      `<a href="javascript:fnTbbsView('777');">신혼부부 6만4천 가구 보증금 이자 지원</a>` +
        "<td>2026-12-23</td>",
    );
    const res4 = await handlePolicyNews();
    const body4 = await res4.json();
    assert.equal(body4.status, "ok");
    assert.equal(body4.partial, false);
    assert.equal(body4.unavailableSources, undefined);
    assert.equal(
      body4.items.find((i) => i.title.includes("이자 지원")).grade,
      "주요",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("내 상황 필터: 상황→대상 태그, 제목 대상 없는 발표는 걸러짐", () => {
  assert.deepEqual(audiencesForSituation("newlywed-buy"), [
    "신혼", "무주택", "매수 예정자",
  ]);
  assert.deepEqual(audiencesForSituation("jeonse"), ["전세 세입자", "무주택"]);
  assert.deepEqual(audiencesForSituation(undefined), []);
  const mk = (title, audiences) => ({
    title, source: "금융위원회", sourceId: "fsc", trust: "A",
    publishedAt: "2026-12-21", url: `https://example.com/${title}`,
    fields: ["대출·금리"], grade: "핵심", gradeReasons: [], audiences,
    direction: null,
  });
  const items = [
    mk("신혼 특례 확대", ["신혼"]),
    mk("DSR 규제 강화", []),
  ];
  const mine = filterPolicyNews(items, {
    field: "전체", grades: ["핵심"], officialOnly: true,
    audiences: audiencesForSituation("newlywed-buy"),
  });
  assert.deepEqual(mine.map((i) => i.title), ["신혼 특례 확대"]);
});

test("날짜 그룹핑: 오늘/이번 주(7일)/이전, 날짜 미확인은 이전 뒤", () => {
  const mk = (publishedAt) => ({
    title: publishedAt ?? "미확인", source: "서울시", sourceId: "seoul",
    trust: "A", publishedAt, url: `https://example.com/${publishedAt}`,
    fields: ["정책"], grade: "주요", gradeReasons: [], audiences: [],
    direction: null,
  });
  const groups = groupPolicyNewsByDate(
    [mk("2026-12-21"), mk("2026-12-15"), mk("2026-12-01"), mk(null)],
    "2026-12-21",
  );
  assert.deepEqual(groups.map((g) => g.label), ["오늘", "이번 주", "이전"]);
  assert.equal(groups[2].items.length, 2);
  assert.equal(groups[2].items[1].publishedAt, null);
  assert.deepEqual(groupPolicyNewsByDate([], "2026-12-21"), []);
});

test("새 핵심 판정: 본 적 없는 핵심만, 주요·참고는 점 대상 아님", () => {
  const mk = (grade, url) => ({
    title: url, source: "한국은행", sourceId: "bok", trust: "A",
    publishedAt: "2026-12-21", url, fields: ["대출·금리"], grade,
    gradeReasons: [], audiences: [], direction: null,
  });
  const items = [
    mk("핵심", "https://example.com/a?utm_source=x"),
    mk("핵심", "https://example.com/b"),
    mk("주요", "https://example.com/c"),
  ];
  // 첫 방문(기록 없음): 핵심 전부 새 소식
  assert.equal(newCoreItems(items, []).length, 2);
  // a를 본 뒤: 추적 파라미터 차이와 무관하게 b만 남는다
  assert.deepEqual(
    newCoreItems(items, ["https://example.com/a"]).map((i) => i.url),
    ["https://example.com/b"],
  );
});

test("숏텐츠 순환 풀: 핵심+주요+참고 최신으로 6건 채움", () => {
  const mk = (grade, publishedAt, url) => ({
    title: url, source: "서울시", sourceId: "seoul", trust: "A",
    publishedAt, url, fields: ["정책"], grade, gradeReasons: [],
    audiences: [], direction: null,
  });
  // 라이브 실데이터 모양(2026-12-23): 핵심 3 · 주요 1 · 참고 7
  const items = [
    mk("참고", "2026-12-10", "https://example.com/ref-old"),
    mk("핵심", "2026-12-02", "https://example.com/core-2"),
    mk("참고", "2026-12-22", "https://example.com/ref-1"),
    mk("주요", "2026-12-22", "https://example.com/major-1"),
    mk("핵심", "2026-12-18", "https://example.com/core-1"),
    mk("참고", "2026-12-21", "https://example.com/ref-2"),
    mk("핵심", "2026-11-02", "https://example.com/core-3"),
    mk("참고", "2026-12-20", "https://example.com/ref-3"),
  ];
  const pool = selectShorttentsPool(items, SHORTENTS_POOL_SIZE, "2026-12-23");
  assert.equal(pool.length, SHORTENTS_POOL_SIZE);
  assert.deepEqual(
    pool.map((i) => i.url),
    [
      "https://example.com/core-1", // 5일 전 핵심은 핵심급 유지
      "https://example.com/major-1", // 주요 최신
      "https://example.com/core-2", // 21일 전 핵심은 주요급으로 감쇠
      "https://example.com/ref-1", // 참고 최신부터 채움
      "https://example.com/ref-2",
      "https://example.com/ref-3",
      // core-3(51일 전 핵심)은 참고급으로 내려가 풀에서 빠진다 —
      // 2026-12-23 실측 "11월 보금자리론 금리 인상 풀 고정" 해소.
    ],
  );
  // 입력 순서는 바꾸지 않는다(순수 함수)
  assert.equal(items[0].url, "https://example.com/ref-old");
});

test("숏텐츠 순환 풀: 핵심·주요만으로 차면 참고 제외, 부족하면 있는 만큼", () => {
  const mk = (grade, publishedAt, url) => ({
    title: url, source: "서울시", sourceId: "seoul", trust: "A",
    publishedAt, url, fields: ["정책"], grade, gradeReasons: [],
    audiences: [], direction: null,
  });
  const many = [
    ...Array.from({ length: 5 }, (_, i) =>
      mk("핵심", `2026-12-${20 - i}`, `https://example.com/c${i}`)),
    mk("주요", "2026-12-22", "https://example.com/m0"),
    mk("주요", "2026-12-21", "https://example.com/m1"),
    mk("참고", "2026-12-22", "https://example.com/r0"),
  ];
  const pool = selectShorttentsPool(many, SHORTENTS_POOL_SIZE, "2026-12-23");
  assert.equal(pool.length, 6);
  assert.ok(pool.every((i) => i.grade !== "참고"));
  // 6건 미만이면 있는 만큼만, 빈 입력은 빈 풀
  assert.equal(selectShorttentsPool(many.slice(0, 2), SHORTENTS_POOL_SIZE, "2026-12-23").length, 2);
  assert.deepEqual(selectShorttentsPool([], SHORTENTS_POOL_SIZE, "2026-12-23"), []);
  // 날짜 미확인은 같은 등급 맨 뒤, 같은 URL 중복은 한 번만
  const undated = selectShorttentsPool(
    [
      mk("핵심", null, "https://example.com/undated"),
      mk("핵심", "2026-12-01", "https://example.com/dated"),
      mk("핵심", "2026-12-01", "https://example.com/dated"),
    ],
    SHORTENTS_POOL_SIZE,
    "2026-12-23",
  );
  assert.deepEqual(
    undated.map((i) => i.url),
    ["https://example.com/dated", "https://example.com/undated"],
  );
});

test("띄어쓰기 정규화: 제도개선=제도 개선, 입주자 모집공고=입주자모집", () => {
  assert.ok(fieldsForTitle("청약제도개선 방안 발표").includes("정책"));
  assert.ok(fieldsForTitle("행복주택 입주자 모집공고").includes("청약·공급"));
  assert.equal(gradeForTitle("행복주택 입주자 모집공고").grade, "주요");
  assert.ok(fieldsForTitle("신혼부부 보증금 이자지원 확대").includes("대출·금리"));
});

test("실측 누락 키워드: 공공주택·이자 지원·기준시가·출산/혼인/아동수당", () => {
  // 2026-12-23 누락: 국토부 공공주택 첫삽 발표
  assert.equal(isPolicyNewsTitle("인천 제물포역 주택 3,497호 공공주택 첫 삽"), true);
  assert.ok(fieldsForTitle("오피스텔 기준시가 사전열람").includes("세금"));
  assert.ok(fieldsForTitle("출산지원금 확대 방안").includes("정책"));
  assert.ok(fieldsForTitle("혼인신고 부부 지원").includes("정책"));
  assert.ok(audiencesForTitle("혼인신고 부부 지원").includes("신혼"));
  // 아동 단독은 끌어오지 않는다(학대·안전 발표 오염 방지)
  assert.equal(isPolicyNewsTitle("아동 안전 실태조사 결과 발표"), false);
});

test("등급 오판 3건 고정 (2026-12-23 실측)", () => {
  // 1) 서울시 신혼 이자 지원: 참고 → 주요 (대상+지원 승격)
  assert.equal(
    gradeForTitle("신혼부부 6만4천 가구 4,420억원 보증금 이자 지원").grade,
    "주요",
  );
  // 2) 변화 없는 월례 금리 동결: 핵심 → 주요 (동결 강등)
  assert.equal(gradeForTitle("12월 보금자리론 금리 동결").grade, "주요");
  assert.equal(gradeForTitle("한국은행 기준금리 동결 결정").grade, "주요");
  assert.equal(gradeForTitle("보금자리론 금리 현행 유지").grade, "주요");
  // 변화 발표는 핵심 유지
  assert.equal(gradeForTitle("11월 보금자리론 금리 인상").grade, "핵심");
  assert.equal(gradeForTitle("한국은행 기준금리 인상 결정").grade, "핵심");
  // 대상 없는 지원·확대는 승격하지 않는다
  assert.equal(gradeForTitle("지역사회 서비스 지원 확대").grade, "참고");
});

test("신선도 감쇠: 유효 등급 순위와 정렬·새 핵심 점", () => {
  const today = "2026-12-23";
  assert.equal(effectiveGradeRank({ grade: "핵심", publishedAt: "2026-12-20" }, today), 0);
  assert.equal(effectiveGradeRank({ grade: "핵심", publishedAt: "2026-12-02" }, today), 1);
  // 51일 전 핵심은 참고급
  assert.equal(effectiveGradeRank({ grade: "핵심", publishedAt: "2026-11-02" }, today), 2);
  assert.equal(effectiveGradeRank({ grade: "주요", publishedAt: "2026-11-02" }, today), 2);
  assert.equal(effectiveGradeRank({ grade: "핵심", publishedAt: null }, today), 2);
  const mk = (grade, publishedAt, url) => ({
    title: url, source: "서울시", sourceId: "seoul", trust: "A",
    publishedAt, url, fields: ["정책"], grade, gradeReasons: [],
    audiences: [], direction: null,
  });
  const sorted = sortPolicyNews(
    [
      mk("핵심", "2026-11-02", "https://example.com/old-core"),
      mk("참고", "2026-12-22", "https://example.com/fresh-ref"),
      mk("핵심", "2026-12-22", "https://example.com/fresh-core"),
    ],
    today,
  );
  assert.deepEqual(
    sorted.map((i) => i.url),
    [
      "https://example.com/fresh-core",
      "https://example.com/fresh-ref",
      "https://example.com/old-core",
    ],
  );
  // 오래된 핵심은 새 소식 점 대상에서 빠진다
  assert.equal(
    newCoreItems([mk("핵심", "2026-11-02", "https://example.com/old-core")], [], today).length,
    0,
  );
  assert.equal(
    newCoreItems([mk("핵심", "2026-12-22", "https://example.com/fresh-core")], [], today).length,
    1,
  );
});

test("출처 안내 푸터 토글: 기본 접힘·버튼 시맨틱·문구 유지 (2026-12-24)", async () => {
  const { readFileSync } = await import("node:fs");
  const panel = readFileSync(
    new URL("../src/policyNewsPanel.tsx", import.meta.url),
    "utf8",
  );
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  // 기본 접힘 상태로 시작한다.
  assert.match(panel, /function NewsSourceFooter\(\) \{\s*const \[open, setOpen\] = useState\(false\);/);
  // 버튼 시맨틱 + aria-expanded/controls 연결.
  assert.match(panel, /className="news-source-footer-toggle"\s*aria-expanded=\{open\}\s*aria-controls=\{bodyId\}/);
  assert.match(panel, /aria-hidden=\{!open\}/);
  // 제목·설명문 내용 유지.
  assert.ok(panel.includes("출처 안내 · 공식 13곳"));
  assert.ok(panel.includes("공공누리 제1유형(출처표시) 표시가 건별로"));
  assert.ok(panel.includes("원문에서 확인하시기 바랍니다."));
  // 접힌 본문은 화면·보조기기에서 숨고, reduced-motion에서는 모션 없음.
  assert.match(css, /\.news-source-footer-body \{[^}]*grid-template-rows: 0fr;[^}]*visibility: hidden;/);
  assert.match(css, /\.news-source-footer-body\.open \{[^}]*grid-template-rows: 1fr;[^}]*visibility: visible;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.news-source-footer-chevron,/);
});

test("출처 설명 한 군데: 토글에만, 법적 출처표시는 카드에 유지 (2026-12-24)", async () => {
  const { readFileSync } = await import("node:fs");
  const panel = readFileSync(
    new URL("../src/policyNewsPanel.tsx", import.meta.url),
    "utf8",
  );
  // 머리 메타·섹션 머리말·독립 고지 문단에서 출처 문구를 걷어냈다.
  assert.ok(!panel.includes("공식 출처 13곳\n"), "머리 메타에 출처 문구 잔존");
  assert.ok(!panel.includes('sub="청약홈 분양정보'), "공고 머리말 출처 잔존");
  assert.ok(!panel.includes('sub="정부24 공공서비스'), "혜택 머리말 출처 잔존");
  assert.ok(!panel.includes('sub="한국부동산원 전국주택가격동향조사'), "가격 지표 머리말 출처 잔존");
  assert.ok(!panel.includes('sub="유튜브 공식 채널 최신 영상'), "영상 머리말 출처 잔존");
  assert.ok(!panel.includes("news-notice"), "독립 고지 문단 잔존");
  // 종류별 출처 설명은 출처 안내 토글 본문에 모였다.
  for (const label of ["공식 소식", "공고", "혜택", "가격 지표", "영상"]) {
    assert.ok(panel.includes(`<b>${label}</b>`), `토글에 ${label} 출처 설명 없음`);
  }
  assert.ok(panel.includes("청약홈 분양정보를 조회 시점에"));
  assert.ok(panel.includes("정부24 공공서비스에서 신혼·주거 관련"));
  assert.ok(panel.includes("통계청 KOSIS에서 조회해"));
  assert.ok(panel.includes("유튜브 공식 채널의 최신 영상"));
  // 법적 출처표시는 카드에 남는다: 공공누리 요약 줄 + KOSIS 출처 한 줄.
  assert.ok(panel.includes("자체 요약 · 출처 {item.source} (공공누리 제1유형)"));
  assert.ok(panel.includes("출처: 한국부동산원 전국주택가격동향조사 · 통계청 KOSIS"));
});

test("숏텐츠 자동 넘김: 진행 막대 없음, 4초 순환·12초 재개 유지", async () => {
  const { readFileSync } = await import("node:fs");
  const panel = readFileSync(
    new URL("../src/policyNewsPanel.tsx", import.meta.url), "utf8");
  const styles = readFileSync(
    new URL("../src/styles.css", import.meta.url), "utf8");
  // Kim 지시 2026-12-24: 4초 타임라인은 보이지 않게, 자동 넘김은 유지.
  assert.ok(!panel.includes("st-progress"), "진행 막대 DOM이 남아 있다");
  assert.ok(!panel.includes("hb-progress"), "홈 배너 진행 막대가 남아 있다");
  assert.ok(!styles.includes(".st-progress"), "진행 막대 CSS가 남아 있다");
  assert.ok(!styles.includes(".hb-progress"), "홈 배너 진행 막대 CSS가 남아 있다");
  assert.ok(panel.includes("const ROTATE_MS = 4000"), "자동 넘김 주기 변경됨");
  assert.ok(
    panel.includes("const RESUME_AFTER_MS = 12000"), "직접 고른 뒤 재개 시간 변경됨");
  // 홈 배너는 겹친 스택 크로스페이드(높이 점프 방지)로 넘어간다.
  assert.ok(panel.includes("hb-stack"), "홈 배너 스택이 없다");
  assert.ok(styles.includes(".hb-body.on"), "홈 배너 활성 전환 CSS가 없다");
});

test("공공누리 1유형 판별: 마크+문구 둘 다일 때만 true", () => {
  const type1 =
    '<div class="kogl"><img src="/images/common/open_type_01.png" ' +
    'alt="공공누리 공공저작물 자유이용허락 1유형 출처표시">' +
    "<span>이 자료는 <strong>텍스트에 한하여 공공누리 제1유형(출처표시)의 조건</strong>에 따라 이용할 수 있습니다.</span></div>";
  assert.equal(detectKoglType1(type1), true);
  // 제2유형(상업 이용 불가)은 요약 후보가 아니다.
  assert.equal(
    detectKoglType1(
      type1
        .replace("open_type_01", "open_type_02")
        .replace("1유형", "2유형")
        .replace("제1유형", "제2유형"),
    ),
    false,
  );
  // 문구만 있고 마크가 없으면 판별 불가로 본다.
  assert.equal(
    detectKoglType1("<p>텍스트에 한하여 공공누리 제1유형의 조건</p>"),
    false,
  );
  // 마크만 있고 텍스트 한정 문구가 없어도 false.
  assert.equal(
    detectKoglType1('<img src="/images/common/open_type_01.png">'),
    false,
  );
  // 주석 속 문구는 세지 않는다(미부착 안내 주석 실례).
  assert.equal(detectKoglType1(`<!-- ${type1} -->`), false);
  // 표시 없는 일반 상세.
  assert.equal(detectKoglType1("<div>보도자료 본문</div>"), false);
});

test("자체 요약: 핵심 문장 선별·압축·숫자 칩, 원문 그대로 아님", () => {
  const html =
    '<div class="fr-view">' +
    "<p>□ 정부는 신혼부부 전세자금대출 한도를 3억원으로 확대한다.</p>" +
    "<p>신청 기간은 2027년 1월 1일부터 2027년 12월 31일까지이다.</p>" +
    "<p>담당자 문의는 044-201-0000으로 하면 된다.</p>" +
    "<p>이날 회의에서는 여러 안건을 논의했다.</p>" +
    '</div><div class="law_copy_wrap"></div>';
  const paragraphs = extractPressParagraphs(html);
  // 담당자·연락처 문단은 제외된다.
  assert.ok(paragraphs.every((p) => !p.includes("044-")));
  const made = summarizePressBody(paragraphs, "신혼부부 전세자금대출 한도 확대");
  assert.ok(made);
  assert.ok(made.summary.length >= 2 && made.summary.length <= 3);
  assert.ok(made.summary[0].includes("3억원"));
  assert.ok(made.summary[0].endsWith("해요."));
  assert.ok(made.keyNumbers.includes("3억원"));
  // 연도 단독은 핵심 숫자가 아니다.
  assert.ok(!made.keyNumbers.includes("2027년"));
});

test("자체 요약: 본문 없거나 신호 없으면 요약 없음", () => {
  assert.deepEqual(extractPressParagraphs("<div>첨부파일 참고</div>"), []);
  assert.equal(
    summarizePressBody(["이날 회의에서는 여러 안건을 논의했다."], "회의"),
    null,
  );
  assert.equal(summarizePressBody([], "제목"), null);
});

test("HWPX 첨부: 본문 문단 추출·첨부 주소 판별, 깨진 파일은 빈 배열", async () => {
  const { extractHwpxParagraphs, findHwpxAttachmentUrl } = await import(
    "../src/policyNews.ts"
  );
  // 최소 ZIP(store 방식)으로 section0.xml 하나를 만든다.
  const xml =
    "<hs:sec><hp:p><hp:run><hp:t>정부는 신혼부부 대출 한도를 3억원으로 확대한다.</hp:t></hp:run></hp:p>" +
    "<hp:p><hp:run><hp:t>짧음</hp:t></hp:run></hp:p></hs:sec>";
  const name = new TextEncoder().encode("Contents/section0.xml");
  const data = new TextEncoder().encode(xml);
  const local = new DataView(new ArrayBuffer(30));
  local.setUint32(0, 0x04034b50, true);
  local.setUint32(18, data.length, true);
  local.setUint32(22, data.length, true);
  local.setUint16(26, name.length, true);
  const central = new DataView(new ArrayBuffer(46));
  central.setUint32(0, 0x02014b50, true);
  central.setUint32(20, data.length, true);
  central.setUint32(24, data.length, true);
  central.setUint16(28, name.length, true);
  const centralOffset = 30 + name.length + data.length;
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(10, 1, true);
  eocd.setUint32(12, 46 + name.length, true);
  eocd.setUint32(16, centralOffset, true);
  const zip = new Blob([
    local.buffer, name, data, central.buffer, name, eocd.buffer,
  ]);
  const paragraphs = await extractHwpxParagraphs(await zip.arrayBuffer());
  assert.deepEqual(paragraphs, [
    "정부는 신혼부부 대출 한도를 3억원으로 확대한다.",
  ]);
  assert.deepEqual(
    await extractHwpxParagraphs(new ArrayBuffer(10)),
    [],
  );
  const html =
    '<a href="https://www.korea.kr/common/download.do?fileId=123&amp;tblKey=GMN">' +
    '<img alt="한글파일">보도자료.hwpx</a>' +
    '<a href="https://www.korea.kr/common/download.do?fileId=124&amp;tblKey=GMN">보도자료.pdf</a>';
  assert.equal(
    findHwpxAttachmentUrl(html),
    "https://www.korea.kr/common/download.do?fileId=123&tblKey=GMN",
  );
  assert.equal(findHwpxAttachmentUrl("<div>첨부 없음</div>"), null);
});

test("부처 3곳 키워드: 육아휴직·양육·부동산 불법 제목 게시 가능", () => {
  assert.equal(isPolicyNewsTitle("육아휴직 급여 상한 인상 방안 발표"), true);
  assert.equal(isPolicyNewsTitle("부모급여 지급 대상 확대"), true);
  assert.equal(isPolicyNewsTitle("부동산 불법행위 대응협의회 개최"), true);
  assert.equal(isPolicyNewsTitle("주택시장 안정 대책 논의"), true);
  // 좁은 게이트 밖 제목은 여전히 제외
  assert.equal(isPolicyNewsTitle("고용노동부 양성평등위원회 개최"), false);
});

test("마감 임박 공고 선별: closing 먼저, 마감일 순, 최대 3건", async () => {
  const { selectClosingNotices } = await import("../src/policyNews.ts");
  const mk = (status, receiptEnd, name) => ({ status, receiptEnd, name });
  const picked = selectClosingNotices([
    mk("upcoming", "2026-12-28", "예정"),
    mk("open", "2026-12-30", "접수중 늦음"),
    mk("closing", "2026-12-26", "임박 늦음"),
    mk("closing", "2026-12-25", "임박 빠름"),
    mk("closed", "2026-12-20", "종료"),
    mk("open", "2026-12-27", "접수중 빠름"),
  ]);
  assert.deepEqual(
    picked.map((n) => n.name),
    ["임박 빠름", "임박 늦음", "접수중 빠름"],
  );
  assert.deepEqual(selectClosingNotices([]), []);
});

test("정부24 혜택: 행 파싱·신혼/주거 필터·미신청 상태", async () => {
  const { parseGovBenefitRow, filterGovBenefits, handleGovBenefits } =
    await import("../functions/_lib/govBenefits.ts");
  const row = parseGovBenefitRow({
    서비스명: "신혼부부 전세자금대출 이자 지원",
    서비스목적요약: "신혼부부의 주거비 부담을 줄여요",
    지원대상: "혼인 7년 이내 무주택 가구",
    소관기관명: "국토교통부",
    신청기한: "상시신청",
    상세조회URL: "https://www.gov.kr/portal/service/123",
  });
  assert.equal(row.name, "신혼부부 전세자금대출 이자 지원");
  assert.equal(row.url, "https://www.gov.kr/portal/service/123");
  assert.equal(parseGovBenefitRow({}), null);
  // 실제 상세조회URL은 http로 온다 — https로 올려 받아야 링크가 뜬다.
  const httpRow = parseGovBenefitRow({
    서비스명: "주택금융공사 월세자금보증",
    소관기관명: "한국주택금융공사",
    상세조회URL: "http://www.gov.kr/portal/rcvfvrSvc/dtlEx/123456789012",
  });
  assert.equal(
    httpRow.url,
    "https://www.gov.kr/portal/rcvfvrSvc/dtlEx/123456789012",
  );
  // gov.kr 밖 주소·빈 주소는 링크 없이 둔다(지어내지 않음).
  assert.equal(
    parseGovBenefitRow({
      서비스명: "신혼부부 지원",
      상세조회URL: "https://example.com/portal/rcvfvrSvc/dtlEx/1",
    }).url,
    null,
  );
  assert.equal(
    parseGovBenefitRow({ 서비스명: "신혼부부 지원", 상세조회URL: "" }).url,
    null,
  );
  // 상세조회URL이 비어 있으면 온라인신청사이트URL(공식 도메인)을 쓴다.
  assert.equal(
    parseGovBenefitRow({
      서비스명: "버팀목전세자금대출",
      상세조회URL: "-",
      온라인신청사이트URL: "https://enhuf.molit.go.kr/",
    }).url,
    "https://enhuf.molit.go.kr/",
  );
  // 키워드 겹침(기존주택 전세임대주택)이 신혼 항목을 밀어내지 않는다.
  const stacked = filterGovBenefits([
    { ...row, name: "기존주택 전세임대주택 지원사업" },
    { ...row, name: "부도 임대주택 퇴거자 전세자금 융자" },
    row,
  ]);
  assert.deepEqual(
    stacked.map((item) => item.name),
    ["신혼부부 전세자금대출 이자 지원", "기존주택 전세임대주택 지원사업"],
  );
  const filtered = filterGovBenefits([
    row,
    { ...row, name: "농업인 영농자금 지원", summary: "영농 자금" },
  ]);
  assert.equal(filtered.length, 1);
  // 2026-12-24 라이브 실측 오탐 3건은 전부 탈락해야 한다.
  const liveNoise = filterGovBenefits([
    {
      name: "귀어 창업 및 주택구입 지원(융자)",
      summary: "귀어업 지원자에 창업 및 주택구입 자금 지원",
      target: "",
      agency: "해양수산부",
      deadline: "",
      url: null,
    },
    {
      name: "유해생물 구제(쏙)",
      summary: "쏙 구제에 필요한 장비 임대 등",
      target: "",
      agency: "해양수산부",
      deadline: "",
      url: null,
    },
    {
      name: "수산장비 임대",
      summary: "어업인에게 수산장비 임대",
      target: "",
      agency: "해양수산부",
      deadline: "",
      url: null,
    },
    {
      name: "주택금융공사 월세자금보증",
      summary: "월세대출 대상자에게 월세자금보증을 지원",
      target: "",
      agency: "한국주택금융공사",
      deadline: "",
      url: null,
    },
  ]);
  assert.deepEqual(
    liveNoise.map((item) => item.name),
    ["주택금융공사 월세자금보증"],
  );
  // 요약에만 키워드가 있거나, 화이트리스트 밖 기관이면 탈락한다.
  assert.equal(
    filterGovBenefits([
      { ...row, name: "장비 임대 지원", summary: "주택 관련 장비" },
      { ...row, agency: "해양수산부" },
      { ...row, agency: "경상남도 남해군" },
    ]).length,
    0,
  );
  // 신혼·전세가 출산·양육보다 앞에 오고, 같은 이름은 한 번만 나온다.
  const ranked = filterGovBenefits([
    { ...row, name: "아동수당", agency: "보건복지부" },
    row,
    row,
  ]);
  assert.deepEqual(
    ranked.map((item) => item.name),
    ["신혼부부 전세자금대출 이자 지원", "아동수당"],
  );
  // 키 없으면 key_not_set, 화면은 숨긴다.
  const res = await handleGovBenefits(new Request("https://x/api"), {});
  assert.equal((await res.json()).status, "key_not_set");
});

test("유튜브 블록: 행 파싱·주거 필터·키 없으면 숨김 상태", async () => {
  const { parsePlaylistItem, filterHousingVideos, handleYoutubeNews } =
    await import("../functions/_lib/youtubeNews.ts");
  const video = parsePlaylistItem({
    snippet: {
      title: "신혼특공 청약 신청 방법 총정리",
      channelTitle: "국토교통부",
      publishedAt: "2026-12-20T00:00:00Z",
      resourceId: { videoId: "abc123" },
    },
  });
  assert.equal(video.url, "https://www.youtube.com/watch?v=abc123");
  assert.equal(video.publishedAt, "2026-12-20");
  assert.equal(parsePlaylistItem({ snippet: { title: "Private video" } }), null);
  const filtered = filterHousingVideos([
    video,
    { ...video, title: "철도 여행 브이로그", url: "https://www.youtube.com/watch?v=x" },
  ]);
  assert.equal(filtered.length, 1);
  const res = await handleYoutubeNews(new Request("https://x/api"), {});
  assert.equal((await res.json()).status, "key_not_set");
});

test("KOSIS 지표: 통합검색 순위·전국종합 선별·키 없으면 숨김 상태", async () => {
  const { rankKosisTables, pickKosisIndicator, kosisUrl, handleKosisIndicators, latestKosisIndicator } =
    await import("../functions/_lib/kosisNews.ts");
  const spec = {
    name: "매매가격지수",
    searchTerms: ["유형별 매매가격지수"],
    tableKeywords: ["매매가격지수"],
  };
  const ranked = rankKosisTables(
    [
      {
        ORG_ID: "408",
        ORG_NM: "한국부동산원",
        TBL_ID: "DT_X1",
        TBL_NM: "규모별 매매가격지수",
        STAT_NM: "전국주택가격동향조사",
        LINK_URL: "http://kosis.kr/statHtml/statHtml.do?orgId=408",
      },
      {
        ORG_ID: "408",
        ORG_NM: "한국부동산원",
        TBL_ID: "DT_X2",
        TBL_NM: "유형별 매매가격지수",
        STAT_NM: "전국주택가격동향조사",
        LINK_URL: "http://kosis.kr/statHtml/statHtml.do?orgId=408&tblId=DT_X2",
      },
      {
        ORG_ID: "999",
        ORG_NM: "다른기관",
        TBL_ID: "DT_X3",
        TBL_NM: "유형별 매매가격지수",
        STAT_NM: "전국주택가격동향조사",
      },
      {
        ORG_ID: "408",
        ORG_NM: "한국부동산원",
        TBL_ID: "DT_X4",
        TBL_NM: "유형별 전세가격지수",
        STAT_NM: "전국주택가격동향조사",
      },
    ],
    spec,
  );
  assert.equal(ranked[0].tblId, "DT_X2");
  assert.equal(ranked.length, 2);
  assert.equal(
    ranked[0].url,
    "https://kosis.kr/statHtml/statHtml.do?orgId=408&tblId=DT_X2",
  );
  assert.equal(kosisUrl("https://example.com/x"), null);

  const table = ranked[0];
  const picked = pickKosisIndicator(
    [
      { C1_NM: "전국", C2_NM: "종합", ITM_NM: "매매가격지수", UNIT_NM: "2026.6=100", PRD_DE: "202610", DT: "101.0" },
      { C1_NM: "전국", C2_NM: "종합", ITM_NM: "매매가격지수", UNIT_NM: "2026.6=100", PRD_DE: "202611", DT: "101.2" },
      { C1_NM: "서울", C2_NM: "종합", ITM_NM: "매매가격지수", PRD_DE: "202611", DT: "110.0" },
      { C1_NM: "전국", C2_NM: "아파트", ITM_NM: "매매가격지수", PRD_DE: "202611", DT: "102.0" },
      { C1_NM: "전국", C2_NM: "종합", ITM_NM: "전월대비 변동률", PRD_DE: "202611", DT: "0.23" },
    ],
    spec,
    table,
  );
  assert.equal(picked.value, 101.2);
  assert.equal(picked.period, "2026-11");
  assert.equal(picked.changePct, 0.23);
  assert.equal(picked.unit, "2026.6=100");
  // 공식 변동률 행이 없으면 지수 두 달로 계산한다.
  const computed = pickKosisIndicator(
    [
      { C1_NM: "전국", C2_NM: "주택종합", ITM_NM: "지수", PRD_DE: "202610", DT: "100" },
      { C1_NM: "전국", C2_NM: "주택종합", ITM_NM: "지수", PRD_DE: "202611", DT: "100.5" },
    ],
    spec,
    table,
  );
  assert.equal(computed.changePct, 0.5);
  // 전국·종합을 특정할 수 없으면 지어내지 않는다.
  assert.equal(
    pickKosisIndicator(
      [{ C1_NM: "서울", C2_NM: "아파트", ITM_NM: "지수", PRD_DE: "202611", DT: "1" }],
      spec,
      table,
    ),
    null,
  );
  // 실측 행 모양(2026-12-24 라이브): 항목명은 지수 없는 "매매가격",
  // 분류는 종합/전국 순서, 값은 소수 13자리까지 온다.
  const real = pickKosisIndicator(
    [
      { C1_NM: "종합", C2_NM: "전국", ITM_NM: "매매가격", UNIT_NM: "2026.6＝100.0", PRD_DE: "202609", DT: "100.9799226" },
      { C1_NM: "종합", C2_NM: "전국", ITM_NM: "매매가격", UNIT_NM: "2026.6＝100.0", PRD_DE: "202610", DT: "101.2619323" },
      { C1_NM: "종합", C2_NM: "수도권", ITM_NM: "매매가격", PRD_DE: "202610", DT: "102.5" },
      { C1_NM: "아파트", C2_NM: "전국", ITM_NM: "매매가격", PRD_DE: "202610", DT: "103.5" },
    ],
    spec,
    table,
  );
  assert.equal(real.value, 101.26);
  assert.equal(real.period, "2026-10");
  assert.equal(real.changePct, 0.28);
  // 준전세 표·항목은 전세 지표로 쓰지 않는다.
  const jeonseSpec = {
    name: "전세가격지수",
    searchTerms: ["유형별 전세가격지수"],
    tableKeywords: ["전세가격지수"],
  };
  const jeonseRanked = rankKosisTables(
    [
      { ORG_ID: "408", ORG_NM: "한국부동산원", TBL_ID: "DT_J1", TBL_NM: "유형별 준전세가격지수", STAT_NM: "전국주택가격동향조사" },
      { ORG_ID: "408", ORG_NM: "한국부동산원", TBL_ID: "DT_J2", TBL_NM: "유형별 전세가격지수", STAT_NM: "전국주택가격동향조사" },
    ],
    jeonseSpec,
  );
  assert.equal(jeonseRanked[0].tblId, "DT_J2");
  assert.equal(
    pickKosisIndicator(
      [{ C1_NM: "종합", C2_NM: "전국", ITM_NM: "준전세가격", PRD_DE: "202610", DT: "101.0" }],
      jeonseSpec,
      jeonseRanked[0],
    ),
    null,
  );
  // 기준시점 개편으로 같은 이름 표가 여럿이면 가장 최근 시점을 쓴다.
  assert.equal(
    latestKosisIndicator([
      { period: "2026-01", value: 101.45 },
      { period: "2026-10", value: 101.26 },
      { period: "2026-06", value: 101.09 },
    ]).period,
    "2026-10",
  );
  assert.equal(latestKosisIndicator([]), null);
  const res = await handleKosisIndicators(new Request("https://x/api"), {});
  assert.equal((await res.json()).status, "key_not_set");
});

test("오늘 결론: 마감 건수·0건 전환·조회 실패 시 단정 금지", async () => {
  const {
    buildNewsConclusion,
    closingDetailLine,
    newsDayCounts,
    pickCoreNews,
    pickSummaryNews,
    todayClosingNotices,
  } = await import("../src/newsConclusion.ts");
  const today = "2026-12-24";
  const notice = (status, receiptEnd, areaName = "경기") => ({
    status,
    receiptEnd,
    name: "공고",
    areaName,
    categoryLabel: "APT 분양",
  });
  const todays = todayClosingNotices(
    [
      notice("closing", "2026-12-24"),
      notice("open", "2026-12-24"),
      notice("closing", "2026-12-26"),
      notice("closed", "2026-12-24"),
      notice("upcoming", "2026-12-24"),
    ],
    today,
  );
  assert.equal(todays.length, 2);
  assert.equal(closingDetailLine(todays), "경기 · APT 분양");
  assert.equal(closingDetailLine([]), null);

  const item = (grade, publishedAt, url, summary) => ({
    title: `제목 ${url}`,
    source: "정책브리핑",
    sourceId: "korea",
    trust: "A",
    publishedAt,
    url,
    fields: ["정책"],
    grade,
    gradeReasons: [],
    audiences: [],
    direction: null,
    ...(summary ? { summary } : {}),
  });
  const items = [
    item("주요", "2026-12-24", "https://example.com/major"),
    item("핵심", "2026-12-18", "https://example.com/core", ["요약이에요."]),
    item("참고", "2026-12-10", "https://example.com/ref"),
    item("참고", null, "https://example.com/nodate"),
  ];
  // 핵심 소식은 유효 등급 첫 건, 요약 카드는 요약 있는 건 우선.
  assert.equal(pickCoreNews(items, today).url, "https://example.com/core");
  assert.equal(pickSummaryNews(items, today).url, "https://example.com/core");
  const noSummary = items.map(({ summary, ...rest }) => rest);
  assert.equal(
    pickSummaryNews(noSummary, today).url,
    "https://example.com/core",
  );
  assert.equal(pickCoreNews([], today), null);
  assert.deepEqual(newsDayCounts(items, today), { today: 1, recent7: 2 });

  const core = pickCoreNews(items, today);
  const withClosing = buildNewsConclusion({
    noticesState: "ok",
    todayClosingCount: 3,
    coreItem: core,
    benefitsCount: 4,
    today,
  });
  assert.equal(withClosing.headline, "오늘 마감 공고 3건 있어요");
  assert.equal(withClosing.action.kind, "closing");
  assert.ok(withClosing.coreLine.includes("핵심 소식은"));
  // 자격 단정 문구는 만들지 않는다.
  assert.ok(!/신청할 수|자격이|받을 수 있어요/.test(withClosing.headline));
  assert.ok(!/신청할 수|자격이/.test(withClosing.coreLine));

  const zero = buildNewsConclusion({
    noticesState: "ok",
    todayClosingCount: 0,
    coreItem: core,
    benefitsCount: 4,
    today,
  });
  assert.equal(zero.headline, "오늘 마감 공고는 없어요");
  assert.equal(zero.action.kind, "benefits");
  const zeroNoBenefits = buildNewsConclusion({
    noticesState: "ok",
    todayClosingCount: 0,
    coreItem: core,
    benefitsCount: 0,
    today,
  });
  assert.equal(zeroNoBenefits.action.kind, "summary");

  // 조회 중·실패는 0건이라고 말하지 않는다.
  for (const noticesState of ["loading", "failed"]) {
    const c = buildNewsConclusion({
      noticesState,
      todayClosingCount: 0,
      coreItem: core,
      benefitsCount: 4,
      today,
    });
    assert.ok(!c.headline.includes("없어요"), c.headline);
    assert.equal(c.action.kind, "summary");
  }
  // 오늘 나온 핵심은 그렇게 말한다.
  const todayCore = buildNewsConclusion({
    noticesState: "ok",
    todayClosingCount: 0,
    coreItem: item("핵심", "2026-12-24", "https://example.com/today-core"),
    benefitsCount: 0,
    today,
  });
  assert.ok(todayCore.coreLine.startsWith("오늘 나온 핵심 소식은"));
});

