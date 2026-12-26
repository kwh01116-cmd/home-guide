// 둘이 같이 보기: 링크에 무엇이 실리고 무엇이 안 실리는지, 받은 링크를
// 믿지 않고 확인하는지 고정한다. 실행: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyUserTypeDefaults, evaluateCandidate } from "../src/calc.ts";
import { conclusionCode, conclusionHeadline, guideFit, headlineMark, headlineOfCode } from "../src/fit.ts";
import { togetherNeedText } from "../src/qualSync.ts";
import { isTogetherHash, parseRoute } from "../src/route.ts";
import {
  daysSince,
  localDate,
  parseTogetherHash,
  placeOf,
  TOGETHER_MAX_HOMES,
  TOGETHER_REASON,
  TOGETHER_VERDICT_TEXT,
  togetherHash,
  togetherHomes,
} from "../src/togetherLink.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const conditions = applyUserTypeDefaults(
  { cashMan: 15_321, incomeMan: 7_123, monthlySavingMan: 151, region: "seoul", regulated: true, firstHome: true },
  "newlywed-buy",
);
const home = (name, priceMan, extra = {}) => ({
  id: `custom-${name}`, name, priceMan, areaSqm: 49.77, address: "도봉구 도봉동 123-4",
  builtYear: 1996, memo: "비밀 메모", ...extra,
});
const entriesOf = (homes) =>
  homes.map((candidate) => ({ candidate, eval: evaluateCandidate(candidate.priceMan, conditions) }));
const share = (over = {}) => ({
  date: "2026-12-26", code: "check", ceilingMan: null,
  homes: togetherHomes(entriesOf([home("서원", 44_000), home("주공2", 38_500), home("W컨템포287", 45_700)]), conditions),
  ...over,
});
const decoded = (hash) =>
  Buffer.from(hash.replace("#/together/", ""), "base64url").toString("utf8");
const encode = (value) =>
  `#/together/${Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url")}`;

test("보낸 그대로 받는다", () => {
  const sent = share();
  assert.deepEqual(parseTogetherHash(togetherHash(sent)), sent);
  const withCeiling = share({ ceilingMan: 44_131, homes: [] });
  assert.deepEqual(parseTogetherHash(togetherHash(withCeiling)), withCeiling);
});

test("현금·소득·저축·모자란 금액·번지·메모는 링크에 없다", () => {
  const entries = entriesOf([home("서원", 44_000), home("비싼집", 90_000)]);
  const text = decoded(togetherHash(share({ homes: togetherHomes(entries, conditions) })));
  const shortfall = entries[1].eval.shortfallMan;
  assert.ok(shortfall > 0);
  for (const secret of ["15321", "7123", "151,", String(shortfall), "123-4", "비밀 메모", "custom-"])
    assert.ok(!text.includes(secret), `링크에 실림: ${secret}`);
  // 상한은 켰을 때만
  assert.ok(!text.includes("44131"));
  assert.ok(decoded(togetherHash(share({ ceilingMan: 44_131 }))).includes("44131"));
});

test("상대가 보는 결론은 홈 결론과 같은 문장이고, 설명에는 금액이 없다", () => {
  const codes = new Set();
  for (const type of ["newlywed-buy", "wolse", "jeonse", "owner", "other"])
    for (let cashMan = 1_000; cashMan <= 60_000; cashMan += 1_000)
      for (const incomeMan of [2_500, 4_500, 7_000, 12_000]) {
        const c = applyUserTypeDefaults(
          { cashMan, incomeMan, region: "seoul", regulated: true, firstHome: true }, type);
        const g = guideFit({
          conditions: c, ceilingMan: 0, regionLabel: "서울", candidateKind: "내 후보", fit: {},
          candidates: [{ id: "a", name: "집", address: "", priceMan: 40_000, builtYear: 2000 }],
        });
        const code = conclusionCode(g.paths, g.recommendation);
        codes.add(code);
        assert.equal(headlineOfCode(code), g.headline);
        assert.equal(conclusionHeadline(g.paths, g.recommendation), g.headline);
      }
  assert.ok(codes.size >= 4, [...codes].join());
  for (const text of [...Object.values(TOGETHER_REASON), ...Object.values(TOGETHER_VERDICT_TEXT)])
    assert.doesNotMatch(text, /\d/);
});

test("집은 가까운 순서로, 많으면 정해진 수만", () => {
  const homes = togetherHomes(
    entriesOf([home("먼집", 200_000), home("서원", 44_000), home("아주싼집", 5_000), home("주공2", 38_500)]),
    conditions,
  );
  assert.equal(homes[0].name, "아주싼집");
  assert.equal(homes[0].verdict, "ok");
  assert.equal(homes.at(-1).name, "먼집");
  assert.equal(homes.at(-1).verdict, "far");
  const many = Array.from({ length: 14 }, (_, i) => home(`가나다라마바사아파트${i}`, 30_000 + i));
  const sent = togetherHomes(entriesOf(many), conditions);
  assert.equal(sent.length, TOGETHER_MAX_HOMES);
  assert.ok(togetherHash(share({ homes: sent })).length < 2_000);
});

