// 홈 결론의 기준 후보 선택. 목록·지도와 같은 지역 판정을 쓴다.
// 결론은 고른 지역 안의 후보만으로 계산한다. 지역을 확인할 수 없는
// 후보(주소 미입력 등)는 결론 분모에 넣지 않는다 — 다른 지역 후보로
// 결론을 내는 것보다 "아직 비교할 집이 없어요"가 정직하다.

import type { Candidate } from "./data.ts";
import { candidateMatchesPrefs, type SearchPrefs } from "./find.ts";

/** 후보가 고른 지역 안에 있는가. 지역 위반·미확인이면 false. */
export function candidateInChosenRegion(
  candidate: Candidate,
  prefs: SearchPrefs,
): boolean {
  const match = candidateMatchesPrefs(candidate, prefs);
  const regionFailure = match.failures.some(
    (f) => f.code === "match:region-outside",
  );
  const regionUnknown = match.unknowns.some(
    (u) => u.code === "match:region-unknown",
  );
  return !regionFailure && !regionUnknown;
}

export interface HomeFocus {
  /** 결론 기준 후보 (고른 지역 안) */
  candidates: Candidate[];
  /** "내 후보" | "예시 후보" | "후보 없음" */
  kind: string;
  /** 예시 후보가 지역 불일치로 결론에서 빠졌는가 */
  exampleExcludedByRegion: boolean;
}

/**
 * 홈 결론 기준 후보를 고른다.
 * 내 후보 중 고른 지역 안의 것이 있으면 그걸, 없으면 예시 후보 중
 * 고른 지역 안의 것을 쓴다. 둘 다 없으면 빈 배열이다.
 */
export function selectHomeFocus(
  activeCandidates: Candidate[],
  prefs: SearchPrefs,
): HomeFocus {
  const inRegion = activeCandidates.filter((c) =>
    candidateInChosenRegion(c, prefs),
  );
  const myInRegion = inRegion.filter((c) => c.id.startsWith("custom-"));
  const exampleInRegion = inRegion.filter((c) => !c.id.startsWith("custom-"));
  const exampleTotal = activeCandidates.filter(
    (c) => !c.id.startsWith("custom-"),
  ).length;
  if (myInRegion.length > 0) {
    return { candidates: myInRegion, kind: "내 후보", exampleExcludedByRegion: false };
  }
  if (exampleInRegion.length > 0) {
    return {
      candidates: exampleInRegion,
      kind: "예시 후보",
      exampleExcludedByRegion: false,
    };
  }
  return {
    candidates: [],
    kind: "후보 없음",
    exampleExcludedByRegion: exampleTotal > 0,
  };
}
