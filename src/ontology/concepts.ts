// 정보 연결층 ⑤: 개념 레지스트리·카드 태깅.
// 카드·판정 사유·사실이 같은 개념 ID를 공유하면 링크를 규칙으로 계산할 수
// 있다(links.ts). 사람이 정하는 것은 카드마다 대표 개념(about) 1–2개와
// 개념마다 대표 카드 하나뿐이다.
// 개념 목록은 브리프 부록 B 초안 94개에서 출발했고, ①·③에서 이미 정한
// concept:rural-special-tax(농어촌특별세)를 더해 95개다. 기존 concept:·
// input: ID는 바꾸지 않는다.
// 주제 카드가 아직 없는 개념은 card: null + gap에 이유를 적는다. 카드도
// 사유도 가리키지 않는 개념(고립 개념)은 테스트가 목록으로 고정한다.

export type ConceptKind =
  | "rule" // 규칙
  | "measure" // 측정값
  | "product" // 상품·제도
  | "cheongyak" // 청약
  | "eligibility" // 자격 조건
  | "procedure" // 절차
  | "home-attr" // 집 속성
  | "pain" // 고민에서 나온 개념
  | "risk" // 위험 패턴(fit.ts 트리거)
  | "axis"; // 판정 축(fit.ts 축)

export interface Concept {
  id: string;
  label: string;
  kind: ConceptKind;
  /** 같은 뜻의 다른 이름. 검색(⑧)이 쓸 별칭 사전이다. */
  aliases: string[];
  /** 개념의 대표 카드. 주제 카드가 아직 없으면 null이고 gap에 이유를 적는다. */
  card: string | null;
  gap?: string;
}

// [id, 표시 이름, 종류, 대표 카드, 별칭, 주제 카드 없는 이유]
type ConceptRow = [
  string,
  string,
  ConceptKind,
  string | null,
  string[],
  string?,
];

const GAP_FACTOR = "⑩ 요인 연결";
const GAP_RELATED = "관련 개념 카드로 연결";
// 카드 없는 개념은 전부 처분을 적는다(⑨ 완료 기준): 관련 카드로 연결,
// ⑩ 요인 연결, 또는 범위 밖. "주제 카드 없음"으로 뭉개지 않는다.

