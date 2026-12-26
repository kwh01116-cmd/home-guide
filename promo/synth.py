"""소개영상 둘이 같이 쓰는 소리 도구: 악기, 녹음된 효과음 불러오기, 마무리(울림·폰 스피커 보정·음량).
   git clone --depth 1 https://github.com/heygen-com/hyperframes
   SFX=hyperframes/skills/media-use/audio/assets/sfx python3 promo/sound.py
   효과음은 Pixabay 라이선스라 영상에는 쓸 수 있지만 파일만 따로 배포할 수 없어서 저장소에 넣지 않는다."""
import os, pathlib, subprocess, sys, wave
import numpy as np

SR = 48000
OUT = pathlib.Path(__file__).parent / "out"
SFX = pathlib.Path(os.environ.get("SFX", ""))
if not (SFX / "click.mp3").exists(): sys.exit("SFX에 효과음 폴더를 알려주세요. 받는 법은 synth.py 맨 위에 있어요.")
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
def hit(fx, t, name, gain, pan=0.0, **k): put(fx, t + LATE, rec(name, **k), gain, pan)
def sweep_by(fx, t, gain, rate=1.0, pan=0.0):  # 휙 소리는 가장 센 곳을 t에 맞춘다
    x = rec("whoosh", rate, body=True); put(fx, t - np.abs(x).argmax() / SR, x, gain, pan)

def put(bus, t, x, gain=1.0, pan=0.0):
    i = int(t * SR); x = x[: max(0, len(bus) - i)]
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

def follow(x, ms):  # 올라갈 땐 바로, 내려갈 땐 ms에 걸쳐
    step = 48; e = np.abs(x).max(1)[: len(x) // step * step].reshape(-1, step).max(1); k = np.exp(-1 / ms); y = np.empty_like(e); v = 0.
    for i, a in enumerate(e): v = max(a, v * k); y[i] = v
    return np.interp(np.arange(len(x)), np.arange(len(y)) * step, y)
# 음량은 세로 영상 플랫폼 기준 -14 LUFS, 피크는 -1 dBTP 아래로
def loud(x):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-af", "ebur128=peak=true", "-f", "null", "-"], input=x.astype("<f4").tobytes(), capture_output=True).stderr.decode().split("Summary:")[1]
    return float(r.split("I:")[1].split()[0]), float(r.split("Peak:")[1].split()[0])
def finish(mix, name, start=0):
    ir = rng.standard_normal((int(SR*1.1), 2)) * np.exp(-T(1.1)*5.2)[:, None]
    N = len(mix); n = N + len(ir); wet = np.fft.irfft(np.fft.rfft(mix, n, axis=0) * np.fft.rfft(ir, n, axis=0), n, axis=0)[:N]
    mix = mix + wet * (.16 * np.abs(mix).max() / np.abs(wet).max())
    # 폰 스피커는 150Hz 아래를 거의 못 낸다. 저음을 덜고 목소리 대역을 올려서 작은 스피커에서도 박자와 타격이 남게 한다
    f = np.fft.rfftfreq(n, 1/SR); eq = 10 ** ((-9 / (1 + (f/140)**3) + 5 * np.exp(-(np.log2(np.maximum(f, 1)/2600)/1.5)**2)) / 20) / np.sqrt(1 + (35/np.maximum(f, 1))**6)
    mix = np.fft.irfft(np.fft.rfft(mix, n, axis=0) * eq[:, None], n, axis=0)[:N]
    mix = mix[int(SR * start):]  # 영상은 start초에서 시작한다
    mix = np.tanh(mix / np.percentile(np.abs(mix), 99.9) * 1.25)
    mix[:int(SR*.01)] *= np.linspace(0, 1, int(SR*.01))[:, None]; mix[-int(SR*.7):] *= np.linspace(1, 0, int(SR*.7))[:, None] ** 1.5
    lufs, peak = loud(mix)
    mix *= 10 ** (min(-14 - lufs, -1.3 - peak) / 20)
    print("LUFS %.1f, dBTP %.1f" % loud(mix))
    with wave.open(str(OUT / name), "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype("<i2").tobytes())
