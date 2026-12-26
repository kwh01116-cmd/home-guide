// 순수 계산 함수 — 앱 전체의 단일 계산 원천. 단위는 전부 만원.
//
// 모델 전제 (ASSUMPTIONS로 export. 화면에는 한 줄 요약만 공개한다):
// - 서울·규제지역·생애최초가 기본 전제다. 조건(Conditions)으로 바꿀 수 있다.
// - LTV: 규제지역 생애최초 70%(세대원 전원 소유 이력 없음 전제),
//   서민·실수요 60%(합산소득 9,000만 이하 또는 해당 확인, 가격 8억 이하,
//   무주택), 규제지역 일반 40%, 규제지역 2주택 이상 추가구입 0%,
//   비규제 70%, 지방(그 외 지역) 비규제 생애최초 80%.
// - 대출 = min(시가 LTV한도 - 방공제, DSR, DTI, 시가 가격별 상한).
//   방공제는 LTV 항에서만 차감한다(DSR·DTI·가격상한이 병목이면 영향 없음).
//   LTV·가격상한 기준은 호가가 아닌 시가(담보평가액)이며, 시가 미입력 시
//   호가로 대체하고 그 경고를 판정 사유에 남긴다.
// - DTI: 생애최초·서민 60%, 규제 일반 40%, 비규제 60%.
//   (주담대 연원리금 + 기타대출 연이자)/소득, 약정 4.5%·30년 환산.
//   총대출(기존+신규) 1억원 이하면 차주단위 DSR 미적용(DTI는 적용).
// - DSR 상한: 소득 비례 환산값(기준소득 1억 → 42,300만원)을 기준금리 유형(변동, 스트레스 가산 +3.00%p) 값으로 고정하고,
//   다른 금리 유형은 원리금균등 환산 비율로 조정한다. 순수 원리금 환산
//   (연소득 1억·약정 4.5%+스트레스 3.0%p·30년·DSR 40%)은 약 4.77억으로,
//   모델값 4.23억은 그 약 88.7%다(할인 약 -11.3%). 할인 근거는 은행 심사·
//   소득 인정 변수이며, 계수·순수값을 dsrCapBreakdown으로 공개한다.
//   약정금리 4.5%는 공시 평균이 아닌 모델 가정이다(유형별 실제 금리와 다름).
// - 기존대출: 종류를 알면 연 원리금을 주담대 원금으로 환산해 차감한다.
//   신용대출 일시상환은 공식 산정 max(잔액, 약정한도)/5 + 잔액×금리
//   (잔액 1억 초과 시 금리 +1.5%p 스트레스), 남은 만기 입력 시 분할상환
//   환산을 유지한다. 장기 주담대 환산은 잔액보다 작다.
//   종류 미입력 시 점값은 잔액 전액 차감을 임시로 쓰되, 이는 보수적이라고
//   주장하지 않는다 — 환산 구간(장기 주담대~신용대출 5년)을 함께 반환하고
//   구간이 판정을 걸치면 경계로 강등한다.
// - 필요현금: 후보 평가(evaluateCandidate)와 조건 기준 상한
//   (ceilingForConditions)은 취득세(생애최초 감면 반영)·지방교육세·
//   중개보수(부가세 포함) 추정을 포함한다. 등기·채권할인·인지 등
//   부대비용(fact:closing-costs.range 구간)은 점값에 넣지 않지만, 필요현금
//   구간 상단에 구간 상단을 더해 판정한다(구간이 현금을 걸치면 경계·확인 필요).
// - 방공제(서울 1방 5,500만원): 면제(MCI·MCG 가입 등)가 확인된 경우에만
//   면제로 확정한다. 미확인이면 구간 상단에 LTV 항 차감을 반영하고
//   실제 대출 감소액이 있을 때만 경계 사유가 된다(DSR 병목이면 영향 0).
//   면제 불가가 확인되면 점값 LTV 한도에서 차감한다. 아파트 1방 전제가
//   기본이며 bangGongjeRooms로 방 수를 곱한다. MCG 보증료는 미반영.
// - 주택가격별 대출상한(수도권·규제지역 전체): 15억 이하 6억 /
//   15억 초과~25억 4억 / 25억 초과 2억. 경기 비규제에도 적용된다.
// - 지역 전제(규제·방공제)는 src/regions.ts 표를 따르고, 선택 지역이
//   확정되면 Conditions.districtName으로 들어와 방공제 금액을 정한다.
//   출처·기준일은 REGION_PREMISE_SOURCE(2026-12-15 확인).

import {
  evaluateJeonseLoans,
  JEONSE_EXAMPLE_DEPOSIT_MAN,
  type MarriageStatus,
  type JeonseMissing,
  type JeonseProductVerdict,
} from "./jeonse.ts";
import { evaluateJeonseCalc, todayInKorea, type JeonseCalcInput } from "./jeonseCalc.ts";
import {
  isHardRestriction,
  verdictWord,
  type PolicyVerdictCode,
  type PolicyVerdictWord,
  type Reason,
  type VerdictWord,
} from "./ontology/reasons.ts";
import {
  EXAMPLE_PERSONA,
  FACTS,
  fillFactPlaceholders,
} from "./ontology/facts.ts";
import {
  entryByName,
  premiseForSelection,
  sidoFromRegionLabel,
  type Sido,
} from "./regions.ts";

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
  /** 규제지역 서민·실수요자 LTV */
  ltvSeominRegulated: 0.6,
  /** 지방(그 외 지역) 비규제 생애최초 LTV */
  ltvFirstHomeOtherNonRegulated: 0.8,
  /** 서민·실수요 요건: 부부합산 소득 상한·주택가격 상한(만원) */
  seominCombinedIncomeLimitMan: 9_000,
  seominPriceCapMan: 80_000,
  /** DTI 비율: 생애최초·서민 / 규제 일반 / 비규제 */
  dtiRatioFirstOrSeomin: 0.6,
  dtiRatioRegulated: 0.4,
  dtiRatioNonRegulated: 0.6,
  /** 총대출 이 금액(만원) 이하면 차주단위 DSR 미적용 */
  dsrExemptTotalMan: 10_000,
  /** 신용대출 잔액 1억 초과 시 DSR 산정 스트레스 가산(%p) */
  existingCreditStressAddonPp: 1.5,
  /** DSR 추정 구간 하단 약정금리(한국은행 2026-10 신규취급 평균, %) */
  dsrRangeLowContractRatePct: 4.98,
  /** 서울 방공제(만원). 면제는 MCI·MCG 등 확인 시에만 확정. */
  bangGongjeSeoulMan: FACTS["fact:bang-gongje.seoul"].value,
  /** 등기·채권할인·인지 등 부대비용 추정 구간(만원). 점값 제외, 판정 구간에 반영.
   * 값의 단일 원천은 fact:closing-costs.range (src/ontology/facts.ts). */
  registrationCostsLowMan: FACTS["fact:closing-costs.range"].value[0],
  registrationCostsHighMan: FACTS["fact:closing-costs.range"].value[1],
  /** 기존대출 환산 가정: 신용대출(DSR 산정 5년 분할 가정)·장기 주담대 */
  existingCreditRatePct: 5,
  existingCreditTermYears: 5,
  existingMortgageRatePct: 4.5,
  existingMortgageTermYears: 30,
  /** 생애최초 취득세 감면 한도(만원), 주택가격 12억 이하 */
  firstHomeTaxReliefMan: 200,
  firstHomeTaxReliefPriceCapMan: 120_000,
  /** 기준일 */
  asOf: "2026-12-22",
} as const;

/**
 * 화면 공개용 전제 한 줄 — 지역·규제·생애최초·LTV·방공제 상태·기준일만.
 * 공식·모델값·출처 줄글은 화면에 내지 않는다(상세 전제는 파일 상단 주석).
 */
export function assumptionText(conditions?: Conditions): string {
  const c = conditions
    ? resolveConditions(conditions)
    : {
        cashMan: 0, incomeMan: 0, existingDebtMan: 0, monthlySavingMan: 0,
        region: "seoul" as Region, regulated: true, districtName: undefined, firstHome: true,
        existingDebtType: undefined, existingDebtRatePct: undefined,
        existingDebtTermYears: undefined, bangGongjeExempt: undefined,
        combinedIncomeMan: undefined, newlywedOrMultiChild: undefined,
        dualIncome: undefined,
        marriageStatus: undefined, marriageYears: undefined, ageYears: undefined,
        netAssetsMan: undefined, homeCount: undefined, jeonseDepositMan: undefined,
        jeonseHomePriceMan: undefined, jeonseSeniorDebtMan: undefined,
        seominRealDemand: undefined, existingDebtLimitMan: undefined,
        hasJeonseLoan: undefined, bangGongjeRooms: undefined,
        userType: undefined, spouseIncomeMan: undefined, incomeType: undefined,
        jeonseReturnMan: undefined, homeSaleNetMan: undefined,
        includeJeonseReturn: undefined, includeHomeSaleNet: undefined,
        childCount: undefined, newlywed: undefined, temporaryTwoHome: undefined,
      };
  const region =
    c.districtName ||
    (c.region === "seoul" ? "서울" : c.region === "capital" ? "수도권" : "그 외 지역");
  const firstHomeLabel = c.firstHome
    ? "생애최초"
    : isSeominRealDemand(c)
      ? "서민·실수요"
      : "생애최초 아님";
  const bangLabel =
    c.bangGongjeExempt === true
      ? "방공제 면제 확인됨"
      : c.bangGongjeExempt === false
        ? "방공제 차감 반영"
        : "방공제 면제 미확인";
  return (
    `${region}·${c.regulated ? "규제지역" : "비규제지역"}·${firstHomeLabel} · ` +
    `LTV ${Math.round(ltvFor(c) * 100)}% · ${bangLabel} · ${ASSUMPTIONS.asOf} 기준`
  );
}


export const LTV = ASSUMPTIONS.ltvFirstHomeRegulated;
export const DSR_CAP_AT_INCOME_1EOK_MAN = 42_300;
export const REFERENCE_INCOME_MAN = 10_000;

/**
 * 금리 유형별 스트레스 가산(%p). loan 대시보드와 같은 값을 쓴다.
 * 모델 한도는 전 유형 같은 약정금리(4.5% 가정)로 계산한다 — 유형 순위는
 * 그 전제에서 구조적으로 정해진다. referenceContractRatePct는 한국은행
 * 2026-10 신규취급 평균(고정 5.13%·변동 4.90%)으로, 실제 금리 차등 시
 * 한도가 얼마나 달라지는지 민감도를 보여주는 참고값이다(혼합·주기는
 * 대응 평균이 없어 null).
 */
export const RATE_TYPES = [
  { id: "variable", name: "변동", stressAddonPp: 3.0, referenceContractRatePct: 4.9 },
  { id: "mixed5", name: "혼합 5년", stressAddonPp: 2.4, referenceContractRatePct: null },
  { id: "periodic5", name: "주기 5년", stressAddonPp: 1.2, referenceContractRatePct: null },
  { id: "fixed", name: "고정", stressAddonPp: 0, referenceContractRatePct: 5.13 },
] as const;

export type Region = "seoul" | "capital" | "other";
export type ConditionsSource = "example" | "user";

export type ExistingDebtType = "credit" | "mortgage" | "unknown";

/** 첫 진입 사용자 유형. 경로 순서·추천 가중·기본값·현금 출처 노출에 쓴다. */
export type UserType = "wolse" | "jeonse" | "newlywed-buy" | "owner" | "other";

export const USER_TYPES: { id: UserType; label: string; hint: string }[] = [
  { id: "wolse", label: "무주택 월세", hint: "월세·청약 경로를 앞에 둬요" },
  { id: "jeonse", label: "전세 거주", hint: "전세·월세 경로와 보증금 반환 우선" },
  { id: "newlywed-buy", label: "신혼 매수", hint: "매수 경로와 정책대출 상향 우선" },
  { id: "owner", label: "기존 주택 보유", hint: "생애최초 제외, 매도 순현금 기준" },
  { id: "other", label: "기타·1인", hint: "기본 순서" },
];

export function userTypeLabel(type: UserType | undefined): string {
  return USER_TYPES.find((t) => t.id === type)?.label ?? "미선택";
}

/** 소득 종류. 사업소득은 매출이 아니라 소득금액(순소득) 기준이다. */
export type IncomeType = "earned" | "business";

export interface Conditions {
  cashMan: number;
  incomeMan: number;
  existingDebtMan: number;
  /** 월 저축 가능액(만원). 저축 경로 도달 기간 계산용. */
  monthlySavingMan?: number;
  region?: Region;
  regulated?: boolean;
  /**
   * 선택 지역 표시이름("성남 분당구"·"과천시"·"서울 전역"·"경기 전역").
   * 있으면 방공제 금액을 지역 표에서 확정한다. 수동 전제 토글은 override로 남는다.
   */
  districtName?: string;
  firstHome?: boolean;
  /** 기존대출 종류. 미입력/unknown이면 환산 구간으로 표시한다. */
  existingDebtType?: ExistingDebtType;
  /** 기존대출 금리(%)·남은 만기(년). 알면 환산에 쓴다. */
  existingDebtRatePct?: number;
  existingDebtTermYears?: number;
  /** 방공제 면제(MCI·MCG 등) 확인 여부. undefined=미확인(경계 판정). */
  bangGongjeExempt?: boolean;
  /** 부부합산 소득(만원). 정책대출 판정용. 미입력 시 상향 구간은 확인 필요. */
  combinedIncomeMan?: number;
  /** 신혼·자녀 등 정책대출 소득 상향 요건 해당 여부. */
  newlywedOrMultiChild?: boolean;
  /** 맞벌이 여부(신생아 특례 상향 요건). */
  dualIncome?: boolean;
  /** 자녀 수. 보금자리 상향(1자녀 9,000만·2자녀 이상 1억)과 디딤돌 신혼·2자녀 한도 판정용. */
  childCount?: number;
  /**
   * 신혼 여부(혼인 7년 이내·결혼 예정). 미입력 시 marriageStatus·marriageYears로
   * 추정한다. 신혼 1인 소득특례(디딤돌·보금자리)와 상향 판정에 쓴다.
   */
  newlywed?: boolean;
  /** 일시적 2주택(종전 주택 처분 조건) 여부. true면 취득세 중과에서 제외한다. */
  temporaryTwoHome?: boolean;
  /* --- 전세대출 개인별 판정 입력(미입력이면 확인 필요) --- */
  /** 혼인 상태. 결혼 예정 포함. */
  marriageStatus?: MarriageStatus;
  /** 혼인기간(년). marriageStatus가 married일 때 쓴다. */
  marriageYears?: number;
  /** 만 나이(년). 청년전용 판정용. */
  ageYears?: number;
  /** 순자산(만원). 버팀목 상한 3.45억 판정용. */
  netAssetsMan?: number;
  /** 보유 주택 수. 0보다 크면 정책 전세대출 불가 쪽. */
  homeCount?: number;
  /** 전세 보증금(만원). */
  jeonseDepositMan?: number;
  /** 전세 주택가격(만원). 전세가율·반환보증 90% 규칙용. */
  jeonseHomePriceMan?: number;
  /** 선순위채권(만원). 반환보증 90% 규칙용. */
  jeonseSeniorDebtMan?: number;
  /**
   * 서민·실수요자 해당 여부. true면 합산소득 미입력이어도 LTV 60%·DTI 60%
   * 요건으로 본다(가격 8억 이하·무주택 요건은 별도 확인). false면
   * 합산소득이 낮아도 서민 우대를 적용하지 않는다. 미입력 시 합산소득
   * 9,000만원 이하로 자동 판정한다.
   */
  seominRealDemand?: boolean;
  /** 기존 신용대출 약정한도(만원). 마이너스통장 등 잔액보다 크면 DSR 산정에 쓴다. */
  existingDebtLimitMan?: number;
  /** 전세대출 보유 여부. 규제지역 3억 초과 아파트 취득 제한 판정용. */
  hasJeonseLoan?: boolean;
  /** 방공제 방 수. 기본 1(아파트). 다가구·다세대는 방 수만큼 곱한다. */
  bangGongjeRooms?: number;
  /** 사용자 유형(첫 진입 게이트 또는 내 정보에서 선택). 미선택이면 기본 순서. */
  userType?: UserType;
  /**
   * 배우자 연소득(만원). 부부합산은 combinedIncomeMan 직접 입력이 있으면
   * 그 값, 없으면 본인+배우자로 자동 계산한다(combinedIncomeOf).
   * incomeMan은 본인 소득이다(구버전 저장값의 연소득도 본인 소득으로 본다).
   */
  spouseIncomeMan?: number;
  /** 본인 소득 종류(근로/사업). 안내 문구 구분용, 금액은 소득금액 기준. */
  incomeType?: IncomeType;
  /** 전세 보증금 반환액(만원). 만기·이사 시점에 쓸 수 있는 돈. */
  jeonseReturnMan?: number;
  /** 기존 주택 매도 순현금(만원). 매도가-대출상환-세금·비용 후 남는 돈. */
  homeSaleNetMan?: number;
  /** 보증금 반환액을 매수 상한 현금에 포함할지. 미입력이면 입력값이 있을 때 포함. */
  includeJeonseReturn?: boolean;
  /** 매도 순현금을 매수 상한 현금에 포함할지. 미입력이면 입력값이 있을 때 포함. */
  includeHomeSaleNet?: boolean;
}

