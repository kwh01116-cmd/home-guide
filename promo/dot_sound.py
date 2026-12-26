"""소개영상 2(물음표가 마침표로)의 소리. 음악은 여기서 합성한 128BPM, 효과음은 dot.html이 적어 둔 박자(cue)를 그대로 읽어 놓는다.
   node promo/render.mjs dot --cues && SFX=<효과음 폴더> python3 promo/dot_sound.py  → promo/out/dot-sound.wav"""
import json
from functools import lru_cache, partial
import synth
from synth import *

cues = json.loads((OUT / "dot-cues.json").read_text())
B = 60 / cues["bpm"]; N = int(SR * B * cues["beats"])
music, fx = np.zeros((N, 2)), np.zeros((N, 2))
hit, sweep_by = partial(synth.hit, fx), partial(synth.sweep_by, fx)

def saw(m, d, cut, det=.004):  # 톱니파 셋을 살짝 어긋나게 겹치고 cut Hz 위를 깎는다
    t = T(d); x = np.zeros(len(t))
    for k in (-det, 0, det):
        f = hz(m) * (1 + k); h = np.arange(1, int(min(9000, cut * 4) / f) + 1)
        for n in h: x += np.sin(2*np.pi*f*n*t + n*k*900) / n / np.sqrt(1 + (f*n/cut)**4)
    return x / 3
@lru_cache(None)
def stab(ch, d, cut): return sum(saw(m, d, cut) for m in ch) / len(ch) * np.minimum(1, T(d)/.004) * np.minimum(1, (d-T(d))/.03) * np.exp(-T(d)*(1.2/d))
def clap(g=1): return sum(np.concatenate([np.zeros(int(SR*j)), noise(.16, 900, 7000)*np.exp(-T(.16)*30), np.zeros(int(SR*(.03-j)))]) for j in (0, .011, .022)) * g / 2
def hat(d=.05, k=70): return noise(d, 6500, 14000) * np.exp(-T(d)*k)

# ── 음악. 마디는 2박에서 시작한다(장면이 6, 10, 14…박에 바뀐다). 딸림화음 E에서 버티다가 마침표에서 으뜸화음 A로 앉는다
Fm, D, A, E = (54, 61, 66, 69, 73), (50, 62, 66, 69, 74), (57, 61, 64, 69, 76), (52, 59, 64, 68, 71)
kicks = []
def kick(b, g=1): put(music, b*B, thump(190, 48, .3, 13), .34*g); put(music, b*B, tick(1500, .02), .16*g); kicks.append(b*B)
def groove(b0, ch, lv, beats=4):
    """lv 1: 킥과 베이스, 2: 박수와 하이햇, 3: 코드가 꽉 찬다"""
    for i in range(beats):
        b = b0 + i; kick(b)
        if lv > 1 and i % 2: put(music, b*B, clap(), .36)
        if lv > 1:
            put(music, (b+.5)*B, hat(.09, 38), .24, .2)
            for q in (.25, .75): put(music, (b+q)*B, hat(), .11 * rng.uniform(.8, 1.2), -.3)
        for q, up in ((.5, 0), (.75, 12)) if lv < 3 else ((.25, 0), (.5, 0), (.75, 12)): put(music, (b+q)*B, saw(ch[0]-12+up, B*.24, 700) * np.exp(-T(B*.24)*4), .34)
    for q in (0, .75, 1.5, 2.5, 3.25):
        if q < beats: put(music, (b0+q)*B, stab(ch[1:], .2 if lv < 3 else .3, 1700 if lv < 3 else 3600), .42 if lv < 3 else .52, (-.25, .25)[int(q*4) % 2])
    if lv > 1:
        for i in range(beats*4):
            if (i*5) % 8 in (0, 3, 5, 6): put(music, (b0+i/4)*B, pluck(ch[1 + (i*3) % 4]+12, .5), .11 if lv < 3 else .16, (-.5, .5)[i % 2])
