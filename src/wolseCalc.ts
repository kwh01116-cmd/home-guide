// 월세 총비용·전세 비교·청년 월세 지원 간이 판정 — 순수 함수만 둔다(단위: 만원).
// 구별 집계(src/wolse.ts, 백엔드 담당)와 별개 파일이다.
//
// 기준: seoul-home-intel/wolse-support-research.md (2026-12-15 조사)
// - 국토부 청년월세 지원사업: 계속사업 전환, 19~34세·부모 별도거주 무주택,
//   청년가구 중위 60%·재산 1.22억, 원가구 중위 100%·재산 4.7억,
//   보증금·월세 상한 없음(2024-04-12 폐지), 월 최대 20만×24개월.
//   2026년 신청(03-30~05-29) 마감, 2027년 공고 미확정.
// - 서울시 청년월세지원: 19~39세 서울 무주택, 보증금 8,000만·월세 60만
//   (초과 시 환산율 4.5% 합산 90만 이하), 중위 48% 초과~150% 이하,
//   일반재산 1.3억 초과 제외, 월 최대 20만×12개월, 추첨 선정.
//   2026년 신청(05-06~05-19) 마감, 2027년 공고 미확정.
// - 소득은 연소득 월환산, 재산은 순자산 입력 재사용 간이 판정이다.
//   실제 소득평가액·총재산가액 산정과 달라 경계는 확인 필요로 남긴다.
// - 전월세전환율 법정 상한(주택임대차보호법 제7조의2·시행령 제9조)은
//   기존 계약 전환에만 적용된다. 신규 계약 비교에서는 참고선일 뿐이다.

import { FACTS, expiredFactNotice } from "./ontology/facts.ts";
import { JEONSE_BANK } from "./jeonseCalc.ts";
import { formatMan, formatManDecimal } from "./format.ts";

export const WOLSE_AS_OF = "2026-12-22";
export const WOLSE_SOURCE =
  "국토교통부 청년월세 지원사업(정책브리핑 2026년 3월 18일)·복지로 공지 2026년 3월 20일 · 서울주거포털 청년월세지원(2026년 공고)";

/** 2026년 기준 중위소득(만원/월). 서울주거포털 2026년 표 기준. */
export const MEDIAN_INCOME_2026_MAN: Record<number, number> = {
  1: 256.4238,
  2: 419.9292,
  3: 535.9036,
  4: 649.4738,
};

/** 법정 전환율 상한: min(연 10%, 기준금리+2%). 기준금리 3.25%(2026-11-26 공시). */
export const LEGAL_CONVERSION_CAP_PCT = 5.25;
export const LEGAL_CONVERSION_NOTE =
  "법정 상한은 기존 계약 전환에만 적용됩니다. 신규 계약은 참고선입니다.";

/** 서울시 청년월세지원 자격 판정용 보증금 환산율(2026년 공고 명시). 법정 상한과 별개. */
export const SEOUL_SUPPORT_CONVERSION_PCT = 4.5;

export type WolseSupportStatus = "eligible" | "check" | "ineligible";
export const WOLSE_STATUS_LABEL: Record<WolseSupportStatus, string> = {
  eligible: "가능권",
  check: "확인 필요",
  ineligible: "불가",
};

/* ---------------- 월세 vs 전세 비교 ---------------- */

export interface WolseCompareInput {
  /** 월세 보증금(만원) */
  wolseDepositMan: number;
  /** 월세(만원/월) */
  monthlyRentMan: number;
  /** 같은 집을 전세로 계약할 때의 보증금(만원) */
  jeonseDepositMan: number;
  /**
   * 보증금 자금비용률(연 %). 현금이면 기회비용(예금금리 등),
   * 대출이면 대출이자. 전세 대출 금리도 같은 값을 쓴다.
   */
  fundingRatePct: number;
}

