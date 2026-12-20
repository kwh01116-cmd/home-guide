// 데스크톱 레이아웃 시각 검수: 빌드된 dist를 로컬로 서빙하고
// 너비별로 홈·집 찾기(목록은 예시 카드 펼친 상태, 지도는 핀 고른 상태)·
// 청약(공고 고른 상태)·방법·내 정보를 찍는다.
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
  "find-jeonse": "#/find/jeonse",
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
    if (view === "find-list") {
      // 예시 후보 카드를 펼쳐 2열(데스크톱)/1열(모바일) 목록을 찍는다.
      const examples = page.locator(".empty-examples-link");
      if (await examples.count()) {
        await examples.first().evaluate((el) => el.click()).catch(() => {});
        await page.waitForTimeout(600);
      }
      await page.evaluate(() => {
        const list = document.querySelector(".candidate-card-list") ?? document.querySelector('section[aria-label="집 찾기 목록"] .card-list');
        if (list) {
          list.scrollIntoView({ block: "start" });
          window.scrollBy(0, -170);
        }
      }).catch(() => {});
      await page.waitForTimeout(300);
    }
    if (view === "find-map") {
      // 핀 목록에서 첫 후보를 골라 지도 핀·목록 강조가 같이 보이는 상태로.
      // 모바일은 목록이 접혀 있어 먼저 펼친다.
      const expand = page.locator(".map-rest-btn");
      if (await expand.count()) {
        await expand.first().evaluate((el) => el.click()).catch(() => {});
        await page.waitForTimeout(400);
      }
      // 묶이지 않은 핀을 직접 눌러 목록 강조까지 같이 보이는 상태로.
      const pinClicked = await page.evaluate(() => {
        const pin = document.querySelector(
          ".leaflet-marker-icon .price-pin:not(.cluster)",
        );
        const marker = pin?.closest(".leaflet-marker-icon");
        if (!marker) return false;
        marker.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        return true;
      }).catch(() => false);
      if (pinClicked) {
        await page.waitForTimeout(1200);
      } else {
        const pin = page.locator(".pin-list .pin-main").first();
        if (await pin.count()) {
          await pin.evaluate((el) => el.click()).catch(() => {});
          await page.waitForTimeout(1200);
        } else {
          report.errors.push(`${width} find-map: 핀 목록 행 없음`);
        }
      }
      await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
      await page.waitForTimeout(300);
    }
    if (view === "find-jeonse") {
      // 전세 제안을 받아 후보 카드 2열(데스크톱)/1열(모바일)을 찍는다.
      const btn = page.getByRole("button", { name: "전세 단지 제안 받기" });
      if (await btn.count()) {
        await btn.first().evaluate((el) => el.click()).catch(() => {});
        // 서울 전역 조회는 수십 초 걸릴 수 있다.
        await page.waitForSelector(".jeonse-card-list", { timeout: 60000 }).catch(() => {
          report.errors.push(`${width} find-jeonse: 전세 카드 목록 없음(조회 지연/실패)`);
        });
      }
      await page.evaluate(() => {
        const list = document.querySelector(".jeonse-card-list");
        if (list) {
          list.scrollIntoView({ block: "start" });
          window.scrollBy(0, -170);
        }
      }).catch(() => {});
      await page.waitForTimeout(300);
    }
    if (view === "cheongyak") {
      // 첫 공고가 아닌 두 번째를 골라 선택 변경이 보이는 상태로 찍는다.
      const rows = page.locator(".cheongyak-row-main");
      const row = (await rows.count()) > 1 ? rows.nth(1) : rows.first();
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
  // 청약: 첫 행 포커스 → Tab(담기) → Tab(다음 행) → Enter로 상세 패널 변경
  await page.goto(base + "/#/cheongyak", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3500);
  let cheongyakKb = { found: false };
  const rows = page.locator(".cheongyak-row-main");
  if ((await rows.count()) > 1) {
    const secondName = await rows.nth(1).locator(".cheongyak-row-name").textContent();
    await rows.first().focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const focusedSecond = await page.evaluate(
      (name) => document.activeElement?.textContent?.includes(name) ?? false,
      secondName?.trim() ?? "",
    );
    await page.keyboard.press("Enter");
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => ({
      panelTitle: document.querySelector(".cheongyak-detail-panel .sheet-title")?.textContent?.trim() ?? null,
      sheetOpen: Boolean(document.querySelector(".sheet")),
      selectedRow: document.querySelector(".cheongyak-row.selected .cheongyak-row-name")?.textContent?.trim() ?? null,
    }));
    cheongyakKb = { found: true, secondName: secondName?.trim(), focusedSecond, ...after };
  }

  // 지도: 첫 핀 행 포커스 → Tab(상세) → Tab(다음 핀 행) → Enter로 핀 강조
  await page.goto(base + "/#/find/map", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3000);
  let mapKb = { found: false };
  const pinRows = page.locator(".map-side .pin-list .pin-main");
  if ((await pinRows.count()) > 1) {
    await pinRows.first().focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(900);
    mapKb = await page.evaluate(() => ({
      found: true,
      selectedRow: document.querySelector(".map-side .pin-row.selected .pin-name")?.textContent?.trim().replace(/\s+/g, " ").slice(0, 40) ?? null,
      selectedPin: Boolean(document.querySelector(".price-pin.selected")),
      miniCard: Boolean(document.querySelector(".map-mini-card")),
      expandBtn: Boolean(document.querySelector(".map-rest-btn")),
    }));
  }

  // 지도 리사이즈: 1100 ↔ 1920에서 타일이 지도 모서리까지 덮는지(회색 깨짐)
  const tileCoverage = () =>
    page.evaluate(() => {
      const map = document.querySelector(".leaflet-map");
      if (!map) return null;
      const r = map.getBoundingClientRect();
      const tiles = [...map.querySelectorAll(".leaflet-tile-loaded")].map((t) =>
        t.getBoundingClientRect(),
      );
      const covered = (x, y) =>
        tiles.some((t) => x >= t.left - 2 && x <= t.right + 2 && y >= t.top - 2 && y <= t.bottom + 2);
      return {
        mapW: Math.round(r.width),
        mapH: Math.round(r.height),
        tiles: tiles.length,
        corners: [
          covered(r.left + 4, r.top + 4),
          covered(r.right - 4, r.top + 4),
          covered(r.left + 4, r.bottom - 4),
          covered(r.right - 4, r.bottom - 4),
        ],
      };
    });
  const resize = {};
  for (const w of [1100, 1920, 1100]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.waitForTimeout(1400);
    resize[w] = await tileCoverage();
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(600);

  // 후보 상세 드로어: 카드 Enter로 열고 Esc로 닫아 포커스 복귀
  await page.goto(base + "/#/find", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1800);
  let candidateDrawer = { found: false };
  const examplesBtn = page.locator(".empty-examples-link");
  if (await examplesBtn.count()) {
    await examplesBtn.first().evaluate((el) => el.click()).catch(() => {});
    await page.waitForTimeout(600);
  }
  const cardMain = page.locator(".candidate-card-list .cand-main").first();
  if (await cardMain.count()) {
    await cardMain.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(800);
    const opened = await page.evaluate(() => {
      const sheet = document.querySelector(".sheet");
      const r = sheet?.getBoundingClientRect();
      return {
        sheet: Boolean(sheet),
        rect: r ? { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) } : null,
        focusInside: sheet ? sheet.contains(document.activeElement) : false,
      };
    });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(600);
    const afterEsc = await page.evaluate(() => ({
      sheetGone: !document.querySelector(".sheet"),
      focusBackOnCard: document.activeElement?.classList.contains("cand-main") ?? false,
    }));
    candidateDrawer = { found: true, opened, afterEsc };
  }

  report.keyboard = { tabOrder, drawer, cheongyakKb, mapKb, resize, candidateDrawer };
  console.log("KEYBOARD", JSON.stringify(report.keyboard, null, 1));
  await ctx.close();
}

await browser.close();
fs.writeFileSync(path.join(outDir, `report-${theme}.json`), JSON.stringify(report, null, 1));
console.log("done ->", outDir);
