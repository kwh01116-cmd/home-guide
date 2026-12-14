# home-guide API (Worker + D1)

Cloudflare Workers API. 정적 자산은 `dist/`를 서빙하고(SPA 폴백), `/api/*`는 Worker가 먼저 처리한다 (`wrangler.toml`의 `[assets] run_worker_first`).

- 금액 단위는 전부 **만원 정수**다. 예: `70000` = 7억원, `5000` = 5,000만원.
- 응답은 JSON. 오류는 `{ "error": { "code": "...", "message": "..." } }` 형태.
- CORS 허용 (`Access-Control-Allow-Origin: *`, GET/PUT/POST/OPTIONS). 쿠키/인증을 쓰지 않기 때문이다.
- **인증이 없다.** 프로필에 현금·소득·대출이 들어가므로 공개 배포 전에 Cloudflare Access 등으로 접근을 막아야 한다.
- 비밀값은 코드에 없다. 필요한 값은 `wrangler secret` 또는 바인딩으로만 넣는다.

## 엔드포인트

### `GET /api/health`

```json
{ "ok": true, "service": "home-guide", "db": "bound", "time": "2026-12-14T02:16:29.000Z" }
```

`db`는 `bound`(D1 연결됨) / `fallback`(바인딩 없음, 시드 사용) / `error`(바인딩은 있으나 쿼리 실패, 이때 HTTP 503).

### `GET /api/state`

후보 + 프로필 + 조건 + 체크를 한 번에 반환한다. D1 바인딩(`DB`)이 없으면 시드 JSON으로 폴백하고 `source: "seed"`가 된다. 쓰기는 폴백에서 동작하지 않는다(아래 참고).

```json
{
  "source": "d1",
  "candidates": [
    {
      "id": "sindonga", "name": "신동아", "priceManwon": 56500, "areaM2": 84.3,
      "address": "신림동 산28-9", "stationWalkMin": 10, "gapPercent": 13.0,
      "source": "집품", "sourceId": "12887334",
      "lat": 37.4642826, "lng": 126.9401899,
      "triage": "none", "stage": "reviewing"
    }
  ],
  "profile": { "cashManwon": 5000, "incomeManwon": 6000, "debtManwon": 0 },
  "conditions": {
    "districts": ["동작구", "관악구"], "maxPriceManwon": 70000,
    "rooms": 3, "stationWalkMaxMin": 10, "avoidHill": true
  },
  "checks": [
    { "candidateId": "sindonga", "itemKey": "broker_call", "checked": true, "note": null }
  ]
}
```

- 후보는 가격 오름차순, 소프트삭제(`deleted_at`)된 후보는 제외.
- `lat`/`lng`는 좌표 미확인 후보(남현동 센텀 연립)에서 `null`.
- `triage`: `none | saved | rejected`, `stage`: `reviewing | visit_planned | visit_done | contract_review` (검토중/임장예정/임장완료/계약검토).

### `PUT /api/profile`

현금·소득·기존대출 저장. 셋 중 하나 이상만 보내면 나머지는 기존 값을 유지한다. 0 이상 정수(만원)만 허용.

```bash
curl -X PUT "$BASE/api/profile" -H 'Content-Type: application/json' \
  -d '{"cashManwon":5000,"incomeManwon":6000,"debtManwon":0}'
# → { "ok": true, "profile": {...}, "conditions": {...} }
```

### `POST /api/checks`

후보 단계와 체크리스트 항목을 저장한다. `stage`와 `items` 중 하나 이상 필요. `stage`는 영문 enum과 한글(검토중/임장예정/임장완료/계약검토) 둘 다 받는다. 항목은 `(candidateId, itemKey)` 기준으로 upsert된다.

```bash
curl -X POST "$BASE/api/checks" -H 'Content-Type: application/json' -d '{
  "candidateId": "sindonga",
  "stage": "visit_planned",
  "items": [{ "itemKey": "broker_call", "checked": true, "note": "토요일 오전" }]
}'
# → { "ok": true, "candidateId": "sindonga", "stage": "visit_planned", "checks": [...] }
```

### `POST /api/candidates/:id/triage`

```bash
curl -X POST "$BASE/api/candidates/sindonga/triage" -H 'Content-Type: application/json' \
  -d '{"action":"saved"}'    # saved | rejected | undo (undo → triage "none")
# → { "ok": true, "candidate": { "id": "sindonga", "triage": "saved" } }
```

### 오류 코드

| HTTP | code | 경우 |
|---|---|---|
| 400 | `VALIDATION_ERROR` | 입력 검증 실패 (타입/범위/enum/본문 크기 64KB 초과) |
| 404 | `NOT_FOUND` / `CANDIDATE_NOT_FOUND` | 없는 경로 / 없는(또는 삭제된) 후보 |
| 405 | `METHOD_NOT_ALLOWED` | 경로에 맞지 않는 메서드 |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | `Content-Type: application/json` 아님 |
| 503 | `DB_NOT_BOUND` | D1 바인딩 없이 쓰기 시도 — 저장된 척하지 않고 실패한다 |
| 500 | `INTERNAL_ERROR` | 그 외 서버 오류 |

## DB 스키마 (`migrations/`)

- `0001_init.sql` — `candidates`(소프트삭제 `deleted_at`, `triage`, `stage`), `profile`(단일 행 `id=1`, 금액 + 검색 조건), `checks`(후보별 체크 항목, PK는 후보+항목키), `audit_log`(모든 쓰기를 같은 batch로 기록).
- `0002_seed.sql` — 후보 5곳(코스코수/무학/신봉/신동아/남현동 센텀 연립) + 프로필 시드(공개용 예시값: 현금 5000, 소득 6000, 기존대출 0, 조건 예시 동작·관악/7억 이하/방3/역 10분/언덕 기피). `INSERT OR IGNORE`라 재실행해도 사용자 변경을 덮지 않는다.
- 시드 폴백 JSON은 `worker/index.ts`의 `SEED_*` 상수이며 `0002_seed.sql`과 동일하게 유지해야 한다.

## D1 생성과 연결

배포/연결은 이 작업에서 실행하지 않았다. 순서대로:

```bash
cd home-guide

# 1) D1 데이터베이스 생성 (Cloudflare 로그인 필요)
npx wrangler d1 create home-guide
#    출력의 database_id 값을 복사한다.

# 2) wrangler.toml의 database_id = "REPLACE_WITH_D1_ID" 를 그 값으로 교체

# 3) 마이그레이션 적용 (스키마 + 시드)
npx wrangler d1 migrations apply home-guide --remote

# 4) 로컬 확인 (선택): 로컬 D1에 같은 마이그레이션을 적용하고 dev 서버 실행
npx wrangler d1 migrations apply home-guide --local
npx wrangler dev
#    → curl localhost:8787/api/health / curl localhost:8787/api/state

# 5) 배포 (프론트 dist 빌드 후)
npx wrangler deploy
```

주의: `database_id`를 교체하기 전에는 `--remote` 마이그레이션과 배포가 실패한다. 로컬 `wrangler dev`는 플레이스홀더 상태에서도 로컬 D1로 동작할 수 있으나, 실제 원격 DB와는 무관하다.
