# 전세대출 계산기 릴스 (19초). 쓰는 법: python3 reel.py <띠 폴더> <글꼴 폴더> <저장소> <소리.wav> <나올 파일.mp4>
#   한 장만: ... --still 7.5 out.png   /   커버: ... --cover out.png
import json, math, sys
sys.path.insert(0, __file__.rsplit("/", 2)[0] + "/shared")
import skia
from reel_kit import *
STRIPS, FONTS, REPO, WAV, OUT = sys.argv[1:6]
T = dict(land=.36, d=[3.05, 3.15, 3.25, 3.35, 3.45], c=[3.78, 3.88, 3.98, 4.08], chip=4.35, press=5.40, s2=2.609, s3=6.522, s4=10.435, s4b=13.043, end=15.652, len=19.0)
BROWN = "#7b5a34"
FOLD = 1510                                 # open 띠에서 '입력 조건' 칸이 시작하는 높이

def make_kit():
    k = Kit(FONTS, REPO); k.im = {n: image(f"{STRIPS}/{n}.png") for n in "form0 open list d1 d2 d3 d4 d5 c1 c2 c3 c4 s1 s2 s3 s4 chip".split()}; k.pos = json.load(open(f"{STRIPS}/pos.json")); return k

# ---------- 1. 시소: 같은 3억인데 이자 무게가 다르다 ----------
def seesaw(k, c, t, cover=False):
    PX, PY, ARM, S = 540, 1330, 244, 5.0     # 받침점, 상자까지 거리, 1만원 = 5px
    tau = t - T["land"]; ang = -7.0 if tau < 0 else 7.0 - 14.0 * math.exp(-7.5 * tau) * math.cos(15 * tau) + .45 * math.sin(2.6 * (t - 1.0)) * seg(t, 1.0, 1.4)
    sh = 0 if tau < 0 else 9 * math.exp(-13 * tau) * math.sin(55 * tau)
    P = lambda h, a=1.0: skia.Paint(AntiAlias=True, Color=col(h, a))
    c.save(); c.translate(0, sh)
    c.drawOval(skia.Rect.MakeXYWH(PX - 470, 1556, 940, 34), P(INK, .10))
    # 받침은 우리살집 로고의 지붕과 같은 집 모양
    b = skia.Path(); b.moveTo(PX - 118, 1572); b.lineTo(PX - 118, 1436); b.lineTo(PX, PY + 22); b.lineTo(PX + 118, 1436); b.lineTo(PX + 118, 1572); b.close()
    st = P(SAGE); c.drawPath(b, st); st2 = P(SAGE); st2.setStyle(skia.Paint.kStroke_Style); st2.setStrokeWidth(26); st2.setStrokeJoin(skia.Paint.kRound_Join); c.drawPath(b, st2)
    c.drawRRect(skia.RRect.MakeRectXY(skia.Rect.MakeXYWH(PX - 32, 1484, 64, 100), 14, 14), P(CREAM))
    c.save(); c.translate(PX, PY); c.rotate(-ang)
    c.drawRRect(skia.RRect.MakeRectXY(skia.Rect.MakeXYWH(-472, 0, 944, 34), 17, 17), P(INK))
    def box(x, h, color, head, val, dy=0, turn=0):
        w = 392; c.save(); c.translate(x, dy); c.rotate(turn)
        c.drawRRect(skia.RRect.MakeRectXY(skia.Rect.MakeXYWH(-w / 2, -h, w, h), 40, 40), P(color))
        m = -h / 2
        k.text(c, head, 0, m - 50, 38, PAPER, 700, "c", .92); k.text(c, val, 0, m + 34, 80, PAPER, 800, "c"); k.text(c, "매달 이자", 0, m + 90, 34, PAPER, 700, "c", .82); c.restore()
    # 오른쪽 상자는 반동으로 살짝 튀었다가 앉는다
    hop = 0
    if 0 < tau < .44: x = tau / .44; hop = -4 * 128 * x * (1 - x)
    elif .44 <= tau < .64: x = (tau - .44) / .20; hop = -4 * 20 * x * (1 - x)
    box(ARM, 58 * S, GREEN, "신혼 버팀목이면", "약 58만원", hop)
    if tau >= 0: box(-ARM, 93 * S, BROWN, "은행 평균금리면", "약 93만원")
    c.restore()
    if tau < 0:                              # 떨어지는 동안은 시소와 따로 움직인다
        u = 1 - (t / T["land"]) ** 2; r = math.radians(7); x, y = PX - ARM * math.cos(r), PY - ARM * math.sin(r) - 250 * u
        c.save(); c.translate(x, y); c.rotate(lerp(7, 2, u)); box(0, 93 * S, BROWN, "은행 평균금리면", "약 93만원"); c.restore()
    c.restore()

