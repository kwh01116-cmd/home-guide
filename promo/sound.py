"""소개영상 2단계: 소리. 음악은 여기서 합성하고(120BPM), 효과음은 녹음된 소리를 화면에 맞춰 놓는다.
   git clone --depth 1 https://github.com/heygen-com/hyperframes
   SFX=hyperframes/skills/media-use/audio/assets/sfx python3 promo/sound.py  → promo/out/sound.wav
   (numpy, ffmpeg 필요. capture.mjs와 physics.mjs 다음에 실행)
   효과음은 Pixabay 라이선스라 영상에는 쓸 수 있지만 파일만 따로 배포할 수 없어서 저장소에 넣지 않는다.
   시각은 scene.html의 장면 시각과 짝이다. 한쪽을 바꾸면 다른 쪽도 바꾼다."""
import json, os, pathlib, subprocess, sys, wave
import numpy as np

SR, START, END = 48000, .5, 26
OUT = pathlib.Path(__file__).parent / "out"
SFX = pathlib.Path(os.environ.get("SFX", ""))
if not (SFX / "click.mp3").exists(): sys.exit("SFX에 효과음 폴더를 알려주세요. 받는 법은 이 파일 맨 위에 있어요.")
N = int(SR * END)
music, fx = np.zeros((N, 2)), np.zeros((N, 2))
rng = np.random.default_rng(7)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
T = lambda d: np.arange(int(SR * d)) / SR

def rec(name, rate=1.0, d=None, body=False):
    """녹음 하나. 앞의 빈 부분을 잘라 첫 타격이 맨 앞에 오게 하고(body면 원래 길이 그대로), rate로 높낮이를 바꾼다."""
    x = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", SFX / f"{name}.mp3", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout, "<f4").astype(float)
    if not body: x = x[max(0, np.argmax(np.abs(x) > .35 * np.abs(x).max()) - 96):]
    x = np.interp(np.arange(0, len(x) - 1, rate), np.arange(len(x)), x)
    if d: x = x[:int(SR * d)]; x = x * np.minimum(1, np.arange(len(x))[::-1] / (SR * .03))
    return x / np.abs(x).max()
LATE = 1 / 60  # 소리는 그림보다 한 프레임 뒤: 빠르면 어긋나 들린다
def hit(t, name, gain, pan=0.0, **k): put(fx, t + LATE, rec(name, **k), gain, pan)
def sweep_by(t, gain, rate=1.0, pan=0.0):  # 휙 소리는 가장 센 곳을 t에 맞춘다
    x = rec("whoosh", rate, body=True); put(fx, t - np.abs(x).argmax() / SR, x, gain, pan)

def put(bus, t, x, gain=1.0, pan=0.0):
    i = int(t * SR); x = x[: max(0, N - i)]
    bus[i:i + len(x), 0] += x * gain * np.cos((pan + 1) * np.pi / 4) * 1.414
    bus[i:i + len(x), 1] += x * gain * np.sin((pan + 1) * np.pi / 4) * 1.414

def mallet(m, d=.9, bright=1.0):
    t = T(d); f = hz(m)
    x = np.sin(2*np.pi*f*t) * np.exp(-t*5.5) + bright*.32*np.sin(2*np.pi*f*3.93*t) * np.exp(-t*16) + bright*.1*np.sin(2*np.pi*f*9.2*t) * np.exp(-t*42)
    return x * np.minimum(1, t / .002)
def pluck(m, d=.9):  # 줄 튕기는 소리(Karplus-Strong)
    n = int(SR / hz(m)); buf = noise(.05, 80, 5000)[:n].copy(); buf -= buf.mean(); y = np.empty(int(SR * d))
    for i in range(0, len(y), n):
        y[i:i + n] = buf[:len(y) - i]; buf = .994 * .5 * (buf + np.roll(buf, 1))
    return y / np.abs(y).max() * np.minimum(1, (d - T(d)) / .08)
