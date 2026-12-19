// 정보 연결층 ⑧: 고민 연결 생성 스크립트.
//
// 입력: docs/research/newlywed-demand-300.md (파트 A·B·C 각 100개)
// 출력: src/ontology/pains.ts (커밋 대상), docs/research/pain-review-top90.md
//
// 자동 태깅·자동 답할 곳은 후보일 뿐이다. 파트별 상위 30개(총 90개)는
// 아래 CURATED 표에서 사람이 검수해 답할 곳을 확정했고(reviewed),
// 자신 없는 항목은 uncertain으로 표시해 검수 표에 남긴다.
// 나머지 210개는 규칙으로 답할 곳을 붙인 미검수 상태다.
//
// 실행: node scripts/generate-pains.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { CONCEPTS } from "../src/ontology/concepts.ts";

const root = new URL("..", import.meta.url).pathname;
const md = readFileSync(`${root}docs/research/newlywed-demand-300.md`, "utf8");

// ---------- 파싱 ----------
// 파트 A 표: | 순위 | 고민 한 줄 | 빈도 근거 | 링크 |
// 파트 B·C 표: | 순위 | 카테고리 | 고민 한 줄 | 빈도 근거 | 링크 |
// 파트 C 앞부분의 빈도 근거 표(| F1 | ...)는 순위가 숫자가 아니라 빠진다.
function parsePains(markdown) {
  const pains = [];
  let part = null;
  for (const line of markdown.split("\n")) {
    const partMatch = line.match(/^## 파트 ([ABC])\b/);
    if (partMatch) {
      part = partMatch[1].toLowerCase();
      continue;
    }
    if (!part || !line.startsWith("|")) continue;
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    const rank = Number(cells[0]);
    if (!Number.isInteger(rank) || rank < 1 || rank > 100) continue;
    const text = part === "a" ? cells[1] : cells[2];
    if (!text) continue;
    pains.push({
      id: `pain:${part}-${String(rank).padStart(3, "0")}`,
      part,
      rank,
      text,
    });
  }
  return pains;
}

const parsed = parsePains(md);
for (const part of ["a", "b", "c"]) {
  const rows = parsed.filter((p) => p.part === part);
  const ranks = new Set(rows.map((p) => p.rank));
  if (rows.length !== 100 || ranks.size !== 100) {
    throw new Error(`파트 ${part} 고민이 100개가 아니다: ${rows.length}개`);
  }
}

// ---------- ⑨에서 만들 카드 ----------
// 브리프 5장 ⑨ 목록 + 육아 거리(파트 C 상위권이라 검수 대상으로 추가 제안).
// related는 카드가 생기기 전까지 검색에서 이어줄 지금 있는 화면이다.
const PLANNED = [
  ["혼인신고 시점", "route", "#/home", "홈 순서 경고"],
  ["부모 지원(증여·차용)", "card", "fund-plan", "자금조달계획서 카드"],
  ["전세대출 보유자 취득 제한", "route", "#/me/money/hasJeonseLoan", "내 정보 전세대출 보유 입력"],
  // 부모 근처 카드는 따로 두지 않고 거리 카드 하나로 합쳤다(⑨ 검수 수정).
  ["두 직장과 부모 집, 거리 읽는 법", "route", "#/me/qual/workMine", "내 정보 직장 입력"],
];
const PLANNED_LABELS = new Set(PLANNED.map(([label]) => label));

// ⑨에서 이미 만든 카드. 검수 표·규칙의 next: 표기가 이 이름이면
// 카드 답할 곳으로 바꾼다. 카드가 생길 때마다 여기에 옮긴다.
const COMPLETED_CARDS = {
  "대출 한도 네 항": "loan-four-caps",
  "월 원리금 감당": "monthly-repayment",
  "실거래 괴리 읽는 법": "transaction-gap",
};
// 합쳐진 카드의 옛 이름.
const PLANNED_LABEL_ALIASES = {
  "두 직장 거리 읽는 법": "두 직장과 부모 집, 거리 읽는 법",
  "부모 근처·육아 거리": "두 직장과 부모 집, 거리 읽는 법",
};

// 개념 → ⑨ 카드. 개념 대표 카드가 없는 빈칸 중 ⑨에서 채울 것만 잇는다.
const CONCEPT_TO_PLANNED = {
  "concept:marriage-registration": "혼인신고 시점",
  "concept:parent-support": "부모 지원(증여·차용)",
  "concept:gift-family-loan": "부모 지원(증여·차용)",
  "concept:couple-work-distance": "두 직장과 부모 집, 거리 읽는 법",
  "concept:jeonse-loan-holder-restriction": "전세대출 보유자 취득 제한",
  "concept:childcare-distance": "두 직장과 부모 집, 거리 읽는 법",
};

// ---------- 개념 자동 태깅 ----------
// 개념 이름·별칭 부분일치 + 아래 추가 키워드. 짧거나 흔한 이름(돈·나이·
// 지역 등)은 오탐이 많아 키워드로만 잡는다. '양가'는 분양가·부양가족에
// 걸리므로 앞에 분/부가 붙으면 제외한다(브리프 4.9 오탐 사례).
const TAG_KEYWORDS = {
  "concept:ltv": ["LTV"],
  "concept:dsr": ["DSR"],
  "concept:dti": ["DTI"],
  "concept:loan-cap-by-price": ["가격 상한", "주택가격 상한", "6억 미만", "6억 이하", "구간별 대출 상한", "가격별 상한"],
  "concept:bang-gongje": ["방공제", "최우선변제"],
  "concept:regulated-area": ["규제지역", "투기과열", "조정대상", "비규제"],
  "concept:land-permit": ["토지거래허가", "토허"],
  "concept:credit-over-1eok": ["신용대출 1억", "1억원 초과"],
  "concept:jeonse-loan-holder-restriction": ["전세대출 보유"],
  "concept:move-in-obligation": ["전입의무", "전입 의무", "실거주 의무", "실거주의무"],
  "concept:required-cash": ["필요현금", "현금 부족", "시드", "씨드", "자기자금", "자금 부족"],
  "concept:purchase-ceiling": ["매수 상한", "살 수 있는 집값", "얼마까지 사", "역산"],
  "concept:shortfall": ["부족분", "모자라", "부족해"],
  "concept:closing-costs": ["부대비용", "법무사", "등기비용"],
  "concept:acquisition-tax": ["취득세"],
  "concept:rural-special-tax": ["농특세", "농어촌특별세"],
  "concept:brokerage-fee": ["중개보수", "중개수수료", "복비"],
  "concept:deposit": ["계약금"],
  "concept:monthly-saving": ["월 저축", "모으", "모아"],
  "concept:maintenance-fee": ["관리비"],
  "concept:repair-fund": ["장기수선충당금", "장충금"],
  "concept:holding-tax": ["보유세", "종부세", "재산세"],
  "concept:capital-gain-tax": ["양도세", "양도차익", "비과세", "이월과세"],
  "concept:housing-tax-deduction": ["연말정산", "소득공제", "배우자 공제"],
  "concept:prepayment-fee": ["중도상환"],
  "concept:jeonse-wolse-conversion": ["전환율", "월세가", "월세로", "월세 살", "월세방", "월세 물건"],
  "concept:jeonse-ratio": ["전세가율"],
  "concept:transaction-gap": ["실거래", "호가"],
  "concept:policy-loan": ["정책대출", "기금대출", "소득 기준", "소득증빙", "신고소득", "소득 산정", "서류", "사전확인"],
  "concept:didimdol": ["디딤돌"],
  "concept:bogeumjari": ["보금자리"],
  "concept:baby-special": ["신생아 특례", "신생아특공", "신생아 대출"],
  "concept:youth-dream-loan": ["주택드림"],
  "concept:beotimmok": ["버팀목", "보증금 80%"],
  "concept:seoul-newlywed-interest": ["서울시 신혼", "이자지원", "신혼 전세대출 연장"],
  "concept:bank-jeonse-loan": ["은행 전세대출", "전세대출"],
  "concept:mci-mcg": ["MCI", "MCG"],
  "concept:hug-guarantee": ["HUG", "반환보증", "보증보험", "보증기관", "전세보험"],
  "concept:interest-rate-type": ["고정금리", "변동금리", "혼합형", "주기형", "금리 구간", "우대금리", "특례금리"],
  "concept:credit-loan": ["신용대출", "마이너스통장", "신용점수", "연체 기록"],
  "concept:youth-wolse-support": ["청년월세", "월세 지원"],
  "concept:cheongyak": ["청약"],
  "concept:newlywed-special": ["신혼특공", "신혼부부 특별공급", "공공분양 신혼"],
  "concept:first-home-special": ["생애최초 특공", "생애최초 특별공급", "특별공급"],
  "concept:cheongyak-points": ["가점"],
  "concept:first-rank": ["1순위", "거주기간", "우선공급"],
  "concept:cheongyak-account": ["청약통장", "예치금", "납입"],
  "concept:no-rank-cheongyak": ["무순위", "줍줍"],
  "concept:rewin-restriction": ["재당첨"],
  "concept:resale-restriction": ["전매"],
  "concept:interim-payment": ["중도금"],
  "concept:first-home": ["생애최초"],
  "concept:newlywed": ["신혼", "혼인 7년", "7년 기한"],
  "concept:marriage-registration": ["혼인신고", "신고하면", "신고 전", "신고 후", "신고만", "결혼예정자", "예비신혼", "등본"],
  "concept:childbirth": ["출산", "임신", "아기", "아이 계획", "자녀", "육아휴직", "육휴"],
  "concept:combined-income": ["합산소득", "합산 소득", "부부합산", "합산하면", "합산 초과", "맞벌이"],
  "concept:no-home": ["무주택", "주택수", "주택 수", "유주택", "세대원", "세대분리", "세대주"],
  "concept:existing-debt": ["기존 대출", "기존대출"],
  "concept:net-assets": ["순자산", "자산심사", "자산 심사", "자산에서", "자산 기준", "자산 초과"],
  "concept:age": ["나이", "연령", "만 30세", "만 34세", "60세 이상"],
  "concept:sale-contract": ["매매계약", "특약", "계약서"],
  "concept:fund-plan": ["자금조달계획", "자금출처", "소명"],
  "concept:title-registration": ["명의"],
  "concept:gift-family-loan": ["증여", "차용", "차입"],
  "concept:registry-title": ["등기부", "근저당", "선순위", "압류", "권리관계"],
  "concept:closing-execution": ["잔금"],
  "concept:refinance": ["대환", "갈아타기"],
  "concept:pre-screening": ["사전심사", "가심사", "사전확인"],
  "concept:site-visit": ["임장", "현장", "체력", "로얄동", "부동산", "인테리어", "약속"],
  "concept:non-apartment": ["빌라", "오피스텔", "다세대", "연립"],
  "concept:valuation-price": ["감정가", "시세", "담보평가"],
  "concept:station-walk": ["역세권", "역 도보", "호선", "GTX", "트램"],
  "concept:hill": ["언덕"],
  "concept:parking": ["주차"],
  "concept:household-count": ["세대수", "단지 규모"],
  "concept:school": ["학군", "학교", "초등학교"],
  "concept:couple-work-distance": ["직장 거리", "출퇴근", "직장 근처", "직장이 멀", "통근", "광역버스", "편도", "퇴근", "직장"],
  "concept:defect": ["하자", "결로", "누수", "곰팡이", "층간소음", "수압"],
  "concept:jeonse-expiry": ["전세 만기", "만기", "연장", "갱신"],
  "concept:monthly-repayment": ["월 원리금", "원리금", "월상환", "월 상환", "상환 부담", "감당"],
  "concept:parent-support": ["부모", "친정", "시댁", "어머니께", "엄마집", "본가", "간섭", "고부"],
  "concept:region-choice": ["서울", "경기"],
  "concept:marriage-tax-credit": ["세액공제", "혼인지원금", "결혼세액공제"],
  "concept:childcare-distance": ["육아", "부모 근처", "친정", "시댁", "엄마집"],
  "concept:jeonse-fraud": ["전세사기", "역전세", "보증금 반환", "보증금 늦게", "사기꾼", "경매", "임차권", "소송", "변호사"],
  "concept:cliff": ["절벽", "살짝 넘", "경계"],
  "concept:order": ["순서", "먼저", "타이밍"],
  "concept:veto": ["반대", "거부"],
  "concept:total-cost": ["총비용", "기회비용", "숨은 비용"],
  "concept:exit": ["팔 때", "매도", "출구"],
  "concept:axis-money": ["묶는", "영끌"],
  "concept:axis-work": ["실 소요시간", "광역버스", "편도"],
  "concept:axis-timing": ["타이밍"],
  "concept:axis-path": ["전세로 갈지", "전세 살다", "전세 매물", "매물", "왜 전세 가냐", "전세 한 번 더", "몸테크"],
  "concept:axis-region": ["어디인가", "어디를 봐야", "중간 지역", "후보"],
};

// 이름·별칭 자동 매칭에서 빼는 개념(흔한 말이라 오탐이 많다).
const NO_AUTO_LABEL = new Set([
  "concept:axis-money",
  "concept:axis-work",
  "concept:axis-timing",
  "concept:axis-path",
  "concept:axis-region",
  "concept:age",
  "concept:region-choice",
  "concept:newlywed",
  "concept:cheongyak",
  "concept:deposit",
  "concept:closing-execution",
  "concept:title-registration",
  "concept:parent-support",
  "concept:childcare-distance",
  "concept:couple-work-distance",
  "concept:monthly-repayment",
  "concept:marriage-registration",
  "concept:combined-income",
  "concept:no-home",
  "concept:net-assets",
  "concept:bank-jeonse-loan",
  "concept:interest-rate-type",
  "concept:credit-loan",
  "concept:childbirth",
  "concept:jeonse-expiry",
  "concept:site-visit",
  "concept:order",
  "concept:veto",
  "concept:exit",
  "concept:cliff",
  "concept:total-cost",
  "concept:required-cash",
  "concept:shortfall",
  "concept:monthly-saving",
  "concept:valuation-price",
  "concept:school",
  "concept:defect",
  "concept:household-count",
  "concept:station-walk",
  "concept:hill",
  "concept:parking",
]);

function autoTag(text) {
  const tags = [];
  for (const concept of Object.values(CONCEPTS)) {
    // 축 개념은 이름이 흔한 말이라 키워드로만 잡는다(NO_AUTO_LABEL).
    const keywords = [...(TAG_KEYWORDS[concept.id] ?? [])];
    if (!NO_AUTO_LABEL.has(concept.id)) {
      keywords.push(concept.label, ...concept.aliases);
    }
    const hit = keywords.some((kw) => kw.length >= 2 && text.includes(kw));
    if (hit) tags.push(concept.id);
  }
  // 양가(부모 양쪽)는 분양가·부양가족 오탐을 빼고 따로 잡는다.
  if (/(^|[^분부])양가/.test(text) && !tags.includes("concept:parent-support")) {
    tags.push("concept:parent-support");
  }
  return tags.slice(0, 5);
}

// ---------- 답할 곳 ----------
// 표기: card:<카드 id> · route:<주소>|<이름> · next:<⑨ 카드 이름> · out(범위 밖)
// 끝에 ?를 붙이면 자신 없음 표시(검수 표에 남는다).
function parseAnswer(shorthand) {
  const uncertain = shorthand.endsWith("?");
  const body = uncertain ? shorthand.slice(0, -1) : shorthand;
  let answer;
  if (body === "out") answer = { kind: "out-of-scope" };
  else if (body.startsWith("card:")) answer = { kind: "card", cardId: body.slice(5) };
  else if (body.startsWith("next:")) {
    const label = PLANNED_LABEL_ALIASES[body.slice(5)] ?? body.slice(5);
    // 이미 만든 카드는 카드 답할 곳으로 바꾼다(⑨).
    answer = COMPLETED_CARDS[label]
      ? { kind: "card", cardId: COMPLETED_CARDS[label] }
      : { kind: "next-step", planned: label };
  }
  else if (body.startsWith("route:")) {
    const [route, label] = body.slice(6).split("|");
    answer = { kind: "route", route, label };
  } else throw new Error(`답할 곳 표기를 읽을 수 없다: ${shorthand}`);
  if (answer.kind === "next-step" && !PLANNED_LABELS.has(answer.planned)) {
    throw new Error(`⑨ 카드 목록에 없는 이름: ${answer.planned}`);
  }
  return { answer, uncertain };
}

// 파트별 상위 30개 검수 표. 자동 규칙보다 먼저 적용한다.
// 집값 전망·관계 갈등·임장 실무처럼 앱이 답할 수 없는 고민은 범위 밖으로
// 두고, 비슷해 보이는 카드로 보내지 않는다.
const CURATED = {
  // 파트 A 1~30
  "pain:a-001": "card:loan-four-caps", // ⑨ 검수 수정: LTV만 본 계산은 네 항 카드
  "pain:a-002": "card:existing-debt",
  "pain:a-003": "route:#/ways|방법 경로 비교",
  "pain:a-004": "next:월 원리금 감당",
  "pain:a-005": "card:policy-loans",
  "pain:a-006": "next:혼인신고 시점?",
  "pain:a-007": "next:혼인신고 시점",
  "pain:a-008": "card:policy-loans?",
  "pain:a-009": "card:policy-loans?",
  "pain:a-010": "card:policy-loans",
  "pain:a-011": "card:deposit-cash?",
  "pain:a-012": "card:cheongyak-points",
  "pain:a-013": "card:newlywed-special",
  "pain:a-014": "card:first-special",
  "pain:a-015": "card:baby",
  "pain:a-016": "card:baby",
  "pain:a-017": "card:baby",
  "pain:a-018": "card:baby",
  "pain:a-019": "card:refinance?",
  "pain:a-020": "card:mci",
  "pain:a-021": "card:mci",
  "pain:a-022": "card:fixed-rate",
  "pain:a-023": "card:fixed-rate",
  "pain:a-024": "next:부모 지원(증여·차용)",
  "pain:a-025": "card:fund-plan",
  "pain:a-026": "card:jeonse-alt",
  "pain:a-027": "card:jeonse-alt",
  "pain:a-028": "card:hug?",
  "pain:a-029": "card:hug",
  "pain:a-030": "card:hug",
  // 파트 B 1~30
  "pain:b-001": "card:jeonse-switch",
  "pain:b-002": "route:#/ways|방법 경로 비교?",
  "pain:b-003": "route:#/home|홈 지역 비교?",
  "pain:b-004": "out",
  "pain:b-005": "next:월 원리금 감당?", // ⑨ 검수 수정: 전망은 답하지 않되 버틸 수 있는지는 월 원리금
  "pain:b-006": "route:#/home|홈 지역 비교?",
  "pain:b-007": "next:월 원리금 감당",
  "pain:b-008": "route:#/ways/jeonse|전세·월세 경로?",
  "pain:b-009": "card:jeonse-switch",
  "pain:b-010": "card:hug",
  "pain:b-011": "route:#/ways|방법 경로 비교",
  "pain:b-012": "route:#/home|홈 지역 비교?",
  "pain:b-013": "next:두 직장 거리 읽는 법",
  "pain:b-014": "route:#/ways/jeonse|전세·월세 경로", // ⑨ 검수 수정: 범위 밖 아님
  "pain:b-015": "next:두 직장 거리 읽는 법",
  "pain:b-016": "route:#/home|홈 상한 판정?",
  "pain:b-017": "route:#/home|홈 지역 비교",
  "pain:b-018": "card:deposit-cash?",
  "pain:b-019": "card:policy-loans?",
  "pain:b-020": "route:#/home|홈 지역 비교?",
  "pain:b-021": "next:두 직장 거리 읽는 법",
  "pain:b-022": "card:hug",
  "pain:b-023": "card:wolse-compare",
  "pain:b-024": "next:두 직장 거리 읽는 법",
  "pain:b-025": "route:#/ways|방법 경로 비교?",
  "pain:b-026": "route:#/home|홈 지역 비교?",
  "pain:b-027": "card:jeonse-switch",
  "pain:b-028": "next:두 직장 거리 읽는 법",
  "pain:b-029": "card:hug",
  "pain:b-030": "card:four-eok?",
  // 파트 C 1~30
  "pain:c-001": "next:혼인신고 시점",
  "pain:c-002": "out?",
  "pain:c-003": "next:혼인신고 시점",
  "pain:c-004": "card:joint-name?",
  "pain:c-005": "next:혼인신고 시점?",
  "pain:c-006": "next:부모 지원(증여·차용)?",
  "pain:c-007": "card:newlywed-special",
  "pain:c-008": "next:부모 지원(증여·차용)?",
  "pain:c-009": "card:jeonse-alt",
  "pain:c-010": "out?",
  "pain:c-011": "out?",
  "pain:c-012": "card:first-tax",
  "pain:c-013": "next:혼인신고 시점",
  "pain:c-014": "out?",
  "pain:c-015": "next:혼인신고 시점?",
  "pain:c-016": "next:부모 지원(증여·차용)",
  "pain:c-017": "out?",
  "pain:c-018": "next:두 직장과 부모 집, 거리 읽는 법?", // ⑨ 검수 수정: 거리 카드로 합침
  "pain:c-019": "next:혼인신고 시점?",
  "pain:c-020": "card:joint-name?",
  "pain:c-021": "next:부모 지원(증여·차용)?",
  "pain:c-022": "card:holding-tax?",
  "pain:c-023": "out",
  "pain:c-024": "out?",
  "pain:c-025": "card:cheongyak-couple-duplicate",
  "pain:c-026": "card:joint-name?", // ⑨ 검수 수정: 공동명의 카드 + 혼인신고 시점(9b 연결)
  "pain:c-027": "next:혼인신고 시점?",
  "pain:c-028": "out",
  "pain:c-029": "next:부모 지원(증여·차용)",
  "pain:c-030": "next:두 직장과 부모 집, 거리 읽는 법?", // ⑨ 검수 수정: 거리 카드로 합침
};

// 상위 90개 밖 210개의 자동 답할 곳 규칙. 위에서부터 먼저 걸리는 규칙을 쓴다.
// 범위 밖(집값 전망·관계·임장 실무·투자 수익 비교)을 먼저 걸러
// 비슷해 보이는 카드로 보내지 않는다.
const ANSWER_RULES = [
  [/집값.*(상승|전망|오를|내려|열차|떨어)|가격이 내려|오를까|상승|하락|호재|미래가치|신축빨|투자.*수익|주식|코인|운용/, "out"],
  [/간섭|갈등|서운|힘의 균형|조율에 지|예단|혼수|용돈|시집살이|감사 표현|고부/, "out"],
  [/임장|전화임장|운동화|냄새|곰팡이|마스크|예쁜 집|인테리어|수압|결로|누수|층간소음/, "out"],
  [/혼인신고|신고하면|신고 전|신고 후|신고만|결혼예정자|예비신혼|사실혼|세액공제|혼인지원금|혼인 증명|혼인기간/, "next:혼인신고 시점"],
  [/무주택|세대분리|세대원/, "card:cheongyak-first-rank"],
  [/가점|추첨/, "card:cheongyak-points"],
  [/청약통장|예치금|납입|주택드림/, "card:cheongyak-monthly"],
  [/중도금|발코니/, "card:cheongyak-cash"],
  [/주양육자|육아 도움|육아도움|부모 근처|엄마집 근처|이모님|도움 거리/, "next:부모 근처·육아 거리"],
  [/부모|친정|시댁|(?<![분부])양가|어머니|엄마집|본가/, "next:부모 지원(증여·차용)"],
  [/증여|차용|차입/, "next:부모 지원(증여·차용)"],
  [/출퇴근|직장 거리|직장 근처|직장이 멀|장거리|주말부부|셔틀버스|순환근무|광역버스|편도|퇴근|하루 \d시간/, "next:두 직장 거리 읽는 법"],
  [/월 원리금|원리금|월상환|월 상환|상환 부담|감당할 수|감당/, "next:월 원리금 감당"],
  [/실거래|호가.*괴리|괴리/, "next:실거래 괴리 읽는 법"],
  [/전세대출 보유/, "next:전세대출 보유자 취득 제한"],
  [/전입의무|전입 의무/, "card:policy-loans"],
  [/LTV|DTI|가격 상한|주택가격|구간별 대출 상한/, "next:대출 한도 네 항"],
  [/방공제|MCI|MCG|최우선변제/, "card:mci"],
  [/DSR|기존 ?대출|신용대출|마이너스통장/, "card:existing-debt"],
  [/신생아/, "card:baby"],
  [/보금자리/, "card:bogeum"],
  [/디딤돌|정책대출|자산심사|자산 심사|순자산|기금e든든|사전심사|가심사|사전확인|서류|소득증빙|신고소득|소득 산정/, "card:policy-loans"],
  [/대환|갈아타기|중도상환/, "card:refinance"],
  [/고정|변동|혼합형|주기형|금리/, "card:fixed-rate"],
  [/버팀목|전세대출|전세자금/, "card:jeonse-alt"],
  [/HUG|반환보증|보증보험|전세사기|사기|보증금 반환|보증금.*늦|후임 세입자|선순위|근저당|압류|확정일자|임차권/, "card:hug"],
  [/월세/, "card:wolse-compare"],
  [/전세.*매수|매수.*전세|전세.*매매|매매.*전세|전환/, "card:jeonse-switch"],
  [/자금조달계획|자금출처|소명/, "card:fund-plan"],
  [/공동명의|단독명의|명의/, "card:joint-name"],
  [/집값 외|총비용/, "card:total-cash"],
  [/부대비용|법무사|중개보수|중개수수료|복비/, "card:closing-costs"],
  [/취득세|생애최초.*감면|감면.*추징|농특세|교육세/, "card:first-tax"],
  [/종부세|보유세|재산세/, "card:holding-tax"],
  [/양도세|양도차익|비과세|이월과세/, "card:capital-gain"],
  [/연말정산|소득공제/, "card:tax-deduction"],
  [/관리비|공과금/, "card:monthly-fees"],
  [/계약금|잔금|이체한도/, "card:deposit-cash"],
  [/필요현금|현금.*부족|시드|씨드|자기자금|역산/, "card:total-cash"],
  [/무순위|줍줍/, "card:cheongyak-no-rank"],
  [/부적격/, "card:cheongyak-ineligible"],
  [/예비당첨|동호추첨/, "card:cheongyak-reserve"],
  [/재당첨|전매|실거주의무|묶이/, "card:cheongyak-lock"],
  [/중복 ?청약|각자 청약/, "card:cheongyak-couple-duplicate"],
  [/신혼특공|신혼부부 특별공급|신혼희망타운|공공분양/, "card:newlywed-special"],
  [/특별공급|생애최초/, "card:first-special"],
  [/1순위|주택수|세대주|거주기간/, "card:cheongyak-first-rank"],
  [/청약/, "card:cheongyak-cash"],
  [/빌라|오피스텔|다세대|연립/, "card:villa-loan"],
  [/토지거래허가|토허/, "card:land-permit"],
  [/단지/, "route:#/find|집 찾기 후보"],
  [/전세|매매|매수/, "route:#/ways|방법 경로 비교"],
  [/서울|경기|지역|어디/, "route:#/home|홈 지역 비교"],
];

function autoAnswer(text, tags) {
  for (const [pattern, shorthand] of ANSWER_RULES) {
    if (pattern.test(text)) return parseAnswer(shorthand);
  }
  // 규칙에 안 걸리면 태그된 개념의 대표 카드, 없으면 ⑨ 카드로 잇는다.
  for (const tag of tags) {
    const concept = CONCEPTS[tag];
    if (concept?.card) {
      return parseAnswer(`card:${concept.card.replace(/^card:/, "")}`);
    }
  }
  for (const tag of tags) {
    const planned = CONCEPT_TO_PLANNED[tag];
    if (planned) return parseAnswer(`next:${planned}`);
  }
  return parseAnswer("out");
}

// ---------- 생성 ----------
const pains = parsed.map((pain) => {
  const concepts = autoTag(pain.text);
  const curated = CURATED[pain.id];
  const { answer, uncertain } = curated
    ? parseAnswer(curated)
    : autoAnswer(pain.text, concepts);
  return {
    ...pain,
    concepts,
    answer,
    reviewed: pain.rank <= 30,
    ...(uncertain ? { uncertain: true } : {}),
  };
});

const reviewed = pains.filter((p) => p.reviewed);
if (reviewed.length !== 90) throw new Error(`검수 대상이 90개가 아니다: ${reviewed.length}`);
for (const pain of reviewed) {
  if (!CURATED[pain.id]) throw new Error(`상위 90 검수 표에 없다: ${pain.id}`);
}

const answerText = (answer) =>
  answer.kind === "card"
    ? `card:${answer.cardId}`
    : answer.kind === "route"
      ? `${answer.route} (${answer.label})`
      : answer.kind === "next-step"
        ? `⑨로 · ${answer.planned} 카드`
        : "범위 밖";

const painsTs = `// 정보 연결층 ⑧: 고민 연결. scripts/generate-pains.mjs가
// docs/research/newlywed-demand-300.md에서 생성한다. 직접 고치지 말고
// 생성 스크립트의 검수 표(CURATED)·규칙을 고쳐 다시 생성한다.
//
// 고민 300개(파트 A 대출·자금·청약, B 지역·직장거리·전세 vs 매수,
// C 시기·부모·계약·육아·세금 각 100개)에 개념 태그와 답할 곳을 붙였다.
// 파트별 상위 30개(총 90개)는 사람이 검수했고(reviewed), 자신 없는
// 항목은 uncertain으로 표시했다. 나머지 210개는 자동 규칙 결과다.
// 답할 곳이 아직 없는 고민은 '⑨로'(next-step), 집값 전망처럼 앱이
// 답할 수 없는 고민은 '범위 밖'(out-of-scope)으로 둔다. 비슷해 보이는
// 아무 카드로 보내지 않는다.

export type PainAnswer =
  | { kind: "card"; cardId: string }
  | { kind: "route"; route: string; label: string }
  | { kind: "next-step"; planned: string }
  | { kind: "out-of-scope" };

export interface Pain {
  id: string;
  part: "a" | "b" | "c";
  rank: number;
  /** 수요 조사 원문 문장 */
  text: string;
  /** 개념 태그(concept: ID) */
  concepts: string[];
  answer: PainAnswer;
  /** 파트별 상위 30개 검수 대상이면 true */
  reviewed: boolean;
  /** 검수했지만 자신 없는 항목 */
  uncertain?: true;
}

/**
 * ⑨에서 만들 카드와, 카드가 생기기 전까지 검색에서 이어줄 지금 있는
 * 관련 화면. 검색은 이 카드를 '준비 중'으로 보여준다.
 */
export const PLANNED_CARDS: {
  label: string;
  related: { kind: "card" | "route"; target: string; label: string };
}[] = ${JSON.stringify(
  PLANNED.map(([label, kind, target, relatedLabel]) => ({
    label,
    related: { kind, target, label: relatedLabel },
  })),
  null,
  2,
)};

export const PAINS: Pain[] = ${JSON.stringify(pains, null, 2)};

/** 검수 대상(파트별 상위 30개) 고민만. */
export const REVIEWED_PAINS: Pain[] = PAINS.filter((p) => p.reviewed);
`;
writeFileSync(`${root}src/ontology/pains.ts`, painsTs);

const conceptLabel = (id) => CONCEPTS[id]?.label ?? id;
const reviewMd = `# 고민 상위 90 검수 표 (⑧)

scripts/generate-pains.mjs가 생성한다. 수요 조사 300개 중 파트별 상위
30개씩, 총 90개의 개념 태그와 답할 곳이다. 자동 태깅은 후보일 뿐이라
이 표로 검수한다. 답할 곳이 없으면 '⑨로', 앱이 답할 수 없으면
'범위 밖'으로 뒀다. '자신 없음' 표시가 있는 항목은 판단이 갈릴 수
있는 것이라 먼저 봐주면 된다.

${["a", "b", "c"]
  .map((part) => {
    const title = {
      a: "파트 A 대출·자금·청약",
      b: "파트 B 지역·직장거리·전세 vs 매수",
      c: "파트 C 시기·부모·계약·육아·세금",
    }[part];
    const rows = reviewed
      .filter((p) => p.part === part)
      .map(
        (p) =>
          `| ${p.rank} | ${p.text} | ${p.concepts.map(conceptLabel).join(", ") || "없음"} | ${answerText(p.answer)} | ${p.uncertain ? "자신 없음" : ""} |`,
      )
      .join("\n");
    return `## ${title}\n\n| 순위 | 고민 | 개념 태그 | 답할 곳 | 표시 |\n|---:|---|---|---|---|\n${rows}`;
  })
  .join("\n\n")}
`;
writeFileSync(`${root}docs/research/pain-review-top90.md`, reviewMd);

const counts = {};
for (const p of pains) counts[p.answer.kind] = (counts[p.answer.kind] ?? 0) + 1;
console.log(`고민 ${pains.length}개 생성`, counts);
console.log(
  `검수 90개 중 자신 없음 ${reviewed.filter((p) => p.uncertain).length}개`,
);
