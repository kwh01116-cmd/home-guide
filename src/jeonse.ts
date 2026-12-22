// 전세대출 개인별 자격·숫자 판정 — 순수 함수만 둔다(단위: 만원).
//
// 기준: seoul-home-intel/jeonse-loan-research.md (2026-12-15 조사)
// - 버팀목(일반·청년·신혼): 주택도시기금 안내(2026-12-22 원문 대조, 청년
//   FP05020301·신혼 FP05020401). 순자산 3.45억 이하(2026년, 2027-01-01
//   접수분부터 3.74억),
//   세대원 전원 무주택, 전용 85㎡ 이하 등 공통 요건 중 입력으로 받는 것만
//   판정하고, 면적·계약 시점 등은 "별도 확인" 사유로 남긴다.
// - 은행 전세대출: 보증금 80%·최대 4억, 금리는 예시 구간(연 4.4~4.9%,
//   예시값 4.6%). 보증기관·소득 심사로 실제 한도는 달라진다.
// - 서울시 신혼 임차보증금 이자지원: 서울 전용 별도 상품(보증금 90%·
//   최대 3억·부부합산 1.3억 이하). 버팀목·은행 숫자와 섞지 않는다.
// - 반환보증(HUG): 보증금+선순위채권 ≤ 주택가격 90%. 보증료 추정 연
//   0.097~0.211%(주택유형·부채비율별, 실제 요율은 가입 심사).
//
// 입력이 없으면 확정하지 않고 "확인 필요"로 둔다. 알려진 탈락 사유가
// 있으면 입력 누락보다 "불가"를 우선한다.

import {
  FACTS,
  fillFactPlaceholders,
  withExpiredFactNotice,
} from "./ontology/facts.ts";

export const JEONSE_AS_OF = "2026-12-22";
/**
 * 전세 예시 보증금 단일 소스(만원). 방법 탭 경로 판정·전세 패널 예시·
 * 가이드 예시가 전부 이 값을 쓴다. 화면마다 다른 예시 보증금을
 * 하드코딩하면 같은 전세인데 숫자가 갈린다(블라인드테스트 P0).
 * 전세 탭 '보증금 예산' 기본값은 이 예시가 아니라 현금+대출상한
 * 계산값이라 다를 수 있고, 그 차이는 화면에 라벨로 밝힌다.
 */
export const JEONSE_EXAMPLE_DEPOSIT_MAN = 33_000;
export const JEONSE_SOURCE =
  "주택도시기금 버팀목 안내 · HUG 반환보증 안내 · 은행 금리 공시 인용";

export type MarriageStatus = "married" | "planned" | "unmarried";
export type JeonseRegion = "seoul" | "capital" | "other";
export type JeonseStatus = "eligible" | "check" | "ineligible";

export const JEONSE_STATUS_LABEL: Record<JeonseStatus, string> = {
  eligible: "가능권",
  check: "확인 필요",
  ineligible: "불가",
};

export interface JeonseInput {
  region?: JeonseRegion;
  marriageStatus?: MarriageStatus;
  /** 혼인기간(년). marriageStatus가 married일 때만 쓴다. */
  marriageYears?: number;
  ageYears?: number;
  /** 부부합산 연소득(만원) */
  combinedIncomeMan?: number;
  /** 신청인 본인 연소득(만원) */
  applicantIncomeMan?: number;
  /** 순자산(만원) */
  netAssetsMan?: number;
  /** 보유 주택 수 */
  homeCount?: number;
  /** 전세 보증금(만원) */
  depositMan?: number;
  /** 주택가격(만원). 전세가율·반환보증 90% 규칙용 */
  homePriceMan?: number;
  /** 선순위채권(만원). 미입력이면 반환보증 판정을 확정하지 않는다 */
  seniorDebtMan?: number;
}

export type JeonseProductId = "general" | "youth" | "newlywed" | "bank" | "seoul";

