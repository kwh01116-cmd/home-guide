"""소개영상 3(불빛)의 소리. 음악은 여기서 쓴 악보(80BPM, 한 마디 3초)를 fluidsynth의 피아노·현악 녹음 음색으로 연주하고,
   효과음은 light.html이 적어 둔 시각(cue)을 그대로 읽어 놓는다.
   apt install fluidsynth fluid-soundfont-gm   (FluidR3 음색, MIT)
   node promo/render.mjs light --cues && SFX=<효과음 폴더> python3 promo/light_sound.py  → promo/out/light-sound.wav
   릴스(96BPM): render.mjs reel --cues, light_sound.py reel → promo/out/reel-sound.wav
   MoneyPrinterTurbo 판: mpt.sh가 부른다"""
import json, struct, tempfile
from functools import partial
import synth
from synth import *

SF2 = os.environ.get("SF2", "/usr/share/sounds/sf2/FluidR3_GM.sf2")
NAME = sys.argv[1] if sys.argv[1:] in (["reel"], ["mpt"]) else "light"
cues = json.loads((OUT / f"{NAME}-cues.json").read_text())
B = {"reel": .625, "mpt": .8825}.get(NAME, .75); N = int(SR * cues["end"])
music, fx = np.zeros((N, 2)), np.zeros((N, 2))
hit, sweep_by = partial(synth.hit, fx), partial(synth.sweep_by, fx)

def play_midi(program, notes, gain, bank_drum=False, pedal=()):
    """notes: (박, 길이(박), 음, 세기). 악보를 미디로 적어 fluidsynth로 연주한 소리를 music에 더한다"""
    PPQ, ch = 480, 9 if bank_drum else 0
    ev = [(0, bytes([0xC0 | ch, program]))]
    for b, d, m, v in notes: ev += [(round(b*PPQ), bytes([0x90 | ch, m, max(1, min(127, int(v)))])), (round((b+d)*PPQ), bytes([0x80 | ch, m, 0]))]
    for a, z in pedal: ev += [(round(a*PPQ), bytes([0xB0 | ch, 64, 127])), (round(z*PPQ), bytes([0xB0 | ch, 64, 0]))]
    ev.sort(key=lambda e: (e[0], e[1][0] & 0xF0 == 0x90)); body, last = b"\x00\xff\x51\x03" + int(B*1e6).to_bytes(3, "big"), 0
    def var(n):
        out = [n & 127]; n >>= 7
        while n: out.append(n & 127 | 128); n >>= 7
        return bytes(out[::-1])
    for t, e in ev: body += var(t - last) + e; last = t
    body += var(PPQ*4) + b"\xff\x2f\x00"
    with tempfile.TemporaryDirectory() as d:
        mid, wav = pathlib.Path(d) / "a.mid", pathlib.Path(d) / "a.wav"
        mid.write_bytes(b"MThd" + struct.pack(">IHHH", 6, 0, 1, PPQ) + b"MTrk" + struct.pack(">I", len(body)) + body)
        subprocess.run(["fluidsynth", "-ni", "-q", "-g", "0.6", "-r", str(SR), "-O", "float", "-F", wav, SF2, mid], check=True, capture_output=True)
        x = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", wav, "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout, "<f4").reshape(-1, 2).astype(float)
    n = min(N, len(x)); y = np.zeros((N, 2)); y[:n] = x[:n]; music[:] += y * gain
human = lambda v, s=5: v + rng.uniform(-s, s)

# ── 화음(마디마다). 밤은 B단조 언저리, 해가 뜨면 D장조로 앉는다
Bm, G, DF, Em, Gm, As, Fs, D, AC, A = (47, 54, 59, 62, 66), (43, 50, 59, 62, 66), (42, 50, 57, 62, 66), (40, 52, 59, 62, 67), (43, 50, 58, 62, 67), (45, 52, 57, 62, 64), (42, 52, 58, 61, 66), (38, 50, 57, 62, 66), (37, 52, 57, 61, 64), (45, 52, 57, 61, 64)
ARP = (0, 2, 3, 4, 3, 2, 4, 3)

