// 찾기 예산 범위 슬라이더의 순수 로직.
//
// 항공사 시간 필터처럼 양쪽 손잡이를 드래그해 예산 범위를 정한다.
// 트랙 구간은 앱 계산 기준 상한을 오른쪽 끝으로 하고, 왼쪽 끝은
// 상한의 70% 아래로 내려가지 않는다. 사람은 보통 살 수 있는 최상
// 금액 근처를 원하고 훨씬 낮은 금액은 선호하지 않으므로, 범위를
// 0부터 넓게 열지 않는다. 구간 밖 금액은 직접 입력으로만 정한다.
//
// 하한·상한 모두 0이면 무관이다. 손잡이가 트랙 끝에 닿아 있어도
// 기존 무관 조건이 몰래 좁아지면 안 되므로, 끝 위치의 확정 규칙은
// commitBudgetRange가 맡는다. node 테스트가 직접 import할 수 있게
// erasable 문법만 쓴다.

/** 드래그·키보드 한 칸(만원). */
export const BUDGET_RANGE_STEP_MAN = 500;
/** PageUp/PageDown 한 번에 움직이는 칸 수. */
export const BUDGET_RANGE_PAGE_STEPS = 4;
/** 트랙 왼쪽 끝이 상한에서 차지하는 비율. */
export const BUDGET_RANGE_FLOOR_RATIO = 0.7;

export interface BudgetRangeDomain {
  /** 트랙 왼쪽 끝(만원). 상한의 70% 이상인 500만원 단위 값. */
  floorMan: number;
  /** 트랙 오른쪽 끝(만원). 앱 계산 기준 상한 그대로. */
  ceilingMan: number;
}

/** 상한으로 트랙 구간을 만든다. 상한을 계산할 수 없으면 null. */
export function budgetRangeDomain(
  ceilingMan: number | undefined,
): BudgetRangeDomain | null {
  if (ceilingMan === undefined || !Number.isFinite(ceilingMan) || ceilingMan <= 0)
    return null;
  const ceiling = Math.round(ceilingMan);
  const floorMan = Math.min(
    ceiling,
    Math.ceil((ceiling * BUDGET_RANGE_FLOOR_RATIO) / BUDGET_RANGE_STEP_MAN) *
      BUDGET_RANGE_STEP_MAN,
  );
  return { floorMan, ceilingMan: ceiling };
}

export function clampBudgetValue(
  valueMan: number,
  domain: BudgetRangeDomain,
): number {
  return Math.min(domain.ceilingMan, Math.max(domain.floorMan, valueMan));
}

/** 값을 500만원 단위로 맞추고 트랙 구간 안으로 자른다. */
export function snapBudgetValue(
  valueMan: number,
  domain: BudgetRangeDomain,
): number {
  const snapped =
    Math.round(valueMan / BUDGET_RANGE_STEP_MAN) * BUDGET_RANGE_STEP_MAN;
  return clampBudgetValue(snapped, domain);
}

/** 트랙 위 위치 비율(0~1)을 금액으로 바꾼다. */
export function budgetValueAtRatio(
  ratio: number,
  domain: BudgetRangeDomain,
): number {
  const clamped = Math.min(1, Math.max(0, ratio));
  return snapBudgetValue(
    domain.floorMan + clamped * (domain.ceilingMan - domain.floorMan),
    domain,
  );
}

/** 금액의 트랙 위 위치 비율(0~1). 구간 밖 값은 끝에 붙는다. */
export function budgetRatioOf(
  valueMan: number,
  domain: BudgetRangeDomain,
): number {
  if (domain.ceilingMan <= domain.floorMan) return 1;
  return (
    (clampBudgetValue(valueMan, domain) - domain.floorMan) /
    (domain.ceilingMan - domain.floorMan)
  );
}

export interface BudgetRangeValues {
  /** 찾기 예산 하한(만원). 0 = 하한 없음. */
  budgetMinMan: number;
  /** 찾기 예산 상한(만원). 0 = 무관. */
  budgetMan: number;
}

/**
 * 슬라이더 손잡이 위치를 조건 값으로 확정한다.
 *
 * - 손잡이를 실제로 움직여 끝까지 되돌린 경우에만 끝값을 명시
 *   조건으로 확정한다(왼쪽 끝 = 하한 그 금액 이상, 오른쪽 끝 =
 *   상한까지). 움직인 적 없는 무관 조건은 끝에 닿아 있어도
 *   무관 그대로다 — 저장된 기본값이 몰래 좁아지지 않게.
 * - 하한이 상한을 넘지 않게 맞춘다.
 */
export function commitBudgetRange(
  prev: BudgetRangeValues,
  next: { minMan: number; maxMan: number },
  domain: BudgetRangeDomain,
  moved: { min: boolean; max: boolean },
): BudgetRangeValues {
  let budgetMinMan: number;
  if (next.minMan > domain.floorMan) budgetMinMan = next.minMan;
  else if (moved.min) budgetMinMan = domain.floorMan;
  else budgetMinMan = prev.budgetMinMan;

  let budgetMan: number;
  if (next.maxMan < domain.ceilingMan) budgetMan = next.maxMan;
  else if (moved.max) budgetMan = domain.ceilingMan;
  else budgetMan = prev.budgetMan;

  if (budgetMinMan > 0 && budgetMan > 0 && budgetMinMan > budgetMan) {
    budgetMinMan = budgetMan;
  }
  return { budgetMinMan, budgetMan };
}

/**
 * 조건 값을 손잡이 표시 위치로 바꾼다. 무관(0)이면 트랙 끝에,
 * 구간 밖 직접 입력값이면 가까운 끝에 붙여 보여준다(값 자체는
 * 라벨·직접 입력칸에 그대로 남는다).
 */
export function budgetHandleValues(
  values: BudgetRangeValues,
  domain: BudgetRangeDomain,
): { minMan: number; maxMan: number } {
  return {
    minMan:
      values.budgetMinMan > 0
        ? clampBudgetValue(values.budgetMinMan, domain)
        : domain.floorMan,
    maxMan:
      values.budgetMan > 0
        ? clampBudgetValue(values.budgetMan, domain)
        : domain.ceilingMan,
  };
}
