// 릴스(receipt.mjs)와 인스타 카드(post.mjs)가 함께 쓰는 값. 전부 앱 함수로 계산한다
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DEFAULT_CONDITIONS, evaluateCandidate, applyUserTypeDefaults, monthlyRepaymentMan } from "../src/calc.ts";

const here = import.meta.dirname;

export function receiptData() {
  const price = 60000;
  const e = evaluateCandidate(price, applyUserTypeDefaults({ ...DEFAULT_CONDITIONS, cashMan: 25000, incomeMan: 10000 }, "newlywed-buy"));
  const x = e.closingCostBreakdown;
  const d = {
    price, loan: e.loanMan, cash: e.requiredCashMan, costs: e.closingCostsMan,
    acq: x.acquisitionTaxMan, edu: x.localEducationTaxMan, broker: x.brokerageMan,
    monthly: Math.round(monthlyRepaymentMan(e.loanMan)),
    regLo: e.registrationCostsRangeMan.lowMan, regHi: e.registrationCostsRangeMan.highMan, bang: e.bangGongjeMan,
  };
  // 앱의 결론 셋(전세 먼저·저축 후·지금)과 상한: light-data.mjs가 앱 함수로 계산한 값
  execFileSync("node", [path.join(here, "light-data.mjs")], { stdio: "ignore" });
  d.cases = JSON.parse(fs.readFileSync(path.join(here, "out/light.js"), "utf8").replace(/^window\.DATA=|;$/g, "")).cases;
  if (new Set(d.cases.map((k) => k.headline)).size !== 3) throw new Error("결론 셋이 서로 다르지 않다");
  if (!e.affordable || d.price + d.costs - d.loan !== d.cash) throw new Error("숫자가 맞지 않는다");
  // 로고는 앱의 것을 그대로 읽어 온다
  const tsx = fs.readFileSync(path.join(here, "../src/brand/BrandLogo.tsx"), "utf8");
  const P = (n) => tsx.match(new RegExp(`const ${n} = "([^"]+)"`))[1];
  const logo = `<svg viewBox="8 14 245.74 64"><path d="${P("ROOF")}" fill="none" stroke="#14532d" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/><path d="${P("RING_LEFT")}" fill="#14532d"/><path d="${P("RING_RIGHT")}" fill="#6f9f7d"/><path d="${P("WORDMARK")}" transform="translate(109.85 62.91) scale(0.04203)" fill="#14532d"/></svg>`;
  return { d, logo };
}
