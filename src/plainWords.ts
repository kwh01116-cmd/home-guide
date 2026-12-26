// 화면 문구를 쉬운 우리말로 바꾸는 표시 전용 변환.
// 계산 규칙(calc.ts)은 건드리지 않고, 이미 계산된 문장만 풀어 쓴다.

import { formatMan, type PathVerdict } from "./calc.ts";
import { HOME_PROGRESS_STAGES } from "./ontology/stages.ts";

/** 개월 수를 사람이 읽는 기간으로. 134개월 → 약 11년, 30개월 → 약 2년 6개월. */
export function humanizeMonths(months: number): string {
  if (!Number.isFinite(months) || months <= 0) return "기간 미정";
  if (months < 12) return `약 ${Math.round(months)}개월`;
  // 5년 넘으면 개월 단위는 의미가 없어 연 단위로 반올림한다 (134개월 → 약 11년).
  if (months >= 60) return `약 ${Math.round(months / 12)}년`;
  const years = Math.floor(months / 12);
  const rest = Math.round(months % 12);
  if (rest === 0) return `약 ${years}년`;
  return `약 ${years}년 ${rest}개월`;
}

/** 문장 속 "약 N개월"을 연 단위로 풀어 쓴다. */
export function humanizeMonthsInText(text: string): string {
  return text.replace(/약\s*(\d+)개월/g, (_, n: string) =>
    humanizeMonths(Number(n)),
  );
}

/**
 * 경로 카드의 큰 숫자와 이유를 처음 온 사람 기준으로 풀어 쓴다.
 * 예: 전세 "보증금 3.3억 예시" + detail의 필요현금 →
 *     "내 현금은 신혼 대출이면 8,000만원, 은행 대출이면 6,600만원 필요합니다"
 */
export function plainPathText(path: PathVerdict): {
  numberLabel: string;
  reason: string;
} {
  let numberLabel = humanizeMonthsInText(path.numberLabel);
  let reason = humanizeMonthsInText(path.reason);

  if (
    path.id === "save" &&
    (path.verdict.code === "verdict:realistic" ||
      path.verdict.code === "verdict:long-term" ||
      path.verdict.code === "verdict:reconsider")
  ) {
    // 기간 숫자는 큰 숫자에 한 번만. 이유에 "6년 넘게" 같은 다른 기간을 겹치지 않는다.
    reason = "지금처럼 모으면 가장 가까운 집에 닿아요. 가격·금리 변동은 빼고 계산했어요.";
    numberLabel = `${numberLabel} 모으면 닿아요`;
  }
  if (path.id === "jeonse") {
    if (path.jeonseCashMan) {
      const j = path.jeonseCashMan;
      // 필요현금과 가진 현금을 같은 문장에서 비교한다. 부족한데
      // "전세가 맞아요"만 말하면 추천을 믿을 수 없다(블라인드 P0).
      const gap = (need: number) =>
        need > j.cashMan ? ` (가진 현금보다 ${formatMan(need - j.cashMan)} 부족)` : "";
      reason =
        `전세 보증금 중 대출로 못 채우는 만큼 내 현금이 필요해요. 가진 현금은 ${formatMan(j.cashMan)}이고, ` +
        (j.newlywedMan !== null
          ? `신혼 대출이면 ${formatMan(j.newlywedMan)}${gap(j.newlywedMan)}, `
          : "") +
        `은행 대출이면 ${formatMan(j.bankMan)}${gap(j.bankMan)} 필요해요.` +
        (j.seoulMan !== null
          ? path.jeonseQual?.seoul?.state === "eligible"
            ? ` 서울시 신혼 이자지원이면 현금 ${formatMan(j.seoulMan)}이 필요해요.`
            : path.jeonseQual?.newlywedKnown && path.jeonseQual.seoul?.missing.length
              ? ` 서울시 신혼 이자지원이면 현금 ${formatMan(j.seoulMan)}으로 닿아요(${path.jeonseQual.seoul.missing.join("·")} 미입력).`
              : ` 서울시 신혼 이자지원 자격이 되면 현금 ${formatMan(j.seoulMan)}으로 닿아요(자격 확인 필요).`
          : "") +
        (j.newlywedMan !== null && j.newlywedMan > j.bankMan
          ? " 신혼 대출은 빌릴 수 있는 최대 금액이 은행보다 작아서, 보증금이 크면 현금이 더 필요할 수 있어요."
          : "") +
        (path.jeonseQual?.state === "ineligible"
          ? " 넣은 조건으로 되는 정책대출은 없어요."
          : "");
    }
    numberLabel = numberLabel.replace("보증금 ", "전세 보증금 ");
  }
  if (path.id === "cheongyak" && path.numberMan !== null) {
    reason =
      "당첨 시 분양가의 10%를 계약금으로 먼저 내요. 내 현금으로 감당할 수 있는 분양가 상한이에요.";
  }
  if (
    path.id === "now" &&
    (path.verdict.code === "verdict:borderline-check" ||
      path.verdict.code === "verdict:impossible")
  ) {
    reason = `가장 가까운 집도 내 현금이 이만큼 더 필요해요. ${reason}`;
  }
  return { numberLabel, reason };
}

/** 집 사기 순서 5단계(홈 진행바). 통합 단계 매핑(단계 매핑)에서 가져온다. */
export const BUYING_STEPS = HOME_PROGRESS_STAGES.map((s) => s.label);

/** 주택형 코드 "059.9960A"를 "59㎡"로. 코드가 아니면 그대로 둔다. */
export function formatHouseType(code: string): string {
  const m = code.trim().match(/^0*(\d+(?:\.\d+)?)[A-Za-z]*$/);
  if (!m) return code;
  const area = Math.floor(Number(m[1]));
  return area > 0 ? `${area}㎡` : code;
}