def long_score():
    bars = [(0, Bm, 4), (4, G, 4), (8, DF, 4), (12, Em, 4), (16, G, 2), (18, Gm, 2), (20, As, 4), (24, Bm, 4), (28, Em, 1), (29, Fs, 1)]
    piano, ped = [], []
    for b0, ch, n in bars:
        v = 50 if b0 < 24 else 56
        for i in range(n*2):
            m = ch[ARP[i % 8]] + (12 if i % 8 in (3, 6) else 0); piano.append((b0 + i/2 + rng.uniform(0, .015), .9, m, human(v + (10 if i % 8 == 0 else 0))))
        piano.append((b0, n*.95, ch[0]-12 if ch[0] > 45 else ch[0], human(v-4))); ped.append((b0 + .02, b0 + n - .04))
    # 가락: 밤에는 띄엄띄엄, 아침에는 같은 가락이 높고 밝게 돌아온다
    TUNE = [(0, 1.5, 78), (1.5, .5, 76), (2, 1.8, 74), (4, 1.5, 76), (5.5, .5, 74), (6, 1.8, 71), (8, 1.5, 74), (9.5, .5, 76), (10, 1.8, 78), (12, 1.5, 79), (13.5, .5, 78), (14, 1.8, 74), (16, 1.9, 79), (18, 1.9, 77), (20, 1.5, 76), (21.5, .5, 74), (22, 1.8, 76), (24, 1, 78), (25, 1, 78), (26, 1, 81), (27, 1, 81), (28, .5, 83), (28.5, .5, 83), (29, .5, 85), (29.5, .45, 85)]
    piano += [(b + .02, d, m, human(74 if b < 24 else 74 + (b-24)*4)) for b, d, m in TUNE]
    # 30–36 불이 꺼지고 남은 음들. '기준 하나'에서 낮은 음 하나
    piano += [(30.8, 3, 74, 50), (32, 3, 69, 46), (33.1, .9, 66, 48), (33.8, 2.1, 43, 66), (33.8, 2.1, 50, 60), (33.8, 2.1, 62, 70), (33.8, 2.1, 69, 72), (34.45, 1.5, 74, 62)]; ped += [(30.8, 33.7), (33.75, 35.95)]
    # 36– 아침: 화음을 치고, 가락이 위에서 노래한다
    day = [(36, D, 4), (40, AC, 4), (44, Bm, 4), (48, G, 2), (50, A, 2)]
    for b0, ch, n in day:
        for q, v in ((0, 88), (1, 66), (1.5, 74), (2.5, 78), (3, 66), (3.5, 70)):
            if q < n: piano += [(b0+q, .5, m, human(v)) for m in ch[2:]]
        piano += [(b0, n*.9, ch[0], 84), (b0, n*.9, ch[0]+12, 72)]; ped += [(b0+q+.03, min(b0+n, b0+q+1.95)-.05) for q in range(0, n, 2)]
    SONG = [(36, .75, 78), (36.75, .75, 81), (37.5, .5, 78), (38, 1.5, 86), (39.5, .5, 85), (40, 1.5, 81), (41.5, .5, 78), (42, 2, 76), (44, .75, 78), (44.75, .75, 81), (45.5, .5, 78), (46, 1.5, 86), (47.5, .5, 88), (48, 1, 90), (49, .5, 88), (49.5, .5, 86), (50, 1, 85), (51, .9, 81)]
    piano += [(b, d, m, human(96)) for b, d, m in SONG] + [(b, d, m-12, human(72)) for b, d, m in SONG]
    # 52– 다시 저녁. 처음 가락이 한 번 더, 이번엔 집으로
    for b0, ch in ((52, G), (56, As)):
        for i in range(8 if b0 == 52 else 4): piano.append((b0 + i/2, .9, ch[ARP[i]] + (12 if i in (3, 6) else 0), human(54)))
        piano.append((b0, 3.8, ch[0], 58)); ped.append((b0+.02, b0+(3.95 if b0 == 52 else 1.9)))
    piano += [(52, 1.5, 78, 78), (53.5, .5, 76, 72), (54.1, 1.8, 74, 82), (56, 1, 76, 80), (57, .8, 78, 84)]
    piano += [(57.8, 2, m, 70) for m in (45, 57, 64)] + [(58.75, 1.2, m, 82) for m in (45, 61, 64, 69)] + [(60, 5, m, 88) for m in (38, 50, 57, 62, 66, 69)] + [(60.02, 1, 78, 92), (61, 1, 81, 84), (62, 3.3, 86, 88), (63, 2, 90, 60)]; ped += [(57.8, 58.7), (58.75, 59.9), (60.02, 65.2)]
    play_midi(0, piano, .95, pedal=ped)

    # 현악: 밤에는 멀리서, 아침에는 활짝
    low = [(12, 4, (52, 59, 67), 42), (16, 2, (55, 62, 71), 46), (18, 2, (55, 62, 70), 48), (20, 4, (57, 62, 69), 50), (24, 4, (59, 66, 74), 58), (28, 1, (59, 67, 76), 66), (29, 1, (58, 66, 76), 72)]
    hi = [(36, 4, (62, 69, 78, 86), 84), (40, 4, (61, 69, 76, 85), 82), (44, 4, (59, 66, 74, 86), 86), (48, 2, (62, 67, 74, 83), 88), (50, 2, (61, 69, 76, 85), 90), (52, 4, (62, 66, 71), 52), (56, 1.8, (62, 64, 69), 54), (57.8, 2.2, (61, 64, 69, 76), 66), (60, 4.6, (62, 66, 69, 74), 70)]
    play_midi(48, [(b, d*1.02, m, v) for b, d, ms, v in low for m in ms], .5); play_midi(48, [(b, d*1.02, m, v) for b, d, ms, v in hi for m in ms], .62)
    # 베이스·드럼·기타: 아침에만
    bs = [n for b0, ch, n4 in day for n in [(b0+q, d, ch[0] if ch[0] > 40 else ch[0]+0, v) for q, d, v in ((0, 1.4, 104), (1.5, .45, 88), (2, 1.4, 100), (3.5, .45, 90)) if q < n4]]
    play_midi(33, bs + [(60, 4, 38, 84)], .85)
    play_midi(25, [(b0 + i/4, .3, ch[1 + (i*3) % 4] + 12, human(64 + (14 if i % 4 == 0 else 0))) for b0, ch, n in day for i in range(n*4) if i % 8 not in (1, 6)], .62)
    dr = []
    for b in range(36, 52):
        q = b - 36; dr += [(b, .2, 36, 112)] if q % 2 == 0 else [(b, .2, 38, 104), (b, .2, 39, 60)]
        if q % 4 == 2: dr.append((b + .5, .2, 36, 88))
        dr += [(b + i/4, .1, 42, human(72 if i % 2 == 0 else 44, 6)) for i in range(4)] + ([(b+.5, .2, 46, 58)] if q % 4 == 3 else [])
    dr += [(36, 2, 49, 104), (44, 2, 49, 92), (60, 3, 49, 62)] + [(51 + i/4, .1, 45 - i, 84 + i*8) for i in range(4)]
    play_midi(0, dr, .9, True)
    play_midi(9, [(b, 1, m+12, 70) for b, d, m in SONG if d > .6] + [(60 + i/2, 2, m, 74 - i*5) for i, m in enumerate((86, 90, 93, 98))], .42)
    # 해 뜨기 직전: 모였다가 한순간 비운다
    rise = 1.35; u = T(rise)/rise; put(music, 27 - rise - .06, noise(rise, 500, 9000)[:len(u)] * u**2.4, .16); put(music, 27, noise(2.2, 3500, 14000) * np.exp(-T(2.2)*2.2), .1)

