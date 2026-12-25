// "영수증" 릴스: 앱 계산 → MoneyPrinterTurbo로 자막 시각 → 배경 영상·소리 → MoneyPrinterTurbo로 합치기.
// 사용: MPT=<uv sync 한 폴더> NODE_PATH=$(npm root -g) node promo/receipt.mjs  → promo/out/woorisaljip-receipt.mp4
// 색·글꼴·로고·말투는 앱을 따른다. 먼저 npm ci
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { createRequire } from "node:module";
import { execFileSync } from "node:child_process"; import { randomUUID } from "node:crypto";
import { DEFAULT_CONDITIONS, evaluateCandidate, applyUserTypeDefaults, monthlyRepaymentMan } from "../src/calc.ts";

const { chromium } = createRequire(path.join(process.env.NODE_PATH, "x"))("playwright");
const here = import.meta.dirname, out = path.join(here, "out"), MPT = process.env.MPT, tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rc-"));
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 26 });
fs.mkdirSync(out, { recursive: true });

const price = 60000, e = evaluateCandidate(price, applyUserTypeDefaults({ ...DEFAULT_CONDITIONS, cashMan: 25000, incomeMan: 10000 }, "newlywed-buy"));
const x = e.closingCostBreakdown, d = { price, loan: e.loanMan, cash: e.requiredCashMan, costs: e.closingCostsMan, acq: x.acquisitionTaxMan, edu: x.localEducationTaxMan, broker: x.brokerageMan,
  monthly: Math.round(monthlyRepaymentMan(e.loanMan)), regLo: e.registrationCostsRangeMan.lowMan, regHi: e.registrationCostsRangeMan.highMan, bang: e.bangGongjeMan };
// 앱의 결론 셋(전세 먼저·저축 후·지금)과 상한: light-data.mjs가 앱 함수로 계산한 값
run("node", [path.join(here, "light-data.mjs")]);
d.cases = JSON.parse(fs.readFileSync(path.join(out, "light.js"), "utf8").replace(/^window\.DATA=|;$/g, "")).cases;
if (d.cases.map((k) => k.path).join() !== "jeonse,save,buy-now" && new Set(d.cases.map((k) => k.headline)).size !== 3) throw new Error("결론 셋이 서로 다르지 않다");
if (!e.affordable || d.price + d.costs - d.loan !== d.cash) throw new Error("숫자가 맞지 않는다");
const eok = (m) => `${Math.floor(m / 10000)}억${m % 10000 || ""}`;
// 말투는 앱처럼 해요체. 쉼표·가운뎃점을 넣으면 자막이 쪼개진다
const script = [`6억 집이면 매달 ${d.monthly}만 원이에요.`, `현금은 ${eok(d.cash)}만 원부터예요.`, "우리살집은 결론 하나로 알려줘요.", "아직이면 아직이라고 말해줘요."].join("\n");

const mpt = (id, extra) => run(".venv/bin/python", ["cli.py", "--task-id", id, "--video-script", script, "--video-terms", "home", "--video-language", "ko-KR", "--video-source", "local", "--video-aspect", "9:16", "--voice-name", "no-voice", "--subtitle-enabled", ...extra], MPT);
const task = (id, f) => path.join(MPT, "storage/tasks", id, f);
let id = randomUUID(); mpt(id, ["--stop-at", "subtitle"]);
const sec = (s) => s.split(/[:,]/).reduce((a, v, i) => a + v * [3600, 60, 1, .001][i], 0);
const cues = [...fs.readFileSync(task(id, "subtitle.srt"), "utf8").matchAll(/([\d:,]+) --> ([\d:,]+)/g)].map((m) => [sec(m[1]), sec(m[2])]);
if (cues.length !== 4) throw new Error(`자막 ${cues.length}줄`);
const dur = cues[3][1] + .3;

