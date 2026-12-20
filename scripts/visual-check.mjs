// 데스크톱 레이아웃 시각 검수: 빌드된 dist를 로컬로 서빙하고
// 너비별로 홈·집 찾기(목록/지도)·청약(공고 하나 연 상태)·방법·내 정보를 찍는다.
// 예시 숫자(저장값 없음) + 지역 선택 기록만 심고, 애니메이션은 끈다.
// /api/*는 운영 오리진으로 릴레이한다(읽기 전용 조회만; 개인값 없음).
//
// 사용법:
//   npm run build
//   node scripts/visual-check.mjs --out <폴더> [--dist dist] [--widths 390,768,1024,1280,1440,1920]
//                                 [--theme light|dark] [--views home,find-list,find-map,cheongyak,ways,me]
//                                 [--keyboard]  (1440에서 Tab 순서·Esc·포커스 복귀 실측)
// playwright-core는 저장소 의존성이 아니므로, 없으면 PLAYWRIGHT_CORE_PATH
// 환경변수나 형제 검수 폴더의 node_modules에서 찾는다. 크로미엄 실행 파일은
// CHROMIUM_PATH 환경변수, 없으면 /opt/hatch/bin/hatch-chromium-sandbox,
// 그것도 없으면 playwright 기본값을 쓴다.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const distDir = path.resolve(opt("dist", "dist"));
const outDir = path.resolve(opt("out", "visual-check-out"));
const widths = opt("widths", "390,768,1024,1280,1440,1920").split(",").map(Number);
const theme = opt("theme", "light");
const views = opt("views", "home,find-list,find-map,cheongyak,ways,me").split(",");
const doKeyboard = args.includes("--keyboard");
const API_ORIGIN = process.env.VISUAL_CHECK_API_ORIGIN ?? "https://home-guide-b6q.pages.dev";

async function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_CORE_PATH,
    "playwright-core",
    path.join(os.homedir(), "workspace/home-guide-brand-shots/node_modules/playwright-core/index.mjs"),
    path.join(os.homedir(), "workspace/home-guide-ontology-step8-shots/node_modules/playwright-core/index.mjs"),
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      return await import(c.startsWith("/") ? pathToFileURL(c).href : c);
    } catch { /* 다음 후보 */ }
  }
  throw new Error("playwright-core를 찾지 못했어요. PLAYWRIGHT_CORE_PATH를 지정해 주세요.");
}

const TYPES = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml",
  ".ico": "image/x-icon", ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};



// 로컬 서버 대신 요청 가로채기로 dist를 건넨다(샌드박스 크로미엄이
// 127.0.0.1 접속을 막는 환경에서도 같은 조건으로 찍기 위함).
async function intercept(page) {
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = req.url();
    if (!/^https?:/.test(url)) { await route.continue().catch(() => {}); return; }
    const u = new URL(url);
    const isLocal = u.hostname === "127.0.0.1" || u.hostname === "localhost";
    if (isLocal && !u.pathname.startsWith("/api/")) {
      let pathname = decodeURIComponent(u.pathname);
      if (pathname === "/") pathname = "/index.html";
      const file = path.join(distDir, pathname);
      if (file.startsWith(distDir) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        await route.fulfill({
          status: 200,
          contentType: TYPES[path.extname(file)] ?? "application/octet-stream",
          body: fs.readFileSync(file),
        }).catch(() => {});
      } else {
        await route.fulfill({ status: 404, body: "not found" }).catch(() => {});
      }
      return;
    }
    const target = isLocal ? API_ORIGIN + u.pathname + u.search : url;
    try {
      const upstream = await fetch(target, {
        method: req.method(),
        headers: {
          "content-type": req.headers()["content-type"] ?? "application/json",
          "user-agent": req.headers()["user-agent"] ?? "home-guide-visual-check",
          referer: API_ORIGIN + "/",
        },
        body: req.method() === "GET" || req.method() === "HEAD" ? undefined : req.postDataBuffer() ?? undefined,
      });
      const body = Buffer.from(await upstream.arrayBuffer());
      await route.fulfill({
        status: upstream.status,
        contentType: upstream.headers.get("content-type") ?? "application/octet-stream",
        body,
      }).catch(() => {});
    } catch {
      await route.abort().catch(() => {});
    }
  });
}

const VIEW_HASH = {
  home: "#/home",
  "find-list": "#/find",
  "find-map": "#/find/map",
  cheongyak: "#/cheongyak",
  ways: "#/ways",
  me: "#/me",
};

const { chromium } = await loadPlaywright();
const base = "http://127.0.0.1:4173";
fs.mkdirSync(outDir, { recursive: true });

