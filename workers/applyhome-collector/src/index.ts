/**
 * 청약 수집 Worker — Cron(30분)마다 청약홈 분양정보를 모아 D1에 쌓는
 * 진입점. PR #52 선별 이식 B블록(2026-12-26)에서 수집 함수를
 * 연결했다.
 *
 * 실제 수집·동기화 로직은 functions/_lib/api.ts의
 * collectApplyhome()이다. 파서를 따로 복제하지 않는다.
 * 변경 숨김·격리·사라진 공고 규칙은
 * functions/_lib/applyhomeStore.ts에 있다.
 *
 * C블록(2026-12-26)에서 운영 D1 마이그레이션 0006 적용, 배포,
 * Cron 활성화를 마쳤다. Worker Secret(MOLIT_SERVICE_KEY)은 값
 * 보유자인 Kim이 대시보드에서 직접 등록해야 하며, 등록 전까지
 * 수집 실행은 "수집 키 미설정"으로 기록만 남는다.
 *
 * 무료 한도 설계는 functions/_lib/applyhomeStore.ts의
 * APPLYHOME_COLLECT_BUDGET 참고: 목록 최대 15회 + 주택형 20건
 * = 서브리퀘스트 최대 35회(한도 50), D1 쓰기는 batch().
 * 이 Worker는 HTTP 요청을 받지 않는다(fetch는 404).
 */

import { collectApplyhome, type Env } from "../../../functions/_lib/api.ts";

interface ScheduledControllerLike {
  scheduledTime: number;
  cron: string;
}

interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

export default {
  async scheduled(
    _controller: ScheduledControllerLike,
    env: Env,
    ctx: ExecutionContextLike,
  ): Promise<void> {
    ctx.waitUntil(
      (async () => {
        const result = await collectApplyhome(env);
        // 키·토큰은 로그에 넣지 않는다. 결과 요약만 남긴다.
        console.log("applyhome collect", {
          status: result.status,
          apiCalls: result.apiCalls,
          inserted: result.inserted,
          updated: result.updated,
          changedFields: result.changedFields,
          quarantined: result.quarantined,
          missingMarked: result.missingMarked,
          mdlDeferred: result.mdlDeferred,
          failedOps: result.failedOps,
        });
      })(),
    );
  },

  fetch(): Response {
    return new Response("not found", { status: 404 });
  },
};
