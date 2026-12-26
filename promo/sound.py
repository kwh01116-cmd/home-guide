"""소개영상 2단계: 소리. 음악은 여기서 합성하고(120BPM), 효과음은 녹음된 소리를 화면에 맞춰 놓는다.
   SFX=<효과음 폴더> python3 promo/sound.py  → promo/out/sound.wav   (효과음 받는 법은 synth.py에. numpy, ffmpeg 필요)
   capture.mjs와 physics.mjs 다음에 실행한다.
   시각은 scene.html의 장면 시각과 짝이다. 한쪽을 바꾸면 다른 쪽도 바꾼다."""
import json
from functools import partial
import synth
from synth import *

START, END = .5, 26
N = int(SR * END)
music, fx = np.zeros((N, 2)), np.zeros((N, 2))
hit, sweep_by = partial(synth.hit, fx), partial(synth.sweep_by, fx)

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
kick = np.zeros((N, 2))
for t in kicks: put(kick, t, np.ones(int(SR*.03)))
music *= (1 - .28 * np.clip(follow(kick, 90), 0, 1))[:, None] * (1 - .45 * np.clip(follow(fx, 140) / .6, 0, 1))[:, None]
mix = music * 1.0 + fx * .85
finish(mix, "sound.wav", START)
