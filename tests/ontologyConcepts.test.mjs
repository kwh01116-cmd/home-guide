// 정보 연결층 ⑤: 개념 레지스트리·카드 태깅·'이어서' 규칙 계산.
// 완료 기준(브리프 ⑤): 모든 카드의 about이 1개 이상이고, 카드도 사유도
// 없는 개념은 이 테스트가 목록으로 고정해 보여준다.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CARD_ABOUT,
  CONCEPTS,
  CONCEPT_IDS,
  cardsAboutConcept,
  orphanConceptIds,
} from "../src/ontology/concepts.ts";
import { nextCardLinks } from "../src/ontology/links.ts";
import { REASON_LINKS } from "../src/ontology/reasons.ts";
import { FACTS } from "../src/ontology/facts.ts";
import { crossRefChipKind, crossRefsFor } from "../src/guideCrossRefs.ts";

const read = (rel) =>
  readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

// guide.tsx RAW에서 카드 id·경로·단계를 뽑는다(카드 데이터가 JSX 파일에
// 있어 node 테스트가 직접 import하지 못한다).
function guideCardMeta() {
  const guide = read("src/guide.tsx");
  return [
    ...guide.matchAll(
      /^\s{2}\["([a-z0-9-]+)",[^\n]*\n\s+\[([^\]]*)\], "(money|loan|choose|contract|closing|living)",/gm,
    ),
  ].map((m) => ({
    id: m[1],
    paths: [...m[2].matchAll(/"([a-z]+)"/g)].map((x) => x[1]),
    stage: m[3],
  }));
}

test("개념 레지스트리: 부록 B 94개 + 농어촌특별세, ID 중복 없음·별칭은 공유 허용 목록만", () => {
  assert.equal(CONCEPT_IDS.length, 95);
  const kinds = {};
  const aliasOwner = new Map();
  for (const id of CONCEPT_IDS) {
    const c = CONCEPTS[id];
    assert.equal(c.id, id);
    assert.match(id, /^concept:[a-z0-9-]+$/, id);
    assert.ok(c.label.length > 0, id);
    assert.ok(c.aliases.length > 0, `${id} 별칭`);
    kinds[c.kind] = (kinds[c.kind] ?? 0) + 1;
    for (const alias of c.aliases) {
      const owners = aliasOwner.get(alias) ?? [];
      owners.push(id);
      aliasOwner.set(alias, owners);
    }
    // 대표 카드가 없으면 이유(gap)가 있어야 한다
    if (c.card === null) assert.ok(c.gap, `${id} gap`);
    else assert.match(c.card, /^card:[a-z0-9-]+$/, id);
  }
  // 별칭 공유는 뜻이 실제로 겹치는 것만 허용한다(⑨): 시댁·시가·시부모는
  // 부모 지원과 육아 거리, 갭투자는 토허와 실거주 의무, 깡통전세·역전세는
  // HUG 반환보증과 전세사기 양쪽이다. 그 밖의 별칭 중복은 오탐의 씨앗이다.
  const sharedAliases = Object.fromEntries(
    [...aliasOwner.entries()].filter(([, owners]) => owners.length > 1),
  );
  assert.deepEqual(Object.keys(sharedAliases).sort(), [
    "갭투자",
    "깡통전세",
    "시가",
    "시댁",
    "시부모",
    "역전세",
  ]);
  for (const owners of Object.values(sharedAliases)) {
    assert.equal(owners.length, 2);
  }
  // 부록 B 종류별 개수 (측정값만 농어촌특별세가 더해져 18)
  assert.deepEqual(kinds, {
    rule: 10,
    measure: 18,
    product: 13,
    cheongyak: 10,
    eligibility: 9,
    procedure: 9,
    "home-attr": 10,
    pain: 6,
    risk: 5,
    axis: 5,
  });
});

