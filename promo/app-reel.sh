#!/bin/bash
# 기능 소개 릴스: 실제 앱을 찍고 HyperFrames로 엮는다.
# 사용: APP=<띄운 앱 주소> HF=<hyperframes를 설치한 폴더> WORK=<빈 작업 폴더> bash promo/app-reel.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); export NODE_PATH=$(npm root -g)
A="$WORK/assets"; mkdir -p "$A" "$here/out"
[ -f "$A/receipt.mp4" ] || OUT="$A" node "$here/app-capture.mjs"
cp "$here"/../node_modules/@kfonts/nanum-square-round/NanumSquareRound{B,EB}.woff2 "$HF/node_modules/gsap/dist/gsap.min.js" "$A/"
# 결론 카드만 오려 첫 장면에 쓴다 (앱 좌표 x20 y96, 3배)
ffmpeg -v error -y -ss 5.5 -i "$A/input.mp4" -frames:v 1 -vf crop=1050:735:60:288 "$A/hero-buy.png"
ffmpeg -v error -y -ss 3 -i "$A/yet.mp4" -frames:v 1 -vf crop=1050:640:60:288 "$A/hero-yet.png"
python3 "$here/app-reel/sound.py" "$A/sound.wav" ${STAMP:-13.25}
node -e '
const fs=require("fs"),[,h,w]=process.argv,src=fs.readFileSync(h+"/../src/brand/BrandLogo.tsx","utf8"),g=k=>src.match(new RegExp(`const ${k} = "([^"]+)"`))[1];
const logo=`<path d="${g("ROOF")}" fill="none" stroke="#f3ecdd" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/><path fill="#f3ecdd" d="${g("RING_LEFT")}"/><path fill="#a9cdb3" d="${g("RING_RIGHT")}"/><path fill="#f3ecdd" transform="translate(109.85 62.91) scale(0.04203)" d="${g("WORDMARK")}"/>`;
fs.writeFileSync(w+"/index.html",fs.readFileSync(h+"/app-reel/index.html","utf8").replace("<!--LOGO-->",logo));' "$here" "$WORK"
[ "${1:-}" = prep ] && exit
cd "$WORK" && "$HF/node_modules/.bin/hyperframes" render -f 30 -q delivery --video-frame-format png -o "$here/out/woorisaljip-app.mp4"
