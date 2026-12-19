// 정보 연결층 ⑤: '이어서' 링크 규칙 계산 (브리프 4.5·4.6).
// 카드끼리 손으로 잇지 않는다. 같은 대표 개념(about)을 공유하면 링크가
// 저절로 생기고, 카드당 최대 3개까지만 낸다. 관계도 화면은 만들지 않고
// 카드 시트 맨 아래 칩으로만 보여준다.
// 규칙 순서:
// 1. 먼저 확인 — 내 대표 개념의 대표 카드(내 카드가 대표면 건너뛴다)
// 2. 같은 주제/다음 단계 — 대표 개념을 공유하는 다른 카드. 공유 개념이
//    많을수록, 그 개념의 대표 카드일수록 먼저다. 나보다 뒤 단계 카드면
//    관계 이름이 '다음 단계'다.
// 3. 다음 단계 — 공유 개념이 모자라면 같은 경로의 다음 단계 카드 1개만.
//    단계 진행을 보여주는 자리라 임의의 카드를 여러 개 채우지 않는다.
// 이미 다른 칩(상호참조 '이어서')이 가리키는 카드는 excludeIds로 빼고,
// 그만큼 limit을 줄여 전체 '이어서'가 3개를 넘지 않게 한다(guide.tsx).

import { CARD_ABOUT, CONCEPTS } from "./concepts.ts";
import { GUIDE_STAGE_KEYS, type IntegratedStageKey } from "./stages.ts";

export type CardStage = IntegratedStageKey;

const STAGE_ORDER: CardStage[] = GUIDE_STAGE_KEYS;

/** 링크 계산에 필요한 카드 메타. guide.tsx의 GUIDE_CARDS가 그대로 맞는다. */
export interface CardLinkMeta {
  id: string;
  stage: CardStage;
  paths: string[];
}

export type NextRelation = "먼저 확인" | "같은 주제" | "다음 단계";

export interface NextCardLink {
  cardId: string;
  relation: NextRelation;
  /** 이 링크를 만든 대표 개념. 다음 단계 진행 링크는 null이다. */
  conceptId: string | null;
}

export function nextCardLinks(
  cards: CardLinkMeta[],
  cardId: string,
  opts?: { excludeIds?: Iterable<string>; limit?: number },
): NextCardLink[] {
  const limit = Math.max(0, Math.min(opts?.limit ?? 3, 3));
  const current = cards.find((c) => c.id === cardId);
  if (!current || limit === 0) return [];
  const about = CARD_ABOUT[cardId] ?? [];
  const seen = new Set<string>([cardId, ...(opts?.excludeIds ?? [])]);
  const links: NextCardLink[] = [];
  const push = (link: NextCardLink) => {
    if (seen.has(link.cardId)) return;
    seen.add(link.cardId);
    links.push(link);
  };

  // 1. 먼저 확인: 대표 개념의 대표 카드
  for (const conceptId of about) {
    const rep = CONCEPTS[conceptId]?.card;
    if (rep) push({ cardId: rep.slice("card:".length), relation: "먼저 확인", conceptId });
  }

  // 2. 대표 개념을 공유하는 다른 카드
  const currentStage = STAGE_ORDER.indexOf(current.stage);
  const shared = cards
    .map((card, index) => {
      const otherAbout = CARD_ABOUT[card.id] ?? [];
      const common = about.filter((id) => otherAbout.includes(id));
      return { card, index, common };
    })
    .filter(({ card, common }) => common.length > 0 && !seen.has(card.id))
    .sort((a, b) => {
      if (b.common.length !== a.common.length) return b.common.length - a.common.length;
      const repRank = (x: typeof a) =>
        x.common.some((id) => CONCEPTS[id]?.card === `card:${x.card.id}`) ? 0 : 1;
      if (repRank(a) !== repRank(b)) return repRank(a) - repRank(b);
      return a.index - b.index;
    });
  for (const { card, common } of shared) {
    push({
      cardId: card.id,
      relation:
        STAGE_ORDER.indexOf(card.stage) > currentStage ? "다음 단계" : "같은 주제",
      conceptId: common[0],
    });
  }

  // 3. 다음 단계 진행 카드 1개 (같은 경로, 바로 다음 단계)
  if (links.length < limit && currentStage < STAGE_ORDER.length - 1) {
    const nextStage = STAGE_ORDER[currentStage + 1];
    const candidate = cards.find(
      (card) =>
        card.stage === nextStage &&
        card.paths.some((p) => current.paths.includes(p)) &&
        !seen.has(card.id),
    );
    if (candidate) {
      push({ cardId: candidate.id, relation: "다음 단계", conceptId: null });
    }
  }

  return links.slice(0, limit);
}