export interface ResolvedConditions {
  cashMan: number;
  incomeMan: number;
  existingDebtMan: number;
  monthlySavingMan: number;
  region: Region;
  regulated: boolean;
  districtName: string | undefined;
  firstHome: boolean;
  existingDebtType: ExistingDebtType | undefined;
  existingDebtRatePct: number | undefined;
  existingDebtTermYears: number | undefined;
  bangGongjeExempt: boolean | undefined;
  combinedIncomeMan: number | undefined;
  newlywedOrMultiChild: boolean | undefined;
  dualIncome: boolean | undefined;
  childCount: number | undefined;
  newlywed: boolean | undefined;
  temporaryTwoHome: boolean | undefined;
  marriageStatus: MarriageStatus | undefined;
  marriageYears: number | undefined;
  ageYears: number | undefined;
  netAssetsMan: number | undefined;
  homeCount: number | undefined;
  jeonseDepositMan: number | undefined;
  jeonseHomePriceMan: number | undefined;
  jeonseSeniorDebtMan: number | undefined;
  seominRealDemand?: boolean;
  existingDebtLimitMan?: number;
  hasJeonseLoan?: boolean;
  bangGongjeRooms?: number;
  userType: UserType | undefined;
  spouseIncomeMan: number | undefined;
  incomeType: IncomeType | undefined;
  jeonseReturnMan: number | undefined;
  homeSaleNetMan: number | undefined;
  includeJeonseReturn: boolean | undefined;
  includeHomeSaleNet: boolean | undefined;
}

// 공개용 예시값이다. 실제 사용자는 내 정보에서 본인 값으로 바꾼다.
export const DEFAULT_CONDITIONS: ResolvedConditions = {
  cashMan: EXAMPLE_PERSONA.cashMan,
  incomeMan: EXAMPLE_PERSONA.incomeMan,
  existingDebtMan: EXAMPLE_PERSONA.existingDebtMan,
  // 카드 예시와 공통 월 저축 200만(Kim 결정 2026-12-19, facts.ts).
  monthlySavingMan: EXAMPLE_PERSONA.monthlySavingMan,
  region: "seoul",
  regulated: true,
  districtName: undefined,
  firstHome: true,
  existingDebtType: undefined,
  existingDebtRatePct: undefined,
  existingDebtTermYears: undefined,
  bangGongjeExempt: undefined,
  combinedIncomeMan: undefined,
  newlywedOrMultiChild: undefined,
  dualIncome: undefined,
  childCount: undefined,
  newlywed: undefined,
  temporaryTwoHome: undefined,
  marriageStatus: undefined,
  marriageYears: undefined,
  ageYears: undefined,
  netAssetsMan: undefined,
  homeCount: undefined,
  jeonseDepositMan: undefined,
  jeonseHomePriceMan: undefined,
  jeonseSeniorDebtMan: undefined,
  seominRealDemand: undefined,
  existingDebtLimitMan: undefined,
  hasJeonseLoan: undefined,
  bangGongjeRooms: undefined,
  userType: undefined,
  spouseIncomeMan: undefined,
  incomeType: undefined,
  jeonseReturnMan: undefined,
  homeSaleNetMan: undefined,
  includeJeonseReturn: undefined,
  includeHomeSaleNet: undefined,
};

