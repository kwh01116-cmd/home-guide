# 찍은 칸(shots/)을 이어 긴 띠로 만든다. 1 css px = 32/13 영상 px
import sys
from PIL import Image
S = __file__.rsplit("/", 1)[0] + "/shots"; O = sys.argv[1]
v = [Image.open(f"{S}/v{i:02d}.png").convert("RGB").crop((0, 0, 960, 992)) for i in range(15)]
def stack(ims):
    o = Image.new("RGB", (960, sum(i.height for i in ims))); y = 0
    for i in ims: o.paste(i, (0, y)); y += i.height
    return o
stack([v[0], v[4]]).save(f"{O}/form0.png")                 # 빈 입력칸 (입력 조건 맨 위부터)
stack(v[5:10]).save(f"{O}/open.png")                        # 다 채운 화면 (맨 위부터, 입력 조건 열림)
stack([v[5]] + v[10:15]).save(f"{O}/list.png")              # 상품별 결과를 연 화면 (맨 위부터)
# 글자를 하나씩 넣는 칸들: (그림, 칸 위치, 높이)
for n, (i, y, h) in dict(d1=(1, 0, 224), d2=(1, 224, 224), d3=(1, 448, 224), d4=(1, 672, 224), d5=(2, 0, 224),
                         c1=(2, 224, 224), c2=(2, 448, 224), c3=(2, 672, 224), c4=(3, 0, 224),
                         s1=(3, 224, 96), s2=(3, 320, 96), s3=(3, 416, 96), s4=(2, 896, 96), chip=(3, 512, 256)).items():
    v[i].crop((0, y, 960, y + h)).save(f"{O}/{n}.png")
# 칸마다 반올림 차이로 1~2px 어긋난다. 바탕 띠의 같은 글자와 맞춰 본 자리를 적어 둔다
import json, numpy as np
L = lambda n: np.asarray(Image.open(f"{O}/{n}.png").convert("L")).astype(int)
base, pos = L("form0"), {}
for n in "d1 d2 d3 d4 d5 c1 c2 c3 c4 s1 s2 s3 s4".split():
    y, a, b, x = (288, 60, 110, 300) if n[0] == "d" else (544, 30, 80, 200) if n[0] == "c" else (64, 0, 20, 260)
    c = L(n)[a:b, 80:x]
    err, dy = min((float(abs(base[y + d + a:y + d + b, 80:x] - c).mean()), d) for d in range(-4, 5)); pos[n] = y + dy
    print(n, pos[n], round(err, 2))
json.dump(pos, open(f"{O}/pos.json", "w"))
