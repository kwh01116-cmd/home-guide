// '한 장씩' 덱의 순수 로직. 새 데이터·계산을 만들지 않고 기존 후보
// 필드와 기존 판정(evaluateCandidate 결과)만 재배열한다.
// node 테스트가 직접 import할 수 있게 erasable 문법만 쓴다.

import { formatMan, type CandidateEval } from "./calc.ts";
import { hasKnownGap, isDiscoverCandidateId, type Candidate } from "./data.ts";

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

/** 최근 실거래일이 기준일보다 12개월 넘게 오래됐는가. 날짜를 못 읽으면 false. */
function isStaleTradeDate(lastTradeDate: string, now: Date): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(lastTradeDate.trim());
  if (!m) return false;
  const trade = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (
    trade.getFullYear() !== Number(m[1]) ||
    trade.getMonth() !== Number(m[2]) - 1 ||
    trade.getDate() !== Number(m[3])
  ) {
    return false;
  }
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - 12);
  return trade < cutoff;
}

export type DeckRiskKind =
  | "shortfall"
  | "gap"
  | "stale"
  | "weakness"
  | "detailRisk"
  | "walk"
  | "noTrade"
  | "listingUnknown";

export interface DeckRiskItem {
  kind: DeckRiskKind;
  text: string;
}

/**
 * 카드 리스크 전체를 종류와 함께 우선순위순으로 모은다. 전부 기존
 * 필드에서 가져오고, 없는 정보는 지어내지 않는다.
 * 우선순위: 현금 부족 → 큰 가격 괴리(보정 내용 포함) → 오래된 실거래 →
 * 약점(현재 매물·호가 미확인은 listingUnknown) → 상세 리스크 → 먼 역 →
 * 실거래 미입력. 같은 말을 두 번 하지 않게 부분 문자열로 거른다.
 * 카드 앞면은 칩으로 이미 보여준 종류(현금 부족·가격 괴리·현재
 * 매물/호가 미확인)를 빼고 다음 순위를 보여준다(deckFrontRisks).
 */
export function deckRiskItems(
  entry: DeckEntry,
  now: Date = new Date(),
): DeckRiskItem[] {
  const c = entry.candidate;
  const items: DeckRiskItem[] = [];
  const push = (kind: DeckRiskKind, text: string | undefined) => {
    const t = text?.trim();
    if (!t) return;
    if (items.some((r) => r.text.includes(t) || t.includes(r.text))) return;
    items.push({ kind, text: t });
  };
  if (entry.eval.shortfallMan > 0) {
    push(
      "shortfall",
      `현금 부족 ${formatMan(entry.eval.shortfallMan)} — 필요현금 ${formatMan(entry.eval.requiredCashMan)} 기준`,
    );
  }
  if (hasKnownGap(c) && c.gapPct >= 8) {
    push(
      "gap",
      `가격 괴리 ${gapText(c.gapPct)} — 호가가 최근 실거래 ${formatMan(c.lastTradeMan)}보다 높습니다${
        c.gapNote?.trim() ? ` (보정: ${c.gapNote.trim()})` : ""
      }`,
    );
  }
  if (c.lastTradeMan > 0 && isStaleTradeDate(c.lastTradeDate, now)) {
    push("stale", `최근 실거래 오래됨(${c.lastTradeDate.trim()})`);
  }
  const weakness = c.weakness?.trim();
  if (weakness) {
    push(
      /현재 매물|호가 미확인/.test(weakness) ? "listingUnknown" : "weakness",
      weakness,
    );
  }
  push("detailRisk", c.detail.risk);
  if (c.stationWalkMin > 10) {
    push(
      "walk",
      `역 도보 ${c.stationWalkMin}분${c.stationName ? ` (${c.stationName})` : ""} — 출퇴근 체감 확인 필요`,
    );
  }
  if (c.lastTradeMan <= 0) {
    push("noTrade", "최근 실거래 미입력 — 가격 괴리 계산 불가");
  }
  return items;
}

/** 카드 핵심 리스크 최대 2개 (기존 동작 유지). */
export function deckRisks(entry: DeckEntry, now: Date = new Date()): string[] {
  return deckRiskItems(entry, now)
    .slice(0, 2)
    .map((r) => r.text);
}

/**
 * 카드 앞면 리스크 최대 2개. 앞면 칩이 이미 말한 종류(현금 부족·
 * 가격 괴리·현재 매물/호가 미확인)는 빼고 다음 순위를 보여준다.
 */
export function deckFrontRisks(
  entry: DeckEntry,
  now: Date = new Date(),
): DeckRiskItem[] {
  return deckRiskItems(entry, now)
    .filter(
      (r) =>
        r.kind !== "shortfall" && r.kind !== "gap" && r.kind !== "listingUnknown",
    )
    .slice(0, 2);
}

