// 정보 연결층 ⑧: 고민 연결. scripts/generate-pains.mjs가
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
}[] = [
  {
    "label": "혼인신고 시점",
    "related": {
      "kind": "route",
      "target": "#/home",
      "label": "홈 순서 경고"
    }
  },
  {
    "label": "부모 지원(증여·차용)",
    "related": {
      "kind": "card",
      "target": "fund-plan",
      "label": "자금조달계획서 카드"
    }
  },
  {
    "label": "두 직장 거리 읽는 법",
    "related": {
      "kind": "route",
      "target": "#/me/qual/workMine",
      "label": "내 정보 직장 입력"
    }
  },
  {
    "label": "월 원리금 감당",
    "related": {
      "kind": "card",
      "target": "loan-rank",
      "label": "대출 방식 순위 카드"
    }
  },
  {
    "label": "실거래 괴리 읽는 법",
    "related": {
      "kind": "route",
      "target": "#/find",
      "label": "집 찾기 후보 실거래 괴리"
    }
  },
  {
    "label": "대출 한도 네 항",
    "related": {
      "kind": "route",
      "target": "#/home",
      "label": "홈 왜 이 상한인가요"
    }
  },
  {
    "label": "전세대출 보유자 취득 제한",
    "related": {
      "kind": "route",
      "target": "#/me/money/hasJeonseLoan",
      "label": "내 정보 전세대출 보유 입력"
    }
  },
  {
    "label": "부모 근처·육아 거리",
    "related": {
      "kind": "route",
      "target": "#/home",
      "label": "홈 상황 판정"
    }
  }
];

