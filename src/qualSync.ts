// 자격 입력은 하나다: App의 conditions. 계산기·내 정보·홈·방법이 같은 값을 읽고 쓴다.
// 여기는 그 사이를 옮기는 규칙만 둔다. 금리·한도·자격 기준은 calc/jeonse/jeonseCalc가 맡는다.

import {
  cashBreakdown,
  combinedIncomeOf,
  jeonseCalcInputFromConditions,
  resolveConditions,
  type Conditions,
  type ConditionsSource,
} from "./calc.ts";
import type { JeonseCalcInput, JeonseRegion } from "./jeonseCalc.ts";

/* ---------- 예시 숫자: 칸마다 따로 기억한다 ---------- */

export type ExampleField = "cashMan" | "incomeMan";
export const EXAMPLE_FIELDS: ExampleField[] = ["cashMan", "incomeMan"];

/** 하나라도 예시면 화면 전체는 예시로 본다. */
export const sourceOf = (fields: ExampleField[]): ConditionsSource =>
  fields.length > 0 ? "example" : "user";

/** 저장된 값 읽기. 칸별 기록이 없던 예전 저장분은 전체 표시를 따른다. */
export function parseExampleFields(
  value: unknown,
  source: ConditionsSource,
): ExampleField[] {
  if (source === "user") return [];
  if (!Array.isArray(value)) return [...EXAMPLE_FIELDS];
  const fields = EXAMPLE_FIELDS.filter((f) => value.includes(f));
  return fields.length > 0 ? fields : [...EXAMPLE_FIELDS];
}

/** 직접 넣었거나 값이 달라진 칸만 예시에서 뺀다. 다른 칸을 바꿔도 그대로다. */
export function nextExampleFields(
  prev: ExampleField[],
  before: Conditions,
  after: Conditions,
  touched: readonly string[] = [],
): ExampleField[] {
  const b = resolveConditions(before);
  const a = resolveConditions(after);
  const next = prev.filter((f) => !touched.includes(f) && a[f] === b[f]);
  return next.length === prev.length ? prev : next;
}

/** "예시 숫자 기준" / "소득만 예시 숫자 기준" / "내 숫자 기준" */
export function moneySourceLabel(fields: ExampleField[]): string {
  if (fields.length === 0) return "내 숫자";
  if (fields.length === EXAMPLE_FIELDS.length) return "예시 숫자";
  return fields[0] === "cashMan" ? "현금만 예시 숫자" : "소득만 예시 숫자";
}

/** 둘이 같이 보기 줄: 아직 예시인 칸을 말해 준다. 그 칸을 넣어야 보낼 수 있다. */
export function togetherNeedText(fields: ExampleField[]): string {
  const need =
    fields.length === EXAMPLE_FIELDS.length
      ? "현금과 연소득이"
      : fields[0] === "cashMan"
        ? "현금이"
        : "연소득이";
  return `${need} 아직 예시 숫자예요. 내 숫자로 넣으면 결론을 링크로 보낼 수 있어요.`;
}

/* ---------- 혼인 상태: 관련 칸을 함께 맞춘다 ---------- */

/**
 * 혼인신고일 → 혼인기간(년). 신고일은 저장하지 않으므로 7년이 지난 뒤는
 * 8로 올려, 7년째(확인 필요)와 섞이지 않게 한다.
 */
export function marriageYearsFrom(date: string, today: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  const years = Number(today.slice(0, 4)) - Number(date.slice(0, 4));
  const passed = today.slice(5) >= date.slice(5);
  const full = Math.max(0, passed ? years : years - 1);
  return full === 7 && today.slice(5) !== date.slice(5) ? 8 : full;
}

