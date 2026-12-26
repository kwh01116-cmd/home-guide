// 영수증: 가격 하나를 넣으면 필요한 현금·매달 갚을 돈·결론을 한 장으로 찍는다.
// 계산은 전부 src/calc.ts 재사용이다. 새 결론 로직을 만들지 않는다 —
// 결론 도장은 evaluatePaths + recommendPath 결과를 fit.ts의 홈 헤드라인
// 함수로 옮기기만 한다. 같은 집값이면 홈과 도장이 늘 같다.

import {
  ASSUMPTIONS,
  assumptionText,
  effectiveCashMan,
  evaluateCandidate,
  evaluatePaths,
  formatMan,
  monthlyRepaymentMan,
  recommendPath,
  resolveConditions,
  type Conditions,
  type ConditionsSource,
  type PathId,
} from "./calc.ts";
import { conclusionHeadline } from "./fit.ts";

/** 슬라이더 범위(만원). 기본값은 릴스 영수증과 같은 6억이다. */
export const RECEIPT_PRICE_MIN_MAN = 10_000;
export const RECEIPT_PRICE_MAX_MAN = 150_000;
export const RECEIPT_PRICE_STEP_MAN = 500;
export const RECEIPT_PRICE_DEFAULT_MAN = 60_000;

export function clampReceiptPriceMan(priceMan: number): number {
  if (!Number.isFinite(priceMan)) return RECEIPT_PRICE_DEFAULT_MAN;
  const snapped =
    Math.round(priceMan / RECEIPT_PRICE_STEP_MAN) * RECEIPT_PRICE_STEP_MAN;
  return Math.min(
    RECEIPT_PRICE_MAX_MAN,
    Math.max(RECEIPT_PRICE_MIN_MAN, snapped),
  );
}

/** 범위만 맞춘다. 기준 집값(예: 3.843억)을 5백만 단위로 깎지 않는다. */
export function boundReceiptPriceMan(priceMan: number): number {
  if (!Number.isFinite(priceMan)) return RECEIPT_PRICE_DEFAULT_MAN;
  return Math.min(
    RECEIPT_PRICE_MAX_MAN,
    Math.max(RECEIPT_PRICE_MIN_MAN, Math.round(priceMan)),
  );
}

export interface ReceiptLine {
  id: string;
  label: string;
  /** 표시 금액(만원). 대출 줄은 음수 의미라 minus로 따로 표시한다. */
  amountMan: number;
  minus?: boolean;
}

export interface Receipt {
  priceMan: number;
  loanMan: number;
  /** 집값에서 대출을 뺀 몫(만원) */
  equityMan: number;
  acquisitionTaxMan: number;
  localEducationTaxMan: number;
  brokerageMan: number;
  /** 전용면적 미입력이면 null(미반영 — 전제에 명시) */
  ruralSpecialTaxMan: number | null;
  closingCostsMan: number;
  /** 필요한 현금 점값(만원): 자기자본 + 취득세·중개 등 추정, 등기비용 제외 */
  requiredCashMan: number;
  /** 필요한 현금 구간(만원): 방공제·등기비용·기존대출 환산 미확인 반영 */
  requiredCashRangeMan: { lowMan: number; highMan: number };
  /** 매달 갚을 돈(만원, 반올림 표시값) */
  monthlyMan: number;
  /** 매달 갚을 돈 원값(만원) */
  monthlyManRaw: number;
  /** 가진 현금 대비 부족액(만원). 화면 전용 — 공유 이미지에는 넣지 않는다. */
  shortfallMan: number;
  /** 가진 현금(만원). 화면 전용 — 공유 이미지에는 넣지 않는다. */
  cashMan: number;
  verdictLabel: string;
  /** 결론 도장 문구. 홈 제목과 같은 함수에서 나온다. */
  stampText: string;
  stampPathId: PathId | null;
  /** 자격 확인 전 잠정 판정인가 */
  stampUncertain: boolean;
  /** 한 줄씩 찍히는 항목들 */
  lines: ReceiptLine[];
  /** 전제 한 줄(금리·기간·생애최초·방공제 등) */
  premiseText: string;
  /** 고지(합니다체) */
  noticeText: string;
  source: ConditionsSource;
}