export interface JeonseProductVerdict {
  id: JeonseProductId;
  name: string;
  /** 상품 구분 한 줄(서울 전용 등) */
  scopeLabel: string;
  status: JeonseStatus;
  statusLabel: string;
  /** 가능권/확인 필요/불가 이유 */
  reasons: string[];
  /** 보증금 상한(만원). 상한이 없거나 별도면 null */
  depositCapMan: number | null;
  /** 대출 최대액(만원) */
  loanCapMan: number;
  /** 보증금 대비 대출 비율 */
  loanRatio: number;
  rateLowPct: number;
  rateHighPct: number;
  /** 대표 예시 금리(%). 구간만 있는 상품은 null */
  exampleRatePct: number | null;
  /** 보증금 입력 시 대출액(만원) = min(보증금×비율, 최대액). 미입력이면 null */
  loanMan: number | null;
  /** 필요현금 = 보증금 − 대출액. 중개보수·이사비·보증료 제외 */
  requiredCashMan: number | null;
  /** 월 이자 구간(만원, 만기일시상환 대출액×금리÷12) */
  monthlyInterestLowMan: number | null;
  monthlyInterestHighMan: number | null;
  /** 예시 금리 기준 월 이자(만원) */
  monthlyInterestExampleMan: number | null;
  /** HUG 반환보증료 추정(만원, 2년·보증금 기준). 추정치다 */
  guaranteeFee2yLowMan: number | null;
  guaranteeFee2yHighMan: number | null;
  /** 전세가율(%) = 보증금/주택가격. 주택가격 미입력이면 null */
  jeonseRatioPct: number | null;
}

const NET_ASSET_LIMIT_MAN = FACTS["fact:beotimmok.net-asset-cap"].value;
const HUG_FEE_LOW_PCT = 0.097;
const HUG_FEE_HIGH_PCT = 0.211;

const valid = (v: number | undefined): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;
const positive = (v: number | undefined): v is number => valid(v) && v > 0;

function fmtMan(man: number): string {
  if (man >= 10_000) {
    const eok = man / 10_000;
    return `${Number.isInteger(eok) ? eok : eok.toFixed(2).replace(/0$/, "")}억`;
  }
  return `${Math.round(man).toLocaleString("ko-KR")}만원`;
}

interface ProductSpec {
  id: JeonseProductId;
  name: string;
  scopeLabel: string;
  depositCapMan: number | null;
  loanCapMan: number;
  loanRatio: number;
  rateLowPct: number;
  rateHighPct: number;
  exampleRatePct: number | null;
  policy: boolean;
}

function specsFor(region: JeonseRegion): ProductSpec[] {
  const capital = region !== "other";
  return [
    {
      id: "general",
      name: "일반 버팀목",
      scopeLabel: capital ? "수도권 기준" : "비수도권 기준",
      depositCapMan: capital ? 30_000 : 20_000,
      loanCapMan: capital ? 12_000 : 8_000,
      loanRatio: 0.7,
      rateLowPct: 2.5,
      rateHighPct: 3.5,
      exampleRatePct: null,
      policy: true,
    },
    {
      id: "youth",
      name: "청년전용 버팀목",
      scopeLabel: "만 19~34세 · 전국",
      depositCapMan: 30_000,
      loanCapMan: 15_000,
      loanRatio: 0.8,
      rateLowPct: 2.2,
      rateHighPct: 3.3,
      exampleRatePct: null,
      policy: true,
    },
    {
      id: "newlywed",
      name: "신혼부부전용 버팀목",
      scopeLabel: capital ? "수도권 기준" : "비수도권 기준",
      depositCapMan: capital ? 40_000 : 30_000,
      loanCapMan: capital ? 25_000 : 16_000,
      loanRatio: 0.8,
      rateLowPct: 1.9,
      rateHighPct: 3.3,
      // 합산 4,000만 초과~6,000만 이하·보증금 1.5억 초과 구간 예시
      exampleRatePct: 2.9,
      policy: true,
    },
    {
      id: "bank",
      name: "은행 전세대출",
      scopeLabel: "보증기관 보증 전제 · 금리 예시 구간",
      depositCapMan: null,
      loanCapMan: 40_000,
      loanRatio: 0.8,
      rateLowPct: 4.4,
      rateHighPct: 4.9,
      exampleRatePct: 4.6,
      policy: false,
    },
    {
      id: "seoul",
      name: "서울시 신혼 이자지원",
      scopeLabel: "서울 전용 · 버팀목과 별도 상품",
      depositCapMan: null,
      loanCapMan: FACTS["fact:seoul-newlywed-interest.loan-cap"].value,
      loanRatio: FACTS["fact:seoul-newlywed-interest.loan-ratio"].value / 100,
      // 본인부담 예시 금리(사실 레지스트리). 실제 부담은 소득·지원 구간별
      rateLowPct: FACTS["fact:seoul-newlywed-interest.example-rate"].value,
      rateHighPct: FACTS["fact:seoul-newlywed-interest.example-rate"].value,
      exampleRatePct: FACTS["fact:seoul-newlywed-interest.example-rate"].value,
      policy: false,
    },
  ];
}

