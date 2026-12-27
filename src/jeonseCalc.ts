// 전세대출 상품 규칙과 계산 — 순수 함수만 둔다 (단위: 만원, 금리: 연 %).
//
// 상품 한도·소득 상한·금리표는 이 파일 한 곳에만 둔다. 내 정보 판정
// (src/jeonse.ts), 전세대출 계산기(src/jeonseCalcPanel.tsx), 월세 비교
// (src/wolseCalc.ts)가 전부 여기 값을 쓴다. 순자산 상한은 사실
// 레지스트리(src/ontology/facts.ts)에서 가져온다.
//
// 근거 (2026-12-25 확인, KB국민은행 주택도시기금 수탁은행 상품안내):
// - 일반·신혼 LN20000313, 신혼 보증서별 한도 LN40000039,
//   청년 LN02000003, 신생아 LN40001045. 금리표 68칸을 대조했다.
// - 날짜로 바뀌는 규칙(순자산 상한·전자계약 우대)은 접수 예정일로 판정한다.
// - 지방 -0.2%p는 기본금리에서 빼는 것이라 우대 상한 밖이다.
// - 서울시 신혼 이자지원은 서울을 골랐을 때만 넣는다. 금리는 신잔액
//   코픽스 + 가산금리에서 소득 구간별 지원금리를 뺀 값이다(2026-12-26 확인).
// - 은행 전세대출은 결론으로 뽑지 않는다. 예시 금리는 한국은행 평균이다.
//
// 이 숫자는 앱 계산 기준이고 은행 승인 한도가 아니다.

import { FACTS, type Fact } from "./ontology/facts.ts";

export const JEONSE_CALC_AS_OF = "2026-12-26";

export interface JeonseRuleSource {
  id: string;
  product: string;
  source: string;
  url: string | null;
  /** 고시·공지 기준일 */
  basisDate: string;
  /** 유효기간 시작 (null이면 제한 없음/미표기) */
  validFrom: string | null;
  /** 유효기간 끝 (null이면 제한 없음/미표기) */
  validTo: string | null;
  note: string;
}

const KB_BASE =
  "https://obank.kbstar.com/quics?page=C103998&cc=b104363%3Ab104516&isNew=N&QSL=F&prcode=";

export const JEONSE_RULE_SOURCES: JeonseRuleSource[] = [
  {
    id: "general-newlywed",
    product: "일반·신혼 버팀목 금리표·자격·우대",
    source: "KB국민은행 상품안내 (주택도시기금 수탁은행, 국토교통부 고시)",
    url: `${KB_BASE}LN20000313`,
    basisDate: "2026-10-19",
    validFrom: null,
    validTo: null,
    note: "금리표 일반 12칸·신혼 16칸 일치 확인 (2026-12-25)",
  },
  {
    id: "newlywed-guarantee-cap",
    product: "신혼 보증서별 한도 (HUG 2.5억 / HF 2.22억)",
    source: "KB국민은행 상품안내 (주택도시기금 수탁은행)",
    url: `${KB_BASE}LN40000039`,
    basisDate: "2026-10-19",
    validFrom: null,
    validTo: null,
    note: "수도권 신혼·2자녀 기준. 비수도권 1.6억원 유지",
  },
  {
    id: "youth",
    product: "청년 전용 버팀목 금리표·자격·우대",
    source: "KB국민은행 상품안내 (주택도시기금 수탁은행)",
    url: `${KB_BASE}LN02000003`,
    basisDate: "2026-10-19",
    validFrom: null,
    validTo: null,
    note: "금리표 4칸 일치 확인 (2026-12-25)",
  },
  {
    id: "newborn",
    product: "신생아 특례 버팀목 금리표·자격·우대",
    source: "KB국민은행 상품안내 (주택도시기금 수탁은행, 국토교통부 고시)",
    url: "https://obank.kbstar.com/quics?page=C060283&cc=b028364%3Ab061618&%EB%B8%8C%EB%9E%9C%EB%93%9C%EC%83%81%ED%92%88%EC%BD%94%EB%93%9C=LN40001045&QSL=F",
    basisDate: "2026-11-26",
    validFrom: null,
    validTo: null,
    note: "금리표 36칸 일치 확인 (2026-12-25). 우대 합계 상한 0.5%p, 최종 하한 연 1.0%",
  },
  {
    id: "electronic-contract",
    product: "부동산 전자계약 우대 0.1%p",
    source: "KB국민은행 상품안내 (주택도시기금 수탁은행)",
    url: `${KB_BASE}LN20000313`,
    basisDate: "2026-10-19",
    validFrom: null,
    validTo: "2026-12-31",
    note: "2026-12-31 접수까지만. 연장 공지 확인 전 2027년 접수에는 적용하지 않음",
  },
  {
    id: "seoul",
    product: "서울시 신혼부부 임차보증금 이자지원",
    source: "서울특별시 사업 안내 · 은행연합회 코픽스 공시",
    url: "https://news.seoul.go.kr/citybuild/archives/508747",
    basisDate: "2026-12-26",
    validFrom: null,
    validTo: null,
    note: "소득 1.3억·보증금 7억 이하, 보증금 90%·최대 3억. 소득 구간별 지원금리와 최저 본인부담 연 1.0%",
  },
  {
    id: "bank-range",
    product: "은행 전세대출 평균금리·HF 보증한도",
    source: "한국은행 2026년 10월 금융기관 가중평균금리(2026-11-25 발표) · 한국주택금융공사 일반전세자금보증",
    url: "https://hf.go.kr/ko/sub07/sub07.do?menu=%ED%86%B5%ED%95%A9%EA%B2%80%EC%83%89&qt=%EC%A0%84%EC%84%B8%EB%8C%80%EC%B6%9C",
    basisDate: "2026-10",
    validFrom: null,
    validTo: null,
    note: "예시 연 4.63%는 전세자금대출 신규취급액 평균. HF 보증한도 4억원(무주택), 실제 대출액은 소득·부채 심사에 따라 다름. 결론으로 뽑지 않음",
  },
];

/** 서울 / 경기·인천 / 그 외. 버팀목 한도는 앞의 둘이 같은 수도권 기준이다 */
export type JeonseRegion = "seoul" | "capital" | "local";
export type JeonseGuaranteeType = "HUG" | "HF" | "unknown";
export type JeonseProductId =
  | "general"
  | "newlywed"
  | "youth"
  | "newborn"
  | "seoul"
  | "bank";

export interface JeonsePreferentialInput {
  /** 부동산 전자계약 0.1%p (2026-12-31 접수까지만 적용) */
  electronicContract?: boolean;
  /** 기초생활수급권자·차상위계층 (연소득 4,000만 이하) 택1 1.0%p */
  basicLivingOrNearPoor?: boolean;
  /** 한부모가구 (연소득 5,000만 이하) 택1 1.0%p */
  singleParent?: boolean;
  /** 장애인·노인부양·다문화·고령자가구 택1 0.2%p */
  vulnerableHousehold?: boolean;
  /** 주거안정 월세대출 성실납부자 추가 0.2%p (일반·청년) */
  wolseStablePayer?: boolean;
  /**
   * 산정 대출금액의 30% 이하로 신청 추가 0.2%p.
   * 켜면 대출액 자체가 산정금액의 30%로 줄어든다(우대만 받고
   * 한도를 다 받는 게 아니다).
   */
  applyAtMost30Percent?: boolean;
  /** 청년만: 중소기업 취업·창업 청년 추가 0.3%p (연령 연장 최대 만 39세) */
  youthSmeWorker?: boolean;
  /** 신생아만: 접수일 기준 2년 내 추가 출산 자녀 수 (1명당 0.2%p) */
  newbornAdditionalChildren?: number | null;
  /**
   * 신생아만: 출생 후 2년 초과 미성년 자녀 수.
   * 1명당 0.1%p, 3자녀 이상이면 셋째부터 0.2%p.
   */
  newbornOlderMinorChildren?: number | null;
}

export interface JeonseCalcInput {
  /** 대출 접수 예정일 (YYYY-MM-DD). 날짜로 바뀌는 규칙은 이 날짜로 판정 */
  applicationDate: string | null;
  /** 전세 보증금(만원) */
  depositMan: number | null;
  /** 보유 현금(만원) */
  cashMan: number | null;
  /** 신청인 본인 연소득(만원) */
  applicantIncomeMan: number | null;
  /** 배우자 연소득(만원). 없으면 0 */
  spouseIncomeMan: number | null;
  /** 혼인신고일 (YYYY-MM-DD). 미혼이면 null, 기혼인데 모르면 undefined */
  marriageDate: string | null | undefined;
  /**
   * 혼인신고일을 모를 때 쓰는 혼인기간(년). 7년째는 날짜에 따라 갈려
   * 확인 필요로 둔다. 신고일이 있으면 쓰지 않는다.
   */
  marriageYears?: number;
  /** 3개월 이내 결혼 예정 여부 (미혼일 때만 받는다) */
  marriagePlannedWithin3Months?: boolean;
  /** 신청인 만 나이 */
  ageYears: number | null;
  /** 세대원 전원 무주택 여부. 답하지 않았으면 null */
  homeless: boolean | null;
  region: JeonseRegion;
  /** 보증 종류. 모르면 "unknown" — 한도·필요 현금 범위를 같이 보여준다 */
  guaranteeType: JeonseGuaranteeType;
  /** 전용면적(㎡) */
  exclusiveAreaM2: number | null;
  /** 자녀 수 (다자녀 우대는 3명 이상으로 본다) */
  childrenCount: number | null;
  /**
   * 가장 최근 출생아 출생일 (YYYY-MM-DD, 입양 포함). 없으면 null.
   * 접수일 기준 2년 이내인지 판정한다. 임신 중은 대상이 아니다.
   */
  newbornBirthDate: string | null;
  /** 순자산(만원, 부부합산). 미입력이면 null — 자격을 확정하지 않는다 */
  netAssetsMan?: number | null;
  /**
   * 만 25세 미만 단독세대주 여부: true=예, false=아니요, null=모름.
   * 예이면 한도 1.2억원·전용 60㎡가 적용된다. 배우자·자녀가 있으면
   * 예로 선택할 수 없다.
   */
  youthSingleHousehold?: boolean | null;
  /** 병역 복무기간(개월). 중소기업 청년 만 35~39세 연령 연장에 필요 */
  militaryServiceMonths?: number | null;
  preferential?: JeonsePreferentialInput;
}

