// 찾기 예산 듀얼 레인지 슬라이더.
//
// 양쪽 손잡이를 드래그해(터치·마우스, pointer events) 예산 범위를
// 정한다. 드래그 중에는 손잡이·구간·금액 라벨만 1:1로 따라가고
// 숫자가 실시간으로 바뀌며, 놓을 때 조건에 반영한다. 키보드
// 화살표·PageUp/Down·Home/End로도 조절할 수 있고 그때는 바로
// 반영한다. 손잡이 터치 영역은 44px, 라벨 영역 높이는 고정이라
// 드래그 중 레이아웃이 출렁이지 않는다(emil_motion).

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { formatMan } from "./calc";
import {
  BUDGET_RANGE_PAGE_STEPS,
  BUDGET_RANGE_STEP_MAN,
  budgetHandleValues,
  budgetRatioOf,
  budgetValueAtRatio,
  commitBudgetRange,
  snapBudgetValue,
  type BudgetRangeDomain,
  type BudgetRangeValues,
} from "./budgetRange";

type HandleSide = "min" | "max";

interface DragState {
  side: HandleSide;
  pointerId: number;
  start: { minMan: number; maxMan: number };
  current: { minMan: number; maxMan: number };
  moved: { min: boolean; max: boolean };
}

export interface BudgetRangeSliderProps {
  domain: BudgetRangeDomain;
  values: BudgetRangeValues;
  onCommit: (next: BudgetRangeValues) => void;
}

