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

// --- 카드 내부 간격 전수 (2026-12-21 Kim 실기기 사진) ---
test("카드 내부: 제목→본문 8, 본문→칩/버튼 12, 마지막 요소 margin 0", () => {
  assert.match(styles, /\.card-head \+ \.conclusion, \.card-head \+ \.section-note,/);
  assert.match(styles, /\.card > \.chip-row, \.fold-body > \.chip-row \{ margin-top: var\(--box-gap\); \}/);
  assert.match(styles, /\.card > :last-child, \.fold-body > :last-child,/);
  assert.match(styles, /\.card-actions \{ margin-top: var\(--box-gap\); \}/);
});

test("시트 좌우 인셋 20 통일, 칩 행 아래 이중 간격 없음", () => {
  assert.match(styles, /\.sheet \{ padding: 8px var\(--space-5\)/);
  assert.match(styles, /\.sheet-head \{ padding: 16px var\(--space-5\) var\(--box-gap\); margin: -8px calc\(-1 \* var\(--space-5\)\) 0; \}/);
  assert.match(styles, /\.sheet \.chip-row \{ margin-bottom: 0; \}/);
  assert.match(styles, /\.deck-sheet-actions \{/);
});

test("카드 안 접힘(용어 풀이)은 위 본문과 box-gap, 접힘 본문 패딩 규칙", () => {
  assert.match(styles, /\.card > \.fold, \.sheet \.card > \.fold \{ margin-top: var\(--box-gap\); margin-bottom: 0; \}/);
  assert.match(styles, /\.fold-body \{ padding: var\(--space-1\) var\(--space-4\) var\(--space-4\); \}/);
  assert.match(styles, /\.fold-head \{ padding: 14px var\(--space-4\); row-gap: var\(--space-1\); \}/);
});

test("경고 박스·빈 카드·진행바 간격 토큰", () => {
  assert.match(styles, /\.ceiling-note-box, \.dup-box, \.error-list \{\n  padding: var\(--box-gap\) var\(--space-4\);/);
  assert.match(styles, /\.cheongyak-empty \{ padding: var\(--space-5\) var\(--space-4\); \}/);
  assert.match(styles, /\.buying-progress \{ margin-top: var\(--space-4\); \}/);
  assert.match(styles, /\.buying-steps \{ margin-top: var\(--space-2\); \}/);
});

// --- 청약 좁은 셀 넘침 (2026-12-22 Kim 실기기 사진) ---
test("7일 일정 셀: 날짜·시작/마감 한 줄 고정, 좁은 폭 단계 축소", () => {
  assert.match(styles, /\.cheongyak-week \{ gap: 4px; \}/);
  assert.match(styles, /\.cheongyak-day \{ min-width: 0; padding: 8px 0; \}/);
  assert.match(styles, /\.cheongyak-day-date \{\n  font-size: 12\.5px; letter-spacing: -0\.03em; white-space: nowrap;\n\}/);
  assert.match(styles, /\.cheongyak-day-counts span \{ white-space: nowrap; \}/);
  assert.match(styles, /@media \(max-width: 340px\) \{[\s\S]*?\.cheongyak-day-date \{ font-size: 11\.5px; \}/);
  assert.match(desktop, /\.cheongyak-day-date \{ flex: none; font-size: 14px;/);
});

test("KPI 타일·지역 히트·온도계 칩: 좁은 셀 한 줄 고정", () => {
  assert.match(styles, /\.cheongyak-kpi-num \{ font-size: 22px; white-space: nowrap; \}/);
  assert.match(styles, /\.cheongyak-tile \{ min-width: 0; padding: 8px 0; white-space: nowrap; \}/);
  assert.match(styles, /\.cheongyak-hero-thermo \.chip \{ white-space: nowrap; \}/);
});
