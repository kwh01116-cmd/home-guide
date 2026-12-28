// 정보 연결층 ②: 카드 주소 라우트 왕복 + 상호참조 대상 존재 검사.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseRoute, routeHash } from "../src/route.ts";
import { GUIDE_CROSS_REFS, crossRefsFor } from "../src/guideCrossRefs.ts";

test("카드 주소 왕복: 경로별 카드", () => {
  for (const path of ["now", "save", "jeonse", "cheongyak"]) {
    const hash = routeHash("ways", null, { cardId: "total-cash", cardPath: path });
    assert.equal(hash, `#/ways/${path}/total-cash`);
    const route = parseRoute(hash);
    assert.equal(route.tab, "ways");
    assert.equal(route.waysPath, path);
    assert.equal(route.cardId, "total-cash");
    assert.equal(route.cardPath, path);
    // 다시 만들면 같은 주소 (canonical)
    assert.equal(routeHash(route.tab, route.candidateId, route), hash);
  }
});

test("카드 주소 왕복: 경로 맥락 없음은 all, 닫으면 방법 화면", () => {
  const hash = routeHash("ways", null, { cardId: "wolse-compare", cardPath: "all" });
  assert.equal(hash, "#/ways/all/wolse-compare");
  const route = parseRoute(hash);
  assert.equal(route.tab, "ways");
  assert.equal(route.waysPath, null);
  assert.equal(route.cardId, "wolse-compare");
  assert.equal(route.cardPath, "all");
  assert.equal(routeHash(route.tab, route.candidateId, route), hash);
  // cardPath 없이 cardId만 주면 all로 만든다 (openCard 기본값)
  assert.equal(routeHash("ways", null, { cardId: "mci" }), "#/ways/all/mci");
});

test("기존 주소는 그대로 왕복한다", () => {
  const cases = [
    ["#/home", { tab: "home" }],
    ["#/find", { tab: "find", findView: "list" }],
    ["#/find/map", { tab: "find", findView: "map", candidateId: null }],
    ["#/find/jeonse", { tab: "find", findView: "jeonse", candidateId: null }],
    ["#/find/custom-1", { tab: "find", candidateId: "custom-1" }],
    [
      "#/find/custom-1/areaSqm",
      { tab: "find", candidateId: "custom-1", candidateField: "areaSqm" },
    ],
    ["#/ways", { tab: "ways", waysPath: null, cardId: null }],
    ["#/cheongyak", { tab: "cheongyak", waysPath: "cheongyak", cardId: null }],
    ["#/ways/jeonse", { tab: "ways", waysPath: "jeonse", cardId: null }],
    ["#/me", { tab: "me" }],
    ["", { tab: "home" }],
  ];
  for (const [hash, expect] of cases) {
    const route = parseRoute(hash);
    for (const [k, v] of Object.entries(expect)) assert.equal(route[k], v, `${hash} ${k}`);
    if (hash) assert.equal(routeHash(route.tab, route.candidateId, route), hash);
  }
});

test("집 찾기 전세 보기: 예약어라 후보 id로 읽지 않고 왕복한다", () => {
  const route = parseRoute("#/find/jeonse");
  assert.equal(route.tab, "find");
  assert.equal(route.findView, "jeonse");
  assert.equal(route.candidateId, null);
  assert.equal(routeHash("find", null, { findView: "jeonse" }), "#/find/jeonse");
  assert.equal(routeHash(route.tab, route.candidateId, route), "#/find/jeonse");
  // 지도·후보 상세·전용면적 주소는 전과 같다
  assert.equal(routeHash("find", null, { findView: "map" }), "#/find/map");
  assert.equal(parseRoute("#/find/map").candidateId, null);
  assert.equal(routeHash("find", "custom-1"), "#/find/custom-1");
  assert.equal(
    routeHash("find", "custom-1", { candidateField: "areaSqm" }),
    "#/find/custom-1/areaSqm",
  );
  // 전세 보기에서 연 후보 상세를 닫으면 전세 보기로 돌아온다
  // (closeCandidate가 findView를 그대로 routeHash에 넘긴다)
  assert.equal(routeHash("find", null, { findView: route.findView }), "#/find/jeonse");
});

test("옛 주소 리다이렉트 유지", () => {
  assert.equal(parseRoute("#/today").tab, "home");
  assert.equal(parseRoute("#/today/abc").candidateId, "abc");
  assert.equal(parseRoute("#/today/abc").tab, "find");
  assert.equal(parseRoute("#/map").findView, "map");
  assert.equal(parseRoute("#/candidates/abc").tab, "find");
  // #/cheongyak은 이제 청약 탭 자체 주소다. 후보 id가 붙은 옛 주소만
  // 후보 상세로 보낸다.
  assert.equal(parseRoute("#/cheongyak").waysPath, "cheongyak");
  assert.equal(parseRoute("#/cheongyak").tab, "cheongyak");
  assert.equal(parseRoute("#/cheongyak/abc").tab, "find");
  assert.equal(parseRoute("#/cheongyak/abc").candidateId, "abc");
  assert.equal(parseRoute("#/conditions").tab, "me");
  // canonical 주소로 바꾸면 새 주소가 된다
  const old = parseRoute("#/cheongyak");
  assert.equal(routeHash(old.tab, old.candidateId, old), "#/cheongyak");
});

