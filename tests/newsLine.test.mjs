/**
 * 새 핵심 소식 한 줄 (2026-12-26 진단: 떠 있던 배너가 영수증 뽑아보기,
 * 대출 자격, 전세 찾기의 버튼을 덮었다). 다시 떠서 버튼을 덮거나,
 * 시트를 열고 닫을 때 본문을 밀지 않게 고정한다. 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const app = read("src/App.tsx");
const panel = read("src/policyNewsPanel.tsx");
const css = ["src/styles.css", "src/desktop.css", "src/brand.css"].map(read).join("\n");

test("소식 한 줄은 떠 있지 않는다", () => {
  assert.doesNotMatch(css, /\.news-banner/);
  const rules = [...css.matchAll(/([^{}]*\.news-line[^{}]*)\{([^{}]*)\}/g)];
  assert.ok(rules.length > 0);
  for (const [, selector, body] of rules) {
    assert.doesNotMatch(body, /position\s*:\s*(fixed|sticky|absolute)/, selector.trim());
  }
});

test("소식 한 줄은 본문 안에, 홈·한 장씩·지도 말고 놓인다", () => {
  assert.equal(app.split("<NewsLine").length - 1, 1);
  const main = app.slice(app.indexOf("<main"), app.indexOf("</main>"));
  const at = main.indexOf("<NewsLine");
  assert.ok(at > 0);
  const gate = main.slice(main.lastIndexOf("{!flowOpen &&", at), at);
  assert.match(gate, /tab !== "home"/);
  assert.match(gate, /findView === "deck" \|\| findView === "map"/);
  // 시트 상태로 넣었다 뺐다 하면 뒤 화면이 움직인다
  assert.doesNotMatch(gate, /Sheet|settingsOpen|expandedId|cardId|showFind/);
});

test("늦게 온 소식은 보고 있던 화면에 끼어들지 않는다", () => {
  const line = panel.slice(panel.indexOf("export function NewsLine"));
  assert.match(line, /useState\(\(\) => p\.item !== null\)/);
  assert.match(line, /if \(!readyOnEnter \|\| !p\.item\) return null/);
});