def s1(k, c, t, cover=False):
    c.drawColor(col(CREAM)); seesaw(k, c, t)
    k.caption(c, t, 0, 2.75, ["같은 3억 전세인데", "매달 35만원 차이 나요"], "예시 · 경기 3억 전세, 신혼, 부부 연소득 6,000만 · 조건 따라 달라요", INK, still=True, mark=(1, "35만원", 1.05))

# ---------- 앱 화면 ----------
def field_line(c, t, a, b, y):
    """입력칸을 누르면 앱처럼 초록 밑줄이 왼쪽부터 찬다"""
    if not a <= t < b: return
    c.drawRRect(skia.RRect.MakeRectXY(skia.Rect.MakeXYWH(91, y, 778 * out4(seg(t, a, a + .26)), 5), 2.5, 2.5), skia.Paint(AntiAlias=True, Color=col("#175c3a")))
def caret(c, t, a, b, x, y):
    if a <= t < b: c.drawRect(skia.Rect.MakeXYWH(x, y, 4, 42), skia.Paint(AntiAlias=True, Color=col("#175c3a")))

PAD = 30                                    # 화면 상자 위쪽 여백
def form(k, c, t):
    c.translate(0, PAD)
    im = k.im; dig = [100, 118, 141, 164, 198, 221]
    if t < T["chip"]:
        k.strip(c, im["form0"], 0)
        n = sum(t >= x for x in T["d"]); m = sum(t >= x for x in T["c"])
        if n: k.strip(c, im[f"d{n}"], k.pos[f"d{n}"])
        if m: k.strip(c, im[f"c{m}"], k.pos[f"c{m}"]); k.strip(c, im[f"s{m}"], k.pos[f"s{m}"])
        field_line(c, t, 2.98, 3.68, 514); caret(c, t, 2.98, 3.68, dig[n] if n else 92, 444)
        field_line(c, t, 3.68, 4.30, 731); caret(c, t, 3.68, 4.30, dig[m] if m else 92, 662)
        k.tap(c, t, 2.98, 250, 465); k.tap(c, t, 3.68, 250, 682); k.tap(c, t, T["chip"], 379, 975); return
    y = lerp(FOLD, 3640, io(seg(t, 4.62, 5.24))); y = lerp(y, 0, io(seg(t, 5.60, 6.34)))
    k.strip(c, im["open"], -y); c.save(); c.translate(0, -y)
    p = cl(1 - abs(t - T["press"] - .03) / .13)
    if p: c.drawRRect(skia.RRect.MakeRectXY(skia.Rect.MakeXYWH(91, 4101, 778, 118), 34, 34), skia.Paint(AntiAlias=True, Color=col("#000000", .22 * p)))
    k.tap(c, t, T["chip"], 379, FOLD + 975); k.tap(c, t, T["press"], 480, 4160); c.restore()

def ring(c, t, t0, r, rad):
    q = seg(t, t0, t0 + .75)
    if not 0 < q < 1: return
    g = 26 * out3(q); p = skia.Paint(AntiAlias=True, Color=col(SAGE, .95 * (1 - q)), Style=skia.Paint.kStroke_Style, StrokeWidth=10)
    c.drawRRect(skia.RRect.MakeRectXY(skia.Rect.MakeXYWH(r[0] - g, r[1] - g, r[2] + 2 * g, r[3] + 2 * g), rad + g, rad + g), p)

