// 실제 앱을 눌러 가며 한 프레임씩 찍는다(30fps, 앱 시계와 CSS 애니메이션을 직접 넘김).
// 사용: APP=http://localhost:4173/ OUT=<폴더> NODE_PATH=$(npm root -g) node promo/app-capture.mjs
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
const { chromium } = createRequire(path.join(process.env.NODE_PATH, "x"))("playwright");
const { APP, OUT } = process.env;
const browser = await chromium.launch();

async function shot(name, play) {
  const DT = 1000 / 30;
  let owed = 0;
  const dir = path.join(OUT, name);
  fs.mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  await ctx.addInitScript(() => localStorage.setItem("home-guide:theme", "light"));
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000); // 앱 시계는 아래 wait()로만 흐른다
  await page.goto(APP);
  const wait = (ms) => page.clock.runFor(ms);
  let n = 0;
  const step = () => page.evaluate((dt) => {
    window.__a ??= new WeakMap();
    for (const a of document.getAnimations()) {
      if (a.playState === "finished") continue;
      const t = (window.__a.get(a) ?? -dt) + dt;
      window.__a.set(a, t);
      const end = a.effect?.getComputedTiming().endTime ?? 0;
      if (Number.isFinite(end) && t >= end) a.finish(); else { a.pause(); a.currentTime = t; }
    }
  }, DT);
  const roll = async (sec) => {
    for (let i = 0; i < Math.round(sec * 30); i++) {
      owed += DT; const ms = Math.floor(owed); owed -= ms; await wait(ms);
      await step();
      const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 95, clip: { x: 0, y: 0, width: 390, height: 844, scale: 3 } });
      fs.writeFileSync(path.join(dir, `${String(n++).padStart(4, "0")}.jpg`), Buffer.from(data, "base64"));
    }
  };
  // 손가락 자국을 남기고 누른다
  const tap = async (sel) => {
    await page.evaluate((s) => {
      const el = document.querySelector(s), r = el.getBoundingClientRect(), d = document.createElement("div");
      d.style.cssText = `position:fixed;z-index:99999;left:${r.left + r.width / 2 - 30}px;top:${r.top + r.height / 2 - 30}px;width:60px;height:60px;border-radius:50%;background:rgb(240 180 92/.75);pointer-events:none`;
      document.body.append(d);
      d.animate([{ transform: "scale(1.5)", opacity: 0 }, { transform: "scale(.8)", opacity: 1, offset: .45 }, { transform: "scale(1.7)", opacity: 0 }], { duration: 460, fill: "both" });
    }, sel);
    await roll(0.2);
    await page.evaluate((s) => document.querySelector(s).click(), sel);
  };
  const click = async (sel) => { await page.evaluate((s) => document.querySelector(s).click(), sel); await wait(400); };
  const toMoney = async () => { await wait(800); await click(".flow-option"); await click(".flow-next"); await click(".flow-next"); };
  const field = (i) => page.locator(".flow-money-field input").nth(i);
  const enter = async (cash, income) => { await toMoney(); await field(0).fill(cash); await field(1).fill(income); await wait(200); };
  const mark = (label) => console.log(name, label, (n / 30).toFixed(2));
  await play({ page, wait, roll, tap, click, field, enter, toMoney, mark });
  execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", "30", "-i", path.join(dir, "%04d.jpg"), "-c:v", "libx264", "-crf", "12", "-g", "15", "-pix_fmt", "yuv420p", path.join(OUT, `${name}.mp4`)]);
  mark("끝");
  await ctx.close();
}

// 숫자는 모두 예시다. 실제 사람의 값이 아니다.
await Promise.all([
  shot("input", async ({ page, wait, roll, tap, field, toMoney, mark }) => {
    await toMoney();
    await field(0).fill(""); await field(1).fill(""); await field(0).focus(); await wait(300);
    await roll(0.3);
    for (const c of "25000") { await page.keyboard.insertText(c); await roll(0.14); }
    await roll(0.2); await field(1).focus();
    for (const c of "10000") { await page.keyboard.insertText(c); await roll(0.14); }
    await roll(0.35); mark("누름");
    await tap(".flow-next"); mark("결론");
    await roll(4);
  }),
  shot("yet", async ({ roll, tap, enter, mark }) => {
    await enter("8000", "7000");
    await tap(".flow-next"); mark("결론");
    await roll(3.5);
  }),
  shot("receipt", async ({ page, wait, roll, click, enter, mark }) => {
    // 집값 슬라이더를 3억에서 6억까지 끌고 놓으면 영수증이 새로 찍힌다
    const drag = (man, down) => page.evaluate(([v, d]) => {
      const el = document.querySelector(".receipt-slider"), r = el.getBoundingClientRect();
      if (d !== null) window.dispatchEvent(new PointerEvent(d ? "pointerdown" : "pointerup"));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      let f = document.getElementById("finger");
      if (!f) { f = document.createElement("div"); f.id = "finger"; f.style.cssText = "position:fixed;z-index:99999;width:56px;height:56px;border-radius:50%;background:rgb(240 180 92/.7);pointer-events:none"; document.body.append(f); }
      const k = (el.value - el.min) / (el.max - el.min);
      f.style.left = `${r.left + 8 + k * (r.width - 16) - 28}px`; f.style.top = `${r.top + r.height / 2 - 28}px`;
      f.style.display = d === false ? "none" : "block";
    }, [String(man), down]);
    await enter("25000", "10000"); await click(".flow-next"); await wait(3000);
    await click(".receipt-entry"); await wait(500);
    await drag(30000, false); await wait(4000);
    await page.evaluate(() => { document.querySelector(".sheet").scrollTop = 0; });
    await drag(30000, true); await roll(0.35);
    for (let i = 1; i <= 24; i++) { const t = i / 24; await drag(Math.round(30 + 30 * t * t * (3 - 2 * t)) * 1000, null); await roll(1 / 30); }
    await roll(0.1); await drag(60000, false); mark("놓음");
    await roll(4.2);
  }),
]);
await browser.close();