const exe = process.env.CHROMIUM_PATH
  ?? (fs.existsSync("/opt/hatch/bin/hatch-chromium-sandbox")
    ? "/opt/hatch/bin/hatch-chromium-sandbox" : undefined);
const browser = await chromium.launch({
  executablePath: exe,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

const report = { theme, widths, shots: [], keyboard: null, errors: [] };

for (const width of widths) {
  const height = width <= 480 ? 844 : 900;
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    locale: "ko-KR",
    reducedMotion: "reduce",
    colorScheme: theme === "dark" ? "dark" : "light",
  });
  await ctx.addInitScript((t) => {
    localStorage.setItem("home-guide:region-chosen:v1", "1");
    localStorage.setItem("home-guide:theme", t);
  }, theme);
  const page = await ctx.newPage();
  await intercept(page);
  page.on("pageerror", (e) => report.errors.push(`${width}: ${e.message}`));

  for (const view of views) {
    await page.goto(base + "/" + VIEW_HASH[view], { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(view === "cheongyak" || view === "find-map" ? 3500 : 1800);
    if (view === "cheongyak") {
      const row = page.locator(".cheongyak-row-main").first();
      if (await row.count()) {
        // 행이 하단 탭바 아래에 걸릴 수 있어 DOM 클릭으로 연다(시각 확인용).
        await row.evaluate((el) => el.click()).catch(() => {});
        await page.waitForTimeout(1200);
      } else {
        report.errors.push(`${width} cheongyak: 공고 행 없음(게시판 비었거나 로딩 실패)`);
      }
    }
    // 애니메이션·전환 끔(스크린샷 안정화). 양쪽 비교 모두 같은 조건.
    await page.addStyleTag({
      content: "*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}",
    }).catch(() => {});
    await page.waitForTimeout(250);
    const file = `${width}-${view}${theme === "dark" ? "-dark" : ""}.png`;
    await page.screenshot({ path: path.join(outDir, file) });
    const overflow = await page.evaluate((w) =>
      [...document.querySelectorAll("body *")]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && (r.right > w + 1 || r.left < -1);
        })
        .slice(0, 5)
        .map((el) => `${el.tagName}.${String(el.className).slice(0, 40)} ${Math.round(el.getBoundingClientRect().left)}..${Math.round(el.getBoundingClientRect().right)}`),
    width);
    report.shots.push({ file, overflow });
    console.log(file, overflow.length ? `overflow: ${overflow.join(" | ")}` : "overflow: none");
    if (view === "cheongyak") await page.keyboard.press("Escape").catch(() => {});
  }
  await ctx.close();
}

if (doKeyboard) {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 }, locale: "ko-KR", reducedMotion: "reduce",
  });
  await ctx.addInitScript((t) => {
    localStorage.setItem("home-guide:region-chosen:v1", "1");
    localStorage.setItem("home-guide:theme", t);
  }, theme);
  const page = await ctx.newPage();
  await intercept(page);
  await page.goto(base + "/#/home", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1800);
  const describe = () => page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return "body";
    const inNav = el.closest("nav.tabbar") ? "sidebar:" : "main:";
    return inNav + (el.getAttribute("aria-label") || el.textContent.trim().replace(/\s+/g, " ").slice(0, 30) || el.className);
  });
  const tabOrder = [];
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press("Tab");
    tabOrder.push(await describe());
  }
  // 설정 드로어: 사이드바 설정 버튼 포커스 → Enter → Esc → 포커스 복귀
  const settings = page.locator("nav.tabbar .sidebar-settings");
  let drawer = { found: false };
  if (await settings.count()) {
    await settings.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(700);
    const opened = await page.evaluate(() => {
      const sheet = document.querySelector(".sheet");
      const r = sheet?.getBoundingClientRect();
      return {
        sheet: Boolean(sheet),
        rect: r ? { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), height: Math.round(r.height), width: Math.round(r.width) } : null,
        focusInside: sheet ? sheet.contains(document.activeElement) : false,
      };
    });
    // Tab 순환이 드로어 안에 머무는지
    let trapped = true;
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      const inside = await page.evaluate(() =>
        document.querySelector(".sheet")?.contains(document.activeElement) ?? false);
      if (!inside) trapped = false;
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
    const afterEsc = await page.evaluate(() => ({
      sheetGone: !document.querySelector(".sheet"),
      focusBackOnSettings: document.activeElement?.classList.contains("sidebar-settings") ?? false,
    }));
    drawer = { found: true, opened, trapped, afterEsc };
  }
  report.keyboard = { tabOrder, drawer };
  console.log("KEYBOARD", JSON.stringify(report.keyboard, null, 1));
  await ctx.close();
}

await browser.close();
fs.writeFileSync(path.join(outDir, `report-${theme}.json`), JSON.stringify(report, null, 1));
console.log("done ->", outDir);