# 0–6 말이 바뀔 때마다 한 방
for i, (b, ch) in enumerate(((0, Fm), (1, D), (2, Fm), (3, D), (4, E), (4.5, E), (5, E), (5.5, E))):
    kick(b); put(music, b*B, stab(tuple(m+(i-4 if i > 4 else 0) for m in ch[1:]), .34 if i < 4 else .2, 3000), .5); put(music, b*B, saw(ch[0]-12, .3, 800)*np.exp(-T(.3)*5), .3)
    if i % 2 or i >= 4: put(music, b*B, clap(), .22)
    if i < 4: put(music, (b+.5)*B, hat(.09, 38), .22); put(music, (b+.75)*B, hat(), .13)
groove(6, D, 2, 3)
groove(14, Fm, 2); groove(18, D, 2); groove(22, A, 2)
for i in range(7): put(music, (10.5+i*.5)*B, saw(45, .16, 500)*np.exp(-T(.16)*9), .2)  # 10–14 공만 튄다
# 26–29.5 쌓이다가 반 박 비운다
for b in np.concatenate([np.arange(26, 28, .5), np.arange(28, 29, .25), np.arange(29, 29.5, .125)]): u = (b-26)/3.5; put(music, b*B, noise(.09, 500+900*u, 7000)*np.exp(-T(.09)*40), .1+.18*u)
for i in range(14): put(music, (26+i*.25)*B, stab(tuple(m + (12 if i > 9 else 0) for m in E[1:]), .12, 900+i*260), .16+.015*i, (-.3, .3)[i % 2])
for b in (26, 27, 28): kick(b, .8)
for b in (30, 40): put(music, b*B, noise(1.6, 4000, 14000)*np.exp(-T(1.6)*2.6), .2)  # 크래시
groove(30, D, 3); groove(34, E, 3, 2); groove(36, Fm, 3); groove(40, A, 3); groove(44, D, 3, 2)
LEAD = [(0, 81), (.75, 78), (1.5, 76), (2, 73), (2.75, 76), (3.5, 78)]
for b0, tr in ((30, 0), (36, 0), (40, -5), (44, 0)):
    for q, m in LEAD:
        if b0 + q < 46: put(music, (b0+q)*B, stab((m+tr, m+tr+12), .26, 5200), .2, .12)
# 46–50 한숨 돌리고, 로고에서 다시 모은다
put(music, 46*B, pad(D, 4.4*B), .08); put(music, 50*B, pad(E, 3.7*B), .08)
for b in (46, 48.5, 50, 51.25): kick(b)
for i in range(14): put(music, (50+i*.25)*B, pluck(E[1 + (i*3) % 4]+12, .5), .1+.008*i, (-.4, .4)[i % 2])
put(music, 53.5*B, pad(A, 3.5*B), .1); put(music, 53.5*B, stab(A[1:], 1.4, 3000), .36); kick(53.5)
for i, m in enumerate((69, 73, 76, 81, 85, 88)): put(music, (53.75+i*.25)*B, mallet(m, 1.5), .15, (-.3, .3)[i % 2])