test("주소는 동까지만 남긴다", () => {
  for (const [address, place] of [
    ["관악구 신림동 산28-9", "관악구 신림동"],
    ["관악구 남현동 남현3길 63", "관악구 남현동"],
    ["서울특별시 관악구 관악로29길 12", "서울특별시 관악구"],
    ["경기도 성남시 분당구 정자동 12 101동 1203호", "경기도 성남시 분당구 정자동"],
    ["종로구 종로1가 24", "종로구 종로1가"],
    ["양평군 양서면 양수리 11", "양평군 양서면 양수리"],
    ["", ""],
  ])
    assert.equal(placeOf(address), place, address);
});

test("잘렸거나 고친 링크는 읽지 않는다", () => {
  const good = togetherHash(share());
  assert.equal(parseTogetherHash(good.slice(0, -9)), null);
  const homeRow = ["서원", "도봉구 도봉동", 49.77, 1996, 44_000, 1];
  assert.ok(parseTogetherHash(encode([1, "2026-12-26", "check", 0, [homeRow]])));
  for (const bad of [
    "", "{}", "[]", "null", "<script>",
    [2, "2026-12-26", "check", 0, []],
    [1, "2026-13-99", "check", 0, []],
    [1, "2026-12-26", "당첨되셨어요", 0, []],
    [1, "2026-12-26", "check", -1, []],
    [1, "2026-12-26", "check", 0, Array(TOGETHER_MAX_HOMES + 1).fill(homeRow)],
    [1, "2026-12-26", "check", 0, [["가".repeat(41), "", 1, 1, 1, 0]]],
    [1, "2026-12-26", "check", 0, [["서원", "", 1, 1, "44000", 0]]],
    [1, "2026-12-26", "check", 0, [["서원", "", 1, 1, 1, 9]]],
  ])
    assert.equal(parseTogetherHash(encode(bad)), null, JSON.stringify(bad));
  assert.equal(parseTogetherHash("#/together/"), null);
  // 메신저가 뒤에 붙인 글자는 무시한다
  assert.deepEqual(parseTogetherHash(`${good}  이거 봐`), share());
});

test("날짜: 기기 시간 기준 하루, 지난 날 수", () => {
  assert.equal(localDate(new Date(2026, 11, 6, 23, 59)), "2026-12-06");
  assert.equal(daysSince("2026-12-26", new Date(2027, 0, 25, 9)), 30);
  assert.equal(daysSince("2026-12-26", new Date(2026, 11, 26, 0, 1)), 0);
  assert.equal(daysSince("2026-12-26", new Date(2026, 11, 20)), 0);
});

test("받은 화면은 앱 밖에서 그리고, 기기에 저장된 것을 건드리지 않는다", () => {
  assert.ok(isTogetherHash("#/together/abc") && isTogetherHash("#/together"));
  assert.ok(!isTogetherHash("#/home") && !isTogetherHash("#/togetherness") && !isTogetherHash(""));
  assert.equal(parseRoute("#/together/abc").tab, "home");
  const main = read("src/main.tsx");
  assert.match(main, /if \(received === null\) return <App \/>;/);
  assert.match(read("src/App.tsx"), /if \(isTogetherHash\(window\.location\.hash\)\) return;/);
  for (const file of ["src/together.tsx", "src/togetherLink.ts"])
    assert.doesNotMatch(read(file), /localStorage|sessionStorage|safeSetItem|fetch\(/, file);
});

test("줄은 늘 보이고, 예시 숫자면 보내는 창 대신 숫자 넣는 화면으로 간다", () => {
  const app = read("src/App.tsx");
  assert.match(app, /onClick=\{isExample \? p\.onEditConditions : p\.onOpenTogether\}/);
  assert.equal(app.match(/p\.onOpenTogether/g).length, 1, "보내는 창을 여는 길은 하나뿐");
  assert.match(togetherNeedText(["cashMan", "incomeMan"]), /^현금과 연소득이 아직 예시/);
  assert.match(togetherNeedText(["cashMan"]), /^현금이 아직 예시/);
  assert.match(togetherNeedText(["incomeMan"]), /^연소득이 아직 예시/);
});

test("제목 밑줄은 결론 문장 안의 말만 고른다", () => {
  for (const code of ["now", "save", "jeonse", "cheongyak", "check"]) {
    const headline = headlineOfCode(code);
    assert.ok(headline.includes(headlineMark(headline)));
  }
  assert.equal(headlineMark(headlineOfCode("short")), null);
  assert.equal(headlineMark(headlineOfCode("none")), null);
});
