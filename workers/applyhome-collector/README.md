# 청약 수집 Worker

30분마다 청약홈 분양정보(APT·무순위·오피스텔)를 모아 앱과 같은
D1(`home-guide`)의 `applyhome_*` 테이블에 쌓을 Worker다.

**지금 상태: PR #52 선별 이식 A블록 — 뼈대만 있다. 배포 금지.**
수집 함수(`collectApplyhome`) 연결은 B블록, 운영 D1 마이그레이션
적용과 Worker 배포는 C블록에서 한다. 그 전까지 `scheduled()`는
아무것도 수집하지 않고 Cron도 주석 처리돼 있다.

- 진입점: `src/index.ts` — Cron(`scheduled`)만 처리하고 HTTP는 404다.
- 수집 로직: B블록에서 `../../functions/_lib/api.ts`의
  `collectApplyhome()`으로 연결한다(파서 복제 없음).
  변경 숨김·격리·사라진 공고 규칙은
  `../../functions/_lib/applyhomeStore.ts`에 있다.
- 무료 한도 설계: 목록 최대 15회 + 주택형(Mdl) 실행당 20건
  = 서브리퀘스트 최대 35회(무료 한도 50). 못 받은 주택형은
  다음 수집에서 이어받는다. D1 쓰기는 `batch()`로 묶는다.
  상수는 `applyhomeStore.ts`의 `APPLYHOME_COLLECT_BUDGET`.
- 설정: `wrangler.toml`에 D1 바인딩 `DB`가 들어 있다.
  비밀값(`MOLIT_SERVICE_KEY`)은 대시보드 Secret으로만 넣는다.
- 이 폴더가 있다고 자동으로 배포되지는 않는다.