/**
 * 상품별 자격 판정 + 대출액·필요현금·월이자·보증료 추정.
 * today는 만료 사실 표시 판정용 시계다(기본 오늘). 순자산 상한처럼
 * 유효기한이 있는 사실을 쓰는 판정 줄에는 기한이 지나면
 * '2026년 기준 · 재확인 필요'가 붙는다(⑧). 계산값은 바뀌지 않는다.
 */
export function evaluateJeonseLoans(
  input: JeonseInput,
  today?: string,
): JeonseProductVerdict[] {
  const region = input.region ?? "seoul";
  const capital = region !== "other";
  return specsFor(region).map((spec) => {
    const fails: string[] = [];
    const checks: string[] = [];
    const oks: string[] = [];

    // 공통: 보증금
    if (!positive(input.depositMan)) {
      checks.push("보증금 미입력");
    } else if (spec.depositCapMan !== null && input.depositMan > spec.depositCapMan) {
      fails.push(
        `보증금 ${fmtMan(input.depositMan)}이 상한 ${fmtMan(spec.depositCapMan)} 초과`,
      );
    } else if (spec.depositCapMan !== null) {
      oks.push(`보증금 상한 ${fmtMan(spec.depositCapMan)} 안`);
    }

    if (spec.policy) {
      // 무주택
      if (!valid(input.homeCount)) checks.push("주택 수 미입력(무주택 요건)");
      else if (input.homeCount > 0) fails.push(`주택 ${input.homeCount}채 보유 — 무주택 요건 탈락`);
      else oks.push("무주택");
      // 순자산 (상한 사실에 유효기한이 있어 만료 시 표시가 붙는다)
      const netAssetLine = (text: string) =>
        withExpiredFactNotice(
          fillFactPlaceholders(text),
          ["fact:beotimmok.net-asset-cap"],
          today,
        );
      if (!valid(input.netAssetsMan)) checks.push(netAssetLine("순자산 미입력(상한 {fact:beotimmok.net-asset-cap})"));
      else if (input.netAssetsMan > NET_ASSET_LIMIT_MAN)
        fails.push(netAssetLine(`순자산 ${fmtMan(input.netAssetsMan)}이 상한 {fact:beotimmok.net-asset-cap} 초과`));
      else oks.push(netAssetLine("순자산 {fact:beotimmok.net-asset-cap} 이하"));
    }

    if (spec.id === "general" || spec.id === "youth") {
      // 부부합산 5,000만 이하
      if (!valid(input.combinedIncomeMan)) {
        if (valid(input.applicantIncomeMan) && input.applicantIncomeMan > 5_000) {
          fails.push(
            `신청인 소득 ${fmtMan(input.applicantIncomeMan)}만으로 합산 상한 5,000만원 초과`,
          );
        } else {
          checks.push("부부합산 소득 미입력(상한 5,000만원)");
        }
      } else if (input.combinedIncomeMan > 5_000) {
        fails.push(`부부합산 ${fmtMan(input.combinedIncomeMan)}이 상한 5,000만원 초과`);
      } else {
        oks.push("부부합산 5,000만원 이하");
      }
    }

    if (spec.id === "youth") {
      if (!valid(input.ageYears)) checks.push("나이 미입력(만 19~34세 요건)");
      else if (input.ageYears < 19 || input.ageYears > 34)
        fails.push(`만 ${input.ageYears}세 — 만 19~34세 요건 밖`);
      else {
        oks.push(`만 ${input.ageYears}세`);
        if (input.ageYears < 25)
          oks.push("만 25세 미만 단독세대주는 한도 1.2억·전용 60㎡ 이하로 축소");
      }
    }

    if (spec.id === "newlywed") {
      // 혼인 7년 이내 또는 결혼 예정
      if (input.marriageStatus === undefined) {
        checks.push("혼인기간·결혼예정 여부 미입력(혼인 7년 이내 요건)");
      } else if (input.marriageStatus === "unmarried") {
        fails.push("미혼 — 신혼부부전용 대상 아님");
      } else if (input.marriageStatus === "planned") {
        oks.push("결혼 예정(3개월 이내 예정인지 신청 시 확인)");
      } else if (!valid(input.marriageYears)) {
        checks.push("혼인기간(년) 미입력(7년 이내 요건)");
      } else if (input.marriageYears > 7) {
        fails.push(`혼인 ${input.marriageYears}년 — 7년 이내 요건 초과`);
      } else {
        oks.push(`혼인 ${input.marriageYears}년`);
      }
      // 합산 7,500만 이하, 초과해도 신청인 5,000만 이하면 가능
      const combined = input.combinedIncomeMan;
      const applicant = input.applicantIncomeMan;
      if (valid(combined) && combined <= 7_500) {
        oks.push("부부합산 7,500만원 이하");
      } else if (valid(applicant) && applicant <= 5_000) {
        oks.push("신청인 소득 5,000만원 이하(합산 초과 시 예외)");
      } else if (valid(combined) && valid(applicant)) {
        fails.push(
          `부부합산 ${fmtMan(combined)}이 7,500만원 초과이고 신청인 ${fmtMan(applicant)}도 5,000만원 초과`,
        );
      } else if (valid(combined)) {
        checks.push("합산 7,500만원 초과 — 신청인 소득 5,000만원 이하인지 확인 필요");
      } else {
        checks.push("부부합산 소득 미입력(상한 7,500만원, 신청인 5,000만원 이하 예외)");
      }
    }

    if (spec.id === "bank") {
      if (!valid(input.applicantIncomeMan)) checks.push("신청인 소득 미입력(상환능력 심사)");
      if (!valid(input.homeCount)) checks.push("주택 수 미입력(보유 시 한도 축소 가능)");
      oks.push("보증기관 보증·소득 상환능력 심사 결과로 한도 확정");
      if (valid(input.homeCount) && input.homeCount > 0) {
        checks.push("주택 보유 시 보증한도 축소 가능(수도권·규제지역 대출 2억 수준)");
      }
      if (positive(input.depositMan)) {
        const guaranteeCap = capital ? 70_000 : 50_000;
        if (input.depositMan > guaranteeCap) {
          checks.push(
            `보증금 ${fmtMan(input.depositMan)}은 공공 보증기관 요건(${fmtMan(guaranteeCap)} 이하) 밖 — SGI 등 별도 심사`,
          );
        }
      }
    }

    if (spec.id === "seoul") {
      if (region !== "seoul") {
        fails.push("서울 전용 제도 — 선택 지역에는 적용 안 됨");
      }
      if (input.marriageStatus === undefined) {
        checks.push("신혼 요건(혼인기간 등) 미입력 — 자격 확인 필요");
      } else if (input.marriageStatus === "unmarried") {
        fails.push("미혼 — 신혼부부 대상 아님");
      } else if (
        input.marriageStatus === "married" &&
        valid(input.marriageYears) &&
        input.marriageYears > 7
      ) {
        checks.push(`혼인 ${input.marriageYears}년 — 신혼 요건 기간 확인 필요`);
      } else {
        oks.push("신혼·결혼예정 입력");
      }
      if (!valid(input.combinedIncomeMan)) {
        if (valid(input.applicantIncomeMan) && input.applicantIncomeMan > FACTS["fact:seoul-newlywed-interest.income-cap.combined"].value) {
          fails.push(
            fillFactPlaceholders(`신청인 소득 ${fmtMan(input.applicantIncomeMan)}만으로 합산 상한 {fact:seoul-newlywed-interest.income-cap.combined} 초과`),
          );
        } else {
          checks.push(fillFactPlaceholders("부부합산 소득 미입력(상한 {fact:seoul-newlywed-interest.income-cap.combined})"));
        }
      } else if (input.combinedIncomeMan > FACTS["fact:seoul-newlywed-interest.income-cap.combined"].value) {
        fails.push(fillFactPlaceholders(`부부합산 ${fmtMan(input.combinedIncomeMan)}이 상한 {fact:seoul-newlywed-interest.income-cap.combined} 초과`));
      } else {
        oks.push(fillFactPlaceholders("부부합산 {fact:seoul-newlywed-interest.income-cap.combined} 이하"));
      }
    }

    if (spec.policy) {
      oks.push("전용면적 85㎡ 이하·계약 후 신청 기한 등 공통 요건은 신청 전 확인");
    }

    const status: JeonseStatus =
      fails.length > 0 ? "ineligible" : checks.length > 0 ? "check" : "eligible";
    const finalStatus: JeonseStatus = status;

    const deposit = positive(input.depositMan) ? input.depositMan : null;
    const loanMan =
      deposit === null
        ? null
        : Math.min(Math.round(deposit * spec.loanRatio), spec.loanCapMan);
    const monthly = (ratePct: number) =>
      loanMan === null ? null : Math.round(((loanMan * ratePct) / 100 / 12) * 10) / 10;
    const fee = (ratePct: number) =>
      deposit === null ? null : Math.round(((deposit * ratePct) / 100) * 2 * 10) / 10;

    return {
      id: spec.id,
      name: spec.name,
      scopeLabel: spec.scopeLabel,
      status: finalStatus,
      statusLabel: JEONSE_STATUS_LABEL[finalStatus],
      reasons: [...fails, ...checks, ...oks],
      depositCapMan: spec.depositCapMan,
      loanCapMan: spec.loanCapMan,
      loanRatio: spec.loanRatio,
      rateLowPct: spec.rateLowPct,
      rateHighPct: spec.rateHighPct,
      exampleRatePct: spec.exampleRatePct,
      loanMan,
      requiredCashMan: deposit === null || loanMan === null ? null : deposit - loanMan,
      monthlyInterestLowMan: monthly(spec.rateLowPct),
      monthlyInterestHighMan: monthly(spec.rateHighPct),
      monthlyInterestExampleMan:
        spec.exampleRatePct === null ? null : monthly(spec.exampleRatePct),
      guaranteeFee2yLowMan: fee(HUG_FEE_LOW_PCT),
      guaranteeFee2yHighMan: fee(HUG_FEE_HIGH_PCT),
      jeonseRatioPct:
        deposit !== null && positive(input.homePriceMan)
          ? Math.round((deposit / input.homePriceMan) * 1000) / 10
          : null,
    };
  });
}

