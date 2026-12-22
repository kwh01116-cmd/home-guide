// 소개영상 2단계: scene.html을 프레임마다 찍어 mp4로 묶는다.
//   python3 promo/sound.py && node promo/render.mjs          → promo/out/woorisaljip-intro.mp4
//   node promo/render.mjs --stills 0,2.5,9 <폴더>             → 그 순간만 png로
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = path.dirname(fileURLToPath(import.meta.url));
const FPS = 60, WORKERS = 4;
const args = process.argv.slice(2);
const stills = args[0] === "--stills" ? args[1].split(",").map(Number) : null;
const frames = stills ? path.resolve(args[2]) : path.join(here, "out/frames");
fs.rmSync(path.join(here, "out/frames"), { recursive: true, force: true });
fs.mkdirSync(frames, { recursive: true });

async function open() {
  const browser = await chromium.launch({ args: ["--allow-file-access-from-files"] });
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  page.on("pageerror", (e) => { console.error(e); process.exit(1); });
  await page.goto(`file://${here}/scene.html?hold`);
  await page.evaluate(() => window.ready);
  const cdp = await page.context().newCDPSession(page);
  return { browser, page, async grab(t, file) {
    await page.evaluate((x) => window.render(x), t);
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true });
    fs.writeFileSync(file, Buffer.from(data, "base64"));
  } };
}

if (stills) {
  const s = await open();
  for (const t of stills) await s.grab(t, path.join(frames, `t${t.toFixed(2).padStart(5, "0")}.png`));
  await s.browser.close();
} else {
  const total = 25.5 * FPS;
  await Promise.all(Array.from({ length: WORKERS }, async (_, w) => {
    const s = await open();
    for (let i = w; i < total; i += WORKERS) await s.grab(i / FPS, path.join(frames, `${String(i).padStart(5, "0")}.png`));
    await s.browser.close();
  }));
  const out = path.join(here, "out/woorisaljip-intro.mp4"), wav = path.join(here, "out/sound.wav");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(frames, "%05d.png"),
    ...(fs.existsSync(wav) ? ["-i", wav, "-c:a", "aac", "-b:a", "192k", "-shortest"] : []),
    "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
    "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-movflags", "+faststart", out], { stdio: "inherit" });
  fs.rmSync(frames, { recursive: true });
  console.log(out);
}