export const PAINS: Pain[] = [
  {
    "id": "pain:a-001",
    "part": "a",
    "rank": 1,
    "text": "LTV만 보고 계산했는데 실제 대출 한도가 훨씬 적게 나와요",
    "concepts": [
      "concept:ltv"
    ],
    "answer": {
      "kind": "card",
      "cardId": "existing-debt"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-002",
    "part": "a",
    "rank": 2,
    "text": "기존 신용대출·마이너스통장 때문에 DSR 한도가 급감해요",
    "concepts": [
      "concept:dsr",
      "concept:credit-loan"
    ],
    "answer": {
      "kind": "card",
      "cardId": "existing-debt"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-003",
    "part": "a",
    "rank": 3,
    "text": "전세로 갈지 매매할지 청약 기다릴지 결정이 안 돼요",
    "concepts": [
      "concept:cheongyak",
      "concept:axis-path"
    ],
    "answer": {
      "kind": "route",
      "route": "#/ways",
      "label": "방법 경로 비교"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-004",
    "part": "a",
    "rank": 4,
    "text": "영끌하면 월 원리금을 감당할 수 있을지 모르겠어요",
    "concepts": [
      "concept:monthly-repayment",
      "concept:axis-money"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "월 원리금 감당"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-005",
    "part": "a",
    "rank": 5,
    "text": "부부합산 소득이 정책대출 기준을 살짝 넘어요",
    "concepts": [
      "concept:policy-loan",
      "concept:combined-income",
      "concept:cliff"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-006",
    "part": "a",
    "rank": 6,
    "text": "맞벌이라 합산하면 오히려 대출·청약에서 불리해요(결혼 페널티)",
    "concepts": [
      "concept:cheongyak",
      "concept:combined-income"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:a-007",
    "part": "a",
    "rank": 7,
    "text": "혼인신고를 미루는 게 청약·대출에 유리한지 모르겠어요",
    "concepts": [
      "concept:cheongyak",
      "concept:marriage-registration"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-008",
    "part": "a",
    "rank": 8,
    "text": "자산심사에서 전세보증금·차·주식 합산으로 초과돼요",
    "concepts": [
      "concept:net-assets"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:a-009",
    "part": "a",
    "rank": 9,
    "text": "소득은 되는데 자산에서 걸려 대출이 안 나와요",
    "concepts": [
      "concept:net-assets"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:a-010",
    "part": "a",
    "rank": 10,
    "text": "디딤돌·보금자리·신생아·시중은행 중 뭐가 유리한지 모르겠어요",
    "concepts": [
      "concept:didimdol",
      "concept:bogeumjari"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-011",
    "part": "a",
    "rank": 11,
    "text": "현금·시드가 부족해 계약금·잔금을 어떻게 맞출지 모르겠어요",
    "concepts": [
      "concept:required-cash",
      "concept:shortfall",
      "concept:deposit",
      "concept:closing-execution"
    ],
    "answer": {
      "kind": "card",
      "cardId": "deposit-cash"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:a-012",
    "part": "a",
    "rank": 12,
    "text": "청약 가점이 낮아 당첨 가능성이 있는지 모르겠어요",
    "concepts": [
      "concept:cheongyak",
      "concept:cheongyak-points"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-points"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-013",
    "part": "a",
    "rank": 13,
    "text": "무자녀인데 신혼특공에 넣는 게 의미 있는지 모르겠어요",
    "concepts": [
      "concept:newlywed-special",
      "concept:newlywed",
      "concept:childbirth"
    ],
    "answer": {
      "kind": "card",
      "cardId": "newlywed-special"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-014",
    "part": "a",
    "rank": 14,
    "text": "생애최초 특공과 신혼특공 중 어디에 통장을 던질지 고민이에요",
    "concepts": [
      "concept:newlywed-special",
      "concept:first-home-special",
      "concept:first-home",
      "concept:newlywed"
    ],
    "answer": {
      "kind": "card",
      "cardId": "first-special"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-015",
    "part": "a",
    "rank": 15,
    "text": "신생아 특례 자격이 되는지 소득·자산 경계가 헷갈려요",
    "concepts": [
      "concept:baby-special",
      "concept:cliff"
    ],
    "answer": {
      "kind": "card",
      "cardId": "baby"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-016",
    "part": "a",
    "rank": 16,
    "text": "출산 2년 기한을 놓칠까 봐 매수·대환 시점이 고민이에요",
    "concepts": [
      "concept:childbirth",
      "concept:refinance"
    ],
    "answer": {
      "kind": "card",
      "cardId": "baby"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-017",
    "part": "a",
    "rank": 17,
    "text": "임신 중인데 신생아 특례를 받을 수 있는지 모르겠어요",
    "concepts": [
      "concept:baby-special",
      "concept:childbirth"
    ],
    "answer": {
      "kind": "card",
      "cardId": "baby"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-018",
    "part": "a",
    "rank": 18,
    "text": "맞벌이 신생아 특례 합산 2억·각자 1.3억 조건이 헷갈려요",
    "concepts": [
      "concept:baby-special",
      "concept:combined-income"
    ],
    "answer": {
      "kind": "card",
      "cardId": "baby"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-019",
    "part": "a",
    "rank": 19,
    "text": "기존 대출을 신생아 특례로 대환하면 한도 초과분을 어떻게 할지 고민이에요",
    "concepts": [
      "concept:baby-special",
      "concept:existing-debt",
      "concept:refinance"
    ],
    "answer": {
      "kind": "card",
      "cardId": "refinance"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:a-020",
    "part": "a",
    "rank": 20,
    "text": "방공제 때문에 한도가 수천만 원 줄어요",
    "concepts": [
      "concept:bang-gongje"
    ],
    "answer": {
      "kind": "card",
      "cardId": "mci"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-021",
    "part": "a",
    "rank": 21,
    "text": "MCI·MCG 가입으로 방공제를 없앨 수 있는지 은행마다 말이 달라요",
    "concepts": [
      "concept:bang-gongje",
      "concept:mci-mcg"
    ],
    "answer": {
      "kind": "card",
      "cardId": "mci"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-022",
    "part": "a",
    "rank": 22,
    "text": "스트레스 DSR 때문에 변동금리 한도가 더 줄어요",
    "concepts": [
      "concept:dsr",
      "concept:interest-rate-type"
    ],
    "answer": {
      "kind": "card",
      "cardId": "fixed-rate"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-023",
    "part": "a",
    "rank": 23,
    "text": "고정·변동·혼합·주기형 중 뭘 골라야 할지 모르겠어요",
    "concepts": [
      "concept:interest-rate-type"
    ],
    "answer": {
      "kind": "card",
      "cardId": "fixed-rate"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-024",
    "part": "a",
    "rank": 24,
    "text": "부모님 도움을 증여로 받을지 차용으로 할지 고민이에요",
    "concepts": [
      "concept:gift-family-loan",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-025",
    "part": "a",
    "rank": 25,
    "text": "자금조달계획서·자금출처 소명을 어떻게 준비할지 모르겠어요",
    "concepts": [
      "concept:fund-plan"
    ],
    "answer": {
      "kind": "card",
      "cardId": "fund-plan"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-026",
    "part": "a",
    "rank": 26,
    "text": "버팀목 한도가 부족해 전세 보증금을 못 맞춰요",
    "concepts": [
      "concept:shortfall",
      "concept:beotimmok"
    ],
    "answer": {
      "kind": "card",
      "cardId": "jeonse-alt"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-027",
    "part": "a",
    "rank": 27,
    "text": "보증금 80%인 줄 알았는데 지역 상한 때문에 덜 나와요",
    "concepts": [
      "concept:beotimmok"
    ],
    "answer": {
      "kind": "card",
      "cardId": "jeonse-alt"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-028",
    "part": "a",
    "rank": 28,
    "text": "전세 계약을 먼저 했다가 대출·보증이 거절될까 걱정돼요",
    "concepts": [
      "concept:order"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:a-029",
    "part": "a",
    "rank": 29,
    "text": "HUG·HF·SGI 보증 중 어디가 되고 한도가 얼마인지 모르겠어요",
    "concepts": [
      "concept:hug-guarantee"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-030",
    "part": "a",
    "rank": 30,
    "text": "임대인 근저당·선순위채권 때문에 전세대출 보증이 막혀요",
    "concepts": [
      "concept:bank-jeonse-loan",
      "concept:registry-title"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": true
  },
  {
    "id": "pain:a-031",
    "part": "a",
    "rank": 31,
    "text": "청약 당첨 후 중도금 대출이 안 나오거나 부족해요",
    "concepts": [
      "concept:shortfall",
      "concept:cheongyak",
      "concept:interim-payment"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-cash"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-032",
    "part": "a",
    "rank": 32,
    "text": "중도금은 됐는데 잔금대출 전환 때 DSR에 막혀요",
    "concepts": [
      "concept:dsr",
      "concept:interim-payment",
      "concept:closing-execution"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-cash"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-033",
    "part": "a",
    "rank": 33,
    "text": "계약금 현금 마련이 안 돼 청약을 포기해야 할지 고민이에요",
    "concepts": [
      "concept:deposit",
      "concept:cheongyak"
    ],
    "answer": {
      "kind": "card",
      "cardId": "deposit-cash"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-034",
    "part": "a",
    "rank": 34,
    "text": "청약 포기하면 통장 소멸·재당첨 제한이 어떻게 되는지 모르겠어요",
    "concepts": [
      "concept:cheongyak",
      "concept:rewin-restriction"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-lock"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-035",
    "part": "a",
    "rank": 35,
    "text": "부모님 집 세대원이라 무주택 청약이 되는지 모르겠어요",
    "concepts": [
      "concept:cheongyak",
      "concept:no-home",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-first-rank"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-036",
    "part": "a",
    "rank": 36,
    "text": "세대분리를 하면 청약 자격·거주기간·부양가족 점수가 어떻게 바뀌는지 모르겠어요",
    "concepts": [
      "concept:cheongyak",
      "concept:first-rank",
      "concept:no-home"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-first-rank"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-037",
    "part": "a",
    "rank": 37,
    "text": "부모님 60세 이상이면 무주택으로 인정되는지 헷갈려요",
    "concepts": [
      "concept:no-home",
      "concept:age",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-first-rank"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-038",
    "part": "a",
    "rank": 38,
    "text": "청약통장 월 25만 원을 꼭 넣어야 하는지 모르겠어요",
    "concepts": [
      "concept:cheongyak",
      "concept:cheongyak-account"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-monthly"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-039",
    "part": "a",
    "rank": 39,
    "text": "민영주택 예치금이 부족한지, 얼마를 채워야 하는지 모르겠어요",
    "concepts": [
      "concept:cheongyak-account"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-monthly"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-040",
    "part": "a",
    "rank": 40,
    "text": "공동명의와 단독명의 중 대출·청약에 뭐가 유리한지 모르겠어요",
    "concepts": [
      "concept:cheongyak",
      "concept:title-registration"
    ],
    "answer": {
      "kind": "card",
      "cardId": "joint-name"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-041",
    "part": "a",
    "rank": 41,
    "text": "소득 합산하면 금리 구간이 올라 오히려 비싸져요",
    "concepts": [
      "concept:interest-rate-type",
      "concept:combined-income"
    ],
    "answer": {
      "kind": "card",
      "cardId": "fixed-rate"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-042",
    "part": "a",
    "rank": 42,
    "text": "대출 명의와 소유권 명의를 다르게 해도 되는지 모르겠어요",
    "concepts": [
      "concept:title-registration"
    ],
    "answer": {
      "kind": "card",
      "cardId": "joint-name"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-043",
    "part": "a",
    "rank": 43,
    "text": "배우자 주택·당첨 이력 때문에 내 청약·대출이 막혀요",
    "concepts": [
      "concept:cheongyak"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-cash"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-044",
    "part": "a",
    "rank": 44,
    "text": "오피스텔 보유가 주택수·무주택 판정에 들어가는지 모르겠어요",
    "concepts": [
      "concept:no-home",
      "concept:non-apartment"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-first-rank"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-045",
    "part": "a",
    "rank": 45,
    "text": "생애최초 LTV와 6개월 전입의무를 지킬 수 있을지 고민이에요",
    "concepts": [
      "concept:ltv",
      "concept:move-in-obligation",
      "concept:first-home"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-046",
    "part": "a",
    "rank": 46,
    "text": "임차인 있는 집을 사면 전입의무를 어떻게 이행할지 모르겠어요",
    "concepts": [
      "concept:move-in-obligation"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-047",
    "part": "a",
    "rank": 47,
    "text": "육아휴직·퇴사·이직으로 소득이 어떻게 산정되는지 모르겠어요",
    "concepts": [
      "concept:childbirth",
      "concept:childcare-distance"
    ],
    "answer": {
      "kind": "card",
      "cardId": "baby"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-048",
    "part": "a",
    "rank": 48,
    "text": "소득 기준 맞추려고 퇴사·휴직까지 고민해요",
    "concepts": [
      "concept:policy-loan"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-049",
    "part": "a",
    "rank": 49,
    "text": "프리랜서·사업자라 소득증빙이 적게 잡혀 한도가 안 나와요",
    "concepts": [
      "concept:policy-loan"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-050",
    "part": "a",
    "rank": 50,
    "text": "경비 신고를 많이 해 신고소득이 낮아 대출이 막혀요",
    "concepts": [
      "concept:policy-loan"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-051",
    "part": "a",
    "rank": 51,
    "text": "신용점수가 낮아 주담대 금리·승인이 걱정돼요",
    "concepts": [
      "concept:credit-loan"
    ],
    "answer": {
      "kind": "card",
      "cardId": "fixed-rate"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-052",
    "part": "a",
    "rank": 52,
    "text": "카드값 소액 연체 기록 때문에 1금융 승인이 막힐까 걱정돼요",
    "concepts": [
      "concept:credit-loan"
    ],
    "answer": {
      "kind": "card",
      "cardId": "loan-rank"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-053",
    "part": "a",
    "rank": 53,
    "text": "배우자 신용도 공동명의·대출 심사에 반영되는지 모르겠어요",
    "concepts": [
      "concept:title-registration"
    ],
    "answer": {
      "kind": "card",
      "cardId": "joint-name"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-054",
    "part": "a",
    "rank": 54,
    "text": "취득세만 준비했는데 법무사·중개·채권 등 부대비용이 부족해요",
    "concepts": [
      "concept:shortfall",
      "concept:closing-costs",
      "concept:acquisition-tax"
    ],
    "answer": {
      "kind": "card",
      "cardId": "closing-costs"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-055",
    "part": "a",
    "rank": 55,
    "text": "잔금일 이체한도·OTP·카드한도 때문에 결제가 막힐까 걱정돼요",
    "concepts": [
      "concept:closing-execution"
    ],
    "answer": {
      "kind": "card",
      "cardId": "deposit-cash"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-056",
    "part": "a",
    "rank": 56,
    "text": "정책대출 취급 은행·지점을 찾기 어려워 헛걸음해요",
    "concepts": [
      "concept:policy-loan"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-057",
    "part": "a",
    "rank": 57,
    "text": "계약 후 대출이 안 나올까 봐 가심사·특약을 넣을지 고민이에요",
    "concepts": [
      "concept:sale-contract",
      "concept:pre-screening"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-058",
    "part": "a",
    "rank": 58,
    "text": "기금e든든 사전심사·자산심사 대기 기간이 불안해요",
    "concepts": [
      "concept:net-assets",
      "concept:pre-screening"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-059",
    "part": "a",
    "rank": 59,
    "text": "서류가 너무 많고 유효기간·누락이 걱정돼요",
    "concepts": [
      "concept:policy-loan"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-060",
    "part": "a",
    "rank": 60,
    "text": "디딤돌 주택가격 상한(6억 이하 등)에 맞는 집 찾기가 어려워요",
    "concepts": [
      "concept:loan-cap-by-price",
      "concept:didimdol"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "대출 한도 네 항"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-061",
    "part": "a",
    "rank": 61,
    "text": "우대금리(청약통장·신혼·자녀)를 얼마나 받을 수 있는지 모르겠어요",
    "concepts": [
      "concept:interest-rate-type",
      "concept:cheongyak",
      "concept:cheongyak-account",
      "concept:newlywed",
      "concept:childbirth"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-monthly"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-062",
    "part": "a",
    "rank": 62,
    "text": "보금자리론 소득·한도·금리 조건이 디딤돌과 헷갈려요",
    "concepts": [
      "concept:didimdol",
      "concept:bogeumjari"
    ],
    "answer": {
      "kind": "card",
      "cardId": "bogeum"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-063",
    "part": "a",
    "rank": 63,
    "text": "만기 30년·40년·50년 중 월상환과 총이자를 어떻게 볼지 고민이에요",
    "concepts": [
      "concept:jeonse-expiry",
      "concept:monthly-repayment"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "월 원리금 감당"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-064",
    "part": "a",
    "rank": 64,
    "text": "원리금균등·체증식·거치기간 선택이 어려워요",
    "concepts": [
      "concept:monthly-repayment"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "월 원리금 감당"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-065",
    "part": "a",
    "rank": 65,
    "text": "중도상환수수료·대환 비용을 감안하면 갈아타기가 이득인지 모르겠어요",
    "concepts": [
      "concept:prepayment-fee",
      "concept:refinance"
    ],
    "answer": {
      "kind": "card",
      "cardId": "refinance"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-066",
    "part": "a",
    "rank": 66,
    "text": "특례금리 5년 끝나면 월상환이 얼마나 오를지 걱정돼요",
    "concepts": [
      "concept:interest-rate-type",
      "concept:monthly-repayment"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "월 원리금 감당"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-067",
    "part": "a",
    "rank": 67,
    "text": "둘째 출산 시 특례 연장·우대가 어떻게 되는지 모르겠어요",
    "concepts": [
      "concept:childbirth",
      "concept:jeonse-expiry"
    ],
    "answer": {
      "kind": "card",
      "cardId": "baby"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-068",
    "part": "a",
    "rank": 68,
    "text": "신혼희망타운 소득·자산 기준과 단계별 선정이 헷갈려요",
    "concepts": [
      "concept:newlywed",
      "concept:net-assets"
    ],
    "answer": {
      "kind": "card",
      "cardId": "newlywed-special"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-069",
    "part": "a",
    "rank": 69,
    "text": "신혼희망타운 수익공유형 모기지 의무와 차익 정산이 부담돼요",
    "concepts": [
      "concept:newlywed"
    ],
    "answer": {
      "kind": "card",
      "cardId": "newlywed-special"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-070",
    "part": "a",
    "rank": 70,
    "text": "신혼희망타운에 특공 1회를 쓰는 게 아까운지 고민이에요",
    "concepts": [
      "concept:newlywed"
    ],
    "answer": {
      "kind": "card",
      "cardId": "newlywed-special"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-071",
    "part": "a",
    "rank": 71,
    "text": "공공분양 신혼특공 소득·자산 초과로 부적격될까 걱정돼요",
    "concepts": [
      "concept:newlywed-special",
      "concept:newlywed",
      "concept:net-assets"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-ineligible"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-072",
    "part": "a",
    "rank": 72,
    "text": "맞벌이 소득이 높아 추첨 물량으로만 들어가 경쟁이 걱정돼요",
    "concepts": [
      "concept:combined-income"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-points"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-073",
    "part": "a",
    "rank": 73,
    "text": "부부 중복 청약으로 분산하는 전략이 가능한지 모르겠어요",
    "concepts": [
      "concept:cheongyak"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-couple-duplicate"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-074",
    "part": "a",
    "rank": 74,
    "text": "사전청약 당첨 후 본청약까지 무주택을 유지해야 하는 게 부담돼요",
    "concepts": [
      "concept:cheongyak",
      "concept:no-home"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-first-rank"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-075",
    "part": "a",
    "rank": 75,
    "text": "상속·증여 지분 취득으로 청약 자격이 무효될까 걱정돼요",
    "concepts": [
      "concept:cheongyak",
      "concept:gift-family-loan"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-076",
    "part": "a",
    "rank": 76,
    "text": "과거 주택·분양권 처분 이력으로 생애최초가 영구 불가한지 모르겠어요",
    "concepts": [
      "concept:first-home"
    ],
    "answer": {
      "kind": "card",
      "cardId": "first-special"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-077",
    "part": "a",
    "rank": 77,
    "text": "생애최초 소득세 납부 5년 조건을 채웠는지 모르겠어요",
    "concepts": [
      "concept:first-home"
    ],
    "answer": {
      "kind": "card",
      "cardId": "first-special"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-078",
    "part": "a",
    "rank": 78,
    "text": "지역 거주기간 우선공급 요건을 채웠는지 모르겠어요",
    "concepts": [
      "concept:first-rank"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-first-rank"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-079",
    "part": "a",
    "rank": 79,
    "text": "무순위 줍줍은 잔금 일정이 짧아 자금 마련이 걱정돼요",
    "concepts": [
      "concept:no-rank-cheongyak",
      "concept:closing-execution"
    ],
    "answer": {
      "kind": "card",
      "cardId": "deposit-cash"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-080",
    "part": "a",
    "rank": 80,
    "text": "무순위 포기 시 재당첨 제한 10년이 걸리는지 모르겠어요",
    "concepts": [
      "concept:no-rank-cheongyak",
      "concept:rewin-restriction"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-no-rank"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-081",
    "part": "a",
    "rank": 81,
    "text": "세입자 전세보증금으로 잔금을 치를 수 있는지 모르겠어요",
    "concepts": [
      "concept:closing-execution"
    ],
    "answer": {
      "kind": "card",
      "cardId": "deposit-cash"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-082",
    "part": "a",
    "rank": 82,
    "text": "디딤돌+보금자리 후순위+신용대출 조합 실행이 가능한지 모르겠어요",
    "concepts": [
      "concept:didimdol",
      "concept:bogeumjari",
      "concept:credit-loan"
    ],
    "answer": {
      "kind": "card",
      "cardId": "existing-debt"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-083",
    "part": "a",
    "rank": 83,
    "text": "정책대출 동시·후순위 실행 가능 여부를 은행이 확정해 주지 않아요",
    "concepts": [
      "concept:policy-loan"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-084",
    "part": "a",
    "rank": 84,
    "text": "신용대출로 부족분을 메우면 월 현금흐름·비상자금이 걱정돼요",
    "concepts": [
      "concept:shortfall",
      "concept:credit-loan"
    ],
    "answer": {
      "kind": "card",
      "cardId": "existing-debt"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-085",
    "part": "a",
    "rank": 85,
    "text": "출산 계획만으로 신생아 대환을 전제하고 집 사도 되는지 고민이에요",
    "concepts": [
      "concept:childbirth",
      "concept:refinance"
    ],
    "answer": {
      "kind": "card",
      "cardId": "baby"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-086",
    "part": "a",
    "rank": 86,
    "text": "예비신혼부부로 버팀목 신청 후 혼인·전입 증빙 기한이 걱정돼요",
    "concepts": [
      "concept:beotimmok",
      "concept:newlywed",
      "concept:marriage-registration"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-087",
    "part": "a",
    "rank": 87,
    "text": "청년 버팀목과 신혼 버팀목 중 뭐가 유리한지 모르겠어요",
    "concepts": [
      "concept:beotimmok",
      "concept:newlywed"
    ],
    "answer": {
      "kind": "card",
      "cardId": "jeonse-alt"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-088",
    "part": "a",
    "rank": 88,
    "text": "버팀목 연장·추가대출이 되는지, 한도가 줄어드는지 모르겠어요",
    "concepts": [
      "concept:beotimmok",
      "concept:jeonse-expiry"
    ],
    "answer": {
      "kind": "card",
      "cardId": "jeonse-alt"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-089",
    "part": "a",
    "rank": 89,
    "text": "전세대출과 버팀목을 겹쳐 부족분을 채울 수 있는지 모르겠어요",
    "concepts": [
      "concept:shortfall",
      "concept:beotimmok",
      "concept:bank-jeonse-loan"
    ],
    "answer": {
      "kind": "card",
      "cardId": "jeonse-alt"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-090",
    "part": "a",
    "rank": 90,
    "text": "소득이 낮아 전세대출 이자 기준(인정소득 40%)에 막혀요",
    "concepts": [
      "concept:bank-jeonse-loan"
    ],
    "answer": {
      "kind": "card",
      "cardId": "jeonse-alt"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-091",
    "part": "a",
    "rank": 91,
    "text": "혼인 7년 기한이 다가와 정책대출·특공 자격이 사라질까 걱정돼요",
    "concepts": [
      "concept:policy-loan",
      "concept:newlywed"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-092",
    "part": "a",
    "rank": 92,
    "text": "무주택 세대주 요건을 어떻게 만들지(전입·세대구성) 모르겠어요",
    "concepts": [
      "concept:no-home"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-first-rank"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-093",
    "part": "a",
    "rank": 93,
    "text": "청약통장 가입기간·납입횟수가 점수에 얼마나 반영되는지 모르겠어요",
    "concepts": [
      "concept:cheongyak",
      "concept:cheongyak-account"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-monthly"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-094",
    "part": "a",
    "rank": 94,
    "text": "부모님이 만든 오래된 청약통장 점수가 실제로 쓸모 있는지 모르겠어요",
    "concepts": [
      "concept:cheongyak",
      "concept:cheongyak-account",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-monthly"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-095",
    "part": "a",
    "rank": 95,
    "text": "분양가 대비 대출이 얼마 나오는지 월소득으로 역산이 안 돼요",
    "concepts": [
      "concept:purchase-ceiling"
    ],
    "answer": {
      "kind": "card",
      "cardId": "total-cash"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-096",
    "part": "a",
    "rank": 96,
    "text": "추첨제만 노려야 하는지 가점제를 포기해야 할지 고민이에요",
    "concepts": [
      "concept:cheongyak-points"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-points"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-097",
    "part": "a",
    "rank": 97,
    "text": "금리인하요구권·갈아타기 시점을 언제 챙겨야 할지 모르겠어요",
    "concepts": [
      "concept:refinance"
    ],
    "answer": {
      "kind": "card",
      "cardId": "refinance"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-098",
    "part": "a",
    "rank": 98,
    "text": "집값 구간별 대출 상한(6억 등)에 걸려 현금이 더 필요해요",
    "concepts": [
      "concept:loan-cap-by-price"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "대출 한도 네 항"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-099",
    "part": "a",
    "rank": 99,
    "text": "규제지역 LTV 40%라 자기자금이 너무 많이 필요해요",
    "concepts": [
      "concept:ltv",
      "concept:regulated-area",
      "concept:required-cash"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "대출 한도 네 항"
    },
    "reviewed": false
  },
  {
    "id": "pain:a-100",
    "part": "a",
    "rank": 100,
    "text": "중도금 보증 세대당 건수 제한에 부모님 보증까지 포함되는지 모르겠어요",
    "concepts": [
      "concept:interim-payment",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-cash"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-001",
    "part": "b",
    "rank": 1,
    "text": "신혼 2년 전세 살다 매매로 넘어가는 게 맞나, 처음부터 사야 하나",
    "concepts": [
      "concept:newlywed",
      "concept:axis-path"
    ],
    "answer": {
      "kind": "card",
      "cardId": "jeonse-switch"
    },
    "reviewed": true
  },
  {
    "id": "pain:b-002",
    "part": "b",
    "rank": 2,
    "text": "전세에 현금 6억 묶는 건 집주인 레버리지를 대주는 악수인가",
    "concepts": [
      "concept:axis-money"
    ],
    "answer": {
      "kind": "route",
      "route": "#/ways",
      "label": "방법 경로 비교"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:b-003",
    "part": "b",
    "rank": 3,
    "text": "구축이라도 서울이냐, 쾌적한 경기 신도시냐",
    "concepts": [
      "concept:region-choice"
    ],
    "answer": {
      "kind": "route",
      "route": "#/home",
      "label": "홈 지역 비교"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:b-004",
    "part": "b",
    "rank": 4,
    "text": "전세 살다 서울 집값 상승 열차를 영영 놓칠까 두렵다",
    "concepts": [
      "concept:region-choice",
      "concept:axis-path"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": true
  },
  {
    "id": "pain:b-005",
    "part": "b",
    "rank": 5,
    "text": "지금 영끌 매수했다가 떨어지면 어쩌나 (안 사면 오를 공포와 동시)",
    "concepts": [
      "concept:axis-money"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": true
  },
  {
    "id": "pain:b-006",
    "part": "b",
    "rank": 6,
    "text": "현금 7억으로 다산 전세(쾌적) vs 서울 12억대 구축 매매(자산)",
    "concepts": [
      "concept:region-choice"
    ],
    "answer": {
      "kind": "route",
      "route": "#/home",
      "label": "홈 지역 비교"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:b-007",
    "part": "b",
    "rank": 7,
    "text": "원리금+이자 월 350만 원이면 무리한 영끌인가",
    "concepts": [
      "concept:monthly-repayment",
      "concept:axis-money"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "월 원리금 감당"
    },
    "reviewed": true
  },
  {
    "id": "pain:b-008",
    "part": "b",
    "rank": 8,
    "text": "서울 전세 최소 4.5억, 이자 월 80만 원이 너무 많은가",
    "concepts": [
      "concept:region-choice"
    ],
    "answer": {
      "kind": "route",
      "route": "#/ways/jeonse",
      "label": "전세·월세 경로"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:b-009",
    "part": "b",
    "rank": 9,
    "text": "전세 만기 다가오는데 연장·매수·더 큰 전세 중 뭐가 맞나",
    "concepts": [
      "concept:jeonse-expiry"
    ],
    "answer": {
      "kind": "card",
      "cardId": "jeonse-switch"
    },
    "reviewed": true
  },
  {
    "id": "pain:b-010",
    "part": "b",
    "rank": 10,
    "text": "빌라 전세는 위험하다는데 역세권 빌라 전세 들어가도 되나",
    "concepts": [
      "concept:non-apartment",
      "concept:station-walk"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": true
  },
  {
    "id": "pain:b-011",
    "part": "b",
    "rank": 11,
    "text": "전세 한 번 더 살며 청약 노릴까, 지금 영끌 매매할까",
    "concepts": [
      "concept:cheongyak",
      "concept:axis-money",
      "concept:axis-path"
    ],
    "answer": {
      "kind": "route",
      "route": "#/ways",
      "label": "방법 경로 비교"
    },
    "reviewed": true
  },
  {
    "id": "pain:b-012",
    "part": "b",
    "rank": 12,
    "text": "신분당선 라인 경기남부(수지·광교)가 서울 대안이 되나",
    "concepts": [
      "concept:region-choice"
    ],
    "answer": {
      "kind": "route",
      "route": "#/home",
      "label": "홈 지역 비교"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:b-013",
    "part": "b",
    "rank": 13,
    "text": "하남 미사·다산 같은 경기동부 신도시, 강남 출퇴근 버틸 만한가",
    "concepts": [
      "concept:couple-work-distance",
      "concept:region-choice"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "두 직장 거리 읽는 법"
    },
    "reviewed": true
  },
  {
    "id": "pain:b-014",
    "part": "b",
    "rank": 14,
    "text": "전세 매물이 씨가 말라 매매 아니면 월세밖에 없나",
    "concepts": [
      "concept:axis-path"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:b-015",
    "part": "b",
    "rank": 15,
    "text": "부부 직장이 멀면 한 사람이 왕복 3시간 희생하는 게 맞나",
    "concepts": [
      "concept:couple-work-distance"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "두 직장 거리 읽는 법"
    },
    "reviewed": true
  },
  {
    "id": "pain:b-016",
    "part": "b",
    "rank": 16,
    "text": "현금 4억+대출 총동원해 서울 12~13억 사도 되나",
    "concepts": [
      "concept:region-choice"
    ],
    "answer": {
      "kind": "route",
      "route": "#/home",
      "label": "홈 상한 판정"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:b-017",
    "part": "b",
    "rank": 17,
    "text": "서울 구축 8~10억 vs 경기 아파트, 같은 돈이면 어디가 낫나",
    "concepts": [
      "concept:region-choice"
    ],
    "answer": {
      "kind": "route",
      "route": "#/home",
      "label": "홈 지역 비교"
    },
    "reviewed": true
  },
  {
    "id": "pain:b-018",
    "part": "b",
    "rank": 18,
    "text": "전세 조기퇴거하고 매매하면 보증금 반환·잔금일 안 맞아 계약금 날리나",
    "concepts": [
      "concept:deposit",
      "concept:closing-execution",
      "concept:jeonse-fraud"
    ],
    "answer": {
      "kind": "card",
      "cardId": "deposit-cash"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:b-019",
    "part": "b",
    "rank": 19,
    "text": "디딤돌 6억 미만 조건 사라지기 전에 하급지라도 사야 하나",
    "concepts": [
      "concept:loan-cap-by-price",
      "concept:didimdol"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:b-020",
    "part": "b",
    "rank": 20,
    "text": "규제지역 서울 하급지 소형 vs 비규제 경기(고양·구리) 매매",
    "concepts": [
      "concept:regulated-area",
      "concept:region-choice"
    ],
    "answer": {
      "kind": "route",
      "route": "#/home",
      "label": "홈 지역 비교"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:b-021",
    "part": "b",
    "rank": 21,
    "text": "결혼하면 출퇴근 15분에서 편도 1시간으로 늘어나는 게 당연한가",
    "concepts": [
      "concept:couple-work-distance",
      "concept:axis-work"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "두 직장 거리 읽는 법"
    },
    "reviewed": true
  },
  {
    "id": "pain:b-022",
    "part": "b",
    "rank": 22,
    "text": "전세보증보험 들었는데도 집주인 바뀌고 압류면 보상되나",
    "concepts": [
      "concept:hug-guarantee",
      "concept:registry-title"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": true
  },
  {
    "id": "pain:b-023",
    "part": "b",
    "rank": 23,
    "text": "전세 살면 매매 타이밍 잡기 어려워 월세가 낫다는 말이 맞나",
    "concepts": [
      "concept:jeonse-wolse-conversion",
      "concept:order",
      "concept:axis-timing"
    ],
    "answer": {
      "kind": "card",
      "cardId": "wolse-compare"
    },
    "reviewed": true
  },
  {
    "id": "pain:b-024",
    "part": "b",
    "rank": 24,
    "text": "아내 직장 강남 근처 서울 전세 vs 내 직장 판교·광교 전세/자가",
    "concepts": [
      "concept:couple-work-distance",
      "concept:region-choice"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "두 직장 거리 읽는 법"
    },
    "reviewed": true
  },
  {
    "id": "pain:b-025",
    "part": "b",
    "rank": 25,
    "text": "망포 전세(안정·학군) vs 동탄2 매매(미래가치) 뭐가 맞나",
    "concepts": [
      "concept:school"
    ],
    "answer": {
      "kind": "route",
      "route": "#/ways",
      "label": "방법 경로 비교"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:b-026",
    "part": "b",
    "rank": 26,
    "text": "현금 4억·연봉 1억으로 경기남부 어디(상현·의왕·수원·안산) 사나",
    "concepts": [
      "concept:region-choice"
    ],
    "answer": {
      "kind": "route",
      "route": "#/home",
      "label": "홈 지역 비교"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:b-027",
    "part": "b",
    "rank": 27,
    "text": "집주인이 실거주하겠다며 전세 연장 거부하면 바로 매매로 틀어야 하나",
    "concepts": [
      "concept:jeonse-expiry",
      "concept:veto"
    ],
    "answer": {
      "kind": "card",
      "cardId": "jeonse-switch"
    },
    "reviewed": true
  },
  {
    "id": "pain:b-028",
    "part": "b",
    "rank": 28,
    "text": "연봉 높은 쪽 직장 근처로 집을 정하는 게 맞나",
    "concepts": [
      "concept:couple-work-distance"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "두 직장 거리 읽는 법"
    },
    "reviewed": true
  },
  {
    "id": "pain:b-029",
    "part": "b",
    "rank": 29,
    "text": "오피스텔 전세도 전세사기 당하나, 보증보험 되면 안전한가",
    "concepts": [
      "concept:hug-guarantee",
      "concept:non-apartment",
      "concept:jeonse-fraud"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": true
  },
  {
    "id": "pain:b-030",
    "part": "b",
    "rank": 30,
    "text": "3~5억 모아도 서울은 빌라 전세뿐, 아파트 신혼 시작이 가능한가",
    "concepts": [
      "concept:monthly-saving",
      "concept:newlywed",
      "concept:non-apartment",
      "concept:region-choice"
    ],
    "answer": {
      "kind": "card",
      "cardId": "four-eok"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:b-031",
    "part": "b",
    "rank": 31,
    "text": "세 끼고 매매하고 싼 월세 살며 몸테크하는 게 답인가",
    "concepts": [
      "concept:jeonse-wolse-conversion",
      "concept:axis-path"
    ],
    "answer": {
      "kind": "card",
      "cardId": "wolse-compare"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-032",
    "part": "b",
    "rank": 32,
    "text": "경기 외곽부터 시작해 계단식으로 서울로 들어오는 게 현실적인가",
    "concepts": [
      "concept:region-choice"
    ],
    "answer": {
      "kind": "route",
      "route": "#/home",
      "label": "홈 지역 비교"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-033",
    "part": "b",
    "rank": 33,
    "text": "아기 태어나면 좁은 전세 연장 vs 큰집 전세 vs 매수",
    "concepts": [
      "concept:childbirth",
      "concept:jeonse-expiry"
    ],
    "answer": {
      "kind": "card",
      "cardId": "jeonse-switch"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-034",
    "part": "b",
    "rank": 34,
    "text": "한쪽이 가까워지면 빨리 퇴근해 육아·가사를 더 맡아야 하나",
    "concepts": [
      "concept:couple-work-distance",
      "concept:childcare-distance"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "두 직장 거리 읽는 법"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-035",
    "part": "b",
    "rank": 35,
    "text": "빌라 전세 만기 때 후임 세입자 못 구하면 보증금 늦게 받나",
    "concepts": [
      "concept:non-apartment",
      "concept:jeonse-expiry",
      "concept:jeonse-fraud"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-036",
    "part": "b",
    "rank": 36,
    "text": "신생아 특례 전세대출 5억 한도 안에 맞는 매물이 없으면 계획이 무너지나",
    "concepts": [
      "concept:baby-special",
      "concept:bank-jeonse-loan",
      "concept:axis-path"
    ],
    "answer": {
      "kind": "card",
      "cardId": "baby"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-037",
    "part": "b",
    "rank": 37,
    "text": "구리(잠실 접근) vs 다산(신도시) vs 미사(쾌적) vs 수지·관악 어디인가",
    "concepts": [
      "concept:axis-region"
    ],
    "answer": {
      "kind": "route",
      "route": "#/home",
      "label": "홈 지역 비교"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-038",
    "part": "b",
    "rank": 38,
    "text": "청약 가점 40~43점이면 전세+청약 대기가 현실적인 전략인가",
    "concepts": [
      "concept:cheongyak",
      "concept:cheongyak-points"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-points"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-039",
    "part": "b",
    "rank": 39,
    "text": "서울 커리어 유지(월 350만 상환) vs 평택 이주해 부모 육아지원 받기",
    "concepts": [
      "concept:parent-support",
      "concept:region-choice",
      "concept:childcare-distance"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-040",
    "part": "b",
    "rank": 40,
    "text": "아파트 전세는 수요가 많아 보증금 반환이 빌라보다 마음 편한가",
    "concepts": [
      "concept:non-apartment",
      "concept:jeonse-fraud"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-041",
    "part": "b",
    "rank": 41,
    "text": "친정 있는 성동구만 보게 되는데 시야를 어디까지 넓혀야 하나",
    "concepts": [
      "concept:parent-support",
      "concept:childcare-distance"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-042",
    "part": "b",
    "rank": 42,
    "text": "전세 이자 월 25만 원으로 싸게 사는데 매수 타이밍 기다리며 투자 돌릴까",
    "concepts": [
      "concept:order",
      "concept:axis-timing"
    ],
    "answer": {
      "kind": "card",
      "cardId": "jeonse-switch"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-043",
    "part": "b",
    "rank": 43,
    "text": "현금 3억 있으면 왜 전세 가냐는 말처럼 바로 사야 하나",
    "concepts": [
      "concept:axis-path"
    ],
    "answer": {
      "kind": "route",
      "route": "#/ways",
      "label": "방법 경로 비교"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-044",
    "part": "b",
    "rank": 44,
    "text": "안산 직장인데 아이 키우기 애매해 경기남부로 탈출해야 하나",
    "concepts": [
      "concept:couple-work-distance",
      "concept:region-choice"
    ],
    "answer": {
      "kind": "route",
      "route": "#/home",
      "label": "홈 지역 비교"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-045",
    "part": "b",
    "rank": 45,
    "text": "판교 출퇴근 환승 없이 가능한 역세권이 대출 최소화보다 우선인가",
    "concepts": [
      "concept:station-walk",
      "concept:couple-work-distance"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "두 직장 거리 읽는 법"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-046",
    "part": "b",
    "rank": 46,
    "text": "은행 전세보험과 HUG·서울보증 반환보증이 뭐가 다른가",
    "concepts": [
      "concept:hug-guarantee",
      "concept:region-choice"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-047",
    "part": "b",
    "rank": 47,
    "text": "전세 2억 대출이 빡세면 월세로 틀어 씨드 모으는 게 낫나",
    "concepts": [
      "concept:required-cash",
      "concept:monthly-saving",
      "concept:jeonse-wolse-conversion"
    ],
    "answer": {
      "kind": "card",
      "cardId": "wolse-compare"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-048",
    "part": "b",
    "rank": 48,
    "text": "서울 59㎡로 타협하나, 지역 조정해 경기 84㎡ 가나",
    "concepts": [
      "concept:region-choice"
    ],
    "answer": {
      "kind": "route",
      "route": "#/home",
      "label": "홈 지역 비교"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-049",
    "part": "b",
    "rank": 49,
    "text": "동탄에서 판교 광역버스 편도 1~1.5시간, 매일 버틸 수 있나",
    "concepts": [
      "concept:couple-work-distance",
      "concept:axis-work"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "두 직장 거리 읽는 법"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-050",
    "part": "b",
    "rank": 50,
    "text": "투룸 오피스텔 전세로 1년 낑겨 살다 매매로 넘어가는 계획이 되나",
    "concepts": [
      "concept:non-apartment"
    ],
    "answer": {
      "kind": "card",
      "cardId": "jeonse-switch"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-051",
    "part": "b",
    "rank": 51,
    "text": "보금자리론 한도에 맞추면 눈에 안 차서 7억까지 무리해야 하나",
    "concepts": [
      "concept:bogeumjari"
    ],
    "answer": {
      "kind": "card",
      "cardId": "bogeum"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-052",
    "part": "b",
    "rank": 52,
    "text": "전세가율 높은 빌라·오피스텔은 보증보험 가입 자체가 어렵나",
    "concepts": [
      "concept:jeonse-ratio",
      "concept:hug-guarantee",
      "concept:non-apartment"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-053",
    "part": "b",
    "rank": 53,
    "text": "소득 올라 서울시 신혼 전세대출 연장이 안 되면 전세 계획이 깨지나",
    "concepts": [
      "concept:seoul-newlywed-interest",
      "concept:bank-jeonse-loan",
      "concept:newlywed",
      "concept:jeonse-expiry",
      "concept:region-choice"
    ],
    "answer": {
      "kind": "card",
      "cardId": "jeonse-alt"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-054",
    "part": "b",
    "rank": 54,
    "text": "아내 직장 근처 전세 살고 나는 편도 35km 장거리 출퇴근해도 되나",
    "concepts": [
      "concept:couple-work-distance",
      "concept:axis-work"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "두 직장 거리 읽는 법"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-055",
    "part": "b",
    "rank": 55,
    "text": "서울남부·경기남부 직장 둘 다 닿는 중간 지역은 어디인가",
    "concepts": [
      "concept:couple-work-distance",
      "concept:region-choice",
      "concept:axis-region"
    ],
    "answer": {
      "kind": "route",
      "route": "#/home",
      "label": "홈 지역 비교"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-056",
    "part": "b",
    "rank": 56,
    "text": "매매하면 초등학교 갈 때까지 눌러앉을 각오로 골라야 하나",
    "concepts": [
      "concept:school"
    ],
    "answer": {
      "kind": "route",
      "route": "#/ways",
      "label": "방법 경로 비교"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-057",
    "part": "b",
    "rank": 57,
    "text": "집주인 연락처가 다른 사람이고 압류면 어디에 신고·상담하나",
    "concepts": [
      "concept:registry-title"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-058",
    "part": "b",
    "rank": 58,
    "text": "행당·신당·뚝섬 등 5호선 라인 15억 언더 구축이 맞나",
    "concepts": [
      "concept:station-walk"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-059",
    "part": "b",
    "rank": 59,
    "text": "취득세·복비·인테리어까지 하면 집값 외 1억 더 필요한가",
    "concepts": [
      "concept:acquisition-tax",
      "concept:brokerage-fee",
      "concept:site-visit"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-060",
    "part": "b",
    "rank": 60,
    "text": "평택-서울 자차 하루 4시간이면 회사 근처 월세방을 따로 둬야 하나",
    "concepts": [
      "concept:jeonse-wolse-conversion",
      "concept:region-choice"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "두 직장 거리 읽는 법"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-061",
    "part": "b",
    "rank": 61,
    "text": "근저당 없고 임대사업자인 물건만 골라야 안전한가",
    "concepts": [
      "concept:registry-title"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-062",
    "part": "b",
    "rank": 62,
    "text": "25평 준구축 아파트 전세 vs 16평 신축 오피스텔 전세, 씨드 모으기엔 뭐가 낫나",
    "concepts": [
      "concept:required-cash",
      "concept:monthly-saving",
      "concept:non-apartment"
    ],
    "answer": {
      "kind": "card",
      "cardId": "total-cash"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-063",
    "part": "b",
    "rank": 63,
    "text": "전세가 귀해 반나절 만에 매물이 나가면 성급히 계약해야 하나",
    "concepts": [
      "concept:axis-path"
    ],
    "answer": {
      "kind": "route",
      "route": "#/ways",
      "label": "방법 경로 비교"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-064",
    "part": "b",
    "rank": 64,
    "text": "순환근무라 특정 지역 고집 없는데 어디를 봐야 할지 모르겠다",
    "concepts": [
      "concept:axis-region"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "두 직장 거리 읽는 법"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-065",
    "part": "b",
    "rank": 65,
    "text": "보금자리론 받으려고 한쪽이 퇴사 후 이직하는 계획까지 세워야 하나",
    "concepts": [
      "concept:bogeumjari"
    ],
    "answer": {
      "kind": "card",
      "cardId": "bogeum"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-066",
    "part": "b",
    "rank": 66,
    "text": "확정일자·전세보험 가입하고 들어갔는데도 사기꾼 집주인이면 어떻게 되나",
    "concepts": [
      "concept:hug-guarantee",
      "concept:jeonse-fraud"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-067",
    "part": "b",
    "rank": 67,
    "text": "친정 산본 근처 경기 매매가 육아 도움까지 고려하면 유리한가",
    "concepts": [
      "concept:parent-support",
      "concept:region-choice",
      "concept:childcare-distance"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 근처·육아 거리"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-068",
    "part": "b",
    "rank": 68,
    "text": "전세 현금 묶이는 기회비용을 주식 수익과 비교하면 어느 쪽인가",
    "concepts": [
      "concept:total-cost"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-069",
    "part": "b",
    "rank": 69,
    "text": "직장이 2년 뒤 합정으로 이동 예정이면 지금 어디 기준으로 사나",
    "concepts": [
      "concept:couple-work-distance"
    ],
    "answer": {
      "kind": "route",
      "route": "#/home",
      "label": "홈 지역 비교"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-070",
    "part": "b",
    "rank": 70,
    "text": "소액임차인 최우선변제로 얼마까지 건질 수 있나",
    "concepts": [
      "concept:bang-gongje"
    ],
    "answer": {
      "kind": "card",
      "cardId": "mci"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-071",
    "part": "b",
    "rank": 71,
    "text": "망포·영통 학군·인프라 좋지만 서울접근성 떨어지면 신축빨 빠진 뒤 상승은",
    "concepts": [
      "concept:school",
      "concept:region-choice"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-072",
    "part": "b",
    "rank": 72,
    "text": "급매 기다리며 4월까지 버티면 서울 핵심지 가격이 내려오나",
    "concepts": [
      "concept:region-choice"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-073",
    "part": "b",
    "rank": 73,
    "text": "세종·수원/기흥 vs 서울 광화문·강남이면 주말부부가 답인가",
    "concepts": [
      "concept:region-choice"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "두 직장 거리 읽는 법"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-074",
    "part": "b",
    "rank": 74,
    "text": "경매 넘어가도 전출하면 안 되는 이유와 임차권 유지 방법",
    "concepts": [
      "concept:jeonse-fraud"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-075",
    "part": "b",
    "rank": 75,
    "text": "GTX·트램 호재 보고 동탄2 사면 단기 인프라 부족을 감수할 만한가",
    "concepts": [
      "concept:station-walk"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-076",
    "part": "b",
    "rank": 76,
    "text": "아이 계획 없으면 학군 좋은 망포 전세 갈 이유가 없나",
    "concepts": [
      "concept:childbirth",
      "concept:school"
    ],
    "answer": {
      "kind": "route",
      "route": "#/ways",
      "label": "방법 경로 비교"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-077",
    "part": "b",
    "rank": 77,
    "text": "셔틀버스 있으면 결혼 후 3시간30분 출퇴근도 할 만한가",
    "concepts": [
      "concept:couple-work-distance"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "두 직장 거리 읽는 법"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-078",
    "part": "b",
    "rank": 78,
    "text": "피해자끼리 모여 변호사 선임·성공수당 나눠 소송하는 게 현실적인가",
    "concepts": [
      "concept:jeonse-fraud"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-079",
    "part": "b",
    "rank": 79,
    "text": "수원 광교 빌라 전세 2.5억 vs 동탄 아파트 전세 4억, 지역·유형 동시 선택",
    "concepts": [
      "concept:non-apartment"
    ],
    "answer": {
      "kind": "card",
      "cardId": "villa-loan"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-080",
    "part": "b",
    "rank": 80,
    "text": "버팀목 대출 명의·소득 조건 때문에 배우자 명의로 받아야 하나",
    "concepts": [
      "concept:beotimmok",
      "concept:title-registration"
    ],
    "answer": {
      "kind": "card",
      "cardId": "jeonse-alt"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-081",
    "part": "b",
    "rank": 81,
    "text": "km 거리보다 실 소요시간(출근 30분·퇴근 40분)으로 판단해야 하나",
    "concepts": [
      "concept:couple-work-distance",
      "concept:axis-work"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "두 직장 거리 읽는 법"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-082",
    "part": "b",
    "rank": 82,
    "text": "보증보험 담보비율 축소로 기존 전세가의 10%를 뱉어야 가입되는 문제",
    "concepts": [
      "concept:hug-guarantee"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-083",
    "part": "b",
    "rank": 83,
    "text": "의왕·군포는 재개발·GTX 호재 있지만 시골 느낌 감수할 만한가",
    "concepts": [
      "concept:station-walk"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-084",
    "part": "b",
    "rank": 84,
    "text": "주담대 6억이 실제로 나오는지 은행 사전확인이 먼저인가",
    "concepts": [
      "concept:policy-loan",
      "concept:pre-screening",
      "concept:order"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-085",
    "part": "b",
    "rank": 85,
    "text": "부모님 용인 신봉동 육아도움 기대하고 용인권을 후보에 넣어도 되나",
    "concepts": [
      "concept:parent-support",
      "concept:childcare-distance",
      "concept:axis-region"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 근처·육아 거리"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-086",
    "part": "b",
    "rank": 86,
    "text": "전세사기꾼인지 집주인 이름을 어떻게 조회하나",
    "concepts": [
      "concept:jeonse-fraud"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-087",
    "part": "b",
    "rank": 87,
    "text": "역세권 아니어도 애 키우기 좋고 거래량 많은 단지가 나은가",
    "concepts": [
      "concept:station-walk"
    ],
    "answer": {
      "kind": "route",
      "route": "#/find",
      "label": "집 찾기 후보"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-088",
    "part": "b",
    "rank": 88,
    "text": "오피스텔 전세 관리비·공과금이 아파트보다 얼마나 더 나오나",
    "concepts": [
      "concept:maintenance-fee",
      "concept:non-apartment"
    ],
    "answer": {
      "kind": "card",
      "cardId": "monthly-fees"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-089",
    "part": "b",
    "rank": 89,
    "text": "임신·출산 계획 있으면 엄마집 근처 전세로 방향을 틀어야 하나",
    "concepts": [
      "concept:childbirth",
      "concept:parent-support",
      "concept:childcare-distance"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 근처·육아 거리"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-090",
    "part": "b",
    "rank": 90,
    "text": "보증보험 커버 범위가 어디까지인지 계약 전에 어떻게 확인하나",
    "concepts": [
      "concept:hug-guarantee"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-091",
    "part": "b",
    "rank": 91,
    "text": "후보 단지가 너무 많아 결정이 더 어려워지는 문제",
    "concepts": [
      "concept:axis-region"
    ],
    "answer": {
      "kind": "route",
      "route": "#/find",
      "label": "집 찾기 후보"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-092",
    "part": "b",
    "rank": 92,
    "text": "매매 전 가구 사는 부담 때문에 풀옵션 오피스텔이 나은가",
    "concepts": [
      "concept:non-apartment"
    ],
    "answer": {
      "kind": "card",
      "cardId": "villa-loan"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-093",
    "part": "b",
    "rank": 93,
    "text": "장거리 출퇴근용 차량을 얼마짜리 사야 현명한가",
    "concepts": [
      "concept:couple-work-distance"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "두 직장 거리 읽는 법"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-094",
    "part": "b",
    "rank": 94,
    "text": "광교 카페거리 빌라 전세는 그 동네 사기 심하다는 소문이 사실인가",
    "concepts": [
      "concept:non-apartment"
    ],
    "answer": {
      "kind": "card",
      "cardId": "hug"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-095",
    "part": "b",
    "rank": 95,
    "text": "수지 전세는 비싸서 4억 이하 조건이면 후보에서 빠지나",
    "concepts": [
      "concept:axis-region"
    ],
    "answer": {
      "kind": "route",
      "route": "#/ways",
      "label": "방법 경로 비교"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-096",
    "part": "b",
    "rank": 96,
    "text": "아이 생기면 소득 줄어드는데 지금 대출 규모를 감당할 수 있나",
    "concepts": [
      "concept:monthly-repayment"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "월 원리금 감당"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-097",
    "part": "b",
    "rank": 97,
    "text": "본가 의정부 방향이라 동쪽 선호인데 수지·관악 교통 장점을 포기해도 되나",
    "concepts": [
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-098",
    "part": "b",
    "rank": 98,
    "text": "오피스텔은 원래 월세 물건이라 전세 자체가 비정상 신호인가",
    "concepts": [
      "concept:jeonse-wolse-conversion",
      "concept:non-apartment"
    ],
    "answer": {
      "kind": "card",
      "cardId": "wolse-compare"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-099",
    "part": "b",
    "rank": 99,
    "text": "노원·창신·정릉·인덕원·안양·고양 중 시드 2억으로 갈 곳이 있나",
    "concepts": [
      "concept:required-cash"
    ],
    "answer": {
      "kind": "card",
      "cardId": "total-cash"
    },
    "reviewed": false
  },
  {
    "id": "pain:b-100",
    "part": "b",
    "rank": 100,
    "text": "전세로 3~4년 모아 매매 넘어가는 루트가 실제로 작동하나",
    "concepts": [
      "concept:monthly-saving"
    ],
    "answer": {
      "kind": "card",
      "cardId": "jeonse-switch"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-001",
    "part": "c",
    "rank": 1,
    "text": "신고하면 합산소득이 디딤돌 기준을 넘어 정책대출을 잃을까",
    "concepts": [
      "concept:policy-loan",
      "concept:didimdol",
      "concept:marriage-registration",
      "concept:combined-income"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": true
  },
  {
    "id": "pain:c-002",
    "part": "c",
    "rank": 2,
    "text": "부모 도움 받으면 간섭·입김을 감수해야 하나",
    "concepts": [
      "concept:parent-support"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-003",
    "part": "c",
    "rank": 3,
    "text": "신고 전/후 × 전세/매매 4가지 중 뭐가 유리한가",
    "concepts": [
      "concept:marriage-registration"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": true
  },
  {
    "id": "pain:c-004",
    "part": "c",
    "rank": 4,
    "text": "기여 90%인데 공동명의 반반 요구, 부모 서운함",
    "concepts": [
      "concept:title-registration",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "card",
      "cardId": "joint-name"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-005",
    "part": "c",
    "rank": 5,
    "text": "12/31 전 세액공제 vs 1월 혼인지원금, 언제가 이득인가",
    "concepts": [
      "concept:marriage-tax-credit"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-006",
    "part": "c",
    "rank": 6,
    "text": "부모 명의 아파트에 들어가 살자고 하면 싫어할까",
    "concepts": [
      "concept:title-registration",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-007",
    "part": "c",
    "rank": 7,
    "text": "민영 신혼특공은 공고일 현재 혼인 중이어야 하나",
    "concepts": [
      "concept:newlywed-special",
      "concept:newlywed"
    ],
    "answer": {
      "kind": "card",
      "cardId": "newlywed-special"
    },
    "reviewed": true
  },
  {
    "id": "pain:c-008",
    "part": "c",
    "rank": 8,
    "text": "부모와 5:5 공동명의로 신혼집 살 수 있나",
    "concepts": [
      "concept:newlywed",
      "concept:title-registration",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-009",
    "part": "c",
    "rank": 9,
    "text": "합산소득이 버팀목 7,500만을 넘으면 전세대출 포기해야 하나",
    "concepts": [
      "concept:beotimmok",
      "concept:bank-jeonse-loan",
      "concept:combined-income"
    ],
    "answer": {
      "kind": "card",
      "cardId": "jeonse-alt"
    },
    "reviewed": true
  },
  {
    "id": "pain:c-010",
    "part": "c",
    "rank": 10,
    "text": "한쪽 부모만 지원하면 부부 사이 힘의 균형이 깨지나",
    "concepts": [
      "concept:parent-support"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-011",
    "part": "c",
    "rank": 11,
    "text": "임장에서 한 명은 예쁜 집, 한 명은 예산·상승만 본다",
    "concepts": [
      "concept:site-visit"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-012",
    "part": "c",
    "rank": 12,
    "text": "배우자 주택 이력이 있으면 생애최초 취득세 감면 못 받나",
    "concepts": [
      "concept:acquisition-tax",
      "concept:first-home"
    ],
    "answer": {
      "kind": "card",
      "cardId": "first-tax"
    },
    "reviewed": true
  },
  {
    "id": "pain:c-013",
    "part": "c",
    "rank": 13,
    "text": "신고하면 신혼특공 7년 시계가 바로 시작되나",
    "concepts": [
      "concept:newlywed-special",
      "concept:newlywed",
      "concept:marriage-registration"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": true
  },
  {
    "id": "pain:c-014",
    "part": "c",
    "rank": 14,
    "text": "지원 안 받아도 간섭, 받으면 더 간섭 아닌가",
    "concepts": [
      "concept:parent-support"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-015",
    "part": "c",
    "rank": 15,
    "text": "결혼예정자로 대출받고 3개월 안에 신고 증빙 못 내면",
    "concepts": [
      "concept:marriage-registration"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-016",
    "part": "c",
    "rank": 16,
    "text": "부모 지원은 증여로 받을까 차용으로 빌릴까",
    "concepts": [
      "concept:gift-family-loan",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": true
  },
  {
    "id": "pain:c-017",
    "part": "c",
    "rank": 17,
    "text": "맞벌이라 토요일 임장 예약을 2~3일 전 잡아야 하나",
    "concepts": [
      "concept:combined-income",
      "concept:site-visit"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-018",
    "part": "c",
    "rank": 18,
    "text": "신혼집을 친정/시댁 가까운 쪽으로 몰아야 하나",
    "concepts": [
      "concept:newlywed",
      "concept:parent-support",
      "concept:childcare-distance"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 근처·육아 거리"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-019",
    "part": "c",
    "rank": 19,
    "text": "결정세액 50만 미만이면 세액공제를 다 못 받나",
    "concepts": [
      "concept:marriage-tax-credit"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-020",
    "part": "c",
    "rank": 20,
    "text": "세금 때문에 명의만 옮기면 명의신탁으로 무효인가",
    "concepts": [
      "concept:title-registration"
    ],
    "answer": {
      "kind": "card",
      "cardId": "joint-name"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-021",
    "part": "c",
    "rank": 21,
    "text": "한 명이 1주택이면 어머니께 증여해 무주택 만들어야 하나",
    "concepts": [
      "concept:no-home",
      "concept:gift-family-loan",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-022",
    "part": "c",
    "rank": 22,
    "text": "공동명의면 종부세 공제가 각 9억으로 늘어나나",
    "concepts": [
      "concept:holding-tax",
      "concept:title-registration"
    ],
    "answer": {
      "kind": "card",
      "cardId": "holding-tax"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-023",
    "part": "c",
    "rank": 23,
    "text": "하루 3단지·6시간 임장이 현실적으로 가능한가",
    "concepts": [
      "concept:site-visit"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": true
  },
  {
    "id": "pain:c-024",
    "part": "c",
    "rank": 24,
    "text": "부모 지원으로 집 사면 가족 부담·갈등이 생기지 않을까",
    "concepts": [
      "concept:parent-support"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-025",
    "part": "c",
    "rank": 25,
    "text": "부부가 같은 단지에 각자 청약 넣어도 되나",
    "concepts": [
      "concept:cheongyak"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-couple-duplicate"
    },
    "reviewed": true
  },
  {
    "id": "pain:c-026",
    "part": "c",
    "rank": 26,
    "text": "혼인신고 전 공동명의면 지분 차액이 증여로 보이나",
    "concepts": [
      "concept:marriage-registration",
      "concept:title-registration",
      "concept:gift-family-loan"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-027",
    "part": "c",
    "rank": 27,
    "text": "전세대출 실행 후 3개월 안에 배우자 등본 내야 하나",
    "concepts": [
      "concept:bank-jeonse-loan",
      "concept:marriage-registration"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-028",
    "part": "c",
    "rank": 28,
    "text": "전화임장에서 부동산이 시세를 모르면 시간만 날리나",
    "concepts": [
      "concept:site-visit",
      "concept:valuation-price"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": true
  },
  {
    "id": "pain:c-029",
    "part": "c",
    "rank": 29,
    "text": "양가 각 1.5억씩 받으면 증여세 0원이 가능한가",
    "concepts": [
      "concept:gift-family-loan",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": true
  },
  {
    "id": "pain:c-030",
    "part": "c",
    "rank": 30,
    "text": "출퇴근 희생 vs 부모 근처 육아, 뭐가 먼저인가",
    "concepts": [
      "concept:couple-work-distance",
      "concept:parent-support",
      "concept:childcare-distance",
      "concept:order"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "두 직장 거리 읽는 법"
    },
    "reviewed": true,
    "uncertain": true
  },
  {
    "id": "pain:c-031",
    "part": "c",
    "rank": 31,
    "text": "자영업자 소득증빙이 불안정하면 누구 명의 대출이 유리한가",
    "concepts": [
      "concept:policy-loan",
      "concept:title-registration"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-032",
    "part": "c",
    "rank": 32,
    "text": "부모 노후가 보장 안 된 지원은 간섭으로 돌아오나",
    "concepts": [
      "concept:parent-support"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-033",
    "part": "c",
    "rank": 33,
    "text": "무주택 한 명이 신고 전 생애최초 디딤돌 받는 게 나은가",
    "concepts": [
      "concept:didimdol",
      "concept:first-home",
      "concept:marriage-registration",
      "concept:no-home"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-034",
    "part": "c",
    "rank": 34,
    "text": "짧은 임장에서 결로·누수·층간소음을 어떻게 확인하나",
    "concepts": [
      "concept:site-visit",
      "concept:defect"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-035",
    "part": "c",
    "rank": 35,
    "text": "배우자 혼인 전 당첨·주택 이력이 청약을 막나",
    "concepts": [
      "concept:cheongyak"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-cash"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-036",
    "part": "c",
    "rank": 36,
    "text": "부모 차용 무이자 한도는 어디까지인가",
    "concepts": [
      "concept:gift-family-loan",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-037",
    "part": "c",
    "rank": 37,
    "text": "지원받고 감사 표현이 부족하면 고부갈등으로 쌓이나",
    "concepts": [
      "concept:parent-support"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-038",
    "part": "c",
    "rank": 38,
    "text": "신고 전에도 공공 신혼특공은 예비신혼으로 넣을 수 있나",
    "concepts": [
      "concept:newlywed-special",
      "concept:newlywed",
      "concept:marriage-registration"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-039",
    "part": "c",
    "rank": 39,
    "text": "현장에서 결정하면 부부싸움, 집에 가서 정해야 하나",
    "concepts": [
      "concept:site-visit"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-040",
    "part": "c",
    "rank": 40,
    "text": "부모 명의 집은 전세인지 나중에 물려받는 건지 불분명하다",
    "concepts": [
      "concept:title-registration",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-041",
    "part": "c",
    "rank": 41,
    "text": "합산 초과해도 한 명 소득 기준으로 정책대출 되나",
    "concepts": [
      "concept:policy-loan",
      "concept:combined-income"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-042",
    "part": "c",
    "rank": 42,
    "text": "취득세 감면 한도가 200만인지 300만인지 헷갈린다",
    "concepts": [
      "concept:acquisition-tax"
    ],
    "answer": {
      "kind": "card",
      "cardId": "first-tax"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-043",
    "part": "c",
    "rank": 43,
    "text": "신혼희망타운 당첨 후 혼인 증명 기한은 언제까지인가",
    "concepts": [
      "concept:newlywed"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-044",
    "part": "c",
    "rank": 44,
    "text": "하루 10개 넘는 집을 보면 체력·기억이 버티나",
    "concepts": [
      "concept:site-visit"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-045",
    "part": "c",
    "rank": 45,
    "text": "양가 중간 지역은 둘 다 피곤한 최악의 선택인가",
    "concepts": [
      "concept:axis-region",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-046",
    "part": "c",
    "rank": 46,
    "text": "부모 현금·신용대출·차용증을 섞은 자금조달이 가능한가",
    "concepts": [
      "concept:credit-loan",
      "concept:gift-family-loan",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-047",
    "part": "c",
    "rank": 47,
    "text": "신고하면 한 사람 집이 세대 전체 유주택이 되나",
    "concepts": [
      "concept:marriage-registration",
      "concept:no-home"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-048",
    "part": "c",
    "rank": 48,
    "text": "공동명의면 양도차익이 나뉘어 양도세가 줄어드나",
    "concepts": [
      "concept:capital-gain-tax",
      "concept:title-registration"
    ],
    "answer": {
      "kind": "card",
      "cardId": "joint-name"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-049",
    "part": "c",
    "rank": 49,
    "text": "로얄동·당일 매물을 지도 보며 어떻게 골라야 하나",
    "concepts": [
      "concept:site-visit",
      "concept:axis-path"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-050",
    "part": "c",
    "rank": 50,
    "text": "부모 도움으로 분양받아도 대출 상환 부담은 남는다",
    "concepts": [
      "concept:monthly-repayment",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-051",
    "part": "c",
    "rank": 51,
    "text": "혼인 증여공제 전후 2년 기간은 신고일부터 계산하나",
    "concepts": [
      "concept:gift-family-loan"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-052",
    "part": "c",
    "rank": 52,
    "text": "상대 집이 예단·혼수를 크게 하면 명의 미정리가 탐탁지 않나",
    "concepts": [
      "concept:title-registration"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-053",
    "part": "c",
    "rank": 53,
    "text": "수압·결로는 중개인을 통해 어떻게 확인하나",
    "concepts": [
      "concept:defect"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-054",
    "part": "c",
    "rank": 54,
    "text": "육아휴직을 번갈아 쓰면 부모 도움 없이 버틸 수 있나",
    "concepts": [
      "concept:childbirth",
      "concept:parent-support",
      "concept:childcare-distance"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-055",
    "part": "c",
    "rank": 55,
    "text": "배우자 청약통장 기간이 가점에 더해지나",
    "concepts": [
      "concept:cheongyak",
      "concept:cheongyak-points",
      "concept:cheongyak-account"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-points"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-056",
    "part": "c",
    "rank": 56,
    "text": "단독명의로 산 뒤 배우자에게 지분 넘기면 비용이 드나",
    "concepts": [
      "concept:title-registration"
    ],
    "answer": {
      "kind": "card",
      "cardId": "joint-name"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-057",
    "part": "c",
    "rank": 57,
    "text": "생애최초 감면 후 3년 안에 팔면 추징되나",
    "concepts": [
      "concept:first-home"
    ],
    "answer": {
      "kind": "card",
      "cardId": "first-tax"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-058",
    "part": "c",
    "rank": 58,
    "text": "매수 의사 단지는 다른 부동산도 다 들어가봐야 하나",
    "concepts": [
      "concept:site-visit"
    ],
    "answer": {
      "kind": "route",
      "route": "#/find",
      "label": "집 찾기 후보"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-059",
    "part": "c",
    "rank": 59,
    "text": "만 30세 전 혼인하면 무주택기간이 신고일부터 세어지나",
    "concepts": [
      "concept:no-home",
      "concept:age"
    ],
    "answer": {
      "kind": "card",
      "cardId": "cheongyak-first-rank"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-060",
    "part": "c",
    "rank": 60,
    "text": "지분 비율과 실제 낸 돈 비율이 다르면 소명이 필요한가",
    "concepts": [
      "concept:fund-plan"
    ],
    "answer": {
      "kind": "card",
      "cardId": "fund-plan"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-061",
    "part": "c",
    "rank": 61,
    "text": "임신 중이면 신생아 특례대출을 미리 받을 수 있나",
    "concepts": [
      "concept:baby-special",
      "concept:childbirth"
    ],
    "answer": {
      "kind": "card",
      "cardId": "baby"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-062",
    "part": "c",
    "rank": 62,
    "text": "임장 기록을 안 하면 본 집들이 섞여 기억이 안 난다",
    "concepts": [
      "concept:site-visit"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-063",
    "part": "c",
    "rank": 63,
    "text": "주양육자 부모 가까운 쪽이 베스트인가",
    "concepts": [
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 근처·육아 거리"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-064",
    "part": "c",
    "rank": 64,
    "text": "공동명의면 취득세가 두 배로 나오나",
    "concepts": [
      "concept:acquisition-tax",
      "concept:title-registration"
    ],
    "answer": {
      "kind": "card",
      "cardId": "joint-name"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-065",
    "part": "c",
    "rank": 65,
    "text": "사실혼이면 결혼세액공제를 못 받나",
    "concepts": [
      "concept:marriage-tax-credit"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-066",
    "part": "c",
    "rank": 66,
    "text": "부모 차용은 실제 상환 기록이 없으면 증여로 보나",
    "concepts": [
      "concept:gift-family-loan",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-067",
    "part": "c",
    "rank": 67,
    "text": "인테리어 예쁜 집과 오를 집 사이 기준을 어떻게 맞추나",
    "concepts": [
      "concept:site-visit"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-068",
    "part": "c",
    "rank": 68,
    "text": "신고하면 배우자가 부양가족 가점으로 잡히나",
    "concepts": [
      "concept:cheongyak-points",
      "concept:marriage-registration"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-069",
    "part": "c",
    "rank": 69,
    "text": "증여받은 집을 10년 안에 팔면 이월과세가 붙나",
    "concepts": [
      "concept:capital-gain-tax",
      "concept:gift-family-loan"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-070",
    "part": "c",
    "rank": 70,
    "text": "부모가 준 아이 용돈을 배우자에게 말해야 하나",
    "concepts": [
      "concept:parent-support"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-071",
    "part": "c",
    "rank": 71,
    "text": "공동명의와 공동채무는 별개라는데 누가 빚을 지나",
    "concepts": [
      "concept:title-registration"
    ],
    "answer": {
      "kind": "card",
      "cardId": "joint-name"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-072",
    "part": "c",
    "rank": 72,
    "text": "평일 저녁 임장도 가능한지 부동산에 물어야 하나",
    "concepts": [
      "concept:site-visit"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-073",
    "part": "c",
    "rank": 73,
    "text": "임신 전이면 부모 근처보다 출퇴근 편한 곳이 맞나",
    "concepts": [
      "concept:childbirth",
      "concept:couple-work-distance",
      "concept:parent-support",
      "concept:childcare-distance"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 근처·육아 거리"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-074",
    "part": "c",
    "rank": 74,
    "text": "신고 전 1인 생애최초는 60㎡ 이하만 가능한가",
    "concepts": [
      "concept:first-home",
      "concept:marriage-registration"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-075",
    "part": "c",
    "rank": 75,
    "text": "부모에게 2.5억 증여받으면 세금이 얼마인가",
    "concepts": [
      "concept:gift-family-loan",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-076",
    "part": "c",
    "rank": 76,
    "text": "부모와 공동명의면 부모도 명의 비율 세금을 계속 내나",
    "concepts": [
      "concept:title-registration",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-077",
    "part": "c",
    "rank": 77,
    "text": "임장 후 TOP1만 기억해야 비교가 되나",
    "concepts": [
      "concept:site-visit"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-078",
    "part": "c",
    "rank": 78,
    "text": "혼인지원금은 신고하면 자동으로 들어오나",
    "concepts": [
      "concept:marriage-registration",
      "concept:marriage-tax-credit"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-079",
    "part": "c",
    "rank": 79,
    "text": "신고 안 하고 공동명의면 상속권이 없나",
    "concepts": [
      "concept:title-registration"
    ],
    "answer": {
      "kind": "card",
      "cardId": "joint-name"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-080",
    "part": "c",
    "rank": 80,
    "text": "공시가 12억 이하면 공동·단독 종부세 차이가 없나",
    "concepts": [
      "concept:holding-tax"
    ],
    "answer": {
      "kind": "card",
      "cardId": "holding-tax"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-081",
    "part": "c",
    "rank": 81,
    "text": "약속 30분 일찍 가서 설명 듣는 게 필요한가",
    "concepts": [
      "concept:site-visit"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-082",
    "part": "c",
    "rank": 82,
    "text": "부모 도움 대신 이모님으로 대체하면 원하는 지역 가도 되나",
    "concepts": [
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 근처·육아 거리"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-083",
    "part": "c",
    "rank": 83,
    "text": "특별공급은 평생 한 번이라 어느 유형에 쓸지 고민된다",
    "concepts": [
      "concept:first-home-special"
    ],
    "answer": {
      "kind": "card",
      "cardId": "first-special"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-084",
    "part": "c",
    "rank": 84,
    "text": "공동명의 집을 팔거나 대출받으려면 둘 다 동의해야 하나",
    "concepts": [
      "concept:title-registration"
    ],
    "answer": {
      "kind": "card",
      "cardId": "joint-name"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-085",
    "part": "c",
    "rank": 85,
    "text": "취득세 외 교육세·농특세까지 합치면 얼마인가",
    "concepts": [
      "concept:acquisition-tax",
      "concept:rural-special-tax"
    ],
    "answer": {
      "kind": "card",
      "cardId": "first-tax"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-086",
    "part": "c",
    "rank": 86,
    "text": "예식은 1월인데 신고만 12월에 먼저 해도 되나",
    "concepts": [
      "concept:marriage-registration",
      "concept:order"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-087",
    "part": "c",
    "rank": 87,
    "text": "도움받으면 배우자와 부모 사이 조율에 지친다",
    "concepts": [
      "concept:parent-support"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-088",
    "part": "c",
    "rank": 88,
    "text": "임장날 운동화·휴대폰 충전 같은 준비가 결과를 바꾸나",
    "concepts": [
      "concept:site-visit"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-089",
    "part": "c",
    "rank": 89,
    "text": "부모가 멀리서 오가면 죄송하고 부탁하기 어렵다",
    "concepts": [
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-090",
    "part": "c",
    "rank": 90,
    "text": "양도세 비과세는 공동·단독명의가 같은가",
    "concepts": [
      "concept:capital-gain-tax",
      "concept:title-registration"
    ],
    "answer": {
      "kind": "card",
      "cardId": "joint-name"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-091",
    "part": "c",
    "rank": 91,
    "text": "신고하면 배우자 공제 등 연말정산이 달라지나",
    "concepts": [
      "concept:housing-tax-deduction",
      "concept:marriage-registration"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-092",
    "part": "c",
    "rank": 92,
    "text": "부모 명의 강남 아파트면 시집살이를 각오해야 하나",
    "concepts": [
      "concept:title-registration",
      "concept:parent-support"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-093",
    "part": "c",
    "rank": 93,
    "text": "집 냄새·곰팡이 편견을 마스크로 가려야 하나",
    "concepts": [
      "concept:defect"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-094",
    "part": "c",
    "rank": 94,
    "text": "2세 미만 자녀 있으면 혼인기간 무관 신생아특공 되나",
    "concepts": [
      "concept:baby-special",
      "concept:childbirth"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "혼인신고 시점"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-095",
    "part": "c",
    "rank": 95,
    "text": "지원금 1.5억 이하는 증여, 초과는 차용이 유리한가",
    "concepts": [
      "concept:gift-family-loan"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-096",
    "part": "c",
    "rank": 96,
    "text": "순자산 기준까지 합산되면 정책대출에서 탈락하나",
    "concepts": [
      "concept:policy-loan",
      "concept:net-assets"
    ],
    "answer": {
      "kind": "card",
      "cardId": "policy-loans"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-097",
    "part": "c",
    "rank": 97,
    "text": "부모 지원을 거절하고 자력으로 사는 게 마음 편한가",
    "concepts": [
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 지원(증여·차용)"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-098",
    "part": "c",
    "rank": 98,
    "text": "비교 임장을 많이 할수록 후회가 줄어드나",
    "concepts": [
      "concept:site-visit"
    ],
    "answer": {
      "kind": "out-of-scope"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-099",
    "part": "c",
    "rank": 99,
    "text": "고령자·장기보유 공제는 단독명의만 가능한가",
    "concepts": [
      "concept:title-registration"
    ],
    "answer": {
      "kind": "card",
      "cardId": "joint-name"
    },
    "reviewed": false
  },
  {
    "id": "pain:c-100",
    "part": "c",
    "rank": 100,
    "text": "복직 후에야 부모 도움 거리가 진짜 문제가 되나",
    "concepts": [
      "concept:parent-support"
    ],
    "answer": {
      "kind": "next-step",
      "planned": "부모 근처·육아 거리"
    },
    "reviewed": false
  }
];

/** 검수 대상(파트별 상위 30개) 고민만. */
export const REVIEWED_PAINS: Pain[] = PAINS.filter((p) => p.reviewed);
