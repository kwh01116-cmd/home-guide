"""영수증 릴스의 소리: 차분한 마림바 가락 + 프린터·도장 소리. 외부 음원 없음. 사용: python3 receipt_sound.py events.json out.wav"""
import json, sys, wave
import numpy as np
SR = 48000; ev = json.load(open(sys.argv[1])); N = int(SR * ev["dur"]); mix = np.zeros(N); rng = np.random.default_rng(7)
T = lambda d: np.arange(int(SR * d)) / SR
def put(t, x, g=1.0):
    i = int(SR * t); j = min(N, i + len(x))
    if 0 <= i < N: mix[i:j] += x[:j - i] * g
noise = lambda d: rng.standard_normal(int(SR * d))
hp = lambda x: np.concatenate(([0], np.diff(x)))
kick = np.sin(2*np.pi*np.cumsum(45 + 110*np.exp(-T(.22)*28))/SR) * np.exp(-T(.22)*13)
clap = hp(noise(.16)) * np.exp(-T(.16)*30) * .35
hat = hp(hp(noise(.05))) * np.exp(-T(.05)*90) * .12
def tone(m, d, dec, sq=False):
    f = 440 * 2**((m - 69)/12); x = np.sin(2*np.pi*f*T(d))
    if sq: x = np.tanh(3*x) * .7 + .3*np.sin(4*np.pi*f*T(d))
    return x * np.exp(-T(d)*dec) * np.minimum(1, T(d)*300)
B = 60 / 100; roots = [33, 33, 29, 31]; arp = [0, 7, 12, 15, 12, 7, 10, 7]
for n in range(int(ev["dur"] / B) + 1):
    t = n * B; r = roots[(n // 4) % 4]; last = t >= ev["stamp"] - .05
    if last: break
    put(t, kick, .45)
    if n % 2: put(t, clap, .3)
    for k in range(2): put(t + k*B/2, hat, .5); put(t + k*B/2, tone(r + (12 if k else 0), .34, 7), .3)
    for k in range(2): put(t + k*B/2, tone(r + 36 + arp[(2*n + k) % 8], .55, 7) + .25*tone(r + 48 + arp[(2*n + k) % 8], .55, 16), .17)
for t in ev["print"] + [0.0]:  # 도트 프린터: 짧은 잡음 펄스
    x = hp(noise(.24)) * (np.sin(2*np.pi*55*T(.24)) > .2) * np.minimum(1, (.24 - T(.24))*40); put(t, x, .09)
for t in ev["thud"]: put(t, kick, 1.1); put(t, tone(81, .5, 8), .22); put(t, tone(88, .5, 8), .16)
t = ev["stamp"] + .14
put(t, kick, 1.1); put(t, noise(.12) * np.exp(-T(.12)*35), .45)
for m in (57, 64, 69, 72, 76): put(t + .03, tone(m, 1.8, 2.2), .17)
mix = np.tanh(mix * .8); mix /= np.abs(mix).max() / .9
with wave.open(sys.argv[2], "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype(np.int16).tobytes())
