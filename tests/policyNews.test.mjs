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
  directionForTitle,
  fieldsForTitle,
  filterPolicyNews,
  gradeForTitle,
  groupPolicyNewsByDate,
  newCoreItems,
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

test("서버 핸들러: 부분 실패 허용, 전부 실패 시 error(캐시 없음)", async () => {
  const originalFetch = globalThis.fetch;
  try {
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

    globalThis.fetch = async () => {
      throw new Error("down");
    };
    const res2 = await handlePolicyNews();
    const body2 = await res2.json();
    // 부분 실패 결과는 캐시하지 않으므로 다시 조회해 error가 된다.
    assert.equal(body2.status, "error");
    assert.deepEqual(body2.items, []);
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
  const pool = selectShorttentsPool(items);
  assert.equal(pool.length, SHORTENTS_POOL_SIZE);
  assert.deepEqual(
    pool.map((i) => i.url),
    [
      "https://example.com/core-1", // 핵심 최신순
      "https://example.com/core-2",
      "https://example.com/core-3",
      "https://example.com/major-1",
      "https://example.com/ref-1", // 참고는 최신 2건만 채움
      "https://example.com/ref-2",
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
  const pool = selectShorttentsPool(many);
  assert.equal(pool.length, 6);
  assert.ok(pool.every((i) => i.grade !== "참고"));
  // 6건 미만이면 있는 만큼만, 빈 입력은 빈 풀
  assert.equal(selectShorttentsPool(many.slice(0, 2)).length, 2);
  assert.deepEqual(selectShorttentsPool([]), []);
  // 날짜 미확인은 같은 등급 맨 뒤, 같은 URL 중복은 한 번만
  const undated = selectShorttentsPool([
    mk("핵심", null, "https://example.com/undated"),
    mk("핵심", "2026-12-01", "https://example.com/dated"),
    mk("핵심", "2026-12-01", "https://example.com/dated"),
  ]);
  assert.deepEqual(
    undated.map((i) => i.url),
    ["https://example.com/dated", "https://example.com/undated"],
  );
});