const ROWS: ConceptRow[] = [
  // 규칙 10
  ["concept:ltv", "LTV", "rule", "card:loan-four-caps", ["담보인정비율", "LTV 한도"]],
  ["concept:dsr", "DSR·스트레스 DSR", "rule", "card:fixed-rate", ["총부채원리금상환비율", "스트레스 DSR"]],
  ["concept:dti", "DTI", "rule", "card:loan-four-caps", ["총부채상환비율"]],
  ["concept:loan-cap-by-price", "주택가격별 대출상한", "rule", "card:loan-four-caps", ["주택가격별 상한", "가격별 대출상한"]],
  ["concept:bang-gongje", "방공제", "rule", "card:mci", ["최우선변제금 차감", "최우선변제금"]],
  ["concept:regulated-area", "규제지역", "rule", null, ["투기과열지구", "조정대상지역"], "토지거래허가구역 카드로 연결"],
  ["concept:land-permit", "토지거래허가구역", "rule", "card:land-permit", ["토허제", "토지거래허가", "갭투자"]],
  ["concept:credit-over-1eok", "신용대출 1억 초과 구입 제한", "rule", "card:existing-debt", ["신용대출 1억 제한", "1억 초과 신용대출"]],
  ["concept:jeonse-loan-holder-restriction", "전세대출 보유자 취득 제한", "rule", "card:jeonse-loan-holder", ["전세대출 보유자 제한"]],
  ["concept:move-in-obligation", "대출 실행 후 전입 의무", "rule", null, ["전입 의무", "실거주 전입", "실거주 의무", "갭투자"], GAP_RELATED],
  // 측정값 17 + 농어촌특별세(① 사유가 이미 가리키는 개념)
  ["concept:required-cash", "필요현금", "measure", "card:total-cash", ["필요 현금", "총 필요현금"]],
  ["concept:purchase-ceiling", "매수 상한", "measure", "card:price-cash", ["매수 가능 상한", "살 수 있는 집값 상한"]],
  ["concept:shortfall", "부족액", "measure", "card:saving", ["모자란 돈", "부족한 현금"]],
  ["concept:closing-costs", "등기·부대비용", "measure", "card:closing-costs", ["등기비용", "부대비용"]],
  ["concept:acquisition-tax", "취득세", "measure", "card:first-tax", ["취득세율"]],
  ["concept:rural-special-tax", "농어촌특별세", "measure", "card:first-tax", ["농특세"]],
  ["concept:brokerage-fee", "중개보수", "measure", null, ["중개수수료", "복비"], "총 필요현금 카드로 연결"],
  ["concept:deposit", "계약금", "measure", "card:deposit-cash", ["계약금 10%", "해약금"]],
  ["concept:monthly-saving", "월 저축·도달 기간", "measure", "card:saving", ["월 저축액", "도달 기간"]],
  ["concept:maintenance-fee", "관리비", "measure", "card:monthly-fees", ["월 관리비"]],
  ["concept:repair-fund", "장기수선충당금", "measure", "card:repair-fund", ["장충금", "장기수선충당금 잔액"]],
  ["concept:holding-tax", "보유세", "measure", "card:holding-tax", ["재산세", "종합부동산세", "종부세"]],
  ["concept:capital-gain-tax", "양도세", "measure", "card:capital-gain", ["양도소득세", "비과세"]],
  ["concept:housing-tax-deduction", "주택자금 소득공제", "measure", "card:tax-deduction", ["이자상환액 소득공제", "연말정산 공제"]],
  ["concept:prepayment-fee", "중도상환수수료", "measure", "card:prepay", ["중도상환 수수료", "조기상환수수료"]],
  ["concept:jeonse-wolse-conversion", "전월세전환율", "measure", "card:wolse-compare", ["전월세 전환율", "전환율"]],
  ["concept:jeonse-ratio", "전세가율", "measure", null, ["보증금 비율"], GAP_RELATED],
  ["concept:transaction-gap", "호가·실거래 차이", "measure", "card:transaction-gap", ["실거래 괴리", "호가 괴리", "실거래가 차이"]],
  // 상품·제도 13
  ["concept:policy-loan", "정책대출", "product", "card:policy-loans", ["정책 대출", "기금 대출"]],
  ["concept:didimdol", "디딤돌", "product", "card:policy-loans", ["디딤돌대출", "내집마련 디딤돌"]],
  ["concept:bogeumjari", "보금자리론", "product", "card:bogeum", ["보금자리", "아낌e"]],
  ["concept:baby-special", "신생아 특례", "product", "card:baby", ["신생아 특례대출", "신생아 디딤돌"]],
  ["concept:youth-dream-loan", "청년 주택드림", "product", "card:cheongyak-youth-dream", ["청년 주택드림 대출", "주택드림"]],
  ["concept:beotimmok", "버팀목", "product", "card:jeonse-alt", ["버팀목 전세자금", "신혼부부전용 버팀목"]],
  ["concept:seoul-newlywed-interest", "서울시 신혼 이자지원", "product", "card:jeonse-33", ["서울시 이자지원", "신혼부부 임차보증금 이자지원"]],
  ["concept:bank-jeonse-loan", "은행 전세대출", "product", "card:jeonse-alt", ["은행 전세자금대출"]],
  ["concept:mci-mcg", "MCI·MCG", "product", "card:mci", ["MCI", "MCG", "방공제 면제 보증"]],
  ["concept:hug-guarantee", "HUG 반환보증", "product", "card:hug", ["반환보증", "전세보증금 반환보증", "HUG 보증", "깡통전세", "역전세"]],
  ["concept:interest-rate-type", "금리 유형", "product", "card:fixed-rate", ["고정금리", "변동금리", "주기형", "혼합형"]],
  ["concept:credit-loan", "신용대출·마이너스통장", "product", "card:loan-rank", ["마이너스통장", "신용대출 잔액"]],
  ["concept:youth-wolse-support", "청년 월세 지원", "product", "card:wolse-support", ["청년월세지원", "월세 지원금"]],
  // 청약 10
  ["concept:cheongyak", "청약", "cheongyak", "card:cheongyak-cash", ["청약 신청", "분양 청약"]],
  ["concept:newlywed-special", "신혼특공", "cheongyak", "card:newlywed-special", ["신혼부부 특별공급", "신혼 특공"]],
  ["concept:first-home-special", "생애최초 특공", "cheongyak", "card:first-special", ["생애최초 특별공급", "생애최초 특공"]],
  ["concept:cheongyak-points", "가점", "cheongyak", "card:cheongyak-points", ["가점제", "청약 점수"]],
  ["concept:first-rank", "1순위", "cheongyak", "card:cheongyak-first-rank", ["1순위 자격"]],
  ["concept:cheongyak-account", "통장·예치금", "cheongyak", "card:cheongyak-monthly", ["청약통장", "예치금", "납입액"]],
  ["concept:no-rank-cheongyak", "무순위", "cheongyak", "card:cheongyak-no-rank", ["무순위 청약", "줍줍"]],
  ["concept:rewin-restriction", "재당첨 제한", "cheongyak", "card:cheongyak-lock", ["재당첨 제한 기간"]],
  ["concept:resale-restriction", "전매제한", "cheongyak", "card:cheongyak-lock", ["전매 제한", "전매제한 기간"]],
  ["concept:interim-payment", "중도금", "cheongyak", "card:cheongyak-cash", ["중도금대출", "중도금 일정"]],
  // 자격 조건 9
  ["concept:first-home", "생애최초", "eligibility", "card:first-special", ["생애최초 주택구입", "첫 집"]],
  ["concept:newlywed", "신혼(혼인 7년)", "eligibility", "card:newlywed-special", ["혼인 7년 이내", "신혼부부"]],
  ["concept:marriage-registration", "혼인신고", "eligibility", "card:marriage-timing", ["혼인신고 시점", "혼인신고일"]],
  ["concept:childbirth", "출산·자녀", "eligibility", "card:baby", ["출산 요건", "자녀 수"]],
  ["concept:combined-income", "부부합산 소득", "eligibility", "card:bogeum", ["합산 소득", "부부 합산소득"]],
  ["concept:no-home", "무주택", "eligibility", "card:cheongyak-first-rank", ["무주택세대", "무주택 기간"]],
  ["concept:existing-debt", "기존대출", "eligibility", "card:existing-debt", ["기존 대출", "보유 대출"]],
  ["concept:net-assets", "순자산", "eligibility", null, ["순자산 기준", "자산 심사"], "정책대출 카드로 연결"],
  ["concept:age", "나이", "eligibility", "card:wolse-support", ["연령 요건", "만 나이"]],
  // 절차 9
  ["concept:sale-contract", "매매계약·특약", "procedure", "card:timeline", ["매매계약서", "특약"]],
  ["concept:fund-plan", "자금조달계획서", "procedure", "card:fund-plan", ["자금조달계획", "자금 출처 증빙"]],
  ["concept:title-registration", "명의", "procedure", "card:joint-name", ["공동명의", "단독명의", "명의 비율"]],
  ["concept:gift-family-loan", "증여·가족 차입", "procedure", "card:parent-support", ["증여", "가족 차용", "부모 차입"]],
  ["concept:registry-title", "등기부·권리관계", "procedure", "card:joint-name", ["등기부등본", "권리관계", "근저당 확인"]],
  ["concept:closing-execution", "잔금·실행", "procedure", "card:cheongyak-move-in", ["잔금일", "대출 실행", "잔금대출 전환"]],
  ["concept:refinance", "대환", "procedure", "card:refinance", ["대환대출", "갈아타기"]],
  ["concept:pre-screening", "대출 사전심사", "procedure", null, ["사전심사", "가심사"], "타임라인 카드로 연결"],
  ["concept:site-visit", "임장", "procedure", null, ["임장 체크", "현장 확인"], "타임라인 카드로 연결 (임장 실무는 범위 밖)"],
  // 집 속성 10
  ["concept:non-apartment", "비아파트", "home-attr", "card:villa-loan", ["빌라", "다세대", "연립주택"]],
  ["concept:valuation-price", "시세·감정가", "home-attr", "card:villa-loan", ["감정가", "담보평가액"]],
  ["concept:station-walk", "역 도보", "home-attr", null, ["역세권", "역 도보 거리"], GAP_FACTOR],
  ["concept:hill", "언덕", "home-attr", null, ["언덕길", "경사"], GAP_FACTOR],
  ["concept:parking", "주차", "home-attr", null, ["주차대수", "세대당 주차"], GAP_FACTOR],
  ["concept:household-count", "세대수", "home-attr", null, ["세대수 규모", "단지 규모"], GAP_FACTOR],
  ["concept:school", "학교", "home-attr", null, ["학군", "학교 거리"], GAP_FACTOR],
  ["concept:couple-work-distance", "부부 직장 거리", "home-attr", "card:work-parent-distance", ["직장 거리", "통근 거리"]],
  ["concept:defect", "하자", "home-attr", "card:cheongyak-inspection", ["하자보수", "사전점검"]],
  ["concept:jeonse-expiry", "전세 만기·갱신", "home-attr", "card:jeonse-switch", ["전세 만기", "갱신청구권", "계약갱신"]],
  // 고민에서 나온 개념 6
  ["concept:monthly-repayment", "월 원리금 감당", "pain", "card:monthly-repayment", ["월 원리금", "월 상환액"]],
  ["concept:parent-support", "부모 지원", "pain", "card:parent-support", ["부모 도움", "부모 지원금", "시댁", "시가", "시부모"]],
  ["concept:region-choice", "지역 선택", "pain", null, ["어디에 살지"], "범위 밖: 홈 지역 비교로 연결"],
  ["concept:marriage-tax-credit", "결혼세액공제·혼인지원금", "pain", "card:marriage-timing", ["혼인 세액공제", "결혼세액공제", "혼인지원금"]],
  ["concept:childcare-distance", "육아 거리", "pain", "card:work-parent-distance", ["부모님 댁 거리", "시댁", "시가", "시부모", "친정"]],
  ["concept:jeonse-fraud", "전세사기·역전세", "pain", "card:hug", ["전세사기", "역전세", "보증금 미반환", "깡통전세"]],
  // 위험 패턴 5 (fit.ts 경고 트리거, 카드 대신 관련 개념의 카드로 연결)
  ["concept:cliff", "절벽", "risk", null, ["소득 절벽", "자격 절벽"], GAP_RELATED],
  ["concept:order", "순서", "risk", null, ["순서 경고", "먼저 할 일"], GAP_RELATED],
  ["concept:veto", "거부권", "risk", null, ["반대 조건"], GAP_RELATED],
  ["concept:total-cost", "총비용", "risk", null, ["숨은 비용"], GAP_RELATED],
  ["concept:exit", "출구", "risk", null, ["팔 때 비용"], GAP_RELATED],
  // 판정 축 5 (fit.ts 축, 카드 대신 관련 개념의 카드로 연결)
  ["concept:axis-money", "돈", "axis", null, ["자금 축"], GAP_RELATED],
  ["concept:axis-work", "두 직장", "axis", null, ["직장 축"], GAP_RELATED],
  ["concept:axis-timing", "시기", "axis", null, ["시기 축"], GAP_RELATED],
  ["concept:axis-path", "경로", "axis", null, ["경로 축"], GAP_RELATED],
  ["concept:axis-region", "지역", "axis", null, ["지역 축"], GAP_RELATED],
];

