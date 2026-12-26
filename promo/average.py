"""render.mjs가 띄우는 도우미: 한 프레임을 나눠 찍은 PNG 여러 장을 받아 평균 낸 원본 화소를 내보낸다.
   입력은 [장수 1바이트][길이 4바이트][PNG]... 의 반복, 출력은 rgb24."""
import io, struct, sys
import numpy as np
from PIL import Image
src, dst = sys.stdin.buffer, sys.stdout.buffer
while n := src.read(1):
    total = None
    for _ in range(n[0]):
        a = np.asarray(Image.open(io.BytesIO(src.read(struct.unpack("<I", src.read(4))[0]))).convert("RGB"))
        total = a.astype(np.uint16) if total is None else np.add(total, a, out=total)
    dst.write((((total + n[0] // 2) // n[0]).astype(np.uint8) if n[0] > 1 else a).tobytes())