export interface WolseCompareResult {
  wolseMonthlyTotalMan: number;
  wolseDepositCostMan: number;
  /** 전세 대출액(은행 예시: 보증금 80%·최대 4억) */
  jeonseLoanMan: number;
  jeonseCashMan: number;
  jeonseLoanInterestMan: number;
  jeonseCashCostMan: number;
  jeonseMonthlyTotalMan: number;
  /** 전월세전환율 = 월세×12 ÷ (전세보증금−월세보증금). 분모 ≤0이면 null */
  conversionRatePct: number | null;
  /** 손익분기 월세 = (전세보증금−월세보증금) × 자금비용률 ÷ 12 */
  breakevenRentMan: number | null;
  /** 월 총비용 차이(전세−월세). 양수면 월세가 쌈 */
  diffMonthlyMan: number;
  diff24Man: number;
  verdict: "wolse" | "jeonse" | "similar" | "invalid";
  verdictLabel: string;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

export function compareWolseJeonse(input: WolseCompareInput): WolseCompareResult {
  const wd = Math.max(0, input.wolseDepositMan || 0);
  const rent = Math.max(0, input.monthlyRentMan || 0);
  const jd = Math.max(0, input.jeonseDepositMan || 0);
  const rate = Math.max(0, input.fundingRatePct || 0) / 100;

  const wolseDepositCostMan = (wd * rate) / 12;
  const wolseMonthlyTotalMan = rent + wolseDepositCostMan;

  // 은행 전세대출 예시 기준(보증금 80%·최대 4억).
  const jeonseLoanMan = Math.min(jd * JEONSE_BANK.loanRatio, JEONSE_BANK.loanCapMan);
  const jeonseCashMan = jd - jeonseLoanMan;
  const jeonseLoanInterestMan = (jeonseLoanMan * rate) / 12;
  const jeonseCashCostMan = (jeonseCashMan * rate) / 12;
  const jeonseMonthlyTotalMan = jeonseLoanInterestMan + jeonseCashCostMan;

  const gap = jd - wd;
  const conversionRatePct = gap > 0 ? round1(((rent * 12) / gap) * 100) : null;
  const breakevenRentMan = gap > 0 ? round1((gap * rate) / 12) : null;
  const diffMonthlyMan = round1(jeonseMonthlyTotalMan - wolseMonthlyTotalMan);

  let verdict: WolseCompareResult["verdict"];
  let verdictLabel: string;
  if (jd <= 0 || (rent <= 0 && wd <= 0)) {
    verdict = "invalid";
    verdictLabel = "보증금·월세 입력 시 전세와 비교";
  } else if (Math.abs(diffMonthlyMan) < 1) {
    verdict = "similar";
    verdictLabel = "월 총비용 거의 동일 — 현금 묶임·이사 계획으로 선택";
  } else if (diffMonthlyMan > 0) {
    verdict = "wolse";
    verdictLabel = `월세가 월 ${formatManDecimal(diffMonthlyMan)} 싸요 (자금비용률 연 ${input.fundingRatePct}% 전제)`;
  } else {
    verdict = "jeonse";
    verdictLabel = `전세가 월 ${formatManDecimal(Math.abs(diffMonthlyMan))} 싸요 (자금비용률 연 ${input.fundingRatePct}% 전제)`;
  }

  return {
    wolseMonthlyTotalMan: round1(wolseMonthlyTotalMan),
    wolseDepositCostMan: round1(wolseDepositCostMan),
    jeonseLoanMan: Math.round(jeonseLoanMan),
    jeonseCashMan: Math.round(jeonseCashMan),
    jeonseLoanInterestMan: round1(jeonseLoanInterestMan),
    jeonseCashCostMan: round1(jeonseCashCostMan),
    jeonseMonthlyTotalMan: round1(jeonseMonthlyTotalMan),
    conversionRatePct,
    breakevenRentMan,
    diffMonthlyMan,
    diff24Man: round1(diffMonthlyMan * 24),
    verdict,
    verdictLabel,
  };
}

/* ---------------- 청년 월세 지원 간이 판정 ---------------- */

export interface WolseSupportInput {
  region?: "seoul" | "capital" | "other";
  ageYears?: number;
  /** 본인 연소득(만원) */
  incomeMan?: number;
  /** 부부합산 연소득(만원). 기혼이면 청년가구·서울 가구 소득으로 쓴다 */
  combinedIncomeMan?: number;
  marriageStatus?: "married" | "planned" | "unmarried";
  /** 순자산(만원). 제도상 총재산가액·일반재산과 산정이 달라 근사치 */
  netAssetsMan?: number;
  homeCount?: number;
  /** 월세 보증금(만원) */
  depositMan?: number;
  /** 월세(만원/월) */
  monthlyRentMan?: number;
}

export interface WolseSupportVerdict {
  id: "national" | "seoul";
  name: string;
  scopeLabel: string;
  status: WolseSupportStatus;
  statusLabel: string;
  /** 월 지원액 상한(실제 월세 범위 내). 월세 미입력이면 20 */
  supportMonthlyMan: number;
  supportMonths: number;
  supportTotalMan: number;
  /** 신청 시기 한 줄 — 마감·미확정을 숨기지 않는다 */
  windowLabel: string;
  /**
   * 지원액 사실(월 상한·개월 수)의 유효기한이 지났으면
   * '2026년 기준 · 재확인 필요', 아니면 빈 문자열(⑧). 패널의
   * 지원액 줄이 이 표시를 함께 보여준다.
   */
  expiredNotice: string;
  reasons: string[];
}

function householdIncomeMonthlyMan(input: WolseSupportInput): {
  monthlyMan: number | null;
  householdSize: number;
  label: string;
} {
  const married = input.marriageStatus === "married";
  const annual = married
    ? (input.combinedIncomeMan ?? input.incomeMan)
    : input.incomeMan;
  if (annual === undefined || annual === null || !(annual > 0)) {
    return { monthlyMan: null, householdSize: married ? 2 : 1, label: married ? "부부합산" : "본인" };
  }
  return {
    monthlyMan: annual / 12,
    householdSize: married ? 2 : 1,
    label: married
      ? input.combinedIncomeMan !== undefined
        ? "부부합산"
        : "본인(합산 미입력)"
      : "본인",
  };
}

/**
 * 청년 월세 지원 간이 판정. today는 만료 사실 표시 판정용 시계다
 * (기본 오늘). 계산값은 바뀌지 않고 표시만 붙는다.
 */
export function evaluateWolseSupport(
  input: WolseSupportInput,
  today?: string,
): WolseSupportVerdict[] {
  const rent = input.monthlyRentMan ?? 0;
  // 국토부·서울시 월 상한은 값이 같아도 별개 사실이라 각각 참조한다.
  const nationalMonthlyCap = FACTS["fact:wolse-support.national.monthly-cap"].value;
  const supportMonthly = rent > 0 ? Math.min(nationalMonthlyCap, rent) : nationalMonthlyCap;
  const seoulMonthlyCap = FACTS["fact:wolse-support.seoul.monthly-cap"].value;
  const seoulSupportMonthly = rent > 0 ? Math.min(seoulMonthlyCap, rent) : seoulMonthlyCap;
  const income = householdIncomeMonthlyMan(input);
  const median = MEDIAN_INCOME_2026_MAN[income.householdSize];

  /* --- 국토부 --- */
  const nReasons: string[] = [];
  let nStatus: WolseSupportStatus = "eligible";
  const nFail = (r: string) => {
    nStatus = "ineligible";
    nReasons.push(r);
  };
  const nCheck = (r: string) => {
    if (nStatus === "eligible") nStatus = "check";
    nReasons.push(r);
  };
  if (input.ageYears === undefined) nCheck("나이 미입력 — 19~34세인지 확인 필요");
  else if (input.ageYears < 19 || input.ageYears > 34)
    nFail(`나이 ${input.ageYears}세 — 19~34세 밖이라 불가`);
  if (input.homeCount === undefined) nCheck("주택 수 미입력 — 무주택(분양권·입주권 포함) 확인 필요");
  else if (input.homeCount > 0) nFail("주택 보유 — 무주택 요건 불가");
  const nIncomeCap = median * 0.6;
  if (income.monthlyMan === null) nCheck("소득 미입력 — 청년가구 중위 60% 이하 확인 필요");
  else if (income.monthlyMan > nIncomeCap)
    nFail(
      `${income.label} 연소득 월환산 ${formatManDecimal(income.monthlyMan)} > 청년가구 상한 월 ${formatManDecimal(nIncomeCap)}(중위 60%, ${income.householdSize}인) — 소득평가액 공제 적용 시 달라질 수 있어 복지로 자가진단 확인`,
    );
  if (input.netAssetsMan === undefined) nCheck("순자산 미입력 — 청년가구 재산 1.22억 이하 확인 필요");
  else if (input.netAssetsMan > 12_200)
    nFail("순자산 입력 기준 청년가구 재산 상한 1.22억 초과 — 총재산가액 산정과 달라 재확인");
  if (input.ageYears !== undefined && input.ageYears >= 30) {
    nReasons.push("만 30세 이상은 원가구(부모) 소득·재산 입력 대상이 아니에요");
  } else {
    nCheck("원가구(부모 포함) 소득 중위 100%·재산 4.7억 이하 확인 필요");
  }
  nReasons.push(
    "보증금·월세 금액 상한 없음(2024년 4월 12일 폐지) · 부모 별도거주·전입신고, 2촌 이내 주택 임차·공공임대·중복수혜 제외는 별도 확인",
  );

  /* --- 서울시 --- */
  const sReasons: string[] = [];
  let sStatus: WolseSupportStatus = "eligible";
  const sFail = (r: string) => {
    sStatus = "ineligible";
    sReasons.push(r);
  };
  const sCheck = (r: string) => {
    if (sStatus === "eligible") sStatus = "check";
    sReasons.push(r);
  };
  if (input.region !== undefined && input.region !== "seoul")
    sFail("서울 전용 제도 — 선택 지역이 서울이 아니에요");
  if (input.ageYears === undefined) sCheck("나이 미입력 — 19~39세인지 확인 필요");
  else if (input.ageYears < 19 || input.ageYears > 42)
    sFail(`나이 ${input.ageYears}세 — 19~39세(군 복무 연장 최대 42세) 밖이라 불가`);
  else if (input.ageYears > 39)
    sCheck(`나이 ${input.ageYears}세 — 군 복무기간 연장(최대 3세) 해당 시에만 가능`);
  if (input.homeCount === undefined) sCheck("주택 수 미입력 — 무주택 확인 필요");
  else if (input.homeCount > 0) sFail("주택 보유 — 무주택 요건 불가");
  if (input.depositMan === undefined || input.monthlyRentMan === undefined) {
    sCheck("보증금·월세 미입력 — 보증금 8,000만·월세 60만 이하 확인 필요");
  } else if (input.depositMan > 8_000) {
    sFail(`보증금 ${formatMan(input.depositMan)} > 상한 8,000만원이라 불가`);
  } else if (input.monthlyRentMan > 60) {
    const converted =
      input.monthlyRentMan +
      (input.depositMan * (SEOUL_SUPPORT_CONVERSION_PCT / 100)) / 12;
    if (converted > 90)
      sFail(
        `월세 60만원 초과 + 환산 합계 월 ${formatManDecimal(converted)}(환산율 4.5%) > 90만원이라 불가`,
      );
    else
      sReasons.push(
        `월세 60만원 초과지만 환산 합계 월 ${formatManDecimal(converted)}(환산율 4.5%) ≤ 90만원이라 주택 조건 안`,
      );
  }
  const sIncomeLow = median * 0.48;
  const sIncomeHigh = median * 1.5;
  if (income.monthlyMan === null) sCheck("소득 미입력 — 중위 48% 초과~150% 이하 확인 필요");
  else if (income.monthlyMan <= sIncomeLow)
    sFail(
      `${income.label} 연소득 월환산 ${formatManDecimal(income.monthlyMan)} ≤ 중위 48%(월 ${formatManDecimal(sIncomeLow)}) — 서울시 사업은 48% 초과만 해당, 주거급여·국토부 확인 필요`,
    );
  else if (income.monthlyMan > sIncomeHigh)
    sFail(
      `${income.label} 연소득 월환산 ${formatManDecimal(income.monthlyMan)} > 중위 150% 상한 월 ${formatManDecimal(sIncomeHigh)}이라 불가`,
    );
  if (input.netAssetsMan === undefined) sCheck("순자산 미입력 — 일반재산 1.3억 이하 확인 필요");
  else if (input.netAssetsMan > 13_000)
    sFail("순자산 입력 기준 일반재산 상한 1.3억 초과 — 산정 항목이 달라 재확인");
  sReasons.push(
    "선정은 자격 적격자 추첨(2026년 15,000명)이라 가능권이어도 선정 보장은 아니에요 · 국토부·자치구 월세지원, 청년수당, 공공임대와 중복 불가",
  );

  return [
    {
      id: "national",
      name: "국토부 청년월세 지원사업",
      scopeLabel: "전국 · 계속사업",
      status: nStatus,
      statusLabel: WOLSE_STATUS_LABEL[nStatus],
      supportMonthlyMan: supportMonthly,
      supportMonths: FACTS["fact:wolse-support.national.months"].value,
      supportTotalMan: supportMonthly * FACTS["fact:wolse-support.national.months"].value,
      windowLabel: "2026년 신청 마감(03-30~05-29) · 2027년 공고 미확정",
      expiredNotice: expiredFactNotice(
        [
          "fact:wolse-support.national.monthly-cap",
          "fact:wolse-support.national.months",
        ],
        today,
      ),
      reasons: nReasons,
    },
    {
      id: "seoul",
      name: "서울시 청년월세지원",
      scopeLabel: "서울 전용",
      status: sStatus,
      statusLabel: WOLSE_STATUS_LABEL[sStatus],
      supportMonthlyMan: seoulSupportMonthly,
      supportMonths: FACTS["fact:wolse-support.seoul.months"].value,
      supportTotalMan: seoulSupportMonthly * FACTS["fact:wolse-support.seoul.months"].value,
      windowLabel: "2026년 신청 마감(05-06~05-19) · 2027년 공고 미확정",
      expiredNotice: expiredFactNotice(
        [
          "fact:wolse-support.seoul.monthly-cap",
          "fact:wolse-support.seoul.months",
        ],
        today,
      ),
      reasons: sReasons,
    },
  ];
}
