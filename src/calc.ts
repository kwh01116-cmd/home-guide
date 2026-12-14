// 순수 계산 함수 — 앱 전체의 단일 계산 원천. 단위는 전부 만원.
//
// 모델 전제 (ASSUMPTIONS로도 export해 화면에서 그대로 공개한다):
// - 서울·규제지역·생애최초가 기본 전제다. 조건(Conditions)으로 바꿀 수 있다.
// - LTV: 규제지역 생애최초 70%, 규제지역 비생애최초 40%, 비규제 70%.
// - DSR 상한: 소득 비례 보수 환산값(기준소득 → 42,300만원)을 기준금리 유형(변동, 스트레스 가산 +3.00%p) 값으로 고정하고,
//   다른 금리 유형은 원리금균등 환산 비율로 조정한다. 순수 원리금 환산
//   (연소득 6,000만·약정 4.5%+스트레스 3.0%p·30년·DSR 40%)은 약 2.86억으로
//   이 모델의 2.538억보다 크다 — 은행 심사·소득 인정 변수를 감안해 낮게
//   잡은 보수값임을 화면에 공개한다.
// - 기존대출: 잔액 전액이 DSR 대출상한을 잠식한다고 가정해 상한에서
//   명시적으로 차감한다(보수적). 실제 잠식은 기존대출 금리·만기·상환방식에
//   따라 이보다 작을 수 있다.
// - 필요현금: 후보 평가(evaluateCandidate)와 조건 기준 상한
//   (ceilingForConditions)은 취득세(생애최초 감면 반영)·지방교육세·
//   중개보수(부가세 포함) 추정을 포함한다. 등기·채권할인·인지 등
//   부대비용(약 250~380만원대, 가이드 카드 참고)은 포함하지 않는다.
//   포함 여부와 금액은 결과 필드로 분리해 반환한다.
// - 방공제(서울 5,500만원)는 면제(MCI·MCG)를 전제한다. 차감되면 대출이
//   그만큼 줄고 필요현금이 그만큼 는다.
// - 주택가격별 대출상한(규제지역): 15억 이하 6억 / 15억 초과~25억 4억 /
//   25억 초과 2억.

export const ASSUMPTIONS = {
  regionLabel: "서울",
  regulated: true,
  firstHome: true,
  /** 약정금리 가정(%) */
  contractRatePct: 4.5,
  /** 스트레스 DSR 가산 기본값(%p, 변동금리·수도권/규제지역) */
  stressAddonPp: 3.0,
  /** 만기(년) */
  termYears: 30,
  /** DSR 상한 비율 */
  dsrRatio: 0.4,
  /** 규제지역 생애최초 LTV */
  ltvFirstHomeRegulated: 0.7,
  /** 규제지역 비생애최초 LTV */
  ltvRegulated: 0.4,
  /** 비규제지역 LTV */
  ltvNonRegulated: 0.7,
  /** 서울 방공제(만원). 모델은 면제 전제. */
  bangGongjeSeoulMan: 5_500,
  /** 생애최초 취득세 감면 한도(만원), 주택가격 12억 이하 */
  firstHomeTaxReliefMan: 200,
  firstHomeTaxReliefPriceCapMan: 120_000,
  /** 기준일 */
  asOf: "2026-12-14",
} as const;

/** 화면 공개용 전제 설명. 숫자를 바꾸면 여기도 같이 바뀐다. */
export const ASSUMPTION_TEXT =
  `서울·규제지역·생애최초 전제 · LTV ${ASSUMPTIONS.ltvFirstHomeRegulated * 100}% · ` +
  `DSR ${ASSUMPTIONS.dsrRatio * 100}% (약정 ${ASSUMPTIONS.contractRatePct}%+스트레스 ` +
  `${ASSUMPTIONS.stressAddonPp.toFixed(2)}%p, ${ASSUMPTIONS.termYears}년, 보수 환산) · ` +
  `기존대출은 상한에서 전액 차감 가정 · 필요현금에 취득세·중개 추정 포함` +
  `(등기·채권 등 부대비용 제외) · 방공제 면제 전제 · ${ASSUMPTIONS.asOf} 기준`;