// 로고는 앱의 것을 그대로 읽어 온다
const tsx = fs.readFileSync(path.join(here, "../src/brand/BrandLogo.tsx"), "utf8"), P = (n) => tsx.match(new RegExp(`const ${n} = "([^"]+)"`))[1];
const logo = `<svg viewBox="8 14 245.74 64"><path d="${P("ROOF")}" fill="none" stroke="#14532d" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/><path d="${P("RING_LEFT")}" fill="#14532d"/><path d="${P("RING_RIGHT")}" fill="#6f9f7d"/><path d="${P("WORDMARK")}" transform="translate(109.85 62.91) scale(0.04203)" fill="#14532d"/></svg>`;
const browser = await chromium.launch({ args: ["--allow-file-access-from-files"] }), page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
await page.goto(`file://${here}/receipt.html`);
const times = await page.evaluate(([v, c, logo]) => window.setup(v, c, logo), [d, cues.map((c) => c[0]), logo]);
for (let i = 0; i < Math.round(dur * 30); i++) { await page.evaluate((t) => window.render(t), i / 30); await page.screenshot({ path: path.join(tmp, `${String(i).padStart(4, "0")}.jpg`), type: "jpeg", quality: 94 }); }
await browser.close();

fs.mkdirSync(path.join(MPT, "storage/local_videos"), { recursive: true });
run("ffmpeg", ["-y", "-framerate", "30", "-i", path.join(tmp, "%04d.jpg"), "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", path.join(MPT, "storage/local_videos/receipt-bg.mp4")]);
fs.writeFileSync(path.join(tmp, "ev.json"), JSON.stringify({ ...times, dur }));
run("python3", [path.join(here, "receipt_sound.py"), path.join(tmp, "ev.json"), path.join(tmp, "a.wav")]);
run("ffmpeg", ["-y", "-i", path.join(tmp, "a.wav"), "-af", "loudnorm=I=-14:TP=-1.5", "-ar", "48000", "-b:a", "320k", path.join(MPT, "resource/songs/receipt.mp3")]);
// 자막 글꼴은 앱의 제목 글꼴(나눔스퀘어라운드 800)
run("uv", ["run", "-q", "--no-project", "--with", "fonttools", "python", "-c", "import sys\nfrom fontTools.ttLib import TTFont\nf=TTFont(sys.argv[1]); f.flavor=None; f.save(sys.argv[2])",
  path.join(here, "../node_modules/@kfonts/nanum-square-round/NanumSquareRoundEB.woff"), path.join(MPT, "resource/fonts/NanumSquareRoundEB.ttf")]);
id = randomUUID();
const log = mpt(id, ["--video-materials", "receipt-bg.mp4", "--video-concat-mode", "sequential", "--video-clip-duration", "20", "--bgm-type", "custom", "--bgm-file", "receipt.mp3", "--bgm-volume", "1.0",
  "--font-name", "NanumSquareRoundEB.ttf", "--font-size", "70", "--text-fore-color", "#F6F1E7", "--stroke-width", "0", "--no-subtitle-background-enabled",
  "--subtitle-position", "custom", "--custom-position", "10", "--subtitle-animation", "none"]);
fs.writeFileSync(path.join(out, "receipt.log"), log);
// MPT가 섞은 소리는 -17 LUFS쯤이라 -14로 올린다(화면은 그대로 복사)
run("ffmpeg", ["-y", "-i", task(id, "final-1.mp4"), "-c:v", "copy", "-af", "volume=3.8dB,alimiter=limit=0.6:level=false", "-c:a", "aac", "-b:a", "256k", path.join(out, "woorisaljip-receipt.mp4")]);
run("ffmpeg", ["-y", "-ss", "1.0", "-i", path.join(out, "woorisaljip-receipt.mp4"), "-frames:v", "1", path.join(out, "woorisaljip-receipt-cover.png")]);
console.log(JSON.stringify({ dur, cues: cues.map((c) => +c[0].toFixed(2)), monthly: d.monthly, cash: d.cash }));
