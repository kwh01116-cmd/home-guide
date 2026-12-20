// '한 장씩' 덱의 순수 로직. 새 데이터·계산을 만들지 않고 기존 후보
// 필드와 기존 판정(evaluateCandidate 결과)만 재배열한다.
// node 테스트가 직접 import할 수 있게 erasable 문법만 쓴다.

import { formatMan, type CandidateEval } from "./calc.ts";
import type { Candidate } from "./data.ts";

export type DeckDecision = "save" | "pass";

export interface DeckEntry {
  candidate: Candidate;
  eval: CandidateEval;
}

/** 가격 괴리 색 구간: 목업2 기준(8% 이상 나쁨, 3% 이상 주의). 표시 전용. */
export function gapTone(gapPct: number): "bad" | "warn" | "good" {
  return gapPct >= 8 ? "bad" : gapPct >= 3 ? "warn" : "good";
}

/** 괴리 막대 위 마커 위치(%). -3%~+18% 구간을 4~96%로 눌러 담는다. */
export function gapMarkerPct(gapPct: number): number {
  return Math.min(96, Math.max(4, ((gapPct + 3) / 21) * 100));
}

export function gapText(gapPct: number): string {
  const rounded = Math.round(gapPct * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${rounded}%`;
}

/**
 * 카드 핵심 리스크 2개. 전부 기존 필드에서 가져오고, 없는 정보는
 * 지어내지 않는다. 우선순위: 현금 부족 → 큰 가격 괴리 → 약점 →
 * 상세 리스크 → 먼 역. 같은 말을 두 번 하지 않게 부분 문자열로 거른다.
 */
export function deckRisks(entry: DeckEntry): [string, string] {
  const c = entry.candidate;
  const risks: string[] = [];
  const push = (text: string | undefined) => {
    const t = text?.trim();
    if (!t) return;
    if (risks.some((r) => r.includes(t) || t.includes(r))) return;
    risks.push(t);
  };
  if (entry.eval.shortfallMan > 0) {
    push(
      `현금 부족 ${formatMan(entry.eval.shortfallMan)} — 필요현금 ${formatMan(entry.eval.requiredCashMan)} 기준이에요`,
    );
  }
  if (c.lastTradeMan > 0 && c.gapPct >= 8) {
    push(
      `가격 괴리 ${gapText(c.gapPct)} — 호가가 최근 실거래 ${formatMan(c.lastTradeMan)}보다 높아요`,
    );
  }
  push(c.weakness);
  push(c.detail.risk);
  if (c.stationWalkMin > 10) {
    push(
      `역 도보 ${c.stationWalkMin}분${c.stationName ? ` (${c.stationName})` : ""} — 출퇴근 체감을 확인하세요`,
    );
  }
  if (c.lastTradeMan <= 0) {
    push("최근 실거래 미입력 — 가격 괴리를 계산할 수 없어요");
  }
  while (risks.length < 2) {
    risks.push("추가 리스크 정보가 없어요 — 상세에서 출처·확인일을 보세요");
  }
  return [risks[0]!, risks[1]!];
}

/**
 * 임장 순서 제안: 담은 집을 가격 괴리 낮은 순 → 부족액 적은 순 →
 * 역 가까운 순으로 정렬한다. 실거래 미입력은 괴리 비교에서 뒤로.
 * 동선(가까운 순 묶기)은 지도에서 봐야 하므로 여기서 단정하지 않는다.
 */
export function visitOrder(entries: DeckEntry[]): DeckEntry[] {
  const gapOf = (e: DeckEntry) =>
    e.candidate.lastTradeMan > 0 ? e.candidate.gapPct : Number.POSITIVE_INFINITY;
  const walkOf = (e: DeckEntry) =>
    e.candidate.stationWalkMin > 0
      ? e.candidate.stationWalkMin
      : Number.POSITIVE_INFINITY;
  return [...entries].sort(
    (a, b) =>
      gapOf(a) - gapOf(b) ||
      a.eval.shortfallMan - b.eval.shortfallMan ||
      walkOf(a) - walkOf(b) ||
      a.candidate.priceMan - b.candidate.priceMan,
  );
}

/** 덱 진행: 아직 판정 안 한 첫 카드 위치. 전부 판정했으면 길이와 같다. */
export function deckIndex(
  entries: DeckEntry[],
  decisions: Record<string, DeckDecision>,
): number {
  const at = entries.findIndex((e) => !decisions[e.candidate.id]);
  return at === -1 ? entries.length : at;
}
