// 첫 화면 A→B: 한 질문씩(상황→지역→돈) 묻고 결론 한 장으로 착지한다.
// 여기 있는 건 표시·분기 규칙만이다. 계산 규칙은 calc.ts가 그대로 맡는다.

import {
  formatMan,
  type Bottleneck,
  type ConditionsSource,
  type UserType,
} from "./calc.ts";

export type FirstFlowStep = 1 | 2 | 3;

export const FIRST_FLOW_STEP_LABELS: Record<FirstFlowStep, string> = {
  1: "상황",
  2: "지역",
  3: "돈",
};

/** 상황 선택지. id는 calc의 UserType과 1:1로 맞춘다(자격 오판 방지). */
export const SITUATION_OPTIONS: {
  id: UserType | "undecided";
  label: string;
  hint: string;
}[] = [
  {
    id: "newlywed-buy",
    label: "신혼이에요",
    hint: "둘이서 첫 집을 보고 있어요. 지금 전세·월세 중이어도 이걸 골라요",
  },
  {
    id: "wolse",
    label: "월세 살면서 첫 집을 봐요",
    hint: "신혼이 아니고, 무주택으로 처음 사요",
  },
  {
    id: "jeonse",
    label: "전세 살면서 첫 집을 봐요",
    hint: "신혼이 아니고, 보증금 돌려받는 시점도 함께 봐요",
  },
  {
    id: "owner",
    label: "집이 있는데 옮기고 싶어요",
    hint: "갈아타는 경우예요",
  },
  {
    id: "undecided",
    label: "아직 정하지 않았어요",
    hint: "예시로 먼저 둘러볼게요",
  },
];

/**
 * 3문항을 띄울지. 지역을 고른 기록이 있거나, 자기 숫자를 저장한
 * 재방문자는 건너뛰고 바로 결론으로 간다. 예시 기본값만 저장된
 * 상태는 처음 온 것으로 본다.
 */
export function shouldShowFirstFlow(input: {
  regionChosen: boolean;
  hasSavedUserConditions: boolean;
}): boolean {
  return !input.regionChosen && !input.hasSavedUserConditions;
}

/**
 * 돈 문항을 마친 뒤 숫자의 출처. 입력을 건드렸으면 내 숫자,
 * 안 건드렸으면 있던 그대로(예시면 예시, 내 숫자면 내 숫자)다.
 */
export function moneySourceAfterFlow(input: {
  moneyTouched: boolean;
  wasExample: boolean;
}): ConditionsSource {
  if (input.moneyTouched) return "user";
  return input.wasExample ? "example" : "user";
}

/** 결론 위 예시 경고. 자기 숫자로 오해하지 않게 금액까지 적는다. */
export function exampleBannerText(cashMan: number, incomeMan: number): string {
  return `예시 숫자로 계산했어요 — 내 숫자가 아니에요. 현금 ${formatMan(cashMan)} · 연소득 ${formatMan(incomeMan)} 기준이에요.`;
}

/** 결론 아래 "왜" 한 줄. 병목 코드(calc의 diagnose)를 쉬운 말로만 바꾼다. */
export function conclusionWhyLine(bottleneck: Bottleneck): string {
  if (bottleneck === "cash") {
    return "현금이 먼저 막혀요. 현금이 늘면 살 수 있는 값도 같이 늘어요.";
  }
  if (bottleneck === "existingDebt") {
    return "이미 있는 대출이 빌릴 수 있는 돈을 줄이고 있어요.";
  }
  return "소득으로 빌릴 수 있는 돈이 먼저 막혀요.";
}
