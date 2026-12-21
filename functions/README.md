# home-guide API (Pages Functions + D1 + 세션 인증)

Cloudflare Pages Functions. 정적 자산은 `dist/`, `/api/*`는 `functions/api/[[path]].ts`가
받아 `functions/_lib/api.ts` 코어 핸들러로 넘긴다. 구 `worker/` API(인증 없음)는
이 구성으로 대체되며 더 이상 배포되지 않는다.

- 응답은 JSON, 오류는 `{ "ok": false, "error": { "code": "...", "message": "..." } }`.
- 인증은 세션 쿠키(`hg_session`, HttpOnly·Secure·SameSite=Lax·30일)다.
  같은 출처 `fetch`는 쿠키가 자동 전송된다. CORS는 열지 않는다.
- D1 바인딩(`DB`)이 없으면 인증·상태 API가 `503 DB_NOT_BOUND`를 반환한다.
  저장된 척하거나 시드로 폴백하지 않는다. 프론트는 503/401에서
  로컬(localStorage) 모드로 동작하면 된다.
  실거래 조회(`POST /api/trades`)는 예외로, DB 없이도 동작한다(캐시만 생략).

## 엔드포인트

### `POST /api/auth/signup`

```bash
curl -X POST "$BASE/api/auth/signup" -H 'Content-Type: application/json' \
  -d '{"email":"kim@example.com","password":"8자 이상 비밀번호"}'
# 201 { "ok": true, "user": { "id": "...", "email": "kim@example.com", "createdAt": "..." } }
#     + Set-Cookie: hg_session=... (가입 즉시 로그인)
# 400 VALIDATION_ERROR (이메일 형식 / 비밀번호 8~128자)
# 409 EMAIL_TAKEN (이미 가입된 이메일)
```

### `POST /api/auth/login`

```bash
curl -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d '{"email":"kim@example.com","password":"..."}'
# 200 { "ok": true, "user": { ... } } + Set-Cookie
# 401 INVALID_CREDENTIALS — 계정 없음/비밀번호 틀림을 구분하지 않는다.
```

### `POST /api/auth/logout`

세션 행을 지우고 쿠키를 만료시킨다. 로그인 상태가 아니어도 `200` (멱등).

### `GET /api/auth/me`

```json
{ "ok": true, "user": { "id": "...", "email": "kim@example.com", "createdAt": "..." } }
```

미로그인/만료 세션은 `401 UNAUTHORIZED`.

### `GET /api/state` (로그인 필수)

사용자별 앱 상태(프로필·후보·체크 등) 전체를 반환한다.

```json
{ "ok": true, "state": { "profile": { }, "candidates": [ ], "checks": [ ] }, "updatedAt": "2026-12-14T00:00:00.000Z" }
```

아직 저장한 상태가 없으면 `{ "ok": true, "state": null, "updatedAt": null }` —
프론트는 시드/로컬 상태로 시작해 첫 변경 때 `PUT`하면 된다.
상태 객체의 내부 구조는 프론트 소유이며 서버는 불투명 JSON으로 저장한다.

### `PUT /api/state` (로그인 필수)

```bash
curl -X PUT "$BASE/api/state" -H 'Content-Type: application/json' \
  --cookie "hg_session=..." \
  -d '{"state": {"profile": {}, "candidates": [], "checks": []}}'
# 200 { "ok": true, "updatedAt": "..." }
```

- 권장 형태는 `{ "state": { ... } }`. 본문 자체가 상태 객체인 형태도 받는다.
- 전체 교체(upsert)다. 부분 병합은 하지 않으니 프론트가 최신 전체를 보낸다.
- 본문 상한 512KB, 초과 시 `413 PAYLOAD_TOO_LARGE`.

### `POST /api/trades` (게스트 허용)

국토교통부 아파트 매매 실거래가 상세 자료(공공데이터포털)를 조회한다.
인증은 필요 없지만 교차 출처 요청은 라우터가 차단한다.
인증키는 secret `MOLIT_SERVICE_KEY`로만 받고 응답에 노출하지 않는다
(발급·등록 절차는 [`../docs/DEPLOY.md`](../docs/DEPLOY.md) 참고).

