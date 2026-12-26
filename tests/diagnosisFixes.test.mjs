/**
 * 2026-12-26 앱 진단에서 나온 문장·흐름 수정 회귀 방지.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { applyUserTypeDefaults, evaluateCandidate, evaluatePaths, recommendPath, resolveConditions } from "../src/calc.ts";
import { discoverHeadline } from "../src/discoverRange.ts";
import { guideFit, regionCompare } from "../src/fit.ts";
import { keptVerdictText } from "../src/homeFocus.ts";
import { isHomeHash } from "../src/route.ts";

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
// 예시값만 쓴다: 신혼, 현금 1.5억, 연소득 7천
const cond = applyUserTypeDefaults(
  resolveConditions({
    cashMan: 15000,
    incomeMan: 7000,
    existingDebtMan: 0,
    monthlySavingMan: 200,
    region: "seoul",
    regulated: true,
    firstHome: true,
  }),
  "newlywed-buy",
);
const home = (id, priceMan) => ({
  id,
  name: id,
  address: "노원구 중계동",
  priceMan,
  areaSqm: 59,
  builtYear: 2010,
});

test("담은 집 문장: 경계인 집을 현금 부족으로 부르지 않는다", () => {
  assert.equal(evaluateCandidate(38500, cond).verdict, "borderline");
  const one = keptVerdictText(["borderline"]);
  assert.doesNotMatch(one.headline + one.sub, /부족|없어요/);
  assert.match(keptVerdictText(["unaffordable"]).sub, /모두 현금 부족/);
  assert.match(keptVerdictText(["borderline", "unaffordable"]).sub, /경계 1곳, 현금 부족 1곳/);
  assert.match(keptVerdictText(["affordable", "unaffordable"]).headline, /살 수 있는 곳이 1곳/);
});

const args = (candidates, compareCandidates) => ({
  conditions: cond,
  fit: {},
  candidates,
  candidateKind: "내 후보",
  compareCandidates,
  stations: [],
  regionLabel: "서울 전역",
});

test("홈 지역 근거: 상한 안의 경계 후보를 '상한을 넘어요'라고 하지 않는다", () => {
  const region = (c) => guideFit(args(c)).axes.find((a) => a.id === "region");
  const near = region([home("가", 38500)]);
  assert.equal(near.mark, "q");
  assert.match(near.line, /경계 1곳, 확인 필요/);
  assert.match(region([home("나", 90000)]).line, /상한을 넘어요/);
});

test("비교 결론: 한 곳이 모자라면 '둘 다 현금 범위 안'이라고 하지 않는다", () => {
  const near = home("가까운집", 38500);
  const far = home("먼집", 56500);
  const mixed = regionCompare(args([near], [near, far]));
  assert.doesNotMatch(mixed.conclusion, /둘 다/);
  assert.match(mixed.conclusion, /가까운집 쪽은 경계/);
  assert.match(mixed.rows[0].cells[0], /경계, 확인 필요/);
  const both = regionCompare(args([near], [near, home("비슷한집", 38600)]));
  assert.match(both.conclusion, /둘 다 경계/);
});

test("비길 때 문장에 '이(가)'가 남지 않는다", () => {
  const r = recommendPath(evaluatePaths(cond, [38500]), "newlywed-buy");
  assert.equal(r.pathId, null);
  assert.doesNotMatch(r.reason, /이\(가\)/);
  assert.match(r.reason, /저축 후 사기가 동률/);
});

test("공유받은 주소와 홈 주소를 가린다", () => {
  for (const h of ["", "#/home", "#/"]) assert.equal(isHomeHash(h), true, h);
  for (const h of ["#/cheongyak", "#/find/jeonse", "#/receipt/38500", "#/ways/now", "#/me"])
    assert.equal(isHomeHash(h), false, h);
  assert.match(read("App.tsx"), /finishLabel=\{flowLandsOnLink \? "이어서 보기" : undefined\}/);
});

test("제안 받기: 누른 뒤 결과 위치로 옮긴다", () => {
  const app = read("App.tsx");
  assert.equal(app.match(/onClick=\{askDiscover\}/g)?.length, 2); // 다시 받기, 담은 집이 있을 때의 제안 받기
  assert.match(app, /ref=\{discoverTopRef\} className="discover-anchor"/);
});

test("'구간 사유'를 두 번 말하지 않는다", () => {
  assert.doesNotMatch(read("App.tsx"), /구간 사유: \{p\.ceilingRangeNote\}/);
});

test("단지 제안 제목: 경계를 \"살 수 없다\"로 묶지 않는다", () => {
  const mixed = discoverHeadline({ shown: 5, affordable: 0, borderline: 2 });
  assert.equal(mixed.title, "경계 2곳 · 저축하면 닿는 단지 3곳");
  assert.doesNotMatch(mixed.note, /살 수 있는 곳은 없습니다/);
  assert.match(mixed.note, /확인이 필요합니다/);
  assert.equal(
    discoverHeadline({ shown: 4, affordable: 1, borderline: 1 }).title,
    "지금 살 수 있는 단지 1곳 · 경계 1곳 · 저축하면 닿는 단지 2곳",
  );
  assert.equal(
    discoverHeadline({ shown: 2, affordable: 1, borderline: 1 }).title,
    "지금 살 수 있는 단지 1곳 · 경계 1곳",
  );
});
