/**
 * 청약 수집 Worker — Cron(30분)마다 청약홈 분양정보를 모아 D1에 쌓는다.
 *
 * 실제 수집·동기화 로직은 앱과 공유하는 functions/_lib/api.ts의
 * collectApplyhome()이다. 파서를 따로 복제하지 않는다.
 * 이 Worker는 HTTP 요청을 받지 않는다(fetch는 404). 켜는 순서는
 * docs/DEPLOY.md "청약 수집 Worker 켜기" 참고.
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
    _ctx: ExecutionContextLike,
  ): Promise<void> {
    const result = await collectApplyhome(env);
    // 요약만 남긴다. 키·토큰·공고 원문은 로그에 넣지 않는다.
    console.log("applyhome collect", {
      status: result.status,
      apiCalls: result.apiCalls,
      failedOps: result.failedOps,
      inserted: result.inserted,
      updated: result.updated,
      changedFields: result.changedFields,
      quarantined: result.quarantined,
      missingMarked: result.missingMarked,
    });
  },

  fetch(): Response {
    return new Response("not found", { status: 404 });
  },
};
