// 소개영상 1단계: 실제 앱 화면과 실제 계산값을 뽑아 out/ 에 둔다.
//   npm run build && node promo/capture.mjs && python3 promo/sound.py && node promo/render.mjs
// playwright(전역 설치면 NODE_PATH=$(npm root -g)), ffmpeg, numpy, 한글 시스템 글꼴이 필요하다.
// 이번 캡처는 Pretendard를 Noto Sans KR 자리에 깔고 찍었다.
// 화면 숫자는 전부 앱이 계산한 값이다(예시 입력 3벌). 손으로 적은 금액은 없다.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { DEFAULT_CONDITIONS, diagnose, evaluateCandidate, evaluatePaths, recommendPath } from "../src/calc.ts";
import { SEED_CANDIDATES } from "../src/data.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(process.env.DIST ?? path.join(here, "../dist"));
if (!fs.existsSync(path.join(dist, "index.html"))) throw new Error(`빌드가 없어요: ${dist} (npm run build 먼저)`);
const out = path.join(here, "out");
fs.mkdirSync(out, { recursive: true });

// 영상에 나오는 세 상황: 현금·연소득(만원)
export const STATES = [[5000, 6000], [10000, 8000], [30000, 12000]];

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split("?")[0]);
  const file = path.join(dist, p === "/" ? "index.html" : p);
  if (p.startsWith("/api/") || !file.startsWith(dist) || !fs.existsSync(file)) { res.writeHead(503); return res.end("{}"); }
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  res.end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(4180, r));

const browser = await chromium.launch();
async function open(height = 844) {
  const ctx = await browser.newContext({ viewport: { width: 390, height }, deviceScaleFactor: 3, locale: "ko-KR", colorScheme: "light", serviceWorkers: "block", reducedMotion: "reduce" });
  await ctx.route(/openstreetmap/, (r) => r.abort());
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  await page.goto("http://127.0.0.1:4180/");
  await page.waitForSelector(".flow-options");
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: "input::-webkit-inner-spin-button{display:none}" });
  return page;
}
const shot = (page, name) => page.screenshot({ path: path.join(out, `${name}.png`), caret: "hide" });
const settle = (page) => page.waitForTimeout(450);

// 첫 화면 3문항 (첫 번째 상황을 실제로 눌러 가며)
async function captureFlow() {
  const page = await open();
  await settle(page); await shot(page, "flow-1");
  await page.getByText("신혼", { exact: true }).first().click();
  await settle(page); await shot(page, "flow-1-on");
  await page.locator(".flow-next").click();
  await settle(page); await shot(page, "flow-2");
  await page.locator(".flow-next").click();
  await settle(page); await shot(page, "flow-3");
  const inputs = page.locator(".flow-money-field input");
  let n = 0;
  for (let f = 0; f < 2; f++) {
    const text = String(STATES[0][f]);
    for (let i = 1; i <= text.length; i++) {
      await inputs.nth(f).fill(text.slice(0, i));
      await page.waitForTimeout(120);
      await shot(page, `flow-3-type${++n}`);
    }
  }
  await page.locator(".flow-next").click();
  await settle(page); await shot(page, "home-0");
}

// 세 번째 상황으로 들어간 뒤 집 찾기 목록(긴 화면)과 비교표
async function captureTour() {
  const page = await open(2600);
  await page.getByText("신혼", { exact: true }).first().click();
  await page.locator(".flow-next").click(); await settle(page);
  await page.locator(".flow-next").click(); await settle(page);
  const inputs = page.locator(".flow-money-field input");
  await inputs.nth(0).fill(String(STATES[2][0]));
  await inputs.nth(1).fill(String(STATES[2][1]));
  await page.locator(".flow-next").click(); await settle(page);
  await page.goto("http://127.0.0.1:4180/#/find"); await page.waitForTimeout(900);
  await shot(page, "tall-find");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText("5곳 비교표 열기").click(); await page.waitForTimeout(900);
  await shot(page, "compare");
  return page.getByText("5곳 비교표", { exact: true }).evaluate((n) => { while (n.getBoundingClientRect().width < 390) n = n.parentElement; return n.getBoundingClientRect().top; });
}

// 카운터·지붕이 지나가는 중간값과 결론이 바뀌는 지점도 calc.ts로 계산한다
const steps = 60;
const homes = SEED_CANDIDATES.filter((c) => !c.expiresAt || c.expiresAt >= new Date().toISOString().slice(0, 10)).map((c) => c.priceMan);
const segments = [0, 1].map((s) => Array.from({ length: steps + 1 }, (_, i) => {
  const mix = (j) => Math.round(STATES[s][j] + (STATES[s + 1][j] - STATES[s][j]) * (i / steps));
  const conditions = { ...DEFAULT_CONDITIONS, cashMan: mix(0), incomeMan: mix(1), userType: "newlywed-buy" };
  return [mix(0), mix(1), diagnose(conditions).ceilingMan, recommendPath(evaluatePaths(conditions, homes), "newlywed-buy").pathId, homes.map((p) => evaluateCandidate(p, conditions).affordable)];
}));

const [, sheetTop] = await Promise.all([captureFlow(), captureTour()]);
fs.writeFileSync(path.join(out, "data.js"), `window.DATA=${JSON.stringify({ segments, homes, sheetTop })};`);
await browser.close();
server.close();
for (const seg of segments) console.log(seg.filter((r, i) => i === 0 || i === steps || r[3] !== seg[i - 1][3]).map((r) => r.slice(0, 4).join("/")).join("  "));
