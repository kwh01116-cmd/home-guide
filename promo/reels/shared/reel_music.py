# 우리살집 릴스 음악 도구. 녹음된 악기 소리(FluidR3 GM, MIT)로 악보를 연주하고 효과음을 얹는다.
# 준비: apt-get install -y fluidsynth fluid-soundfont-gm ; pip install mido numpy
# 쓰는 법: from reel_music import Song; s = Song(length=19.0, bpm=92); s.note("guitar", 0, 1.5, 55, 60) ...; s.fx("knock", .3); s.save("sound.wav")
# 박자는 beat 단위(0부터), 효과음은 초 단위다. 실제 곡의 멜로디·진행·반주 패턴은 가져오지 않는다. 분위기만 참고한다.
import os, subprocess, tempfile, wave
import mido
import numpy as np

R = 48000
SF2 = "/usr/share/sounds/sf2/FluidR3_GM.sf2"
# 이름: (채널, GM 악기 번호, 볼륨, 좌우, 울림)
BAND = {"guitar": (0, 24, 100, 50, 55), "piano": (1, 0, 88, 78, 60), "bass": (2, 32, 78, 64, 25), "rhodes": (3, 4, 74, 86, 60),
        "vibes": (4, 11, 80, 44, 75), "strings": (5, 48, 46, 64, 85), "brush": (9, 40, 70, 64, 35)}

class Song:
    def __init__(self, length, bpm, seed=7, swing=.03):
        self.len, self.b, self.ev, self.fxs, self.swing = length, 60 / bpm, [], [], swing
        self.rng = np.random.default_rng(seed)
    def t(self, beat):  # 짝수 번째 8분음표를 살짝 뒤로 밀어 사람이 친 것처럼
        off = self.swing if abs((beat * 2) % 2 - 1) < .01 else 0
        return beat * self.b + off
    def note(self, who, beat, dur, midi, vel):
        t = max(0, self.t(beat) + self.rng.normal(0, .006))
        self.ev.append((t, t + dur * self.b, BAND[who][0], midi, int(np.clip(vel + self.rng.normal(0, 3.5), 8, 118))))
    def chord(self, who, beat, dur, notes, vel, roll=.012):
        for k, m in enumerate(notes): self.note(who, beat + k * roll / self.b, dur, m, vel - k)
    def fx(self, kind, sec, gain=1.0, **kw): self.fxs.append((kind, sec, gain, kw))

    def band(self):
        mf = mido.MidiFile(ticks_per_beat=960); tr = mido.MidiTrack(); mf.tracks.append(tr)
        tr.append(mido.MetaMessage("set_tempo", tempo=500000))
        for ch, prog, vol, pan, rev in BAND.values():
            tr.append(mido.Message("program_change", channel=ch, program=prog))
            for c, v in [(7, vol), (10, pan), (91, rev), (93, 0)]: tr.append(mido.Message("control_change", channel=ch, control=c, value=v))
        msgs = sorted([(a, 1, c, m, v) for a, z, c, m, v in self.ev] + [(z, 0, c, m, 0) for a, z, c, m, v in self.ev]); last = 0
        for t, on, c, m, v in msgs:
            k = round(t * 1920); tr.append(mido.Message("note_on" if on else "note_off", channel=c, note=m, velocity=v, time=k - last)); last = k
        tmp = tempfile.mkdtemp(); mid, dry = os.path.join(tmp, "a.mid"), os.path.join(tmp, "a.wav"); mf.save(mid)
        subprocess.run(["fluidsynth", "-ni", "-q", "-g", "0.6", "-r", str(R), "-o", "synth.reverb.room-size=0.6", "-o", "synth.reverb.damp=0.45",
                        "-o", "synth.reverb.level=0.5", "-F", dry, SF2, mid], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        w = wave.open(dry); x = np.frombuffer(w.readframes(w.getnframes()), "<i2").reshape(-1, 2) / 32768; w.close()
        N = int(self.len * R); o = np.zeros((N, 2)); o[:min(N, len(x))] = x[:N]
        return o * .5 / np.abs(o).max()

    # 효과음: 화면을 거드는 만큼만, 둥글고 작게
    def _soft(self, x, hz):
        f = np.fft.rfft(x); q = np.fft.rfftfreq(len(x), 1 / R); return np.fft.irfft(f / (1 + (q / hz) ** 4), len(x))
    def _make(self, kind, d=None, hz=None):
        n = self.rng.standard_normal
        if kind == "thud":      # 무거운 것이 내려앉는 소리
            d, hz = d or .34, hz or 62; t = np.arange(int(d * R)) / R
            return np.sin(2 * np.pi * (hz * t + 26 * (1 - np.exp(-t * 26)) / 26)) * np.exp(-13 * t) * np.minimum(1, t / .002) + .35 * self._soft(n(len(t)), 700) * np.exp(-45 * t)
        if kind == "knock":     # 나무를 톡
            d, hz = d or .16, hz or 300; t = np.arange(int(d * R)) / R
            return np.sin(2 * np.pi * hz * t) * np.exp(-34 * t) * np.minimum(1, t / .002) + .25 * self._soft(n(len(t)), 1200) * np.exp(-70 * t)
        if kind == "swish":     # 화면이 넘어가는 바람 소리
            d = d or .5; t = np.arange(int(d * R)) / R; x = n(len(t)); lo, hi = self._soft(x, 500), self._soft(x, 2600); k = np.sin(np.pi * t / d)
            return (lo * (1 - k) + hi * k) * k ** 2
        if kind == "bell":      # 결과가 나올 때 작은 종
            d, hz = d or 1.1, hz or 1568; t = np.arange(int(d * R)) / R
            return (np.sin(2 * np.pi * hz * t) + .35 * np.sin(2 * np.pi * hz * 2.756 * t) * np.exp(-9 * t)) * np.exp(-4.2 * t) * np.minimum(1, t / .003)
        raise ValueError(kind)
    LEVEL = {"thud": .30, "knock": .055, "swish": .05, "bell": .035}

    def save(self, out, lufs=-15.0, fade=.9):
        o = self.band(); N = len(o)
        for kind, sec, gain, kw in self.fxs:
            x = self._make(kind, **kw); i = int(sec * R); x = x * self.LEVEL[kind] * gain / np.abs(x).max()
            o[i:i + len(x)] += x[:max(0, N - i), None]
        f = int(fade * R); o[-f:] *= (np.cos(np.linspace(0, np.pi, f)) / 2 + .5)[:, None]
        tmp = tempfile.mkdtemp(); raw = os.path.join(tmp, "b.wav"); w = wave.open(raw, "wb"); w.setnchannels(2); w.setsampwidth(2); w.setframerate(R)
        w.writeframes((np.clip(o, -1, 1) * 32767).astype("<i2").tobytes()); w.close()
        eq = "highpass=f=45,lowshelf=f=170:g=-2,equalizer=f=2400:t=q:w=0.8:g=3"
        log = subprocess.run(["ffmpeg", "-hide_banner", "-i", raw, "-af", eq + ",ebur128", "-f", "null", "-"], capture_output=True, text=True).stderr
        now = float(log[log.rindex("I:"):].split()[1])
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", raw, "-af", f"{eq},volume={lufs - now}dB,alimiter=limit=0.8:attack=6:release=120:level=false", "-ar", str(R), out], check=True)
