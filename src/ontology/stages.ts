// 정보 연결층 ⑦: 생애주기 단계 통합.
// 기존 여섯 벌(홈 진행바·가이드 단계·후보 진행·타임라인 카드·대출
// 잔금 일정·쓰지 않는 DB 열거형)을 통합 단계 여섯 칸으로 모은
// 매핑의 단일 원천이다(브리프 부록 C). '포기'는 단계가 아니라
// 종착 상태라 통합 단계에 넣지 않는다. '살면서'는 가이드 묶음에만
// 쓰고 홈 진행바에는 넣지 않는다.

// 단계 이름은 한 벌만 둔다(⑧). 홈 진행바와 가이드 묶음이 같은 이름을
// 쓴다. 진행바 다섯 칸이 390px에서 줄바꿈되지 않도록 짧은 이름으로
// 정했다: 자금·대출·집 고르기·계약·잔금·입주(+가이드 전용 살면서).
export const INTEGRATED_STAGES = [
  { id: "stage:money", key: "money", label: "자금" },
  { id: "stage:loan", key: "loan", label: "대출" },
  { id: "stage:choose", key: "choose", label: "집 고르기" },
  { id: "stage:contract", key: "contract", label: "계약" },
  { id: "stage:closing", key: "closing", label: "잔금·입주" },
  { id: "stage:living", key: "living", label: "살면서" },
] as const;

export type IntegratedStageId = (typeof INTEGRATED_STAGES)[number]["id"];
export type IntegratedStageKey = (typeof INTEGRATED_STAGES)[number]["key"];

/** 단계 표시 이름 단일 원천. 가이드 묶음과 홈 진행바가 함께 쓴다. */
export const STAGE_LABEL: Record<IntegratedStageKey, string> =
  Object.fromEntries(INTEGRATED_STAGES.map((s) => [s.key, s.label])) as Record<
    IntegratedStageKey,
    string
  >;

/** 가이드 카드 단계 순서(여섯 칸 전부). */
export const GUIDE_STAGE_KEYS: IntegratedStageKey[] = [
  "money",
  "loan",
  "choose",
  "contract",
  "closing",
  "living",
];

/**
 * 홈 진행바 다섯 칸(살면서 제외). 이름은 가이드 묶음과 같은
 * STAGE_LABEL 한 벌을 그대로 쓴다(⑧ 단계 이름 통일).
 */
export const HOME_PROGRESS_STAGES: {
  key: IntegratedStageKey;
  label: string;
}[] = GUIDE_STAGE_KEYS.filter((key) => key !== "living").map((key) => ({
  key,
  label: STAGE_LABEL[key],
}));

/** 기존 가이드 단계(돈·집·계약·살면서) → 통합 단계.
 *  돈은 카드 내용으로 자금/대출로 갈리고, 집은 풀어서
 *  내용대로 재배치하므로 옛 값 자체는 대표 칸으로만 남긴다. */
export const OLD_GUIDE_STAGE_MAP: Record<string, IntegratedStageKey> = {
  money: "money", // 현금·저축 카드. 대출 상품·규칙 카드는 loan으로 재배치
  home: "choose", // 현실 체크·청약 자격·전략. 해제·옵션/입주/하자보수는 재배치
  contract: "contract", // 등기·부대비용 카드는 closing으로 재배치
  living: "living",
};

/** 후보 진행 상태(compare.tsx JourneyStageId) → 통합 단계.
 *  포기(given-up)는 종착 상태라 매핑에 없다. */
export const CANDIDATE_STAGE_MAP: Record<string, IntegratedStageKey> = {
  reviewing: "choose",
  "visit-planned": "choose",
  "visit-done": "choose",
  "contract-review": "contract",
  "contract-done": "closing",
};

/** 종착 상태. 단계가 아니다. */
export const TERMINAL_CANDIDATE_STATES = ["given-up"] as const;

/** 타임라인 카드 단계 이름 → 통합 단계. */
export const TIMELINE_STAGE_MAP: Record<string, IntegratedStageKey> = {
  지금: "money",
  저축: "money",
  사전심사: "loan",
  임장: "choose",
  계약: "contract",
  "잔금·실행": "closing",
};

/** 대출 잔금 일정(loan.tsx) 단계 이름 → 통합 단계. */
export const LOAN_SCHEDULE_STAGE_MAP: Record<string, IntegratedStageKey> = {
  "계약 전 사전심사": "loan",
  접수: "closing",
  "정식 신청": "closing",
  심사: "closing",
  승인: "closing",
  실행: "closing",
  전입: "closing",
};

// 쓰지 않는 DB 열거형(migrations/0001_init.sql candidates.stage,
// worker/ 전용이라 더 이상 배포되지 않는다)은 되살리지 않고
// 매핑 주석만 남긴다:
//   reviewing → stage:choose, visit_planned → stage:choose,
//   visit_done → stage:choose, contract_review → stage:contract.

export interface HomeProgress {
  /** 진행바 칸 키(살면서는 없음) */
  key: IntegratedStageKey;
  /** 1부터 시작하는 진행바 위치 */
  step: number;
  /** 예시 값 기준이면 true — 화면에 '예시'로 표시한다 */
  isExample: boolean;
}

/**
 * 홈 진행바 위치를 순수 함수로 계산한다.
 * 포기를 뺀 후보 중 가장 앞선 상태가 기준이다(검토·임장→집 고르기,
 * 계약 검토→계약, 계약 완료→잔금·입주). 후보가 없으면 내 값을
 * 넣었는지로 자금(예시 값)/대출(내 값)를 가른다.
 */
export function homeProgress(input: {
  candidateStages: string[];
  hasOwnValues: boolean;
}): HomeProgress {
  const order = HOME_PROGRESS_STAGES.map((s) => s.key);
  let best: IntegratedStageKey | undefined;
  for (const stage of input.candidateStages) {
    if ((TERMINAL_CANDIDATE_STATES as readonly string[]).includes(stage)) {
      continue;
    }
    const mapped = CANDIDATE_STAGE_MAP[stage];
    if (!mapped) continue;
    if (!best || order.indexOf(mapped) > order.indexOf(best)) best = mapped;
  }
  const key = best ?? (input.hasOwnValues ? "loan" : "money");
  return {
    key,
    step: order.indexOf(key) + 1,
    isExample: !input.hasOwnValues,
  };
}
