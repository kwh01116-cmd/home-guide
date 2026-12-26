# 릴스 음악: 나일론 기타·피아노·콘트라베이스(녹음된 악기 소리, FluidR3 GM, MIT)로 연주한다.
# 준비: apt install fluidsynth fluid-soundfont-gm ; pip install mido
# 사용: python3 sound.py <out.wav> [도장 시각(초)]
import os, subprocess, sys, tempfile, wave
import mido
import numpy as np
R = 48000; LEN = 17.4; OUT = sys.argv[1]; STAMP = float(sys.argv[2]) if len(sys.argv) > 2 else 13.25
BAR = 14.6 / 5; B = BAR / 4            # 다섯 마디 뒤 로고에서 마지막 화음(약 82BPM)
rng = np.random.default_rng(11)
ev = []                                # (초, 끝, 채널, 음, 세기)
def note(ch, t, d, m, v):              # 손으로 친 것처럼 시각·세기를 조금씩 흔든다
    t = max(0, t + rng.normal(0, .007)); ev.append((t, t + d, ch, m, int(np.clip(v + rng.normal(0, 4), 12, 100))))
GTR, PNO, BASS = 0, 1, 2
CH = [[50,57,61,64,66], [47,54,57,62,64], [43,50,59,62,66], [45,52,59,62,64], [43,50,57,59,66]]
for i, c in enumerate(CH):
    t0 = i * BAR
    for k, s in enumerate([0, 2, 3, 1, 4, 3, 2, 3]):
        if i == 4 and k >= 4: c = [45,52,59,61,64]; s = [0, 2, 3, 4][k - 4]
        swing = .035 if k % 2 else 0
        note(GTR, t0 + k * B / 2 + swing, B * 2.2, c[s], 62 if s == 0 else 50 + (4 if k == 4 else 0))
    note(BASS, t0, B * 2.3, c[0] - (12 if c[0] > 47 else 0), 50)
    if i < 4: note(BASS, t0 + 2.5 * B, B * 1.3, c[0] - (12 if c[0] > 47 else 0) + (7 if c[0] < 45 else 0), 40)
note(BASS, 4 * BAR + 2 * B, B * 1.9, 45, 46)
# 피아노는 말하듯 드문드문
for bar, b, m, d in [(0,0,69,1.5),(0,1.5,74,1),(0,2.5,73,1.6),(1,1,69,1.4),(1,2.5,66,1.6),(2,.5,66,.6),(2,1,69,1.4),(2,2.5,71,1.8),
                     (3,.5,76,1),(3,1.5,74,1.4),(3,3,71,1.2),(4,1,69,1),(4,2,71,1),(4,3,73,1.2)]:
    note(PNO, bar * BAR + b * B, d * B, m, 46)
for k, m in enumerate([38, 50, 57, 62, 64, 66]): note(GTR, 14.6 + k * .045, 2.7, m, 56)
note(BASS, 14.6, 2.6, 38, 46); note(PNO, 14.72, 2.6, 74, 42); note(PNO, 14.78, 2.6, 78, 44)

mf = mido.MidiFile(ticks_per_beat=960); tr = mido.MidiTrack(); mf.tracks.append(tr)
tr.append(mido.MetaMessage("set_tempo", tempo=500000))
for ch, prog, vol, pan in [(GTR, 24, 104, 54), (PNO, 0, 84, 76), (BASS, 32, 66, 64)]:
    tr.append(mido.Message("program_change", channel=ch, program=prog))
    for c, v in [(7, vol), (10, pan), (91, 58), (93, 0)]: tr.append(mido.Message("control_change", channel=ch, control=c, value=v))
msgs = sorted([(a, 1, c, m, v) for a, z, c, m, v in ev] + [(z, 0, c, m, 0) for a, z, c, m, v in ev]); last = 0
for t, on, c, m, v in msgs:
    k = round(t * 1920); tr.append(mido.Message("note_on" if on else "note_off", channel=c, note=m, velocity=v, time=k - last)); last = k
tmp = tempfile.mkdtemp(); mid, dry = os.path.join(tmp, "a.mid"), os.path.join(tmp, "a.wav"); mf.save(mid)
subprocess.run(["fluidsynth", "-ni", "-q", "-g", "0.7", "-r", str(R), "-o", "synth.reverb.room-size=0.55", "-o", "synth.reverb.damp=0.5", "-o", "synth.reverb.level=0.5",
                "-F", dry, "/usr/share/sounds/sf2/FluidR3_GM.sf2", mid], check=True, stdout=subprocess.DEVNULL)
w = wave.open(dry); m = np.frombuffer(w.readframes(w.getnframes()), "<i2").reshape(-1, 2) / 32768; w.close()
N = int(LEN * R); o = np.zeros((N, 2)); o[:min(N, len(m))] = m[:N]
o *= .3 / np.abs(o).max() * 2

# 효과음은 화면을 거드는 만큼만, 둥글고 작게
def soft(x, hz):
    f = np.fft.rfft(x); q = np.fft.rfftfreq(len(x), 1 / R); return np.fft.irfft(f / (1 + (q / hz) ** 4), len(x))
def put(x, t, g): i = int(t * R); o[i:i + len(x)] += (x * g / np.abs(x).max())[:max(0, N - i), None]
def knock(hz, d=.16): t = np.arange(int(d * R)) / R; return np.sin(2 * np.pi * hz * t) * np.exp(-32 * t) * np.minimum(1, t / .003) + .25 * soft(rng.standard_normal(len(t)), 900) * np.exp(-60 * t)
def rustle(d): t = np.arange(int(d * R)) / R; return soft(rng.standard_normal(len(t)), 1800) * np.sin(np.pi * t / d) ** 2
put(knock(95), .32, .16); put(knock(85), 1.25, .15)
for a in (2.4, 3.3):
    for i in range(5): put(knock(420 + 15 * rng.normal(), .06), a + i * .14, .035)
put(knock(300, .08), 4.32, .06)
for i in range(6): put(rustle(.11), 12.0 + i * .12, .03)
put(knock(110), STAMP, .17)
f = int(.9 * R); o[-f:] *= (np.cos(np.linspace(0, np.pi, f)) / 2 + .5)[:, None]
raw = os.path.join(tmp, "b.wav"); w = wave.open(raw, "wb"); w.setnchannels(2); w.setsampwidth(2); w.setframerate(R)
w.writeframes((np.clip(o, -1, 1) * 32767).astype("<i2").tobytes()); w.close()
# 날카로운 고음을 조금 깎고, 순간 최대치만 부드럽게 눌러 크기를 맞춘다
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", raw, "-af", "highpass=f=55,lowshelf=f=180:g=-3,equalizer=f=2200:t=q:w=0.8:g=4,volume=%sdB,alimiter=limit=0.7:attack=8:release=120:level=false" % os.environ.get("GAIN", "5"), "-ar", str(R), OUT], check=True)