```bash
curl -X POST "$BASE/api/trades" -H 'Content-Type: application/json' \
  -d '{"name":"무학아파트","address":"관악구 봉천동","months":12}'
# 200 { "ok": true,
#       "trades": [{ "date": "2026-11-03", "floor": 7, "priceMan": 59000,
#                    "areaSqm": 75.23, "aptNm": "무학", "dong": "봉천동",
#                    "buildYear": 1998 }],
#       "source": "국토교통부 아파트 매매 실거래가 상세 자료 (공공데이터포털)",
#       "fetchedAt": "...", "lawdCd": "11620", "months": 12 }
```

- 입력: `name`(단지명, 필수), `district`("관악구") 또는 `address`
  ("관악구 봉천동 …") 중 하나로 서울 25개 구를 특정, `months`(1~24, 기본 12).
- 단지명은 공백·"아파트" 접미사를 떼고 맞춘다. 정확매칭이 있으면 그 단지만,
  없으면 부분일치. 해제 거래(`cdealType=O`)는 제외, 날짜 내림차순 최대 30건.
- 결과는 D1 `trade_cache`에 24시간 캐시한다. 테이블이 없으면
  (마이그레이션 `0004` 미적용) 조용히 캐시 없이 동작한다.
- 키 미등록은 `503 TRADE_KEY_NOT_SET`(프론트는 수동 입력 유지).
  업스트림·키 오류는 `502 TRADE_UPSTREAM_ERROR`이며, `error.details.diagnostic`에
  단계·HTTP 상태·공공데이터 응답 코드/메시지·조회월·지역코드만 담는다.
  인증키와 키가 든 URL은 응답·로그 어디에도 넣지 않는다.
- Encoding/Decoding 키 모두 받는다. 서버가 Decoding 형태로 풀어
  `URLSearchParams`로 정확히 한 번만 인코딩한다.
- 일부 월만 실패하면 성공한 월의 부분 결과를 `warnings`와 함께 돌려주고
  캐시하지 않는다.
- 최근 1~2개월 거래는 신고 지연으로 빠질 수 있다(프론트 고지).

### `POST /api/discover` (게스트 허용)

조건(지역·예산)에 맞는 **실거래 기반 단지 제안**. 플랫폼 매물을 수집하지
않고, 국토교통부 실거래를 단지·면적형별로 묶어 최근 거래가 예산권인
단지를 돌려준다. 현재 매물·호가 존재는 보장하지 않는다.

- 입력: `districts`(서울 구 배열, 최대 3개 조회), `budgetMan`(중앙값 상한,
  0이면 무관), `months`(1~12, 기본 6).
- 출력: `suggestions[]`(단지명·구·동·전용면적·건축년도·거래건수·최근
  실거래일/가·중앙값·최저/최고), `note`(매물 미확인 고지).
- 키·캐시·오류 정책은 `/api/trades`와 같다.

### `POST /api/complex-info` (게스트 허용)

단지 정보 조회. **건축물대장 총괄표제부**(공공데이터포털 15134735)와
**공동주택 기본정보 K-apt**(단지목록 15057332 → 기본/상세정보 15058453)를
같은 인증키(`MOLIT_SERVICE_KEY`)로 조회해 세대수·동수·주차(세대당 계산)·
사용승인일·난방·복도 유형·시공사·용적률/건폐율 등을 정규화해 돌려준다.
새 Secret은 필요 없다. 단, **활용신청은 API별로 따로**라 미신청 API는
키를 거부한다.

- 입력: `name`(단지명), 법정동코드(`bjdCode` 10자리 또는
  `sggCd`/`sigunguCd` + `umdCd`/`bjdongCd` 각 5자리), 지번
  (`bonbun`/`bubun` 또는 `jibun` 문자열), `landCd`(선택).
  실거래 응답이 이 코드들을 실어 주므로 클라이언트는 그대로 넘긴다.
- 출력: `{ ok, status, info, sources: { building, kapt }, source, fetchedAt }`.
  `status`는 `ok`(부분 실패 포함, `sources`로 구분) / `not_registered`
  (활용신청 필요) / `not_found` / `error`. 미신청·자료 없음·일시 오류는
  HTTP 오류가 아니라 상태로 돌려주고, 진단 코드는 응답에 넣지 않는다.
- 한쪽만 실패하면 다른 쪽 정보는 그대로 보여준다. 실패·부분 결과는
  캐시하지 않아 활용신청 직후 바로 동작한다. 양쪽 정상(또는 자료 없음)
  결과만 기존 `trade_cache`에 24시간 캐시한다.
