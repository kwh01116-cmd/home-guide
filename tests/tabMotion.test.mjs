/**
 * 탭 아이콘 모션 v2 구조 테스트.
 * 탭별 장면(지붕 열림+하트 연기+창문 점등 / 돋보기+핀 / 티켓 절취+별 /
 * 경로+깃발 / 반지 맞물림)이 탭 클릭 때만 600ms 이내 1회 재생되고,
 * 끝나면 활성 상태 그림으로 남으며, reduced-motion에서는 모션만 꺼진다.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const app = read("src/App.tsx");
const tabIcon = read("src/brand/TabIcon.tsx");
const styles = read("src/styles.css");

test("탭 모션은 탭 버튼 클릭으로만 붙고 같은 탭 재탭도 재생되며 680ms 뒤 떼어진다", () => {
  assert.match(app, /data-tab-item=\{t\.id\}/);
  assert.match(app, /setTabMotion\(\(prev\) => \(\{ id: t\.id, seq: \(prev\?\.seq \?\? 0\) \+ 1 \}\)\)/);
  assert.match(app, /tab-icon tab-icon-motion/);
  assert.match(app, /setTimeout\(\(\) => setTabMotion\(null\), 680\)/);
  assert.match(app, /<TabIcon/);
});

test("탭 5개 장면 부품이 TabIcon에 있다", () => {
  for (const part of [
    "tm-roof", "tm-smoke-heart", "tm-window", // 홈
    "tm-lens", "tm-pin", "tm-map-fold", // 집 찾기
    "tm-stub", "tm-perf", "tm-star", // 청약
    "tm-route-draw", "tm-traveler", "tm-flag", // 방법
    "tm-ring-l", "tm-ring-r", "tm-sweep", // 내 정보
  ]) {
    assert.match(tabIcon, new RegExp(part), part);
  }
  // 경로 그리기는 pathLength=100 기준, 신분증 스윕 clipPath는 인스턴스별 고유 id
  assert.match(tabIcon, /pathLength=\{100\}/);
  assert.match(tabIcon, /useId\(\)/);
});

test("모든 장면 애니메이션이 600ms·1회이고 탭별로 연결된다", () => {
  const block = styles.slice(
    styles.indexOf("/* 탭 아이콘 모션 v2"),
    styles.indexOf("/* ---------- 히어로 ---------- */"),
  );
  assert.ok(block.length > 0, "v2 블록 없음");
  for (const id of ["home", "find", "cheongyak", "ways", "me"]) {
    assert.match(block, new RegExp(`\\.tab\\[data-tab-item="${id}"\\] \\.tab-icon-motion`));
  }
  const animations = [...block.matchAll(/animation: (tm-[a-z-]+) (\d+)ms [^;]* both;/g)];
  assert.ok(animations.length >= 15, `애니메이션 ${animations.length}개`);
  for (const [, name, d] of animations) {
    assert.ok(Number(d) <= 600, `${name} ${d}ms > 600ms`);
    assert.match(block, new RegExp(`@keyframes ${name} \\{`), `${name} keyframes 없음`);
  }
  // 부품 회전축은 fill-box 기준 (없으면 SVG 원점 기준으로 돈다)
  assert.match(block, /\.tab-svg \.tm-part \{ transform-box: fill-box; \}/);
  assert.match(block, /\.tab-svg \{ overflow: visible;/);
});

test("활성 상태 그림은 애니메이션과 분리된 기본 스타일로 남는다", () => {
  for (const rule of [
    /\.tab\.active \.tab-svg \.tm-smoke-heart \{ opacity: 1; \}/,
    /\.tab\.active \.tab-svg \.tm-window \{ fill-opacity: 1; \}/,
    /\.tab\.active \.tab-svg \.tm-pin \{ opacity: 1; \}/,
    /\.tab\.active \.tab-svg \.tm-star \{ opacity: 1; \}/,
    /\.tab\.active \.tab-svg \.tm-stub \{ transform: translate\(1\.6px, -0\.6px\) rotate\(4deg\); \}/,
    /\.tab\.active \.tab-svg \.tm-route-draw \{ stroke-dashoffset: 0; \}/,
    /\.tab\.active \.tab-svg \.tm-flag \{ opacity: 1; \}/,
    /\.tab\.active \.tab-svg \.tm-accent \{ opacity: 1; \}/,
  ]) {
    assert.match(styles, rule);
  }
});

test("prefers-reduced-motion에서는 모션만 끄고 활성 그림은 유지한다", () => {
  assert.match(
    styles,
    /@media \(prefers-reduced-motion: reduce\) \{\s*\.tab-icon-motion \.tm-part \{\s*animation: none !important;/,
  );
});
