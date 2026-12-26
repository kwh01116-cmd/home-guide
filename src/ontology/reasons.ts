// 정보 연결층 ①: 판정 사유·판정어 코드 레지스트리.
// 화면 문구(text)는 표시 전용이고, 분기는 code로만 한다.
// 사유마다 개념(concept)과 대표 카드(card)·해결 입력칸(inputs)을 고정해
// 두면 후속 단계의 '왜?'·'해결' 링크를 규칙으로 만들 수 있다.
// 카드가 아직 없는 사유는 card: null + cardPlannedStep으로 표시한다(⑨ 신설).

/** 판정 사유 코드. 부록 A 11계열, 방공제는 문장 성격대로 3개로 나눈다. */
export type ReasonCode =
  | "reason:credit-over-1eok"
  | "reason:jeonse-loan-holder"
  | "reason:land-permit"
  | "reason:valuation-missing"
  | "reason:bang-unconfirmed"
  | "reason:bang-amount-unknown"
  | "reason:bang-applied"
  | "reason:closing-costs-excluded"
  | "reason:home-count-missing"
  | "reason:temp-two-home-check"
  | "reason:area-missing"
  | "reason:heavy-tax-applied"
  | "reason:debt-type-unknown";

/** 계산이 낸 판정 사유 한 줄. text는 화면 표시 전용이다. */
export interface Reason {
  code: ReasonCode;
  text: string;
}

export interface ReasonLink {
  code: ReasonCode;
  /** 이 사유가 가리키는 개념 */
  concept: string;
  /** 개념의 대표 카드. 아직 없으면 null이고 cardPlannedStep에 신설 단계를 적는다. */
  card: string | null;
  cardPlannedStep?: string;
  /** 넣으면 사유가 사라지는 입력칸. 없으면 빈 배열(안내 문구만). */
  inputs: string[];
}

export const REASON_LINKS: Record<ReasonCode, ReasonLink> = {
  "reason:credit-over-1eok": {
    code: "reason:credit-over-1eok",
    concept: "concept:credit-over-1eok",
    card: "card:existing-debt",
    inputs: ["input:existingDebtType", "input:existingDebtLimitMan"],
  },
  "reason:jeonse-loan-holder": {
    code: "reason:jeonse-loan-holder",
    concept: "concept:jeonse-loan-holder-restriction",
    card: "card:jeonse-loan-holder",
    inputs: ["input:hasJeonseLoan"],
  },
  "reason:land-permit": {
    code: "reason:land-permit",
    concept: "concept:land-permit",
    card: "card:land-permit",
    inputs: [],
  },
  "reason:valuation-missing": {
    code: "reason:valuation-missing",
    concept: "concept:valuation-price",
    card: "card:villa-loan",
    inputs: [],
  },
  "reason:bang-unconfirmed": {
    code: "reason:bang-unconfirmed",
    concept: "concept:bang-gongje",
    card: "card:mci",
    inputs: ["input:bangGongjeExempt", "input:bangGongjeRooms"],
  },
  "reason:bang-amount-unknown": {
    code: "reason:bang-amount-unknown",
    concept: "concept:bang-gongje",
    card: "card:mci",
    inputs: ["input:bangGongjeExempt", "input:bangGongjeRooms"],
  },
  "reason:bang-applied": {
    code: "reason:bang-applied",
    concept: "concept:bang-gongje",
    card: "card:mci",
    inputs: ["input:bangGongjeExempt", "input:bangGongjeRooms"],
  },
  "reason:closing-costs-excluded": {
    code: "reason:closing-costs-excluded",
    concept: "concept:closing-costs",
    card: "card:closing-costs",
    inputs: [],
  },
  "reason:home-count-missing": {
    code: "reason:home-count-missing",
    concept: "concept:acquisition-tax",
    card: "card:first-tax",
    inputs: ["input:homeCount"],
  },
  "reason:temp-two-home-check": {
    code: "reason:temp-two-home-check",
    concept: "concept:acquisition-tax",
    card: "card:first-tax",
    inputs: ["input:temporaryTwoHome"],
  },
  "reason:area-missing": {
    code: "reason:area-missing",
    concept: "concept:rural-special-tax",
    card: "card:first-tax",
    // 후보의 전용면적 입력(Conditions가 아니라 후보 속성이다).
    inputs: ["input:exclusiveAreaSqm"],
  },
  "reason:heavy-tax-applied": {
    code: "reason:heavy-tax-applied",
    concept: "concept:acquisition-tax",
    card: "card:first-tax",
    inputs: ["input:homeCount"],
  },
  "reason:debt-type-unknown": {
    code: "reason:debt-type-unknown",
    concept: "concept:existing-debt",
    card: "card:existing-debt",
    inputs: ["input:existingDebtType"],
  },
};

