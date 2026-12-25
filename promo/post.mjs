// 인스타 카드 4장. 사용: NODE_PATH=$(npm root -g) node promo/post.mjs → promo/out/woorisaljip-post-1..4.png
import path from "node:path";
import { createRequire } from "node:module";
import { receiptData } from "./receipt-data.mjs";

const { chromium } = createRequire(path.join(process.env.NODE_PATH, "x"))("playwright");
const here = import.meta.dirname;
const { d, logo } = receiptData();
const browser = await chromium.launch({ args: ["--allow-file-access-from-files"] });
const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
await page.goto(`file://${here}/post.html`);
await page.evaluate(([v, l]) => window.setup(v, l), [d, logo]);
for (const [i, card] of (await page.$$("section")).entries()) await card.screenshot({ path: path.join(here, "out", `woorisaljip-post-${i + 1}.png`) });
// 카드 밖으로 넘친 글이 있으면 0이 아닌 값이 나온다
console.log(await page.$$eval("section", (s) => s.map((n) => n.scrollHeight - n.clientHeight)));
await browser.close();