/** 혼인 상태를 바꾸면 신혼 여부도 같은 답이 되게 한다. */
export function withMarriage(
  conditions: Conditions,
  status: Conditions["marriageStatus"],
  years?: number,
): Conditions {
  const newlywed =
    status === "planned"
      ? true
      : status === "unmarried"
        ? false
        : status === "married" && years !== undefined
          ? years <= 7
          : undefined;
  return {
    ...conditions,
    marriageStatus: status,
    marriageYears: status === "married" ? years : undefined,
    newlywed,
    newlywedOrMultiChild: newlywed === true ? true : undefined,
    // 미혼은 부부 소득이 없다. 남겨 두면 다른 판정에 계속 더해진다.
    ...(status === "unmarried"
      ? { spouseIncomeMan: undefined, combinedIncomeMan: undefined }
      : {}),
  };
}

/** 혼인 상태로 정해지는 혼인신고 여부. 미혼·미입력이면 undefined */
export function registeredOf(conditions: Conditions): boolean | undefined {
  const status = conditions.marriageStatus;
  return status === "married" ? true : status === "planned" ? false : undefined;
}

/** 혼인신고 여부를 고르면 혼인 상태에도 같은 답을 적는다. */
export function withRegistered(
  conditions: Conditions,
  registered: boolean | undefined,
): Conditions {
  const c = resolveConditions(conditions);
  if (registeredOf(c) === registered) return conditions;
  if (registered === true) return withMarriage(c, "married");
  if (registered === false)
    return c.marriageStatus === "married" || c.newlywed === true
      ? withMarriage(c, "planned")
      : conditions;
  return c.marriageStatus === "unmarried" ? conditions : withMarriage(c, undefined);
}

/* ---------- 계산기 ↔ conditions ---------- */

/** 계산기에서 바꾸면 내 정보에도 적히는 칸. null은 지움이다. */
export interface QualPatch {
  /** 보유 현금(돌려받을 보증금·집 판 돈은 뺀 값) */
  heldCashMan?: number | null;
  applicantIncomeMan?: number | null;
  spouseIncomeMan?: number | null;
  marital?: "single" | "planned" | "married";
  /** 혼인신고일. 저장은 혼인기간(년)으로만 한다 */
  marriageDate?: string | null;
  ageYears?: number | null;
  homeless?: boolean;
  childrenCount?: number | null;
  netAssetsMan?: number | null;
}

/** 이 계산에만 쓰는 칸. 단지마다 따로 둔다 */
export type HouseEdit = Partial<
  Pick<JeonseCalcInput, "depositMan" | "region" | "exclusiveAreaM2">
>;
/** 이 계산에만 쓰는 칸. 단지가 달라도 이어진다 */
export type LoanEdit = Partial<
  Pick<
    JeonseCalcInput,
    | "applicationDate"
    | "guaranteeType"
    | "newbornBirthDate"
    | "youthSingleHousehold"
    | "militaryServiceMonths"
    | "preferential"
  >
>;

/** 화면을 나갔다 와도 남는 계산기 상태. 자격 값은 여기 두지 않는다. */
export interface CalcEdits {
  house: Record<string, HouseEdit>;
  loan: LoanEdit;
  /** 신고일과, 그 날짜로 적어 둔 혼인기간. 내 정보에서 기간이 바뀌면 버린다 */
  marriage?: { date: string; years: number | undefined };
  /** 지운 채로 둔 현금·소득. conditions는 빈칸을 못 담는다 */
  blank: Partial<Record<ExampleField, { value: number | null; base: number }>>;
}

export const emptyCalcEdits = (): CalcEdits => ({ house: {}, loan: {}, blank: {} });

export interface JeonseSeedValues {
  depositMan: number;
  areaM2?: number;
  region: JeonseRegion;
}