def reel_score():
    """네 마디. 밤의 가락을 한 번 들려주고, 창문 셋에서 치고, 해가 뜨면 드럼이 들어온다"""
    piano, ped, dr = [], [], []
    for b0, ch in ((0, Bm), (2, G)):
        for i in range(4): piano.append((b0 + i/2, .9, ch[ARP[i]] + (12 if i == 3 else 0), human(62 + (8 if i == 0 else 0))))
        piano.append((b0, 1.9, ch[0]-12 if ch[0] > 45 else ch[0], 58)); ped.append((b0+.02, b0+1.95))
    piano += [(.02, 1.2, 78, 88), (1.25, .5, 76, 78), (1.75, 1, 74, 84), (2.75, .5, 76, 80), (3.25, .7, 78, 92)]
    dr += [(b, .2, 36, 70) for b in (0, 1, 2, 3)] + [(b/2, .1, 42, human(46)) for b in range(1, 8)] + [(3 + i/4, .1, 38, 50 + i*16) for i in range(4)]
    for b0, ch, n, top in ((4, Em, 1.5, 79), (5.5, G, 1.5, 81), (7, As, 1, 85)):  # 창문 셋: 3·3·2
        piano += [(b0, n*.8, m, 98) for m in ch] + [(b0, n*.8, top, 104)] + [(b0 + .5 + i/2, .4, ch[2 + i % 3] + 12, human(66)) for i in range(int(n*2) - 1)]; ped.append((b0+.02, b0+n-.08))
        dr += [(b0, .3, 36, 116), (b0, .3, 39, 92), (b0, .3, 49, 58)]
    dr += [(4 + i/4, .1, 42, human(74 if i % 2 == 0 else 48)) for i in range(15)] + [(7.25 + i/4, .1, 38, 76 + i*14) for i in range(2)]
    day = [(8, D, 2), (10, AC, 2)]
    for b0, ch, n in day:
        for q, v in ((0, 96), (.75, 78), (1.5, 86)): piano += [(b0+q, .5, m, human(v)) for m in ch[2:]]
        piano += [(b0, 1.9, ch[0], 90), (b0, 1.9, ch[0]+12, 78)]; ped.append((b0+.03, b0+1.94))
    song = [(8, .75, 78), (8.75, .75, 81), (9.5, .5, 78), (10, 1.25, 86), (11.25, .5, 85), (11.75, .7, 88), (12.5, 1.4, 85), (14, 2.4, 86)]
    piano += [(b, d, m, human(100)) for b, d, m in song] + [(b, d, m-12, human(76)) for b, d, m in song]
    piano += [(12, .5, m, 88) for m in G] + [(12.5, 1.4, m, 92) for m in A] + [(14, 2.7, m, 92) for m in (38, 50, 57, 62, 66, 69)]; ped += [(12.02, 12.45), (12.52, 13.9), (14.02, 16.8)]
    for b in range(8, 12): dr += ([(b, .2, 36, 116)] if b % 2 == 0 else [(b, .2, 38, 106), (b, .2, 39, 64)]) + [(b + i/4, .1, 42, human(74 if i % 2 == 0 else 46)) for i in range(4)]
    dr += [(8, 2, 49, 108), (9.5, .2, 36, 90), (11.5, .2, 36, 92), (12, .2, 36, 100), (12.5, .3, 36, 112), (12.5, 2, 49, 84), (14, 3, 49, 66), (14, .3, 36, 88)]
    play_midi(0, piano, 1.0, pedal=ped)
    play_midi(48, [(b, d*1.02, m, v) for b, d, ms, v in ((4, 1.45, (55, 64, 71, 79), 88), (5.5, 1.45, (59, 62, 71, 81), 92), (7, .95, (57, 64, 73, 85), 98), (8, 2, (62, 69, 78, 86), 92), (10, 2, (61, 69, 76, 85), 92), (12, .5, (62, 67, 74, 83), 90), (12.5, 1.5, (61, 69, 76, 85), 88), (14, 2.4, (62, 66, 69, 74), 76)) for m in ms], .62)
    play_midi(33, [n for b0, ch, n in day for n in ((b0, .7, ch[0], 108), (b0+.75, .4, ch[0], 92), (b0+1.5, .45, ch[0], 98))] + [(4, 1.4, 40, 100), (5.5, 1.4, 43, 100), (7, .9, 45, 104), (12, .45, 43, 100), (12.5, 1.4, 45, 100), (14, 2.4, 38, 92)], .85)
    play_midi(25, [(b0 + i/4, .3, ch[1 + (i*3) % 4] + 12, human(66 + (14 if i % 4 == 0 else 0))) for b0, ch, n in day for i in range(n*4)], .62)
    play_midi(0, dr, .85, True); play_midi(9, [(b, 1, m+12, 72) for b, d, m in song if d > .6] + [(14 + i/4, 2, m, 74 - i*5) for i, m in enumerate((86, 90, 93, 98))], .42)
    put(music, 8*B - .62, noise(.6, 600, 9000) * (T(.6)/.6)**2.2, .16); put(music, 8*B, noise(1.8, 3500, 14000) * np.exp(-T(1.8)*2.4), .1)