export interface JeonseProductResult {
  id: JeonseProductId;
  name: string;
  /**
   * 가능 여부. 확인이 남은 정책상품과 은행은 eligible=false,
   * needsCheck=true로 둔다(확정하지 않는다). 은행은 항상 needsCheck다.
   */
  eligible: boolean;
  needsCheck: boolean;
  /** 탈락 사유 (eligible=false인 이유 전부) */
  failReasons: string[];
  /** 확인 필요 항목 */
  checkReasons: string[];
  /** 결과에 붙는 주의 문구 */
  warnings: string[];
  /** 적용된 소득 상한(만원). 은행은 null */
  incomeCapMan: number | null;
  /** 보증금 상한(만원) */
  depositCapMan: number | null;
  /** 호당 한도 상한(만원). 보증 종류를 모르면 보수적인 쪽(HF) */
  loanCapMan: number;
  /** 호당 한도 범위 [최소, 최대](만원). 보증 종류를 알면 같은 값 */
  loanCapRangeMan: [number, number];
  /** 보증금 대비 대출 비율 */
  loanRatio: number;
  /**
   * 대출액(만원) = min(보증금×비율, 호당 상한). 30% 신청 시 그 30%.
   * 보증 종류를 모르면 보수적인 쪽(HF) 금액이고, 범위는 loanRangeMan.
   * 자격이 안 돼도 "됐으면 얼마"를 보여주려고 항상 계산한다.
   */
  loanMan: number;
  /** 대출액 범위 [최소, 최대](만원) */
  loanRangeMan: [number, number];
  /** 금리표 기본금리(연 %). 은행은 예시값 4.63 */
  baseRatePct: number;
  /** 지방 인하(연 %p). 수도권·은행은 0. 기본금리에서 빼므로 우대 상한 밖 */
  localDiscountPct: number;
  /** 우대 합계(연 %p, 상한 적용 후). 은행은 0 */
  preferentialDiscountPct: number;
  /** 우대 내역 설명 줄들 */
  preferentialLines: string[];
  /** 최종금리(연 %, 하한 1.0% 적용). 은행은 예시값 */
  finalRatePct: number;
  /** 매달 이자(원, 만기일시상환 대출액×최종금리÷12) */
  monthlyInterestWon: number;
  /** 매달 이자 범위 [최소, 최대](원) */
  monthlyInterestRangeWon: [number, number];
  /** 필요한 현금(만원) = 보증금 − 대출액. 중개보수·보증료 제외 */
  requiredCashMan: number;
  /** 필요한 현금 범위 [최소, 최대](만원) */
  requiredCashRangeMan: [number, number];
  /** 보유 현금으로 부족한 금액(만원). 충분하면 0 */
  cashShortfallMan: number;
  /** 이 상품 규칙의 출처·기준일·유효기간 */
  sourceInfo: JeonseRuleSource;
}

export type JeonseCalcStatus =
  | "confirmed"
  | "needsCheck"
  | "ineligible"
  | "inputError";

export interface JeonseCalcResult {
  asOf: string;
  status: JeonseCalcStatus;
  combinedIncomeMan: number;
  /** 입력값 검증 문제. 비어 있지 않으면 계산하지 않고 결론도 없다 */
  inputIssues: string[];
  products: JeonseProductResult[];
  /**
   * 결론 하나: 보유 현금으로 가능한 상품 중 금리가 가장 낮은 정책상품.
   * 은행은 결론이 되지 않는다. 없으면 null.
   * 선택 규칙은 evaluateJeonseCalc 주석 참조.
   */
  conclusion: JeonseProductResult | null;
  conclusionReason: string;
  /**
   * status가 needsCheck일 때 확인이 끝나면 결론이 될 수 있는 후보.
   * conclusion은 확정 전까지 null로 둔다.
   */
  pendingConclusion: JeonseProductResult | null;
  /** pendingConclusion을 확정하기 전에 확인할 항목 */
  pendingCheckReasons: string[];
  /**
   * 현금이 조금 모자라지만 결론보다 금리가 낮은 정책상품.
   * 현금 부족액(extraCashMan)과 함께 보여준다. 없으면 null.
   */
  cheaperAlternative: {
    product: JeonseProductResult;
    extraCashMan: number;
  } | null;
  /**
   * confirmed 결론보다 금리가 낮지만 확인이 남은 정책상품.
   * 확인이 끝나면 더 낮은 금리가 가능할 수 있어 같이 보여준다.
   */
  pendingCheaperAlternative: JeonseProductResult | null;
  /** 신청 전에 공통으로 확인할 사항 */
  commonChecks: string[];
}

export const JEONSE_COMMON_CHECKS: string[] = [
  "계약금을 보증금의 5% 이상 지급했는지 확인이 필요합니다",
  "잔금일과 전입일 중 빠른 날부터 3개월 안에 신청해야 합니다",
  "세대원의 기존 전세·주택담보대출이 있는지 확인이 필요합니다",
  "임대차계약서에 신청인 이름이 있는지 확인이 필요합니다",
];

// ---------------------------------------------------------------------------
// 상품 규칙 데이터 테이블 (출처: JEONSE_RULE_SOURCES, 기준일 2026-12-25)
// ---------------------------------------------------------------------------

// 순자산 상한은 사실 레지스트리 값을 접수일로 골라 쓴다. 유효기간이
// 지난 뒤의 상한은 아직 모르므로 마지막 값을 쓰고 확인 필요로 둔다.
const NET_ASSET_FACT_IDS = [
  "fact:beotimmok.net-asset-cap",
  "fact:beotimmok.net-asset-cap-2027",
] as const;

/** 접수일에 맞는 버팀목 순자산 상한 사실 id. */
export function netAssetCapFactId(
  date: string = todayInKorea(),
): (typeof NET_ASSET_FACT_IDS)[number] {
  return (
    NET_ASSET_FACT_IDS.find(
      (id) => date <= ((FACTS[id] as Fact).validUntil ?? "9999-12-31"),
    ) ?? NET_ASSET_FACT_IDS[NET_ASSET_FACT_IDS.length - 1]
  );
}
const RULES_UNCONFIRMED_FROM_DATE = "2028-01-01";
const LOCAL_DISCOUNT_PCT = 0.2; // 지방 -0.2%p, 기본금리에서 차감 (우대 상한 밖)
const FINAL_RATE_FLOOR_PCT = 1.0; // 우대 후 최종금리 하한
const NEWBORN_PREFERENTIAL_CAP_PCT = 0.5; // 신생아 우대 합계 상한
const GUARANTEE_CAP_HUG_MAN = 25_000; // 수도권 신혼·2자녀 HUG
const GUARANTEE_CAP_HF_MAN = 22_200; // 수도권 신혼·2자녀 HF

interface RateTable {
  /** 소득 구간 상한(만원, 이하 포함). 마지막은 Infinity */
  incomeCapsMan: number[];
  /** 보증금 구간 상한(만원, 이하 포함). 마지막은 Infinity */
  depositCapsMan: number[];
  /** rates[소득구간][보증금구간] 연 % */
  rates: number[][];
}

// 일반 버팀목 (KB 상품안내 2026.10.19 고시 기준, 12칸 일치 확인)
const GENERAL_RATE_TABLE: RateTable = {
  incomeCapsMan: [2_000, 4_000, 6_000, 7_500],
  depositCapsMan: [5_000, 10_000, Infinity],
  rates: [
    [2.5, 2.6, 2.7],
    [2.7, 2.8, 2.9],
    [3.0, 3.1, 3.2],
    [3.3, 3.4, 3.5],
  ],
};

// 신혼부부 전용 (KB 상품안내 2026.10.19 고시 기준, 16칸 일치 확인)
const NEWLYWED_RATE_TABLE: RateTable = {
  incomeCapsMan: [2_000, 4_000, 6_000, 7_500],
  depositCapsMan: [5_000, 10_000, 15_000, Infinity],
  rates: [
    [1.9, 2.0, 2.1, 2.2],
    [2.2, 2.3, 2.4, 2.5],
    [2.6, 2.7, 2.8, 2.9],
    [3.0, 3.1, 3.2, 3.3],
  ],
};

// 청년 전용 (KB 상품안내 기준, 4칸 일치 확인. 보증금 구간 없음)
const YOUTH_RATE_TABLE: RateTable = {
  incomeCapsMan: [2_000, 4_000, 6_000, 7_500],
  depositCapsMan: [Infinity],
  rates: [[2.2], [2.5], [2.9], [3.3]],
};

// 신생아 특례 (KB 상품안내 2026.11.26 고시 기준, 36칸 일치 확인)
const NEWBORN_RATE_TABLE: RateTable = {
  incomeCapsMan: [
    2_000, 4_000, 6_000, 7_500, 10_000, 13_000, 15_000, 17_000, 20_000,
  ],
  depositCapsMan: [5_000, 10_000, 15_000, Infinity],
  rates: [
    [1.3, 1.4, 1.5, 1.6],
    [1.6, 1.7, 1.8, 1.9],
    [1.9, 2.0, 2.1, 2.2],
    [2.2, 2.3, 2.4, 2.5],
    [2.55, 2.65, 2.75, 2.85],
    [2.9, 3.0, 3.1, 3.2],
    [3.25, 3.35, 3.45, 3.55],
    [3.6, 3.7, 3.8, 3.9],
    [4.0, 4.1, 4.2, 4.3],
  ],
};

// 은행 예시 4.63%는 한국은행 2026년 10월 금융기관 가중평균금리의
// 전세자금대출 신규취급액 평균(2026-11-25 발표). HF 보증한도는
// 4억원(무주택)이고 실제 대출액은 소득·부채 심사에 따라 다르다.
export const JEONSE_BANK = {
  exampleRatePct: 4.63,
  loanRatio: 0.8,
  loanCapMan: 40_000,
  depositCapCapitalMan: 70_000,
  depositCapLocalMan: 50_000,
};

