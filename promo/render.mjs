// 소개영상 3단계: scene.html을 찍어 mp4와 커버로 묶는다.
//   node promo/render.mjs [컨셉]                         → promo/out/woorisaljip-<컨셉>.mp4 와 커버. 소리(wav)를 먼저 만들어 둔다
//   node promo/render.mjs [컨셉] --stills 0.5,2.5,9 <폴더>  → 그 순간만 png로
//   node promo/render.mjs <컨셉> --cues                  → 장면에 적힌 박자를 out/<컨셉>-cues.json으로
//   컨셉: intro(지붕, 기본), dot(물음표가 마침표로), light(불빛, 30·40대), reel(불빛을 10초로)
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = path.dirname(fileURLToPath(import.meta.url)), out = (n) => path.join(here, "out", n);
const FPS = 60, WORKERS = 4, CHUNK = 30;
// 모션블러: 한 프레임을 셔터가 열린 동안 여러 번 나눠 찍어 평균 낸다. 움직인 길 그대로 번진다.
// 빨리 움직인 프레임일수록 잘게 나눈다(한 번에 3px 이하, 많아야 24번). 적게 나누면 글자가 여러 겹으로 갈라져 보인다.
const SHUTTER = 270 / 360;
const args = process.argv.slice(2), name = args[0] && !args[0].startsWith("--") ? args.shift() : "intro";
const { html, wav, cover, query = "" } = { intro: { html: "scene.html", wav: "sound.wav", cover: "woorisaljip-cover.png" }, dot: { html: "dot.html", wav: "dot-sound.wav", cover: "woorisaljip-dot-cover.png" }, light: { html: "light.html", wav: "light-sound.wav", cover: "woorisaljip-light-cover.png" }, reel: { html: "light.html", query: "&reel", wav: "reel-sound.wav", cover: "woorisaljip-reel-cover.png" } }[name];

async function open() {
  const browser = await chromium.launch({ args: ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  page.on("pageerror", (e) => { console.error(e); process.exit(1); });
  await page.goto(`file://${here}/${html}?hold${query}`);
  await page.evaluate(() => window.ready);
  const cdp = await page.context().newCDPSession(page);
  const shoot = async () => Buffer.from((await cdp.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true })).data, "base64");
  // 셔터가 열린 동안 가장 멀리 움직인 요소의 거리(px)
  const travel = (a, b) => page.evaluate(([a, b]) => {
    const all = document.querySelectorAll("#stage *"), rects = () => [...all].map((n) => (n.checkVisibility({ visibilityProperty: true }) ? n.getBoundingClientRect() : null));
    window.DRY = true; window.render(a, a); const p = rects(); window.render(b, a); const q = rects(); window.DRY = false;
    return Math.max(window.extra?.(a, b) ?? 0, ...p.map((r, i) => { const s = q[i]; return !r || !s || !r.width || r.bottom < 0 || r.top > 1920 || r.right < 0 || r.left > 1080 ? 0 : Math.max(Math.abs(r.left - s.left), Math.abs(r.right - s.right), Math.abs(r.top - s.top), Math.abs(r.bottom - s.bottom)); }));
  }, [a, b]);
  return { browser, page, travel, shoot, grab: async (t, now = t) => { await page.evaluate(([a, b]) => window.render(a, b), [t, now]); return shoot(); } };
}

const main = await open();
if (args[0] === "--stills") {
  fs.mkdirSync(args[2], { recursive: true });
  for (const t of args[1].split(",").map(Number)) fs.writeFileSync(path.join(args[2], `t${t.toFixed(2).padStart(5, "0")}.png`), await main.grab(t));
  await main.browser.close();
  process.exit();
}

if (args[0] === "--cues") {
  fs.writeFileSync(out(`${name}-cues.json`), JSON.stringify(await main.page.evaluate(() => window.CUES)));
  await main.browser.close();
  process.exit();
}

const { START, END } = await main.page.evaluate(() => ({ START, END }));
await main.page.evaluate(() => window.cover());
fs.writeFileSync(out(cover), await main.shoot());
await main.browser.close();

const total = Math.round((END - START) * FPS), dir = out(`chunks-${name}`);
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
const jobs = Array.from({ length: Math.ceil(total / CHUNK) }, (_, i) => i), part = (i) => path.join(dir, `${String(i).padStart(3, "0")}.mkv`);
let done = 0, shots = 0;
await Promise.all(Array.from({ length: WORKERS }, async () => {
  const s = await open();
  for (let c; (c = jobs.shift()) !== undefined; ) {
    const avg = spawn("python3", [path.join(here, "average.py")], { stdio: ["pipe", "pipe", "inherit"] });
    const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "1080x1920", "-framerate", String(FPS), "-i", "-", "-c:v", "libx264rgb", "-qp", "0", "-preset", "ultrafast", part(c)], { stdio: ["pipe", "inherit", "inherit"] });
    avg.stdout.pipe(ff.stdin);
    const closed = Promise.all([avg, ff].map((x) => new Promise((ok, no) => x.on("close", (code) => (code ? no(new Error(`${x.spawnfile} ${code}`)) : ok())))));
    const push = (b) => new Promise((ok) => (avg.stdin.write(b) ? ok() : avg.stdin.once("drain", ok)));
    for (let i = c * CHUNK; i < Math.min(total, (c + 1) * CHUNK); i++) {
      const now = START + i / FPS, px = await s.travel(now, now + SHUTTER / FPS), n = Math.min(await s.page.evaluate((t) => window.most?.(t) ?? 24, now), Math.max(1, Math.ceil(px / 3)));
      shots += n;
      await push(Buffer.from([n]));
      for (let j = 0; j < n; j++) { const b = await s.grab(now + (j / n) * SHUTTER / FPS, now), len = Buffer.alloc(4); len.writeUInt32LE(b.length); await push(Buffer.concat([len, b])); }
    }
    avg.stdin.end(); await closed;
    console.log(`${++done}/${Math.ceil(total / CHUNK)}`);
  }
  await s.browser.close();
}));
fs.writeFileSync(path.join(dir, "list.txt"), Array.from({ length: Math.ceil(total / CHUNK) }, (_, i) => `file '${part(i)}'`).join("\n"));
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", path.join(dir, "list.txt"), "-i", out(wav), "-map", "0:v", "-map", "1:a",
  "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
  "-c:v", "libx264", "-preset", "slow", "-crf", "14", "-c:a", "aac", "-b:a", "320k", "-movflags", "+faststart", out(`woorisaljip-${name}.mp4`)], { stdio: "inherit" });
fs.rmSync(dir, { recursive: true });
console.log(out(`woorisaljip-${name}.mp4`), `${total}프레임, 찍은 장수 ${shots}`);