export interface ReturnGuaranteeVerdict {
  status: JeonseStatus;
  statusLabel: string;
  /** (보증금+선순위)/주택가격 %. 입력 부족이면 null */
  debtRatioPct: number | null;
  /** 가입 가능 상한액 = 주택가격×90% − 선순위. 입력 부족이면 null */
  maxDepositMan: number | null;
  /** 전세가율 위험 표시(앱 제안 등급, 공식 등급 아님) */
  riskLabel: string | null;
  message: string;
}

/**
 * 반환보증 90% 규칙: 보증금 + 선순위채권 ≤ 주택가격 × 90%.
 * 선순위 미입력이면 0으로 가정하지 않고 확인 필요로 둔다.
 * 단, 보증금만으로 이미 90%를 넘으면 선순위와 무관하게 초과다.
 */
export function evaluateReturnGuarantee(input: {
  depositMan?: number;
  homePriceMan?: number;
  seniorDebtMan?: number;
}): ReturnGuaranteeVerdict {
  const { depositMan, homePriceMan, seniorDebtMan } = input;
  if (!positive(depositMan) || !positive(homePriceMan)) {
    return {
      status: "check",
      statusLabel: JEONSE_STATUS_LABEL.check,
      debtRatioPct: null,
      maxDepositMan: null,
      riskLabel: null,
      message: "주택가격·선순위채권을 입력하면 90% 이내인지 확정됩니다.",
    };
  }
  const limitMan = Math.floor(homePriceMan * 0.9);
  if (depositMan > limitMan) {
    const ratio = Math.round((depositMan / homePriceMan) * 1000) / 10;
    return {
      status: "ineligible",
      statusLabel: "90% 초과",
      debtRatioPct: ratio,
      maxDepositMan: valid(seniorDebtMan) ? limitMan - seniorDebtMan : limitMan,
      riskLabel: "가입 불가 가능",
      message: `※ 보증금만으로 주택가격의 ${ratio}%입니다. 반환보증 가입이 어려워 계약 제외를 권합니다.`,
    };
  }
  if (!valid(seniorDebtMan)) {
    return {
      status: "check",
      statusLabel: JEONSE_STATUS_LABEL.check,
      debtRatioPct: null,
      maxDepositMan: null,
      riskLabel: null,
      message: `보증금은 주택가격의 ${Math.round((depositMan / homePriceMan) * 1000) / 10}% — 선순위채권을 입력하면 확정됩니다.`,
    };
  }
  const total = depositMan + seniorDebtMan;
  const ratio = Math.round((total / homePriceMan) * 1000) / 10;
  const riskLabel =
    ratio <= 70 ? "낮음" : ratio <= 80 ? "주의" : ratio <= 90 ? "높음" : "가입 불가 가능";
  if (total > limitMan) {
    return {
      status: "ineligible",
      statusLabel: "90% 초과",
      debtRatioPct: ratio,
      maxDepositMan: limitMan - seniorDebtMan,
      riskLabel,
      message: `※ 보증금+선순위가 주택가격의 ${ratio}%입니다. 반환보증 가입이 어려워 계약 제외를 권합니다.`,
    };
  }
  return {
    status: "eligible",
    statusLabel: "90% 이내",
    debtRatioPct: ratio,
    maxDepositMan: limitMan - seniorDebtMan,
    riskLabel,
    message: `보증금+선순위가 주택가격의 ${ratio}%로 90% 규칙 안입니다.`,
  };
}

/**
 * 전세 3.3억 예시 분리 숫자 — 상품을 섞지 않는다.
 * 서울시 이자지원(90%·최대 3억) / 신혼 버팀목(80%·최대 2.5억, 예시 2.9%) /
 * 은행(80%·최대 4억, 예시 4.6%).
 */
export function jeonseDepositExample(depositMan = JEONSE_EXAMPLE_DEPOSIT_MAN) {
  const rows = evaluateJeonseLoans({
    region: "seoul",
    marriageStatus: "married",
    marriageYears: 1,
    ageYears: 30,
    combinedIncomeMan: 6_000,
    applicantIncomeMan: 6_000,
    netAssetsMan: 0,
    homeCount: 0,
    depositMan,
  });
  const pick = (id: JeonseProductId) => rows.find((r) => r.id === id)!;
  return { seoul: pick("seoul"), newlywed: pick("newlywed"), bank: pick("bank") };
}
