"""소개영상 소리: 음악과 효과음을 전부 여기서 합성한다(외부 음원 없음). 120BPM.
   python3 promo/sound.py  → promo/out/sound.wav   (numpy 필요, capture.mjs 다음에 실행)
   시각은 scene.html의 장면 시각과 짝이다. 한쪽을 바꾸면 다른 쪽도 바꾼다."""
import json, pathlib, wave
import numpy as np

SR, DUR = 48000, 25.5
OUT = pathlib.Path(__file__).parent / "out"
N = int(SR * DUR)
music, fx = np.zeros((N, 2)), np.zeros((N, 2))
rng = np.random.default_rng(7)
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
T = lambda d: np.arange(int(SR * d)) / SR

def put(bus, t, x, gain=1.0, pan=0.0):
    i = int(t * SR); x = x[: max(0, N - i)]
    bus[i:i + len(x), 0] += x * gain * np.cos((pan + 1) * np.pi / 4) * 1.414
    bus[i:i + len(x), 1] += x * gain * np.sin((pan + 1) * np.pi / 4) * 1.414

def mallet(m, d=.9, bright=1.0):
    t = T(d); f = hz(m)
    x = np.sin(2*np.pi*f*t) * np.exp(-t*5.5) + bright*.32*np.sin(2*np.pi*f*3.93*t) * np.exp(-t*16) + bright*.1*np.sin(2*np.pi*f*9.2*t) * np.exp(-t*42)
    return x * np.minimum(1, t / .002)
def bass(m, d=.46):
    t = T(d); f = hz(m)
    return (np.sin(2*np.pi*f*t) + .25*np.sin(4*np.pi*f*t)) * np.minimum(1, t/.006) * np.minimum(1, (d-t)/.06) * np.exp(-t*1.6)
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
for b, ch in enumerate(bars):
    t0 = 3.5 + b*2; quiet = b == 3 or b == 8
    put(music, t0, pad(ch, 2.4), .055)
    for i in range(8):
        m = ch[ARP[i]] + (12 if b >= 4 and i % 4 == 3 else 0)
        put(music, t0 + i*.25, mallet(m, .7, .7), .15 if i % 4 == 0 else .1, (-.35, .3)[i % 2])
    for i, off in enumerate((0, .75, 1.0, 1.5)):
        put(music, t0 + off, bass(ch[0]-24 + (12 if i == 3 else 0)), .24)
    if b >= 1 and not quiet:
        for i in range(4):
            put(music, t0 + i*.5, thump(130, 46, .28, 15), .34)
            put(music, t0 + i*.5 + .25, noise(.05, 6000, 14000)*np.exp(-T(.05)*70), .075, .2)
        for i in (1, 3): put(music, t0 + i*.5, noise(.12, 900, 5000)*np.exp(-T(.12)*38), .085, -.1)

# ── 효과음
for i, (t, m) in enumerate(zip((.34, .84, 1.34, 1.75, 2.09, 2.42), (62, 65, 63, 68, 66, 71))):  # 고민: 조성에서 살짝 어긋난 음이 쌓인다
    put(fx, t, thump(170, 60, .22, 20), .42); put(fx, t, mallet(m, 1.0, 1.1), .3, (-.4, .4)[i % 2])
put(fx, 2.72, whoosh(.62, 250, 4200, .62), .34); put(fx, 3.08, pop(74), .3); put(fx, 3.35, whoosh(.45, 200, 1800, .3), .16)
for t, m in ((4.5, 74), (5.0, 78), (5.75, 78), (7.75, 81)): put(fx, t, pop(m), .3); put(fx, t, tick(), .12)
for i in range(4): put(fx, 6.5 + i*.105, tick(1700 + 90*i), .2, -.2)
for i in range(4): put(fx, 6.815 + i*.105, tick(2000 + 90*i), .2, .2)
put(fx, 7.76, whoosh(.62, 160, 2600, .55), .4); put(fx, 8.36, thump(120, 40, .5, 9), .5)
for t, m in ((8.5, 69), (8.75, 73), (9.0, 76)): put(fx, t, mallet(m, 1.0), .26)
put(fx, 9.28, whoosh(.45, 1500, 7000, .7), .1)
io = lambda k: np.where(k < .5, 4*k**3, 1-(-2*k+2)**3/2)
for i in range(12): put(fx, 9.55 + .8*(1-(1-i/12)**.45), tick(1300 + 70*i), .13)
put(fx, 10.33, mallet(74, 1.4), .28); put(fx, 10.33, mallet(81, 1.4), .16)
put(fx, 11.2, whoosh(.55, 250, 3000, .5), .2); put(fx, 11.98, thump(120, 50, .3, 14), .32)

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
now = when(1, 14.4, 16.1, lambda r: r[3] == "now"); put(fx, now, mallet(74, 1.5), .3); put(fx, now, mallet(78, 1.5), .22)
lit = sorted(when(1, 14.4, 16.1, lambda r, i=i: r[4][i]) for i in range(len(data["homes"])))
for n, t in enumerate(lit): put(fx, t + n*.09, pop((74, 78, 81, 86)[n], .22), .24, (-.4, .4, -.1, .2)[n])

put(fx, 16.95, whoosh(.8, 200, 4000, .6), .36); put(fx, 17.72, thump(110, 45, .3, 13), .24)
put(fx, 17.8, whoosh(.9, 400, 2400, .5), .08); put(fx, 19.22, whoosh(.4, 300, 2600, .5), .2); put(fx, 19.45, pop(78), .16)
put(fx, 20.95, whoosh(.55, 200, 3600, .85), .34)
for m, g in ((50, .3), (62, .26), (66, .22), (69, .22), (74, .24)): put(fx, 21.5, mallet(m, 2.4), g)  # 고리가 맞물린다
put(fx, 22.0, thump(150, 42, .5, 9), .62); put(fx, 22.0, noise(.09, 500, 3500)*np.exp(-T(.09)*50), .14)  # 지붕이 앉는다
put(music, 21.5, pad([50, 62, 66, 69], 4.0), .09)
for t, m in ((22.5, 69), (22.75, 74), (23.0, 78), (23.25, 81), (23.5, 86)): put(fx, t, mallet(m, 1.6), .17, .25)
put(fx, 23.8, pop(81, .2), .26); put(fx, 23.8, mallet(90, 1.6, .5), .08)

# ── 작은 방 울림, 마무리
mix = music * .95 + fx * .9
ir = rng.standard_normal((int(SR*1.1), 2)) * np.exp(-T(1.1)*5.2)[:, None]
n = N + len(ir); wet = np.fft.irfft(np.fft.rfft(mix, n, axis=0) * np.fft.rfft(ir, n, axis=0), n, axis=0)[:N]
mix = mix + wet * (.16 * np.abs(mix).max() / np.abs(wet).max())
mix = np.tanh(mix / np.percentile(np.abs(mix), 99.9) * .85)
mix *= .84 / np.abs(mix).max()
mix[-int(SR*.6):] *= np.linspace(1, 0, int(SR*.6))[:, None] ** 1.5
with wave.open(str(OUT / "sound.wav"), "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype("<i2").tobytes())
