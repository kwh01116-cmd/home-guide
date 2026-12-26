# 우리살집 릴스 화면 도구. 앱을 찍은 큰 그림(띠)과 글자를 skia로 그려 1080x1920 30fps로 엮는다. 브라우저가 필요 없다.
# 준비: pip install skia-python numpy pillow fonttools brotli ; 글꼴은 npm 패키지 @kfonts/nanum-square-round의 woff2를 ttf로 풀어 쓴다(fonts())
# 쓰는 법: draw(k, c, t)를 만들어 render(draw, 초, "out.mp4", "sound.wav", fast=[(시작, 끝), ...])에 넘긴다.
import math, os, re, subprocess
import numpy as np
import skia
W, H, FPS = 1080, 1920, 30
CREAM, GREEN, SAND, INK, PAPER, MUTED, SAGE, AMBER = "#f6f1e7", "#14532d", "#e3d8c3", "#1c1a16", "#fdfaf3", "#5c5546", "#6f9f7d", "#f0b45c"
CORAL = "#b83a1f"
SX, SY, SW, SR = 60, 570, 960, 56           # 앱 화면이 놓이는 자리(왼쪽, 위, 너비, 모서리)
K = SW / 390                                # 앱 1px = 영상 K px
CUBIC = skia.SamplingOptions(skia.CubicResampler.Mitchell())
NEAR = skia.SamplingOptions(skia.FilterMode.kNearest)

# ---------- 움직임 ----------
def cl(x): return min(1.0, max(0.0, x))
def seg(t, a, b): return cl((t - a) / (b - a))
def out3(x): return 1 - (1 - x) ** 3
def out4(x): return 1 - (1 - x) ** 4
def in2(x): return x * x
def io(x): return x * x * x * (x * (6 * x - 15) + 10)
def back(x, s=1.4): return 1 + (s + 1) * (x - 1) ** 3 + s * (x - 1) ** 2
def lerp(a, b, x): return a + (b - a) * x
def col(h, a=1.0):
    h = h.lstrip("#"); return skia.Color(int(h[:2], 16), int(h[2:4], 16), int(h[4:6], 16), int(round(255 * cl(a))))

def fonts(repo, out):
    from fontTools.ttLib import TTFont
    os.makedirs(out, exist_ok=True)
    for w in "B", "EB":
        p = f"{out}/NSR{w}.ttf"
        if not os.path.exists(p):
            f = TTFont(f"{repo}/node_modules/@kfonts/nanum-square-round/NanumSquareRound{w}.woff2"); f.flavor = None; f.save(p)