- 건축물대장은 `_type=json` 빈 응답 사례가 있어 XML로 받는다. K-apt는
  JSON으로 받되 XML 응답도 파싱한다.
- 실거래 `landCd` → 건축물대장 `platGbCd` 매핑은 실호출 전 미확인이라,
  변환값으로 자료가 없으면 대지(`0`)로 한 번 더 시도한다.

### `POST /api/rents` (게스트 허용)

아파트 전월세 실거래 조회. [국토교통부_아파트 전월세 실거래가 자료](https://www.data.go.kr/data/15126474/openapi.do)를
같은 인증키(`MOLIT_SERVICE_KEY`)로 조회한다. **활용신청은 API별로 따로**라
미신청이면 `status="not_registered"`와 신청 링크(`applyUrl`)를 돌려준다.
실패는 캐시하지 않아 신청 직후 바로 동작한다.

- 단지 모드: 입력 `name`(단지명), `district` 또는 `address`, `months`(1~24, 기본 12).
  출력 `rents[]`(계약일·보증금·월세·전용면적·신규/갱신 구분)와 `match`.
  화면이 전세가율·갭 신호를 계산한다(신규 계약 우선 중앙값).
- 구 집계 모드: `name` 없이 `districts`(서울 구 1~3개), `budgetMan`(전세
  보증금 중앙값 상한), `months`(기본 3). 출력 `suggestions[]`(단지·면적형별
  전세 중앙값·건수·최근 계약). 서울 전역 집계는 호출량이 커서 받지 않는다.
  현재 전세 매물 존재는 보장하지 않는다.
- 키 미등록은 `status="key_not_set"`, 업스트림 오류는 `502 RENT_UPSTREAM_ERROR`.

### `POST /api/applyhome` (게스트 허용)

청약홈 분양정보 조회. [한국부동산원_청약홈 분양정보 조회 서비스](https://www.data.go.kr/data/15098547/openapi.do)를
같은 인증키로 조회한다. 미신청이면 `status="not_registered"` + 신청 링크.

- 입력 `scope:"nationwide"`(전국) 또는 `sido`(시도 id). 구버전
  `areaName`(공급지역명, 기본 "서울")도 받는다.
- 출력 `notices[]`: 접수 예정·진행·발표계약 대기 공고(APT 분양·
  무순위잔여·오피스텔도시형, 주택명·접수 일정·당첨자 발표·계약 일정·
  세대수·청약홈 링크)와, 앞쪽 공고는 주택형별 분양최고금액 범위
  (`minPriceMan`/`maxPriceMan`)까지 붙인다. 주택형 조회가 실패해도
  공고 목록은 유지된다.
- 결과는 30분 캐시한다. 부분 실패·0건 결과는 캐시하지 않는다.
- 0건 자가 복구(2026-12-22): 조건 조회 결과가 현재 공고 0건이면
  조건 없는 조회(마지막 페이지 포함)로 다시 찾고, 그래도 비면
  청약홈 공식 공고 목록 원문을 파싱해 채운다(`source`·`note`에
  표시). 응답 `diagnostics`에 업스트림 원본 건수(`totalCount`·
  `fetchedItems`)와 복구 경로를 키 없이 남긴다.

### `POST /api/public-rental` (게스트 허용)

공공임대 공고 조회. 같은 인증키(`MOLIT_SERVICE_KEY`)로 LH 분양임대공고문
(15058530, 임대·신혼희망타운)·공고별 상세정보(15057999)·공급정보(15056765)와
마이홈 공공주택 모집공고(15108420)·공공임대주택 단지정보(15058476)를 조회한다.
활용신청은 API별로 따로라, 일부가 미신청이면 `sources[]`에 상태만 표시하고
나머지 결과는 그대로 보여준다(부분 실패는 캐시하지 않음).

- 입력 `sido`(시도 id, 기본 `seoul`).
- 출력 `notices[]`: 모집 중·예정 공고(공고명·단지·공급유형·지역·모집 일정·
  공급호수·최소/기본 임대보증금 `minDepositWon`·월임대료 `minMonthlyWon`(원)·
  금액 성격 `amountNote`·공고 원문 `url`). 마이홈 모집공고가 기관 공고를
  통합하므로 제목이 겹치는 LH 공고는 중복 표시하지 않는다.
- 금액이 비어 있으면 단지정보 기본금액(`bassRentGtn`/`bassMtRntchrg`)을
  단지명 매칭으로 붙이고 "단지 기본금액, 공고문과 다를 수 있음"으로 표기한다.
- 자격(소득·자산·무주택) 구조화 필드는 어느 API에도 없어 판정하지 않는다.
- `fieldCheck`는 실응답 필드명 요약(값 아님)이다.
- 결과는 30분 캐시, 업스트림 실패 시 24시간 이내 캐시를 `stale: true`로 돌려준다.

### `GET /api/health`

```json
{ "ok": true, "service": "home-guide", "db": "bound", "time": "..." }
```

D1 미연결이면 `503` + `"db": "not_bound"`, 쿼리 실패면 `503` + `"db": "error"`.

## 오류 코드

| HTTP | code | 경우 |
|---|---|---|
| 400 | `VALIDATION_ERROR` | 입력 검증 실패 (이메일/비밀번호/JSON/state 형태) |
| 401 | `UNAUTHORIZED` / `INVALID_CREDENTIALS` | 미로그인·만료 세션 / 로그인 실패(일반화) |
| 403 | `FORBIDDEN` | 교차 출처 상태 변경 요청 |
| 404 | `NOT_FOUND` | 없는 경로 |
| 405 | `METHOD_NOT_ALLOWED` | 경로에 맞지 않는 메서드 (`Allow` 헤더 포함) |
| 409 | `EMAIL_TAKEN` | 중복 가입 |
| 413 | `PAYLOAD_TOO_LARGE` | 본문 크기 초과 (인증 16KB, state 512KB) |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | `Content-Type: application/json` 아님 |
| 400 | `DISTRICT_NOT_FOUND` | 실거래 조회에서 서울 구를 특정 못 함 |
| 502 | `TRADE_UPSTREAM_ERROR` | 실거래 업스트림·키 오류 (`error.details.diagnostic` 포함, 키 제외) |
| 503 | `DB_NOT_BOUND` | D1 바인딩 없음 |
| 503 | `TRADE_KEY_NOT_SET` | 실거래 인증키(`MOLIT_SERVICE_KEY`) 미등록 |
| 503 | `COMPLEX_INFO_KEY_NOT_SET` | 단지 정보 조회 인증키(`MOLIT_SERVICE_KEY`) 미등록 |
| 502 | `RENT_UPSTREAM_ERROR` | 전월세 업스트림 오류 (`error.details.diagnostic` 포함, 키 제외) |
| 500 | `INTERNAL_ERROR` | 그 외 서버 오류 (상세는 노출하지 않음) |

## 보안 조치

- 비밀번호: PBKDF2-HMAC-SHA256 100,000회(Workers WebCrypto 상한) + 사용자별
  랜덤 salt 16바이트. 저장 형식 `pbkdf2-sha256$100000$<해시>`, salt 별도 컬럼.
- 세션: 랜덤 32바이트 토큰, DB에는 SHA-256 해시만 저장. 로그아웃/만료 시 행 삭제.
- 로그인 실패 메시지 일반화 + 없는 계정도 더미 해시 검증(타이밍 완화).
- 교차 출처 POST/PUT 차단(`Origin`/`Sec-Fetch-Site`), SameSite=Lax 쿠키.
- 모든 쿼리는 바인드 파라미터 사용. 응답에 `Cache-Control: no-store`.
- 로그인 시도 횟수 제한은 코드에 없다 — 공개 후 대시보드 WAF rate limiting
  규칙(`/api/auth/*`)으로 거는 것을 권장한다. (`docs/DEPLOY.md` 참고)

## DB 스키마 (`migrations/`)

- `0001_init.sql` / `0002_seed.sql` — 기존 후보·프로필·체크 테이블과 시드. 유지.
- `0003_users.sql` — `users(id, email UNIQUE, password_hash, salt, created_at)`,
  `sessions(token_hash PK, user_id FK, expires_at)`,
  `user_state(user_id PK FK, state_json, updated_at)`.
- `0004_trade_cache.sql` — `trade_cache(cache_key PK, payload_json, fetched_at)`.
  실거래 조회 결과 24시간 캐시. 미적용이어도 API는 캐시 없이 동작한다.

## 로컬 테스트

```bash
npm test   # calc + api + trades 테스트 (가짜 D1·fetch 스텁 단위 테스트)
```

로컬에서 실제 D1까지 붙여 보려면:

```bash
npx wrangler d1 migrations apply home-guide --local
npm run build
npx wrangler pages dev dist   # http://localhost:8788, /api/* 포함
```
