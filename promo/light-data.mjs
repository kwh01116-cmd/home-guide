// 소개영상 3(불빛)에 나오는 숫자와 결론을 앱 계산으로 뽑는다 → out/light.js
//   node promo/light-data.mjs
import fs from "node:fs";
import { DEFAULT_CONDITIONS, diagnose, evaluateCandidate, evaluatePaths, recommendPath, applyUserTypeDefaults } from "../src/calc.ts";
import { SEED_CANDIDATES } from "../src/data.ts";

const type = "newlywed-buy";
const headline = Object.fromEntries([...fs.readFileSync(new URL("../src/fit.ts", import.meta.url), "utf8").match(/PATH_HEADLINE[^{]*\{([^}]*)\}/)[1].matchAll(/(\w+): "([^"]+)"/g)].map((m) => [m[1], m[2]]));
const homes = SEED_CANDIDATES.filter((c) => !c.expiresAt || c.expiresAt >= new Date().toISOString().slice(0, 10)).map((c) => c.priceMan);
const run = (cashMan, incomeMan) => {
  const c = applyUserTypeDefaults({ ...DEFAULT_CONDITIONS, cashMan, incomeMan }, type);
  const path = recommendPath(evaluatePaths(c, homes), type).pathId;
  return { cashMan, incomeMan, ceilingMan: diagnose(c).ceilingMan, path, headline: headline[path], ok: homes.map((p) => evaluateCandidate(p, c).affordable) };
};
// 첫 집을 찾는 부부 셋: 결론이 서로 다르다. 마지막 부부가 도시 장면의 주인공이다
const cases = [[5000, 6000], [15000, 9000], [25000, 10000]].map((v) => run(...v));
const hero = cases.at(-1);
// 화면에서 선(상한)보다 낮은 집만 불이 켜진다. 앱 판정과 어긋나면 만들지 않는다
if (homes.some((p, i) => hero.ok[i] !== p <= hero.ceilingMan)) throw new Error("상한과 집별 판정이 어긋나요");
fs.mkdirSync(new URL("./out/", import.meta.url), { recursive: true });
fs.writeFileSync(new URL("./out/light.js", import.meta.url), `window.DATA=${JSON.stringify({ homes, cases })};`);
console.log(homes, cases);