/** 수도권에서 주택이 있으면 보증이 줄어 은행 전세대출을 2억 수준으로 본다 */
export const BANK_HOMEOWNER_LOAN_CAP_MAN = 20_000;

// 서울시 신혼 이자지원: 부부합산 소득 구간별 지원금리(연 %p)
const SEOUL_SUPPORT_TABLE: [capMan: number, pct: number][] = [
  [3_000, 3.0],
  [6_000, 2.5],
  [9_000, 2.0],
  [11_000, 1.5],
  [13_000, 1.0],
];
const SEOUL_COFIX_PCT = FACTS["fact:seoul-newlywed-interest.cofix"].value;
const SEOUL_SPREAD_PCT = FACTS["fact:seoul-newlywed-interest.spread"].value;

export const SEOUL_INTEREST = {
  depositCapMan: FACTS["fact:seoul-newlywed-interest.deposit-cap"].value,
  loanCapMan: FACTS["fact:seoul-newlywed-interest.loan-cap"].value,
  loanRatio: FACTS["fact:seoul-newlywed-interest.loan-ratio"].value / 100,
  incomeCapMan: FACTS["fact:seoul-newlywed-interest.income-cap.combined"].value,
  /** 지원 전 대출금리(연 %): 코픽스 + 가산금리 */
  baseRatePct: roundRate(SEOUL_COFIX_PCT + SEOUL_SPREAD_PCT),
  minRatePct: FACTS["fact:seoul-newlywed-interest.min-rate"].value,
  /** 지원이 가장 적은 구간의 본인부담(연 %) */
  maxRatePct: roundRate(
    SEOUL_COFIX_PCT +
      SEOUL_SPREAD_PCT -
      SEOUL_SUPPORT_TABLE[SEOUL_SUPPORT_TABLE.length - 1][1],
  ),
};

/** 서울시 지원금리. 추가 지원은 자녀와 예비신혼 중 큰 쪽 하나만 붙는다. */
export function seoulInterestSupport(
  combinedIncomeMan: number,
  childrenCount: number,
  planned: boolean,
): { incomePct: number; extraPct: number; extraLabel: string; ratePct: number } {
  const incomePct =
    SEOUL_SUPPORT_TABLE.find(([capMan]) => combinedIncomeMan <= capMan)?.[1] ?? 0;
  const childPct = Math.min(3, childrenCount) * 0.5;
  const plannedPct = planned ? 0.2 : 0;
  const extraPct = Math.max(childPct, plannedPct);
  return {
    incomePct,
    extraPct,
    extraLabel: childPct >= plannedPct ? `자녀 ${childrenCount}명` : "예비신혼부부",
    ratePct: roundRate(
      Math.max(
        SEOUL_INTEREST.minRatePct,
        SEOUL_INTEREST.baseRatePct - incomePct - extraPct,
      ),
    ),
  };
}

const MARRIAGE_DATE_CHECK =
  "혼인 7년째입니다. 혼인신고일을 넣으면 7년 이내인지 정해집니다";

/** 신혼 소득 상한과, 합산이 넘어도 되는 신청인 소득 예외. */
export const NEWLYWED_INCOME_CAP_MAN = 7_500;
export const NEWLYWED_APPLICANT_INCOME_CAP_MAN = 5_000;
const NEWLYWED_EXCEPTION_RATE_PCT = 0.3;

/** 일반·청년 소득 상한: 신혼 7,500만, 2자녀 이상 6,000만, 그 외 5,000만. */
export function policyIncomeCapMan(
  newlywed: boolean,
  childrenCount: number,
): number {
  if (newlywed) return NEWLYWED_INCOME_CAP_MAN;
  return childrenCount >= 2 ? 6_000 : 5_000;
}

export interface JeonsePolicyTerms {
  depositCapMan: number;
  /** 호당 한도(만원). 수도권 신혼·2자녀는 HUG 보증 기준 */
  loanCapMan: number;
  /** HF 보증일 때 한도(만원) */
  loanCapHfMan: number;
  loanRatio: number;
}

/** 상품별 보증금 상한·한도·비율. relaxed는 신혼 또는 2자녀 이상. */
export function jeonsePolicyTerms(
  id: "general" | "newlywed" | "youth" | "newborn",
  capital: boolean,
  relaxed: boolean,
): JeonsePolicyTerms {
  const same = (depositCapMan: number, loanCapMan: number, loanRatio: number) => ({
    depositCapMan,
    loanCapMan,
    loanCapHfMan: loanCapMan,
    loanRatio,
  });
  if (id === "youth") return same(30_000, 15_000, 0.8);
  if (id === "newborn") return same(capital ? 50_000 : 40_000, 24_000, 0.8);
  if (id === "general" && !relaxed)
    return capital ? same(30_000, 12_000, 0.7) : same(20_000, 8_000, 0.7);
  return capital
    ? {
        depositCapMan: 40_000,
        loanCapMan: GUARANTEE_CAP_HUG_MAN,
        loanCapHfMan: GUARANTEE_CAP_HF_MAN,
        loanRatio: 0.8,
      }
    : same(30_000, 16_000, 0.8);
}

/** 우대를 빼기 전 금리(연 %). 신혼 소득 예외 가산과 지방 인하를 반영한다. */
export function jeonsePolicyRatePct(
  id: "general" | "newlywed" | "youth",
  capital: boolean,
  combinedIncomeMan: number,
  depositMan: number,
): number {
  const table = {
    general: GENERAL_RATE_TABLE,
    newlywed: NEWLYWED_RATE_TABLE,
    youth: YOUTH_RATE_TABLE,
  }[id];
  return roundRate(
    lookupRate(table, combinedIncomeMan, depositMan) +
      (id === "newlywed" && combinedIncomeMan > NEWLYWED_INCOME_CAP_MAN
        ? NEWLYWED_EXCEPTION_RATE_PCT
        : 0) -
      (capital ? 0 : LOCAL_DISCOUNT_PCT),
  );
}

/** 입력 검증을 통과한 뒤 내부 계산에서 쓰는 형태. 빈칸(null)은 없다. */
type ValidJeonseCalcInput = Omit<
  JeonseCalcInput,
  | "applicationDate"
  | "depositMan"
  | "cashMan"
  | "applicantIncomeMan"
  | "spouseIncomeMan"
  | "ageYears"
  | "exclusiveAreaM2"
  | "childrenCount"
  | "preferential"
> & {
  applicationDate: string;
  depositMan: number;
  cashMan: number;
  applicantIncomeMan: number;
  spouseIncomeMan: number;
  ageYears: number;
  exclusiveAreaM2: number;
  childrenCount: number;
  preferential?: JeonsePreferentialInput & {
    newbornAdditionalChildren?: number;
    newbornOlderMinorChildren?: number;
  };
};

// ---------------------------------------------------------------------------
// 내부 도우미
// ---------------------------------------------------------------------------

/**
 * 금액 표시(만원 단위 입력). 억으로 딱 떨어지면 "3억원",
 * 아니면 "3억 4,501만원"으로 표시한다.
 */
export function formatManWon(man: number): string {
  const rounded = Math.round(man);
  if (rounded >= 10_000) {
    const eok = Math.floor(rounded / 10_000);
    const rest = rounded % 10_000;
    if (rest === 0) return `${eok}억원`;
    return `${eok}억 ${rest.toLocaleString("ko-KR")}만원`;
  }
  return `${rounded.toLocaleString("ko-KR")}만원`;
}

function fmtMan(man: number): string {
  return formatManWon(man);
}

/** YYYY-MM-DD가 실제 달력 날짜인지 확인하고 UTC 밀리초로 바꾼다. */
function parseDateMs(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const date = new Date(ms);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  return ms;
}

