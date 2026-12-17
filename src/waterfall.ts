// 대출 waterfall 도식 데이터 (순수 함수). calc.ts 기존 함수만 조합한다 —
// 새 대출 규칙을 만들지 않는다. 각 줄은 "그 항이 허용하는 대출액(만원)"이고,
// 실제 대출은 가장 작은 항으로 정해진다. 자기자본 줄은 규모 비교용이다.
import {
  bangGongjeTotalManFor,
  diagnose,
  effectiveCashMan,
  resolveConditions,
  type Conditions,
} from "./calc.ts";

export interface WaterfallRow {
  id: "cash" | "ltv" | "bang" | "dsr";
  label: string;
  /** 만원. null이면 확인 필요(막대 없음) */
  man: number | null;
  /** 대출을 실제로 묶는 항인가 */
  binding: boolean;
}

/** 병목 줄 '왜?' 칩이 여는 대표 카드와 칩에 적을 짧은 이름. */
export interface BottleneckWhyCard {
  cardId: string;
  label: string;
}

/**
 * 대출 도식 병목 줄의 '왜?' 칩 (브리프 4.7).
 * 방공제 병목은 mci, DSR 병목은 fixed-rate·existing-debt 카드로 간다.
 * 현금·LTV 줄은 '대출 네 항' 카드가 ⑨에서 생기기 전까지 칩이 없고,
 * 병목이 아닌 줄에도 칩을 띄우지 않는다(해당 상태일 때만).
 */
export function bottleneckWhyCards(row: WaterfallRow): BottleneckWhyCard[] {
  if (!row.binding) return [];
  if (row.id === "bang") return [{ cardId: "mci", label: "방공제 면제" }];
  if (row.id === "dsr") {
    return [
      { cardId: "fixed-rate", label: "고정금리" },
      { cardId: "existing-debt", label: "기존대출" },
    ];
  }
  return [];
}

export interface LoanWaterfall {
  rows: WaterfallRow[];
  bottleneckLabel: string;
  /** 방공제 면제 미확인이라 차감 줄이 가정에 기대는가 */
  bangUnconfirmed: boolean;
}

export function loanWaterfall(conditions: Conditions): LoanWaterfall {
  const c = resolveConditions(conditions);
  const d = diagnose(c);
  const cash = effectiveCashMan(c);
  const bang = bangGongjeTotalManFor(c);
  const bangUnconfirmed = c.bangGongjeExempt === undefined;
  const ltvRoom = d.ltvLoanRoomMan;
  const bangRoom =
    bang === null ? null : Math.max(0, ltvRoom - (c.bangGongjeExempt ? 0 : bang));
  const incomeCap = Math.min(d.effectiveCapMan, d.dtiCapMan);
  const loanCaps: [WaterfallRow["id"], number][] = [
    ["ltv", ltvRoom],
    ...(bangRoom !== null && !c.bangGongjeExempt
      ? [["bang", bangRoom] as [WaterfallRow["id"], number]]
      : []),
    ["dsr", incomeCap],
  ];
  const bindingId = loanCaps.reduce((a, b) => (b[1] < a[1] ? b : a))[0];
  const rows: WaterfallRow[] = [
    { id: "cash", label: "내 현금", man: cash, binding: false },
    { id: "ltv", label: "LTV 대출 여력", man: ltvRoom, binding: bindingId === "ltv" },
  ];
  if (!c.bangGongjeExempt) {
    rows.push({
      id: "bang",
      label: bang === null ? "방공제 차감 후" : "방공제 차감",
      man: bangRoom,
      binding: bindingId === "bang",
    });
  }
  rows.push({
    id: "dsr",
    label: d.dtiCapMan < d.effectiveCapMan ? "DTI 상한" : "DSR 상한",
    man: incomeCap,
    binding: bindingId === "dsr",
  });
  return { rows, bottleneckLabel: d.bottleneckLabel, bangUnconfirmed };
}
