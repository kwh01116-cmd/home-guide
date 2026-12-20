// '한 장씩' 덱 순수 로직: 리스크 2개 추출, 임장 순서, 진행 위치.
// 기존 후보 필드·판정만 재배열하는지, 없는 정보를 지어내지 않는지 본다.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  deckIndex,
  deckRisks,
  gapMarkerPct,
  gapText,
  gapTone,
  visitOrder,
} from "../src/swipeDeck.ts";

const entry = (over = {}, evalOver = {}) => ({
  candidate: {
    id: "x",
    name: "후보",
    priceMan: 60000,
    areaSqm: 74,
    address: "관악구 봉천동",
    stationWalkMin: 7,
    gapPct: 2,
    lastTradeMan: 59000,
    lastTradeDate: "2026-01-01",
    builtYear: 2000,
    orientation: "남향",
    floor: "5층",
    strength: "평지",
    weakness: "",
    detail: {
      verdict: "결론",
      priceBasis: "",
      neighborhood: "",
      risk: "",
      nextAction: "다음",
    },
    source: "테스트",
    sourceId: "",
    ...over,
  },
  eval: { shortfallMan: 0, requiredCashMan: 20000, ...evalOver },
});

test("리스크 2개: 현금 부족과 큰 괴리가 먼저 온다", () => {
  const risks = deckRisks(
    entry(
      { gapPct: 13.6, weakness: "언덕" },
      { shortfallMan: 5000, requiredCashMan: 25000 },
    ),
  );
  assert.equal(risks.length, 2);
  assert.match(risks[0], /현금 부족/);
  assert.match(risks[1], /가격 괴리 \+13\.6%/);
});

test("리스크 2개: 약점·상세 리스크를 쓰고 같은 말은 겹치지 않는다", () => {
  const risks = deckRisks(
    entry({
      weakness: "주차 0.5대",
      detail: {
        verdict: "결론",
        priceBasis: "",
        neighborhood: "",
        risk: "주차 0.5대",
        nextAction: "다음",
      },
    }),
  );
  assert.equal(risks[0], "주차 0.5대");
  assert.notEqual(risks[1], "주차 0.5대");
});

test("리스크 2개: 정보가 없으면 지어내지 않고 없음이라고 말한다", () => {
  const risks = deckRisks(entry({ lastTradeMan: 0 }));
  assert.match(risks[0], /실거래 미입력/);
  assert.match(risks[1], /추가 리스크 정보가 없어요/);
});

test("임장 순서: 괴리 낮은 순, 실거래 미입력은 뒤로", () => {
  const a = entry({ id: "a", gapPct: 10 });
  const b = entry({ id: "b", gapPct: -1 });
  const c = entry({ id: "c", gapPct: 0, lastTradeMan: 0 });
  assert.deepEqual(
    visitOrder([a, c, b]).map((e) => e.candidate.id),
    ["b", "a", "c"],
  );
});

test("임장 순서: 괴리가 같으면 부족액, 그다음 역 거리", () => {
  const a = entry({ id: "a", stationWalkMin: 5 }, { shortfallMan: 9000 });
  const b = entry({ id: "b", stationWalkMin: 12 }, { shortfallMan: 1000 });
  const c = entry({ id: "c", stationWalkMin: 4 }, { shortfallMan: 1000 });
  assert.deepEqual(
    visitOrder([a, b, c]).map((e) => e.candidate.id),
    ["c", "b", "a"],
  );
});

test("덱 진행: 판정 안 한 첫 카드, 전부 판정하면 끝", () => {
  const entries = [entry({ id: "a" }), entry({ id: "b" })];
  assert.equal(deckIndex(entries, {}), 0);
  assert.equal(deckIndex(entries, { a: "save" }), 1);
  assert.equal(deckIndex(entries, { a: "pass", b: "save" }), 2);
});

test("괴리 표시: 구간·마커·부호", () => {
  assert.equal(gapTone(13), "bad");
  assert.equal(gapTone(5), "warn");
  assert.equal(gapTone(1), "good");
  assert.equal(gapText(13.04), "+13%");
  assert.equal(gapText(-1.8), "-1.8%");
  assert.ok(gapMarkerPct(100) <= 96);
  assert.ok(gapMarkerPct(-100) >= 4);
});

test("덱 화면: 배우자 공유는 준비 중 자리만, 가짜 판정 없음", () => {
  const src = readFileSync(new URL("../src/swipeDeck.tsx", import.meta.url), "utf8");
  assert.match(src, /배우자 공유는 준비 중/);
  assert.ok(!src.includes("둘 다 담음"), "배우자 판정을 지어내면 안 됨");
  assert.ok(!src.includes("배우자도 담음"), "배우자 판정을 지어내면 안 됨");
  // 기존 상세·비교 재사용
  assert.match(src, /CompareTable/);
  assert.match(src, /onOpen\(current\.candidate\.id\)/);
});