/** 괴리 칩 문구: "괴리 +13.6% (보정 +1.1%)". 보정 수치가 없으면 괴리만. */
export function gapChipText(candidate: {
  gapPct: number;
  gapNote?: string;
}): string {
  const base = `괴리 ${gapText(candidate.gapPct)}`;
  const note = candidate.gapNote?.trim();
  if (!note) return base;
  const m = /([+-]?\d+(?:\.\d+)?%)/.exec(note);
  return m ? `${base} (보정 ${m[1]})` : base;
}

/** 실거래일 "2026-11-20" → "26.11". 읽을 수 없으면 빈 문자열. */
export function tradeYearMonth(lastTradeDate: string): string {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(lastTradeDate.trim());
  return m ? `${m[1].slice(2)}.${m[2]}` : "";
}

/**
 * 임장 순서 제안: 고른 집을 보정 전 괴리 기준 가격 괴리 낮은 순 → 부족액 적은 순 →
 * 역 가까운 순으로 정렬한다. 실거래 미입력은 괴리 비교에서 뒤로.
 * 동선(가까운 순 묶기)은 지도에서 봐야 하므로 여기서 단정하지 않는다.
 */
export function visitOrder(entries: DeckEntry[]): DeckEntry[] {
  // 실거래 제안 카드는 기준가가 실거래라 괴리 미확인 — 0%로 앞세우지 않는다.
  const gapOf = (e: DeckEntry) =>
    hasKnownGap(e.candidate) ? e.candidate.gapPct : Number.POSITIVE_INFINITY;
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

/**
 * 목적격 조사 "을"/"를": 이름의 마지막 한글 음절 받침으로 고른다.
 * 마지막 글자가 숫자·괄호 등이면 앞쪽 마지막 한글 음절을 기준으로
 * 하고(예: "신동아아파트1" → 트 받침 없음 → "를"), 한글 음절이
 * 아예 없으면 "을(를)"로 둔다.
 */
export function objectParticle(name: string): "을" | "를" | "을(를)" {
  for (let i = name.length - 1; i >= 0; i -= 1) {
    const code = name.charCodeAt(i);
    if (code >= 0xac00 && code <= 0xd7a3) {
      return (code - 0xac00) % 28 !== 0 ? "을" : "를";
    }
  }
  return "을(를)";
}

/** 덱 진행: 아직 판정 안 한 첫 카드 위치. 전부 판정했으면 길이와 같다. */
/**
 * 담은 집(keptIds)을 기준으로 다시 읽은 판정. 한 장씩에서 고른 집과 목록의
 * 담은 집이 따로 놀지 않게, 담겨 있으면 "save", 고른 뒤 목록에서 지웠으면
 * "pass"다. keptIds가 없으면(직접 추가한 내 후보를 추리는 중) 판정 그대로.
 */
export function deckDecisions(
  stored: Record<string, DeckDecision>,
  keptIds?: ReadonlySet<string>,
): Record<string, DeckDecision> {
  if (!keptIds) return stored;
  const out: Record<string, DeckDecision> = {};
  for (const [id, decision] of Object.entries(stored))
    out[id] = decision === "save" && !keptIds.has(id) ? "pass" : decision;
  for (const id of keptIds) out[id] = "save";
  return out;
}

/**
 * 되돌릴 판정의 id. 되돌리면 담은 집에서도 빠지므로, 이번에 고른 집만
 * 되돌린다(keptHere). 전에 담아 메모까지 적어 둔 집이 ↩ 한 번에 사라지면 안 된다.
 */
export function deckUndoId(
  history: string[],
  entries: DeckEntry[],
  decisions: Record<string, DeckDecision>,
  keptHere: ReadonlySet<string>,
): string | undefined {
  const shown = new Set(entries.map((e) => e.candidate.id));
  return [...history]
    .reverse()
    .find(
      (id) =>
        shown.has(id) &&
        !(isDiscoverCandidateId(id) && decisions[id] === "save" && !keptHere.has(id)),
    );
}

/**
 * 다 본 뒤의 안내 한 줄. 비교표가 이미 아래에 있으면 거기 있다고 말하고,
 * 되돌리기는 누를 수 있을 때만 권한다.
 */
export function deckEndHint(savedCount: number, canUndo: boolean): string {
  if (savedCount >= 2) return "아래에서 비교표와 임장 순서를 볼 수 있습니다.";
  const more = "2곳 이상 담으면 비교표와 임장 순서가 열립니다.";
  return canUndo ? `${more} 되돌리기로 다시 볼 수 있습니다.` : more;
}

export function deckIndex(
  entries: DeckEntry[],
  decisions: Record<string, DeckDecision>,
): number {
  const at = entries.findIndex((e) => !decisions[e.candidate.id]);
  return at === -1 ? entries.length : at;
}
