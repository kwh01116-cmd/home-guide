# 소개영상 3 "불빛" (30·40대, 49초)

## 만드는 법
```
npm i --no-save animejs@5.1 three@0.188
apt install fluidsynth fluid-soundfont-gm
node promo/light-data.mjs                 # 앱 계산으로 예시 숫자·결론 → out/light.js
node promo/render.mjs light --cues        # 장면에 적힌 시각 → out/light-cues.json
SFX=<효과음 폴더> python3 promo/light_sound.py
node promo/render.mjs light               # out/woorisaljip-light.mp4 와 커버
```

## 10초 릴스
같은 장면을 짧은 이야기로 다시 엮었다. 긴 영상을 자른 것이 아니라 시간표, 글, 음악이 따로다.
```
node promo/render.mjs reel --cues
SFX=<효과음 폴더> python3 promo/light_sound.py reel
node promo/render.mjs reel                # out/woorisaljip-reel.mp4 와 커버
```
| 초 | 화면 | 글 |
|---|---|---|
| 0–2.3 | 퇴근길 전철 | 저렇게 집이 많은데 / 우리 집은 없네 |
| 2.3–5 | 창문 셋 | 또 만기, 곧 입학, 밤마다 시세 |
| 5–7.4 | 아침, 상한 선 | 얼마까지 되는지 알면 / 살 집이 보여요 |
| 7.4–10.5 | 창문 불빛에서 로고 | 우리 상황에 맞는 집, 결론 하나로. |

## 조사에서 나온 정서와 장면
2026년 12월에 찾았다. 기사 본문은 열지 못해서 검색 결과가 보여준 인용으로 확인했다.

| 정서 | 근거 | 장면 |
|---|---|---|
| 한강 다리를 건너며 "저렇게 아파트가 많은데 저 중에 내 집 하나 없네" | [예스24 칼럼](https://ch.yes24.com/Article/Details/38151) | 0–6초 퇴근길 전철 |
| 고민은 "살까"가 아니라 전세 만기, 집주인 실거주 통보에서 시작된다 | [헤럴드경제](https://biz.heraldcorp.com/article/10659932) | 6–9초 문자와 이삿짐 상자 |
| 아이 입학 전에는 한곳에 자리 잡고 싶다 | [얼리어답터뉴스](https://www.eanews.kr/news/909960) | 9–12초 키 눈금과 3월 달력 |
| 욕심보다 비교와 미안함. "친구들 만나고 온 이후로 우울감과 박탈감이…" | [파이낸셜뉴스](https://www.fnnews.com/news/202608211026498778) | 12–15초 말없이 꺼지는 현관 센서등 |
| 밤마다 시세 그래프만 비교하는 랜선 임장 | [월부 후기](https://weolburealty.com/%EC%84%9C%EC%9A%B8-%EC%8B%A0%ED%98%BC%EB%B6%80%EB%B6%80-%EB%82%B4%EC%A7%91%EB%A7%88%EB%A0%A8-%ED%9B%84%EA%B8%B0/) | 15–18초 새벽 1시 26분의 휴대폰 |
| 부부는 둘 다 맞는 말을 한다. 문제는 의견 차이가 아니라 판단 기준이 없는 것 | [파이낸셜뉴스](https://www.fnnews.com/news/202607241016568076) | 18–27초 식탁의 말풍선, "우리한테 없던 건 기준 하나" |
| "지금 안 사면 늦는다"는 말에 지쳤다 | [네이트 뉴스](https://news.nate.com/view/20260215n03408) | 27–38초 아직이면 아직이라고 말한다 |

문자, 말풍선 문구는 조사 내용을 바탕으로 새로 쓴 것이다. 실제 사람의 글을 옮긴 것이 아니다.

## 지킨 것
- 글자는 원래 비율 그대로 쓴다. 늘리거나 누르지 않는다
- "살까 말까"로 열지 않는다. 사라고 재촉하지 않는다
- 숫자와 결론은 앱이 계산한 값이다. 결론 문구와 버튼 문구도 앱 것 그대로고, 화면에 예시라고 적는다
- 도시에서 값이 붙은 네 동은 1억이 4칸 높이다. 상한 6.62억보다 낮은 5.65억 한 동만 불이 켜진다
