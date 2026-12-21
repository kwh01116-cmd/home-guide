// '한 장씩' 덱 제스처 상태머신: 축 잠금·취소 무판정·속도 판정.
// 카드 너비 350px이면 결정선은 max(110, 350*0.32)=112px다.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DECK_GESTURE,
  cancel,
  decisionLinePx,
  dragOffset,
  move,
  progress,
  release,
  start,
} from "../src/deckGesture.ts";

const X0 = 195;
const Y0 = 400;

/** 시작점 기준 [dx, dy, t] 목록을 순서대로 move한 상태를 만든다. */
function drag(points, cardWidth = 350) {
  let state = start(1, X0, Y0, 0, cardWidth);
  for (const [dx, dy, t] of points) {
    state = move(state, 1, X0 + dx, Y0 + dy, t);
  }
  return state;
}

/** dx까지 일정 간격으로 끌고 간다. */
function dragX(dx, durationMs, steps = 8) {
  const points = [];
  for (let i = 1; i <= steps; i++) {
    points.push([(dx * i) / steps, 0, (durationMs * i) / steps]);
  }
  return drag(points);
}

test("상수와 결정선: 카드 350px → 112px, 좁아도 최소 110px", () => {
  assert.deepEqual({ ...DECK_GESTURE }, {
    deadZonePx: 10,
    axisRatio: 1.4,
    lineRatio: 0.32,
    lineMinPx: 110,
    flickVelocity: 0.65,
    flickMinPx: 60,
    velocityWindowMs: 100,
  });
  assert.equal(decisionLinePx(350), 112);
  assert.equal(decisionLinePx(300), 110);
});

test("세로로 20px(가로 2px) 끌면 축이 y로 잠기고 판정 없음", () => {
  const state = drag([
    [1, 8, 16],
    [2, 20, 32],
    [60, 24, 48], // 축 잠금 뒤 가로로 꺾어도 y 고정
  ]);
  assert.equal(state.axis, "y");
  assert.equal(dragOffset(state), 0);
  assert.equal(release(state, 1).decision, null);
});

test("가로 195px 끌다 취소하면 절대 판정하지 않는다 (좌표 0,0 오판정 회귀)", () => {
  const state = dragX(-195, 120);
  assert.equal(state.axis, "x");
  const result = cancel(state);
  assert.equal(result.decision, null);
  assert.equal(result.suppressClick, true);
});

test("대각선 40,40은 가로 우세가 아니라 축 y, 판정 없음", () => {
  const state = drag([
    [10, 10, 16],
    [40, 40, 32],
  ]);
  assert.equal(state.axis, "y");
  assert.equal(release(state, 1).decision, null);
});

test("가로 60px를 600ms에 걸쳐 천천히 끌면 판정 없음", () => {
  const state = dragX(60, 600);
  assert.equal(state.axis, "x");
  assert.equal(release(state, 1).decision, null);
});

test("가로 -40px를 40ms에 빠르게 튕겨도 최소 거리 미달이라 판정 없음", () => {
  const state = dragX(-40, 40);
  assert.equal(release(state, 1).decision, null);
});

test("가로 100px를 800ms에 걸쳐 끌면 결정선 미달·속도 부족으로 판정 없음", () => {
  const state = dragX(100, 800);
  assert.ok(progress(state) < 1);
  assert.equal(release(state, 1).decision, null);
});

test("가로 80px를 80ms에 튕기면 속도로 남기기 판정", () => {
  const state = dragX(80, 80);
  assert.equal(release(state, 1).decision, "save");
});

test("가로 -180px 끌면 빼기 판정", () => {
  const state = dragX(-180, 300);
  assert.equal(progress(state), 1);
  assert.equal(release(state, 1).decision, "pass");
});

test("가로 +112px(결정선)를 천천히 끌어도 남기기 판정", () => {
  const state = dragX(112, 900);
  assert.equal(progress(state), 1);
  assert.equal(release(state, 1).decision, "save");
});

test("다른 pointerId의 move는 무시한다", () => {
  let state = start(1, X0, Y0, 0, 350);
  state = move(state, 2, X0 + 200, Y0, 50);
  assert.equal(state.lastX, X0);
  assert.equal(state.axis, null);
  assert.equal(release(state, 2).decision, null);
  state = move(state, 1, X0 + 30, Y0, 60);
  assert.equal(state.lastX, X0 + 30);
});

test("데드존을 넘으면 suppressClick true, 넘기 전에는 false", () => {
  const small = drag([[5, 0, 16]]);
  assert.equal(small.movedPastDeadZone, false);
  assert.equal(release(small, 1).suppressClick, false);
  assert.equal(cancel(small).suppressClick, false);
  const big = drag([[30, 0, 16]]);
  assert.equal(big.movedPastDeadZone, true);
  assert.equal(release(big, 1).suppressClick, true);
});

test("덱 화면 연결: cancel 분리, 임계값·스탬프 옛 기준 삭제", () => {
  const src = readFileSync(
    new URL("../src/swipeDeck.tsx", import.meta.url),
    "utf8",
  );
  assert.ok(!src.includes("SWIPE_THRESHOLD"), "옛 임계값 90이 남으면 안 됨");
  assert.ok(!src.includes("/ 80"), "옛 스탬프 기준 80이 남으면 안 됨");
  assert.match(src, /onPointerCancel/);
  assert.match(src, /onLostPointerCapture/);
  assert.match(src, /setPointerCapture/);
  assert.match(src, /prefers-reduced-motion/);
});