/** 계산기에 보이는 값 = conditions + 단지에서 온 값 + 이 계산에서만 바꾼 값 */
export function calcInputOf(
  conditions: Conditions,
  edits: CalcEdits,
  houseKey: string,
  seed: JeonseSeedValues | undefined,
  today: string,
): JeonseCalcInput {
  const c = resolveConditions(conditions);
  const base = jeonseCalcInputFromConditions(conditions, today);
  const held = (key: ExampleField) => {
    const blank = edits.blank[key];
    return blank && blank.base === c[key] ? blank : undefined;
  };
  const cash = held("cashMan");
  const income = held("incomeMan");
  const { marriage } = edits;
  const loan = { ...edits.loan };
  // 내 정보에서 자녀·혼인 상태가 바뀌면 거기에 딸린 답은 더 이상 맞지 않는다
  if (!c.childCount) delete loan.newbornBirthDate;
  if (c.marriageStatus !== "unmarried" || c.childCount) delete loan.youthSingleHousehold;
  return {
    ...base,
    ...(seed
      ? {
          depositMan: seed.depositMan,
          exclusiveAreaM2: seed.areaM2 ?? base.exclusiveAreaM2,
          region: seed.region,
        }
      : {}),
    ...(cash ? { cashMan: cash.value } : {}),
    ...(income ? { applicantIncomeMan: income.value } : {}),
    ...(marriage && c.marriageStatus === "married" && c.marriageYears === marriage.years
      ? { marriageDate: marriage.date }
      : {}),
    ...loan,
    ...edits.house[houseKey],
  };
}

/** 계산기 입력 → conditions. 바꾼 칸만 옮긴다. */
export function conditionsWithQual(
  conditions: Conditions,
  patch: QualPatch,
  today: string,
): Conditions {
  let c: Conditions = { ...resolveConditions(conditions) };
  if (patch.marital !== undefined) {
    const status =
      patch.marital === "single" ? "unmarried" : patch.marital;
    if (status !== c.marriageStatus) c = withMarriage(c, status);
  }
  if (patch.marriageDate !== undefined)
    c = withMarriage(
      c,
      "married",
      patch.marriageDate ? marriageYearsFrom(patch.marriageDate, today) : undefined,
    );
  if (typeof patch.heldCashMan === "number") c.cashMan = patch.heldCashMan;
  if (typeof patch.applicantIncomeMan === "number" || patch.spouseIncomeMan !== undefined) {
    // 합산을 직접 넣어 둔 경우: 배우자 몫으로 풀어 두 칸이 따로 움직이게 한다.
    const before = resolveConditions(conditions);
    const combined = combinedIncomeOf(before);
    if (
      c.combinedIncomeMan !== undefined &&
      combined !== undefined &&
      combined >= before.incomeMan
    ) {
      c.spouseIncomeMan = c.spouseIncomeMan ?? combined - before.incomeMan;
      c.combinedIncomeMan = undefined;
    }
    if (typeof patch.applicantIncomeMan === "number") c.incomeMan = patch.applicantIncomeMan;
    if (patch.spouseIncomeMan !== undefined) {
      c.spouseIncomeMan = patch.spouseIncomeMan ?? undefined;
      c.combinedIncomeMan = undefined;
    }
  }
  if (patch.ageYears !== undefined) c.ageYears = patch.ageYears ?? undefined;
  if (patch.childrenCount !== undefined) c.childCount = patch.childrenCount ?? undefined;
  if (patch.netAssetsMan !== undefined) c.netAssetsMan = patch.netAssetsMan ?? undefined;
  if (patch.homeless !== undefined)
    c.homeCount = patch.homeless ? 0 : Math.max(1, c.homeCount ?? 1);
  return c;
}

/** 현금 칸에 보일 값과, 따로 더해지는 돈(돌려받을 보증금·집 판 돈) */
export function cashParts(conditions: Conditions): { heldMan: number; extraMan: number } {
  const cash = cashBreakdown(conditions);
  return { heldMan: cash.heldMan, extraMan: cash.totalMan - cash.heldMan };
}

/** 두 conditions에서 달라진 칸만. 적용 전 초안에 같은 변경을 얹을 때 쓴다. */
export function changedConditions(before: Conditions, after: Conditions): Partial<Conditions> {
  const b = resolveConditions(before) as unknown as Record<string, unknown>;
  const a = resolveConditions(after) as unknown as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(a).filter((k) => a[k] !== b[k]).map((k) => [k, a[k]]),
  ) as Partial<Conditions>;
}
