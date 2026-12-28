// 결론 하나: 홈·영수증·저축 계산이 같은 집값에서 같은 답을 내는지 고정한다.
// 조건은 첫 질문이 실제로 채우는 값(applyUserTypeDefaults)으로 만든다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyUserTypeDefaults, evaluatePaths, recommendPath } from "../src/calc.ts";
import { conclusionHeadline, guideFit, tieConclusion } from "../src/fit.ts";
import { buildReceipt, receiptCashLine } from "../src/receipt.ts";

const TYPES = ["newlywed-buy", "wolse", "jeonse", "owner", "other"];
const person = (userType, cashMan, incomeMan) =>
  applyUserTypeDefaults(
    { cashMan, incomeMan, region: "seoul", regulated: true, firstHome: true },
    userType,
  );
const guide = (conditions, prices, candidateKind = "예시 후보") =>
  guideFit({
    conditions, ceilingMan: 44_131, regionLabel: "서울 전역", candidateKind,
    candidates: prices.map((priceMan, i) => ({
      id: `home-${i}`, name: `집${i}`, address: "", priceMan, builtYear: 2000,
    })),
    fit: {},
  });

test("홈의 기준 집값으로 영수증을 열면 도장이 홈 결론과 늘 같다", () => {
  const sets = [[56_500, 67_000, 68_500, 70_000], [38_500], [38_430, 61_270], [44_000, 90_000], [30_000, 40_000]];
  let checked = 0;
  for (const userType of TYPES)
    for (let cashMan = 1_000; cashMan <= 40_000; cashMan += 1_500)
      for (let incomeMan = 2_500; incomeMan <= 15_000; incomeMan += 1_250)
        for (const prices of sets) {
          const c = person(userType, cashMan, incomeMan);
          const g = guide(c, prices);
          const r = buildReceipt(g.basis.priceMan, c, { source: "user" });
          assert.equal(r.priceMan, g.basis.priceMan);
          assert.equal(r.stampText, g.headline, JSON.stringify({ userType, cashMan, incomeMan, prices }));
          checked += 1;
        }
  assert.ok(checked > 5_000);
});

test("두 길이 비겨도 결론을 말한다", () => {
  let ties = 0;
  for (const userType of TYPES)
    for (let cashMan = 1_000; cashMan <= 40_000; cashMan += 500)
      for (const incomeMan of [2_500, 4_000, 5_500, 7_000, 10_000, 14_000])
        for (const price of [38_500, 56_500, 80_000]) {
          const paths = evaluatePaths(person(userType, cashMan, incomeMan), [price]);
          const rec = recommendPath(paths, userType);
          if (rec.tiedIds.length === 0) continue;
          ties += 1;
          assert.ok(tieConclusion(rec), `모르는 동률: ${rec.tiedIds}`);
          assert.equal(conclusionHeadline(paths, rec), "지금 살 수 있는지 확인이 필요해요");
        }
  assert.ok(ties > 0);
});

test("살 수 있는 집을 담으면 확인이 필요하다고 말하고 두 금액을 같이 밝힌다", () => {
  const g = guide(person("newlywed-buy", 15_000, 7_000), [38_500], "내 후보");
  assert.equal(g.headline, "지금 살 수 있는지 확인이 필요해요");
  assert.equal(g.basis.kindLabel, "담은 집");
  assert.ok(g.decisive.includes("1.19억") && g.decisive.includes("1.78억"));
  assert.ok(!g.decisive.includes("동률"));
});

test("담은 집이 없으면 가장 가까운 예시 집이 기준이다", () => {
  const g = guide(person("newlywed-buy", 15_000, 7_000), [67_000, 56_500, 70_000]);
  assert.equal(g.basis.priceMan, 56_500);
  assert.equal(g.basis.kindLabel, "예시 후보");
  assert.equal(g.headline, "저축 후 사기가 맞아요");
});

test("영수증 아래 한 줄이 도장과 어긋나지 않는다", () => {
  const line = (cashMan, price) =>
    receiptCashLine(buildReceipt(price, person("newlywed-buy", cashMan, 7_000), { source: "user" }));
  assert.equal(line(15_000, 56_500), "가진 현금보다 1억\u00a02,561만원 모자라요.");
  assert.equal(
    line(15_000, 38_500),
    "대출이 다 나오면 가진 현금 안에 들어요. 대출이 덜 나오고 등기비용까지 들면 최대 2,823만원 모자라요.",
  );
  assert.equal(line(20_000, 38_500), "가진 현금 안에 들어요.");
});