test("모든 카드에 about 1–2개(네 항 카드만 3개), 태깅과 실제 카드 목록이 일치한다", () => {
  const cards = guideCardMeta();
  assert.equal(cards.length, 55, `카드 메타 추출 ${cards.length}장`);
  assert.deepEqual(
    Object.keys(CARD_ABOUT).sort(),
    cards.map((c) => c.id).sort(),
    "태깅한 카드와 guide.tsx 카드가 같아야 한다",
  );
  for (const card of cards) {
    const about = CARD_ABOUT[card.id];
    // 대출 한도 네 항 카드는 카드 없는 상한 개념 셋을 한 장이 맡는다(⑨).
    const maxAbout = card.id === "loan-four-caps" ? 3 : 2;
    assert.ok(about.length >= 1 && about.length <= maxAbout, `${card.id} about ${about.length}개`);
    assert.equal(new Set(about).size, about.length, `${card.id} about 중복`);
    for (const conceptId of about) {
      assert.ok(CONCEPTS[conceptId], `${card.id}의 ${conceptId}가 레지스트리에 있어야 한다`);
    }
  }
});

test("대표 카드는 그 개념을 about으로 태깅한 카드다", () => {
  const cardIds = new Set(guideCardMeta().map((c) => c.id));
  for (const id of CONCEPT_IDS) {
    const c = CONCEPTS[id];
    if (!c.card) continue;
    const repId = c.card.slice("card:".length);
    assert.ok(cardIds.has(repId), `${id} 대표 카드 ${repId} 실재`);
    assert.ok(
      CARD_ABOUT[repId].includes(id),
      `${id} 대표 카드 ${repId}가 이 개념을 태깅해야 한다`,
    );
    assert.ok(cardsAboutConcept(id).includes(repId), id);
  }
});

test("사유·사실이 가리키는 개념이 전부 레지스트리에 있고 대표 카드가 맞는다", () => {
  for (const link of Object.values(REASON_LINKS)) {
    const c = CONCEPTS[link.concept];
    assert.ok(c, `${link.code}의 ${link.concept}`);
    // 사유의 '왜?' 카드와 개념 대표 카드가 어긋나면 링크가 갈라진다
    assert.equal(c.card, link.card, `${link.code} 대표 카드`);
  }
  for (const fact of Object.values(FACTS)) {
    for (const conceptId of fact.about) {
      assert.ok(CONCEPTS[conceptId], `${fact.id}의 ${conceptId}`);
    }
  }
});

test("카드도 사유도 없는 개념 목록 (⑨·⑩·관련 연결로 남긴 것)", () => {
  const orphans = orphanConceptIds(
    Object.values(REASON_LINKS).map((link) => link.concept),
  );
  // 새 고립 개념이 생기거나 기존 고립이 해소되면 여기서 드러난다.
  // 해소할 때는 이 목록과 함께 개념의 gap을 갱신한다.
  assert.deepEqual(orphans, [
    "concept:move-in-obligation",
    "concept:brokerage-fee",
    "concept:marriage-registration", // ⑨ 혼인신고 카드
    "concept:net-assets",
    "concept:pre-screening",
    "concept:hill", // ⑩ 요인 연결
    "concept:parking", // ⑩ 요인 연결
    "concept:school", // ⑩ 요인 연결
    "concept:couple-work-distance", // ⑨ 두 직장 거리 카드
    "concept:parent-support", // ⑨ 부모 지원 카드
    "concept:region-choice",
    "concept:marriage-tax-credit",
    "concept:childcare-distance",
    "concept:cliff", // 위험 패턴: 관련 개념 카드로 연결
    "concept:veto", // 위험 패턴: 관련 개념 카드로 연결
    "concept:exit", // 위험 패턴: 관련 개념 카드로 연결
    "concept:axis-money", // 판정 축: 관련 개념 카드로 연결
    "concept:axis-work",
    "concept:axis-timing",
    "concept:axis-path",
    "concept:axis-region",
  ]);
  for (const id of orphans) {
    assert.equal(CONCEPTS[id].card, null, id);
    assert.ok(CONCEPTS[id].gap, `${id} gap`);
  }
});

