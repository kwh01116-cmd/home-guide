// 전세대출 개인별 자격·숫자 판정 — 순수 함수만 둔다(단위: 만원).
//
// 기준: seoul-home-intel/jeonse-loan-research.md (2026-12-15 조사)
// - 버팀목(일반·청년·신혼)과 은행 한도·소득 상한·금리표는
//   src/jeonseCalc.ts 값을 쓴다. 숫자를 여기 다시 적지 않는다.
//   세대원 전원 무주택, 전용 85㎡ 이하 등 공통 요건 중 입력으로 받는 것만
//   판정하고, 면적·계약 시점 등은 "별도 확인" 사유로 남긴다.
// - 은행 금리 구간(연 4.4~4.9%)은 예시다. 실제 한도는 심사로 달라진다.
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
import {
  JEONSE_BANK,
  jeonsePolicyRatePct,
  jeonsePolicyTerms,
  netAssetCapFactId,
  NEWLYWED_APPLICANT_INCOME_CAP_MAN,
  NEWLYWED_INCOME_CAP_MAN,
  policyIncomeCapMan,
  BANK_HOMEOWNER_LOAN_CAP_MAN,
  SEOUL_INTEREST,
  seoulInterestSupport,
} from "./jeonseCalc.ts";

export const JEONSE_AS_OF = "2026-12-26";
/**
 * 전세 예시 보증금 단일 소스(만원). 방법 탭 경로 판정·전세 패널 예시·
 * 가이드 예시가 전부 이 값을 쓴다. 화면마다 다른 예시 보증금을
 * 하드코딩하면 같은 전세인데 숫자가 갈린다(블라인드테스트 P0).
 * 전세 탭 '보증금 예산' 기본값은 이 예시가 아니라 현금+대출상한
 * 계산값이라 다를 수 있고, 그 차이는 화면에 라벨로 밝힌다.
 */
export const JEONSE_EXAMPLE_DEPOSIT_MAN = 33_000;
export const JEONSE_SOURCE =
  "주택도시기금 버팀목 안내 · 서울시 이자지원 안내 · HUG 반환보증 안내 · 은행 금리 공시";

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
  /** 자녀 수. 2명 이상이면 소득 상한과 한도가 올라간다 */
  childCount?: number;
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

/** 아직 안 넣어서 판정을 못 하는 칸 */
export type JeonseMissing =
  | "marriage"
  | "marriageYears"
  | "combinedIncome"
  | "income"
  | "homeCount"
  | "netAssets"
  | "age"
  | "childCount";