/** 오늘 날짜(한국 시간, YYYY-MM-DD). 기본 접수일과 과거 날짜 판정에 쓴다. */
export function todayInKorea(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** 날짜에 연수를 더한다 (2월 29일은 평년 2월 28일로 맞춘다). */
function addYearsMs(ms: number, years: number): number {
  const date = new Date(ms);
  const year = date.getUTCFullYear() + years;
  const month = date.getUTCMonth();
  let day = date.getUTCDate();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  if (day > lastDay) day = lastDay;
  return Date.UTC(year, month, day);
}

/** 구간 상한 배열에서 값 이하인 첫 구간 index. 전부 초과면 마지막 구간. */
function bracketIndex(caps: number[], value: number): number {
  for (let i = 0; i < caps.length; i++) {
    if (value <= caps[i]) return i;
  }
  return caps.length - 1;
}

function lookupRate(
  table: RateTable,
  combinedIncomeMan: number,
  depositMan: number,
): number {
  const i = bracketIndex(table.incomeCapsMan, combinedIncomeMan);
  const j = bracketIndex(table.depositCapsMan, depositMan);
  return table.rates[i][j];
}

/** 부동소수 오차 정리: 금리는 소수 2자리까지만 쓴다. */
function roundRate(pct: number): number {
  return Math.round(pct * 100) / 100;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * 입력값 검증. 빈칸(null)·NaN·음수·보증금 0 등이면 계산하지 않고
 * "입력이 필요해요" 사유를 모은다. 순자산 빈칸만 "몰라요"와 같게
 * 처리해 확인 필요로 넘긴다. 사용자가 직접 넣은 0은 0으로 본다.
 */
function validateInput(input: JeonseCalcInput, today: string): string[] {
  const issues: string[] = [];
  const applicationMs = parseDateMs(input.applicationDate);
  if (input.applicationDate === null || input.applicationDate === undefined)
    issues.push("입력이 필요해요: 접수 예정일");
  else if (applicationMs === null)
    issues.push("접수 예정일 형식이 올바르지 않아요 (YYYY-MM-DD)");
  else if (input.applicationDate < today)
    issues.push("접수 예정일이 과거예요. 오늘 이후 날짜 입력이 필요해요");

  const requiredNumber = (
    value: number | null | undefined,
    label: string,
    check: (v: number) => boolean,
    invalidMessage: string,
  ): void => {
    if (value === null || value === undefined)
      issues.push(`입력이 필요해요: ${label}`);
    else if (!isFiniteNumber(value) || !check(value))
      issues.push(invalidMessage);
  };
  requiredNumber(
    input.depositMan,
    "들어가려는 집 전세보증금",
    (v) => v > 0,
    "들어가려는 집 전세보증금은 0보다 큰 금액이어야 해요",
  );
  requiredNumber(
    input.cashMan,
    "보유 현금",
    (v) => v >= 0,
    "보유 현금은 0 이상이어야 해요",
  );
  requiredNumber(
    input.applicantIncomeMan,
    "신청인 연소득",
    (v) => v >= 0,
    "신청인 연소득은 0 이상이어야 해요",
  );
  requiredNumber(
    input.spouseIncomeMan,
    "배우자 연소득",
    (v) => v >= 0,
    "배우자 연소득은 0 이상이어야 해요",
  );
  requiredNumber(
    input.ageYears,
    "나이",
    (v) => Number.isInteger(v) && v >= 0,
    "나이는 0 이상의 정수여야 해요",
  );
  requiredNumber(
    input.exclusiveAreaM2,
    "전용면적",
    (v) => v > 0,
    "전용면적은 0보다 커야 해요",
  );
  requiredNumber(
    input.childrenCount,
    "자녀 수",
    (v) => Number.isInteger(v) && v >= 0,
    "자녀 수는 0 이상의 정수여야 해요",
  );
  if (
    input.netAssetsMan !== null &&
    input.netAssetsMan !== undefined &&
    (!isFiniteNumber(input.netAssetsMan) || input.netAssetsMan < 0)
  )
    issues.push("순자산은 0 이상이어야 해요 (모르면 빈칸으로 두면 돼요)");
  if (
    input.militaryServiceMonths !== null &&
    input.militaryServiceMonths !== undefined &&
    (!isFiniteNumber(input.militaryServiceMonths) ||
      input.militaryServiceMonths < 0)
  )
    issues.push("병역 복무기간은 0개월 이상이어야 해요");
  if (!["seoul", "capital", "local"].includes(input.region))
    issues.push("지역 값이 올바르지 않아요");
  if (
    input.guaranteeType !== "HUG" &&
    input.guaranteeType !== "HF" &&
    input.guaranteeType !== "unknown"
  )
    issues.push("보증 종류 값이 올바르지 않아요");
  if (input.homeless === null || input.homeless === undefined)
    issues.push("입력이 필요해요: 무주택 여부");
  else if (typeof input.homeless !== "boolean")
    issues.push("무주택 여부 값이 올바르지 않아요");
  if (
    input.youthSingleHousehold !== null &&
    input.youthSingleHousehold !== undefined &&
    typeof input.youthSingleHousehold !== "boolean"
  )
    issues.push("단독세대주 여부 값이 올바르지 않아요");

  const marriageMs = parseDateMs(input.marriageDate);
  if (input.marriageDate === undefined) {
    if (!isFiniteNumber(input.marriageYears) || input.marriageYears < 0)
      issues.push("입력이 필요해요: 혼인신고일");
  } else if (input.marriageDate !== null && marriageMs === null)
    issues.push("혼인신고일 형식이 올바르지 않아요 (YYYY-MM-DD)");
  if (
    marriageMs !== null &&
    applicationMs !== null &&
    marriageMs > applicationMs
  )
    issues.push("혼인신고일이 접수 예정일보다 뒤예요");
  if (input.marriagePlannedWithin3Months === true && input.marriageDate !== null)
    issues.push("결혼 예정은 미혼일 때만 선택할 수 있어요");

  const birthMs =
    input.newbornBirthDate === null
      ? null
      : parseDateMs(input.newbornBirthDate);
  if (input.newbornBirthDate !== null && birthMs === null)
    issues.push("출생일 형식이 올바르지 않아요 (YYYY-MM-DD)");
  if (
    input.newbornBirthDate !== null &&
    isFiniteNumber(input.childrenCount) &&
    input.childrenCount === 0
  )
    issues.push("출생일이 있는데 자녀 수가 0명이에요");

  if (
    input.youthSingleHousehold === true &&
    (input.marriageDate !== null ||
      input.marriagePlannedWithin3Months === true ||
      (isFiniteNumber(input.childrenCount) && input.childrenCount > 0))
  )
    issues.push("배우자나 자녀가 있으면 단독세대주로 선택할 수 없어요");

  const pref = input.preferential ?? {};
  for (const [key, label] of [
    ["newbornAdditionalChildren", "추가 출산 자녀 수"],
    ["newbornOlderMinorChildren", "2년 초과 미성년 자녀 수"],
  ] as const) {
    const value = pref[key];
    if (value === null)
      issues.push(`입력이 필요해요: ${label}`);
    else if (
      value !== undefined &&
      (!isFiniteNumber(value) || !Number.isInteger(value) || value < 0)
    )
      issues.push(`${label}는 0 이상의 정수여야 해요`);
  }
  // 신생아 우대 자녀 수 합계 검증: 신생아 1명 + 추가 출산 + 기존
  // 미성년이 전체 자녀 수보다 많으면 입력 오류다. 전체 자녀가
  // 1명뿐이면 추가 출산 우대는 있을 수 없다. 가장 최근 아이가 접수일
  // 기준 2년을 넘었으면 신생아가 아니므로 이 검증을 하지 않는다.
  if (
    birthMs !== null &&
    applicationMs !== null &&
    addYearsMs(birthMs, 2) >= applicationMs &&
    isFiniteNumber(input.childrenCount) &&
    isFiniteNumber(pref.newbornAdditionalChildren ?? 0) &&
    isFiniteNumber(pref.newbornOlderMinorChildren ?? 0)
  ) {
    const additional = pref.newbornAdditionalChildren ?? 0;
    const older = pref.newbornOlderMinorChildren ?? 0;
    if (1 + additional + older > input.childrenCount)
      issues.push(
        "신생아 우대 자녀 수가 전체 자녀 수와 맞지 않아요. 신생아 1명, 추가 출산, 기존 미성년 자녀 합계 확인이 필요해요",
      );
  }
  return issues;
}

interface CalcContext {
  applicationMs: number;
  /** 전자계약 우대를 적용할 수 있는 접수일인지 */
  electronicContractEligible: boolean;
  netAssetCapMan: number;
  isNewlywed: boolean;
  /** 혼인 7년째라 신고일을 알아야 신혼 여부가 갈리는지 */
  marriageDateUnclear: boolean;
  /** 2028-01-01 이후 접수라 그때 기준이 아직 확인 전인지 */
  rulesUnconfirmed: boolean;
}

/** 규칙 유효기간(validFrom/validTo) 안에 접수일이 드는지 본다. */
function ruleAppliesOn(rule: JeonseRuleSource, date: string): boolean {
  if (rule.validFrom !== null && date < rule.validFrom) return false;
  if (rule.validTo !== null && date > rule.validTo) return false;
  return true;
}

function buildContext(input: ValidJeonseCalcInput): CalcContext {
  const applicationMs = parseDateMs(input.applicationDate) as number;
  const marriageMs = parseDateMs(input.marriageDate);
  const marriageYears =
    input.marriageDate === undefined ? input.marriageYears : undefined;
  const isNewlywed =
    (input.marriagePlannedWithin3Months === true &&
      input.marriageDate === null) ||
    (marriageMs !== null && addYearsMs(marriageMs, 7) >= applicationMs) ||
    (marriageYears !== undefined && marriageYears <= 7);
  const electronicRule = ruleSource("electronic-contract");
  return {
    applicationMs,
    electronicContractEligible: ruleAppliesOn(
      electronicRule,
      input.applicationDate,
    ),
    netAssetCapMan: FACTS[netAssetCapFactId(input.applicationDate)].value,
    isNewlywed,
    marriageDateUnclear: marriageYears === 7,
    rulesUnconfirmed: input.applicationDate >= RULES_UNCONFIRMED_FROM_DATE,
  };
}

interface PreferentialOutcome {
  discountPct: number;
  lines: string[];
}

/**
 * 자녀 수 우대(택1 항목). 다자녀는 3명 이상으로 본다
 * (표가 다자녀/2자녀/1자녀를 구분하므로).
 */
function childrenDiscount(childrenCount: number): {
  pct: number;
  label: string;
  capPct: number;
} | null {
  if (childrenCount >= 3)
    return { pct: 0.7, label: `다자녀가구(${childrenCount}명)`, capPct: 0.7 };
  if (childrenCount === 2)
    return { pct: 0.5, label: "2자녀가구", capPct: 0.5 };
  if (childrenCount === 1)
    return { pct: 0.3, label: "1자녀가구", capPct: 0.5 };
  return null;
}

/** 전자계약 우대 한 줄. 접수일이 지나면 적용하지 않는다고 명시한다. */
function electronicContractLine(
  input: ValidJeonseCalcInput,
  ctx: CalcContext,
): { pct: number; line: string } | null {
  if (!input.preferential?.electronicContract) return null;
  if (!ctx.electronicContractEligible)
    return {
      pct: 0,
      line: "부동산 전자계약 우대는 2026-12-31 접수까지만 — 적용 안 됨",
    };
  return { pct: 0.1, line: "부동산 전자계약 -0.1%p" };
}

/**
 * 일반·청년 우대: 택1(기초/차상위·한부모·취약가구·자녀) 중 가장 큰
 * 하나만 + 추가우대 합산, 전체 상한 0.5%p(기초·한부모 택1이면 1.0%p,
 * 다자녀 택1이면 0.7%p).
 */
function generalYouthPreferential(
  input: ValidJeonseCalcInput,
  ctx: CalcContext,
  combinedIncomeMan: number,
  isYouth: boolean,
): PreferentialOutcome {
  const pref = input.preferential ?? {};
  const lines: string[] = [];

  const pickOne: { pct: number; label: string; capPct: number }[] = [];
  if (pref.basicLivingOrNearPoor) {
    if (combinedIncomeMan <= 4_000)
      pickOne.push({
        pct: 1.0,
        label: "기초생활수급권자·차상위계층",
        capPct: 1.0,
      });
    else
      lines.push("기초·차상위 우대는 연소득 4,000만원 이하만 — 적용 안 됨");
  }
  if (pref.singleParent) {
    if (combinedIncomeMan <= 5_000)
      pickOne.push({ pct: 1.0, label: "한부모가구", capPct: 1.0 });
    else lines.push("한부모 우대는 연소득 5,000만원 이하만 — 적용 안 됨");
  }
  if (pref.vulnerableHousehold)
    pickOne.push({
      pct: 0.2,
      label: "장애인·노인부양·다문화·고령자가구",
      capPct: 0.5,
    });
  const child = childrenDiscount(input.childrenCount);
  if (child) pickOne.push(child);

  pickOne.sort((a, b) => b.pct - a.pct);
  const chosen = pickOne[0] ?? null;
  let total = 0;
  let capPct = 0.5;
  if (chosen) {
    total += chosen.pct;
    capPct = chosen.capPct;
    lines.push(`택1 우대: ${chosen.label} -${chosen.pct.toFixed(1)}%p`);
    for (const rest of pickOne.slice(1))
      lines.push(
        `택1이라 ${rest.label}(-${rest.pct.toFixed(1)}%p)는 중복 적용 안 됨`,
      );
  }

  const extras: { pct: number; label: string }[] = [];
  if (pref.wolseStablePayer)
    extras.push({ pct: 0.2, label: "주거안정 월세대출 성실납부자" });
  const electronic = electronicContractLine(input, ctx);
  if (electronic && electronic.pct > 0)
    extras.push({ pct: electronic.pct, label: "부동산 전자계약" });
  else if (electronic) lines.push(electronic.line);
  if (pref.applyAtMost30Percent)
    extras.push({ pct: 0.2, label: "산정금액 30% 이하 신청" });
  if (isYouth && input.youthSingleHousehold === true && input.ageYears < 25)
    extras.push({ pct: 0.3, label: "만 25세 미만 단독세대주" });
  if (isYouth && pref.youthSmeWorker)
    extras.push({ pct: 0.3, label: "중소기업 취업·창업 청년" });
  for (const extra of extras) {
    total += extra.pct;
    lines.push(`추가 우대: ${extra.label} -${extra.pct.toFixed(1)}%p`);
  }

  if (total > capPct) {
    lines.push(
      `우대 합계 -${roundRate(total).toFixed(2)}%p → 상한 -${capPct.toFixed(1)}%p까지만 적용`,
    );
    total = capPct;
  }
  return { discountPct: roundRate(total), lines };
}

/** 신혼 우대: 자녀 우대 + 추가(전자계약·30% 신청), 상한 0.5(다자녀 0.7). */
function newlywedPreferential(
  input: ValidJeonseCalcInput,
  ctx: CalcContext,
): PreferentialOutcome {
  const pref = input.preferential ?? {};
  const lines: string[] = [];
  let total = 0;
  let capPct = 0.5;
  const child = childrenDiscount(input.childrenCount);
  if (child) {
    total += child.pct;
    capPct = child.capPct;
    lines.push(`자녀 우대: ${child.label} -${child.pct.toFixed(1)}%p`);
  }
  const electronic = electronicContractLine(input, ctx);
  if (electronic) {
    total += electronic.pct;
    lines.push(
      electronic.pct > 0
        ? `추가 우대: ${electronic.line}`
        : electronic.line,
    );
  }
  if (pref.applyAtMost30Percent) {
    total += 0.2;
    lines.push("추가 우대: 산정금액 30% 이하 신청 -0.2%p");
  }
  if (total > capPct) {
    lines.push(
      `우대 합계 -${roundRate(total).toFixed(2)}%p → 상한 -${capPct.toFixed(1)}%p까지만 적용`,
    );
    total = capPct;
  }
  return { discountPct: roundRate(total), lines };
}

/**
 * 신생아 우대: 중복 적용 가능하되 합계 상한 0.5%p, 최종 하한 연 1.0%.
 * 기존 자녀는 1명당 0.1%p, 3자녀 이상이면 셋째부터 0.2%p.
 */
function newbornPreferential(
  input: ValidJeonseCalcInput,
  ctx: CalcContext,
): PreferentialOutcome {
  const pref = input.preferential ?? {};
  const lines: string[] = [];
  let total = 0;
  const electronic = electronicContractLine(input, ctx);
  if (electronic) {
    total += electronic.pct;
    lines.push(electronic.line);
  }
  const additional = pref.newbornAdditionalChildren ?? 0;
  if (additional > 0) {
    total += 0.2 * additional;
    lines.push(
      `2년 내 추가 출산 ${additional}명 -${(0.2 * additional).toFixed(1)}%p`,
    );
  }
  const older = pref.newbornOlderMinorChildren ?? 0;
  if (older > 0) {
    // 1·2째 각 0.1%p, 셋째부터 각 0.2%p
    const olderPct = older <= 2 ? 0.1 * older : 0.2 + 0.2 * (older - 2);
    total += olderPct;
    lines.push(
      `2년 초과 미성년 자녀 ${older}명 -${olderPct.toFixed(1)}%p` +
        (older >= 3 ? " (셋째부터 0.2%p)" : ""),
    );
  }
  if (pref.applyAtMost30Percent) {
    total += 0.2;
    lines.push("산정금액 30% 이하 신청 -0.2%p");
  }
  if (total > NEWBORN_PREFERENTIAL_CAP_PCT) {
    lines.push(
      `우대 합계 -${roundRate(total).toFixed(2)}%p → 상한 -${NEWBORN_PREFERENTIAL_CAP_PCT.toFixed(1)}%p까지만 적용`,
    );
    total = NEWBORN_PREFERENTIAL_CAP_PCT;
  }
  return { discountPct: roundRate(total), lines };
}

// ---------------------------------------------------------------------------
// 상품별 판정
// ---------------------------------------------------------------------------

interface ProductDraft {
  id: JeonseProductId;
  name: string;
  failReasons: string[];
  checkReasons: string[];
  warnings: string[];
  incomeCapMan: number | null;
  depositCapMan: number | null;
  /** 호당 한도 범위 [최소, 최대]. 보증 종류를 알면 같은 값 */
  loanCapRangeMan: [number, number];
  loanRatio: number;
  baseRatePct: number;
  preferential: PreferentialOutcome;
  isPolicy: boolean;
  sourceInfo: JeonseRuleSource;
}

function ruleSource(id: string): JeonseRuleSource {
  return JEONSE_RULE_SOURCES.find((rule) => rule.id === id) as JeonseRuleSource;
}

/**
 * 수도권 신혼·2자녀 한도 범위. HUG 2.5억원, HF 2억 2,200만원,
 * 모르면 [2.22억, 2.5억] 범위. 비수도권은 1.6억원 고정.
 */
function guaranteeCapRange(
  input: ValidJeonseCalcInput,
  terms: JeonsePolicyTerms,
): [number, number] {
  if (input.guaranteeType === "HUG") return [terms.loanCapMan, terms.loanCapMan];
  if (input.guaranteeType === "HF")
    return [terms.loanCapHfMan, terms.loanCapHfMan];
  return [terms.loanCapHfMan, terms.loanCapMan];
}

function finalize(
  input: ValidJeonseCalcInput,
  draft: ProductDraft,
): JeonseProductResult {
  const capital = input.region !== "local";
  // 지방 -0.2%p는 기본금리에서 빼는 것이라 우대 상한 밖이다.
  const localDiscountPct = draft.isPolicy && !capital ? LOCAL_DISCOUNT_PCT : 0;

  const loanForCap = (capMan: number): number => {
    let loan = Math.floor(Math.min(input.depositMan * draft.loanRatio, capMan));
    if (
      draft.isPolicy &&
      draft.id !== "seoul" &&
      input.preferential?.applyAtMost30Percent
    )
      loan = Math.floor(loan * 0.3);
    return loan;
  };
  const loanMinMan = loanForCap(draft.loanCapRangeMan[0]);
  const loanMaxMan = loanForCap(draft.loanCapRangeMan[1]);
  const loanMan = loanMinMan; // 보증 종류를 모르면 보수적인 쪽으로 결론 계산

  const rawFinal =
    draft.baseRatePct - localDiscountPct - draft.preferential.discountPct;
  const finalRatePct = draft.isPolicy
    ? roundRate(Math.max(FINAL_RATE_FLOOR_PCT, rawFinal))
    : draft.baseRatePct;

  const monthlyFor = (loan: number): number =>
    Math.round((loan * 10_000 * finalRatePct) / 100 / 12);
  const requiredCashMan = input.depositMan - loanMan;
  return {
    id: draft.id,
    name: draft.name,
    eligible: draft.failReasons.length === 0 && draft.checkReasons.length === 0,
    needsCheck:
      draft.failReasons.length === 0 && draft.checkReasons.length > 0,
    failReasons: draft.failReasons,
    checkReasons: draft.checkReasons,
    warnings: draft.warnings,
    incomeCapMan: draft.incomeCapMan,
    depositCapMan: draft.depositCapMan,
    loanCapMan: draft.loanCapRangeMan[0],
    loanCapRangeMan: draft.loanCapRangeMan,
    loanRatio: draft.loanRatio,
    loanMan,
    loanRangeMan: [loanMinMan, loanMaxMan],
    baseRatePct: roundRate(draft.baseRatePct),
    localDiscountPct,
    preferentialDiscountPct: draft.preferential.discountPct,
    preferentialLines: draft.preferential.lines,
    finalRatePct,
    monthlyInterestWon: monthlyFor(loanMan),
    monthlyInterestRangeWon: [monthlyFor(loanMinMan), monthlyFor(loanMaxMan)],
    requiredCashMan,
    requiredCashRangeMan: [
      input.depositMan - loanMaxMan,
      input.depositMan - loanMinMan,
    ],
    cashShortfallMan: Math.max(0, requiredCashMan - input.cashMan),
    sourceInfo: draft.sourceInfo,
  };
}

/** 정책상품 공통 자격: 무주택·순자산(접수일 기준)·면적·보증금 상한. */
function commonPolicyChecks(
  input: ValidJeonseCalcInput,
  ctx: CalcContext,
  depositCapMan: number,
  areaCapM2: number,
  draft: Pick<ProductDraft, "failReasons" | "checkReasons" | "warnings">,
  options: { localAreaRelaxation?: boolean } = {},
): void {
  if (ctx.rulesUnconfirmed)
    draft.checkReasons.push(
      "접수일이 2028-01-01 이후입니다. 그때 기준은 아직 확인 전입니다",
    );
  if (!input.homeless)
    draft.failReasons.push("세대원 전원 무주택 요건 — 주택 보유 시 불가");
  if (input.ageYears < 19)
    draft.failReasons.push(`만 ${input.ageYears}세 — 성년 세대주 요건 밖`);

  if (input.netAssetsMan === null || input.netAssetsMan === undefined) {
    draft.checkReasons.push(
      `순자산 확인 필요 — 부부합산 ${fmtMan(ctx.netAssetCapMan)} 이하 (${input.applicationDate} 접수 기준)`,
    );
  } else if (input.netAssetsMan > ctx.netAssetCapMan) {
    draft.failReasons.push(
      `순자산 ${fmtMan(input.netAssetsMan)}이 상한 ${fmtMan(ctx.netAssetCapMan)} 초과 (접수일 기준)`,
    );
  }

  if (input.exclusiveAreaM2 > areaCapM2) {
    // 비수도권 85㎡ 초과~100㎡ 이하는 읍·면이면 가능할 수 있어 확인 필요.
    if (
      options.localAreaRelaxation !== false &&
      areaCapM2 === 85 &&
      input.region === "local" &&
      input.exclusiveAreaM2 <= 100
    ) {
      draft.checkReasons.push(
        `전용 ${input.exclusiveAreaM2}㎡ — 비수도권 읍·면이면 100㎡까지 가능할 수 있습니다. 읍·면 여부 확인 필요`,
      );
    } else {
      draft.failReasons.push(
        `전용 ${input.exclusiveAreaM2}㎡가 상한 ${areaCapM2}㎡ 초과`,
      );
    }
  }
  if (input.depositMan > depositCapMan)
    draft.failReasons.push(
      `보증금 ${fmtMan(input.depositMan)}이 상한 ${fmtMan(depositCapMan)} 초과`,
    );
}

function evaluateGeneral(
  input: ValidJeonseCalcInput,
  ctx: CalcContext,
  combinedIncomeMan: number,
): JeonseProductResult {
  const capital = input.region !== "local";
  const twoOrMoreChildren = input.childrenCount >= 2;
  // 신혼·2자녀 이상이면 보증금 상한·한도·비율이 완화된다.
  const relaxed = ctx.isNewlywed || twoOrMoreChildren;

  const incomeCapMan = policyIncomeCapMan(ctx.isNewlywed, input.childrenCount);
  const terms = jeonsePolicyTerms("general", capital, relaxed);
  const { depositCapMan, loanRatio } = terms;
  const loanCapRangeMan = guaranteeCapRange(input, terms);

  const draft: ProductDraft = {
    id: "general",
    name: "일반 버팀목",
    failReasons: [],
    checkReasons: [],
    warnings: [],
    incomeCapMan,
    depositCapMan,
    loanCapRangeMan,
    loanRatio,
    baseRatePct: lookupRate(
      GENERAL_RATE_TABLE,
      combinedIncomeMan,
      input.depositMan,
    ),
    preferential: generalYouthPreferential(input, ctx, combinedIncomeMan, false),
    isPolicy: true,
    sourceInfo: ruleSource("general-newlywed"),
  };
  if (ctx.isNewlywed)
    draft.warnings.push(
      "일반 상품의 '신혼가구' 소득 완화는 혼인신고일 기준 7년 이내로 판정했습니다",
    );
  if (relaxed && capital && input.guaranteeType === "unknown")
    draft.warnings.push(
      "보증 종류를 몰라 한도를 2억 2,200만원(HF)~2억 5,000만원(HUG) 범위로 표시합니다",
    );
  commonPolicyChecks(input, ctx, depositCapMan, 85, draft);
  // 신혼이면 한도와 소득 상한이 함께 달라져 7년째는 먼저 확인한다.
  if (
    ctx.marriageDateUnclear &&
    (!twoOrMoreChildren ||
      combinedIncomeMan > policyIncomeCapMan(false, input.childrenCount))
  )
    draft.checkReasons.push(MARRIAGE_DATE_CHECK);
  if (combinedIncomeMan > incomeCapMan)
    draft.failReasons.push(
      `부부합산 소득 ${fmtMan(combinedIncomeMan)}이 상한 ${fmtMan(incomeCapMan)} 초과`,
    );
  return finalize(input, draft);
}

function evaluateNewlywed(
  input: ValidJeonseCalcInput,
  ctx: CalcContext,
  combinedIncomeMan: number,
): JeonseProductResult {
  const capital = input.region !== "local";
  const terms = jeonsePolicyTerms("newlywed", capital, true);
  const { depositCapMan } = terms;
  const loanCapRangeMan = guaranteeCapRange(input, terms);

  const draft: ProductDraft = {
    id: "newlywed",
    name: "신혼부부 전용 버팀목",
    failReasons: [],
    checkReasons: [],
    warnings: [],
    incomeCapMan: NEWLYWED_INCOME_CAP_MAN,
    depositCapMan,
    loanCapRangeMan,
    loanRatio: 0.8,
    baseRatePct: lookupRate(
      NEWLYWED_RATE_TABLE,
      combinedIncomeMan,
      input.depositMan,
    ),
    preferential: newlywedPreferential(input, ctx),
    isPolicy: true,
    sourceInfo: ruleSource("general-newlywed"),
  };
  if (capital && input.guaranteeType === "unknown")
    draft.warnings.push(
      "보증 종류를 몰라 한도를 2억 2,200만원(HF)~2억 5,000만원(HUG) 범위로 표시합니다",
    );
  commonPolicyChecks(input, ctx, depositCapMan, 85, draft);

  if (ctx.marriageDateUnclear)
    draft.checkReasons.push(MARRIAGE_DATE_CHECK);
  if (!ctx.isNewlywed)
    draft.failReasons.push(
      input.marriageDate === null
        ? "미혼 — 혼인신고일 기준 7년 이내 또는 3개월 이내 결혼 예정만 대상"
        : "혼인신고일 기준 7년이 지났어요 — 7년 이내 요건 초과",
    );

  if (combinedIncomeMan > NEWLYWED_INCOME_CAP_MAN) {
    if (input.applicantIncomeMan <= NEWLYWED_APPLICANT_INCOME_CAP_MAN) {
      // 신혼 소득 예외(신혼 전용에만): 최고 소득구간 금리 +0.3%p.
      // lookupRate가 이미 마지막 구간을 고르므로 0.3만 더한다.
      draft.baseRatePct = roundRate(draft.baseRatePct + NEWLYWED_EXCEPTION_RATE_PCT);
      draft.warnings.push(
        "신혼 소득 예외 적용: 합산 7,500만원 초과여도 신청인 소득 5,000만원 이하라 가능하고, 금리는 최고 소득구간 금리 +0.3%p입니다. 임대차계약서에 신청인 이름이 있는지 확인이 필요합니다",
      );
    } else if (input.spouseIncomeMan <= NEWLYWED_APPLICANT_INCOME_CAP_MAN) {
      // 부부 중 누가 신청하느냐로 갈리는 경우: 자동으로 가능으로
      // 바꾸지 않고 확인 필요로 둔다. 금리는 배우자 신청 기준으로
      // 최고 소득구간 금리 +0.3%p를 예상값으로 보여준다.
      draft.baseRatePct = roundRate(draft.baseRatePct + NEWLYWED_EXCEPTION_RATE_PCT);
      draft.checkReasons.push(
        "배우자가 신청하면 가능할 수 있습니다. 배우자가 임대차계약의 계약자인지 은행 확인이 필요합니다",
      );
    } else {
      draft.failReasons.push(
        `부부합산 소득 ${fmtMan(combinedIncomeMan)}이 상한 7,500만원 초과이고, 신청인·배우자 소득이 모두 5,000만원을 넘어 소득 예외 대상이 아닙니다`,
      );
    }
  }
  return finalize(input, draft);
}

function evaluateYouth(
  input: ValidJeonseCalcInput,
  ctx: CalcContext,
  combinedIncomeMan: number,
): JeonseProductResult {
  const incomeCapMan = policyIncomeCapMan(ctx.isNewlywed, input.childrenCount);
  // 만 25세 미만 단독세대주는 우대 체크와 상관없이 한도·면적이 제한된다.
  // 미혼·자녀 0명인데 단독세대주 여부를 모르면 청년은 확인 필요이고,
  // 한도는 1.2억원~1.5억원 범위로 보여준다.
  const under25Single =
    input.youthSingleHousehold === true && input.ageYears < 25;
  const under25SingleUnknown =
    input.ageYears < 25 &&
    input.marriageDate === null &&
    input.marriagePlannedWithin3Months !== true &&
    input.childrenCount === 0 &&
    (input.youthSingleHousehold === null ||
      input.youthSingleHousehold === undefined);
  const loanCapRangeMan: [number, number] = under25Single
    ? [12_000, 12_000]
    : under25SingleUnknown
      ? [12_000, 15_000]
      : [15_000, 15_000];
  const areaCapM2 = under25Single ? 60 : 85;

  const draft: ProductDraft = {
    id: "youth",
    name: "청년 전용 버팀목",
    failReasons: [],
    checkReasons: [],
    warnings: [],
    incomeCapMan,
    depositCapMan: 30_000,
    loanCapRangeMan,
    loanRatio: 0.8,
    baseRatePct: lookupRate(
      YOUTH_RATE_TABLE,
      combinedIncomeMan,
      input.depositMan,
    ),
    preferential: generalYouthPreferential(input, ctx, combinedIncomeMan, true),
    isPolicy: true,
    sourceInfo: ruleSource("youth"),
  };
  if (ctx.isNewlywed)
    draft.warnings.push(
      "청년 상품의 신혼가구 소득 완화(7,500만원)는 혼인신고일 기준 7년 이내로 판정했습니다",
    );
  // 청년 상품에는 비수도권 읍·면 100㎡ 완화가 없다(KB 청년 안내 85㎡만).
  commonPolicyChecks(input, ctx, 30_000, areaCapM2, draft, {
    localAreaRelaxation: false,
  });
  if (under25SingleUnknown) {
    draft.checkReasons.push(
      "단독세대주 여부 확인 필요 — 단독세대주면 한도 1억 2,000만원·전용 60㎡가 적용됩니다",
    );
    if (input.exclusiveAreaM2 > 60 && input.exclusiveAreaM2 <= 85)
      draft.checkReasons.push(
        `전용 ${input.exclusiveAreaM2}㎡ — 단독세대주면 상한 60㎡를 넘습니다. 단독세대주 여부 확인 필요`,
      );
  }

  if (
    ctx.marriageDateUnclear &&
    combinedIncomeMan > policyIncomeCapMan(false, input.childrenCount)
  )
    draft.checkReasons.push(MARRIAGE_DATE_CHECK);

  const sme = input.preferential?.youthSmeWorker === true;
  if (input.ageYears < 19) {
    draft.failReasons.push(
      `만 ${input.ageYears}세 — 만 19~34세 요건 밖`,
    );
  } else if (input.ageYears <= 34) {
    // 통과
  } else if (!sme) {
    draft.failReasons.push(
      `만 ${input.ageYears}세 — 만 19~34세 요건 밖 (중소기업 청년은 병역 복무기간만큼 최대 만 39세까지 연장)`,
    );
  } else if (input.ageYears >= 40) {
    draft.failReasons.push(
      `만 ${input.ageYears}세 — 중소기업 청년도 최대 만 39세까지입니다`,
    );
  } else if (
    input.militaryServiceMonths === null ||
    input.militaryServiceMonths === undefined
  ) {
    draft.checkReasons.push(
      `만 ${input.ageYears}세 중소기업 청년은 병역 복무기간만큼만 연령이 연장됩니다. 복무기간 확인 필요`,
    );
  } else {
    // 만 34세 종료일(35번째 생일 전날)부터 복무기간을 더한다.
    // 생년월일을 받지 않으므로 limit = 35 + 개월/12로 두고,
    // age+1 <= limit면 통과, age < limit면 생일에 따라 달라 확인 필요.
    const limitYears = 35 + input.militaryServiceMonths / 12;
    if (input.ageYears + 1 <= limitYears) {
      // 통과
    } else if (input.ageYears < limitYears) {
      draft.checkReasons.push(
        `만 ${input.ageYears}세, 병역 복무기간 ${input.militaryServiceMonths}개월 — 생일에 따라 연령 연장이 달라집니다. 생년월일 확인 필요`,
      );
    } else {
      draft.failReasons.push(
        `만 ${input.ageYears}세 — 병역 복무기간 ${input.militaryServiceMonths}개월을 더해도 연령 상한을 넘습니다`,
      );
    }
  }

  if (combinedIncomeMan > incomeCapMan)
    draft.failReasons.push(
      `부부합산 소득 ${fmtMan(combinedIncomeMan)}이 상한 ${fmtMan(incomeCapMan)} 초과`,
    );
  return finalize(input, draft);
}

function evaluateNewborn(
  input: ValidJeonseCalcInput,
  ctx: CalcContext,
  combinedIncomeMan: number,
): JeonseProductResult {
  const capital = input.region !== "local";
  const terms = jeonsePolicyTerms("newborn", capital, true);
  const { depositCapMan } = terms;

  const draft: ProductDraft = {
    id: "newborn",
    name: "신생아 특례 버팀목",
    failReasons: [],
    checkReasons: [],
    warnings: [],
    incomeCapMan: 13_000,
    depositCapMan,
    loanCapRangeMan: [terms.loanCapMan, terms.loanCapMan],
    loanRatio: 0.8,
    baseRatePct: lookupRate(
      NEWBORN_RATE_TABLE,
      combinedIncomeMan,
      input.depositMan,
    ),
    preferential: newbornPreferential(input, ctx),
    isPolicy: true,
    sourceInfo: ruleSource("newborn"),
  };
  commonPolicyChecks(input, ctx, depositCapMan, 85, draft);
  if (input.guaranteeType === "HF" || input.guaranteeType === "unknown")
    draft.warnings.push(
      "신생아 상품의 보증 종류별 한도 확인 필요 — 한도는 2억 4,000만원으로 계산했습니다",
    );

  const birthMs =
    input.newbornBirthDate === null
      ? null
      : parseDateMs(input.newbornBirthDate);
  if (birthMs === null) {
    draft.failReasons.push(
      "접수일 기준 2년 안에 낳거나 입양한 자녀가 있어야 합니다. 임신 중은 대상이 아닙니다",
    );
  } else if (birthMs > ctx.applicationMs) {
    draft.failReasons.push(
      "출생일이 접수 예정일보다 뒤예요 — 임신 중은 신생아 특례 대상이 아닙니다",
    );
  } else if (addYearsMs(birthMs, 2) < ctx.applicationMs) {
    draft.failReasons.push(
      "출생일 기준 2년이 지났어요 — 접수일 기준 2년 내 출산 요건 초과",
    );
  }

  // 소득: 합산 1.3억 이하, 맞벌이는 합산 2억 이하 + 각 1.3억 이하.
  const dualIncome =
    input.applicantIncomeMan > 0 && input.spouseIncomeMan > 0;
  if (combinedIncomeMan <= 13_000) {
    // 통과
  } else if (
    dualIncome &&
    combinedIncomeMan <= 20_000 &&
    input.applicantIncomeMan <= 13_000 &&
    input.spouseIncomeMan <= 13_000
  ) {
    draft.incomeCapMan = 20_000;
  } else if (combinedIncomeMan > 20_000) {
    draft.failReasons.push(
      `부부합산 소득 ${fmtMan(combinedIncomeMan)}이 맞벌이 상한 2억원 초과`,
    );
  } else if (!dualIncome) {
    draft.failReasons.push(
      `부부합산 소득 ${fmtMan(combinedIncomeMan)}이 상한 ${fmtMan(13_000)} 초과 (맞벌이 합산 2억원 예외는 둘 다 소득이 있을 때만)`,
    );
  } else if (
    input.applicantIncomeMan > 13_000 &&
    input.spouseIncomeMan > 13_000
  ) {
    draft.failReasons.push(
      `신청인·배우자 소득이 모두 ${fmtMan(13_000)}을 넘어 맞벌이 예외 대상이 아닙니다`,
    );
  } else {
    // KB는 "부부 중 1인의 소득이 1.3억원 이하", 마이홈은
    // "부부 각 1인"이라 문구가 갈린다. 불가로 단정하지 않는다.
    draft.incomeCapMan = 20_000;
    draft.checkReasons.push(
      "맞벌이 소득 기준 확인 필요 — 한 명만 1억 3,000만원을 넘는 경우 안내 문구가 갈려 은행 확인이 필요합니다",
    );
  }
  return finalize(input, draft);
}

function evaluateSeoul(
  input: ValidJeonseCalcInput,
  ctx: CalcContext,
  combinedIncomeMan: number,
): JeonseProductResult {
  const planned =
    input.marriageDate === null && input.marriagePlannedWithin3Months === true;
  const support = seoulInterestSupport(combinedIncomeMan, input.childrenCount, planned);
  const lines = [`서울시 지원 -${support.incomePct.toFixed(1)}%p (소득 구간)`];
  if (support.extraPct > 0)
    lines.push(`추가 지원 -${support.extraPct.toFixed(1)}%p (${support.extraLabel})`);
  if (support.ratePct === SEOUL_INTEREST.minRatePct)
    lines.push(`본인부담 최저 연 ${SEOUL_INTEREST.minRatePct.toFixed(1)}%`);

  const draft: ProductDraft = {
    id: "seoul",
    name: "서울시 신혼 이자지원",
    failReasons: [],
    checkReasons: [],
    warnings: [
      `금리는 2026년 11월 신잔액 코픽스 ${SEOUL_COFIX_PCT.toFixed(2)}%에 ${SEOUL_SPREAD_PCT.toFixed(2)}%p를 더해 계산했습니다. 코픽스는 매달 바뀝니다`,
      "실제 대출액은 한국주택금융공사 보증서 발급 금액 안에서 정해집니다",
      "신청 전에 서울주거포털에서 추천서를 받아야 합니다",
    ],
    incomeCapMan: SEOUL_INTEREST.incomeCapMan,
    depositCapMan: SEOUL_INTEREST.depositCapMan,
    loanCapRangeMan: [SEOUL_INTEREST.loanCapMan, SEOUL_INTEREST.loanCapMan],
    loanRatio: SEOUL_INTEREST.loanRatio,
    baseRatePct: SEOUL_INTEREST.baseRatePct,
    preferential: {
      discountPct: roundRate(support.incomePct + support.extraPct),
      lines,
    },
    isPolicy: true,
    sourceInfo: ruleSource("seoul"),
  };
  // 순자산·전용면적 기준은 없다. 버팀목 공통 자격을 쓰지 않는다.
  if (ctx.rulesUnconfirmed)
    draft.checkReasons.push(
      "접수일이 2028-01-01 이후입니다. 그때 기준은 아직 확인 전입니다",
    );
  if (!input.homeless)
    draft.failReasons.push("본인·배우자 무주택 요건 — 주택 보유 시 불가");
  if (ctx.marriageDateUnclear) draft.checkReasons.push(MARRIAGE_DATE_CHECK);
  if (!ctx.isNewlywed)
    draft.failReasons.push(
      input.marriageDate === null
        ? "미혼 — 혼인신고일 기준 7년 이내 또는 6개월 이내 결혼 예정만 대상"
        : "혼인신고일 기준 7년이 지났어요 — 7년 이내 요건 초과",
    );
  if (combinedIncomeMan > SEOUL_INTEREST.incomeCapMan)
    draft.failReasons.push(
      `부부합산 소득 ${fmtMan(combinedIncomeMan)}이 상한 ${fmtMan(SEOUL_INTEREST.incomeCapMan)} 초과`,
    );
  if (input.depositMan > SEOUL_INTEREST.depositCapMan)
    draft.failReasons.push(
      `보증금 ${fmtMan(input.depositMan)}이 상한 ${fmtMan(SEOUL_INTEREST.depositCapMan)} 초과`,
    );
  return finalize(input, draft);
}

function evaluateBank(input: ValidJeonseCalcInput): JeonseProductResult {
  const capital = input.region !== "local";
  const homeownerCut = capital && !input.homeless;
  const loanCapMan = homeownerCut
    ? BANK_HOMEOWNER_LOAN_CAP_MAN
    : JEONSE_BANK.loanCapMan;
  const depositCapMan = capital
    ? JEONSE_BANK.depositCapCapitalMan
    : JEONSE_BANK.depositCapLocalMan;
  const draft: ProductDraft = {
    id: "bank",
    name: "은행 전세대출",
    failReasons: [],
    // 은행은 항상 확인 필요로 둔다. 결론이 되지 않는다.
    checkReasons: [
      "은행 상품은 신용·소득·보증 심사에 따라 달라져 상담 확인이 필요합니다",
    ],
    warnings: [
      "연 4.63%는 한국은행 2026년 10월 금융기관 가중평균금리 전세자금대출 신규취급액 평균이에요(2026-11-25 발표)",
      "HF 보증한도 4억원(무주택), 실제 대출액은 소득·부채 심사에 따라 다릅니다",
    ],
    incomeCapMan: null,
    depositCapMan,
    loanCapRangeMan: [loanCapMan, loanCapMan],
    loanRatio: JEONSE_BANK.loanRatio,
    baseRatePct: JEONSE_BANK.exampleRatePct,
    preferential: { discountPct: 0, lines: [] },
    isPolicy: false,
    sourceInfo: ruleSource("bank-range"),
  };
  if (!input.homeless)
    draft.checkReasons.push(
      homeownerCut
        ? "주택이 있으면 보증한도가 줄어 대출이 2억원 수준으로 낮아집니다"
        : "주택이 있으면 보증한도가 줄어들 수 있어 은행 확인이 필요합니다",
    );
  if (input.depositMan > depositCapMan)
    draft.checkReasons.push(
      `보증금 ${fmtMan(input.depositMan)}이 HF 보증 대상 상한 ${fmtMan(depositCapMan)}을 넘어요 (SGI 등 다른 보증은 별도 확인)`,
    );
  return finalize(input, draft);
}

/**
 * 후보 하나를 고르는 정렬 규칙. 결론과 pendingConclusion이 같은
 * 규칙을 쓴다.
 * 1. 보유 현금으로 필요한 현금을 댈 수 있는 상품이 있으면 그 안에서
 *    최종금리가 가장 낮은 상품, 동률이면 대출액이 큰 상품.
 * 2. 현금이 전부 부족하면 부족액이 가장 작은 상품, 동률이면 금리 낮은 순.
 * 보증 종류를 모르면 보수적인 한도(HF)로 현금 가능 여부를 본다.
 */
function chooseCandidate(candidates: JeonseProductResult[]): {
  product: JeonseProductResult;
  cashFeasible: boolean;
  tiedRate: boolean;
} {
  const cashFeasible = candidates.filter((p) => p.cashShortfallMan === 0);
  if (cashFeasible.length > 0) {
    const product = [...cashFeasible].sort(
      (a, b) => a.finalRatePct - b.finalRatePct || b.loanMan - a.loanMan,
    )[0];
    return {
      product,
      cashFeasible: true,
      tiedRate: cashFeasible.some(
        (p) =>
          p.id !== product.id &&
          p.finalRatePct === product.finalRatePct &&
          p.loanMan < product.loanMan,
      ),
    };
  }
  const product = [...candidates].sort(
    (a, b) =>
      a.cashShortfallMan - b.cashShortfallMan ||
      a.finalRatePct - b.finalRatePct ||
      b.loanMan - a.loanMan,
  )[0];
  return {
    product,
    cashFeasible: false,
    tiedRate: candidates.some(
      (p) =>
        p.id !== product.id &&
        p.cashShortfallMan === product.cashShortfallMan &&
        p.finalRatePct === product.finalRatePct &&
        p.loanMan < product.loanMan,
    ),
  };
}

/**
 * 전세대출 상품별 판정 + 결론 하나.
 *
 * 상태 판정 순서 (은행은 제외하고 정책상품만 본다):
 * 1. 입력 오류나 빈칸 → inputError. 계산하지 않고 금액도 없다.
 * 2. eligible 정책상품이 있음 → confirmed.
 * 3. eligible은 없고 needsCheck 정책상품이 있음 → needsCheck.
 *    conclusion은 null이고 pendingConclusion에 후보 하나를 넣는다.
 * 4. 전부 failReasons가 있음 → ineligible. 이때만
 *    "정책대출은 조건이 안 맞아요. 은행 상담이 필요해요".
 * 은행은 항상 확인 필요라 결론·후보가 되지 않는다.
 * 결론보다 금리가 낮지만 현금이 모자란 eligible 상품은
 * cheaperAlternative로, 확인이 남은 더 낮은 금리 상품은
 * pendingCheaperAlternative로 같이 보여준다.
 */
export function evaluateJeonseCalc(
  input: JeonseCalcInput,
  today: string = todayInKorea(),
): JeonseCalcResult {
  const inputIssues = validateInput(input, today);
  const combinedIncomeMan =
    isFiniteNumber(input.applicantIncomeMan) &&
    isFiniteNumber(input.spouseIncomeMan)
      ? input.applicantIncomeMan + input.spouseIncomeMan
      : 0;
  if (inputIssues.length > 0) {
    return {
      asOf: JEONSE_CALC_AS_OF,
      status: "inputError",
      combinedIncomeMan,
      inputIssues,
      products: [],
      conclusion: null,
      conclusionReason: "입력이 필요해요. 입력값 확인이 필요해요.",
      pendingConclusion: null,
      pendingCheckReasons: [],
      cheaperAlternative: null,
      pendingCheaperAlternative: null,
      commonChecks: JEONSE_COMMON_CHECKS,
    };
  }

  const validInput = input as ValidJeonseCalcInput;
  const ctx = buildContext(validInput);
  const products = [
    evaluateGeneral(validInput, ctx, combinedIncomeMan),
    evaluateNewlywed(validInput, ctx, combinedIncomeMan),
    evaluateYouth(validInput, ctx, combinedIncomeMan),
    evaluateNewborn(validInput, ctx, combinedIncomeMan),
    ...(validInput.region === "seoul"
      ? [evaluateSeoul(validInput, ctx, combinedIncomeMan)]
      : []),
    evaluateBank(validInput),
  ];
  const policy = products.filter((p) => p.id !== "bank");
  const eligible = policy.filter((p) => p.eligible);
  const pending = policy.filter((p) => p.needsCheck);

  let status: JeonseCalcStatus;
  let conclusion: JeonseProductResult | null = null;
  let pendingConclusion: JeonseProductResult | null = null;
  let conclusionReason: string;

  if (eligible.length > 0) {
    status = "confirmed";
    const chosen = chooseCandidate(eligible);
    conclusion = chosen.product;
    conclusionReason = chosen.cashFeasible
      ? "보유 현금으로 가능한 상품 중 금리가 가장 낮아요."
      : "현금이 가장 적게 드는 상품이에요.";
    if (chosen.tiedRate)
      conclusionReason +=
        " 금리가 같아 대출을 더 받을 수 있는 쪽을 골랐어요.";
  } else if (pending.length > 0) {
    status = "needsCheck";
    pendingConclusion = chooseCandidate(pending).product;
    conclusionReason = ctx.rulesUnconfirmed
      ? "접수일이 2028-01-01 이후예요. 그때 기준은 아직 확인 전이에요."
      : "확인할 항목이 남아 있어요.";
  } else {
    status = "ineligible";
    conclusionReason = ctx.rulesUnconfirmed
      ? "지금 기준으로는 정책대출 자격에 맞지 않습니다. 접수일 기준은 아직 확인 전입니다"
      : "정책대출 자격에 맞지 않습니다. 은행 상담이 필요합니다";
  }

  let cheaperAlternative: JeonseCalcResult["cheaperAlternative"] = null;
  let pendingCheaperAlternative: JeonseProductResult | null = null;
  if (conclusion) {
    const cheaper = eligible
      .filter(
        (p) =>
          p.id !== conclusion.id &&
          p.cashShortfallMan > 0 &&
          p.finalRatePct < conclusion.finalRatePct,
      )
      .sort(
        (a, b) =>
          a.cashShortfallMan - b.cashShortfallMan ||
          a.finalRatePct - b.finalRatePct,
      )[0];
    if (cheaper)
      cheaperAlternative = {
        product: cheaper,
        extraCashMan: cheaper.cashShortfallMan,
      };
    pendingCheaperAlternative =
      pending
        .filter((p) => p.finalRatePct < conclusion.finalRatePct)
        .sort(
          (a, b) =>
            a.finalRatePct - b.finalRatePct ||
            a.cashShortfallMan - b.cashShortfallMan,
        )[0] ?? null;
  }

  return {
    asOf: JEONSE_CALC_AS_OF,
    status,
    combinedIncomeMan,
    inputIssues: [],
    products,
    conclusion,
    conclusionReason,
    pendingConclusion,
    pendingCheckReasons: pendingConclusion
      ? [...pendingConclusion.checkReasons]
      : [],
    cheaperAlternative,
    pendingCheaperAlternative,
    commonChecks: JEONSE_COMMON_CHECKS,
  };
}