def bass(m, d=.46):
    t = T(d); f = hz(m)
    return (.55*np.sin(2*np.pi*f*t) + .6*np.sin(4*np.pi*f*t) + .3*np.sin(6*np.pi*f*t) + .14*np.sin(8*np.pi*f*t)) * np.minimum(1, t/.006) * np.minimum(1, (d-t)/.06) * np.exp(-t*1.6)
def pad(ms, d):
    t = T(d); e = np.minimum(1, t/.35) * np.minimum(1, (d-t)/.5)
    return sum(np.sin(2*np.pi*hz(m)*t*(1+k)) + .3*np.sin(4*np.pi*hz(m)*t) for m in ms for k in (-.0016, .0016)) * e / len(ms)
def thump(f0=150, f1=48, d=.32, k=16):
    t = T(d); f = f1 + (f0-f1)*np.exp(-t*30)
    return np.sin(2*np.pi*np.cumsum(f)/SR) * np.exp(-t*k)
def noise(d, lo, hi):
    n = int(SR*d); X = np.fft.rfft(rng.standard_normal(n)); f = np.fft.rfftfreq(n, 1/SR)
    X *= 1/(1+(lo/np.maximum(f, 1))**4) / (1+(f/hi)**4); x = np.fft.irfft(X, n); return x / np.abs(x).max()
def whoosh(d, lo=300, hi=3500, peak=.6):
    t = T(d)/d; return noise(d, lo, hi)[:len(t)] * np.where(t < peak, (t/peak)**2.2, ((1-t)/(1-peak))**1.6)
def tick(f=2100, d=.035):
    t = T(d); return np.sin(2*np.pi*f*t) * np.exp(-t*130) + .3*noise(d, 2500, 9000)*np.exp(-t*220)
def pop(m, d=.16):
    t = T(d); f = hz(m)*(1+.5*np.exp(-t*60)); return np.sin(2*np.pi*np.cumsum(f)/SR)*np.exp(-t*24)

# ── 음악: 3.5초부터 9마디, 21.5초에 으뜸화음으로 앉는다
D, Bm, G, A = [62, 66, 69, 74], [59, 62, 66, 71], [55, 62, 67, 71], [57, 61, 64, 69]
bars = [D, Bm, G, A, D, Bm, G, A, A]
ARP = [0, 2, 1, 3, 2, 1, 3, 2]
kicks = []
for b, ch in enumerate(bars):
    t0 = 3.5 + b*2; quiet = b == 3 or b == 8
    put(music, t0, pad(ch, 2.4), .06)
    for i in range(8):
        m = ch[ARP[i]] + (12 if b >= 4 and i % 4 == 3 else 0)
        g = (1.25 if i % 4 == 0 else .85) * rng.uniform(.85, 1.1); at = t0 + i*.25 + rng.uniform(0, .006)
        put(music, at, mallet(m, .7, .7), .13 * g, (-.35, .3)[i % 2]); put(music, at, pluck(m), .17 * g, (.45, -.45)[i % 2])
    for i, off in enumerate((0, .75, 1.0, 1.5)):
        put(music, t0 + off, bass(ch[0]-24 + (12 if i == 3 else 0)), .17)
    if b >= 1 and not quiet:
        for i in range(4):
            put(music, t0 + i*.5, thump(130, 46, .28, 15), .2); put(music, t0 + i*.5, tick(900, .02), .06)
            kicks.append(t0 + i*.5)
            for j, g in ((.25, .07), (.125, .025), (.375, .03)): put(music, t0 + i*.5 + j, noise(.05, 6000, 14000)*np.exp(-T(.05)*70), g * rng.uniform(.8, 1.15), .25)
        for i in (1, 3):
            for j in (0, .011, .023): put(music, t0 + i*.5 + j, noise(.14, 900, 6000)*np.exp(-T(.14)*34), .05, (-.2, .2, 0)[int(j*90)])