export const LTV = ASSUMPTIONS.ltvFirstHomeRegulated;
export const DSR_CAP_AT_INCOME_1EOK_MAN = 42_300;
export const REFERENCE_INCOME_MAN = 10_000;

/** 금리 유형별 스트레스 가산(%p). loan 대시보드와 같은 값을 쓴다. */
export const RATE_TYPES = [
  { id: "variable", name: "변동", stressAddonPp: 3.0 },
  { id: "mixed5", name: "혼합 5년", stressAddonPp: 2.4 },
  { id: "periodic5", name: "주기 5년", stressAddonPp: 1.2 },
  { id: "fixed", name: "고정", stressAddonPp: 0 },
] as const;

export type Region = "seoul" | "capital" | "other";
export type ConditionsSource = "example" | "user";

export interface Conditions {
  cashMan: number;
  incomeMan: number;
  existingDebtMan: number;
  /** 월 저축 가능액(만원). 저축 경로 도달 기간 계산용. */
  monthlySavingMan?: number;
  region?: Region;
  regulated?: boolean;
  firstHome?: boolean;
}

export interface ResolvedConditions {
  cashMan: number;
  incomeMan: number;
  existingDebtMan: number;
  monthlySavingMan: number;
  region: Region;
  regulated: boolean;
  firstHome: boolean;
}

// 공개용 예시값이다. 실제 사용자는 내 조건 탭에서 본인 값으로 바꾼다.
export const DEFAULT_CONDITIONS: ResolvedConditions = {
  cashMan: 5_000,
  incomeMan: 6_000,
  existingDebtMan: 0,
  monthlySavingMan: 200,
  region: "seoul",
  regulated: true,
  firstHome: true,
};