test("모르는 경로 자리는 방법 화면으로, 카드로 해석하지 않는다", () => {
  const route = parseRoute("#/ways/bogus/total-cash");
  assert.equal(route.tab, "ways");
  assert.equal(route.waysPath, null);
  assert.equal(route.cardId, null);
  assert.equal(routeHash(route.tab, route.candidateId, route), "#/ways");
  // #/ways/all (카드 없음)도 방법 화면으로 canonicalize
  const all = parseRoute("#/ways/all");
  assert.equal(all.cardId, null);
  assert.equal(routeHash(all.tab, all.candidateId, all), "#/ways");
});

test("없는 카드 id도 라우트로는 읽힌다 (화면이 안내 후 경로 화면으로 복귀)", () => {
  const route = parseRoute("#/ways/now/no-such-card");
  assert.equal(route.cardId, "no-such-card");
  assert.equal(route.waysPath, "now");
  // 닫기 주소는 그 경로 화면이다
  assert.equal(routeHash("ways", null, { waysPath: route.waysPath }), "#/ways/now");
  const allRoute = parseRoute("#/ways/all/no-such-card");
  assert.equal(allRoute.cardPath, "all");
  assert.equal(routeHash("ways", null, { waysPath: null }), "#/ways");
});

test("상호참조 10건의 출발·도착 카드가 실제로 있다", () => {
  // guide.tsx RAW의 카드 id를 소스에서 읽어 대조한다(.tsx는 node가 import 못 함)
  const src = readFileSync(new URL("../src/guide.tsx", import.meta.url), "utf8");
  const ids = new Set([...src.matchAll(/^\s*\["([a-z0-9-]+)",/gm)].map((m) => m[1]));
  assert.ok(ids.size >= 50, `카드 id ${ids.size}개`);
  assert.equal(GUIDE_CROSS_REFS.length, 10);
  for (const ref of GUIDE_CROSS_REFS) {
    assert.ok(ids.has(ref.from), `출발 카드 없음: ${ref.from}`);
    if (ref.kind === "card") assert.ok(ids.has(ref.to), `도착 카드 없음: ${ref.to}`);
  }
  assert.deepEqual(crossRefsFor("price-cash"), [
    { kind: "card", from: "price-cash", to: "total-cash" },
  ]);
  assert.deepEqual(crossRefsFor("four-eok"), [
    { kind: "card", from: "four-eok", to: "villa-loan" },
  ]);
  assert.equal(crossRefsFor("jeonse-alt")[0].kind, "me-qual");
  assert.equal(crossRefsFor("wolse-compare")[0].kind, "wolse-panel");
  assert.equal(crossRefsFor("wolse-support")[0].kind, "wolse-panel");
  // ⑨ 실거래 괴리 카드는 집 찾기 후보로 잇는다.
  assert.deepEqual(crossRefsFor("transaction-gap"), [
    { kind: "route", from: "transaction-gap", route: "#/find", label: "집 찾기 후보에서 호가·실거래 차이 % 보기" },
  ]);
  // 본문에 매달린 참조 문구가 남지 않는다
  for (const dangling of ["총 필요현금 카드 참고", "빌라 대출 카드)", "위 월세 계산 패널"]) {
    assert.ok(!src.includes(dangling), `매달린 문구 잔존: ${dangling}`);
  }
});

test("가이드 목록 핵심 숫자: 구분점(·)이 줄 끝에 남지 않고 '열기'와 겹치지 않는다", () => {
  // .tsx/.css는 node가 import 못 해 소스로 검사한다(기존 패턴).
  const guide = readFileSync(new URL("../src/guide.tsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  // 구분점 뒤는 NBSP라 '허가 15일 ·'처럼 줄 끝에 남지 않고 다음 항목에 붙는다
  assert.ok(
    guide.includes("` ·\\u00A0${part}`"),
    "핵심 숫자 구분점 뒤 NBSP 없음",
  );
  assert.ok(
    !guide.includes("` · ${part}`"),
    "구분점 뒤 일반 공백(줄끝 고아) 잔존",
  );
  // '열기' 겹침 수정 유지: chevron은 줄지 않고 핵심 숫자가 남은 폭을 쓴다
  assert.match(styles, /\.guide-card-head > \.fold-chevron \{ flex: none;/);
  assert.match(styles, /\.guide-card-key \{ flex: 1 1 0; \}/);
});

test("카드 닫기·시트 뒤로가기는 히스토리를 쌓지 않는다 (뒤로가기 재오픈 방지)", () => {
  // App.tsx는 node가 import 못 해 소스로 검사한다(기존 패턴).
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const slice = (from, to) => {
    const a = app.indexOf(from);
    const b = app.indexOf(to, a);
    assert.ok(a >= 0 && b > a, `${from} 구간 없음`);
    return app.slice(a, b);
  };
  // 복귀는 replaceState로 현재 카드 항목을 바꾸고 상태를 직접 적용한다
  const ret = slice("const returnFromCard", "const closeCard");
  assert.match(ret, /window\.history\.replaceState\(null, "", canonical\)/);
  assert.ok(!ret.includes("window.location.hash ="), "복귀가 히스토리를 쌓음");
  // ✕ 닫기와 ← 뒤로가기 모두 이 복귀 경로를 쓴다
  const close = slice("const closeCard", "const backFromCard");
  assert.match(close, /returnFromCard\(origin\.hash\)/);
  assert.ok(!close.includes("window.location.hash ="), "닫기가 히스토리를 쌓음");
  const back = slice("const backFromCard", "const unknownCard");
  assert.match(back, /returnFromCard\(prev\.hash\)/);
  assert.ok(!back.includes("window.location.hash ="), "시트 뒤로가기가 히스토리를 쌓음");
});

test("상세에서 연 카드는 상세 시트를 살려 둬 접힘·스크롤이 유지된다", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const ui = readFileSync(new URL("../src/ui.tsx", import.meta.url), "utf8");
  // 열 때 지금 상세를 복귀 후보로 기억한다(카드끼리 건너가도 유지)
  const open = app.slice(app.indexOf("const openCard"), app.indexOf("const returnFromCard"));
  assert.match(open, /if \(expandedId\) setCardReturnCandidate\(expandedId\)/);
  // 상세 시트가 카드 시트보다 먼저 그려지고(카드가 위), 카드가 떠
  // 있는 동안 비활성으로 남는다
  const detailAt = app.indexOf("{sheetCandidate && (");
  const cardAt = app.indexOf("{cardId && (");
  assert.ok(detailAt >= 0 && cardAt > detailAt, "상세 시트가 카드보다 먼저여야 함");
  assert.match(app, /inactive=\{Boolean\(cardId\)\}/);
  assert.match(app, /candidates\.find\(\(c\) => c\.id === cardReturnCandidateId\)/);
  // 비활성 시트는 숨고 inert이며 Esc·Tab 핸들러를 맡지 않는다
  assert.match(ui, /inert=\{inactive\}/);
  assert.match(ui, /visibility: "hidden"/);
  assert.match(ui, /if \(inactive\) return;/);
  assert.match(ui, /\}, \[inactive\]\);/);
});

test("청약 탭 주소와 옛 방법 탭 청약 주소 리다이렉트", () => {
  // 새 탭 주소 왕복
  assert.equal(routeHash("cheongyak"), "#/cheongyak");
  const tab = parseRoute("#/cheongyak");
  assert.equal(tab.tab, "cheongyak");
  assert.equal(routeHash(tab.tab, tab.candidateId, tab), "#/cheongyak");
  // 옛 #/ways/cheongyak(카드 없음)은 청약 탭으로 리다이렉트된다
  const legacy = parseRoute("#/ways/cheongyak");
  assert.equal(legacy.tab, "cheongyak");
  assert.equal(legacy.waysPath, "cheongyak");
  assert.equal(legacy.cardId, null);
  assert.equal(routeHash(legacy.tab, legacy.candidateId, legacy), "#/cheongyak");
  // 카드 주소는 방법 탭 카드 그대로다(회귀 금지)
  const card = parseRoute("#/ways/cheongyak/cheongyak-cash");
  assert.equal(card.tab, "ways");
  assert.equal(card.waysPath, "cheongyak");
  assert.equal(card.cardId, "cheongyak-cash");
  assert.equal(card.cardPath, "cheongyak");
  assert.equal(
    routeHash(card.tab, card.candidateId, card),
    "#/ways/cheongyak/cheongyak-cash",
  );
  // 방법 탭 청약 경로 화면(링크·가이드)은 따로 적어 왕복한다.
  // 이게 없으면 방법 탭으로 갈 때마다 청약 탭으로 튕긴다.
  const guide = parseRoute("#/ways/cheongyak-guide");
  assert.equal(guide.tab, "ways");
  assert.equal(guide.waysPath, "cheongyak");
  assert.equal(guide.cardId, null);
  assert.equal(routeHash(guide.tab, guide.candidateId, guide), "#/ways/cheongyak-guide");
  assert.equal(routeHash("ways", null, { waysPath: "cheongyak" }), "#/ways/cheongyak-guide");
  // 다른 경로 주소는 그대로다
  assert.equal(parseRoute("#/ways/now").tab, "ways");
  assert.equal(parseRoute("#/ways/save").waysPath, "save");
  assert.equal(parseRoute("#/ways/jeonse").waysPath, "jeonse");
});

test("집 찾기 한 장씩 보기: 예약어라 후보 id로 읽지 않고 왕복한다", () => {
  const route = parseRoute("#/find/deck");
  assert.equal(route.tab, "find");
  assert.equal(route.findView, "deck");
  assert.equal(route.candidateId, null);
  assert.equal(routeHash("find", null, { findView: "deck" }), "#/find/deck");
  assert.equal(routeHash(route.tab, route.candidateId, route), "#/find/deck");
  // 한 장씩에서 연 후보 상세를 닫으면 한 장씩 보기로 돌아온다
  assert.equal(routeHash("find", null, { findView: route.findView }), "#/find/deck");
});