def product(k, c, t):
    c.translate(0, PAD); y = 0
    for a, b, to in [(10.25, 10.95, 2150), (11.45, 12.20, 4058), (13.02, 13.55, 4632)]: y = lerp(y, to, io(seg(t, a, b)))
    k.strip(c, k.im["list"], -y); c.save(); c.translate(0, -y)
    hl = lambda x, yy, w, t0, h=26, d=0: k.marker(c, x, yy, w, h, seg(t, t0 + d, t0 + d + .35), over=True)
    ring(c, t, 6.30, (50, 156, 860, 1322), 46)
    hl(84, 480, 408, 7.05, 36); hl(692, 942, 182, 7.75)
    hl(692, 2794, 182, 11.0); hl(692, 4729, 182, 12.25)
    hl(264, 5206, 446, 13.95); ring(c, t, 13.55, (766, 5103, 103, 59), 30); c.restore()

def draw(k, c, t):
    if t < 2.80: s1(k, c, t); k.wipe(c, t, 2.16, 784, 1190, GREEN, .48)
    else: c.drawColor(col(GREEN))
    k.caption(c, t, T["s2"], T["s3"], ["보증금이랑", "내 상황을 넣으면"], "예시 · 현금 8,000만, 부부 연소득 6,000만 · 조건 따라 달라요")
    k.caption(c, t, T["s3"], 10.75, ["내 조건에 맞는 대출이", "바로 나와요"], "예시 · 신혼부부 전용 버팀목 연 2.90% · 심사에 따라 달라요")
    k.wipe(c, t, 10.12, 540, 760, SAND, .50)
    bank = "예시 · 은행은 한국은행 10월 평균 연 4.63% · 조건 따라 달라요"
    k.caption(c, t, T["s4"], T["s4b"], ["정책대출부터 은행까지", "한 번에 비교해요"], bank, INK)
    k.caption(c, t, T["s4b"], T["end"] + .3, ["안 되는 상품은", "이유까지 알려줘요"], bank.replace("은행은 한국은행 10월 평균 연 4.63%", "자녀가 없는 신혼부부"), INK)
    if 2.58 <= t < 15.9:
        dy = 1420 * (1 - out4(seg(t, 2.58, 3.02)))
        z = 1 + .055 * io(seg(t, 6.5, 9.6)) * (1 - io(seg(t, 9.8, 10.25))) if t > 6.5 else 1.0
        if t > 13.5: z = 1 + .055 * io(seg(t, 13.50, 14.15))
        k.stage(c, (lambda c: form(k, c, t)) if t < 6.34 else (lambda c: product(k, c, t)), dy, z, 600)
    k.wipe(c, t, 15.22, 540, 1150, CREAM, .48)
    k.end(c, t, 15.60)

FAST = [(0, 1.15), (2.16, 3.05), (4.62, 5.25), (5.6, 6.36), (10.1, 10.97), (11.45, 12.22), (13.02, 13.56), (15.2, 16.1)]
def cover(k, c, t):
    """프로필 격자(3:4)로 잘려도 제목과 시소가 다 보이게 아래로 내려 그린다"""
    c.drawColor(col(CREAM)); k.logo(c, 72, 118, 250); c.save(); c.translate(0, 76); seesaw(k, c, 2.0)
    k.caption(c, 2.0, 0, 9, ["같은 3억 전세인데", "매달 35만원 차이 나요"], "예시 · 경기 3억 전세, 신혼, 부부 연소득 6,000만 · 조건 따라 달라요", INK, still=True, mark=(1, "35만원", 1.05)); c.restore()

if __name__ == "__main__":
    from PIL import Image
    if "--cover" in sys.argv: Image.fromarray(frame(cover, make_kit(), 0)).save(sys.argv[sys.argv.index("--cover") + 1])
    elif "--still" in sys.argv:
        i = sys.argv.index("--still"); kk = make_kit()
        for s in sys.argv[i + 1].split(","): Image.fromarray(frame(draw, kk, float(s), 14 if any(a <= float(s) < b for a, b in FAST) else 1)).save(sys.argv[i + 2] % float(s))
    else: render(draw, make_kit, T["len"], OUT, WAV, FAST, sub=14)
