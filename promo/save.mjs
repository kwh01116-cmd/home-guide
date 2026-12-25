// 저장용 카드 5장(1080×1350). 앱 화면은 app-reel.sh가 찍어 둔 영상에서 오린다.
// 사용: ASSETS=<app-reel 작업 폴더>/assets NODE_PATH=$(npm root -g) node promo/save.mjs
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
const { chromium } = createRequire(path.join(process.env.NODE_PATH, "x"))("playwright");
const here = import.meta.dirname, A = path.resolve(process.env.ASSETS), out = path.join(here, "out");
const cut = (video, sec, crop, name) => execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", sec, "-i", path.join(A, video), "-frames:v", "1", "-vf", `crop=${crop}`, path.join(A, name)]);
cut("receipt.mp4", "5.2", "1002:1190:84:580", "c-receipt.png");
cut("input.mp4", "5.5", "1050:522:60:288", "c-buy.png");
cut("yet.mp4", "3", "1050:645:60:288", "c-yet.png");
cut("input.mp4", "1.95", "1170:1010:0:625", "c-input.png");
const src = fs.readFileSync(path.join(here, "../src/brand/BrandLogo.tsx"), "utf8");
const g = (k) => src.match(new RegExp(`const ${k} = "([^"]+)"`))[1];
const logo = `<svg viewBox="8 14 245.74 64"><path d="${g("ROOF")}" fill="none" stroke="#14532d" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/><path fill="#14532d" d="${g("RING_LEFT")}"/><path fill="#6f9f7d" d="${g("RING_RIGHT")}"/><path fill="#14532d" transform="translate(109.85 62.91) scale(0.04203)" d="${g("WORDMARK")}"/></svg>`;
const browser = await chromium.launch({ args: ["--allow-file-access-from-files"] });
const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
await page.goto(`file://${here}/save.html`);
await page.evaluate(async ([l, a]) => {
  document.querySelectorAll("[data-logo]").forEach((e) => { e.innerHTML = l; });
  await Promise.all([...document.images].map((i) => { i.src = i.getAttribute("src").replace("ASSETS", `file://${a}`); return i.decode(); }));
  await document.fonts.ready;
}, [logo, A]);
const cards = await page.locator(".c").all();
for (const [i, c] of cards.entries()) await c.screenshot({ path: path.join(out, `woorisaljip-save-${i + 1}.png`) });
await browser.close();
