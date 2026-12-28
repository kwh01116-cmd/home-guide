/**
 * 외부 링크 착지 규칙 테스트 (C2, 2026-12-29).
 * 네이버부동산 검색 URL은 "검색결과 없음" 착지를 확인해 쓰지 않고,
 * 직방은 모바일 앱스토어 유도라 링크를 두지 않는다.
 */
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";

import {
  naverAreaSearchUrl,
  naverComplexSearchUrl,
  naverMapSearchUrl,
} from "../src/externalLinks.ts";
import { platformSearches } from "../src/find.ts";

test("단지 매물 검색은 네이버 통합검색 결과로 착지하는 URL", () => {
  const url = naverComplexSearchUrl("관악구", "신림동", "신림현대");
  assert.ok(url.startsWith("https://m.search.naver.com/search.naver?query="));
  assert.equal(
    decodeURIComponent(url.split("query=")[1]),
    "관악구 신림동 신림현대 네이버부동산 매물",
  );
  assert.ok(!url.includes("land.naver.com"));
});

test("지역 매물 검색·지도 검색 URL", () => {
  assert.equal(
    decodeURIComponent(naverAreaSearchUrl("관악구", "아파트").split("query=")[1]),
    "관악구 아파트 네이버부동산 매물",
  );
  const map = naverMapSearchUrl("관악구", "신림동", "신림현대");
  assert.ok(map.startsWith("https://m.map.naver.com/search2/search.naver?query="));
  assert.equal(decodeURIComponent(map.split("query=")[1]), "관악구 신림동 신림현대");
});

test("플랫폼 링크에 직방·네이버부동산 검색 URL이 없다", () => {
  const searches = platformSearches({
    sido: "seoul",
    districts: ["관악구"],
    budgetMinMan: 0,
    budgetMan: 70000,
    rooms: 3,
    walkMin: 10,
    avoids: [],
    housingTypes: ["apartment"],
  });
  assert.ok(!searches.some((s) => s.platform === "직방"));
  for (const s of searches) {
    assert.ok(!s.href.includes("zigbang.com"), s.href);
    assert.ok(!s.href.includes("land.naver.com"), s.href);
  }
  const naver = searches.find((s) => s.platform === "네이버 검색");
  assert.ok(naver);
  assert.match(decodeURIComponent(naver.href), /관악구 아파트 네이버부동산 매물/);
  assert.match(naver.note, /네이버 검색 결과로 열려요/);
});

test("화면 코드에 옛 착지 실패 패턴이 남아 있지 않다", () => {
  for (const file of [
    "src/discoverDetail.tsx",
    "src/jeonseDetail.tsx",
    "src/supplyPanels.tsx",
    "src/find.ts",
  ]) {
    const src = fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.ok(!src.includes("m.land.naver.com/search/result"), file);
    assert.ok(!src.includes("zigbang.com/home"), file);
  }
});
