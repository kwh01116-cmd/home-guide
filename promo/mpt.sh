#!/bin/bash
# MoneyPrinterTurbo(MIT, github.com/harry0703/MoneyPrinterTurbo)로 만드는 릴스. 무음성 모드 + 자막 + 우리 배경·음악.
# 사용: MPT=<받아서 uv sync 한 폴더> SFX=<효과음 폴더> bash promo/mpt.sh  → promo/out/woorisaljip-mpt.mp4
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); : "${MPT:?MoneyPrinterTurbo 폴더}" "${SFX:?효과음 폴더}"
export NODE_PATH="${NODE_PATH:-$(npm root -g)}" PYTHONDONTWRITEBYTECODE=1
[ -f "$here/out/light.js" ] || node "$here/light-data.mjs"
node "$here/render.mjs" light --cues
node "$here/mpt-bg.cjs"
python3 "$here/light_sound.py" mpt
ffmpeg -y -loglevel error -i "$here/out/mpt-sound.wav" -b:a 320k "$MPT/resource/songs/woorisaljip.mp3"
mkdir -p "$MPT/storage/local_videos"; cp "$here/out/mpt-bg.mp4" "$MPT/storage/local_videos/woorisaljip-bg.mp4"
uv run -q --no-project --with fonttools python -c 'import sys; from fontTools.ttLib import TTFont; f = TTFont(sys.argv[1]); f.flavor = None; f.save(sys.argv[2])' \
  "$here/../node_modules/@kfonts/nanum-square-round/NanumSquareRoundEB.woff" "$MPT/resource/fonts/NanumSquareRoundEB.ttf"
id=$(python3 -c 'import uuid; print(uuid.uuid4())')
# 자막 시각은 글 길이로 정해진다. 글을 바꾸면 mpt-bg.cjs의 SEG도 맞춘다
script='집 보기 전에 상한선부터!
현금 2억5천에 연소득 1억이면,
6억 6천까지가 우리 선이에요.
우리살집에서 확인하세요.'
(cd "$MPT" && .venv/bin/python cli.py --task-id "$id" --video-script "$script" --video-terms home --video-language ko-KR \
  --video-source local --video-materials woorisaljip-bg.mp4 --video-concat-mode sequential --video-clip-duration 20 \
  --video-aspect 9:16 --voice-name no-voice --bgm-type custom --bgm-file woorisaljip.mp3 --bgm-volume 1.0 \
  --subtitle-enabled --font-name NanumSquareRoundEB.ttf --font-size 66 --text-fore-color "#FFFFFF" --stroke-width 0 \
  --subtitle-background-enabled --subtitle-background-color "#165233" --rounded-subtitle-background \
  --subtitle-position custom --custom-position 11 --subtitle-animation pop_spring > "$here/out/mpt.log" 2>&1) || { tail -20 "$here/out/mpt.log"; exit 1; }
cp "$MPT/storage/tasks/$id/final-1.mp4" "$here/out/woorisaljip-mpt.mp4"
echo "$here/out/woorisaljip-mpt.mp4"
