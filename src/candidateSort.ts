// 후보 정렬 — 화면 문구와 실제 순서를 한곳에서 정한다.
// 호가순·상한 차이순은 부족액순과 사실상 같은 순서라 두지 않는다
// (상한은 후보마다 같고, 부족액은 가격에 단조롭게 붙는다).

export type CandidateSortId = "shortfall" | "gap" | "walk";

export const CANDIDATE_SORTS: { id: CandidateSortId; label: string }[] = [
  { id: "shortfall", label: "부족액 적은 순" },
  { id: "gap", label: "호가·실거래 차이 작은 순" },
  { id: "walk", label: "역 도보 짧은 순" },
];

export function candidateSortLabel(id: CandidateSortId): string {
  return CANDIDATE_SORTS.find((s) => s.id === id)?.label ?? CANDIDATE_SORTS[0]!.label;
}

export interface SortableCandidateEntry {
  candidate: {
    name: string;
    priceMan: number;
    gapPct: number;
    lastTradeMan: number;
    stationWalkMin: number;
  };
  eval: { shortfallMan: number };
}

/**
 * 정렬 사본을 반환한다. 괴리·도보 미입력은 뒤로 보내고,
 * 동률이면 부족액 → 가격 → 이름 순으로 안정적으로 가른다.
 */
export function sortCandidateEntries<T extends SortableCandidateEntry>(
  entries: T[],
  sortId: CandidateSortId,
): T[] {
  const keyOf = (e: T): number => {
    if (sortId === "gap") {
      return e.candidate.lastTradeMan > 0 ? e.candidate.gapPct : Number.POSITIVE_INFINITY;
    }
    if (sortId === "walk") {
      return e.candidate.stationWalkMin > 0
        ? e.candidate.stationWalkMin
        : Number.POSITIVE_INFINITY;
    }
    return e.eval.shortfallMan;
  };
  return [...entries].sort(
    (a, b) =>
      keyOf(a) - keyOf(b) ||
      a.eval.shortfallMan - b.eval.shortfallMan ||
      a.candidate.priceMan - b.candidate.priceMan ||
      a.candidate.name.localeCompare(b.candidate.name),
  );
}