test("이어서 규칙: 카드당 최대 3개, 자기 자신·중복 없음, 결정적", () => {
  const cards = guideCardMeta();
  const cardIds = new Set(cards.map((c) => c.id));
  for (const card of cards) {
    const links = nextCardLinks(cards, card.id);
    assert.ok(links.length >= 1 && links.length <= 3, `${card.id} 이어서 ${links.length}개`);
    assert.deepEqual(nextCardLinks(cards, card.id), links, `${card.id} 결정적`);
    const targets = links.map((l) => l.cardId);
    assert.equal(new Set(targets).size, targets.length, `${card.id} 중복`);
    assert.ok(!targets.includes(card.id), `${card.id} 자기 자신`);
    for (const link of links) {
      assert.ok(cardIds.has(link.cardId), `${card.id} → ${link.cardId} 실재`);
      assert.ok(
        ["먼저 확인", "같은 주제", "다음 단계"].includes(link.relation),
        `${card.id} 관계 ${link.relation}`,
      );
      if (link.conceptId) {
        // 개념으로 만든 링크는 양쪽 카드가 그 개념을 공유해야 한다
        assert.ok(CARD_ABOUT[card.id].includes(link.conceptId), `${card.id} ${link.conceptId}`);
        if (link.relation !== "먼저 확인") {
          assert.ok(
            CARD_ABOUT[link.cardId].includes(link.conceptId),
            `${link.cardId} ${link.conceptId}`,
          );
        }
      }
    }
  }
  // 없는 카드·limit 0은 빈 목록, limit은 3을 넘지 않는다
  assert.deepEqual(nextCardLinks(cards, "no-such-card"), []);
  assert.deepEqual(nextCardLinks(cards, "mci", { limit: 0 }), []);
  assert.ok(nextCardLinks(cards, "total-cash", { limit: 9 }).length <= 3);
});

test("이어서 대표 사례: 방공제·계약금·상호참조 제외", () => {
  const cards = guideCardMeta();
  const fmt = (links) => links.map((l) => `${l.relation}:${l.cardId}`);

  // 방공제: 같은 개념 카드 먼저, 뒤 단계 카드는 '다음 단계'
  assert.deepEqual(fmt(nextCardLinks(cards, "mci")), [
    "같은 주제:bank-window",
    "다음 단계:cheongyak-move-in",
    "다음 단계:four-eok",
  ]);
  // 입주 잔금 재심사 → 방공제 대표 카드를 '먼저 확인'.
  // ⑦ 단계 통합 후 입주 카드는 잔금·입주 단계라 다음 단계는 살면서(하자보수)다.
  assert.deepEqual(fmt(nextCardLinks(cards, "cheongyak-move-in")), [
    "먼저 확인:mci",
    "같은 주제:bank-window",
    "다음 단계:cheongyak-inspection",
  ]);
  // 민법 제565조 해약금을 공유하는 두 카드가 서로 이어진다 (브리프 3.6)
  assert.equal(nextCardLinks(cards, "deposit-cash")[0].cardId, "cheongyak-cancel");
  assert.equal(nextCardLinks(cards, "cheongyak-cancel")[0].cardId, "deposit-cash");

  // 상호참조 '이어서' 칩이 있는 카드는 그 대상을 빼고 개수도 줄인다
  for (const card of cards) {
    const refs = crossRefsFor(card.id);
    const crossNext = refs.filter((r) => crossRefChipKind(r) === "이어서").length;
    const links = nextCardLinks(cards, card.id, {
      excludeIds: refs.flatMap((r) => (r.kind === "card" ? [r.to] : [])),
      limit: 3 - crossNext,
    });
    assert.ok(crossNext + links.length <= 3, `${card.id} 이어서 합계`);
    for (const ref of refs) {
      if (ref.kind === "card") {
        assert.ok(!links.some((l) => l.cardId === ref.to), `${card.id} 상호참조 중복`);
      }
    }
  }
  // price-cash는 상호참조(총 필요현금)가 대표 카드라 계산 칩에서 빠진다
  const priceRefs = crossRefsFor("price-cash");
  assert.deepEqual(
    fmt(
      nextCardLinks(cards, "price-cash", {
        excludeIds: priceRefs.flatMap((r) => (r.kind === "card" ? [r.to] : [])),
        limit: 2,
      }),
    ),
    ["다음 단계:closing-costs", "다음 단계:apt-jeonse"],
  );
});

test("화면 배선: 카드 시트 칩만, 관계도·개념 이름 노출 없음", () => {
  const guide = read("src/guide.tsx");
  assert.match(guide, /nextCardLinks\(GUIDE_CARDS, c\.id/);
  assert.match(guide, /limit: 3 - crossNextCount/);
  assert.match(guide, /\{link\.relation\} ·/);
  // 개념 레지스트리를 화면에 그대로 그리지 않는다(관계도 금지, 브리프 2.2)
  assert.doesNotMatch(guide, /CONCEPTS|CARD_ABOUT|concept:/);
});