class Kit:
    def __init__(self, fontdir, repo):
        self.face = {700: skia.Typeface.MakeFromFile(f"{fontdir}/NSRB.ttf"), 800: skia.Typeface.MakeFromFile(f"{fontdir}/NSREB.ttf")}
        src = open(f"{repo}/src/brand/BrandLogo.tsx", encoding="utf8").read()
        self.logo_d = {k: re.search(rf'const {k} = "([^"]+)"', src).group(1) for k in ("ROOF", "RING_LEFT", "RING_RIGHT", "WORDMARK")}
        self.path = {k: svgpath(d) for k, d in self.logo_d.items()}
    def font(self, size, w=800):
        f = skia.Font(self.face[w], size); f.setEdging(skia.Font.Edging.kAntiAlias); f.setSubpixel(True); f.setHinting(skia.FontHinting.kNone); return f
    def width(self, s, size, w=800, ls=-.02):
        f = self.font(size, w); return sum(f.getWidths(f.textToGlyphs(s))) + ls * size * (len(s) - 1)
    def text(self, c, s, x, y, size, color=INK, w=800, align="l", a=1.0, ls=-.02):
        """y는 글자 밑줄(baseline)"""
        f = self.font(size, w); g = f.textToGlyphs(s); ws = f.getWidths(g); xs, p = [], 0
        for v in ws: xs.append(p); p += v + ls * size
        total = p - ls * size
        x0 = x if align == "l" else x - total if align == "r" else x - total / 2
        blob = skia.TextBlob.MakeFromPosTextH(s, [x0 + v for v in xs], 0, f)
        c.drawTextBlob(blob, 0, y, skia.Paint(AntiAlias=True, Color=col(color, a)))
        return x0, total
    # 두 줄 자막: 줄마다 아래에서 밀려 올라온다. t0에 시작, t1에 사라짐
    def caption(self, c, t, t0, t1, lines, note, color=PAPER, x=70, y=235, size=98, still=False, mark=None):
        if t < t0 or t >= t1: return
        for i, s in enumerate(lines):
            k = 1 if still else out4(seg(t, t0 + i * .07, t0 + i * .07 + .42)); top = y + i * size * 1.24
            c.save(); c.clipRect(skia.Rect.MakeXYWH(0, top - 4, W, size * 1.24)); base = top + size * .93 + (1 - k) * size * 1.25
            if mark and mark[0] == i:
                self.marker(c, x + self.width(s[:s.index(mark[1])], size) - 6, base - size * .30, self.width(mark[1], size) + 12, size * .36, seg(t, mark[2], mark[2] + .35))
            self.text(c, s, x, base, size, color); c.restore()
        self.text(c, note, x + 2, y + len(lines) * size * 1.24 + 46, 32, color, 700, a=.82 * (1 if still else seg(t, t0 + .25, t0 + .55)), ls=-.01)
    def marker(self, c, x, y, w, h, k, color=AMBER, a=.95, over=False):
        """형광펜. over=True면 앱 화면 위에 겹쳐 칠해 글자가 비친다"""
        if k <= 0: return
        p = skia.Paint(AntiAlias=True, Color=col(color, a))
        if over: p.setBlendMode(skia.BlendMode.kMultiply)
        c.drawRRect(skia.RRect.MakeRectXY(skia.Rect.MakeXYWH(x, y, w * out3(k), h), 7, 7), p)
    # 원이 퍼지며 바탕이 바뀐다
    def wipe(self, c, t, t0, x, y, color, d=.55):
        k = seg(t, t0, t0 + d)
        if k <= 0: return
        if k >= 1: c.drawColor(col(color)); return
        c.drawCircle(x, y, 2250 * in2(k), skia.Paint(AntiAlias=True, Color=col(color)))
    # 앱 화면 상자. draw(c)는 상자 왼쪽 위가 (0,0)인 960px 너비에 그린다. dy는 등장·퇴장 때 아래로 밀리는 px
    def stage(self, c, draw, dy=0, zoom=1.0, fy=600):
        r = skia.RRect.MakeRectXY(skia.Rect.MakeXYWH(SX, SY + dy, SW, 1450), SR, SR)
        c.drawRRect(r, skia.Paint(AntiAlias=True, Color=col(CREAM), ImageFilter=skia.ImageFilters.DropShadow(0, 24, 35, 35, col("#04180c", .38))))
        c.save(); c.clipRRect(r, True); c.translate(SX, SY + dy)
        if zoom != 1: c.translate(SW / 2, fy); c.scale(zoom, zoom); c.translate(-SW / 2, -fy)
        draw(c); c.restore()
    def strip(self, c, img, y, mult=False):
        """띠 그림을 y(px)에 놓는다. 확대하지 않을 때는 픽셀에 딱 맞춘다"""
        m = c.getTotalMatrix(); one = abs(m.getScaleX() - 1) < 1e-6
        p = skia.Paint()
        if mult: p.setBlendMode(skia.BlendMode.kMultiply)
        c.drawImage(img, 0, round(y) if one else y, NEAR if one else CUBIC, p)
    # 손가락 자국: t0에 눌린다
    def tap(self, c, t, t0, x, y):
        k = seg(t, t0 - .2, t0 + .28)
        if not 0 < k < 1: return
        s, a = (lerp(1.5, .8, k / .45), k / .45) if k < .45 else (lerp(.8, 1.7, (k - .45) / .55), 1 - (k - .45) / .55)
        c.drawCircle(x, y, 74 * s, skia.Paint(AntiAlias=True, Color=col(AMBER, .75 * a)))
    def logo(self, c, x, y, w, a=1.0, main=GREEN, accent=SAGE):
        """x,y = 왼쪽 위, 너비 w. 원본 상자는 245.74 x 64"""
        s = w / 245.74; c.save(); c.translate(x, y); c.scale(s, s); c.translate(-8, -14)
        fill = lambda h: skia.Paint(AntiAlias=True, Color=col(h, a))
        st = skia.Paint(AntiAlias=True, Color=col(main, a), Style=skia.Paint.kStroke_Style, StrokeWidth=12, StrokeCap=skia.Paint.kRound_Cap, StrokeJoin=skia.Paint.kRound_Join)
        c.drawPath(self.path["ROOF"], st); c.drawPath(self.path["RING_LEFT"], fill(main)); c.drawPath(self.path["RING_RIGHT"], fill(accent))
        c.translate(109.85, 62.91); c.scale(.04203, .04203); c.drawPath(self.path["WORDMARK"], fill(main)); c.restore()
    # 마지막 카드: 시리즈가 같은 모양으로 끝나게 둔다
    def end(self, c, t, t0, line="둘이 같이 보는 내 집 가이드"):
        k = seg(t, t0, t0 + .5)
        if k <= 0: return
        s = lerp(.8, 1, back(k, 1.6)); w = 680
        c.save(); c.translate(W / 2, 780); c.scale(s, s); self.logo(c, -w / 2, -88, w, cl(k * 1.6)); c.restore()
        for i, (txt, y, size, ww, color) in enumerate([(line, 970, 52, 800, INK), ("로그인 없이, 프로필 링크에서", 1052, 38, 700, MUTED), ("결과는 개인 상황·지역·대출 조건에 따라 달라요", 1126, 30, 700, MUTED)]):
            q = seg(t, t0 + .15 + i * .1, t0 + .55 + i * .1); self.text(c, txt, W / 2, y + 30 * (1 - out3(q)), size, color, ww, "c", q, ls=-.01)

