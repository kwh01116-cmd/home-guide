/**
 * 박스 간격 규칙 테스트 (2026-12-21 Kim 지적).
 * 쌓인 박스 사이는 --box-gap(12px), 섹션 제목 위는 --section-gap(24px).
 * 점선 줄(dashed-row)이 위 카드에 붙고 아래 박스와 벌어지던 비대칭과
 * 카드 뒤 접힘이 붙던 자리(청약 빈 카드·공공임대 목록·내 돈 시트)의
 * 재발을 막는다. 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const brand = read("src/brand.css");
const styles = read("src/styles.css");
const desktop = read("src/desktop.css");

test("간격 토큰: box-gap 12, section-gap 24", () => {
  assert.match(brand, /--box-gap: var\(--space-3\);/);
  assert.match(brand, /--section-gap: var\(--space-6\);/);
  assert.match(brand, /--space-3: 12px;/);
  assert.match(brand, /--space-6: 24px;/);
});

test("점선 줄은 위아래 모두 box-gap (붙음 0px·아래 16px 비대칭 금지)", () => {
  assert.match(styles, /\.dashed-row \{ margin: var\(--box-gap\) 0; \}/);
});

test("카드 목록·접힘·제안 박스 간격이 box-gap 하나로 통일", () => {
  assert.match(styles, /\.card-list, \.fold-body \.card-list \{ gap: var\(--box-gap\); \}/);
  assert.match(styles, /\.discover-entry, \.fold, \.way-card/);
  assert.match(styles, /\.next-step-card, \.verdict-home \.next-step-card \{ margin: var\(--box-gap\) 0; \}/);
  assert.match(desktop, /gap: var\(--box-gap\);/);
});

test("카드 뒤 접힘이 붙지 않게 인접 규칙이 있다", () => {
  assert.match(styles, /\.card \+ \.fold, \.card-list \+ \.fold, \.empty-card \+ \.fold \{/);
});

test("섹션 제목 위 section-gap, 버튼 뒤 제목은 합산 24", () => {
  assert.match(styles, /\.section-title \{ margin: var\(--section-gap\) 4px var\(--box-gap\); \}/);
  assert.match(styles, /\.find-open \+ \.section-title \{ margin-top: var\(--box-gap\); \}/);
});