export const REASON_CODES = Object.keys(REASON_LINKS) as ReasonCode[];

export function reasonLink(code: ReasonCode): ReasonLink {
  return REASON_LINKS[code];
}

/**
 * 사유 한 줄에 붙는 칩 (브리프 4.6).
 * - 왜?: 개념의 대표 카드 id. 카드가 아직 없으면(⑨ 신설 예정) null이라
 *   칩을 띄우지 않는다.
 * - 해결: 넣으면 사유가 사라지는 대표 입력칸 id. 입력칸이 여럿인 사유
 *   (방공제 면제·방 수, 기존대출 종류·한도)는 첫 번째가 대표이고,
 *   나머지는 같은 시트 안에 함께 있다. 입력칸이 없으면 null이다.
 * 칩은 사유가 실제로 나온 줄에만 붙으므로, 이 함수는 "해당 상태일 때만"
 * 규칙을 그대로 따른다.
 */
export interface ReasonChips {
  whyCardId: string | null;
  solveInputId: string | null;
}

export function reasonChips(code: ReasonCode): ReasonChips {
  const link = REASON_LINKS[code];
  return {
    whyCardId: link.card ? link.card.slice("card:".length) : null,
    solveInputId: link.inputs[0] ?? null,
  };
}

/** 자격을 실제로 막는 제한 사유(토허 일반 안내와 구분한다). */
export const HARD_RESTRICTION_CODES: ReasonCode[] = [
  "reason:credit-over-1eok",
  "reason:jeonse-loan-holder",
];

export function isHardRestriction(reason: Reason): boolean {
  return HARD_RESTRICTION_CODES.includes(reason.code);
}

/** 경로 판정어 코드. text는 표시 전용이다. */
export type PathVerdictCode =
  | "verdict:possible"
  | "verdict:borderline-check"
  | "verdict:impossible"
  | "verdict:no-candidate"
  | "verdict:possible-now"
  | "verdict:monthly-saving-input-needed"
  | "verdict:realistic"
  | "verdict:long-term"
  | "verdict:reconsider"
  | "verdict:likely-eligible"
  | "verdict:bank-only"
  | "verdict:eligibility-check-needed"
  | "verdict:no-cash"
  | "verdict:eligibility-check";

export interface VerdictWord {
  code: PathVerdictCode;
  text: string;
}

export const PATH_VERDICT_TEXT: Record<PathVerdictCode, string> = {
  "verdict:possible": "가능",
  "verdict:borderline-check": "경계 · 확인 필요",
  "verdict:impossible": "불가",
  "verdict:no-candidate": "후보 없음",
  "verdict:possible-now": "지금 가능",
  "verdict:monthly-saving-input-needed": "월저축 입력 필요",
  "verdict:realistic": "현실적",
  "verdict:long-term": "장기",
  "verdict:reconsider": "재검토",
  "verdict:likely-eligible": "가능권 있음",
  "verdict:bank-only": "정책대출 불가",
  "verdict:eligibility-check-needed": "자격 확인 필요",
  "verdict:no-cash": "현금 없음",
  "verdict:eligibility-check": "자격 확인",
};

export function verdictWord(code: PathVerdictCode): VerdictWord {
  return { code, text: PATH_VERDICT_TEXT[code] };
}

/** 정책대출 판정 코드. text는 소득 구간을 풀어 쓴 표시 문장이다. */
export type PolicyVerdictCode =
  | "policy-verdict:income-unknown"
  | "policy-verdict:within-base-limit"
  | "policy-verdict:within-raised-limit"
  | "policy-verdict:single-income-exception"
  | "policy-verdict:check-single-income-exception"
  | "policy-verdict:check-raised-limit"
  | "policy-verdict:check-newlywed-single-income"
  | "policy-verdict:over-limit"
  | "policy-verdict:over-single-income-limit";

export interface PolicyVerdictWord {
  code: PolicyVerdictCode;
  text: string;
}