# ── 효과음
phys = json.loads((OUT / "physics.js").read_text().removeprefix("window.PHYS=").rstrip(";\n"))
NOTE = (62, 65, 63, 68, 66, 71)  # 고민: 조성에서 살짝 어긋난 음이 쌓인다
for i, (t, who, v) in enumerate(phys["hits"]):  # 부딪힌 순간과 세기는 물리 계산에서 그대로 온다
    if v < .03: continue
    hit(t, "pop", .5 * min(1, v), (-.35, .35)[who % 2], rate=.5 + .05 * who)
    if v > .5: put(fx, t + LATE, thump(170, 60, .22, 20), .5 * v); put(fx, t + LATE, mallet(NOTE[who], 1.0, 1.1), .2, (-.4, .4)[who % 2])
put(fx, 2.7, whoosh(.38, 250, 3200, .85), .22); sweep_by(3.1, .5, .85); hit(3.06, "pop", .4, rate=.8); sweep_by(3.42, .22, .7)
for i, t in enumerate((4.5, 5.0, 5.75, 7.75)): hit(t, "click", .58, (-.2, .1, .1, 0)[i], rate=(1, .94, 1.05, .88)[i])
for t, g in ((4.25, .12), (5.28, .16), (6.02, .16), (7.5, .16)): sweep_by(t, g, 1.25)
for i in range(8): hit(6.4 + (i if i < 4 else i + 2) * .105, "key-press", rng.uniform(.42, .56), -.2 if i < 4 else .2, rate=rng.uniform(.9, 1.12))
sweep_by(8.05, .5, .6); hit(8.3, "impact-bass-1", .25); hit(8.3, "pop", 1.0, rate=.45); put(fx, 8.3, thump(120, 40, .5, 9), .4)
for t, m in ((8.55, 69), (8.8, 73), (9.05, 76)): put(fx, t, mallet(m, 1.0), .2)
put(fx, 9.28, whoosh(.45, 1500, 7000, .7), .09)
io = lambda k: np.where(k < .5, 4*k**3, 1-(-2*k+2)**3/2)
for i in range(12): put(fx, 9.55 + .8*(1-(1-i/12)**.45), tick(1300 + 70*i), .13)
put(fx, 10.33, mallet(74, 1.4), .28); put(fx, 10.33, mallet(81, 1.4), .16)
sweep_by(11.5, .32, .75); put(fx, 11.98, thump(120, 50, .3, 14), .32); hit(11.98, "pop", .25, rate=.55)

data = json.loads((OUT / "data.js").read_text().removeprefix("window.DATA=").rstrip(";\n"))
seg = data["segments"]
def sweep(a, b, lo, hi):  # 슬라이더·지붕이 오르는 동안 같이 오르는 음
    t = T(b-a); k = io(t/(b-a)); f = hz(lo + (hi-lo)*k); v = np.gradient(k); v /= v.max()
    put(fx, a, np.sin(2*np.pi*np.cumsum(f)/SR) * v**.7, .075)
    for q in np.linspace(.12, .92, 10): put(fx, a + (b-a)*q, tick(1200 + 900*q), .1)
sweep(12.3, 13.5, 50, 57); sweep(14.4, 16.1, 57, 74)
def when(s, a, b, ok):
    ts = np.arange(a, b, 1/120); return next(t for t in ts if ok(seg[s][int(float(io((t-a)/(b-a)))*60)]))
put(fx, when(0, 12.3, 13.5, lambda r: r[3] == "save"), mallet(71, 1.2), .3)
now = when(1, 14.4, 16.1, lambda r: r[3] == "now"); put(fx, now, mallet(74, 1.5), .3); put(fx, now, mallet(78, 1.5), .22); hit(now + .05, "sparkle", .12, d=1.2)
lit = sorted(when(1, 14.4, 16.1, lambda r, i=i: r[4][i]) for i in range(len(data["homes"])))
for n, t in enumerate(lit): hit(t + n*.09, "pop", .36, (-.4, .4, -.1, .2)[n], rate=(.9, 1.0, 1.12, 1.3)[n])

