/**
 * 로고 홈 버튼 테스트 (2026-12-22 Kim 지시).
 * 왼쪽 위 로고(모바일 상단바·데스크톱 사이드바)를 누르면 홈으로 가고,
 * 지붕·고리 무브먼트가 600ms 1회 재생된다. reduced-motion에서는 정지.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const app = read("src/App.tsx");
const styles = read("src/styles.css");
const logo = read("src/brand/BrandLogo.tsx");

test("로고 버튼: 상단바·사이드바 모두 aria-label 홈으로 + navigate home", () => {
  const buttons = app.match(/className=\{logoMotionPlaying \? "logo-home-btn logo-motion" : "logo-home-btn"\}/g);
  assert.equal(buttons?.length, 2);
  assert.equal(app.match(/aria-label="홈으로"/g)?.length, 2);
  assert.match(app, /setLogoMotionSeq\(\(v\) => v \+ 1\);\s+setLogoMotionPlaying\(true\);\s+navigate\("home"\);/);
});

test("로고 부품 클래스: 지붕·두 고리·워드마크 (좌표 무변경)", () => {
  for (const cls of ["logo-roof", "logo-ring-l", "logo-ring-r", "logo-word"]) {
    assert.match(logo, new RegExp(`logo-part ${cls}`));
  }
});

test("무브먼트: 600ms 1회, 터치 타깃 44px, reduced-motion 정지", () => {
  assert.match(styles, /\.logo-home-btn \{[^}]*min-height: 44px;/);
  assert.match(styles, /\.logo-motion \.logo-roof \{ animation: logo-roof-lift 600ms/);
  assert.match(styles, /\.logo-motion \.logo-ring-l \{ animation: logo-ring-settle-l 600ms/);
  assert.match(styles, /\.logo-motion \.logo-ring-r \{ animation: logo-ring-settle-r 600ms/);
  assert.match(
    styles,
    /@media \(prefers-reduced-motion: reduce\) \{\s+\.logo-motion \.logo-part \{ animation: none !important; \}/,
  );
});
