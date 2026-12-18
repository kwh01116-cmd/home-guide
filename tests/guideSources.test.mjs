import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { guideSourceUrl } from "../src/guideSources.ts";
import { loanWaterfall } from "../src/waterfall.ts";
import { DEFAULT_CONDITIONS } from "../src/calc.ts";

test("guideSourceUrl: 확인한 공식 포털만 링크, 나머지는 null(확인 필요 표시)", () => {
  assert.equal(
    guideSourceUrl("주택공급에 관한 규칙 제41조·청약홈 특별공급 안내 · 2026-12-14 확인"),
    "https://www.applyhome.co.kr",
  );
  assert.equal(
    guideSourceUrl("한국주택금융공사 보금자리론 업무처리기준 · 2026-12-14 확인"),
    "https://www.hf.go.kr",
  );
  assert.equal(
    guideSourceUrl("지방세법·지방세특례제한법 제36조의3 · 2026-12-14 계산"),
    "https://www.law.go.kr",
  );
  // 랜딩 미확인 출처는 가짜 링크를 만들지 않는다
  assert.equal(guideSourceUrl("마이홈포털·주택도시기금 신생아 특례 안내"), "https://nhuf.molit.go.kr");
  assert.equal(guideSourceUrl("비즈워치 2026-11 보도 · 2026-12-14 확인"), null);
  assert.equal(guideSourceUrl("계산 · 2026-12-13~14 기준"), null);
  assert.equal(guideSourceUrl("매물·실거래 개별 확인 · 2026-12-14"), null);
});

test("loanWaterfall: 예시 조건 병목 항과 숫자", () => {
  const wf = loanWaterfall(DEFAULT_CONDITIONS);
  const byId = Object.fromEntries(wf.rows.map((r) => [r.id, r]));
  assert.equal(byId.cash.man, 5000);
  // LTV 70% 여력 = 5000/0.3*0.7 ≈ 11,667
  assert.ok(Math.abs(byId.ltv.man - 11667) <= 1);
  // 방공제 서울 5,500 차감
  assert.equal(byId.bang.man, byId.ltv.man - 5500);
  assert.ok(byId.dsr.man > byId.ltv.man);
  assert.equal(wf.rows.filter((r) => r.binding).length, 1);
  assert.equal(byId.bang.binding, true);
});

test("loanWaterfall: 방공제 면제면 차감 줄이 없다", () => {
  const wf = loanWaterfall({ ...DEFAULT_CONDITIONS, bangGongjeExempt: true });
  assert.equal(wf.rows.some((r) => r.id === "bang"), false);
  assert.equal(wf.rows.filter((r) => r.binding).length, 1);
});

test("가이드 카드 문구에 내부 파일명이 노출되지 않는다", () => {
  const guide = readFileSync(new URL("../src/guide.tsx", import.meta.url), "utf8");
  // 카드 본문 문자열에 calc.ts 같은 개발 파일명이 들어가면 안 된다.
  assert.doesNotMatch(guide, /\b[\w-]+\.tsx?\b/);
});
