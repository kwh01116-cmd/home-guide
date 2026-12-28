// '한 장씩' 덱 순수 로직: 리스크 최대 2개 추출, 임장 순서, 진행 위치.
// 기존 후보 필드·판정만 재배열하는지, 없는 정보를 지어내지 않는지 본다.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  deckDecisions,
  deckEndHint,
  deckFrontRisks,
  deckIndex,
  deckUndoId,
  deckRiskItems,
  deckRisks,
  gapChipText,
  gapMarkerPct,
  gapText,
  gapTone,
  objectParticle,
  visitOrder,
} from "../src/swipeDeck.ts";

const NOW = new Date(2026, 11, 21); // 2026-12-21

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
    NOW,
  );
  assert.equal(risks.length, 2);
  assert.match(risks[0], /현금 부족/);
  assert.match(risks[1], /호가·실거래 차이 \+13\.6%/);
});

test("리스크: 약점·상세 리스크가 같은 말이면 한 번만, 채움 문구 없음", () => {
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
    NOW,
  );
  assert.deepEqual(risks, ["주차 0.5대"]);
});

test("리스크: 1개만 있으면 있는 것만, 0개면 빈 배열", () => {
  assert.deepEqual(
    deckRisks(entry({ lastTradeMan: 0 }), NOW).map((r) => /실거래 미입력/.test(r)),
    [true],
  );
  assert.deepEqual(deckRisks(entry(), NOW), []);
});

test("리스크: 가격 괴리에 gapNote 보정 내용을 붙인다", () => {
  const risks = deckRisks(
    entry({ gapPct: 13.6, gapNote: "상승률 적용 시 +1.1%" }),
    NOW,
  );
  assert.match(risks[0], /호가·실거래 차이 \+13\.6%/);
  assert.match(risks[0], /보정: 상승률 적용 시 \+1\.1%/);
});