const nonNeg = (v: number | undefined, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : fallback;

/** 선택 입력: 미입력·비정상값은 undefined로 남겨 "확인 필요" 판정을 유지한다. */
const optNonNeg = (v: number | undefined): number | undefined =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined;

/** 누락된 전제를 기본 전제(서울·규제·생애최초)로 채운다. */
export function resolveConditions(c: Conditions): ResolvedConditions {
  return {
    cashMan: nonNeg(c.cashMan, 0),
    incomeMan: nonNeg(c.incomeMan, 0),
    existingDebtMan: nonNeg(c.existingDebtMan, 0),
    monthlySavingMan: nonNeg(c.monthlySavingMan, DEFAULT_CONDITIONS.monthlySavingMan),
    region: c.region ?? DEFAULT_CONDITIONS.region,
    regulated: c.regulated ?? DEFAULT_CONDITIONS.regulated,
    districtName:
      typeof c.districtName === "string" && c.districtName.trim()
        ? c.districtName.trim()
        : undefined,
    firstHome: c.firstHome ?? DEFAULT_CONDITIONS.firstHome,
    existingDebtType:
      c.existingDebtType === "credit" || c.existingDebtType === "mortgage"
        ? c.existingDebtType
        : undefined,
    existingDebtRatePct:
      typeof c.existingDebtRatePct === "number" && c.existingDebtRatePct >= 0
        ? c.existingDebtRatePct
        : undefined,
    existingDebtTermYears:
      typeof c.existingDebtTermYears === "number" && c.existingDebtTermYears > 0
        ? c.existingDebtTermYears
        : undefined,
    bangGongjeExempt:
      typeof c.bangGongjeExempt === "boolean" ? c.bangGongjeExempt : undefined,
    combinedIncomeMan:
      typeof c.combinedIncomeMan === "number" && Number.isFinite(c.combinedIncomeMan)
        ? Math.max(0, c.combinedIncomeMan)
        : undefined,
    newlywedOrMultiChild:
      typeof c.newlywedOrMultiChild === "boolean" ? c.newlywedOrMultiChild : undefined,
    dualIncome: typeof c.dualIncome === "boolean" ? c.dualIncome : undefined,
    childCount:
      typeof c.childCount === "number" && Number.isFinite(c.childCount) && c.childCount >= 0
        ? Math.floor(c.childCount)
        : undefined,
    newlywed: typeof c.newlywed === "boolean" ? c.newlywed : undefined,
    temporaryTwoHome:
      typeof c.temporaryTwoHome === "boolean" ? c.temporaryTwoHome : undefined,
    marriageStatus:
      c.marriageStatus === "married" ||
      c.marriageStatus === "planned" ||
      c.marriageStatus === "unmarried"
        ? c.marriageStatus
        : undefined,
    marriageYears: optNonNeg(c.marriageYears),
    ageYears: optNonNeg(c.ageYears),
    netAssetsMan: optNonNeg(c.netAssetsMan),
    homeCount: optNonNeg(c.homeCount),
    jeonseDepositMan: optNonNeg(c.jeonseDepositMan),
    jeonseHomePriceMan: optNonNeg(c.jeonseHomePriceMan),
    jeonseSeniorDebtMan: optNonNeg(c.jeonseSeniorDebtMan),
    seominRealDemand:
      typeof c.seominRealDemand === "boolean" ? c.seominRealDemand : undefined,
    existingDebtLimitMan: optNonNeg(c.existingDebtLimitMan),
    hasJeonseLoan: typeof c.hasJeonseLoan === "boolean" ? c.hasJeonseLoan : undefined,
    bangGongjeRooms:
      typeof c.bangGongjeRooms === "number" &&
      Number.isFinite(c.bangGongjeRooms) &&
      c.bangGongjeRooms >= 0
        ? Math.floor(c.bangGongjeRooms)
        : undefined,
    userType: USER_TYPES.some((t) => t.id === c.userType) ? c.userType : undefined,
    spouseIncomeMan: optNonNeg(c.spouseIncomeMan),
    incomeType:
      c.incomeType === "earned" || c.incomeType === "business" ? c.incomeType : undefined,
    jeonseReturnMan: optNonNeg(c.jeonseReturnMan),
    homeSaleNetMan: optNonNeg(c.homeSaleNetMan),
    includeJeonseReturn:
      typeof c.includeJeonseReturn === "boolean" ? c.includeJeonseReturn : undefined,
    includeHomeSaleNet:
      typeof c.includeHomeSaleNet === "boolean" ? c.includeHomeSaleNet : undefined,
  };
}

/**
 * 부부합산 소득(만원). 직접 입력(combinedIncomeMan)이 있으면 그 값을,
 * 없으면 배우자 소득 입력 시 본인+배우자를 쓴다. 둘 다 없으면 undefined
 * (합산 기준 판정은 확인 필요로 남는다 — 본인 소득으로 대신하지 않는다).
 */
export function combinedIncomeOf(conditions: Conditions): number | undefined {
  const c = resolveConditions(conditions);
  if (c.combinedIncomeMan !== undefined) return c.combinedIncomeMan;
  if (c.spouseIncomeMan !== undefined) return c.incomeMan + c.spouseIncomeMan;
  return undefined;
}

/** 합산 소득의 출처: 직접 입력 / 자동 계산(본인+배우자) / 미입력. */
export function combinedIncomeSource(
  conditions: Conditions,
): "manual" | "auto" | "none" {
  const c = resolveConditions(conditions);
  if (c.combinedIncomeMan !== undefined) return "manual";
  if (c.spouseIncomeMan !== undefined) return "auto";
  return "none";
}

export interface CashBreakdown {
  /** 보유 현금 */
  heldMan: number;
  /** 상한 계산에 포함된 보증금 반환액(미포함·미입력이면 0) */
  jeonseReturnIncludedMan: number;
  /** 상한 계산에 포함된 매도 순현금(미포함·미입력이면 0) */
  homeSaleNetIncludedMan: number;
  /** 입력했지만 포함 토글이 꺼져 빠진 금액 합계 */
  excludedMan: number;
  /** 매수 상한·부족액 계산에 쓰는 현금 합계 */
  totalMan: number;
}

/**
 * 현금 출처 합산. 반환액·매도 순현금은 입력값이 있고 포함 토글이
 * 꺼져 있지 않을 때만 상한 현금에 넣는다. 화면은 이 breakdown으로
 * 포함 여부를 그대로 표시한다.
 */
export function cashBreakdown(conditions: Conditions): CashBreakdown {
  const c = resolveConditions(conditions);
  const jeonseIn =
    c.includeJeonseReturn !== false && (c.jeonseReturnMan ?? 0) > 0
      ? (c.jeonseReturnMan as number)
      : 0;
  const saleIn =
    c.includeHomeSaleNet !== false && (c.homeSaleNetMan ?? 0) > 0
      ? (c.homeSaleNetMan as number)
      : 0;
  const excludedMan =
    (c.includeJeonseReturn === false ? (c.jeonseReturnMan ?? 0) : 0) +
    (c.includeHomeSaleNet === false ? (c.homeSaleNetMan ?? 0) : 0);
  return {
    heldMan: c.cashMan,
    jeonseReturnIncludedMan: jeonseIn,
    homeSaleNetIncludedMan: saleIn,
    excludedMan,
    totalMan: c.cashMan + jeonseIn + saleIn,
  };
}

/** 매수 상한·후보 부족액 기준 현금(보유+포함된 반환액·매도 순현금). */
export function effectiveCashMan(conditions: Conditions): number {
  return cashBreakdown(conditions).totalMan;
}

/**
 * 사용자 유형 선택 시 기본값 조정. 사용자가 이미 입력한 값은 덮지 않는다.
 * - 기존 주택 보유: 생애최초 해제, 주택 수 최소 1
 * - 무주택 월세·전세 거주: 주택 수 0(미입력일 때만)
 * - 신혼 매수: 정책대출 상향 요건 해당으로 표시(미입력일 때만)
 */
export function applyUserTypeDefaults(
  conditions: Conditions,
  userType: UserType,
): ResolvedConditions {
  const c = resolveConditions(conditions);
  const next: ResolvedConditions = { ...c, userType };
  if (userType === "owner") {
    next.firstHome = false;
    if (next.homeCount === undefined || next.homeCount < 1) next.homeCount = 1;
  }
  if ((userType === "wolse" || userType === "jeonse") && next.homeCount === undefined) {
    next.homeCount = 0;
  }
  if (userType === "newlywed-buy" && next.newlywedOrMultiChild === undefined) {
    next.newlywedOrMultiChild = true;
  }
  if (userType === "newlywed-buy" && next.newlywed === undefined) {
    next.newlywed = true;
  }
  return next;
}

/** 기본 전제 문구(호환용). 화면에서는 assumptionText(조건)를 쓴다. */
export const ASSUMPTION_TEXT = assumptionText();

/**
 * 서민·실수요자 해당 여부(규제지역 LTV 60%·DTI 60% 요건).
 * - seominRealDemand가 명시되면 그 값을 따르되, 가격 8억 이하·무주택
 *   (homeCount 0 또는 미입력) 요건은 함께 확인한다.
 * - 미명시면 부부합산 소득 9,000만원 이하일 때만 해당으로 본다.
 *   합산소득 미입력 시 입력 소득(1인)으로 대신 판정하지 않는다.
 * - priceMan 미입력 시 가격 요건은 충족 가능한 것으로 본다(잠재 LTV).
 *   실제 후보 대출에서는 시가(없으면 호가)를 넘겨 확정한다.
 */
export function isSeominRealDemand(
  conditions: Conditions,
  priceMan?: number,
): boolean {
  const c = resolveConditions(conditions);
  if (!c.regulated) return false;
  if (c.homeCount !== undefined && c.homeCount > 0) return false;
  if (
    priceMan !== undefined &&
    Number.isFinite(priceMan) &&
    priceMan > ASSUMPTIONS.seominPriceCapMan
  ) {
    return false;
  }
  if (c.seominRealDemand !== undefined) return c.seominRealDemand;
  const combined = combinedIncomeOf(c);
  return (
    combined !== undefined &&
    combined <= ASSUMPTIONS.seominCombinedIncomeLimitMan
  );
}

/**
 * 조건 전제에 따른 LTV. priceMan은 시가(없으면 호가) 기준 가격으로,
 * 서민·실수요 가격 요건(8억 이하) 판정에 쓴다.
 * - 규제지역 2주택 이상 추가구입: 0%
 * - 규제지역 생애최초 70% / 서민·실수요 60% / 일반 40%
 * - 비규제 70%, 지방(그 외 지역) 비규제 생애최초 80%
 */
export function ltvFor(conditions: Conditions, priceMan?: number): number {
  const c = resolveConditions(conditions);
  if (c.regulated && c.homeCount !== undefined && c.homeCount >= 2) return 0;
  if (!c.regulated) {
    return c.region === "other" && c.firstHome
      ? ASSUMPTIONS.ltvFirstHomeOtherNonRegulated
      : ASSUMPTIONS.ltvNonRegulated;
  }
  if (c.firstHome) return ASSUMPTIONS.ltvFirstHomeRegulated;
  return isSeominRealDemand(c, priceMan)
    ? ASSUMPTIONS.ltvSeominRegulated
    : ASSUMPTIONS.ltvRegulated;
}

/** DTI 비율: 생애최초·서민 60%, 규제 일반 40%, 비규제 60%. */
export function dtiRatioFor(conditions: Conditions): number {
  const c = resolveConditions(conditions);
  if (!c.regulated) return ASSUMPTIONS.dtiRatioNonRegulated;
  return c.firstHome || isSeominRealDemand(c)
    ? ASSUMPTIONS.dtiRatioFirstOrSeomin
    : ASSUMPTIONS.dtiRatioRegulated;
}

/**
 * DTI 기준 대출상한(만원, 기존대출 이자 차감 후).
 * DTI = (주담대 연원리금 + 기타대출 연이자) / 연소득.
 * 주담대는 약정금리 4.5%·30년 원리금균등으로 환산하고(스트레스·모델
 * 할인 없음), 기타대출 연이자는 기존대출 잔액×금리(신용 5%·주담대
 * 4.5%, 입력 금리 우선, 종류 미입력 시 5%로 보수 계산)다.
 */
export function dtiCapMan(conditions: Conditions): number {
  const c = resolveConditions(conditions);
  if (c.incomeMan <= 0) return 0;
  const otherRatePct =
    c.existingDebtRatePct ??
    (c.existingDebtType === "mortgage"
      ? ASSUMPTIONS.existingMortgageRatePct
      : ASSUMPTIONS.existingCreditRatePct);
  const otherAnnualInterestMan = (c.existingDebtMan * otherRatePct) / 100;
  const annualBudgetMan = c.incomeMan * dtiRatioFor(c) - otherAnnualInterestMan;
  if (annualBudgetMan <= 0) return 0;
  return Math.round(
    (annualBudgetMan / 12) * annuityFactor(ASSUMPTIONS.contractRatePct),
  );
}

/** 총대출 1억원 이하 DSR 미적용으로 보장되는 신규 대출 하한(만원). */
export function dsrExemptFloorMan(conditions?: Conditions): number {
  const existing = conditions ? resolveConditions(conditions).existingDebtMan : 0;
  return Math.max(0, ASSUMPTIONS.dsrExemptTotalMan - existing);
}

/**
 * 주택가격별 대출상한(만원). 수도권(서울·경기·인천)·규제지역 전체에 적용되므로
 * 경기·인천 비규제도 상한이 있다. 지방 비규제만 상한 없음(Infinity).
 */
export function priceLoanCapMan(
  priceMan: number,
  regulated = true,
  region: Region = "seoul",
): number {
  if ((!regulated && region === "other") || !Number.isFinite(priceMan)) return Infinity;
  if (priceMan <= 150_000) return 60_000;
  if (priceMan <= 250_000) return 40_000;
  return 20_000;
}

/** 원리금균등 월상환액 1만원당 대출 원금(만원). 금리 유형 비율 환산용. */
function annuityFactor(ratePct: number, termYears: number = ASSUMPTIONS.termYears): number {
  const r = ratePct / 100 / 12;
  const n = termYears * 12;
  if (r <= 0) return n;
  return (1 - Math.pow(1 + r, -n)) / r;
}

/**
 * 원리금균등 월 원리금(만원). 월 원리금 감당 카드(⑨)가 쓴다.
 * 기본 가정은 약정금리 4.5%·30년으로 다른 한도 계산과 같다.
 */
export function monthlyRepaymentMan(
  principalMan: number,
  ratePct: number = ASSUMPTIONS.contractRatePct,
  termYears: number = ASSUMPTIONS.termYears,
): number {
  if (!Number.isFinite(principalMan) || principalMan <= 0) return 0;
  return principalMan / annuityFactor(ratePct, termYears);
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
  contractRatePct: number = ASSUMPTIONS.contractRatePct,
): number {
  if (!Number.isFinite(incomeMan) || incomeMan <= 0) return 0;
  const base = (DSR_CAP_AT_INCOME_1EOK_MAN * incomeMan) / REFERENCE_INCOME_MAN;
  const ratio =
    annuityFactor(contractRatePct + stressAddonPp) /
    annuityFactor(ASSUMPTIONS.contractRatePct + ASSUMPTIONS.stressAddonPp);
  return Math.round(base * ratio);
}

export interface DsrCapBreakdown {
  /** 모델값은 규정이 아닌 추정이다. */
  estimate: true;
  /** 추정 구간 하단(만원): 약정 4.98%(2026-10 신규취급 평균) 모델값 */
  rangeLowMan: number;
  /** 추정 구간 상단(만원): 약정 4.5%(모델 가정) 모델값 */
  rangeHighMan: number;
  /** 모델 상한(만원) */
  modelCapMan: number;
  /** 순수 원리금 환산 상한(만원): 소득×DSR 40%를 약정+스트레스·30년으로 환산 */
  pureCapMan: number;
  /** 모델값이 순수 환산의 몇 %인지 */
  modelRatioPct: number;
  contractRatePct: number;
  stressAddonPp: number;
}

/** DSR 상한 산출 공개: 순수 환산값과 모델 할인 폭을 함께 반환한다. */
export function dsrCapBreakdown(
  incomeMan: number,
  stressAddonPp: number = ASSUMPTIONS.stressAddonPp,
  contractRatePct: number = ASSUMPTIONS.contractRatePct,
): DsrCapBreakdown {
  const modelCapMan = dsrCapMan(incomeMan, stressAddonPp, contractRatePct);
  const monthlyBudgetMan =
    incomeMan > 0 ? (incomeMan * ASSUMPTIONS.dsrRatio) / 12 : 0;
  const pureCapMan = Math.round(
    monthlyBudgetMan * annuityFactor(contractRatePct + stressAddonPp),
  );
  return {
    estimate: true,
    rangeLowMan: dsrCapMan(
      incomeMan,
      stressAddonPp,
      ASSUMPTIONS.dsrRangeLowContractRatePct,
    ),
    rangeHighMan: dsrCapMan(incomeMan, stressAddonPp, ASSUMPTIONS.contractRatePct),
    modelCapMan,
    pureCapMan,
    modelRatioPct: pureCapMan > 0 ? Math.round((modelCapMan / pureCapMan) * 1000) / 10 : 0,
    contractRatePct,
    stressAddonPp,
  };
}

/** 기존대출 월 원리금을 주담대 원금으로 환산한 차감액(만원). */
function convertedDebtDeductionMan(
  balanceMan: number,
  debtRatePct: number,
  debtTermYears: number,
  stressAddonPp: number,
): number {
  if (balanceMan <= 0) return 0;
  const monthlyPaymentMan = balanceMan / annuityFactor(debtRatePct, debtTermYears);
  return Math.round(
    monthlyPaymentMan *
      annuityFactor(ASSUMPTIONS.contractRatePct + stressAddonPp),
  );
}

export interface DebtDeduction {
  /** 점값 계산에 쓰는 차감액(만원) */
  appliedMan: number;
  /** 환산 구간 하단(장기 주담대 환산) */
  lowMan: number;
  /** 환산 구간 상단(신용대출 공식 산정) */
  highMan: number;
  /** 종류를 알아 구간이 한 점으로 좁혀졌는가 */
  known: boolean;
  note: string;
}

/**
 * 기존대출의 DSR 상한 차감액.
 * - 신용대출: 공식 산정 max(잔액, 약정한도)/5 + 잔액×금리
 *   (잔액 1억 초과 시 +1.5%p), 만기 입력 시 분할상환 환산.
 * - 장기 주담대: 30년 원리금 환산 → 잔액보다 작다.
 * - 종류 미입력: 점값은 잔액 전액(임시값, 보수적 주장 없음), 구간을 병기.
 */
export function existingDebtDeduction(
  conditions: Conditions,
  stressAddonPp: number = ASSUMPTIONS.stressAddonPp,
): DebtDeduction {
  const c = resolveConditions(conditions);
  const balance = c.existingDebtMan;
  if (balance <= 0) {
    return { appliedMan: 0, lowMan: 0, highMan: 0, known: true, note: "기존대출 없음" };
  }
  const creditRatePct = c.existingDebtRatePct ?? ASSUMPTIONS.existingCreditRatePct;
  // 신용대출 공식 산정(일시상환·마이너스통장): 연 상환액 =
  // max(잔액, 약정한도)/5 + 잔액×금리. 잔액 1억 초과 시 금리에
  // 스트레스 +1.5%p를 더한다. 남은 만기를 입력한 분할상환은 기존
  // 원리금균등 환산을 유지한다.
  const creditStressPp =
    balance > ASSUMPTIONS.dsrExemptTotalMan
      ? ASSUMPTIONS.existingCreditStressAddonPp
      : 0;
  const creditOfficialAnnualMan =
    Math.max(balance, c.existingDebtLimitMan ?? 0) / 5 +
    (balance * (creditRatePct + creditStressPp)) / 100;
  const creditOfficialMan = Math.round(
    (creditOfficialAnnualMan / 12) *
      annuityFactor(ASSUMPTIONS.contractRatePct + stressAddonPp),
  );
  const creditAmortizingMan =
    c.existingDebtType === "credit" && c.existingDebtTermYears !== undefined
      ? convertedDebtDeductionMan(
          balance,
          creditRatePct,
          c.existingDebtTermYears,
          stressAddonPp,
        )
      : null;
  const creditMan = creditAmortizingMan ?? creditOfficialMan;
  const mortgageMan = convertedDebtDeductionMan(
    balance,
    c.existingDebtType === "mortgage"
      ? (c.existingDebtRatePct ?? ASSUMPTIONS.existingMortgageRatePct)
      : ASSUMPTIONS.existingMortgageRatePct,
    c.existingDebtType === "mortgage"
      ? (c.existingDebtTermYears ?? ASSUMPTIONS.existingMortgageTermYears)
      : ASSUMPTIONS.existingMortgageTermYears,
    stressAddonPp,
  );
  if (c.existingDebtType === "credit") {
    return {
      appliedMan: creditMan, lowMan: creditMan, highMan: creditMan, known: true,
      note: `신용대출 차감 ${formatMan(creditMan)} (잔액보다 큼)`,
    };
  }
  if (c.existingDebtType === "mortgage") {
    return {
      appliedMan: mortgageMan, lowMan: mortgageMan, highMan: mortgageMan, known: true,
      note: `장기 주담대 차감 ${formatMan(mortgageMan)} (잔액보다 작음)`,
    };
  }
  return {
    appliedMan: balance,
    lowMan: Math.min(mortgageMan, creditMan),
    highMan: Math.max(mortgageMan, creditMan),
    known: false,
    note:
      `기존대출 종류 미입력 — 차감 구간 ${formatMan(Math.min(mortgageMan, creditMan))}~${formatMan(Math.max(mortgageMan, creditMan))}, 점값은 잔액 임시 차감`,
  };
}

/**
 * 방공제 금액(만원). 선택 지역(districtName)이 확정되면 지역 표 값을 쓴다
 * (서울 5,500만 / 과밀권·세종 등 4,800만 / 광역시 구 등 2,800만 / 그 밖
 * 2,500만). 남양주·시흥·인천 서해/검단은 동 단위로 갈려 null이고,
 * 전역 선택은 시도 안에서 금액이 하나로 확정될 때만 값을 돌려준다
 * (예: 대전 전역 2,800만, 부산 전역은 구·군이 갈려 null).
 */
export function bangGongjeManFor(conditions: Conditions): number | null {
  const c = resolveConditions(conditions);
  if (c.districtName) {
    const entry = entryByName(c.districtName);
    if (entry) return entry.bangGongjeMan;
    const wholeSido = sidoFromRegionLabel(c.districtName);
    if (wholeSido) return premiseForSelection(wholeSido, []).bangGongjeMan;
  }
  return c.region === "seoul" ? ASSUMPTIONS.bangGongjeSeoulMan : null;
}

/**
 * 실제 방공제 차감 총액(만원) = 1방 금액 × 방 수(기본 1, 아파트 전제).
 * 지역 금액 미확정이면 null. MCG 보증료는 포함하지 않는다.
 */
export function bangGongjeTotalManFor(conditions: Conditions): number | null {
  const c = resolveConditions(conditions);
  const perRoom = bangGongjeManFor(c);
  return perRoom === null ? null : perRoom * (c.bangGongjeRooms ?? 1);
}

/**
 * 선택 지역(시도+시군구)을 계산 전제에 연동한다.
 * 규제·방공제가 확정되는 선택이면 region/regulated/districtName을 맞추고,
 * 혼합·전역이라 확정 불가면 region만 맞추고 regulated는 기존 값을 유지한다
 * (수동 토글 override가 그 값을 바꾼다).
 */
export function conditionsForRegionSelection(
  conditions: Conditions,
  sido: Sido,
  districts: string[],
): Conditions {
  const premise = premiseForSelection(sido, districts);
  return {
    ...conditions,
    region: premise.region,
    ...(premise.regulated !== null ? { regulated: premise.regulated } : {}),
    districtName: premise.label,
  };
}

/**
 * 기존대출 차감 후 유효 DSR 상한(만원, 점값).
 * 종류를 알면 원리금 환산, 모르면 잔액 임시 차감(구간은 existingDebtDeduction).
 */
export function effectiveDsrCapMan(
  conditions: Conditions,
  stressAddonPp: number = ASSUMPTIONS.stressAddonPp,
): number {
  const c = resolveConditions(conditions);
  // 총대출(기존+신규) 1억원 이하면 DSR 미적용이므로, 신규 대출은
  // 최소 (1억 - 기존대출 잔액)까지 DSR에 막히지 않는다.
  return Math.max(
    0,
    dsrCapMan(c.incomeMan, stressAddonPp) -
      existingDebtDeduction(c, stressAddonPp).appliedMan,
    dsrExemptFloorMan(c),
  );
}

export interface LoanOptions {
  /** LTV 한도에서 차감할 방공제 총액(만원). DSR·DTI·가격상한에서는 빼지 않는다. */
  ltvDeductionMan?: number;
  /** 시가(담보평가액, 만원). LTV·가격별 상한·서민 가격 요건의 기준. 없으면 호가. */
  valuationPriceMan?: number;
}

/**
 * 가격 대비 대출 가능액.
 * 대출 = min(시가 LTV한도 - 방공제, DSR 상한, DTI 상한, 시가 가격별 상한).
 * capMan은 기존대출 차감 후 DSR 상한이다. 총대출(기존+신규) 1억원
 * 이하 구간은 DSR 미적용이라 DSR 항은 최소 (1억-기존잔액)을 보장한다.
 * DTI는 조건이 있을 때만 적용한다(소득 미입력 호출 호환).
 */
export function loanFor(
  priceMan: number,
  capMan: number = DSR_CAP_AT_INCOME_1EOK_MAN,
  conditions?: Conditions,
  options: LoanOptions = {},
): number {
  if (!Number.isFinite(priceMan) || priceMan <= 0) return 0;
  const resolved = conditions ? resolveConditions(conditions) : null;
  const valuationPriceMan =
    options.valuationPriceMan !== undefined &&
    Number.isFinite(options.valuationPriceMan) &&
    options.valuationPriceMan > 0
      ? options.valuationPriceMan
      : priceMan;
  const ltv = resolved ? ltvFor(resolved, valuationPriceMan) : LTV;
  const ltvCapMan = Math.max(
    0,
    Math.round(valuationPriceMan * ltv) - Math.max(0, options.ltvDeductionMan ?? 0),
  );
  const dsrCap = Math.max(0, capMan, dsrExemptFloorMan(resolved ?? undefined));
  const dtiCap = resolved ? dtiCapMan(resolved) : Infinity;
  return Math.min(
    ltvCapMan,
    dsrCap,
    dtiCap,
    priceLoanCapMan(valuationPriceMan, resolved?.regulated ?? true, resolved?.region ?? "seoul"),
  );
}

/** 취득세율(1주택 유상거래 표준세율, 지방교육세·농특세 별도). */
export function acquisitionTaxRate(priceMan: number): number {
  if (priceMan <= 60_000) return 0.01;
  if (priceMan <= 90_000) return (priceMan / 10_000) * (2 / 3) / 100 - 0.03;
  return 0.03;
}

/**
 * 다주택 취득세 중과세율(지방세법 제13조의2). 중과가 아니면 null.
 * - 조정대상지역 2주택 8%, 조정 외 3주택 8%
 * - 조정 3주택 이상·조정 외 4주택 이상 12%
 * - 일시적 2주택(종전 주택 처분 조건)은 중과 제외
 * homeCountAfter는 이번 취득 후 주택 수다.
 */
export function heavyAcquisitionTaxRate(
  homeCountAfter: number,
  regulated: boolean,
  temporaryTwoHome?: boolean,
): number | null {
  if (temporaryTwoHome === true && homeCountAfter === 2) return null;
  if (regulated) {
    if (homeCountAfter >= 3) return 0.12;
    if (homeCountAfter === 2) return 0.08;
    return null;
  }
  if (homeCountAfter >= 4) return 0.12;
  if (homeCountAfter === 3) return 0.08;
  return null;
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

export interface ClosingCostOptions {
  /** 전용면적(㎡). 농어촌특별세(85㎡ 초과 과세) 판정용. 미입력 시 농특세 미반영. */
  exclusiveAreaSqm?: number;
}

export interface ClosingCosts {
  /** 취득세(생애최초 감면 반영, 만원) */
  acquisitionTaxMan: number;
  /** 적용 취득세율(표준 또는 중과 8%/12%) */
  acquisitionTaxRateApplied: number;
  /** 다주택 중과세율 적용 여부 */
  heavyTaxApplied: boolean;
  /** 지방교육세 추정(만원). 표준은 감면 전 취득세액의 10%, 중과 시 가격의 0.4% 고정 */
  localEducationTaxMan: number;
  /**
   * 농어촌특별세(만원). 전용 85㎡ 이하는 비과세(0), 초과 시 가격의 0.2%
   * (중과 8%면 0.6%, 12%면 1.0%) + 감면세액의 20%.
   * 전용면적 미입력이면 null(미반영 — taxNotes에 명시).
   */
  ruralSpecialTaxMan: number | null;
  /** 중개보수 추정(부가세 10% 포함, 만원) */
  brokerageMan: number;
  totalMan: number;
  /** 미반영·확인 필요 안내(면적·주택 수 미입력 등) */
  taxNotes: Reason[];
  /** 등기·채권할인·인지 등 부대비용은 포함하지 않는다. */
  excludesRegistrationCosts: true;
}

/**
 * 세금·수수료 추정: 취득세(다주택 중과·생애최초 감면 최대 200만원, 12억 이하)
 * + 지방교육세 + 농어촌특별세(전용 85㎡ 초과) + 중개보수(부가세 포함).
 * 등기·채권 등 부대비용 제외.
 * 생애최초 감면 시 지방교육세 산정(감면 전 기준)은 해석이 갈려 기존 방식을
 * 유지한다(보수적 — 감면 전 산출세액의 10%).
 */
export function closingCosts(
  priceMan: number,
  conditions?: Conditions,
  options: ClosingCostOptions = {},
): ClosingCosts {
  const zero: ClosingCosts = {
    acquisitionTaxMan: 0,
    acquisitionTaxRateApplied: 0,
    heavyTaxApplied: false,
    localEducationTaxMan: 0,
    ruralSpecialTaxMan: 0,
    brokerageMan: 0,
    totalMan: 0,
    taxNotes: [],
    excludesRegistrationCosts: true,
  };
  if (!Number.isFinite(priceMan) || priceMan <= 0) return zero;
  const c = conditions ? resolveConditions(conditions) : DEFAULT_CONDITIONS;
  const taxNotes: Reason[] = [];
  // 이번 취득 후 주택 수. 미입력이면 생애최초는 1주택, 그 외는 미확인으로
  // 표준세율을 쓰되 중과 가능성을 명시한다(과소 표시 방지).
  const homeCountAfter =
    c.homeCount !== undefined ? c.homeCount + 1 : c.firstHome ? 1 : undefined;
  if (homeCountAfter === undefined) {
    taxNotes.push({
      code: "reason:home-count-missing",
      text: "주택 수 미입력 — 다주택 취득세 중과(조정 2주택 8% 등)는 반영하지 않았습니다",
    });
  }
  const heavyRate =
    homeCountAfter === undefined
      ? null
      : heavyAcquisitionTaxRate(homeCountAfter, c.regulated, c.temporaryTwoHome);
  if (heavyRate !== null && c.temporaryTwoHome === undefined && homeCountAfter === 2) {
    taxNotes.push({
      code: "reason:temp-two-home-check",
      text: "일시적 2주택(종전 주택 처분 조건)이면 중과에서 빠집니다 — 해당 여부 확인 필요",
    });
  }
  const rate = heavyRate ?? acquisitionTaxRate(priceMan);
  const grossTax = priceMan * rate;
  // 생애최초 감면은 소유 이력이 없어야 하므로 중과 대상이면 적용하지 않는다.
  const relief =
    heavyRate === null &&
    c.firstHome &&
    (c.homeCount === undefined || c.homeCount === 0) &&
    priceMan <= ASSUMPTIONS.firstHomeTaxReliefPriceCapMan
      ? Math.min(ASSUMPTIONS.firstHomeTaxReliefMan, grossTax)
      : 0;
  const acquisitionTaxMan = Math.round(grossTax - relief);
  const localEducationTaxMan =
    heavyRate !== null ? Math.round(priceMan * 0.004) : Math.round(grossTax * 0.1);
  const area = options.exclusiveAreaSqm;
  let ruralSpecialTaxMan: number | null;
  if (area === undefined || !Number.isFinite(area) || area <= 0) {
    ruralSpecialTaxMan = null;
    taxNotes.push({
      code: "reason:area-missing",
      text: "전용면적 미입력 — 농어촌특별세(전용 85㎡ 초과 시 가격의 0.2% 등)는 반영하지 않았습니다",
    });
  } else if (area <= 85) {
    ruralSpecialTaxMan = 0;
  } else {
    const ruralRate = heavyRate === 0.08 ? 0.006 : heavyRate === 0.12 ? 0.01 : 0.002;
    ruralSpecialTaxMan = Math.round(priceMan * ruralRate + relief * 0.2);
  }
  const brokerageMan = Math.round(priceMan * brokerageRate(priceMan) * 1.1);
  return {
    acquisitionTaxMan,
    acquisitionTaxRateApplied: rate,
    heavyTaxApplied: heavyRate !== null,
    localEducationTaxMan,
    ruralSpecialTaxMan,
    brokerageMan,
    totalMan:
      acquisitionTaxMan + localEducationTaxMan + (ruralSpecialTaxMan ?? 0) + brokerageMan,
    taxNotes,
    excludesRegistrationCosts: true,
  };
}

export function closingCostsMan(
  priceMan: number,
  conditions?: Conditions,
  options: ClosingCostOptions = {},
): number {
  return closingCosts(priceMan, conditions, options).totalMan;
}

export interface CashOptions {
  /** true면 취득세·중개 추정을 필요현금에 포함한다. 기본 false(기존 호출 호환). */
  includeClosingCosts?: boolean;
  conditions?: Conditions;
  /**
   * LTV 한도에서 차감할 방공제 총액(만원). 대출 결과에서 빼는 게 아니다 —
   * DSR·DTI·가격상한이 병목이면 필요현금에 영향이 없다.
   */
  ltvDeductionMan?: number;
  /** ltvDeductionMan의 구 이름(같은 의미로 재해석). */
  loanDeductionMan?: number;
  /** 시가(담보평가액, 만원). 없으면 호가 기준. */
  valuationPriceMan?: number;
  /** 필요현금에 추가로 더할 금액(만원). 등기비용 상단 시나리오용. */
  extraCostsMan?: number;
  /** 전용면적(㎡). 농어촌특별세 판정용. */
  exclusiveAreaSqm?: number;
}

/** 필요현금 = 가격 - 대출 (+ 선택 시 세금·수수료 추정·추가비용). */
export function requiredCashMan(
  priceMan: number,
  capMan: number = DSR_CAP_AT_INCOME_1EOK_MAN,
  options: CashOptions = {},
): number {
  if (!Number.isFinite(priceMan) || priceMan <= 0) return 0;
  const loan = loanFor(priceMan, capMan, options.conditions, {
    ltvDeductionMan: options.ltvDeductionMan ?? options.loanDeductionMan ?? 0,
    valuationPriceMan: options.valuationPriceMan,
  });
  const equity = priceMan - loan + (options.extraCostsMan ?? 0);
  return options.includeClosingCosts
    ? equity +
      closingCostsMan(priceMan, options.conditions, {
        exclusiveAreaSqm: options.exclusiveAreaSqm,
      })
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
 * 조건이 있으면 필요현금(방공제 LTV 차감·DTI·시가 기준·선택 시
 * 세금·중개 포함)이 현금과 같아지는 가격을 이분탐색한다. 조건 없는
 * 저수준 호출만 닫힌 식을 쓴다.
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
  if (!options.includeClosingCosts && !options.conditions && options.ltv === undefined) {
    // 조건 없는 저수준 호출: DSR 1억 이하 미적용 하한만 반영한 닫힌 식.
    const dsrCap = Math.max(0, capMan, dsrExemptFloorMan());
    return Math.round(cash + Math.min((cash / (1 - ltv)) * ltv, dsrCap));
  }
  if (!options.includeClosingCosts && options.ltv !== undefined && !options.conditions) {
    const dsrCap = Math.max(0, capMan, dsrExemptFloorMan());
    return Math.round(cash + Math.min((cash / (1 - ltv)) * ltv, dsrCap));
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

/**
 * 조건 기준 매수 상한(점값): 기존대출 차감 + 세금·중개 추정 포함.
 * 방공제 면제 불가가 확인된 경우에만 점값에 차감을 반영한다.
 * 미확인·등기비용·기존대출 종류 구간은 ceilingRangeForConditions 참고.
 */
export function ceilingForConditions(conditions: Conditions): number {
  const c = resolveConditions(conditions);
  const bang = bangGongjeTotalManFor(c);
  return ceilingMan(effectiveCashMan(c), effectiveDsrCapMan(c), {
    includeClosingCosts: true,
    conditions: c,
    ltvDeductionMan: c.bangGongjeExempt === false && bang !== null ? bang : 0,
  });
}

export interface CeilingRange {
  /** 점값 상한(방공제 면제·등기비용 제외 전제) */
  pointMan: number;
  /** 불리한 쪽: 등기비용 상단 + 방공제 차감(미확인 시) + 기존대출 환산 상단 */
  lowMan: number;
  /** 유리한 쪽: 기존대출 환산 하단, 방공제 면제, 등기비용 제외 */
  highMan: number;
  note: string;
}

/** 매수 상한 구간 — 미확인 항목이 상한을 어디까지 흔드는지 보여준다. */
export function ceilingRangeForConditions(conditions: Conditions): CeilingRange {
  const c = resolveConditions(conditions);
  const cap = dsrCapMan(c.incomeMan);
  const debt = existingDebtDeduction(c);
  const bang = bangGongjeTotalManFor(c);
  const bangWorst =
    c.bangGongjeExempt === true ? 0 : (bang ?? 0);
  const pointMan = ceilingForConditions(c);
  const lowMan = ceilingMan(
    effectiveCashMan(c),
    Math.max(0, cap - debt.highMan, dsrExemptFloorMan(c)),
    {
      includeClosingCosts: true,
      conditions: c,
      ltvDeductionMan: bangWorst,
      extraCostsMan: ASSUMPTIONS.registrationCostsHighMan,
    },
  );
  const highMan = ceilingMan(
    effectiveCashMan(c),
    Math.max(0, cap - debt.lowMan, dsrExemptFloorMan(c)),
    {
      includeClosingCosts: true,
      conditions: c,
      ltvDeductionMan: c.bangGongjeExempt === false && bang !== null ? bang : 0,
    },
  );
  const parts: string[] = [];
  if (!debt.known && c.existingDebtMan > 0) parts.push("기존대출 종류");
  if (c.bangGongjeExempt === undefined) parts.push("방공제 면제 여부");
  parts.push("등기비용");
  return {
    pointMan,
    lowMan: Math.min(lowMan, pointMan),
    highMan: Math.max(highMan, pointMan),
    note: `구간 사유: ${parts.join("·")} 미확인.`,
  };
}

export type { PolicyVerdictCode, PolicyVerdictWord, Reason, VerdictWord };
export type AffordabilityVerdict = "affordable" | "borderline" | "unaffordable";

export interface CandidateEval {
  loanMan: number;
  /** 필요현금 점값(취득세·중개 추정 포함, 등기비용 제외, 방공제는 면제 확인 시에만 면제 확정) */
  requiredCashMan: number;
  /** 필요현금(세금·수수료 제외) */
  requiredCashExclCostsMan: number;
  /**
   * 필요현금 구간: 하단=방공제 면제·등기비용 제외·기존대출 환산 하단,
   * 상단=등기비용 상단 포함·방공제 차감(미확인 시)·기존대출 환산 상단.
   */
  requiredCashRangeMan: { lowMan: number; highMan: number };
  /** 세금·수수료 추정액(등기·채권 등 부대비용 제외) */
  closingCostsMan: number;
  /** 세금·수수료 세부(취득세율·중과·농특세·미반영 안내 포함) */
  closingCostBreakdown: ClosingCosts;
  includesClosingCosts: true;
  /** 등기·채권 등 부대비용 추정 구간(만원) */
  registrationCostsRangeMan: { lowMan: number; highMan: number };
  /** 방공제 차감 총액(만원, 1방 금액×방 수). 지역 금액 미확정이면 null */
  bangGongjeMan: number | null;
  /** 점값에 반영된 방공제 차감(면제 불가 확인 시에만 >0) */
  bangGongjeAppliedMan: number;
  /**
   * 방공제로 실제 줄어드는 대출액(만원, 점값 상한 기준).
   * 면제 확인 시 0, 미확인 시 차감될 경우의 영향, 면제 불가 시 반영된 영향.
   * DSR·DTI·가격상한이 병목이면 방공제 총액보다 작거나 0이다.
   * 지역 금액 미확정이면 0(미확인 여부는 bangGongjeMan null로 구분).
   */
  bangGongjeImpactMan: number;
  /** DTI 기준 대출상한(만원) */
  dtiCapMan: number;
  /** LTV·가격상한 기준 시가(만원). 미입력 시 호가와 같다. */
  valuationPriceMan: number;
  /**
   * 자격 제한·의무 안내. 신용대출 1억 초과·전세대출 보유 제한은
   * affordable 판정을 borderline으로 강등하고, 토허 실거주·전입 안내는
   * 의무 안내라 강등하지 않는다.
   */
  eligibilityRestrictions: Reason[];
  /** 부족액 점값(세금·중개 포함 기준) */
  shortfallMan: number;
  /** 부족액 구간(필요현금 구간 기준) */
  shortfallRangeMan: { lowMan: number; highMan: number };
  shortfallExclCostsMan: number;
  /**
   * 구매 판정: 구간 상단까지 현금 이내면 affordable(가능),
   * 구간이 현금을 걸치면 borderline(경계·확인 필요), 하단도 넘으면 unaffordable.
   */
  verdict: AffordabilityVerdict;
  verdictLabel: string;
  /** 경계·불가 사유(미반영 금액 포함) */
  verdictReasons: Reason[];
  /** 구간 상단까지 포함해 지금 살 수 있는가(= verdict affordable) */
  affordable: boolean;
  /** 점값(등기·방공제 미반영) 기준으로만 살 수 있는가 */
  affordablePointEstimate: boolean;
  affordableExclCosts: boolean;
  dsrCapMan: number;
  /** 기존대출 차감 후 유효 상한(점값) */
  effectiveCapMan: number;
  /** 기존대출 차감 점값(종류 알면 원리금 환산, 모르면 잔액 임시값) */
  debtDeductionMan: number;
  debtDeduction: DebtDeduction;
  ltv: number;
}

export interface EvaluateCandidateOptions {
  /** 시가(담보평가액, 만원). 없으면 호가 기준 + 경고 사유. */
  valuationPriceMan?: number;
  /** 전용면적(㎡). 농어촌특별세(85㎡ 초과) 판정용. */
  exclusiveAreaSqm?: number;
}

export function evaluateCandidate(
  priceMan: number,
  conditions: Conditions,
  options: EvaluateCandidateOptions = {},
): CandidateEval {
  const c = resolveConditions(conditions);
  const cap = dsrCapMan(c.incomeMan);
  const debt = existingDebtDeduction(c);
  const effectiveCap = Math.max(0, cap - debt.appliedMan, dsrExemptFloorMan(c));
  const dtiCap = dtiCapMan(c);
  const costBreakdown = closingCosts(priceMan, c, {
    exclusiveAreaSqm: options.exclusiveAreaSqm,
  });
  const costs = costBreakdown.totalMan;
  const bang = bangGongjeTotalManFor(c);
  const bangApplied = c.bangGongjeExempt === false && bang !== null ? bang : 0;
  const valuationGiven =
    options.valuationPriceMan !== undefined &&
    Number.isFinite(options.valuationPriceMan) &&
    options.valuationPriceMan > 0;
  const valuationPriceMan = valuationGiven ? options.valuationPriceMan! : priceMan;
  const cashOpts = {
    conditions: c,
    valuationPriceMan,
    exclusiveAreaSqm: options.exclusiveAreaSqm,
  };
  const requiredExcl = requiredCashMan(priceMan, effectiveCap, {
    ...cashOpts,
    ltvDeductionMan: bangApplied,
  });
  const required = requiredExcl + costs;
  const cash = effectiveCashMan(c);
  const shortfall = Math.max(0, required - cash);
  const shortfallExcl = Math.max(0, requiredExcl - cash);

  // 방공제 실제 영향: 면제 확인 시 0. 그 외에는 점값 상한에서
  // 차감 전후 대출 차이로 잰다(LTV 항에서만 차감하므로 DSR·DTI·
  // 가격상한 병목이면 0까지 줄어든다).
  const loanNoBang = loanFor(priceMan, effectiveCap, c, { valuationPriceMan });
  const bangImpactMan =
    c.bangGongjeExempt === true || bang === null
      ? 0
      : Math.max(
          0,
          loanNoBang -
            loanFor(priceMan, effectiveCap, c, {
              valuationPriceMan,
              ltvDeductionMan: bang,
            }),
        );
  const bottleneckCapLabel =
    effectiveCap <= dtiCap &&
    effectiveCap <= priceLoanCapMan(valuationPriceMan, c.regulated, c.region)
      ? "DSR"
      : dtiCap <= priceLoanCapMan(valuationPriceMan, c.regulated, c.region)
        ? "DTI"
        : "가격별 상한";

  // 구간 하단: 유리한 쪽(기존대출 환산 하단·방공제 면제·등기비용 제외).
  // 단, 면제 불가가 확인됐으면 하단에도 방공제를 반영한다.
  const rangeLow = requiredCashMan(
    priceMan,
    Math.max(0, cap - debt.lowMan, dsrExemptFloorMan(c)),
    { ...cashOpts, ltvDeductionMan: bangApplied, includeClosingCosts: true },
  );
  // 구간 상단: 불리한 쪽(기존대출 환산 상단·방공제 LTV 차감·등기비용 상단).
  const bangWorst = c.bangGongjeExempt === true ? 0 : (bang ?? 0);
  const rangeHigh = requiredCashMan(
    priceMan,
    Math.max(0, cap - debt.highMan, dsrExemptFloorMan(c)),
    {
      ...cashOpts,
      ltvDeductionMan: bangWorst,
      extraCostsMan: ASSUMPTIONS.registrationCostsHighMan,
      includeClosingCosts: true,
    },
  );
  const lowMan = Math.min(rangeLow, required);
  const highMan = Math.max(rangeHigh, required);

  // 자격 제한(돈이 맞아도 살 수 없는 경우)과 토허 의무 안내.
  // 신용대출 기준(fact:credit-over-1eok.threshold): 제한 기간은 상환
  // 시점이 아니라 1억 초과 상태로 받은 대출의 실행일부터 1년이고, 그 안에
  // 갚아도 유지된다. 마이너스통장 약정한도 산정은 공식 원문 미확인이라
  // 기존 계산(잔액과 약정한도 중 큰 값)을 바꾸지 않는다(facts.ts 질문 참조).
  const hardRestrictions: Reason[] = [];
  const creditBasisMan = Math.max(c.existingDebtMan, c.existingDebtLimitMan ?? 0);
  if (
    c.regulated &&
    c.existingDebtType === "credit" &&
    creditBasisMan > FACTS["fact:credit-over-1eok.threshold"].value
  ) {
    hardRestrictions.push({
      code: "reason:credit-over-1eok",
      text: "신용대출 잔액(마이너스통장은 약정한도) 1억원 초과 — 신용대출 실행일 확인 필요(1억 초과 상태로 받은 대출은 실행일부터 1년, 그 안에 갚아도 규제지역 구입 제한 유지)",
    });
  }
  if (c.regulated && c.hasJeonseLoan === true && priceMan > 30_000) {
    hardRestrictions.push({
      code: "reason:jeonse-loan-holder",
      text: "전세대출 보유자는 규제지역 3억원 초과 아파트 취득 제한 — 반환 시점 확인 필요",
    });
  }
  const eligibilityRestrictions = [...hardRestrictions];
  if (priceMan > 0 && (c.region === "seoul" || (c.region === "capital" && c.regulated))) {
    eligibilityRestrictions.push({
      code: "reason:land-permit",
      text: "토지거래허가구역이면 허가 후 4개월 내 취득·2년 실거주 의무 — 계약 전 확인",
    });
  } else if (priceMan > 0) {
    // 지방 국지 지정이 많아 지역만으로 단정하지 않는다.
    eligibilityRestrictions.push({
      code: "reason:land-permit",
      text: "토지거래허가구역 해당 여부는 계약 전 지번으로 확인 — 해당 시 2년 실거주 의무",
    });
  }

  const reasons: Reason[] = [];
  if (priceMan > 0) {
    reasons.push(...hardRestrictions);
    if (!valuationGiven) {
      reasons.push({
        code: "reason:valuation-missing",
        text: "시가(담보평가액) 미입력 — 호가 기준이라 시가가 낮으면 한도가 줄어듭니다",
      });
    }
    if (c.bangGongjeExempt === undefined) {
      reasons.push({
        code: "reason:bang-unconfirmed",
        text:
          bang === null
            ? "방공제 면제·금액 미확인 — 필요현금이 늘 수 있습니다"
            : bangImpactMan > 0
              ? `방공제 면제 미확인(MCI·MCG) — 면제 안 되면 필요현금 +${formatMan(bangImpactMan)}`
              : `방공제 면제 미확인 — ${bottleneckCapLabel} 병목이라 실제 대출 감소 영향 없음`,
      });
    } else if (c.bangGongjeExempt === false && bang === null) {
      reasons.push({
        code: "reason:bang-amount-unknown",
        text: "방공제 차감 확정·금액 미확인 — 점값에 미반영",
      });
    } else if (c.bangGongjeExempt === false && bang !== null && bangImpactMan < bang) {
      reasons.push({
        code: "reason:bang-applied",
        text:
          bangImpactMan > 0
            ? `방공제 ${formatMan(bang)} 차감 반영 — 실제 대출 감소 ${formatMan(bangImpactMan)}`
            : `방공제 ${formatMan(bang)} 차감 반영 — ${bottleneckCapLabel} 병목이라 대출 영향 없음`,
      });
    }
    reasons.push({
      code: "reason:closing-costs-excluded",
      text: `등기·채권 등 부대비용 ${ASSUMPTIONS.registrationCostsLowMan}~${ASSUMPTIONS.registrationCostsHighMan}만원 미반영`,
    });
    reasons.push(...costBreakdown.taxNotes);
    if (costBreakdown.heavyTaxApplied) {
      reasons.push({
        code: "reason:heavy-tax-applied",
        text: `다주택 취득세 중과 ${Math.round(costBreakdown.acquisitionTaxRateApplied * 100)}% 반영 (지방교육세 가격의 0.4%)`,
      });
    }
    if (!debt.known && c.existingDebtMan > 0)
      reasons.push({ code: "reason:debt-type-unknown", text: debt.note });
  }

  let verdict: AffordabilityVerdict =
    priceMan <= 0
      ? "unaffordable"
      : cash >= highMan
        ? "affordable"
        : cash >= lowMan
          ? "borderline"
          : "unaffordable";
  // 자격 제한이 있으면 돈이 맞아도 확정 가능으로 내지 않는다.
  if (verdict === "affordable" && hardRestrictions.length > 0) {
    verdict = "borderline";
  }

  return {
    loanMan: loanFor(priceMan, effectiveCap, c, {
      valuationPriceMan,
      ltvDeductionMan: bangApplied,
    }),
    requiredCashMan: required,
    requiredCashExclCostsMan: requiredExcl,
    requiredCashRangeMan: { lowMan, highMan },
    closingCostsMan: costs,
    closingCostBreakdown: costBreakdown,
    includesClosingCosts: true,
    registrationCostsRangeMan: {
      lowMan: ASSUMPTIONS.registrationCostsLowMan,
      highMan: ASSUMPTIONS.registrationCostsHighMan,
    },
    bangGongjeMan: bang,
    bangGongjeAppliedMan: bangApplied,
    bangGongjeImpactMan: bangImpactMan,
    dtiCapMan: dtiCap,
    valuationPriceMan,
    eligibilityRestrictions,
    shortfallMan: shortfall,
    shortfallRangeMan: {
      lowMan: Math.max(0, lowMan - cash),
      highMan: Math.max(0, highMan - cash),
    },
    shortfallExclCostsMan: shortfallExcl,
    verdict,
    verdictLabel:
      verdict === "affordable"
        ? "구매 가능"
        : verdict === "borderline"
          ? "경계 · 확인 필요"
          : "현금 부족",
    verdictReasons: reasons,
    affordable: verdict === "affordable",
    affordablePointEstimate: shortfall === 0 && priceMan > 0,
    affordableExclCosts: shortfallExcl === 0 && priceMan > 0,
    dsrCapMan: cap,
    effectiveCapMan: effectiveCap,
    debtDeductionMan: Math.min(cap, debt.appliedMan),
    debtDeduction: debt,
    ltv: ltvFor(c, valuationPriceMan),
  };
}

/* ---------------- 병목 진단 ---------------- */

export type Bottleneck = "cash" | "dsr" | "existingDebt";

export interface Diagnosis {
  ceilingMan: number;
  /** 미확인 항목(방공제·등기비용·기존대출 종류) 반영 상한 구간 */
  ceilingRange: CeilingRange;
  dsrCapMan: number;
  /** 기존대출 차감 후 유효 DSR 상한(총대출 1억 이하 미적용 하한 포함) */
  effectiveCapMan: number;
  /** DTI 기준 대출상한 */
  dtiCapMan: number;
  debtDeductionMan: number;
  debtDeduction: DebtDeduction;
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
  const debt = existingDebtDeduction(c);
  const effectiveCap = Math.max(0, cap - debt.appliedMan, dsrExemptFloorMan(c));
  const dtiCap = dtiCapMan(c);
  const incomeCap = Math.min(effectiveCap, dtiCap);
  const incomeCapLabel = dtiCap < effectiveCap ? "DTI" : "DSR";
  const ltv = ltvFor(c);
  const cash = effectiveCashMan(c);
  const ltvLoanRoomMan = Math.round((cash / (1 - ltv)) * ltv);

  let bottleneck: Bottleneck;
  let explanation: string;
  if (cash <= 0) {
    bottleneck = "cash";
    explanation = "현금이 없어 대출만으로는 살 수 없어요. 자기자본이 먼저 필요해요.";
  } else if (incomeCap < ltvLoanRoomMan && c.existingDebtMan > 0 && cap >= ltvLoanRoomMan && dtiCap >= ltvLoanRoomMan) {
    bottleneck = "existingDebt";
    explanation =
      `기존대출 차감으로 대출상한이 ${formatMan(cap)}에서 ${formatMan(effectiveCap)}로 줄어 병목.`;
  } else if (incomeCap < ltvLoanRoomMan) {
    bottleneck = "dsr";
    explanation =
      `소득 기준 대출상한 ${formatMan(incomeCap)}(${incomeCapLabel} 기준` +
      (c.existingDebtMan > 0 && incomeCapLabel === "DSR"
        ? `, 기존대출 차감 ${formatMan(debt.appliedMan)} 반영 후`
        : "") +
      ")이 현금 기준 대출 여력보다 작아 병목.";
  } else {
    bottleneck = "cash";
    explanation =
      "현금(자기자본)이 병목. 현금이 늘면 LTV 범위에서 상한도 같이 늘어납니다." +
      (cash > c.cashMan
        ? ` 보유 ${formatMan(c.cashMan)}에 반환·매도 포함분까지 합쳐 ${formatMan(cash)} 기준.`
        : "");
  }

  return {
    ceilingMan: ceilingForConditions(c),
    ceilingRange: ceilingRangeForConditions(c),
    dsrCapMan: cap,
    effectiveCapMan: effectiveCap,
    dtiCapMan: dtiCap,
    debtDeductionMan: Math.min(cap, debt.appliedMan),
    debtDeduction: debt,
    ltvLoanRoomMan,
    bottleneck,
    bottleneckLabel:
      bottleneck === "cash" ? "현금" : bottleneck === "dsr" ? "소득 대출상한(DSR·DTI)" : "기존대출",
    explanation,
  };
}

/* ---------------- 4경로 판정 ---------------- */

export type PathId = "now" | "save" | "jeonse" | "cheongyak";

export interface PathVerdict {
  id: PathId;
  name: string;
  /** 판정어. 분기는 verdict.code로만 하고 verdict.text는 표시 전용이다. */
  verdict: VerdictWord;
  ok: boolean;
  /** 핵심 숫자(만원). 없으면 null — 0으로 위장하지 않는다. */
  numberMan: number | null;
  numberLabel: string;
  /** 카드 근거 1줄. 핵심 숫자를 반복하지 않는다. */
  reason: string;
  /** 카드 다음 행동 1줄. */
  nextAction: string;
  detail: string;
  /**
   * 전세 경로의 상품별 필요현금(만원). 쉬운 말 변환이 문장에서 금액을
   * 다시 읽지 않게 숫자로 넘긴다. cashMan은 가진 현금(합산)이라
   * 필요현금이 현금을 넘는지 화면이 같은 자리에서 비교할 수 있다.
   * seoulMan은 서울 지역이고 서울시 이자지원이 불가 판정이 아닐 때만
   * 채운다(자격 확인 전이면 '자격이 되면' 조건부로만 말한다).
   * newlywedMan도 신혼 버팀목이 불가면 null이다. 못 받는 대출의
   * 필요현금을 보여주면 계산기 결과와 어긋난다.
   */
  jeonseCashMan?: {
    newlywedMan: number | null;
    bankMan: number;
    seoulMan: number | null;
    cashMan: number;
  };
  /** 전세 경로만: 정책대출 자격이 미입력·불가·가능 중 어디인지 */
  jeonseQual?: JeonseQual;
}

/** 경로 카드 공통 필드(근거·다음 행동)를 판정에서 도출한다. */
function pathCardFields(
  id: PathId,
  verdict: VerdictWord,
  qual: JeonseQual,
): { reason: string; nextAction: string } {
  if (id === "now") {
    if (verdict.code === "verdict:possible")
      return {
        reason: "구간 상단까지 반영해도 닿는 후보가 있어요",
        nextAction: "후보 상세에서 괴리·리스크 확인",
      };
    if (verdict.code === "verdict:borderline-check")
      return {
        reason: "점값은 닿지만 확인 전 구간이 걸려요",
        nextAction: "방공제·등기비용·기존대출 종류 확인",
      };
    if (verdict.code === "verdict:no-candidate")
      return {
        reason: "비교할 후보가 없어 판정할 수 없어요",
        nextAction: "후보 추가 또는 제외 해제",
      };
    return {
      reason: "모든 후보가 필요현금 구간 하단에도 못 닿아요",
      nextAction: "아래 다른 경로와 비교",
    };
  }
  if (id === "save") {
    if (verdict.code === "verdict:possible-now")
      return {
        reason: "저축을 기다리지 않아도 되는 후보가 있어요",
        nextAction: "후보 상세에서 괴리·리스크 확인",
      };
    if (verdict.code === "verdict:borderline-check")
      return {
        reason: "점값은 닿지만 확인 전 구간이 걸려요",
        nextAction: "방공제·등기비용·기존대출 종류 확인",
      };
    if (verdict.code === "verdict:no-candidate")
      return {
        reason: "목표 후보 없음 · 도달 기간 산출 불가",
        nextAction: "후보 추가 또는 제외 해제",
      };
    if (verdict.code === "verdict:monthly-saving-input-needed")
      return {
        reason: "월 저축액 없음 · 도달 기간 산출 불가",
        nextAction: "내 정보에서 월 저축액 입력",
      };
    if (verdict.code === "verdict:realistic")
      return {
        reason: "월 저축 가정으로 3년 안에 닿아요",
        nextAction: "목표 후보를 정해 저축 계획 고정",
      };
    if (verdict.code === "verdict:long-term")
      return {
        reason: "월 저축 가정으로 3~6년이 걸려요",
        nextAction: "전세·월세와 병행할지 결정",
      };
    return {
      reason: "월 저축 가정으로 6년 넘게 걸려요",
      nextAction: "목표 가격·지역을 낮춰 다시 계산",
    };
  }
  if (id === "jeonse") {
    if (verdict.code === "verdict:likely-eligible")
      return {
        reason: "입력 기준 자격 가능 상품이 있어요",
        nextAction: "열어서 보증금·월 총비용 비교",
      };
    if (verdict.code === "verdict:no-cash")
      return {
        reason: "보증금에 넣을 현금이 없어요",
        nextAction: "내 정보에서 현금 입력 확인",
      };
    if (qual.state === "missing")
      return {
        reason: `${qual.missing.join("·")} 미입력`,
        nextAction: "내 정보 자격 정보 채우기",
      };
    if (qual.state === "ineligible")
      return {
        reason: "넣은 조건으로 되는 정책대출이 없어요",
        nextAction: "열어서 은행 전세대출 기준 비교",
      };
    return {
      reason: "넣은 조건으로 정책대출을 볼 수 있어요",
      nextAction: "열어서 신청 때 확인할 것 보기",
    };
  }
  return {
    reason: "자격은 아직 판정하지 않았어요",
    nextAction: "청약 탭에서 공고·원문 자격 확인",
  };
}

export interface PathRecommendation {
  /** 추천 경로. 동률·판정 불가면 null(임의로 고르지 않는다). */
  pathId: PathId | null;
  /** 동률인 경로들. 동률이 아니면 빈 배열. */
  tiedIds: PathId[];
  /** 경계·입력 부족 등으로 확정 추천이 아니면 true. */
  uncertain: boolean;
  /** 추천 근거 1줄. */
  reason: string;
}

/**
 * 추천 경로를 4경로 판정에서 도출한다(하드코딩 아님).
 * 점수: 지금 가능 100 · 저축 현실적 80 · 전세 가능권 70 · 저축 장기 60 ·
 * 경계 55 · 전세 자격확인 40 · 저축 입력필요 30 · 저축 재검토 25 ·
 * 지금 불가 10 · 전세 현금없음 5. 후보 없음 경로는 제외하고, 청약은
 * 자격을 판정하지 않으므로 추천 후보에서 제외한다(병행 채널).
 * 최고점이 동률이면 고르지 않고 동률 사실을 반환한다.
 */
/** 유형별 경로 표시 순서. 추천 카드 뒤 나머지 경로 정렬에 쓴다. */
export function orderPathsByUserType(
  paths: PathVerdict[],
  userType: UserType | undefined,
): PathVerdict[] {
  const order: Record<UserType, PathId[]> = {
    wolse: ["jeonse", "cheongyak", "save", "now"],
    jeonse: ["jeonse", "now", "save", "cheongyak"],
    "newlywed-buy": ["now", "save", "jeonse", "cheongyak"],
    owner: ["now", "save", "cheongyak", "jeonse"],
    other: ["now", "save", "jeonse", "cheongyak"],
  };
  const rank = order[userType ?? "other"];
  return [...paths].sort((a, b) => rank.indexOf(a.id) - rank.indexOf(b.id));
}

/**
 * 유형별 추천 가중(점수 가산). 지금 살 수 있는 후보(100)는 가중으로도
 * 뒤집지 않는다 — 월세·전세 거주여도 매수 가능이 먼저다.
 */
function userTypeBonus(id: PathId, userType: UserType | undefined): number {
  if (userType === "wolse") return id === "jeonse" ? 20 : 0;
  if (userType === "jeonse") return id === "jeonse" ? 20 : 0;
  if (userType === "newlywed-buy") return id === "now" || id === "save" ? 5 : 0;
  if (userType === "owner") return id === "jeonse" ? -20 : id === "now" ? 5 : 0;
  return 0;
}

/** 주격 조사 "이"/"가": 마지막 글자의 받침으로 고른다. */
function withSubjectParticle(word: string): string {
  const code = word.charCodeAt(word.length - 1);
  const hangul = code >= 0xac00 && code <= 0xd7a3;
  return `${word}${hangul && (code - 0xac00) % 28 !== 0 ? "이" : "가"}`;
}

export function recommendPath(
  paths: PathVerdict[],
  userType?: UserType,
): PathRecommendation {
  const scoreOf = (p: PathVerdict): number | null => {
    // 청약은 자격 미판정이라 기본 제외. 무주택 월세 유형만 병행 채널로
    // 점수를 준다(자격 확인 전제라 확정 추천 점수에는 못 미친다).
    if (p.id === "cheongyak") return userType === "wolse" ? 50 : null;
    if (p.verdict.code === "verdict:no-candidate") return null;
    if (p.id === "now") {
      if (p.verdict.code === "verdict:possible") return 100;
      if (p.verdict.code === "verdict:borderline-check") return 55;
      return 10;
    }
    if (p.id === "save") {
      if (p.verdict.code === "verdict:possible-now") return 95;
      if (p.verdict.code === "verdict:realistic") return 80;
      if (p.verdict.code === "verdict:long-term") return 60;
      if (p.verdict.code === "verdict:borderline-check") return 55;
      if (p.verdict.code === "verdict:monthly-saving-input-needed") return 30;
      return 25;
    }
    if (p.verdict.code === "verdict:likely-eligible") return 70;
    // 정책대출이 안 돼도 은행 전세대출로는 볼 수 있다. 순위는 전과 같다.
    if (p.verdict.code === "verdict:bank-only") return p.ok ? 70 : 40;
    if (p.verdict.code === "verdict:no-cash") return 5;
    return 40;
  };
  const scored = paths
    .map((p) => {
      const base = scoreOf(p);
      return {
        path: p,
        score: base === null ? null : base + userTypeBonus(p.id, userType),
      };
    })
    .filter((x): x is { path: PathVerdict; score: number } => x.score !== null)
    .sort((a, b) => b.score - a.score);
  if (scored.length === 0) {
    return {
      pathId: null,
      tiedIds: [],
      uncertain: true,
      reason: "후보·자격 입력이 부족해 추천을 정할 수 없어요",
    };
  }
  const top = scored[0]!;
  if (top.score <= 10) {
    return {
      pathId: null,
      tiedIds: [],
      uncertain: true,
      reason: "어느 경로도 지금 조건으로는 닿지 않아 추천을 정하지 않았어요",
    };
  }
  const tied = scored.filter((x) => x.score === top.score);
  if (tied.length > 1) {
    return {
      pathId: null,
      tiedIds: tied.map((x) => x.path.id),
      uncertain: true,
      reason: `${withSubjectParticle(tied.map((x) => x.path.name).join("·"))} 동률이라 하나로 정하지 않았어요`,
    };
  }
  const uncertain = top.score < 60;
  return {
    pathId: top.path.id,
    tiedIds: [],
    uncertain,
    reason:
      (uncertain
        ? `※ ${top.path.name} 판정(${top.path.verdict.text}) 확정 전 잠정 추천입니다`
        : `${top.path.name} 판정(${top.path.verdict.text})이 다른 경로보다 앞서요`) +
      (userType && userTypeBonus(top.path.id, userType) !== 0
        ? ` · ${userTypeLabel(userType)} 기준 가중 반영`
        : ""),
  };
}

/**
 * 서울시 신혼 임차보증금 이자지원 전제(사실 레지스트리): 대출 최대 3억,
 * 보증금 90%. 서울 전용 제도라 경기 선택 시에는 적용하지 않는다.
 */
export const JEONSE_SUPPORT = {
  loanCapMan: FACTS["fact:seoul-newlywed-interest.loan-cap"].value,
  depositLoanRatio: FACTS["fact:seoul-newlywed-interest.loan-ratio"].value / 100,
  combinedIncomeLimitMan:
    FACTS["fact:seoul-newlywed-interest.income-cap.combined"].value,
} as const;

/** 조건 → 전세대출 판정 입력. 신청인 소득은 연 소득 입력을 재사용한다. */
export function jeonseInputFromConditions(
  conditions: Conditions,
  depositOverrideMan?: number,
) {
  const c = resolveConditions(conditions);
  return {
    region: c.region,
    marriageStatus: c.marriageStatus,
    marriageYears: c.marriageYears,
    ageYears: c.ageYears,
    // 미혼이면 합산이 곧 본인 소득이다. 계산기도 같은 값을 쓴다.
    combinedIncomeMan:
      c.marriageStatus === "unmarried"
        ? c.incomeMan > 0
          ? c.incomeMan
          : undefined
        : combinedIncomeOf(c),
    applicantIncomeMan: c.incomeMan > 0 ? c.incomeMan : undefined,
    childCount: c.childCount,
    netAssetsMan: c.netAssetsMan,
    homeCount: c.homeCount,
    depositMan: depositOverrideMan ?? c.jeonseDepositMan,
    homePriceMan: c.jeonseHomePriceMan,
    seniorDebtMan: c.jeonseSeniorDebtMan,
  };
}

/**
 * 정책 전세대출(버팀목·서울시 이자지원) 자격의 지금 상태. 홈·방법이 같이 쓴다.
 * - missing: 안 넣은 칸이 있어 아직 모름
 * - confirm: 다 넣었지만 신청 때 확인할 것이 남음
 * - ineligible: 넣은 값으로 되는 정책대출이 없음 (은행은 별개)
 * - eligible: 되는 정책대출이 있음
 */
export type JeonseQualState = "missing" | "confirm" | "ineligible" | "eligible";

export interface JeonseQual {
  state: JeonseQualState;
  /** 안 넣은 칸 이름. 화면에 그대로 적는다 */
  missing: string[];
  /** 신청 때 확인할 것 */
  confirm: string[];
  /** 자격이 되는 정책대출 이름 */
  eligibleNames: string[];
  /** 신혼인 건 아는데 신고일 같은 세부만 모르는지 */
  newlywedKnown: boolean;
  /** 서울이 아니면 null */
  seoul: { state: JeonseQualState; missing: string[] } | null;
  newlywed: { state: JeonseQualState; missing: string[] };
}

const MISSING_ORDER: JeonseMissing[] = [
  "marriage",
  "marriageYears",
  "income",
  "combinedIncome",
  "homeCount",
  "netAssets",
  "age",
  "childCount",
];

function jeonseQual(conditions: Conditions, rows: JeonseProductVerdict[]): JeonseQual {
  const c = resolveConditions(conditions);
  const newlywedKnown = isNewlywedHousehold(c) === true;
  const labels: Record<JeonseMissing, string> = {
    marriage: newlywedKnown ? "혼인신고 여부" : "혼인 여부",
    marriageYears: "혼인기간",
    income: "연소득",
    combinedIncome: "배우자 소득",
    homeCount: "주택 수",
    netAssets: "순자산",
    age: "나이",
    childCount: "자녀 수",
  };
  const missingOf = (list: JeonseProductVerdict[]) =>
    MISSING_ORDER.filter((key) => list.some((r) => r.missing.includes(key))).map(
      (key) => labels[key],
    );
  const stateOf = (r: JeonseProductVerdict): JeonseQualState =>
    r.status === "ineligible"
      ? "ineligible"
      : r.status === "eligible"
        ? "eligible"
        : r.missing.length > 0
          ? "missing"
          : "confirm";
  const policies = rows.filter(
    (r) => r.id !== "bank" && (r.id !== "seoul" || c.region === "seoul"),
  );
  const open = policies.filter((r) => r.status === "check");
  const eligible = policies.filter((r) => r.status === "eligible");
  const missing = missingOf(open);
  const confirm = [...new Set(open.flatMap((r) => r.confirmReasons))];
  let state: JeonseQualState =
    eligible.length > 0
      ? "eligible"
      : missing.length > 0
        ? "missing"
        : open.length > 0
          ? "confirm"
          : "ineligible";
  // 신생아 특례는 막내 생년월일을 계산기에서만 받는다. 태어난 날에 따라 될 수
  // 있으면 "없다"고 닫지 않는다.
  if (state === "ineligible" && (c.childCount ?? 0) > 0) {
    const today = todayInKorea();
    const newborn = evaluateJeonseCalc(
      { ...jeonseCalcInputFromConditions(c, today), newbornBirthDate: today },
      today,
    ).products.find((p) => p.id === "newborn");
    if (newborn && (newborn.eligible || newborn.needsCheck)) {
      state = "confirm";
      confirm.push("막내가 2년 안에 태어났는지 (신생아 특례)");
    }
  }
  const one = (id: "seoul" | "newlywed") => {
    const row = rows.find((r) => r.id === id)!;
    return { state: stateOf(row), missing: missingOf([row]) };
  };
  return {
    state,
    missing,
    confirm,
    eligibleNames: eligible.map((r) => r.name),
    newlywedKnown,
    seoul: c.region === "seoul" ? one("seoul") : null,
    newlywed: one("newlywed"),
  };
}

/** 조건 → 전세대출 계산기 첫 입력. 안 넣은 값은 0이 아니라 빈칸(null)이다. */
export function jeonseCalcInputFromConditions(
  conditions: Conditions,
  today: string,
): JeonseCalcInput {
  const c = resolveConditions(conditions);
  const combined = combinedIncomeOf(c);
  const single = c.marriageStatus === "unmarried";
  const spouse =
    c.spouseIncomeMan ??
    (combined !== undefined && combined >= c.incomeMan
      ? combined - c.incomeMan
      : null);
  return {
    applicationDate: today,
    depositMan: c.jeonseDepositMan || JEONSE_EXAMPLE_DEPOSIT_MAN,
    // 홈·방법과 같은 현금: 돌려받을 보증금·집 판 돈까지 합친 값
    cashMan: effectiveCashMan(c),
    applicantIncomeMan: c.incomeMan > 0 ? c.incomeMan : null,
    spouseIncomeMan: single ? 0 : spouse,
    // 신고일은 저장하지 않으므로 기혼이면 혼인기간으로 먼저 본다.
    marriageDate:
      single || c.marriageStatus === "planned" ? null : undefined,
    marriageYears: c.marriageStatus === "married" ? c.marriageYears : undefined,
    marriagePlannedWithin3Months: c.marriageStatus === "planned",
    ageYears: c.ageYears ?? null,
    homeless: c.homeCount === undefined ? null : c.homeCount === 0,
    region: c.region === "other" ? "local" : c.region,
    guaranteeType: "unknown",
    exclusiveAreaM2: 59,
    childrenCount: c.childCount ?? null,
    newbornBirthDate: null,
    netAssetsMan: c.netAssetsMan ?? null,
    youthSingleHousehold: null,
    militaryServiceMonths: null,
    preferential: {},
  };
}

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
  const borderlineCount = evals.filter((e) => e.verdict === "borderline").length;
  const cheapestShortfall =
    evals.length > 0 ? Math.min(...evals.map((e) => e.shortfallMan)) : null;
  const hasHardRestriction = evals.some((e) =>
    e.verdictReasons.some(isHardRestriction),
  );

  const now: Omit<PathVerdict, "reason" | "nextAction"> =
    evals.length === 0
      ? {
          id: "now",
          name: "지금 사기",
          verdict: verdictWord("verdict:no-candidate"),
          ok: false,
          numberMan: null,
          numberLabel: "후보 0곳",
          detail: "비교할 후보 없음. 후보를 추가하거나 제외를 해제할 수 있습니다.",
        }
      : {
          id: "now",
          name: "지금 사기",
          verdict: verdictWord(
            affordableCount > 0
              ? "verdict:possible"
              : borderlineCount > 0
                ? "verdict:borderline-check"
                : "verdict:impossible",
          ),
          ok: affordableCount > 0,
          numberMan: affordableCount > 0 ? null : cheapestShortfall,
          numberLabel:
            affordableCount > 0
              ? `${affordableCount}곳 가능${borderlineCount > 0 ? ` · 경계 ${borderlineCount}곳` : ""}`
              : borderlineCount > 0
                ? `경계 ${borderlineCount}곳 · 가장 가까운 곳 부족 ${formatMan(cheapestShortfall ?? 0)}`
                : `가장 가까운 곳 부족 ${formatMan(cheapestShortfall ?? 0)}`,
          detail:
            affordableCount > 0
              ? "등기비용 상단·방공제 차감까지 반영해도 지금 살 수 있는 후보가 있습니다."
              : borderlineCount > 0
                ? hasHardRestriction
                  ? "돈은 닿지만 신용대출·전세대출 자격 제한 확인 전에는 확정할 수 없습니다."
                  : "점값으로는 닿지만 방공제 실제 영향·등기비용·기존대출 종류 확인 전에는 확정할 수 없습니다."
                : "필요현금 구간 하단 기준 전 후보 현금 부족.",
        };

  let save: Omit<PathVerdict, "reason" | "nextAction">;
  if (evals.length === 0) {
    save = {
      id: "save",
      name: "저축 후 사기",
      verdict: verdictWord("verdict:no-candidate"),
      ok: false,
      numberMan: null,
      numberLabel: "후보 0곳",
      detail: "목표 후보가 없어 도달 기간을 계산할 수 없습니다.",
    };
  } else if (cheapestShortfall === 0 && affordableCount > 0) {
    save = {
      id: "save",
      name: "저축 후 사기",
      verdict: verdictWord("verdict:possible-now"),
      ok: true,
      numberMan: 0,
      numberLabel: "부족 없음",
      detail: "저축을 기다리지 않아도 되는 후보가 있습니다.",
    };
  } else if (cheapestShortfall === 0) {
    save = {
      id: "save",
      name: "저축 후 사기",
      verdict: verdictWord("verdict:borderline-check"),
      ok: false,
      numberMan: 0,
      numberLabel: "점값 부족 없음 · 구간 확인 필요",
      detail: hasHardRestriction
        ? "돈은 닿지만 신용대출·전세대출 자격 제한 확인 전에는 확정할 수 없습니다."
        : "점값으로는 닿지만 방공제 실제 영향(MCI·MCG 면제 여부)·등기비용·기존대출 종류 확인 전에는 확정할 수 없습니다.",
    };
  } else if (c.monthlySavingMan <= 0) {
    save = {
      id: "save",
      name: "저축 후 사기",
      verdict: verdictWord("verdict:monthly-saving-input-needed"),
      ok: false,
      numberMan: cheapestShortfall,
      numberLabel: `부족 ${formatMan(cheapestShortfall ?? 0)}`,
      detail: "월 저축 가능액 입력 시 도달 기간 계산.",
    };
  } else {
    const months = Math.ceil((cheapestShortfall ?? 0) / c.monthlySavingMan);
    save = {
      id: "save",
      name: "저축 후 사기",
      verdict: verdictWord(
        months <= 36 ? "verdict:realistic" : months <= 72 ? "verdict:long-term" : "verdict:reconsider",
      ),
      ok: months <= 72,
      numberMan: cheapestShortfall,
      numberLabel: `약 ${months}개월`,
      detail: `월 ${formatMan(c.monthlySavingMan)} 저축 가정, 가격·금리 변동 제외.`,
    };
  }

  // 전세: 상품을 섞지 않는다. 서울시 이자지원(서울 전용·90%·최대 3억)과
  // 신혼 버팀목(80%·최대 2.5억)·은행(80%·최대 4억)은 필요현금·월이자가 다르다.
  // 보증금 입력이 없으면 3.3억 예시로 분리해 보여준다.
  const jeonseDepositMan =
    c.jeonseDepositMan !== undefined && c.jeonseDepositMan > 0
      ? c.jeonseDepositMan
      : JEONSE_EXAMPLE_DEPOSIT_MAN;
  const jeonseRows = evaluateJeonseLoans(jeonseInputFromConditions(c, jeonseDepositMan));
  const newlywed = jeonseRows.find((r) => r.id === "newlywed")!;
  const bank = jeonseRows.find((r) => r.id === "bank")!;
  const seoul = jeonseRows.find((r) => r.id === "seoul")!;
  const anyEligible = jeonseRows.some((r) => r.status === "eligible");
  const qual = jeonseQual(c, jeonseRows);
  const jeonse: Omit<PathVerdict, "reason" | "nextAction"> = {
    id: "jeonse",
    name: "전세·월세",
    verdict: verdictWord(
      effectiveCashMan(c) <= 0
        ? "verdict:no-cash"
        : qual.state === "ineligible"
          ? "verdict:bank-only"
          : anyEligible
          ? "verdict:likely-eligible"
          : "verdict:eligibility-check-needed",
    ),
    ok: effectiveCashMan(c) > 0 && anyEligible,
    numberMan: jeonseDepositMan,
    numberLabel: `보증금 ${formatMan(jeonseDepositMan)}${c.jeonseDepositMan ? "" : " 예시"}`,
    detail:
      `상품별 판정 — 신혼 버팀목 ${newlywed.statusLabel}(월 ${newlywed.monthlyInterestExampleMan}만), ` +
      `은행 ${bank.statusLabel}(월 ${bank.monthlyInterestExampleMan}만). ` +
      `필요현금 신혼 현금 ${formatMan(newlywed.requiredCashMan ?? 0)} · 은행 ${formatMan(bank.requiredCashMan ?? 0)}` +
      // 필요현금이 가진 현금을 넘으면 부족액을 같은 문장에서 밝힌다.
      // 신혼 버팀목은 대출 최대 2.5억, 은행은 4억이라 둘 다 보증금
      // 80%여도 상한에 걸리는 보증금에서는 신혼 쪽 현금이 더 든다.
      ` (가진 현금 ${formatMan(effectiveCashMan(c))} 기준 신혼 ${formatMan(Math.max(0, (newlywed.requiredCashMan ?? 0) - effectiveCashMan(c)))} · 은행 ${formatMan(Math.max(0, (bank.requiredCashMan ?? 0) - effectiveCashMan(c)))} 부족 — 신혼 대출은 최대 ${formatMan(newlywed.loanCapMan)}까지라 은행(최대 ${formatMan(bank.loanCapMan)})보다 현금이 더 필요할 수 있어요). ` +
      (c.region === "seoul"
        ? `서울시 이자지원(서울 전용) ${seoul.statusLabel}: 현금 ${formatMan(seoul.requiredCashMan ?? 0)}·월 약 ${seoul.monthlyInterestExampleMan}만. `
        : "서울시 이자지원은 서울 전용이라 이 지역에는 적용하지 않아요. ") +
      (qual.state === "missing"
        ? `내 정보 자격 정보에서 ${qual.missing.join("·")} 값을 넣으면 개인별 판정이 돼요. `
        : "") +
      "월세 총비용·전세 비교와 청년 월세 지원 간이 판정은 이 경로를 열면 보여요(2026년 신청은 마감, 다음 공고 미확정).",
    jeonseCashMan: {
      newlywedMan:
        newlywed.status !== "ineligible" ? (newlywed.requiredCashMan ?? 0) : null,
      bankMan: bank.requiredCashMan ?? 0,
      seoulMan:
        c.region === "seoul" && seoul.status !== "ineligible"
          ? (seoul.requiredCashMan ?? null)
          : null,
      cashMan: effectiveCashMan(c),
    },
    jeonseQual: qual,
  };

  const cheongyak = cheongyakPath(c);
  return [now, save, jeonse, cheongyak].map((path) => ({
    ...path,
    ...pathCardFields(path.id, path.verdict, qual),
  }));
}

function cheongyakPath(
  c: ResolvedConditions,
): Omit<PathVerdict, "reason" | "nextAction"> {
  return {
    id: "cheongyak",
    name: "청약",
    verdict: verdictWord("verdict:eligibility-check"),
    ok: false,
    numberMan: effectiveCashMan(c) > 0 ? effectiveCashMan(c) * 10 : null,
    numberLabel:
      effectiveCashMan(c) > 0
        ? `계약금 10% 기준 분양가 ${formatMan(effectiveCashMan(c) * 10)}까지`
        : "계약금 현금 없음",
    detail:
      "통장 가입기간·무주택·혼인기간 입력이 없어 자격은 판정하지 않습니다. " +
      "당첨 후에도 계약금·중도금 현금은 매수와 같은 병목이에요.",
  };
}

/* ---------------- 정책대출 판정 ---------------- */

export type PolicyIncomeStatus =
  | "within-base"
  | "needs-raised-check"
  | "single-income-exception"
  | "over"
  | "unknown";

export interface PolicyLoanVerdict {
  id: string;
  name: string;
  /** 기본 소득 상한(만원). 합산 기준인 상품은 note에 명시. */
  incomeLimitMan: number | null;
  /** 신혼·자녀·맞벌이 등 상향 요건 적용 시 소득 상한(만원) */
  incomeLimitRaisedMan: number | null;
  priceLimitMan: number | null;
  /** 가격 상한이 공식 원문으로 확정됐는지. false면 재확인 필요(보수 표기). */
  priceLimitConfirmed?: boolean;
  loanLimitMan: number | null;
  /**
   * 입력 소득만으로 본 판정: 상한 안이면 true, 상향·특례 확인이 필요하면
   * null, 모든 경로(상향·신혼 1인 특례)까지 넘으면 false.
   */
  incomeOk: boolean | null;
  incomeStatus: PolicyIncomeStatus;
  /** 판정. 분기는 verdict.code로만 하고 verdict.text는 표시 전용이다. */
  verdict: PolicyVerdictWord;
  note: string;
  source: string;
  asOf: string;
}

/**
 * 신혼 여부 판정. 명시 입력(newlywed)이 우선하고, 없으면 혼인 상태·기간으로
 * 추정한다(결혼 예정 또는 혼인 7년 이내 = 신혼). 판단 재료가 없으면 undefined.
 */
export function isNewlywedHousehold(conditions: Conditions): boolean | undefined {
  const c = resolveConditions(conditions);
  if (c.newlywed !== undefined) return c.newlywed;
  if (c.marriageStatus === "planned") return true;
  if (c.marriageStatus === "unmarried") return false;
  if (c.marriageStatus === "married" && c.marriageYears !== undefined) {
    return c.marriageYears <= 7;
  }
  if (c.userType === "newlywed-buy") return true;
  return undefined;
}

/**
 * 정책대출 소득 판정을 입력 소득으로 계산한다(고정 예시 문구 없음).
 * 상한은 구간(기본~상향)으로 둔다: 입력이 상향 구간에 있으면 확정 초과로
 * 말하지 않고 '상향 요건·합산 소득 확인 필요'로 보류한다.
 * 신혼 1인 소득특례: 디딤돌은 합산 8,500만원을 넘어도 신청인 1인 연소득
 * 6,000만원 이하면 신청 가능(주택도시기금 공식, 1인 적용 시 신청인
 * 소득·부채만 심사, 최고금리 0.3%p 가산). 보금자리론은 합산 상한을 넘어도
 * 채무자 1인 7,000만원 이하면 가능(2026-10-19 신규 신청분부터, HF 발표
 * 2026-09-28). 합산 초과를 곧바로 '불가'로 닫지 않는다.
 * 가격·자산·출산 등 다른 요건은 판정하지 않는다.
 */
export function evaluatePolicyLoans(conditions: Conditions): PolicyLoanVerdict[] {
  const c = resolveConditions(conditions);
  const combined = combinedIncomeOf(c);
  const judgedIncomeMan = combined ?? c.incomeMan;
  const incomeLabel =
    combined !== undefined
      ? `합산 소득 ${formatMan(judgedIncomeMan)}`
      : `본인 소득 ${formatMan(judgedIncomeMan)}`;
  const newlywed = isNewlywedHousehold(c);
  const childCount = c.childCount;
  // 신청인/채무자로 세울 수 있는 1인 소득. 배우자 소득은 직접 입력 또는
  // 합산-본인으로 도출한다. 둘 다 없으면 배우자 소득은 미확인이다.
  const spouseIncomeMan =
    c.spouseIncomeMan ??
    (combined !== undefined ? Math.max(0, combined - c.incomeMan) : undefined);
  const applicantIncomeMan =
    spouseIncomeMan !== undefined
      ? Math.min(c.incomeMan, spouseIncomeMan)
      : c.incomeMan;
  const spouseKnown = spouseIncomeMan !== undefined;

  interface JudgeSpec {
    baseLimitMan: number | null;
    /** 입력으로 확정된 상향 상한(기본과 같으면 상향 없음) */
    confirmedLimitMan: number | null;
    /** 미입력 요건이 유리하게 확정될 때의 최대 상한 */
    possibleLimitMan: number | null;
    /** 신혼 1인 소득특례 상한. 없으면 null */
    singleLimitMan: number | null;
    singleNote: string;
    extraNote: string;
  }
  const judge = (
    spec: JudgeSpec,
  ): { incomeOk: boolean | null; incomeStatus: PolicyIncomeStatus; verdict: PolicyVerdictWord } => {
    const { baseLimitMan, singleLimitMan, singleNote, extraNote } = spec;
    if (baseLimitMan === null) {
      return {
        incomeOk: null,
        incomeStatus: "unknown",
        verdict: {
          code: "policy-verdict:income-unknown",
          text: `소득 기준 확인 필요 — ${extraNote}`,
        },
      };
    }
    const confirmed = spec.confirmedLimitMan ?? baseLimitMan;
    const possible = spec.possibleLimitMan ?? confirmed;
    if (judgedIncomeMan <= confirmed) {
      return {
        incomeOk: true,
        incomeStatus: "within-base",
        verdict: {
          code:
            confirmed > baseLimitMan
              ? "policy-verdict:within-raised-limit"
              : "policy-verdict:within-base-limit",
          text:
            confirmed > baseLimitMan
              ? `${incomeLabel}은 상향 상한 ${formatMan(confirmed)} 안 — ${extraNote}`
              : `${incomeLabel}은 기본 상한 ${formatMan(baseLimitMan)} 안 — ${extraNote}`,
        },
      };
    }
    // 신혼 1인 소득특례: 합산 상한을 넘어도 신청인 1인이 상한 안이면 가능.
    if (singleLimitMan !== null && newlywed === true) {
      if (applicantIncomeMan <= singleLimitMan) {
        return {
          incomeOk: true,
          incomeStatus: "single-income-exception",
          verdict: {
            code: "policy-verdict:single-income-exception",
            text:
              `${incomeLabel}은 합산 상한 ${formatMan(confirmed)}을 넘지만 신혼 1인 소득특례로 신청 가능 — ` +
              `신청인 소득 ${formatMan(applicantIncomeMan)} · ${formatMan(singleLimitMan)} 이하. ${singleNote}`,
          },
        };
      }
      if (!spouseKnown) {
        return {
          incomeOk: null,
          incomeStatus: "needs-raised-check",
          verdict: {
            code: "policy-verdict:check-single-income-exception",
            text:
              `${incomeLabel}은 합산 상한 ${formatMan(confirmed)} 초과 — 배우자가 신청인이 되는 ` +
              `신혼 1인 소득특례(신청인 ${formatMan(singleLimitMan)} 이하) 해당 여부 확인 필요`,
          },
        };
      }
      // 부부 모두 1인 상한 초과면 특례 경로도 닫힌다(아래 확정 초과로).
    }
    if (judgedIncomeMan <= possible) {
      return {
        incomeOk: null,
        incomeStatus: "needs-raised-check",
        verdict: {
          code: "policy-verdict:check-raised-limit",
          text:
            `${incomeLabel}은 확정 상한 ${formatMan(confirmed)}을 넘지만 상향 상한 ${formatMan(possible)} 안 — ` +
            `상향 요건(신혼·자녀 수)·합산 소득 확인 필요`,
        },
      };
    }
    // 신혼 여부 미확인이면 1인 특례 경로가 남아 있어 확정 초과로 닫지 않는다.
    if (
      singleLimitMan !== null &&
      newlywed === undefined &&
      c.newlywedOrMultiChild !== false &&
      (applicantIncomeMan <= singleLimitMan || !spouseKnown)
    ) {
      return {
        incomeOk: null,
        incomeStatus: "needs-raised-check",
        verdict: {
          code: "policy-verdict:check-newlywed-single-income",
          text:
            `${incomeLabel}은 합산 상한 ${formatMan(possible)}까지 초과 — 신혼이면 1인 소득특례` +
            `(신청인 ${formatMan(singleLimitMan)} 이하)로 신청 가능할 수 있어 신혼 여부·신청인 소득 확인 필요`,
        },
      };
    }
    return {
      incomeOk: false,
      incomeStatus: "over",
      verdict: {
        code:
          singleLimitMan !== null && newlywed === true
            ? "policy-verdict:over-single-income-limit"
            : "policy-verdict:over-limit",
        text:
          singleLimitMan !== null && newlywed === true
            ? `${incomeLabel}은 합산 상한 ${formatMan(confirmed)} 초과, 신청인 소득 ${formatMan(applicantIncomeMan)}도 신혼 1인 특례 상한 ${formatMan(singleLimitMan)} 초과`
            : `${incomeLabel}은 상한 ${formatMan(possible)} 초과`,
      },
    };
  };

  // 보금자리 상향 단계: 신혼 무자녀 8,500만 / 1자녀 9,000만 / 2자녀 이상 1억.
  const bogeumBase = FACTS["fact:bogeumjari.income-cap.base"].value;
  const bogeumNewlywed = FACTS["fact:bogeumjari.income-cap.newlywed"].value;
  const bogeumTier = (children: number): number =>
    children >= 2
      ? FACTS["fact:bogeumjari.income-cap.two-children"].value
      : children === 1
        ? FACTS["fact:bogeumjari.income-cap.one-child"].value
        : bogeumNewlywed;
  let bogeumConfirmed: number = bogeumBase;
  let bogeumPossible: number =
    FACTS["fact:bogeumjari.income-cap.two-children"].value;
  if (c.newlywedOrMultiChild === false && newlywed !== true && childCount === undefined) {
    bogeumPossible = bogeumBase;
  }
  if (childCount !== undefined) {
    // 자녀 수가 확정되면 단계가 정해진다(0자녀는 신혼일 때만 상향).
    bogeumConfirmed =
      childCount >= 1 ? bogeumTier(childCount) : newlywed === true ? bogeumNewlywed : bogeumBase;
    bogeumPossible =
      childCount >= 1 || newlywed !== undefined ? bogeumConfirmed : bogeumNewlywed;
  } else if (newlywed === true) {
    bogeumConfirmed = bogeumNewlywed;
  }
  const bogeumRaisedDisplay =
    bogeumConfirmed > bogeumBase ? bogeumConfirmed : bogeumPossible;

  // 디딤돌 신혼·2자녀 이상 가구: 한도 3.2억원·평가액 상한 6억원(마이홈
  // 원문 명시, 2026-12-22 확인). 소득 상한은 신혼 8,500만/2자녀 7,000만으로
  // 갈리는데 판정은 아직 신혼·2자녀를 한 묶음(8,500만)으로 본다 — 분리 필요.
  const didimdolRaisedHousehold: boolean | undefined =
    newlywed === true || (childCount !== undefined && childCount >= 2)
      ? true
      : c.newlywedOrMultiChild === false ||
          (newlywed === false && childCount !== undefined && childCount < 2)
        ? false
        : undefined;
  const didimdolRaised = FACTS["fact:didimdol.income-cap.raised"].value;
  const didimdolBase =
    didimdolRaisedHousehold === true
      ? didimdolRaised
      : c.firstHome
        ? FACTS["fact:didimdol.income-cap.first-home"].value
        : null;
  const didimdolConfirmed =
    didimdolRaisedHousehold === true ? didimdolRaised : didimdolBase;
  const didimdolPossible =
    didimdolBase === null
      ? null
      : didimdolRaisedHousehold === false
        ? didimdolBase
        : didimdolRaised;

  const rows: (Omit<PolicyLoanVerdict, "incomeOk" | "incomeStatus" | "verdict"> & {
    spec: JudgeSpec;
  })[] = [
    {
      id: "bogeumjari",
      name: "보금자리론",
      incomeLimitMan: bogeumBase,
      incomeLimitRaisedMan: bogeumRaisedDisplay,
      priceLimitMan: FACTS["fact:bogeumjari.price-cap"].value,
      priceLimitConfirmed: true,
      loanLimitMan: c.firstHome
        ? FACTS["fact:bogeumjari.loan-limit.first-home"].value
        : FACTS["fact:bogeumjari.loan-limit.base"].value,
      note: fillFactPlaceholders(
        "부부합산 기본 {fact:bogeumjari.income-cap.base} / 신혼 무자녀 {fact:bogeumjari.income-cap.newlywed} / 1자녀 {fact:bogeumjari.income-cap.one-child} / 2자녀 이상 {fact:bogeumjari.income-cap.two-children}, 집값 {fact:bogeumjari.price-cap} 이하. " +
          "신혼은 합산 초과해도 채무자 1인 {fact:bogeumjari.income-cap.single-exception} 이하면 가능(2026-10-19 신청분부터)",
      ),
      source: "한국주택금융공사 보금자리론 업무처리기준(2026-07-20 개정)·HF 신혼소득특례 발표(2026-09-28)",
      asOf: "2026-12-16",
      spec: {
        baseLimitMan: bogeumBase,
        confirmedLimitMan: bogeumConfirmed,
        possibleLimitMan: bogeumPossible,
        singleLimitMan: FACTS["fact:bogeumjari.income-cap.single-exception"].value,
        singleNote:
          "1인 특례 적용 시 DTI는 채무자 1인 소득·부채 기준으로 심사해 한도가 줄 수 있습니다(2026-10-19 신규 신청분부터).",
        extraNote: "부부합산 소득 확인 필요",
      },
    },
    {
      id: "didimdol",
      name: "디딤돌대출",
      incomeLimitMan: didimdolBase,
      incomeLimitRaisedMan: didimdolPossible,
      priceLimitMan:
        didimdolRaisedHousehold === true
          ? FACTS["fact:didimdol.price-cap.raised"].value
          : FACTS["fact:didimdol.price-cap"].value,
      priceLimitConfirmed: true,
      loanLimitMan:
        didimdolRaisedHousehold === true
          ? FACTS["fact:didimdol.loan-limit.raised"].value
          : c.firstHome
            ? FACTS["fact:didimdol.loan-limit.first-home"].value
            : FACTS["fact:didimdol.loan-limit.base"].value,
      note: fillFactPlaceholders(
        (didimdolRaisedHousehold === true
          ? "신혼 합산 {fact:didimdol.income-cap.raised} 이하(2자녀 이상 {fact:didimdol.income-cap.first-home})·한도 {fact:didimdol.loan-limit.raised}원. 대상주택 평가액 {fact:didimdol.price-cap.raised}원 이하. "
          : c.firstHome
            ? "생애최초 합산 {fact:didimdol.income-cap.first-home} 이하(신혼 {fact:didimdol.income-cap.raised}·한도 {fact:didimdol.loan-limit.raised}원), 집값 {fact:didimdol.price-cap} 이하. "
            : "생애최초가 아니면 소득 상한이 달라 공식 확인 필요, 집값 {fact:didimdol.price-cap} 이하. ") +
          "신혼은 합산 초과해도 신청인 1인 {fact:didimdol.income-cap.single-exception} 이하면 가능(최고금리 0.3%p 가산)",
      ),
      source: "주택도시기금 디딤돌대출 안내(신혼 1인 소득특례 포함)",
      asOf: "2026-12-22",
      spec: {
        baseLimitMan: didimdolBase,
        confirmedLimitMan: didimdolConfirmed,
        possibleLimitMan: didimdolPossible,
        singleLimitMan: FACTS["fact:didimdol.income-cap.single-exception"].value,
        singleNote:
          "1인 특례 적용 시 신청인 소득·부채만 심사하고 최고금리에 0.3%p가 가산됩니다.",
        extraNote: "부부합산 소득 확인 필요",
      },
    },
    {
      id: "newborn",
      name: "신생아 특례 디딤돌",
      incomeLimitMan: FACTS["fact:newborn.income-cap.base"].value,
      incomeLimitRaisedMan: FACTS["fact:newborn.income-cap.dual-income"].value,
      priceLimitMan: FACTS["fact:newborn.price-cap"].value,
      priceLimitConfirmed: true,
      loanLimitMan: FACTS["fact:newborn.loan-limit"].value,
      note: fillFactPlaceholders(
        "합산 {fact:newborn.income-cap.base} 이하(맞벌이 {fact:newborn.income-cap.dual-income}), 접수일 2년 내 출산 요건은 미입력이라 판정 안 함",
      ),
      source: "마이홈포털·주택도시기금 신생아 특례 안내",
      asOf: "2026-12-22",
      spec: {
        baseLimitMan: FACTS["fact:newborn.income-cap.base"].value,
        confirmedLimitMan:
          c.dualIncome === true
            ? FACTS["fact:newborn.income-cap.dual-income"].value
            : FACTS["fact:newborn.income-cap.base"].value,
        possibleLimitMan:
          c.dualIncome === false
            ? FACTS["fact:newborn.income-cap.base"].value
            : FACTS["fact:newborn.income-cap.dual-income"].value,
        singleLimitMan: null,
        singleNote: "",
        extraNote: "출산 요건 확인 필요",
      },
    },
    {
      id: "youth-dream",
      name: "청년 주택드림대출",
      incomeLimitMan: FACTS["fact:youth-dream.income-cap.single"].value,
      incomeLimitRaisedMan: FACTS["fact:youth-dream.income-cap.newlywed"].value,
      priceLimitMan: FACTS["fact:youth-dream.price-cap"].value,
      priceLimitConfirmed: true,
      loanLimitMan: FACTS["fact:youth-dream.loan-limit"].value,
      note: fillFactPlaceholders(
        "미혼 {fact:youth-dream.income-cap.single} 이하 / 신혼 합산 {fact:youth-dream.income-cap.newlywed} 이하, 청약 당첨 전제, 연령·통장 요건은 미입력이라 판정 안 함",
      ),
      source: "주택도시기금 청년 주택드림 안내",
      asOf: "2026-12-22",
      spec: {
        baseLimitMan: FACTS["fact:youth-dream.income-cap.single"].value,
        confirmedLimitMan:
          newlywed === true || c.newlywedOrMultiChild === true
            ? FACTS["fact:youth-dream.income-cap.newlywed"].value
            : FACTS["fact:youth-dream.income-cap.single"].value,
        possibleLimitMan:
          newlywed === false && c.newlywedOrMultiChild !== true
            ? FACTS["fact:youth-dream.income-cap.single"].value
            : FACTS["fact:youth-dream.income-cap.newlywed"].value,
        singleLimitMan: null,
        singleNote: "",
        extraNote: "청약 당첨·연령 확인 필요",
      },
    },
  ];

  return rows.map(({ spec, ...row }) => ({
    ...row,
    ...judge(spec),
  }));
}

/* ---------------- 금리 유형별 한도 (DSR·가격상한 min) ---------------- */

export interface RateTypeLimit {
  id: string;
  name: string;
  stressAddonPp: number;
  /** 모델 약정금리 가정(%) — 전 유형 동일 */
  contractRatePct: number;
  /** 참고 평균 약정금리(%) — 있으면 민감도 계산에 쓴다 */
  referenceContractRatePct: number | null;
  /** 기존대출 차감 전 DSR 상한 */
  dsrCapMan: number;
  debtDeduction: DebtDeduction;
  /** 기존대출 차감 후 DSR 상한 */
  effectiveCapMan: number;
  /** 수도권·규제 가격별 대출상한의 최대값(15억 이하 구간 6억). 그 외 비규제면 null */
  priceCapMaxMan: number | null;
  /** min(DSR 상한, 가격별 상한 최대) — 실제 대출은 여기에 LTV도 겹친다 */
  loanCapMan: number;
  bottleneck: "dsr" | "priceCap";
  /** 참고 평균금리 적용 시 DSR 상한(민감도). 참고값 없으면 null */
  referenceRateCapMan: number | null;
}

/**
 * 금리 유형별 한도를 DSR 상한만이 아니라 가격별 상한과 min으로 계산한다.
 * LTV는 집값에 따라 달라지므로 여기서 확정하지 않고 병목 이름만 표시한다.
 */
export function rateTypeLimits(conditions: Conditions): RateTypeLimit[] {
  const c = resolveConditions(conditions);
  const priceCapMaxMan =
    c.regulated || c.region !== "other"
      ? priceLoanCapMan(150_000, c.regulated, c.region)
      : null;
  return RATE_TYPES.map((r) => {
    const gross = dsrCapMan(c.incomeMan, r.stressAddonPp);
    const debt = existingDebtDeduction(c, r.stressAddonPp);
    const effectiveCapMan = Math.max(0, gross - debt.appliedMan, dsrExemptFloorMan(c));
    const loanCapMan =
      priceCapMaxMan === null
        ? effectiveCapMan
        : Math.min(effectiveCapMan, priceCapMaxMan);
    return {
      id: r.id,
      name: r.name,
      stressAddonPp: r.stressAddonPp,
      contractRatePct: ASSUMPTIONS.contractRatePct,
      referenceContractRatePct: r.referenceContractRatePct,
      dsrCapMan: gross,
      debtDeduction: debt,
      effectiveCapMan,
      priceCapMaxMan,
      loanCapMan,
      bottleneck:
        priceCapMaxMan !== null && priceCapMaxMan < effectiveCapMan
          ? ("priceCap" as const)
          : ("dsr" as const),
      referenceRateCapMan:
        r.referenceContractRatePct === null
          ? null
          : Math.max(
              0,
              dsrCapMan(c.incomeMan, r.stressAddonPp, r.referenceContractRatePct) -
                debt.appliedMan,
              dsrExemptFloorMan(c),
            ),
    };
  });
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

/** 15,000 → "1억 5,000만원". 억과 만 사이는 줄바꿈되지 않게 붙임 공백 */
export function formatEokMan(man: number): string {
  if (!Number.isFinite(man)) return "-";
  const abs = Math.abs(Math.round(man));
  const eok = Math.floor(abs / 10_000);
  const rest = abs % 10_000;
  const parts = [eok ? `${eok}억` : "", rest || !eok ? `${rest.toLocaleString("ko-KR")}만` : ""];
  return `${man < 0 ? "-" : ""}${parts.filter(Boolean).join("\u00a0")}원`;
}

/** 70,000 → "70,000만원" (입력값 옆 환산 표기용 보조) */
export function formatManFull(man: number): string {
  if (!Number.isFinite(man)) return "-";
  return `${Math.round(man).toLocaleString("ko-KR")}만원`;
}
