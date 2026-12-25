// MoneyPrinterTurbo에 넣을 배경 영상(글 없음)과 효과음 시각. light.html 장면을 자막 시각에 맞춰 찍는다.
// 먼저 node promo/render.mjs light --cues. 사용: node promo/mpt-bg.cjs → promo/out/mpt-bg.mp4, mpt-cues.json
const { chromium } = require("playwright"), fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const here = __dirname, out = path.join(here, "out"), tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "mpt-"));
const SEG = [[3.06, 6.35, 8.55], [7.767, 27.9, 33.0], [3.0, 44.3, 49.0]]; // [길이, 장면 시작, 장면 끝]. 길이는 자막 시각
(async () => {
  const b = await chromium.launch({ args: ["--allow-file-access-from-files", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const p = await b.newPage({ viewport: { width: 1080, height: 1920 } });
  await p.goto(`file://${here}/light.html?hold`); await p.evaluate(() => window.ready);
  await p.addStyleTag({ content: ".say{display:none!important}" });
  const all = JSON.parse(fs.readFileSync(path.join(out, "light-cues.json"))).cues;
  const cues = [[0, "buzz", 1, 0], [0.08, "drop", 1, 0], [3.06, "dawn", 1, 0], [10.83, "roof", 1, 0]];
  let n = 0, off = 0;
  for (const [d, a, z] of SEG) {
    for (let i = 0, m = Math.round(d * 30); i < m; i++) {
      await p.evaluate((t) => window.render(t), a + (z - a) * (i / m));
      await p.screenshot({ path: path.join(tmp, `${String(n++).padStart(4, "0")}.jpg`), type: "jpeg", quality: 94 });
    }
    for (const [t, ...rest] of all) if (t >= a && t < z) cues.push([off + (t - a) * d / (z - a), ...rest]);
    off += d;
  }
  await b.close();
  fs.writeFileSync(path.join(out, "mpt-cues.json"), JSON.stringify({ cues, end: n / 30 }));
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "30", "-i", path.join(tmp, "%04d.jpg"), "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", path.join(out, "mpt-bg.mp4")]);
  console.log(n, "frames");
})();
