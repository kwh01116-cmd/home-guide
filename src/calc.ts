// 순수 계산 함수. 단위는 전부 만원.
// 기준: LTV 70%, DSR 대출상한은 소득 비례 (소득 6,000만원 예시 → 25,380만원).

export const LTV = 0.7;
export const DSR_CAP_AT_INCOME_1EOK_MAN = 42_300;
export const REFERENCE_INCOME_MAN = 10_000;

export interface Conditions {
  cashMan: number;
  incomeMan: number;
  existingDebtMan: number;
}

// 공개용 예시값이다. 실제 사용자는 내 조건 탭에서 본인 값으로 바꾼다.
export const DEFAULT_CONDITIONS: Conditions = {
  cashMan: 5_000,
  incomeMan: 6_000,
  existingDebtMan: 0,
};

/** 소득에 비례해 DSR 대출상한을 스케일한다. 소득 6,000만원 → 25,380만원. */
export function dsrCapMan(incomeMan: number): number {
  if (!Number.isFinite(incomeMan) || incomeMan <= 0) return 0;
  return Math.round((DSR_CAP_AT_INCOME_1EOK_MAN * incomeMan) / REFERENCE_INCOME_MAN);
}

/** 가격 대비 대출 가능액: LTV 70%와 DSR 상한 중 작은 쪽. */
export function loanFor(priceMan: number, capMan: number = DSR_CAP_AT_INCOME_1EOK_MAN): number {
  if (!Number.isFinite(priceMan) || priceMan <= 0) return 0;
  return Math.min(Math.round(priceMan * LTV), Math.max(0, capMan));
}

/** 필요현금 = 가격 - 대출. 세금·수수료 제외. */
export function requiredCashMan(
  priceMan: number,
  capMan: number = DSR_CAP_AT_INCOME_1EOK_MAN,
): number {
  if (!Number.isFinite(priceMan) || priceMan <= 0) return 0;
  return priceMan - loanFor(priceMan, capMan);
}

/** 부족액 = max(0, 필요현금 - 보유현금). */
export function shortfallMan(
  priceMan: number,
  cashMan: number,
  capMan: number = DSR_CAP_AT_INCOME_1EOK_MAN,
): number {
  return Math.max(0, requiredCashMan(priceMan, capMan) - Math.max(0, cashMan));
}

/**
 * 매수 상한 = 현금 + min(현금/0.3 * 0.7, DSR 상한).
 * 예시: 현금 5,000만원, DSR 상한 25,380만원(소득 6,000만원) → 16,667만원 (약 1.67억).
 */
export function ceilingMan(
  cashMan: number,
  capMan: number = DSR_CAP_AT_INCOME_1EOK_MAN,
): number {
  const cash = Math.max(0, cashMan);
  if (cash === 0) return 0;
  return Math.round(cash + Math.min((cash / (1 - LTV)) * LTV, Math.max(0, capMan)));
}

export interface CandidateEval {
  loanMan: number;
  requiredCashMan: number;
  shortfallMan: number;
  affordable: boolean;
}

export function evaluateCandidate(priceMan: number, conditions: Conditions): CandidateEval {
  const cap = dsrCapMan(conditions.incomeMan);
  const required = requiredCashMan(priceMan, cap);
  const shortfall = Math.max(0, required - Math.max(0, conditions.cashMan));
  return {
    loanMan: loanFor(priceMan, cap),
    requiredCashMan: required,
    shortfallMan: shortfall,
    affordable: shortfall === 0,
  };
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
