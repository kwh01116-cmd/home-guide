/** D3 레이아웃·사소 다듬기 회귀 (검수 사소 13~19·21·24·25). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const app = read("src/App.tsx");
const calc = read("src/calc.ts");
const receipt = read("src/receiptSheet.tsx");
const receiptCss = read("src/receipt.css");
const styles = read("src/styles.css");
const index = read("index.html");

test("13 구간 사유 라벨을 생산자·렌더러가 겹쳐 말하지 않는다", () => {
  assert.doesNotMatch(calc, /note: `구간 사유:/);
});

test("14 스크롤 행 칩·월세 통계·후보 배지 320px 넘침 방지", () => {
  assert.match(styles, /\.chip-scroll \.chip \{ max-width: none; \}/);
  assert.match(styles, /\.stat-3col \.stat-num \{ white-space: normal;/);
  assert.match(styles, /\.cand-badges \{ max-width: 132px;/);
  assert.match(receiptCss, /\.receipt-sheet > \* \{ min-width: 0; \}/);
});

test("15 영수증: 배경 맥락 유지·슬라이더 고정·우리살집 중복 없음", () => {
  assert.match(app, /if \(!route\.receipt\) \{/);
  assert.doesNotMatch(receipt, /receipt-slot-brand/);
  assert.match(receipt, /className="receipt-controls"/);
  assert.match(receiptCss, /\.receipt-controls \{\s+position: sticky;/);
});

test("17 상한 결론 숫자는 카운트업 중간값을 보이지 않는다", () => {
  assert.doesNotMatch(app, /duration = 600/);
  assert.match(app, /function CountUpMan[\s\S]{0,200}formatMan\(p\.valueMan\)/);
});

test("19 다크 기본값은 기기 설정을 따른다 (저장값은 존중)", () => {
  assert.match(app, /return v === "light" \|\| v === "dark" \|\| v === "system" \? v : "system";/);
  assert.match(index, /pref !== "light"/);
});

test("21 요인 개수 하드코딩 문구가 없다", () => {
  assert.doesNotMatch(app + read("src/guide.tsx"), /요인 219개/);
});

test("25 큰 비율·날짜 입력 표기", () => {
  const card = read("src/candidateCard.tsx");
  assert.match(card, /pct > 150/);
  assert.match(read("src/jeonseCalcPanel.tsx"), /type="date"\s+lang="ko"/);
});