export function buildReceipt(
  priceMan: number,
  conditions: Conditions,
  opts: {
    source: ConditionsSource;
    exclusiveAreaSqm?: number;
  },
): Receipt {
  const price = boundReceiptPriceMan(priceMan);
  const c = resolveConditions(conditions);
  const ev = evaluateCandidate(price, c, {
    exclusiveAreaSqm: opts.exclusiveAreaSqm,
  });
  const costs = ev.closingCostBreakdown;
  const monthlyRaw = monthlyRepaymentMan(ev.loanMan);
  const paths = evaluatePaths(c, [price]);
  const recommendation = recommendPath(paths, c.userType);
  const stampPathId = recommendation.pathId;

  const lines: ReceiptLine[] = [
    { id: "price", label: "집값", amountMan: price },
    { id: "loan", label: "대출 · 앱 계산 기준", amountMan: ev.loanMan, minus: true },
    { id: "equity", label: "내 돈으로 채울 몫", amountMan: price - ev.loanMan },
    {
      id: "acquisition-tax",
      label: c.firstHome && !costs.heavyTaxApplied
        ? "취득세 · 생애최초 감면 후"
        : "취득세",
      amountMan: costs.acquisitionTaxMan,
    },
    {
      id: "education-tax",
      label: "지방교육세",
      amountMan: costs.localEducationTaxMan,
    },
  ];
  if (costs.ruralSpecialTaxMan !== null && costs.ruralSpecialTaxMan > 0) {
    lines.push({
      id: "rural-tax",
      label: "농어촌특별세",
      amountMan: costs.ruralSpecialTaxMan,
    });
  }
  lines.push({
    id: "brokerage",
    label: "중개보수 · 부가세 포함",
    amountMan: costs.brokerageMan,
  });

  const premiseParts = [
    `연 ${ASSUMPTIONS.contractRatePct}% · ${ASSUMPTIONS.termYears}년 원리금균등`,
    assumptionText(c),
  ];
  if (costs.ruralSpecialTaxMan === null) {
    premiseParts.push("농어촌특별세 미반영(전용면적 미입력)");
  }

  return {
    priceMan: price,
    loanMan: ev.loanMan,
    equityMan: price - ev.loanMan,
    acquisitionTaxMan: costs.acquisitionTaxMan,
    localEducationTaxMan: costs.localEducationTaxMan,
    brokerageMan: costs.brokerageMan,
    ruralSpecialTaxMan: costs.ruralSpecialTaxMan,
    closingCostsMan: ev.closingCostsMan,
    requiredCashMan: ev.requiredCashMan,
    requiredCashRangeMan: ev.requiredCashRangeMan,
    monthlyMan: Math.round(monthlyRaw),
    monthlyManRaw: monthlyRaw,
    shortfallMan: ev.shortfallMan,
    cashMan: effectiveCashMan(c),
    verdictLabel: ev.verdictLabel,
    stampText: conclusionHeadline(paths, recommendation),
    stampPathId,
    stampUncertain: recommendation.uncertain,
    lines,
    premiseText: premiseParts.join(" · "),
    noticeText:
      "예시 계산입니다. 등기·채권 등 부대비용은 별도이며, 대출 금액은 앱 계산 기준이라 은행 승인 한도가 아닙니다. 실제 금리와 한도는 실행 시점에 달라질 수 있습니다.",
    source: opts.source,
  };
}

/** 필요한 현금 표시: 18,724 → "1억 8,724만원" (영수증 합계용) */
export function formatReceiptMan(man: number): string {
  const abs = Math.abs(Math.round(man));
  const sign = man < 0 ? "-" : "";
  if (abs < 10_000) return `${sign}${abs.toLocaleString("ko-KR")}만원`;
  const eok = Math.floor(abs / 10_000);
  const rest = abs % 10_000;
  return rest === 0
    ? `${sign}${eok}억`
    : `${sign}${eok}억 ${rest.toLocaleString("ko-KR")}만원`;
}

/**
 * 영수증 아래 한 줄: 가진 현금으로 되는지.
 * 점값만 보면 현금 안인데 구간 위쪽이 현금을 넘으면 "안에 들어요"로 끊지 않는다.
 * 도장은 확인이 필요하다고 말하는데 아래 줄이 된다고 말하던 어긋남을 막는다.
 */
export function receiptCashLine(
  r: Pick<Receipt, "shortfallMan" | "requiredCashRangeMan" | "cashMan">,
): string {
  if (r.shortfallMan > 0) {
    return `가진 현금보다 ${formatReceiptMan(r.shortfallMan)} 모자라요.`;
  }
  const gap = r.requiredCashRangeMan.highMan - r.cashMan;
  if (gap > 0) {
    return `대출이 다 나오면 가진 현금 안에 들어요. 대출이 덜 나오고 등기비용까지 들면 최대 ${formatReceiptMan(gap)} 모자라요.`;
  }
  return "가진 현금 안에 들어요.";
}

export { formatMan };