const nonNeg = (v: number | undefined, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : fallback;

/** 누락된 전제를 기본 전제(서울·규제·생애최초)로 채운다. */
export function resolveConditions(c: Conditions): ResolvedConditions {
  return {
    cashMan: nonNeg(c.cashMan, 0),
    incomeMan: nonNeg(c.incomeMan, 0),
    existingDebtMan: nonNeg(c.existingDebtMan, 0),
    monthlySavingMan: nonNeg(c.monthlySavingMan, DEFAULT_CONDITIONS.monthlySavingMan),
    region: c.region ?? DEFAULT_CONDITIONS.region,
    regulated: c.regulated ?? DEFAULT_CONDITIONS.regulated,
    firstHome: c.firstHome ?? DEFAULT_CONDITIONS.firstHome,
  };
}

/** 조건 전제에 따른 LTV. */
export function ltvFor(conditions: Conditions): number {
  const c = resolveConditions(conditions);
  if (!c.regulated) return ASSUMPTIONS.ltvNonRegulated;
  return c.firstHome
    ? ASSUMPTIONS.ltvFirstHomeRegulated
    : ASSUMPTIONS.ltvRegulated;
}

/** 주택가격별 대출상한(만원). 비규제지역은 상한 없음(Infinity). */
export function priceLoanCapMan(priceMan: number, regulated = true): number {
  if (!regulated || !Number.isFinite(priceMan)) return Infinity;
  if (priceMan <= 150_000) return 60_000;
  if (priceMan <= 250_000) return 40_000;
  return 20_000;
}

/** 원리금균등 월상환액 1만원당 대출 원금(만원). 금리 유형 비율 환산용. */
function annuityFactor(ratePct: number, termYears = ASSUMPTIONS.termYears): number {
  const r = ratePct / 100 / 12;
  const n = termYears * 12;
  if (r <= 0) return n;
  return (1 - Math.pow(1 + r, -n)) / r;
}

/**
 * 소득 기준 DSR 대출상한(만원, 기존대출 차감 전).
 * 변동(스트레스 +3.00%p) 기준 보수 환산값을 소득 비례로 스케일하고,
 * 다른 금리 유형은 원리금균등 환산 비율로 조정한다.
 * 예: 소득 6,000만원 → 변동 25,380 / 혼합 26,945 / 주기 30,576 / 고정 35,024.
 */
export function dsrCapMan(
  incomeMan: number,
  stressAddonPp: number = ASSUMPTIONS.stressAddonPp,
): number {
  if (!Number.isFinite(incomeMan) || incomeMan <= 0) return 0;
  const base = (DSR_CAP_AT_INCOME_1EOK_MAN * incomeMan) / REFERENCE_INCOME_MAN;
  const ratio =
    annuityFactor(ASSUMPTIONS.contractRatePct + stressAddonPp) /
    annuityFactor(ASSUMPTIONS.contractRatePct + ASSUMPTIONS.stressAddonPp);
  return Math.round(base * ratio);
}

/**
 * 기존대출 차감 후 유효 DSR 상한(만원).
 * 보수적 가정: 기존대출 잔액 전액이 상한을 잠식한다.
 */
export function effectiveDsrCapMan(
  conditions: Conditions,
  stressAddonPp: number = ASSUMPTIONS.stressAddonPp,
): number {
  const c = resolveConditions(conditions);
  return Math.max(0, dsrCapMan(c.incomeMan, stressAddonPp) - c.existingDebtMan);
}

/** 가격 대비 대출 가능액: LTV·DSR 상한·가격별 상한 중 가장 작은 쪽. */
export function loanFor(
  priceMan: number,
  capMan: number = DSR_CAP_AT_INCOME_1EOK_MAN,
  conditions?: Conditions,
): number {
  if (!Number.isFinite(priceMan) || priceMan <= 0) return 0;
  const ltv = conditions ? ltvFor(conditions) : LTV;
  const regulated = conditions ? resolveConditions(conditions).regulated : true;
  return Math.min(
    Math.round(priceMan * ltv),
    Math.max(0, capMan),
    priceLoanCapMan(priceMan, regulated),
  );
}

/** 취득세율(1주택 유상거래, 지방교육세 별도). */
export function acquisitionTaxRate(priceMan: number): number {
  if (priceMan <= 60_000) return 0.01;
  if (priceMan <= 90_000) return (priceMan / 10_000) * (2 / 3) / 100 - 0.03;
  return 0.03;
}

/** 중개보수 상한요율(주택 매매). */
export function brokerageRate(priceMan: number): number {
  if (priceMan < 5_000) return 0.006;
  if (priceMan < 20_000) return 0.005;
  if (priceMan < 90_000) return 0.004;
  if (priceMan < 120_000) return 0.005;
  if (priceMan < 150_000) return 0.006;
  return 0.007;
}

export interface ClosingCosts {
  /** 취득세(생애최초 감면 반영, 만원) */
  acquisitionTaxMan: number;
  /** 지방교육세 추정(취득세 본세의 10%, 만원) */
  localEducationTaxMan: number;
  /** 중개보수 추정(부가세 10% 포함, 만원) */
  brokerageMan: number;
  totalMan: number;
  /** 등기·채권할인·인지 등 부대비용은 포함하지 않는다. */
  excludesRegistrationCosts: true;
}

/**
 * 세금·수수료 추정: 취득세(생애최초 감면 최대 200만원, 12억 이하)
 * + 지방교육세 + 중개보수(부가세 포함). 등기·채권 등 부대비용 제외.
 */
export function closingCosts(priceMan: number, conditions?: Conditions): ClosingCosts {
  const zero: ClosingCosts = {
    acquisitionTaxMan: 0,
    localEducationTaxMan: 0,
    brokerageMan: 0,
    totalMan: 0,
    excludesRegistrationCosts: true,
  };
  if (!Number.isFinite(priceMan) || priceMan <= 0) return zero;
  const c = conditions ? resolveConditions(conditions) : DEFAULT_CONDITIONS;
  const grossTax = priceMan * acquisitionTaxRate(priceMan);
  const relief =
    c.firstHome && priceMan <= ASSUMPTIONS.firstHomeTaxReliefPriceCapMan
      ? Math.min(ASSUMPTIONS.firstHomeTaxReliefMan, grossTax)
      : 0;
  const acquisitionTaxMan = Math.round(grossTax - relief);
  const localEducationTaxMan = Math.round(grossTax * 0.1);
  const brokerageMan = Math.round(priceMan * brokerageRate(priceMan) * 1.1);
  return {
    acquisitionTaxMan,
    localEducationTaxMan,
    brokerageMan,
    totalMan: acquisitionTaxMan + localEducationTaxMan + brokerageMan,
    excludesRegistrationCosts: true,
  };
}

export function closingCostsMan(priceMan: number, conditions?: Conditions): number {
  return closingCosts(priceMan, conditions).totalMan;
}

export interface CashOptions {
  /** true면 취득세·중개 추정을 필요현금에 포함한다. 기본 false(기존 호출 호환). */
  includeClosingCosts?: boolean;
  conditions?: Conditions;
}

/** 필요현금 = 가격 - 대출 (+ 선택 시 세금·수수료 추정). */
export function requiredCashMan(
  priceMan: number,
  capMan: number = DSR_CAP_AT_INCOME_1EOK_MAN,
  options: CashOptions = {},
): number {
  if (!Number.isFinite(priceMan) || priceMan <= 0) return 0;
  const equity = priceMan - loanFor(priceMan, capMan, options.conditions);
  return options.includeClosingCosts
    ? equity + closingCostsMan(priceMan, options.conditions)
    : equity;
}

/** 부족액 = max(0, 필요현금 - 보유현금). */
export function shortfallMan(
  priceMan: number,
  cashMan: number,
  capMan: number = DSR_CAP_AT_INCOME_1EOK_MAN,
  options: CashOptions = {},
): number {
  return Math.max(
    0,
    requiredCashMan(priceMan, capMan, options) - Math.max(0, cashMan),
  );
}

export interface CeilingOptions extends CashOptions {
  ltv?: number;
}

/**
 * 매수 상한(만원).
 * 세금·수수료 제외 시: 현금 + min(현금/(1-LTV)*LTV, DSR 상한).
 * 포함 시: 필요현금(세금·중개 포함)이 현금과 같아지는 가격을 이분탐색한다.
 * 예시(현금 5,000만, 소득 6,000만): 제외 16,667만 / 포함 16,315만.
 */
export function ceilingMan(
  cashMan: number,
  capMan: number = DSR_CAP_AT_INCOME_1EOK_MAN,
  options: CeilingOptions = {},
): number {
  const cash = Math.max(0, cashMan);
  if (cash === 0) return 0;
  const ltv = options.ltv ?? (options.conditions ? ltvFor(options.conditions) : LTV);
  if (!options.includeClosingCosts) {
    return Math.round(cash + Math.min((cash / (1 - ltv)) * ltv, Math.max(0, capMan)));
  }
  // 필요현금은 가격에 단조증가하므로 이분탐색이 성립한다.
  let lo = 0;
  let hi = Math.max(1, cash + Math.max(0, capMan));
  while (requiredCashMan(hi, capMan, options) <= cash && hi < 100_000_000) {
    hi *= 2;
  }
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (requiredCashMan(mid, capMan, options) <= cash) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** 조건 기준 매수 상한: 기존대출 차감 + 세금·중개 추정 포함. */
export function ceilingForConditions(conditions: Conditions): number {
  const c = resolveConditions(conditions);
  return ceilingMan(c.cashMan, effectiveDsrCapMan(c), {
    includeClosingCosts: true,
    conditions: c,
  });
}

export interface CandidateEval {
  loanMan: number;
  /** 필요현금(취득세·중개 추정 포함) */
  requiredCashMan: number;
  /** 필요현금(세금·수수료 제외) */
  requiredCashExclCostsMan: number;
  /** 세금·수수료 추정액(등기·채권 등 부대비용 제외) */
  closingCostsMan: number;
  includesClosingCosts: true;
  /** 부족액(세금·중개 포함 기준) */
  shortfallMan: number;
  shortfallExclCostsMan: number;
  /** 세금·중개 포함 기준으로 지금 살 수 있는가 */
  affordable: boolean;
  affordableExclCosts: boolean;
  dsrCapMan: number;
  /** 기존대출 차감 후 유효 상한 */
  effectiveCapMan: number;
  /** 기존대출로 차감된 금액(전액 차감 가정) */
  debtDeductionMan: number;
  ltv: number;
}

export function evaluateCandidate(priceMan: number, conditions: Conditions): CandidateEval {
  const c = resolveConditions(conditions);
  const cap = dsrCapMan(c.incomeMan);
  const effectiveCap = Math.max(0, cap - c.existingDebtMan);
  const costs = closingCostsMan(priceMan, c);
  const requiredExcl = requiredCashMan(priceMan, effectiveCap, { conditions: c });
  const required = requiredExcl + costs;
  const shortfall = Math.max(0, required - c.cashMan);
  const shortfallExcl = Math.max(0, requiredExcl - c.cashMan);
  return {
    loanMan: loanFor(priceMan, effectiveCap, c),
    requiredCashMan: required,
    requiredCashExclCostsMan: requiredExcl,
    closingCostsMan: costs,
    includesClosingCosts: true,
    shortfallMan: shortfall,
    shortfallExclCostsMan: shortfallExcl,
    affordable: shortfall === 0 && priceMan > 0,
    affordableExclCosts: shortfallExcl === 0 && priceMan > 0,
    dsrCapMan: cap,
    effectiveCapMan: effectiveCap,
    debtDeductionMan: Math.min(cap, c.existingDebtMan),
    ltv: ltvFor(c),
  };
}

/* ---------------- 병목 진단 ---------------- */

export type Bottleneck = "cash" | "dsr" | "existingDebt";

export interface Diagnosis {
  ceilingMan: number;
  dsrCapMan: number;
  effectiveCapMan: number;
  debtDeductionMan: number;
  /** 현금만으로 LTV 한도까지 빌릴 때의 대출 여력(만원) */
  ltvLoanRoomMan: number;
  bottleneck: Bottleneck;
  bottleneckLabel: string;
  explanation: string;
}

/**
 * 병목 판정: 현금(LTV 자기자본) vs 소득 DSR 상한 vs 기존대출 차감.
 * - LTV 대출 여력이 유효 상한 이하 → 현금 병목
 * - 유효 상한이 먼저 묶이고, 기존대출이 없으면 묶이지 않았을 경우
 *   → 기존대출 병목
 * - 그 외 상한이 먼저 묶이면 → DSR 병목
 */
export function diagnose(conditions: Conditions): Diagnosis {
  const c = resolveConditions(conditions);
  const cap = dsrCapMan(c.incomeMan);
  const effectiveCap = Math.max(0, cap - c.existingDebtMan);
  const ltv = ltvFor(c);
  const ltvLoanRoomMan = Math.round((c.cashMan / (1 - ltv)) * ltv);

  let bottleneck: Bottleneck;
  let explanation: string;
  if (c.cashMan <= 0) {
    bottleneck = "cash";
    explanation = "현금이 없어 대출만으로는 살 수 없어요. 자기자본이 먼저예요.";
  } else if (effectiveCap < ltvLoanRoomMan && c.existingDebtMan > 0 && cap >= ltvLoanRoomMan) {
    bottleneck = "existingDebt";
    explanation =
      `기존대출 ${formatMan(c.existingDebtMan)} 전액 차감 가정이 상한을 ` +
      `${formatMan(cap)}에서 ${formatMan(effectiveCap)}로 줄여 병목이에요. ` +
      "실제 차감은 기존대출 금리·만기에 따라 더 작을 수 있어요.";
  } else if (effectiveCap < ltvLoanRoomMan) {
    bottleneck = "dsr";
    explanation =
      `소득 기준 대출상한 ${formatMan(effectiveCap)}` +
      (c.existingDebtMan > 0
        ? `(기존대출 ${formatMan(c.existingDebtMan)} 차감 후) `
        : " ") +
      "이 현금 기준 대출 여력보다 작아 병목이에요. 현금을 늘려도 대출은 고정이에요.";
  } else {
    bottleneck = "cash";
    explanation =
      "현금(자기자본)이 병목이에요. 현금이 늘면 LTV 범위에서 상한도 같이 늘어요.";
  }

  return {
    ceilingMan: ceilingForConditions(c),
    dsrCapMan: cap,
    effectiveCapMan: effectiveCap,
    debtDeductionMan: Math.min(cap, c.existingDebtMan),
    ltvLoanRoomMan,
    bottleneck,
    bottleneckLabel:
      bottleneck === "cash" ? "현금" : bottleneck === "dsr" ? "소득 대출상한(DSR)" : "기존대출",
    explanation,
  };
}

/* ---------------- 4경로 판정 ---------------- */

export type PathId = "now" | "save" | "jeonse" | "cheongyak";

export interface PathVerdict {
  id: PathId;
  name: string;
  verdict: string;
  ok: boolean;
  /** 핵심 숫자(만원). 없으면 null — 0으로 위장하지 않는다. */
  numberMan: number | null;
  numberLabel: string;
  detail: string;
}

/** 서울시 신혼 임차보증금 이자지원 전제(가이드 카드 기준): 대출 최대 3억, 보증금 90%. */
export const JEONSE_SUPPORT = {
  loanCapMan: 30_000,
  depositLoanRatio: 0.9,
  combinedIncomeLimitMan: 13_000,
} as const;

/**
 * 4경로(지금 사기·저축 후·전세 먼저·청약) 판정을 실제 입력으로 계산한다.
 * 후보가 없으면 부족액을 0으로 만들지 않고 null + '후보 없음'으로 반환한다.
 */
export function evaluatePaths(
  conditions: Conditions,
  candidatePricesMan: number[],
): PathVerdict[] {
  const c = resolveConditions(conditions);
  const evals = candidatePricesMan
    .filter((p) => Number.isFinite(p) && p > 0)
    .map((p) => evaluateCandidate(p, c));
  const affordableCount = evals.filter((e) => e.affordable).length;
  const cheapestShortfall =
    evals.length > 0 ? Math.min(...evals.map((e) => e.shortfallMan)) : null;

  const now: PathVerdict =
    evals.length === 0
      ? {
          id: "now",
          name: "지금 사기",
          verdict: "후보 없음",
          ok: false,
          numberMan: null,
          numberLabel: "후보 0곳",
          detail: "비교할 후보가 없어 판정할 수 없어요. 후보를 추가하거나 제외를 해제하세요.",
        }
      : {
          id: "now",
          name: "지금 사기",
          verdict: affordableCount > 0 ? "가능" : "불가",
          ok: affordableCount > 0,
          numberMan: affordableCount > 0 ? null : cheapestShortfall,
          numberLabel:
            affordableCount > 0
              ? `${affordableCount}곳 가능`
              : `가장 가까운 곳 부족 ${formatMan(cheapestShortfall ?? 0)}`,
          detail:
            affordableCount > 0
              ? "세금·중개 추정 포함 기준으로 지금 살 수 있는 후보가 있어요."
              : "세금·중개 추정 포함 기준, 모든 후보가 현금 부족이에요.",
        };

  let save: PathVerdict;
  if (evals.length === 0) {
    save = {
      id: "save",
      name: "저축 후 사기",
      verdict: "후보 없음",
      ok: false,
      numberMan: null,
      numberLabel: "후보 0곳",
      detail: "목표 후보가 없어 도달 기간을 계산할 수 없어요.",
    };
  } else if (cheapestShortfall === 0) {
    save = {
      id: "save",
      name: "저축 후 사기",
      verdict: "지금 가능",
      ok: true,
      numberMan: 0,
      numberLabel: "부족 없음",
      detail: "저축을 기다리지 않아도 되는 후보가 있어요.",
    };
  } else if (c.monthlySavingMan <= 0) {
    save = {
      id: "save",
      name: "저축 후 사기",
      verdict: "월저축 입력 필요",
      ok: false,
      numberMan: cheapestShortfall,
      numberLabel: `부족 ${formatMan(cheapestShortfall ?? 0)}`,
      detail: "월 저축 가능액을 입력하면 도달 기간을 계산해요.",
    };
  } else {
    const months = Math.ceil((cheapestShortfall ?? 0) / c.monthlySavingMan);
    save = {
      id: "save",
      name: "저축 후 사기",
      verdict: months <= 36 ? "현실적" : months <= 72 ? "장기" : "재검토",
      ok: months <= 72,
      numberMan: cheapestShortfall,
      numberLabel: `부족 ${formatMan(cheapestShortfall ?? 0)} · 약 ${months}개월`,
      detail: `월 ${formatMan(c.monthlySavingMan)} 저축 가정, 가격·금리 변동 제외.`,
    };
  }

  // 전세: 보증금의 90%까지 최대 3억 대출 전제 → 현금으로 감당 가능한 보증금 상한.
  const maxDepositByCash = Math.floor(c.cashMan / (1 - JEONSE_SUPPORT.depositLoanRatio));
  const maxDepositByLoan = Math.floor(
    JEONSE_SUPPORT.loanCapMan / JEONSE_SUPPORT.depositLoanRatio,
  );
  const maxDeposit = Math.min(maxDepositByCash, maxDepositByLoan);
  const jeonseIncomeOver = c.incomeMan > JEONSE_SUPPORT.combinedIncomeLimitMan;
  const jeonse: PathVerdict = {
    id: "jeonse",
    name: "전세 먼저",
    verdict: jeonseIncomeOver ? "이자지원 소득 초과" : c.cashMan > 0 ? "검토" : "현금 없음",
    ok: !jeonseIncomeOver && c.cashMan > 0,
    numberMan: c.cashMan > 0 ? maxDeposit : null,
    numberLabel: c.cashMan > 0 ? `보증금 약 ${formatMan(maxDeposit)}까지` : "현금 0",
    detail: jeonseIncomeOver
      ? "입력 소득만으로 신혼 이자지원 합산 소득 상한(1.3억)을 넘어요. 일반 전세대출은 별도 확인이 필요해요."
      : "신혼 이자지원(대출 최대 3억·보증금 90%) 전제 추정이에요. 합산 소득·혼인기간 등 자격 확인이 필요해요.",
  };

  const cheongyak: PathVerdict = {
    id: "cheongyak",
    name: "청약",
    verdict: "자격 확인",
    ok: false,
    numberMan: c.cashMan > 0 ? c.cashMan * 10 : null,
    numberLabel:
      c.cashMan > 0
        ? `계약금 10% 기준 분양가 ${formatMan(c.cashMan * 10)}까지`
        : "계약금 현금 없음",
    detail:
      "통장 가입기간·무주택·혼인기간 입력이 없어 자격은 판정하지 않아요. " +
      "당첨돼도 계약금·중도금 현금은 매수와 같은 병목이에요.",
  };

  return [now, save, jeonse, cheongyak];
}

/* ---------------- 정책대출 판정 ---------------- */

export interface PolicyLoanVerdict {
  id: string;
  name: string;
  /** 소득 상한(만원). 합산 기준인 상품은 note에 명시. */
  incomeLimitMan: number | null;
  priceLimitMan: number | null;
  loanLimitMan: number | null;
  /** 입력 소득만으로 본 판정. 합산 기준이면 배우자 소득 확인이 남는다. */
  incomeOk: boolean | null;
  verdict: string;
  note: string;
  source: string;
  asOf: string;
}

/**
 * 정책대출 소득 판정을 입력 소득으로 계산한다(고정 예시 문구 없음).
 * 입력 소득이 합산 상한을 넘으면 확정적으로 초과, 상한 안이면
 * '합산 확인 필요'를 남긴다. 가격·자산·출산 등 다른 요건은 판정하지 않는다.
 */
export function evaluatePolicyLoans(conditions: Conditions): PolicyLoanVerdict[] {
  const c = resolveConditions(conditions);
  const judge = (
    incomeLimitMan: number | null,
    extraNote: string,
  ): { incomeOk: boolean | null; verdict: string } => {
    if (incomeLimitMan === null) {
      return { incomeOk: null, verdict: `소득 기준 확인 필요 — ${extraNote}` };
    }
    if (c.incomeMan > incomeLimitMan) {
      return {
        incomeOk: false,
        verdict: `입력 소득 ${formatMan(c.incomeMan)}만으로 상한 ${formatMan(incomeLimitMan)} 초과`,
      };
    }
    return {
      incomeOk: true,
      verdict: `입력 소득 ${formatMan(c.incomeMan)}은 상한 ${formatMan(incomeLimitMan)} 안 — ${extraNote}`,
    };
  };

  const rows: Omit<PolicyLoanVerdict, "incomeOk" | "verdict">[] = [
    {
      id: "bogeumjari",
      name: "보금자리론",
      incomeLimitMan: 7_000,
      priceLimitMan: 60_000,
      loanLimitMan: c.firstHome ? 42_000 : 36_000,
      note: "부부합산 기본 상한 7,000만(신혼·자녀 수 따라 상향), 집값 6억 이하",
      source: "한국주택금융공사 보금자리론 업무처리기준(2026-07-20 개정)",
      asOf: "2026-12-14",
    },
    {
      id: "didimdol",
      name: "디딤돌대출",
      incomeLimitMan: c.firstHome ? 7_000 : null,
      priceLimitMan: 50_000,
      loanLimitMan: c.firstHome ? 24_000 : 20_000,
      note: c.firstHome
        ? "생애최초 합산 7,000만 이하(신혼 8,500만), 집값 5억 이하"
        : "생애최초가 아니면 소득 상한이 달라 공식 확인 필요, 집값 5억 이하",
      source: "주택도시기금 디딤돌대출 안내",
      asOf: "2026-12-13",
    },
    {
      id: "newborn",
      name: "신생아 특례 디딤돌",
      incomeLimitMan: 13_000,
      priceLimitMan: 90_000,
      loanLimitMan: 40_000,
      note: "합산 1.3억 이하(맞벌이 2억), 접수일 2년 내 출산 요건은 미입력이라 판정 안 함",
      source: "마이홈포털·주택도시기금 신생아 특례 안내",
      asOf: "2026-12-14",
    },
    {
      id: "youth-dream",
      name: "청년 주택드림대출",
      incomeLimitMan: 7_000,
      priceLimitMan: 60_000,
      loanLimitMan: 40_000,
      note: "청약 당첨 전제, 연령·통장 요건은 미입력이라 판정 안 함",
      source: "주택도시기금 청년 주택드림 안내",
      asOf: "2026-12-14",
    },
  ];

  return rows.map((row) => ({
    ...row,
    ...judge(
      row.incomeLimitMan,
      row.id === "newborn"
        ? "출산 요건 확인 필요"
        : row.id === "youth-dream"
          ? "청약 당첨·연령 확인 필요"
          : "부부합산 소득 확인 필요",
    ),
  }));
}

/** 70,000 → "7억", 56,500 → "5.65억", 16,667 → "1.67억", 5,000 → "5,000만원" */
export function formatMan(man: number): string {
  if (!Number.isFinite(man)) return "-";
  const sign = man < 0 ? "-" : "";
  const abs = Math.abs(Math.round(man));
  if (abs >= 10_000) {
    const eok = abs / 10_000;
    const text = Number.isInteger(eok) ? String(eok) : eok.toFixed(2).replace(/0$/, "");
    return `${sign}${text}억`;
  }
  return `${sign}${abs.toLocaleString("ko-KR")}만원`;
}

/** 70,000 → "70,000만원" (입력값 옆 환산 표기용 보조) */
export function formatManFull(man: number): string {
  if (!Number.isFinite(man)) return "-";
  return `${Math.round(man).toLocaleString("ko-KR")}만원`;
}