sweep_by(17.35, .5, .55); put(fx, 17.72, thump(110, 45, .3, 13), .2)
sweep_by(18.2, .1, .8); sweep_by(19.36, .26, .9); hit(19.5, "pop", .2, rate=.7)
sweep_by(21.3, .4, .6)
for m, g in ((50, .3), (62, .26), (66, .22), (69, .22), (74, .24)): put(fx, 21.5, mallet(m, 2.4), g)  # 고리가 맞물린다
put(fx, 21.2, whoosh(.8, 300, 6000, .97), .2)  # 숨을 모았다가 지붕이 앉는다: 영상에서 딱 한 번
hit(22.0, "impact-bass-1", .32); hit(22.0, "pop", 1.7, rate=.42); put(fx, 22.0 + LATE, thump(150, 42, .5, 9), .6); put(fx, 22.0 + LATE, noise(.09, 500, 3500)*np.exp(-T(.09)*50), .8)
put(music, 21.5, pad([50, 62, 66, 69], 4.5), .1)
for t, m in ((22.5, 69), (22.75, 74), (23.0, 78), (23.25, 81), (23.5, 86)): put(music, t, mallet(m, 1.6), .13, .25); put(music, t, pluck(m, 1.6), .1, -.25)
hit(23.75, "click", .6); hit(23.8, "sparkle", .09, d=1.4)

# ── 작은 방 울림, 마무리
# 음악은 킥과 큰 효과음이 나올 때 잠깐 물러난다(사이드체인)
def follow(x, ms):  # 올라갈 땐 바로, 내려갈 땐 ms에 걸쳐
    step = 48; e = np.abs(x).max(1)[: N // step * step].reshape(-1, step).max(1); k = np.exp(-1 / ms); y = np.empty_like(e); v = 0.
    for i, a in enumerate(e): v = max(a, v * k); y[i] = v
    return np.interp(np.arange(N), np.arange(len(y)) * step, y)
kick = np.zeros((N, 2))
for t in kicks: put(kick, t, np.ones(int(SR*.03)))
music *= (1 - .28 * np.clip(follow(kick, 90), 0, 1))[:, None] * (1 - .45 * np.clip(follow(fx, 140) / .6, 0, 1))[:, None]
mix = music * 1.0 + fx * .85
ir = rng.standard_normal((int(SR*1.1), 2)) * np.exp(-T(1.1)*5.2)[:, None]
n = N + len(ir); wet = np.fft.irfft(np.fft.rfft(mix, n, axis=0) * np.fft.rfft(ir, n, axis=0), n, axis=0)[:N]
mix = mix + wet * (.16 * np.abs(mix).max() / np.abs(wet).max())
# 폰 스피커는 150Hz 아래를 거의 못 낸다. 저음을 덜고 목소리 대역을 올려서 작은 스피커에서도 박자와 타격이 남게 한다
f = np.fft.rfftfreq(n, 1/SR); eq = 10 ** ((-9 / (1 + (f/140)**3) + 5 * np.exp(-(np.log2(np.maximum(f, 1)/2600)/1.5)**2)) / 20) / np.sqrt(1 + (35/np.maximum(f, 1))**6)
mix = np.fft.irfft(np.fft.rfft(mix, n, axis=0) * eq[:, None], n, axis=0)[:N]
mix = mix[int(SR * START):]  # 영상은 START초에서 시작한다
mix = np.tanh(mix / np.percentile(np.abs(mix), 99.9) * 1.25)
mix[:int(SR*.01)] *= np.linspace(0, 1, int(SR*.01))[:, None]; mix[-int(SR*.7):] *= np.linspace(1, 0, int(SR*.7))[:, None] ** 1.5
# 음량은 세로 영상 플랫폼 기준 -14 LUFS, 피크는 -1 dBTP 아래로
def loud(x):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-af", "ebur128=peak=true", "-f", "null", "-"], input=x.astype("<f4").tobytes(), capture_output=True).stderr.decode().split("Summary:")[1]
    return float(r.split("I:")[1].split()[0]), float(r.split("Peak:")[1].split()[0])
lufs, peak = loud(mix)
mix *= 10 ** (min(-14 - lufs, -1.3 - peak) / 20)
print("LUFS %.1f, dBTP %.1f" % loud(mix))
with wave.open(str(OUT / "sound.wav"), "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype("<i2").tobytes())