export function BudgetRangeSlider({ domain, values, onCommit }: BudgetRangeSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [dragValues, setDragValues] = useState<{ minMan: number; maxMan: number } | null>(null);
  const [activeSide, setActiveSide] = useState<HandleSide | null>(null);

  const shown = dragValues ?? budgetHandleValues(values, domain);
  const minRatio = budgetRatioOf(shown.minMan, domain);
  const maxRatio = budgetRatioOf(shown.maxMan, domain);
  const dragging = dragValues !== null;

  // 무관인 쪽은 금액 대신 무관임을 라벨에 적는다. 드래그로 값을
  // 정하는 중에는 실시간 금액을 보여준다.
  const minLabel =
    values.budgetMinMan > 0 || (dragging && dragRef.current?.moved.min)
      ? `${formatMan(shown.minMan)} 이상`
      : "하한 없음";
  const maxLabel =
    values.budgetMan > 0 || (dragging && dragRef.current?.moved.max)
      ? `${formatMan(shown.maxMan)} 이하`
      : `상한까지 ${formatMan(domain.ceilingMan)}`;
  // 손잡이가 가까우면 라벨 두 개가 겹치므로 하나로 합쳐 보여준다.
  const labelsMerged = maxRatio - minRatio < 0.34;
  const mergedLabel =
    minLabel === "하한 없음" && values.budgetMan === 0 && !dragging
      ? `예산 무관 · 상한까지 ${formatMan(domain.ceilingMan)}`
      : `${formatMan(shown.minMan)} ~ ${formatMan(shown.maxMan)}`;

  const valueFromPointer = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return domain.floorMan;
    return budgetValueAtRatio((clientX - rect.left) / rect.width, domain);
  };

  const applySide = (
    base: { minMan: number; maxMan: number },
    side: HandleSide,
    valueMan: number,
  ): { minMan: number; maxMan: number } => {
    const snapped = snapBudgetValue(valueMan, domain);
    // 손잡이는 서로를 넘지 않는다. 같은 값까지는 닿을 수 있다.
    return side === "min"
      ? { minMan: Math.min(snapped, base.maxMan), maxMan: base.maxMan }
      : { minMan: base.minMan, maxMan: Math.max(snapped, base.minMan) };
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const target = e.target as HTMLElement;
    const handleSide = target.closest<HTMLElement>("[data-budget-handle]")?.dataset
      .budgetHandle as HandleSide | undefined;
    const start = budgetHandleValues(values, domain);
    const pointerValue = valueFromPointer(e.clientX);
    // 손잡이를 직접 잡으면 그 손잡이, 트랙을 누르면 가까운 손잡이가
    // 그 자리로 와서 이어서 드래그된다.
    const side: HandleSide =
      handleSide ??
      (Math.abs(pointerValue - start.minMan) <= Math.abs(pointerValue - start.maxMan)
        ? "min"
        : "max");
    const current = handleSide ? start : applySide(start, side, pointerValue);
    dragRef.current = {
      side,
      pointerId: e.pointerId,
      start,
      current,
      moved: {
        min: current.minMan !== start.minMan,
        max: current.maxMan !== start.maxMan,
      },
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    setActiveSide(side);
    setDragValues(current);
    // 잡은 손잡이에 포커스를 둬서 놓은 뒤 키보드로 이어 조절할 수 있게.
    trackRef.current
      ?.querySelector<HTMLElement>(`[data-budget-handle="${side}"]`)
      ?.focus({ preventScroll: true });
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    const current = applySide(drag.current, drag.side, valueFromPointer(e.clientX));
    if (current.minMan === drag.current.minMan && current.maxMan === drag.current.maxMan)
      return;
    drag.current = current;
    drag.moved = {
      min: drag.moved.min || current.minMan !== drag.start.minMan,
      max: drag.moved.max || current.maxMan !== drag.start.maxMan,
    };
    setDragValues(current);
  };

  const endDrag = (e: PointerEvent<HTMLDivElement>, commit: boolean) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    dragRef.current = null;
    setDragValues(null);
    setActiveSide(null);
    if (commit && (drag.moved.min || drag.moved.max)) {
      onCommit(commitBudgetRange(values, drag.current, domain, drag.moved));
    }
  };

  const onKeyDown = (side: HandleSide) => (e: KeyboardEvent<HTMLDivElement>) => {
    const start = budgetHandleValues(values, domain);
    const current = side === "min" ? start.minMan : start.maxMan;
    let next: number | null = null;
    switch (e.key) {
      case "ArrowLeft":
      case "ArrowDown":
        next = current - BUDGET_RANGE_STEP_MAN;
        break;
      case "ArrowRight":
      case "ArrowUp":
        next = current + BUDGET_RANGE_STEP_MAN;
        break;
      case "PageDown":
        next = current - BUDGET_RANGE_STEP_MAN * BUDGET_RANGE_PAGE_STEPS;
        break;
      case "PageUp":
        next = current + BUDGET_RANGE_STEP_MAN * BUDGET_RANGE_PAGE_STEPS;
        break;
      case "Home":
        next = domain.floorMan;
        break;
      case "End":
        next = domain.ceilingMan;
        break;
      default:
        return;
    }
    e.preventDefault();
    const applied = applySide(start, side, next);
    const moved = {
      min: applied.minMan !== start.minMan,
      max: applied.maxMan !== start.maxMan,
    };
    if (!moved.min && !moved.max) return;
    onCommit(commitBudgetRange(values, applied, domain, moved));
  };

  const handle = (side: HandleSide) => {
    const isMin = side === "min";
    const value = isMin ? shown.minMan : shown.maxMan;
    const ratio = isMin ? minRatio : maxRatio;
    const valueText = isMin
      ? values.budgetMinMan > 0 || (dragging && dragRef.current?.moved.min)
        ? `${formatMan(value)} 이상`
        : "하한 없음"
      : values.budgetMan > 0 || (dragging && dragRef.current?.moved.max)
        ? `${formatMan(value)} 이하`
        : `예산 무관, 앱 계산 기준 상한 ${formatMan(domain.ceilingMan)}`;
    return (
      <div
        key={side}
        role="slider"
        tabIndex={0}
        data-budget-handle={side}
        className={`budget-range-handle${activeSide === side ? " active" : ""}`}
        style={{ left: `${ratio * 100}%` }}
        aria-label={isMin ? "찾기 예산 하한" : "찾기 예산 상한"}
        aria-valuemin={domain.floorMan}
        aria-valuemax={domain.ceilingMan}
        aria-valuenow={value}
        aria-valuetext={valueText}
        aria-orientation="horizontal"
        onKeyDown={onKeyDown(side)}
      >
        <span className="budget-range-knob" aria-hidden="true" />
      </div>
    );
  };

  return (
    <div
      className={`budget-range${dragging ? " dragging" : ""}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => endDrag(e, true)}
      onPointerCancel={(e) => endDrag(e, false)}
    >
      <div className="budget-range-labels" aria-hidden="true">
        {labelsMerged ? (
          <span
            className="budget-range-label merged"
            style={{
              left: `${((minRatio + maxRatio) / 2) * 100}%`,
              transform: `translateX(${(-(minRatio + maxRatio) / 2) * 100}%)`,
            }}
          >
            {mergedLabel}
          </span>
        ) : (
          <>
            <span
              className="budget-range-label"
              style={{ left: `${minRatio * 100}%`, transform: `translateX(${-minRatio * 100}%)` }}
            >
              {minLabel}
            </span>
            <span
              className="budget-range-label"
              style={{ left: `${maxRatio * 100}%`, transform: `translateX(${-maxRatio * 100}%)` }}
            >
              {maxLabel}
            </span>
          </>
        )}
      </div>
      <div className="budget-range-track" ref={trackRef}>
        <div
          className="budget-range-fill"
          style={{
            left: `${minRatio * 100}%`,
            width: `${(maxRatio - minRatio) * 100}%`,
          }}
        />
        {handle("min")}
        {handle("max")}
      </div>
      <div className="budget-range-ends" aria-hidden="true">
        <span>{formatMan(domain.floorMan)}</span>
        <span>앱 계산 기준 상한 {formatMan(domain.ceilingMan)}</span>
      </div>
    </div>
  );
}
