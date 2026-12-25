// 입력 효과(①~⑦) 공용 판정·표기 규칙 — 순수 함수만 둔다.
// 계산 로직(calc.ts)은 건드리지 않는다. 여기서 정하는 건 "입력 문자열을
// 숫자로 읽는 법"뿐이며, 기존 파싱 동작을 그대로 이어받는다:
// - 빈 값은 미입력(undefined)과 0을 구분한다(자격 판정이 이 구분을 쓴다).
// - 쉼표·단위 글자가 섞여 붙여넣어져도 숫자만 골라 읽는다(기존 strip 방식).
// - 소수 허용 칸(자격 정보·전세·월세·첫 진입·시뮬레이터)은 소수를 유지한다.
// - 정수 칸(내 돈 필수 4칸·찾기 예산·마이너스통장)은 소수점을 오류로 알린다.
//   예전 type=number 시절엔 "1.5"가 조용히 15로 읽혔는데, 그건 오독이라
//   오류 문구로 바꾸는 쪽이 맞다(⑦).
// - 과대값 상한은 목업 기준 100억원(1,000,000만원). 정상 범위는 막지 않는다.

/** 금액 상한: 100억원 = 1,000,000만원 (목업 기준) */
export const MAX_MONEY_MAN = 1_000_000;
export const MAX_MONEY_MESSAGE = "100억원을 넘게 입력할 수 없어요.";

export interface JudgeOptions {
  /** 소수 입력 허용 여부 (기존 type=number+decimal 칸) */
  decimal?: boolean;
  /** 과대값 상한. 넘으면 오류. 없으면 상한 없음 */
  max?: number;
  /** 상한 초과 오류 문구 (해요체) */
  maxMessage?: string;
  /** 정수 칸에 소수점이 들어왔을 때 문구 */
  integerMessage?: string;
}

export type JudgeResult =
  | { state: "empty" }
  | { state: "valid"; value: number }
  | { state: "error"; message: string };

/**
 * 입력 문자열 판정.
 * 음수(- 포함)·소수점 중복·정수 칸의 소수점·상한 초과는 오류,
 * 숫자가 하나도 없으면 빈 값(미입력), 그 외는 유효한 숫자다. 0도 유효하다.
 */
export function judgeAmountInput(raw: string, opts: JudgeOptions = {}): JudgeResult {
  if (raw.includes("-")) {
    return { state: "error", message: "음수는 입력할 수 없어요." };
  }
  // 기존 정규화: 숫자·소수점·쉼표만 남긴다 ("5,000만원" 붙여넣기 → 5000)
  const cleaned = raw.replace(/[^0-9.,]/g, "").replace(/,/g, "");
  if (!/\d/.test(cleaned)) return { state: "empty" };
  const dots = cleaned.split(".").length - 1;
  if (dots > 1) {
    return { state: "error", message: "숫자 형식이 맞지 않아요." };
  }
  if (dots === 1 && !opts.decimal) {
    return {
      state: "error",
      message: opts.integerMessage ?? "정수만 입력할 수 있어요.",
    };
  }
  const value = Number(cleaned);
  if (!Number.isFinite(value)) {
    return { state: "error", message: "숫자 형식이 맞지 않아요." };
  }
  if (opts.max !== undefined && value > opts.max) {
    return {
      state: "error",
      message: opts.maxMessage ?? "너무 크게 입력했어요.",
    };
  }
  return { state: "valid", value };
}

/** 천단위 쉼표. 소수부는 그대로 둔다. 5000 → "5,000", 4.6 → "4.6" */
export function commaText(n: number): string {
  const [int, frac] = String(n).split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac !== undefined ? `${grouped}.${frac}` : grouped;
}

/**
 * 입력 중인 원문을 표시용으로 다듬는다: 정수부에 쉼표, 음수 부호·
 * 소수점·소수부 자릿수는 입력한 그대로 유지한다("4." → "4.", "-5" → "-5").
 * 숫자·소수점·부호 밖의 글자는 기존 정규화대로 걷어낸다.
 */
export function formatRawAmountText(raw: string): string {
  const negative = raw.includes("-");
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return negative ? "-" : "";
  const [intRaw, ...fracParts] = cleaned.split(".");
  const int = intRaw.replace(/^0+(?=\d)/, "");
  const grouped = int ? int.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : "";
  let out = grouped;
  if (fracParts.length > 0) out += `.${fracParts.join(".")}`;
  return (negative ? "-" : "") + out;
}

/** 커서 앞의 의미 문자(숫자·소수점·부호) 개수 — 쉼표 삽입 후 커서 복원용 */
export function significantCount(text: string, caret: number): number {
  return text.slice(0, caret).replace(/[^0-9.-]/g, "").length;
}

/** 의미 문자 개수가 같아지는 위치를 새 문자열에서 찾는다 */
export function caretAfterFormat(text: string, significantBefore: number): number {
  let seen = 0;
  let pos = 0;
  while (pos < text.length && seen < significantBefore) {
    if (/[0-9.-]/.test(text[pos])) seen++;
    pos++;
  }
  return pos;
}

/**
 * "3억3천" 텍스트형 금액(집 찾기 전세 뷰 보증금 예산) 판정.
 * 파싱 자체는 기존 parsePriceMan이 맡고, 여기서는 오류 여부만 정한다.
 * 빈 값·0은 예산 무관으로 유효하다(기존 동작).
 */
export function judgePriceTextInput(raw: string, parsedMan: number): JudgeResult {
  const t = raw.trim();
  if (!t) return { state: "empty" };
  if (t.includes("-")) {
    return { state: "error", message: "음수는 입력할 수 없어요." };
  }
  if (parsedMan > MAX_MONEY_MAN) {
    return { state: "error", message: MAX_MONEY_MESSAGE };
  }
  if (parsedMan <= 0 && !/^0+$/.test(t.replace(/,/g, ""))) {
    return { state: "error", message: "금액 형식이 맞지 않아요. 예: 3억3천" };
  }
  return { state: "valid", value: parsedMan };
}
