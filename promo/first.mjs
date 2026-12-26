// 인스타 첫 게시물. 사용: NODE_PATH=$(npm root -g) node promo/first.mjs → promo/out/woorisaljip-first.png (1080×1350)
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const { chromium } = createRequire(path.join(process.env.NODE_PATH, "x"))("playwright");
const here = import.meta.dirname;
// 로고 좌표는 앱 것을 그대로 읽는다
const src = fs.readFileSync(path.join(here, "../src/brand/BrandLogo.tsx"), "utf8");
const logo = Object.fromEntries(["ROOF", "RING_LEFT", "RING_RIGHT", "WORDMARK"].map((k) => [k, src.match(new RegExp(`const ${k} = "([^"]+)"`))[1]]));
const browser = await chromium.launch({ args: ["--allow-file-access-from-files"] });
const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
await page.goto(`file://${here}/first.html`);
await page.evaluate((l) => window.setup(l), logo);
await page.screenshot({ path: path.join(here, "out/woorisaljip-first.png") });
await browser.close();
