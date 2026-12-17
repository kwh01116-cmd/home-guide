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
    ["#/find/map", { tab: "find", findView: "map" }],
    ["#/find/custom-1", { tab: "find", candidateId: "custom-1" }],
    ["#/ways", { tab: "ways", waysPath: null, cardId: null }],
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

test("옛 주소 리다이렉트 유지", () => {
  assert.equal(parseRoute("#/today").tab, "home");
  assert.equal(parseRoute("#/today/abc").candidateId, "abc");
  assert.equal(parseRoute("#/today/abc").tab, "find");
  assert.equal(parseRoute("#/map").findView, "map");
  assert.equal(parseRoute("#/candidates/abc").tab, "find");
  assert.equal(parseRoute("#/cheongyak").waysPath, "cheongyak");
  assert.equal(parseRoute("#/cheongyak").tab, "ways");
  assert.equal(parseRoute("#/conditions").tab, "me");
  // canonical 주소로 바꾸면 새 주소가 된다
  const old = parseRoute("#/cheongyak");
  assert.equal(routeHash(old.tab, old.candidateId, old), "#/ways/cheongyak");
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

test("상호참조 5건의 출발·도착 카드가 실제로 있다", () => {
  // guide.tsx RAW의 카드 id를 소스에서 읽어 대조한다(.tsx는 node가 import 못 함)
  const src = readFileSync(new URL("../src/guide.tsx", import.meta.url), "utf8");
  const ids = new Set([...src.matchAll(/^\s*\["([a-z0-9-]+)",/gm)].map((m) => m[1]));
  assert.ok(ids.size >= 50, `카드 id ${ids.size}개`);
  assert.equal(GUIDE_CROSS_REFS.length, 5);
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