export interface JeonseProductVerdict {
  id: JeonseProductId;
  name: string;
  /** 상품 구분 한 줄(서울 전용 등) */
  scopeLabel: string;
  status: JeonseStatus;
  statusLabel: string;
  /** 가능권/확인 필요/불가 이유 */
  reasons: string[];
  /** 불가 이유만 */
  failReasons: string[];
  /** 안 넣은 칸 때문이 아니라, 넣었는데도 남는 확인 */
  confirmReasons: string[];
  /** 안 넣은 칸 */
  missing: JeonseMissing[];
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
  /** exampleRatePct가 입력한 소득·보증금으로 고른 금리표 값인지 */
  rateFromIncome: boolean;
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

function specsFor(region: JeonseRegion, relaxed: boolean): ProductSpec[] {
  const capital = region !== "other";
  // 지방은 기본금리에서 0.2%p를 뺀다.
  const local = (pct: number) => (capital ? pct : Math.round((pct - 0.2) * 10) / 10);
  const policy = (id: "general" | "youth" | "newlywed") => {
    const { depositCapMan, loanCapMan, loanRatio } = jeonsePolicyTerms(id, capital, relaxed);
    return { depositCapMan, loanCapMan, loanRatio, policy: true };
  };
  const regionLabel = capital ? "수도권 기준" : "비수도권 기준";
  const hugLabel = capital ? `${regionLabel} · HUG 보증 한도` : regionLabel;
  return [
    {
      id: "general",
      name: "일반 버팀목",
      scopeLabel: relaxed ? hugLabel : regionLabel,
      ...policy("general"),
      rateLowPct: local(2.5),
      rateHighPct: local(3.5),
      exampleRatePct: null,
    },
    {
      id: "youth",
      name: "청년전용 버팀목",
      scopeLabel: "만 19~34세 · 전국",
      ...policy("youth"),
      rateLowPct: local(2.2),
      rateHighPct: local(3.3),
      exampleRatePct: null,
    },
    {
      id: "newlywed",
      name: "신혼부부전용 버팀목",
      scopeLabel: hugLabel,
      ...policy("newlywed"),
      rateLowPct: local(1.9),
      rateHighPct: local(3.3),
      // 합산 4,000만 초과~6,000만 이하·보증금 1.5억 초과 구간 예시
      exampleRatePct: local(2.9),
    },
    {
      id: "bank",
      name: "은행 전세대출",
      scopeLabel: "보증기관 보증 전제 · 금리 예시 구간",
      depositCapMan: null,
      loanCapMan: JEONSE_BANK.loanCapMan,
      loanRatio: JEONSE_BANK.loanRatio,
      rateLowPct: 4.4,
      rateHighPct: 4.9,
      exampleRatePct: JEONSE_BANK.exampleRatePct,
      policy: false,
    },
    {
      id: "seoul",
      name: "서울시 신혼 이자지원",
      scopeLabel: "서울 전용 · 버팀목과 별도 상품",
      depositCapMan: SEOUL_INTEREST.depositCapMan,
      loanCapMan: SEOUL_INTEREST.loanCapMan,
      loanRatio: SEOUL_INTEREST.loanRatio,
      // 소득을 모를 때의 본인부담 범위: 최저 금리 ~ 지원이 가장 적은 구간.
      // 소득을 알면 아래에서 계산기와 같은 지원금리 표로 바꾼다.
      rateLowPct: SEOUL_INTEREST.minRatePct,
      rateHighPct: SEOUL_INTEREST.maxRatePct,
      exampleRatePct: FACTS["fact:seoul-newlywed-interest.example-rate"].value,
      policy: false,
    },
  ];
}

/** 신혼(혼인 7년 이내·결혼 예정) 여부. 입력이 모자라면 undefined. */
function newlywedOf(input: JeonseInput): boolean | undefined {
  if (input.marriageStatus === "planned") return true;
  if (input.marriageStatus === "unmarried") return false;
  if (input.marriageStatus === "married" && valid(input.marriageYears))
    return input.marriageYears <= 7;
  return undefined;
}

/**
 * 상품별 자격 판정 + 대출액·필요현금·월이자·보증료 추정.
 * today는 규칙 날짜 판정용 시계다(기본 한국 시간 오늘). 순자산 상한은
 * 그날 유효한 값을 고르고, 아는 값의 기한이 모두 지나면
 * '2027년 기준 · 재확인 필요'가 붙는다(⑧).
 */
export function evaluateJeonseLoans(
  input: JeonseInput,
  today?: string,
): JeonseProductVerdict[] {
  const region = input.region ?? "seoul";
  const capital = region !== "other";
  const newlywed = newlywedOf(input);
  const childCount = valid(input.childCount) ? input.childCount : undefined;
  const relaxed = newlywed === true || (childCount ?? 0) >= 2;
  // 혼인·자녀 입력이 비어 있으면 완화될 수도 있어 바로 불가로 두지 않는다.
  const mayRelax = !relaxed && (newlywed === undefined || childCount === undefined);
  const netAssetFactId = netAssetCapFactId(today);
  const netAssetCapMan = FACTS[netAssetFactId].value;
  return specsFor(region, relaxed).map((spec) => {
    const fails: string[] = [];
    const checks: string[] = [];
    const oks: string[] = [];
    const missing: JeonseMissing[] = [];
    const unanswered: string[] = [];
    /** 안 넣은 칸이라 생긴 확인: 문구는 그대로 두고 어느 칸인지 함께 남긴다 */
    const need = (key: JeonseMissing, text: string) => {
      checks.push(text);
      unanswered.push(text);
      missing.push(key);
    };

    /** 혼인·자녀를 넣으면 상한이 올라갈 수 있는 확인 */
    const needRelaxing = (text: string) => {
      checks.push(text);
      const keys: JeonseMissing[] = [];
      if (input.marriageStatus === undefined) keys.push("marriage");
      else if (input.marriageStatus === "married" && !valid(input.marriageYears))
        keys.push("marriageYears");
      if (childCount === undefined) keys.push("childCount");
      if (keys.length > 0) {
        unanswered.push(text);
        missing.push(...keys);
      }
    };

    // 공통: 보증금
    if (!positive(input.depositMan)) {
      checks.push("보증금 미입력");
    } else if (
      spec.id === "general" &&
      mayRelax &&
      input.depositMan > (spec.depositCapMan ?? 0) &&
      input.depositMan <= jeonsePolicyTerms("general", capital, true).depositCapMan
    ) {
      needRelaxing(
        `보증금 상한 ${fmtMan(spec.depositCapMan ?? 0)} 초과 — 신혼·2자녀 이상이면 ${fmtMan(jeonsePolicyTerms("general", capital, true).depositCapMan)}까지`,
      );
    } else if (spec.depositCapMan !== null && input.depositMan > spec.depositCapMan) {
      fails.push(
        `보증금 ${fmtMan(input.depositMan)}이 상한 ${fmtMan(spec.depositCapMan)} 초과`,
      );
    } else if (spec.depositCapMan !== null) {
      oks.push(`보증금 상한 ${fmtMan(spec.depositCapMan)} 안`);
    }

    if (spec.policy) {
      // 무주택
      if (!valid(input.homeCount)) need("homeCount", "주택 수 미입력(무주택 요건)");
      else if (input.homeCount > 0) fails.push(`주택 ${input.homeCount}채 보유 — 무주택 요건 탈락`);
      else oks.push("무주택");
      // 순자산 (상한 사실에 유효기한이 있어 만료 시 표시가 붙는다)
      const netAssetCapText = `{${netAssetFactId}}`;
      const netAssetLine = (text: string) =>
        withExpiredFactNotice(
          fillFactPlaceholders(text),
          [netAssetFactId],
          today,
        );
      if (!valid(input.netAssetsMan)) need("netAssets", netAssetLine(`순자산 미입력(상한 ${netAssetCapText})`));
      else if (input.netAssetsMan > netAssetCapMan)
        fails.push(netAssetLine(`순자산 ${fmtMan(input.netAssetsMan)}이 상한 ${netAssetCapText} 초과`));
      else oks.push(netAssetLine(`순자산 ${netAssetCapText} 이하`));
    }

    if (spec.id === "general" || spec.id === "youth") {
      const capMan = policyIncomeCapMan(newlywed === true, childCount ?? 0);
      const maxCapMan = policyIncomeCapMan(newlywed !== false, childCount ?? 2);
      if (!valid(input.combinedIncomeMan)) {
        if (valid(input.applicantIncomeMan) && input.applicantIncomeMan > maxCapMan) {
          fails.push(
            `신청인 소득 ${fmtMan(input.applicantIncomeMan)}만으로 합산 상한 ${fmtMan(maxCapMan)} 초과`,
          );
        } else {
          need("combinedIncome", `부부합산 소득 미입력(상한 ${fmtMan(capMan)})`);
        }
      } else if (input.combinedIncomeMan > maxCapMan) {
        fails.push(`부부합산 ${fmtMan(input.combinedIncomeMan)}이 상한 ${fmtMan(maxCapMan)} 초과`);
      } else if (input.combinedIncomeMan > capMan) {
        needRelaxing(
          `부부합산 ${fmtMan(input.combinedIncomeMan)} — 신혼은 ${fmtMan(policyIncomeCapMan(true, 0))}, 2자녀 이상은 ${fmtMan(policyIncomeCapMan(false, 2))}까지라 혼인·자녀 입력 필요`,
        );
      } else {
        oks.push(`부부합산 ${fmtMan(capMan)} 이하`);
      }
      if (
        input.marriageYears === 7 &&
        input.marriageStatus === "married" &&
        ((spec.id === "general" && (childCount ?? 0) < 2) ||
          (input.combinedIncomeMan ?? 0) > policyIncomeCapMan(false, childCount ?? 0))
      )
        checks.push("혼인 7년째 — 혼인신고일 기준 7년 이내인지 확인 필요");
    }

    if (spec.id === "youth") {
      if (!valid(input.ageYears)) need("age", "나이 미입력(만 19~34세 요건)");
      else if (input.ageYears < 19 || input.ageYears > 34)
        fails.push(`만 ${input.ageYears}세 — 만 19~34세 요건 밖`);
      else {
        oks.push(`만 ${input.ageYears}세`);
        if (input.ageYears < 25 && newlywed !== true && !childCount)
          checks.push("만 25세 미만 단독세대주면 한도 1.2억·전용 60㎡ 이하 — 단독세대주 여부 확인 필요");
      }
    }

    if (spec.id === "newlywed") {
      // 혼인 7년 이내 또는 결혼 예정
      if (input.marriageStatus === undefined) {
        need("marriage", "혼인기간·결혼예정 여부 미입력(혼인 7년 이내 요건)");
      } else if (input.marriageStatus === "unmarried") {
        fails.push("미혼 — 신혼부부전용 대상 아님");
      } else if (input.marriageStatus === "planned") {
        oks.push("결혼 예정(3개월 이내 예정인지 신청 시 확인)");
      } else if (!valid(input.marriageYears)) {
        need("marriageYears", "혼인기간(년) 미입력(7년 이내 요건)");
      } else if (input.marriageYears > 7) {
        fails.push(`혼인 ${input.marriageYears}년 — 7년 이내 요건 초과`);
      } else if (input.marriageYears === 7) {
        checks.push("혼인 7년째 — 혼인신고일 기준 7년 이내인지 확인 필요");
      } else {
        oks.push(`혼인 ${input.marriageYears}년`);
      }
      // 합산 7,500만 이하, 초과해도 신청인 5,000만 이하면 가능
      const combined = input.combinedIncomeMan;
      const applicant = input.applicantIncomeMan;
      if (valid(combined) && combined <= NEWLYWED_INCOME_CAP_MAN) {
        oks.push("부부합산 7,500만원 이하");
      } else if (valid(applicant) && applicant <= NEWLYWED_APPLICANT_INCOME_CAP_MAN) {
        oks.push("신청인 소득 5,000만원 이하(합산 초과 시 예외)");
      } else if (
        valid(combined) &&
        valid(applicant) &&
        input.marriageStatus !== "unmarried" &&
        combined - applicant <= NEWLYWED_APPLICANT_INCOME_CAP_MAN &&
        combined >= applicant
      ) {
        checks.push("배우자가 신청하면 가능할 수 있음 — 배우자가 임대차계약의 계약자인지 은행 확인 필요");
      } else if (valid(combined) && valid(applicant)) {
        fails.push(
          `부부합산 ${fmtMan(combined)}이 7,500만원 초과이고 신청인 ${fmtMan(applicant)}도 5,000만원 초과`,
        );
      } else if (valid(combined)) {
        checks.push("합산 7,500만원 초과 — 신청인 소득 5,000만원 이하인지 확인 필요");
      } else {
        need("combinedIncome", "부부합산 소득 미입력(상한 7,500만원, 신청인 5,000만원 이하 예외)");
      }
    }

    if (spec.id === "bank") {
      if (!valid(input.applicantIncomeMan)) need("income", "신청인 소득 미입력(상환능력 심사)");
      if (!valid(input.homeCount)) need("homeCount", "주택 수 미입력(보유 시 한도 축소 가능)");
      oks.push("보증기관 보증·소득 상환능력 심사 결과로 한도 확정");
      if (valid(input.homeCount) && input.homeCount > 0) {
        checks.push("주택 보유 시 보증한도 축소 가능(수도권·규제지역 대출 2억 수준)");
      }
      if (positive(input.depositMan)) {
        const guaranteeCap = capital
          ? JEONSE_BANK.depositCapCapitalMan
          : JEONSE_BANK.depositCapLocalMan;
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
        need("marriage", "신혼 요건(혼인기간 등) 미입력 — 자격 확인 필요");
      } else if (input.marriageStatus === "unmarried") {
        fails.push("미혼 — 신혼부부 대상 아님");
      } else if (
        input.marriageStatus === "married" &&
        valid(input.marriageYears) &&
        input.marriageYears > 7
      ) {
        fails.push(`혼인 ${input.marriageYears}년 — 7년 이내 요건 초과`);
      } else if (input.marriageStatus === "married" && !valid(input.marriageYears)) {
        need("marriageYears", "혼인기간(년) 미입력(7년 이내 요건)");
      } else if (input.marriageStatus === "married" && input.marriageYears === 7) {
        checks.push("혼인 7년째 — 혼인신고일 기준 7년 이내인지 확인 필요");
      } else {
        oks.push("신혼·결혼예정 입력");
      }
      if (!valid(input.homeCount)) need("homeCount", "주택 수 미입력(무주택 요건)");
      else if (input.homeCount > 0)
        fails.push(`주택 ${input.homeCount}채 보유 — 무주택 요건 탈락`);
      if (!valid(input.combinedIncomeMan)) {
        if (valid(input.applicantIncomeMan) && input.applicantIncomeMan > FACTS["fact:seoul-newlywed-interest.income-cap.combined"].value) {
          fails.push(
            fillFactPlaceholders(`신청인 소득 ${fmtMan(input.applicantIncomeMan)}만으로 합산 상한 {fact:seoul-newlywed-interest.income-cap.combined} 초과`),
          );
        } else {
          need("combinedIncome", fillFactPlaceholders("부부합산 소득 미입력(상한 {fact:seoul-newlywed-interest.income-cap.combined})"));
        }
      } else if (input.combinedIncomeMan > FACTS["fact:seoul-newlywed-interest.income-cap.combined"].value) {
        fails.push(fillFactPlaceholders(`부부합산 ${fmtMan(input.combinedIncomeMan)}이 상한 {fact:seoul-newlywed-interest.income-cap.combined} 초과`));
      } else {
        oks.push(fillFactPlaceholders("부부합산 {fact:seoul-newlywed-interest.income-cap.combined} 이하"));
      }
    }

    if (spec.policy) {
      if (spec.id !== "youth") {
        const terms = jeonsePolicyTerms(
          spec.id === "general" ? "general" : "newlywed",
          capital,
          relaxed || spec.id === "newlywed",
        );
        if (terms.loanCapHfMan < terms.loanCapMan)
          oks.push(`HF 보증이면 한도 ${fmtMan(terms.loanCapHfMan)}`);
      }
      oks.push("전용면적 85㎡ 이하·계약 후 신청 기한 등 공통 요건은 신청 전 확인");
    }

    const status: JeonseStatus =
      fails.length > 0 ? "ineligible" : checks.length > 0 ? "check" : "eligible";
    const finalStatus: JeonseStatus = status;
    // 소득과 보증금을 알면 예시 대신 금리표 값을 쓴다(우대 적용 전).
    const seoulRatePct =
      spec.id === "seoul" && valid(input.combinedIncomeMan)
        ? seoulInterestSupport(
            input.combinedIncomeMan,
            childCount ?? 0,
            input.marriageStatus === "planned",
          ).ratePct
        : null;
    const rateFromIncome =
      seoulRatePct !== null ||
      (spec.policy && valid(input.combinedIncomeMan) && positive(input.depositMan));
    const exampleRatePct = seoulRatePct !== null
      ? seoulRatePct
      : rateFromIncome
      ? jeonsePolicyRatePct(
          spec.id as "general" | "youth" | "newlywed",
          capital,
          input.combinedIncomeMan as number,
          input.depositMan as number,
        )
      : spec.exampleRatePct;

    // 계산기와 같은 한도: 수도권에서 주택이 있으면 은행도 2억까지로 본다
    const loanCapMan =
      spec.id === "bank" && capital && (input.homeCount ?? 0) > 0
        ? BANK_HOMEOWNER_LOAN_CAP_MAN
        : spec.loanCapMan;
    const deposit = positive(input.depositMan) ? input.depositMan : null;
    const loanMan =
      deposit === null
        ? null
        : Math.min(Math.round(deposit * spec.loanRatio), loanCapMan);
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
      failReasons: fails,
      confirmReasons: checks.filter((text) => !unanswered.includes(text)),
      missing: [...new Set(missing)],
      depositCapMan: spec.depositCapMan,
      loanCapMan,
      loanRatio: spec.loanRatio,
      rateLowPct: seoulRatePct ?? spec.rateLowPct,
      rateHighPct: seoulRatePct ?? spec.rateHighPct,
      exampleRatePct,
      rateFromIncome,
      loanMan,
      requiredCashMan: deposit === null || loanMan === null ? null : deposit - loanMan,
      monthlyInterestLowMan: monthly(seoulRatePct ?? spec.rateLowPct),
      monthlyInterestHighMan: monthly(seoulRatePct ?? spec.rateHighPct),
      monthlyInterestExampleMan:
        exampleRatePct === null ? null : monthly(exampleRatePct),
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
 * 서울시 이자지원(90%·최대 3억, 예시 2.7%) / 신혼 버팀목(80%·최대 2.5억, 예시 2.9%) /
 * 은행(80%·최대 4억, 예시 4.63%).
 */
export function jeonseDepositExample(depositMan = JEONSE_EXAMPLE_DEPOSIT_MAN) {
  const input: JeonseInput = {
    region: "seoul",
    marriageStatus: "married",
    marriageYears: 1,
    ageYears: 30,
    combinedIncomeMan: 6_000,
    applicantIncomeMan: 6_000,
    netAssetsMan: 0,
    homeCount: 0,
    depositMan,
  };
  const rows = evaluateJeonseLoans(input);
  const pick = (id: JeonseProductId) => rows.find((r) => r.id === id)!;
  // 서울시는 소득 구간마다 금리가 달라 가이드와 같은 예시 금리로 보여준다.
  const seoul = evaluateJeonseLoans({ ...input, combinedIncomeMan: undefined }).find(
    (r) => r.id === "seoul",
  )!;
  return { seoul, newlywed: pick("newlywed"), bank: pick("bank") };
}
