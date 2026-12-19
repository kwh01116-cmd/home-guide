// 정보 연결층 ⑧: 가이드 검색. 카드 제목·본문에 더해 개념 별칭과
// 고민 문장으로도 찾는다. 결과마다 왜 나왔는지 한 줄(reason)을 붙인다.
//
// - 별칭 일치: 개념 이름·별칭으로 찾으면 그 개념의 대표 카드가 앞에 온다.
//   짧은 검색어가 긴 개념 이름 안에 있다는 것만으로는 걸리지 않는다
//   (⑨: "전세 매물 없어"가 전세대출 보유자 취득 제한에 걸리던 오탐).
// - 고민 일치: 수요 조사 고민 문장이 검색어와 맞으면 그 고민의 답할
//   카드가 앞에 온다. 예: "LTV만 보고 계산했는데" → 대출 한도 네 항.
// - 경로 범위(⑨): 지금 경로 카드를 먼저 보여주고, 다른 경로 카드도
//   경로 표시를 달아 아래에 보여준다. 경로 칩 때문에 0개가 되지 않는다.
// - ⑨에서 만들 카드에 해당하는 고민은 '준비 중' 항목으로 보여주고
//   지금 있는 관련 화면으로 잇는다.
// - 집값 전망처럼 앱 범위 밖인 고민은 범위 밖이라고 알려준다.
//   비슷해 보이는 아무 카드로 보내지 않는다.
//
// JSX 없는 순수 모듈이라 node 테스트가 직접 import한다. 카드 데이터는
// guide.tsx가 넘긴다(제목·결론·핵심 숫자·본문·경로).

import { CARD_ABOUT, CONCEPTS } from "./concepts.ts";
import { PAINS, PLANNED_CARDS, type Pain } from "./pains.ts";

export interface SearchableCard {
  id: string;
  title: string;
  verdict: string;
  key: string;
  detail: string[];
  paths: string[];
}

export interface CardSearchResult {
  cardId: string;
  score: number;
  /** 왜 나왔는지 한 줄 */
  reason: string;
  /** 카드가 속한 경로들. 다른 경로 표시용 */
  paths: string[];
  /** 지금 보고 있는 경로의 카드인가. 다른 경로 카드는 아래에 따로 보여준다 */
  inCurrentPath: boolean;
}

/** 카드가 아닌 검색 결과: ⑨ 준비 중 카드 또는 범위 밖 고민. */
export interface PainSearchResult {
  kind: "next-step" | "out-of-scope" | "route";
  /** 준비 중 카드 이름 또는 "범위 밖" */
  title: string;
  /** 왜 나왔는지 한 줄(맞은 고민 문장) */
  reason: string;
  /** 지금 있는 관련 화면. 범위 밖이면 null */
  related: { kind: "card" | "route"; target: string; label: string } | null;
}

export interface GuideSearchResults {
  cards: CardSearchResult[];
  pains: PainSearchResult[];
}