long_score() if NAME == "light" else reel_score()

# ── 효과음
def tone(m, d, k, g=1, h=((1, 1), (2.76, .3), (5.4, .12))): return sum(a*np.sin(2*np.pi*hz(m)*r*T(d))*np.exp(-T(d)*k*(1+.5*(r-1))) for r, a in h) * g
NOTE = iter((74, 78, 81, 86) * 4); TALK = iter((62, 57, 64, 59, 66, 61, 67, 62, 69, 64))
def play(kind, t, g, pan):
    if kind == "train":  # 다리를 건너는 전철: 낮은 울림과 이음매 소리
        d = 5.7 if NAME == "light" else 2.3; x = noise(d, 90, 520)[:len(T(d))] * (.75 + .25*np.sin(2*np.pi*.7*T(d))); put(fx, 0, x * np.minimum(1, (d - T(d))/1.1), .17)
        for a in np.arange(.35, d - .7, 1.15):
            for j, w in ((0, 1), (.13, .8), (.42, .5), (.54, .4)): put(fx, a + j, noise(.09, 260, 1500)*np.exp(-T(.09)*52), .2*w, .25*np.sin(a))
    elif kind == "dive": sweep_by(t + .95, .5, .8); put(fx, t, whoosh(1.3, 250, 3800, .8), .3)
    elif kind == "pan": sweep_by(t, .26, 1.15)
    elif kind == "buzz":
        for a in (0, .22): put(fx, t + a, (np.sign(np.sin(2*np.pi*168*T(.15))) * .5 + noise(.15, 150, 900)[:len(T(.15))]*.4) * np.minimum(1, T(.15)/.01) * np.minimum(1, (.15 - T(.15))/.03), .13)
        put(fx, t + .02, tone(86, .5, 9) + np.concatenate([np.zeros(int(SR*.09)), tone(91, .5, 9)])[:len(T(.5))], .11)
    elif kind == "drop": hit(t, "pop", .6*g, pan*.4, rate=.42); put(fx, t + LATE, noise(.11, 180, 1400)*np.exp(-T(.11)*36), .32*g, pan*.4)
    elif kind == "tape": x = noise(.3, 1400, 7500); put(fx, t, x[:len(T(.3))] * (.5 + .5*np.sign(np.sin(2*np.pi*70*T(.3)))) * np.minimum(1, (.3 - T(.3))/.05), .16)
    elif kind == "pencil": d = .24; put(fx, t, noise(d, 2200, 8000)[:len(T(d))] * np.sin(np.pi*T(d)/d) * (.6 + .4*np.sin(2*np.pi*38*T(d))), .13*g, pan)
    elif kind == "hop": hit(t + .38, "pop", .5*g, rate=.6); put(fx, t + .38, thump(170, 70, .14, 26), .22*g)
    elif kind == "sensor": hit(t, "click", .5, rate=.9)
    elif kind == "sensoroff": hit(t, "click", .75, rate=.72); put(fx, t + LATE, thump(130, 60, .2, 18), .2)
    elif kind == "shoe": put(fx, t + .2, noise(.12, 160, 1100)*np.exp(-T(.12)*34), .24*g, pan); hit(t + .2, "pop", .3*g, pan, rate=.38)
    elif kind == "scroll": put(fx, t, whoosh(.3, 900, 5000, .4), .09*g); [hit(t + .06*i, "click", .13*g, rate=1.5, d=.04) for i in range(4)]
    elif kind == "bubble": m = next(TALK); hit(t, "pop", .75*g, pan, rate=.72 if pan < 0 else .86); put(fx, t + LATE, mallet(m, .5, .6), .17*g, pan)
    elif kind == "lampoff": hit(t, "click", 1.0, rate=.62); put(fx, t + LATE, thump(120, 45, .5, 8), .5); put(fx, t + .1, whoosh(.7, 180, 1500, .5), .2)
    elif kind == "word": put(fx, t + LATE, thump(130, 48, .6, 7), .34)
    elif kind == "dot": hit(t, "pop", .5, .35, rate=.8); hit(t + .72, "pop", .9, .2, rate=.5); put(fx, t + .72 + LATE, tone(74, 1.4, 4), .18, .15)
    elif kind == "line": d = .5; f = hz(62 + 12*(T(d)/d)**.6); put(fx, t, np.sin(2*np.pi*np.cumsum(f)/SR) * np.sin(np.pi*T(d)/d), .1); put(fx, t, whoosh(d, 1200, 8000, .8), .2)
    elif kind == "dawn": hit(t, "impact-bass-2", .3); hit(t + .05, "sparkle", .16, d=1.8); put(fx, t, whoosh(1.2, 300, 3000, .3), .16)
    elif kind == "pop": hit(t, "pop", .55*g, pan, rate=.95)
    elif kind == "sweep":
        d = 1.7 if NAME == "light" else .55; put(fx, t, whoosh(d, 700, 7000, .8), .17)
        for i in range(14): put(fx, t + (d - .2)*(i/13)**.8 + .1*(d > 1), mallet((62, 64, 66, 69, 71, 74, 76, 78, 81, 83, 86, 88, 90, 93)[i], .5, .7), .1, -.5 + i/13)
    elif kind == "light": [put(fx, t + LATE + i*.05, tone(m, 1.2, 4), .11, pan) for i, m in enumerate((78, 81, 86))]
    elif kind == "tag": put(fx, t + LATE, mallet(69, .35, .4), .15, pan); hit(t, "click", .25, pan)
    elif kind == "card": sweep_by(t + .05, .24, 1.35); hit(t + .16, "pop", .45, rate=.55)
    elif kind == "dusk": sweep_by(t + .35, .4, .85)
    elif kind == "ours": [put(fx, t + LATE + i*.07, tone(m, 2.4, 2.2), .12) for i, m in enumerate((74, 81, 86, 90))]
    elif kind == "ring": put(fx, t + .1, tone(81, 1.5, 4), .13, -.3); put(fx, t + .22, tone(85, 1.5, 4), .13, .3)
    elif kind == "roof": hit(t, "impact-bass-1", .26); hit(t, "pop", 1.0, rate=.42); put(fx, t + LATE, thump(150, 44, .4, 10), .4)
    elif kind == "final": hit(t, "pop", .5, rate=.9); hit(t + .05, "sparkle", .1, d=1.6)
    else: sys.exit(f"모르는 소리: {kind}")
for t, kind, g, pan in sorted(cues["cues"], key=lambda c: c[0]): play(kind, t, g, pan)

music /= np.percentile(np.abs(music), 99.9) * 1.6
music *= (1 - .3 * np.clip(follow(fx, 140) / .7, 0, 1))[:, None]
if NAME == "light":
    # 밤과 저녁은 폰에서도 들리게 조금 올린다(아침과의 차이는 남긴다)
    music *= np.interp(np.arange(N)/SR, [0, 26.4, 27, 38.6, 39.4, 49], [1.75, 1.75, 1, 1, 1.5, 1.5])[:, None]
    # 불이 꺼지는 순간 음악도 뚝 끊긴다
    gate = np.ones(N); a, z = int(22.5*SR), int(23.0*SR); gate[a:z] = np.maximum(0, 1 - np.arange(z-a)/(SR*.09)); music *= gate[:, None]
else: music *= np.interp(np.arange(N)/SR, [0, 2.3, 2.5], [2.2, 2.2, 1])[:, None]
finish(music + fx * (.85 if NAME == "light" else 1.05), f"{NAME}-sound.wav")
