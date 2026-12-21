// 실거래 제안 거르기·대표 면적형 선택 (순수 로직).
//
// 목록(DiscoverPanel)과 한 장씩 덱이 같은 거르기 기준을 쓰도록 한곳에
// 모은다. 전에는 목록만 지역 상태(minAreaOn·knownTypeOn)로 40㎡ 미만·
// 유형 미확인 그룹을 숨겼고, App이 만드는 덱 재료에는 그 거르기가
// 적용되지 않아 15㎡·13㎡ 소형 단지가 덱 맨 앞에 나왔다. 그룹 정렬
// (부족액 오름차순)과 대표 선택(부족액 최소)이 싸고 작은 면적형을
// 앞세우는 구조라 거르기가 없으면 소형이 먼저 보인다.
//
// 계산·API·정렬 규칙은 바꾸지 않는다. 여기서 하는 일은 거르기와
// 대표 면적형 선택뿐이고, 부족액 비교는 호출 쪽이 넘긴다.
// node 테스트가 직접 import할 수 있게 erasable 문법만 쓴다.

import { classifyHousingType } from "./housingType.ts";

export const DISCOVER_MIN_AREA_SQM = 40;

export interface SuggestionVariantLike {
  name: string;
  areaSqm: number;
}

export interface SuggestionGroupLike<T extends SuggestionVariantLike> {
  variants: T[];
}

export interface SuggestionFilterOptions<T extends SuggestionVariantLike> {
  minAreaOn: boolean;
  knownTypeOn: boolean;
  minAreaSqm?: number;
  /** 부족액 오름차순 비교자. 대표 면적형 선택에 쓴다. */
  byShortfall?: (a: T, b: T) => number;
  /**
   * 대표 판정 방식.
   * - "overall"(목록 기존 동작): 부족액 최소 변형이 기준 미만이면 숨긴다.
   * - "atLeast"(덱): 기준 이상 변형이 하나라도 있으면 보여주고,
   *   대표는 기준 이상 변형 중 부족액 최소다. 없으면 그룹 제외.
   */
  representativeMode?: "overall" | "atLeast";
}

/** 그룹의 모든 면적형이 유형 미확인인가. */
export function isUnknownSuggestionGroup<T extends SuggestionVariantLike>(
  group: SuggestionGroupLike<T>,
): boolean {
  return group.variants.every(
    (s) => classifyHousingType(s.name, s.areaSqm).type === "unknown",
  );
}

/** 부족액이 가장 적은 변형 (기존 대표 선택과 동일). */
export function representativeOfGroup<T extends SuggestionVariantLike>(
  group: SuggestionGroupLike<T>,
  byShortfall: (a: T, b: T) => number,
): T {
  return [...group.variants].sort(byShortfall)[0]!;
}

/**
 * 기준 면적 이상 변형 중 부족액이 가장 적은 대표. 없으면 null이라
 * 호출 쪽이 그룹을 제외한다. 방수를 면적으로 추정하지 않는다.
 */
export function representativeAtLeast<T extends SuggestionVariantLike>(
  group: SuggestionGroupLike<T>,
  minAreaSqm: number,
  byShortfall: (a: T, b: T) => number,
): T | null {
  const eligible = group.variants.filter((s) => s.areaSqm >= minAreaSqm);
  if (eligible.length === 0) return null;
  return [...eligible].sort(byShortfall)[0]!;
}

/**
 * 기본 거르기로 이 그룹을 숨기는가. 목록 hiddenByFilter와 덱 재료
 * 거르기가 이 함수 하나를 공유한다.
 */
export function defaultSuggestionFilter<T extends SuggestionVariantLike>(
  group: SuggestionGroupLike<T>,
  opts: SuggestionFilterOptions<T>,
): boolean {
  if (opts.knownTypeOn && isUnknownSuggestionGroup(group)) return true;
  if (!opts.minAreaOn) return false;
  const minArea = opts.minAreaSqm ?? DISCOVER_MIN_AREA_SQM;
  if (opts.representativeMode === "atLeast") {
    if (!opts.byShortfall) {
      return !group.variants.some((s) => s.areaSqm >= minArea);
    }
    return representativeAtLeast(group, minArea, opts.byShortfall) === null;
  }
  // 목록 기존 동작: 대표(부족액 최소) 면적형이 기준 미만이면 숨긴다.
  // 비교자가 없으면 가장 작은 변형으로 보수적으로 본다.
  const representative = opts.byShortfall
    ? representativeOfGroup(group, opts.byShortfall)
    : [...group.variants].sort((a, b) => a.areaSqm - b.areaSqm)[0]!;
  return representative.areaSqm < minArea;
}
