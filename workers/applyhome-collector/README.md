# 청약 수집 Worker

30분마다 청약홈 분양정보(APT·무순위·오피스텔)를 모아 앱과 같은
D1(`home-guide`)의 `applyhome_*` 테이블에 쌓는 Worker다.

**지금 상태: PR #52 선별 이식 C블록 — 배포·Cron 활성화 완료,
Worker Secret 등록만 남음.** 2026-12-26에 운영 D1 마이그레이션
0006 적용, Worker(`home-guide-applyhome-collector`) 배포,
Cron `*/30 * * * *` 활성화를 마쳤다. `MOLIT_SERVICE_KEY` 값은
Kim만 갖고 있어 대시보드에서 Kim이 직접 Secret으로 넣어야 한다.
등록 전까지 수집 실행은 `applyhome_runs`에 "수집 키 미설정"으로
기록만 남고 공고는 쌓이지 않는다. 앱 읽기 경로는 아직 기존
방식(요청 시 조회)이며 D1 읽기 전환은 E블록에서 한다.

- 진입점: `src/index.ts` — Cron(`scheduled`)만 처리하고 HTTP는 404다.
- 수집 로직: `../../functions/_lib/api.ts`의
  `collectApplyhome()`을 부른다(파서 복제 없음).
  변경 숨김·격리·사라진 공고 규칙은
  `../../functions/_lib/applyhomeStore.ts`에 있다.
- 무료 한도 설계: 목록 최대 15회 + 주택형(Mdl) 실행당 20건
  = 서브리퀘스트 최대 35회(무료 한도 50). 못 받은 주택형은
  다음 수집에서 이어받는다. D1 쓰기는 `batch()`로 묶는다.
  상수는 `applyhomeStore.ts`의 `APPLYHOME_COLLECT_BUDGET`.
  초과 시 과금이 아니라 실행 실패로 나타난다.
- 설정: `wrangler.toml`에 D1 바인딩 `DB`와 Cron이 들어 있다.
  비밀값(`MOLIT_SERVICE_KEY`)은 대시보드 Secret으로만 넣는다.
- 재배포는 이 폴더 기준 `wrangler deploy` 또는 Cloudflare API로
  한다. 진입점이 `functions/_lib/api.ts`를 import하므로 번들링이
  필요하다(wrangler가 처리한다).
