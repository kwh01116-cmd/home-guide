---
name: moneyprinterturbo
description: "MoneyPrinterTurbo(머니프린터터보)로 세로 숏폼·릴스를 만든다. 머니프린터터보를 써달라고 하거나 그걸로 영상을 만들어 달라고 할 때 사용."
---

# MoneyPrinterTurbo

원본: https://github.com/harry0703/MoneyPrinterTurbo (MIT). 저장소 밖 폴더에 받아서 쓴다.

```
git clone --depth 1 https://github.com/harry0703/MoneyPrinterTurbo <폴더> && cd <폴더> && uv sync --frozen
MPT=<폴더> SFX=<효과음 폴더> bash promo/mpt.sh        # 우리살집 릴스 → promo/out/woorisaljip-mpt.mp4
```
- 먼저 저장소에서 `npm ci && npm i --no-save animejs@5.1 three@0.188`. ffmpeg, fluidsynth, fluid-soundfont-gm도 필요하다.
- 효과음: heygen-com/hyperframes 저장소의 `skills/media-use/audio/assets/sfx`.
- 글을 바꾸면 `cli.py ... --stop-at subtitle`로 자막 시각을 뽑아 `promo/mpt-bg.cjs`의 SEG를 맞춘다.

새 영상을 부탁받으면 이전 영상의 장면을 잘라 쓰지 않고 새로 만든다. 예: `promo/receipt.mjs`(영수증 컨셉).

## Claude 클라우드 세션에서 확인한 것 (2026-12-25)
- 기본 음성(Edge TTS)은 웹소켓이라 세션 프록시를 못 지난다. 네트워크를 열어도 안 된다. `--voice-name no-voice`를 쓴다.
  음성이 필요하면 HTTPS 키 방식 TTS(예: Gemini)를 쓰고, 키는 채팅이 아니라 보안 입력창으로 받는다.
- 스톡 영상(Pexels 등)은 키와 네트워크 허용이 필요하다. `--video-source local`로 직접 만든 영상을 넣는다.
- 위키미디어 검색 API는 공용 주소 제한(429)에 걸릴 수 있다. 여러 번 두드리지 않는다.
- 레포의 `resource/songs`는 README가 유튜브 출처라고 밝히므로 올리는 영상에 쓰지 않는다. 음악은 직접 만든 것을 쓴다.
- 함께 든 Microsoft YaHei·STHeiti 글꼴도 쓰지 않는다. NanumSquareRound를 쓴다.

## 제작 원칙
- 30·40대의 정서를 먼저 조사한다. "살까 말까?"로 갑자기 열지 않는다. 글자를 늘리거나 누르지 않는다.
- 첫 3초에 결론을 먼저 말하고, 첫 장면은 움직임이나 돌발 상황으로 연다. 홍보는 짧고 굵게.
- 숫자는 앱이 계산한 예시만 쓰고 화면에 예시라고 적는다.
- 톤앤매너는 앱을 따른다: 색·글꼴은 `src/brand.css`·`src/styles.css`, 로고는 `src/brand/BrandLogo.tsx`, 말투는 해요체.