test("리스크: 최근 실거래 12개월 초과면 오래됐다고 알린다", () => {
  const stale = deckRisks(entry({ lastTradeDate: "2025-12-20" }), NOW);
  assert.deepEqual(stale, ["최근 실거래 오래됨(2025-12-20)"]);
  // 정확히 12개월 전·날짜를 못 읽는 경우(직접 입력)는 후보 아님
  assert.deepEqual(deckRisks(entry({ lastTradeDate: "2025-12-21" }), NOW), []);
  assert.deepEqual(deckRisks(entry({ lastTradeDate: "직접 입력" }), NOW), []);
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

test("덱 화면: 보내기는 홈의 둘이 같이 보기로 안내, 가짜 배우자 판정 없음", () => {
  const src = readFileSync(new URL("../src/swipeDeck.tsx", import.meta.url), "utf8");
  assert.match(src, /홈의 둘이 같이 보기로 상대에게 보낼 수 있어요/);
  assert.ok(!src.includes("준비 중"), "이미 있는 기능을 준비 중이라고 하면 안 됨");
  assert.ok(!src.includes("둘 다 담음"), "배우자 판정을 지어내면 안 됨");
  assert.ok(!src.includes("배우자도 담음"), "배우자 판정을 지어내면 안 됨");
  // 기존 상세·비교 재사용 (상세는 덱 안 시트로 App이 본문을 넘긴다)
  assert.match(src, /CompareTable/);
  assert.match(src, /renderDetail/);
  assert.match(src, /deckSheet/);
  // 남기기/빼기·고른 집 문구, 저장 키 유지
  assert.match(src, /남기기/);
  assert.match(src, /빼기/);
  assert.match(src, /고른 집/);
  // 블라인드테스트(2026-12-21): 저장/담기/남기기 3개 개념이 혼란이라
  // 남기기 결과를 담은 집으로 통일했다. 옛 분리 문구(남긴 집)는 없어야 한다.
  assert.ok(src.includes("담은 집"), "남기기 결과는 담은 집으로 통일");
  assert.ok(!src.includes("남긴 집"), "옛 남긴 집 분리 문구가 남으면 안 됨");
  assert.ok(!src.includes("넘기기"), "옛 넘기기 문구가 남으면 안 됨");
  assert.match(src, /home-guide:swipe-deck:v1/);
  // 다음 카드가 제자리에서 바로 보이게 카드마다 key
  assert.match(src, /key=\{current\.candidate\.id\}/);
  // 리스크 0개면 목록 숨김, 임장 순서는 보정 전 괴리 기준 명시
  assert.match(src, /frontRisks\.length > 0/);
  assert.match(src, /보정 전 차이 기준/);
  // 키보드: 입력창 포커스 제외, ←/→/Enter/Esc
  assert.match(src, /ArrowLeft/);
  assert.match(src, /ArrowRight/);
  assert.match(src, /input, textarea, select/);
  assert.match(src, /aria-live="polite"/);
});

test("실거래 제안 카드: 괴리 0%를 리스크·임장 순서에서 앞세우지 않는다", () => {
  const discover = entry({
    id: "custom-discover-관악구|봉천동|테스트|84",
    gapPct: 0,
    lastTradeMan: 60000,
    weakness: "현재 매물·호가 미확인",
  });
  const risks = deckRisks(discover, NOW);
  assert.ok(!risks.some((r) => /호가·실거래 차이/.test(r)), "차이 숫자를 만들면 안 됨");
  assert.ok(risks.some((r) => /호가 미확인/.test(r)));
  // 괴리를 아는 후보가 실거래 제안(미확인)보다 임장 순서 앞에 온다
  const known = entry({ id: "known", gapPct: 5 });
  assert.deepEqual(
    visitOrder([discover, known]).map((e) => e.candidate.id),
    ["known", discover.candidate.id],
  );
});

test("덱 재료: 담은 후보 없으면 실거래 제안 자동 조회, 라벨·괴리 미확인 표시", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const deck = readFileSync(new URL("../src/swipeDeck.tsx", import.meta.url), "utf8");
  const discover = readFileSync(new URL("../src/discover.tsx", import.meta.url), "utf8");
  // 재료 우선순위와 자동 조회 (기존 /api/discover 재사용, 새 API 없음)
  assert.match(app, /deckFromDiscover/);
  assert.match(app, /deckNeedsDiscover/);
  assert.match(app, /실거래 제안/);
  assert.match(app, /suggestionGroups\(discover\.result, prefs, conditions\)/);
  // 결정적 id: 랜덤 id 금지, suggestionKey 기반
  assert.match(discover, /custom-discover-\$\{suggestionKey\(s\)\}/);
  assert.ok(!discover.includes("Math.random"), "제안 후보 id는 결정적이어야 함");
  // 괴리 +0% 오해 방지 라벨, 예시 태그와 구분
  assert.match(deck, /실거래 기준 · 호가 미확인/);
  assert.match(deck, /discover-tag">실거래 제안/);
  assert.match(deck, /호가 미확인 · 차이 계산 안 함/);
  assert.match(deck, /example-tag">예시 후보/);
  assert.match(discover, /gapNote: "실거래 기준 · 호가 미확인"/);
  // 로딩·실패·빈 상태가 빈 화면으로 끝나지 않는다
  assert.match(deck, /실거래 단지 조회 중/);
  assert.match(deck, /다시 시도/);
});

test("리스크 종류: 앞면은 칩과 겹치는 종류를 빼고 다음 순위를 보여준다", () => {
  const e = entry(
    {
      gapPct: 13.6,
      gapNote: "상승률 적용 시 +1.1%",
      weakness: "언덕",
      detail: {
        verdict: "결론",
        priceBasis: "",
        neighborhood: "",
        risk: "주차 부족",
        nextAction: "다음",
      },
    },
    { shortfallMan: 5000, requiredCashMan: 25000 },
  );
  assert.deepEqual(
    deckRiskItems(e, NOW).map((r) => r.kind),
    ["shortfall", "gap", "weakness", "detailRisk"],
  );
  assert.deepEqual(
    deckFrontRisks(e, NOW).map((r) => r.kind),
    ["weakness", "detailRisk"],
  );
  // 기존 deckRisks는 앞 2개 텍스트 유지
  assert.equal(deckRisks(e, NOW).length, 2);
});

test("리스크 종류: 현재 매물·호가 미확인은 listingUnknown으로 분류", () => {
  const discover = entry({
    id: "custom-discover-관악구|봉천동|테스트|84",
    gapPct: 0,
    lastTradeMan: 60000,
    weakness: "현재 매물·호가 미확인",
  });
  const items = deckRiskItems(discover, NOW);
  assert.equal(items[0].kind, "listingUnknown");
  assert.ok(
    deckFrontRisks(discover, NOW).every((r) => r.kind !== "listingUnknown"),
  );
});

test("괴리 칩: 보정 수치가 있으면 함께, 없으면 괴리만", () => {
  assert.equal(
    gapChipText({ gapPct: 13.6, gapNote: "상승률 적용 시 +1.1%" }),
    "호가·실거래 차이 +13.6% (보정 +1.1%)",
  );
  assert.equal(gapChipText({ gapPct: 2.2 }), "호가·실거래 차이 +2.2%");
});

test("목적격 조사: 마지막 한글 음절 받침으로 을/를을 고른다", () => {
  assert.equal(objectParticle("경남"), "을"); // 남 받침 ㅁ
  assert.equal(objectParticle("신동아아파트"), "를"); // 트 받침 없음
  assert.equal(objectParticle("센텀"), "을");
  assert.equal(objectParticle("무학아파트"), "를");
  // 마지막 글자가 숫자·괄호면 앞쪽 마지막 한글 음절 기준
  assert.equal(objectParticle("신동아아파트1"), "를");
  assert.equal(objectParticle("경남1차"), "를"); // 차 받침 없음
  assert.equal(objectParticle("래미안(2단지)"), "를"); // 지 받침 없음
  assert.equal(objectParticle("힐스테이트 101동"), "을"); // 동 받침 ㅇ
  // 한글 음절이 없으면 을(를)
  assert.equal(objectParticle("ABC123"), "을(를)");
  assert.equal(objectParticle(""), "을(를)");
});

test("한 장씩에서 고른 집과 담은 집이 하나다", () => {
  // 전에는 "후보로 유지"를 눌러도 한 장씩 안에서만 "담은 집 1"이고 목록과
  // 지도에는 없었다(2026-12-27). 이제 담은 집을 기준으로 판정을 읽는다.
  const stored = { a: "save", b: "pass", c: "save" };
  assert.deepEqual(deckDecisions(stored, new Set(["a", "d"])), {
    a: "save",
    b: "pass",
    c: "pass", // 골랐다가 목록에서 지운 집은 뺀 집이다
    d: "save", // 목록에서 담은 집은 다시 묻지 않는다
  });
  // 직접 추가한 내 후보를 추리는 중에는 판정 그대로
  assert.equal(deckDecisions(stored, undefined), stored);
});

test("되돌리기는 이번에 고른 집만 담은 집에서 뺀다", () => {
  const a = entry({ id: "custom-discover-a" });
  const b = entry({ id: "custom-discover-b" });
  const ids = ["custom-discover-a", "custom-discover-b", "custom-discover-gone"];
  const saved = { [ids[0]]: "save", [ids[1]]: "save" };
  assert.equal(deckUndoId(ids, [a, b], saved, new Set([ids[1]])), ids[1]);
  // 어제 담은 집은 되돌리기로 사라지지 않는다
  assert.equal(deckUndoId(ids, [a, b], saved, new Set()), undefined);
  // 뺀 카드는 언제든 되돌린다
  assert.equal(
    deckUndoId(ids, [a, b], { ...saved, [ids[0]]: "pass" }, new Set()),
    ids[0],
  );
});

test("한 장씩 연결: 제안을 담아도 남은 제안을 이어 보고, 담은 집은 되묻지 않는다", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const deck = readFileSync(new URL("../src/swipeDeck.tsx", import.meta.url), "utf8");
  // 제안에서 담은 집만 있으면 덱 재료는 계속 실거래 제안이다
  assert.match(app, /const deckOwnPool = myList\.some\(\(e\) => !isDiscoverCandidateId/);
  assert.match(app, /if \(keptEntry\) return \[keptEntry\];/);
  assert.match(app, /onKeep=\{keepSuggestion\}/);
  // 담은 집 수는 목록과 같은 담은 집에서 센다
  assert.match(app, /const deckKept = deckOwnPool \? undefined : togetherEntries;/);
  assert.match(deck, /\(\) => kept \?\? p\.entries\.filter/);
  // 담은 집 상세에서 "빼기"를 눌러 지금 카드가 빠지면 안 된다
  assert.match(deck, /current\?\.candidate\.id === sheet\.candidateId && \(\s*<div className="deck-sheet-actions">/);
});

test("상세에서 집을 빼면 시트가 닫히고, 목록 위 상세를 닫으면 상세만 닫힌다", () => {
  const deck = readFileSync(new URL("../src/swipeDeck.tsx", import.meta.url), "utf8");
  assert.match(deck, /if \(sheetGone\) requestCloseSheet\(\);/);
  assert.match(deck, /if \(!closingSheetRef\.current\) return;/);
  assert.match(deck, /const onPopState = \(\) => \{\s*closingSheetRef\.current = false;/);
});

test("다 본 뒤 안내는 비교표가 이미 보이는지, 되돌리기를 누를 수 있는지에 맞는다", () => {
  assert.equal(deckEndHint(4, false), "아래에서 비교표와 임장 순서를 볼 수 있어요.");
  assert.match(deckEndHint(1, true), /2곳 이상 담으면 .*되돌리기로 다시 볼 수 있어요/);
  // 누를 수 없는 되돌리기를 권하지 않는다
  assert.doesNotMatch(deckEndHint(1, false), /되돌리기/);
  assert.doesNotMatch(deckEndHint(0, false), /되돌리기/);
});