# ── 효과음: 화면이 적어 둔 박자
HOPS = iter((69, 71, 73, 76, 78, 81, 69, 73, 76, 81, 71, 69)); GULP = iter((64, 66, 68, 69, 71, 73, 76, 78)); COIN = iter((76, 78, 80, 81) * 5); LIGHT = iter((73, 76, 78, 81)); PICK = iter((73, 69, 73, 76, 78, 81, 81))
def play(kind, t, g, pan):
    if kind == "slam": hit(t, "impact-bass-1", .22*g, pan); hit(t, "pop", .75*g, pan, rate=.5)
    elif kind == "slam8": hit(t, "pop", .7*g, pan, rate=.62); put(fx, t + LATE, thump(210, 70, .16, 24), .4*g, pan)
    elif kind == "boom": hit(t, "impact-bass-2", .34*g); put(fx, t + LATE, thump(150, 42, .45, 9), .4*g)
    elif kind == "tiles":
        for i in range(16): put(fx, t + .012 + i*.017, tick(900 + 90*i, .03), .12*g, (-.4, .4)[i % 2])
    elif kind == "flip":
        for i in range(22): put(fx, t + .05 + i*.014, pop(74 + (i*5) % 17, .06), .07*g, np.sin(i)*.6)
    elif kind == "whoosh": sweep_by(t + .12, .42*g, 1.1, pan)
    elif kind == "suck": put(fx, t - .1, whoosh(.5, 400, 7000, .93), .4*g); put(fx, t, np.sin(2*np.pi*np.cumsum(hz(57 + 24*(T(.42)/.42)**2))/SR) * (T(.42)/.42)**2, .1*g)
    elif kind in ("hop", "land"):
        m = next(HOPS) if kind == "hop" else 57
        hit(t, "pop", .8*g, pan, rate=.55 if kind == "land" else .75); put(fx, t + LATE, mallet(m, .8, 1.2), .3*g, pan); put(fx, t + LATE, thump(180, 60, .18, 20), .36*g, pan)
    elif kind == "blip": put(fx, t, pop(81), .3*g)
    elif kind == "tick": hit(t, "click", .4*g, pan, rate=1.25, d=.06)
    elif kind == "pick": m = next(PICK); hit(t, "click", .5*g, pan); put(fx, t + LATE, mallet(m, 1.0), .26*g, pan)
    elif kind == "coin": m = next(COIN) + 12; [put(fx, t + LATE, np.sin(2*np.pi*hz(m)*r*T(.22))*np.exp(-T(.22)*(18+8*r)), .15*g/r, pan) for r in (1, 2.76, 5.4)]; hit(t, "click", .28*g, pan, rate=1.5, d=.05)
    elif kind == "gulp": m = next(GULP); hit(t, "pop", .6*g, pan, rate=.8); put(fx, t + LATE, mallet(m, .6), .26*g, pan)
    elif kind == "riser":
        d = 3.45*B; u = T(d)/d; put(fx, t, noise(d, 700, 9000)[:len(u)] * u**2.5, .3*g); put(fx, t, np.sin(2*np.pi*np.cumsum(hz(52 + 24*u**1.5))/SR) * u**2 * (1 + .5*np.sin(2*np.pi*np.cumsum(4 + 20*u)/SR)), .08*g)
    elif kind == "drop":
        hit(t, "impact-bass-1", .42*g); hit(t, "pop", 1.2*g, rate=.42); put(fx, t + LATE, thump(170, 40, .6, 7), .6*g); put(fx, t + LATE, noise(1.4, 3000, 13000)*np.exp(-T(1.4)*3), .26*g); hit(t + .1, "sparkle", .14, d=1.5)
    elif kind == "stretch": f = hz(57 + 12*(1-np.exp(-T(.25)*16))); put(fx, t, np.sin(2*np.pi*np.cumsum(f)/SR)*np.exp(-T(.25)*12), .3*g, pan); hit(t, "pop", .5*g, pan, rate=.6)
    elif kind == "light": put(fx, t, mallet(next(LIGHT) + 12, 1.1), .16*g, pan); put(fx, t, noise(.18, 3000, 11000)*np.exp(-T(.18)*22), .07*g, pan)
    elif kind == "ring": [put(fx, t, mallet(m, 1.8), .17*g) for m in (64, 71, 76)]
    elif kind == "roof": hit(t, "impact-bass-1", .3*g); hit(t, "pop", 1.2*g, rate=.42); put(fx, t + LATE, thump(150, 42, .45, 9), .5*g); put(fx, t + LATE, noise(.09, 500, 3500)*np.exp(-T(.09)*50), .5*g)
    elif kind == "final": [put(fx, t + LATE, mallet(m, 2.2), .13*g) for m in (57, 69, 76, 81)]; hit(t + .05, "sparkle", .12, d=1.6)
    else: sys.exit(f"모르는 소리: {kind}")
for b, kind, g, pan in sorted(cues["cues"], key=lambda c: c[0]): play(kind, b*B, g, pan)

duck = np.zeros((N, 2))
for t in kicks: put(duck, t, np.ones(int(SR*.03)))
music *= (1 - .55 * np.clip(follow(duck, 95), 0, 1))[:, None]**.9 * (1 - .4 * np.clip(follow(fx, 120) / .7, 0, 1))[:, None]
gate = np.ones(N); a, z = int(29.5*B*SR), int(30*B*SR); gate[a:z] = 0; gate[a-480:a] = np.linspace(1, 0, 480)  # 결론 앞 반 박은 완전히 비운다
finish((music + fx * .8) * gate[:, None], "dot-sound.wav")
