// 결론 하나: 홈·영수증·저축 계산이 같은 집값에서 같은 답을 내는지 고정한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluatePaths, recommendPath } from "../src/calc.ts";
import { conclusionHeadline, guideFit, tieConclusion } from "../src/fit.ts";
import { buildReceipt } from "../src/receipt.ts";

const TYPES = ["newlywed-buy", "wolse", "jeonse", "owner", "other"];
const base = { incomeMan: 7_000, region: "seoul", regulated: true, firstHome: true };
const homes = (prices) =>
  prices.map((priceMan, i) => ({
    id: `custom-${i}`, name: `집${i}`, address: "", priceMan, builtYear: 2000,
  }));
const guide = (conditions, prices, candidateKind = "예시 후보") =>
  guideFit({
    conditions, ceilingMan: 44_131, regionLabel: "서울 전역", candidateKind,
    candidates: homes(prices), fit: {},
  });

test("홈의 기준 집값으로 영수증을 열면 도장이 홈 결론과 늘 같다", () => {
  const sets = [[56_500, 67_000, 68_500, 70_000], [38_500], [38_430, 61_270], [44_000, 90_000], [30_000, 40_000]];
  let checked = 0;
  for (const userType of TYPES)
    for (let cashMan = 1_000; cashMan <= 40_000; cashMan += 1_500)
      for (let incomeMan = 2_500; incomeMan <= 15_000; incomeMan += 1_250)
        for (const prices of sets) {
          const c = { ...base, cashMan, incomeMan, userType, firstHome: userType !== "owner" };
          const g = guide(c, prices);
          const r = buildReceipt(g.basis.priceMan, c, { source: "user" });
          assert.equal(r.priceMan, g.basis.priceMan);
          assert.equal(r.stampText, g.headline, JSON.stringify({ c, prices }));
          checked += 1;
        }
  assert.ok(checked > 5_000);
});

test("두 길이 비겨도 결론을 말한다", () => {
  const kinds = new Set();
  for (const userType of TYPES)
    for (let cashMan = 1_000; cashMan <= 40_000; cashMan += 500)
      for (const incomeMan of [2_500, 4_000, 5_500, 7_000, 10_000, 14_000])
        for (const price of [38_500, 56_500, 80_000]) {
          const c = { ...base, cashMan, incomeMan, userType, firstHome: userType !== "owner" };
          const paths = evaluatePaths(c, [price]);
          const rec = recommendPath(paths, userType);
          if (rec.tiedIds.length === 0) continue;
          const tie = tieConclusion(rec);
          assert.ok(tie, `모르는 동률: ${rec.tiedIds}`);
          kinds.add(tie.kind);
          assert.ok(!conclusionHeadline(paths, rec).includes("정하기 어려"));
        }
  assert.deepEqual([...kinds].sort(), ["check-now", "jeonse-while-saving"]);
});

test("살 수 있는 집을 담으면 확인이 필요하다고 말하고 두 금액을 같이 밝힌다", () => {
  const g = guide({ ...base, cashMan: 15_000, userType: "newlywed-buy" }, [38_500], "내 후보");
  assert.equal(g.headline, "지금 살 수 있는지 확인이 필요해요");
  assert.equal(g.basis.kindLabel, "담은 집");
  assert.ok(g.decisive.includes("1.19억") && g.decisive.includes("1.78억"));
  assert.ok(!g.decisive.includes("동률"));
});

test("월세로 사는 사람도 결론이 비지 않는다", () => {
  const g = guide({ ...base, cashMan: 15_000, userType: "wolse" }, [56_500, 67_000]);
  assert.equal(g.headline, "전세로 살면서 모으는 게 맞아요");
  assert.ok(g.decisive.includes("5.65억") && g.decisive.includes("전세"));
});