export const CONCEPTS: Record<string, Concept> = Object.fromEntries(
  ROWS.map(([id, label, kind, card, aliases, gap]) => [
    id,
    { id, label, kind, aliases, card, ...(gap ? { gap } : {}) },
  ]),
);

export const CONCEPT_IDS = Object.keys(CONCEPTS);

export function concept(id: string): Concept | null {
  return CONCEPTS[id] ?? null;
}

/**
 * 카드 태깅: 카드 id → 대표 개념(about) 1–2개. 예외는 대출 한도 네 항
 * 카드 하나로, 카드 없는 대출 상한 개념 셋(LTV·DTI·가격별 상한)을
 * 한 장이 맡아 3개를 태깅한다(⑨).
 * 순서는 guide.tsx RAW 순서와 같다. 모든 카드가 1개 이상이어야 하고,
 * 없는 카드·개념을 가리키면 테스트가 잡는다.
 */
export const CARD_ABOUT: Record<string, string[]> = {
  "total-cash": ["concept:required-cash", "concept:total-cost"],
  "closing-costs": ["concept:closing-costs", "concept:required-cash"],
  "price-cash": ["concept:purchase-ceiling", "concept:required-cash"],
  saving: ["concept:monthly-saving", "concept:shortfall"],
  "marriage-timing": ["concept:marriage-registration", "concept:marriage-tax-credit"],
  "parent-support": ["concept:parent-support", "concept:gift-family-loan"],
  mci: ["concept:bang-gongje", "concept:mci-mcg"],
  "bank-window": ["concept:mci-mcg", "concept:bang-gongje"],
  "policy-loans": ["concept:policy-loan", "concept:didimdol"],
  bogeum: ["concept:bogeumjari", "concept:combined-income"],
  "fixed-rate": ["concept:interest-rate-type", "concept:dsr"],
  "loan-rank": ["concept:ltv", "concept:credit-loan"],
  "existing-debt": ["concept:existing-debt", "concept:credit-over-1eok"],
  "loan-four-caps": ["concept:ltv", "concept:dti", "concept:loan-cap-by-price"],
  "monthly-repayment": ["concept:monthly-repayment", "concept:interest-rate-type"],
  "jeonse-loan-holder": ["concept:jeonse-loan-holder-restriction", "concept:bank-jeonse-loan"],
  "villa-loan": ["concept:non-apartment", "concept:valuation-price"],
  baby: ["concept:baby-special", "concept:childbirth"],
  "four-eok": ["concept:non-apartment", "concept:station-walk"],
  "transaction-gap": ["concept:transaction-gap", "concept:valuation-price"],
  "work-parent-distance": ["concept:couple-work-distance", "concept:childcare-distance"],
  "candidate-fees": ["concept:maintenance-fee", "concept:household-count"],
  "monthly-fees": ["concept:maintenance-fee", "concept:total-cost"],
  "repair-fund": ["concept:repair-fund", "concept:maintenance-fee"],
  "land-permit": ["concept:land-permit", "concept:regulated-area"],
  "deposit-cash": ["concept:deposit", "concept:order"],
  "fund-plan": ["concept:fund-plan", "concept:gift-family-loan"],
  "joint-name": ["concept:title-registration", "concept:registry-title"],
  "first-tax": ["concept:acquisition-tax", "concept:rural-special-tax"],
  timeline: ["concept:sale-contract", "concept:site-visit"],
  "holding-tax": ["concept:holding-tax", "concept:total-cost"],
  // 양도세 비과세는 세대·명의 기준이라 명의 개념과 잇는다.
  "capital-gain": ["concept:capital-gain-tax", "concept:title-registration"],
  "tax-deduction": ["concept:housing-tax-deduction", "concept:interest-rate-type"],
  prepay: ["concept:prepayment-fee", "concept:refinance"],
  refinance: ["concept:refinance", "concept:prepayment-fee"],
  "jeonse-alt": ["concept:beotimmok", "concept:bank-jeonse-loan"],
  "jeonse-switch": ["concept:jeonse-expiry", "concept:monthly-saving"],
  "jeonse-33": ["concept:seoul-newlywed-interest", "concept:hug-guarantee"],
  "apt-jeonse": ["concept:required-cash", "concept:station-walk"],
  "hug-example": ["concept:hug-guarantee", "concept:jeonse-ratio"],
  hug: ["concept:hug-guarantee", "concept:jeonse-fraud"],
  "wolse-compare": ["concept:jeonse-wolse-conversion", "concept:monthly-repayment"],
  "wolse-support": ["concept:youth-wolse-support", "concept:age"],
  "newlywed-special": ["concept:newlywed-special", "concept:newlywed"],
  "first-special": ["concept:first-home-special", "concept:first-home"],
  "cheongyak-first-rank": ["concept:first-rank", "concept:no-home"],
  "cheongyak-youth-dream": ["concept:youth-dream-loan", "concept:cheongyak-account"],
  "cheongyak-monthly": ["concept:cheongyak-account", "concept:first-rank"],
  "cheongyak-couple-duplicate": ["concept:cheongyak", "concept:newlywed"],
  "cheongyak-no-rank": ["concept:no-rank-cheongyak", "concept:rewin-restriction"],
  "cheongyak-ineligible": ["concept:cheongyak", "concept:combined-income"],
  "cheongyak-reserve": ["concept:cheongyak", "concept:rewin-restriction"],
  "cheongyak-cancel": ["concept:deposit", "concept:interim-payment"],
  "cheongyak-option": ["concept:required-cash", "concept:cheongyak"],
  "cheongyak-move-in": ["concept:closing-execution", "concept:bang-gongje"],
  "cheongyak-inspection": ["concept:defect", "concept:maintenance-fee"],
  "cheongyak-points": ["concept:cheongyak-points", "concept:cheongyak-account"],
  "cheongyak-cash": ["concept:cheongyak", "concept:interim-payment"],
  "cheongyak-lock": ["concept:rewin-restriction", "concept:resale-restriction"],
};

/** 이 개념을 대표 개념으로 태깅한 카드 id 목록 (CARD_ABOUT 순서). */
export function cardsAboutConcept(conceptId: string): string[] {
  return Object.keys(CARD_ABOUT).filter((cardId) =>
    CARD_ABOUT[cardId].includes(conceptId),
  );
}

/**
 * 고립 개념: 태깅한 카드도, 가리키는 판정 사유도 없는 개념.
 * 브리프 ⑤ 완료 기준대로 테스트가 이 목록을 고정해 보여준다.
 * 사유 개념 목록은 reasons.ts에서 받아 순환 import를 피한다.
 */
export function orphanConceptIds(reasonConceptIds: Iterable<string>): string[] {
  const fromReasons = new Set(reasonConceptIds);
  return CONCEPT_IDS.filter(
    (id) => cardsAboutConcept(id).length === 0 && !fromReasons.has(id),
  );
}
