/**
 * 소식을 알리는 곳은 두 군데뿐이다 (2026-12-26): 헤더 "소식" 버튼의
 * 점과 홈 아래 카드 1건. 전에는 같은 소식이 떠 있는 배너, 점 두 개,
 * 4초마다 넘어가는 카드까지 네 군데에 나왔고 배너가 버튼을 덮었다.
 * 실행: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const app = read("src/App.tsx");
const panel = read("src/policyNewsPanel.tsx");
const css = ["src/styles.css", "src/desktop.css", "src/brand.css"].map(read).join("\n");

test("떠 있는 소식 배너와 탭마다 붙는 소식 줄이 없다", () => {
  assert.doesNotMatch(css, /\.news-(banner|line)\b/);
  assert.doesNotMatch(`${app}\n${panel}`, /NewsBanner|NewsLine|bannerItem/);
});

test("점은 소식 버튼에만 켠다", () => {
  assert.equal(panel.split('className="news-dot"').length - 1, 1);
  assert.doesNotMatch(app, /className="news-dot/);
  const uses = app.split("newsFeed.hasNewCore").length - 1;
  assert.equal(uses, app.split("<NewsEntryButton").length - 1);
});

test("홈 카드는 한 건이고 스스로 넘어가지 않는다", () => {
  assert.equal(app.split("<NewsHomeCorner").length - 1, 1);
  const corner = panel.slice(panel.indexOf("export function NewsHomeCorner"));
  // 소식 화면의 핵심 소식과 같은 건을 고른다
  assert.match(corner, /pickCoreNews\(result\.items, kstToday\(\)\)/);
  assert.equal(panel.split("<NewsHomeCard").length - 1, 1);
  assert.doesNotMatch(panel, /setInterval|ROTATE_MS/);
});
