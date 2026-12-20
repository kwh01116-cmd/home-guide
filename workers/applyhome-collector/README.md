# 청약 수집 Worker

30분마다 청약홈 분양정보(APT·무순위·오피스텔)를 모아 앱과 같은
D1(`home-guide`)의 `applyhome_*` 테이블에 쌓는다. 앱(Pages)은 이
저장소만 읽고 공공 API를 직접 부르지 않는다.

- 진입점: `src/index.ts` — Cron(`scheduled`)만 처리하고 HTTP는 404다.
- 수집 로직: `../../functions/_lib/api.ts`의 `collectApplyhome()`
  재사용(파서 복제 없음). 변경 숨김·격리·사라진 공고 규칙은
  `../../functions/_lib/applyhomeStore.ts`, 배경은
  `../../docs/cheongyak-dashboard.md` 참고.
- 설정: `wrangler.toml`에 Cron `*/30 * * * *`와 D1 바인딩 `DB`가
  들어 있다. 비밀값(`MOLIT_SERVICE_KEY`)은 대시보드 Secret으로만 넣는다.
- 켜는 순서: `../../docs/DEPLOY.md` 8번 "청약 수집 Worker 켜기".
  이 폴더가 있다고 자동으로 배포되지는 않는다.