def svgpath(d):
    from fontTools.svgLib.path import parse_path
    q = skia.Path()
    class Pen:
        def moveTo(self, a): q.moveTo(*a)
        def lineTo(self, a): q.lineTo(*a)
        def curveTo(self, a, b, e): q.cubicTo(*a, *b, *e)
        def qCurveTo(self, a, b): q.quadTo(*a, *b)
        def closePath(self): q.close()
        def endPath(self): pass
    parse_path(d, Pen()); return q

def image(path): return skia.Image.fromarray(np.asarray(__import__("PIL.Image", fromlist=["Image"]).open(path).convert("RGBA")).copy(), colorType=skia.kRGBA_8888_ColorType)

def frame(draw, kit, t, sub=1):
    acc = None
    for j in range(sub):
        s = skia.Surface(W, H); draw(kit, s.getCanvas(), t + (j / sub) * .6 / FPS)
        a = s.toarray(colorType=skia.kRGBA_8888_ColorType)[..., :3]
        acc = a.astype(np.uint16) if acc is None else acc + a
    return (acc // sub).astype(np.uint8)

def render(draw, make_kit, sec, out, wav=None, fast=(), sub=6, jobs=4, crf=15):
    """fast = 움직임이 빨라 잔상을 섞을 구간들"""
    from multiprocessing import Process
    n = round(sec * FPS); parts = [(i * n // jobs, (i + 1) * n // jobs) for i in range(jobs)]; tmp = out + ".part%d.mkv"
    def work(i, a, b):
        kit = make_kit()
        ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-c:v", "libx264rgb", "-crf", "0", "-preset", "ultrafast", "-threads", "1", tmp % i], stdin=subprocess.PIPE)
        for f in range(a, b):
            t = f / FPS; ff.stdin.write(frame(draw, kit, t, sub if any(x <= t < y for x, y in fast) else 1).tobytes())
        ff.stdin.close(); ff.wait()
    ps = [Process(target=work, args=(i, a, b)) for i, (a, b) in enumerate(parts)]
    [p.start() for p in ps]; [p.join() for p in ps]
    assert all(p.exitcode == 0 for p in ps), "그리기 실패"
    lst = out + ".txt"; open(lst, "w").write("".join(f"file '{os.path.abspath(tmp % i)}'\n" for i in range(jobs)))
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lst] + (["-i", wav] if wav else [])
    cmd += ["-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-crf", str(crf), "-preset", "slow", "-profile:v", "high", "-level", "4.1", "-g", "30",
            "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"]
    if wav: cmd += ["-c:a", "aac", "-b:a", "256k", "-ar", "48000"]
    subprocess.run(cmd + ["-t", str(sec), "-movflags", "+faststart", out], check=True)
    for i in range(jobs): os.remove(tmp % i)
    os.remove(lst)
