/**
 * 탭 아이콘 선택 모션 구조 테스트.
 * 탭바/사이드바 클릭 때만 1회, 320–450ms, transform만, reduced-motion 끔.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const app = read("src/App.tsx");
const icon = read("src/brand/Icon.tsx");
const styles = read("src/styles.css");

test("탭 모션은 탭 버튼 클릭으로만 붙고 같은 탭 재탭도 재생된다", () => {
  assert.match(app, /data-tab-item=\{t\.id\}/);
  assert.match(app, /setTabMotion\(\(prev\) => \(\{ id: t\.id, seq: \(prev\?\.seq \?\? 0\) \+ 1 \}\)\)/);
  assert.match(app, /tab-icon tab-icon-motion/);
  // SVG 부분 transform용 부분 클래스 (방법 점·내 정보 머리/어깨)
  assert.match(icon, /icon-face-\$\{i\}/);
  assert.match(icon, /icon-line-\$\{i\}/);
});

test("탭 5개 모션이 320–450ms·1회이고 keyframes는 transform만 움직인다", () => {
  for (const id of ["home", "find", "cheongyak", "ways", "me"]) {
    assert.match(styles, new RegExp(`\\.tab\\[data-tab-item="${id}"\\] \\.tab-icon-motion`));
  }
  const block = styles.slice(
    styles.indexOf("/* 탭 아이콘 선택 모션"),
    styles.indexOf("@media (prefers-reduced-motion: reduce)", styles.indexOf("/* 탭 아이콘 선택 모션")),
  );
  const durations = [...block.matchAll(/animation: [a-z-]+ (\d+)ms [^;]* 1;/g)].map((m) =>
    Number(m[1]),
  );
  assert.ok(durations.length >= 7, `모션 ${durations.length}개`);
  for (const d of durations) assert.ok(d >= 320 && d <= 450, `${d}ms 범위 밖`);
  // 지연이 있는 경로 끝점도 전체 450ms 안에 끝난다
  const delay = Number(block.match(/\.icon-face-1 \{ animation-delay: (\d+)ms/)[1]);
  assert.ok(Math.min(...durations) + delay <= 450);
  const keyframes = [...block.matchAll(/@keyframes [a-z-]+ \{([\s\S]*?)\n\}/g)];
  assert.ok(keyframes.length >= 7);
  for (const [, body] of keyframes) {
    for (const decl of body.matchAll(/\{ ([a-z-]+):/g)) {
      assert.equal(decl[1], "transform", `transform 외 속성 ${decl[1]}`);
    }
  }
});

test("prefers-reduced-motion에서는 탭 모션을 끈다", () => {
  assert.match(
    styles,
    /@media \(prefers-reduced-motion: reduce\) \{\s*\.tab-icon-motion,\s*\.tab-icon-motion \.icon-face \{\s*animation: none !important;/,
  );
});