/** 공백·구두점을 지운 비교용 문자열. "혼인 신고"와 "혼인신고"를 같게 본다. */
function normalize(text: string): string {
  return text.toLowerCase().replace(/[\s·.,!?()[\]{}'"“”‘’~+\-/]/g, "");
}

function tokensOf(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

/** 검색어 토큰이 모두 들어 있는지(공백 무시). */
function matchesAll(haystack: string, tokens: string[]): boolean {
  const normalized = normalize(haystack);
  return tokens.every((token) => normalized.includes(normalize(token)));
}

const plannedByLabel = new Map(PLANNED_CARDS.map((p) => [p.label, p]));

/** 개념 → ⑨ 카드 이름. 대표 카드가 없는 빈칸 중 ⑨에서 채울 것만. */
// ⑨ 카드가 전부 생겨 준비 중 개념은 없다. 새 카드 계획이 생기면
// 개념 → 준비 중 카드 이름을 여기에 다시 넣는다.
const CONCEPT_TO_PLANNED: Record<string, string> = {};

/**
 * 개념 이름·별칭과 검색어가 맞는가(⑨ 오탐 방지).
 * 이름이 검색어 안에 통째로 들어 있거나(부모 증여→증여, LTV만→LTV),
 * 검색어가 이름과 같거나 이름의 대부분일 때만 맞는다. 짧은 토큰이
 * 긴 이름 안에 있다는 것만으로는 맞지 않는다(전세→전세대출 보유자
 * 취득 제한, 거리→역 도보 거리, 등기→등기부등본).
 */
function conceptNameMatches(
  queryNorm: string,
  tokenNorms: string[],
  name: string,
): boolean {
  const nameNorm = normalize(name);
  if (nameNorm.length === 0) return false;
  const partOfName = (part: string) =>
    part.length >= 3 &&
    nameNorm.includes(part) &&
    part.length / nameNorm.length >= 0.6;
  if (queryNorm === nameNorm) return true;
  if (nameNorm.length >= 2 && queryNorm.includes(nameNorm)) return true;
  if (partOfName(queryNorm)) return true;
  return tokenNorms.some(
    (token) =>
      token === nameNorm ||
      (nameNorm.length >= 2 && token.includes(nameNorm)) ||
      partOfName(token),
  );
}

interface Scored {
  score: number;
  reason: string;
  reasonRank: number;
}

export function searchGuide(
  query: string,
  cards: SearchableCard[],
  path: string = "all",
): GuideSearchResults {
  const tokens = tokensOf(query);
  if (tokens.length === 0) return { cards: [], pains: [] };

  const scored = new Map<string, Scored>();
  const bump = (cardId: string, score: number, reason: string, rank: number) => {
    const prev = scored.get(cardId);
    if (!prev) {
      scored.set(cardId, { score, reason, reasonRank: rank });
      return;
    }
    prev.score += score;
    if (rank > prev.reasonRank) {
      prev.reason = reason;
      prev.reasonRank = rank;
    }
  };

  // 1) 고민 문장 일치. 답할 곳이 카드면 그 카드를, ⑨면 준비 중 항목을,
  //    범위 밖이면 범위 밖 항목을 만든다. 검수된 상위 고민을 먼저 본다.
  const painResults: PainSearchResult[] = [];
  const seenPainTitles = new Set<string>();
  const painBoostedCards = new Set<string>();
  const matchedPains: Pain[] = PAINS.filter((pain) =>
    matchesAll(pain.text, tokens),
  ).sort(
    (a, b) =>
      Number(b.reviewed) - Number(a.reviewed) || a.rank - b.rank,
  );
  for (const pain of matchedPains) {
    const answer = pain.answer;
    if (answer.kind === "card") {
      // 같은 카드를 가리키는 고민이 여럿이어도 한 번만 끌어올린다.
      if (!painBoostedCards.has(answer.cardId)) {
        painBoostedCards.add(answer.cardId);
        bump(answer.cardId, 45, `고민 일치: "${pain.text}"`, 3);
      }
    } else if (answer.kind === "next-step") {
      if (seenPainTitles.has(answer.planned)) continue;
      seenPainTitles.add(answer.planned);
      painResults.push({
        kind: "next-step",
        title: answer.planned,
        reason: `고민 일치: "${pain.text}"`,
        related: plannedByLabel.get(answer.planned)?.related ?? null,
      });
    } else if (answer.kind === "out-of-scope") {
      if (seenPainTitles.has("out-of-scope")) continue;
      seenPainTitles.add("out-of-scope");
      painResults.push({
        kind: "out-of-scope",
        title: "범위 밖",
        reason: `고민 일치: "${pain.text}" — 이 앱에서는 답하지 않아요`,
        related: null,
      });
    }
    // route 답할 곳은 카드 결과가 아니라서 검색 항목으로 만들지 않는다.
    // 그 고민의 개념 별칭·본문 일치가 카드를 끌어올 수 있다.
  }

  // 전세 공급 별칭(step9-fix): 카드가 아니라 집 찾기 '전세' 보기로 잇는다.
  const jeonseSupplyAliases = ["전세 매물", "전세 물량", "매물 없음"];
  const queryNormForRoute = normalize(query);
  const matchedSupplyAlias = jeonseSupplyAliases.find((alias) =>
    queryNormForRoute.includes(normalize(alias)),
  );
  if (matchedSupplyAlias && !seenPainTitles.has("jeonse-supply")) {
    seenPainTitles.add("jeonse-supply");
    painResults.push({
      kind: "route",
      title: "전세 공급",
      reason: `별칭 일치: '${matchedSupplyAlias}' (전세 공급)`,
      related: {
        kind: "route",
        target: "#/find/jeonse",
        label: "전세 단지 찾기",
      },
    });
  }

  // 집값 전망 질의는 맞는 고민 문장이 없어도 범위 밖이라고 알려주고,
  // 비슷해 보이는 카드로 보내지 않도록 카드 결과를 내지 않는다.
  const forecastQuery =
    /(전망|오를까|떨어질까|상승할까|하락할까|집값.*(오르|내리|떨어))/.test(query);
  if (!seenPainTitles.has("out-of-scope") && forecastQuery) {
    seenPainTitles.add("out-of-scope");
    painResults.push({
      kind: "out-of-scope",
      title: "범위 밖",
      reason: "집값 전망은 이 앱 범위 밖이에요 — 지금 숫자로 살 수 있는지만 계산해요",
      related: null,
    });
  }

  // 2) 개념 이름·별칭 일치. 대표 카드가 있으면 그 카드를, 없으면
  //    ⑨ 준비 중 항목을 만든다(고민이 이미 답한 경우 중복하지 않는다).
  const queryNorm = normalize(query);
  const tokenNorms = tokens.map(normalize);
  for (const concept of Object.values(CONCEPTS)) {
    const names = [concept.label, ...concept.aliases];
    const matchedName = names.find((name) =>
      conceptNameMatches(queryNorm, tokenNorms, name),
    );
    if (!matchedName) continue;
    const reason =
      matchedName === concept.label
        ? `개념 일치: ${concept.label}`
        : `별칭 일치: '${matchedName}' (${concept.label})`;
    if (concept.card) {
      bump(concept.card.replace(/^card:/, ""), 60, reason, 2);
    } else {
      const planned = CONCEPT_TO_PLANNED[concept.id];
      // 고민이 이미 답한 준비 중 카드와 같은 이름이면 중복하지 않는다.
      // 다른 이름이면 같이 보여준다(시댁 → 부모 지원·거리 둘 다).
      if (planned && !seenPainTitles.has(planned)) {
        seenPainTitles.add(planned);
        painResults.push({
          kind: "next-step",
          title: planned,
          reason,
          related: plannedByLabel.get(planned)?.related ?? null,
        });
      }
    }
    // 대표 개념으로 태깅된 다른 카드는 약하게 끌어올린다.
    for (const [cardId, about] of Object.entries(CARD_ABOUT)) {
      if (!about.includes(concept.id)) continue;
      if (concept.card === `card:${cardId}`) continue;
      bump(cardId, 25, reason, 1);
    }
  }

  // 3) 카드 제목·본문 일치(기존 검색).
  for (const card of cards) {
    if (matchesAll(card.title, tokens)) {
      bump(card.id, 50, "제목 일치", 1);
    } else if (matchesAll(`${card.verdict} ${card.key}`, tokens)) {
      bump(card.id, 20, "핵심 숫자·결론 일치", 0);
    } else if (matchesAll(card.detail.join(" "), tokens)) {
      bump(card.id, 8, "본문 일치", 0);
    }
  }

  const cardOrder = new Map(cards.map((card, i) => [card.id, i]));
  // 경로 범위(⑨): 다른 경로 카드도 버리지 않는다. 지금 경로 결과를
  // 먼저, 다른 경로 카드는 경로 표시를 달아 아래에 보여준다.
  const cardResults = [...scored.entries()]
    .flatMap(([cardId, s]) => {
      const card = cards.find((c) => c.id === cardId);
      if (!card) return [];
      return [
        {
          cardId,
          score: s.score,
          reason: s.reason,
          paths: card.paths,
          inCurrentPath: path === "all" || card.paths.includes(path),
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(b.inCurrentPath) - Number(a.inCurrentPath) ||
        b.score - a.score ||
        (cardOrder.get(a.cardId) ?? 0) - (cardOrder.get(b.cardId) ?? 0),
    );

  return {
    cards: forecastQuery ? [] : cardResults,
    pains: painResults.slice(0, 5),
  };
}
