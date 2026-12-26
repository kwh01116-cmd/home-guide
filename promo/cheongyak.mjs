// 청약·무순위 캐러셀: 검산 → 린트 → 카드 6장 + 합본. 하나라도 걸리면 내보내지 않는다.
// 사용: NODE_PATH=$(npm root -g) node promo/cheongyak.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const { chromium } = createRequire(path.join(process.env.NODE_PATH, "x"))("playwright");
const here = import.meta.dirname, out = path.join(here, "out");
const src = fs.readFileSync(path.join(here, "../src/brand/BrandLogo.tsx"), "utf8");
const logo = Object.fromEntries(["ROOF", "RING_LEFT", "RING_RIGHT", "WORDMARK"].map((k) => [k, src.match(new RegExp(`const ${k} = "([^"]+)"`))[1]]));
const browser = await chromium.launch({ args: ["--allow-file-access-from-files"] });
const page = await browser.newPage({ viewport: { width: 6600, height: 1350 } });
await page.goto(`file://${here}/cheongyak.html`);
await page.evaluate(async (l) => { window.setup(l); await document.fonts.ready; }, logo);

// 1) 검산: 의뢰받은 값을 따로 적어 화면 글자와 대조
const pct = (lo, mid) => ((lo - mid) / mid) * 100;
console.log("검산 평택", pct(4.868, 7.25).toFixed(2) + "%");
const texts = await page.locator(".c").evaluateAll((cs) => cs.map((c) => c.innerText.replace(/\s+/g, " ")));
const need = [["싸요 33%", "인근 시세만 있어요"], ["4.868억", "7.25억", "▼ 싸요 33%", "12개월", "39건", "재공급 1세대"], ["17.75~18.27억", "문래모아미래도 (2017)14.55억", "문래자이 (2001)19억", "6개월", "8건, 6건"], ["3건 미만", "아직 몰라요"], ["12월28일", "2027년1월4일", "10곳"], ["로그인 없이", "프로필 링크에서"]];
need.forEach((w, i) => w.forEach((s) => assert(texts[i].replace(/\s/g, "").includes(s.replace(/\s/g, "")), `${i + 1}장에 "${s}" 없음: ${texts[i]}`)));
assert.equal(Math.round(pct(4.868, 7.25)), -33);
// 인근 단지로는 판정하지 않는다: 문래에 싸요·비싸요 %가 붙으면 실패
assert(!/비싸요\s*\d/.test(texts.join(" ")), "인근 기준 판정이 남아 있음");

// 2) 린트: 경계 이탈, 넘침, 겹침, 줄바꿈
const bugs = await page.evaluate(() => {
  const bad = [];
  document.querySelectorAll(".c").forEach((c, n) => {
    const C = c.getBoundingClientRect(), say = (m, e) => bad.push(`${n + 1}장 ${m}: ${e.textContent.trim().slice(0, 30)}`);
    const lines = [];
    const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      const t = w.currentNode; if (!t.textContent.trim()) continue;
      const r = document.createRange(); r.selectNodeContents(t);
      const rects = [...r.getClientRects()].filter((q) => q.width > 1);
      for (const q of rects) {
        if (q.left < C.left + 70 || q.right > C.right - 70 || q.top < C.top + 60 || q.bottom > C.bottom - 50) say("경계 이탈", t);
        const box = t.parentElement.closest(".card,.strip,.it,.pill,.btn");
        if (box) { const b = box.getBoundingClientRect(); if (q.left < b.left + 20 || q.right > b.right - 20 || q.top < b.top || q.bottom > b.bottom) say("상자 넘침", t); }
        lines.push({ q, e: t.parentElement, t });
      }
      if (rects.length > 1 && rects.at(-1).width < 60) say("마지막 줄에 글자 외톨이", t);
      if (rects.length > 1 && t.parentElement.closest("b,.pill,.big,.tag,.lab,.btn,li")) say("한 줄이어야 하는데 꺾임", t);
    }
    c.querySelectorAll("[data-lines]").forEach((h) => { const k = Math.round(h.getBoundingClientRect().height / parseFloat(getComputedStyle(h).lineHeight)); if (k !== +h.dataset.lines) say(`제목 ${k}줄`, h); });
    for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i], b = lines[j]; if (a.t === b.t || a.e.closest(".big,b,.pill") && a.e.closest(".big,b,.pill") === b.e.closest(".big,b,.pill")) continue;
      const x = Math.min(a.q.right, b.q.right) - Math.max(a.q.left, b.q.left), y = Math.min(a.q.bottom, b.q.bottom) - Math.max(a.q.top, b.q.top);
      if (x > 2 && y > 8) say(`겹침(${b.t.textContent.trim().slice(0, 12)})`, a.t);
    }
    // 본문 덩어리와 아래 전제·로고 사이 간격
    const f = c.querySelector(".basis"), body = [...c.children].filter((e) => !e.matches(".basis,.foot")).at(-1);
    const gap = f.getBoundingClientRect().top - body.getBoundingClientRect().bottom; if (gap < 24) bad.push(`${n + 1}장 전제 줄과 간격 ${Math.round(gap)}px`); else console.log(`${n + 1}장 아래 여백 ${Math.round(gap)}px`);
  });
  return bad;
});
// 3) 실제로 그려진 글꼴이 지정한 것뿐인지
const cdp = await page.context().newCDPSession(page); await cdp.send("DOM.enable"); await cdp.send("CSS.enable");
const { root } = await cdp.send("DOM.getDocument"); const { nodeIds } = await cdp.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector: "body *" });
const fonts = {}; for (const nodeId of nodeIds) for (const f of (await cdp.send("CSS.getPlatformFontsForNode", { nodeId })).fonts) fonts[f.familyName] = (fonts[f.familyName] ?? 0) + f.glyphCount;
console.log("글꼴", fonts);
console.log(bugs.length ? "린트 실패\n" + bugs.join("\n") : "린트 통과");
if (bugs.length && !process.env.DRAFT) { await browser.close(); process.exit(1); }
const cards = await page.locator(".c").all();
for (const [i, c] of cards.entries()) await c.screenshot({ path: path.join(out, `woorisaljip-cheongyak-${i + 1}.png`) });
await page.screenshot({ path: path.join(out, "woorisaljip-cheongyak-sheet.png") });
await browser.close();
