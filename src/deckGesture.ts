// '한 장씩' 덱 제스처 상태머신 (순수 로직).
//
// 고치는 버그: pointercancel을 pointerup과 같은 핸들러로 처리해 취소
// 이벤트의 좌표(0,0)가 dx=-195 같은 큰 음수로 읽혀 "빼기"로 오판정됐다.
// 축 잠금·시작 Y·속도 판정이 없어 세로 스크롤·대각선 끌기도 판정으로
// 새어 나갔고, 임계값(90)과 스탬프 기준(80)이 서로 달랐다.
//
// 규칙:
// - 축은 데드존을 넘는 순간 누적 dx/dy로 한 번만 정하고 손을 뗄 때까지
//   고정한다. |dx| > |dy| * 1.4 일 때만 가로(x), 아니면 세로(y)다.
// - cancel은 절대 판정하지 않는다. release/cancel은 이벤트 좌표를 쓰지
//   않고 마지막 move 좌표(lastX)만 본다.
// - 판정: 가로축이고 (결정선 도달) 또는 (빠른 튕김: 속도·최소 거리·
//   방향 일치). 속도는 최근 100ms 표본의 (마지막 x - 첫 x) / dt 다.
// node 테스트가 직접 import할 수 있게 erasable 문법만 쓴다.

export const DECK_GESTURE = {
  deadZonePx: 10,
  axisRatio: 1.4,
  lineRatio: 0.32,
  lineMinPx: 110,
  flickVelocity: 0.65,
  flickMinPx: 60,
  velocityWindowMs: 100,
} as const;

export type Axis = "x" | "y" | null;

export interface GestureSample {
  t: number;
  x: number;
}

export interface GestureState {
  pointerId: number;
  x0: number;
  y0: number;
  lastX: number;
  lastY: number;
  axis: Axis;
  movedPastDeadZone: boolean;
  samples: GestureSample[];
  linePx: number;
}

export interface GestureResult {
  decision: "save" | "pass" | null;
  suppressClick: boolean;
}

/** 카드 너비 기준 결정선(px). 좁은 카드에서도 최소값을 보장한다. */
export function decisionLinePx(cardWidth: number): number {
  const width = Number.isFinite(cardWidth) && cardWidth > 0 ? cardWidth : 0;
  return Math.max(
    DECK_GESTURE.lineMinPx,
    Math.round(width * DECK_GESTURE.lineRatio),
  );
}

export function start(
  pointerId: number,
  x: number,
  y: number,
  t: number,
  cardWidth: number,
): GestureState {
  return {
    pointerId,
    x0: x,
    y0: y,
    lastX: x,
    lastY: y,
    axis: null,
    movedPastDeadZone: false,
    samples: [{ t, x }],
    linePx: decisionLinePx(cardWidth),
  };
}

export function move(
  state: GestureState,
  pointerId: number,
  x: number,
  y: number,
  t: number,
): GestureState {
  // 다른 포인터(두 번째 손가락 등)의 움직임은 무시한다.
  if (pointerId !== state.pointerId) return state;
  const dx = x - state.x0;
  const dy = y - state.y0;
  let { axis, movedPastDeadZone } = state;
  if (!movedPastDeadZone && Math.hypot(dx, dy) > DECK_GESTURE.deadZonePx) {
    movedPastDeadZone = true;
    // 축은 이 순간 한 번만 정한다. 이후 방향이 바뀌어도 고정이다.
    axis = Math.abs(dx) > Math.abs(dy) * DECK_GESTURE.axisRatio ? "x" : "y";
  }
  const samples = [
    ...state.samples.filter(
      (s) => t - s.t <= DECK_GESTURE.velocityWindowMs,
    ),
    { t, x },
  ];
  return { ...state, lastX: x, lastY: y, axis, movedPastDeadZone, samples };
}

/** 가로축으로 잠겼을 때만 카드가 따라 움직이는 거리(px). */
export function dragOffset(state: GestureState): number {
  return state.axis === "x" ? state.lastX - state.x0 : 0;
}

/** 결정선까지의 진행도 0~1. 스탬프 투명도와 버튼 강조가 같은 값을 쓴다. */
export function progress(state: GestureState): number {
  if (state.linePx <= 0) return 0;
  return Math.min(1, Math.abs(dragOffset(state)) / state.linePx);
}

/** 최근 100ms 표본 속도(px/ms). 표본 간격이 너무 짧으면 0으로 본다. */
export function velocity(state: GestureState): number {
  const samples = state.samples;
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1];
  const windowed = samples.filter(
    (s) => last.t - s.t <= DECK_GESTURE.velocityWindowMs,
  );
  if (windowed.length < 2) return 0;
  const first = windowed[0];
  const dt = last.t - first.t;
  if (dt < 16) return 0;
  return (last.x - first.x) / dt;
}

export function release(
  state: GestureState,
  pointerId: number,
): GestureResult {
  if (pointerId !== state.pointerId) {
    return { decision: null, suppressClick: false };
  }
  const suppressClick = state.movedPastDeadZone;
  if (state.axis !== "x") return { decision: null, suppressClick };
  // 이벤트 좌표가 아니라 마지막 move 좌표만으로 판정한다.
  const dx = state.lastX - state.x0;
  const v = velocity(state);
  const pastLine = Math.abs(dx) >= state.linePx;
  const flicked =
    Math.abs(v) >= DECK_GESTURE.flickVelocity &&
    Math.abs(dx) >= DECK_GESTURE.flickMinPx &&
    Math.sign(v) === Math.sign(dx);
  if (!pastLine && !flicked) return { decision: null, suppressClick };
  return { decision: dx > 0 ? "save" : "pass", suppressClick };
}

/** 취소(스크롤 인계·시스템 제스처 등)는 절대 판정하지 않는다. */
export function cancel(state: GestureState): GestureResult {
  return { decision: null, suppressClick: state.movedPastDeadZone };
}
