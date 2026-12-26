/**
 * 청약 수집 Worker — Cron(30분)마다 청약홈 분양정보를 모아 D1에 쌓을
 * 진입점. PR #52 선별 이식 A블록(2026-12-26)에서는 파일 뼈대만
 * 들여왔다.
 *
 * 실제 수집·동기화 로직(collectApplyhome)은 B블록에서
 * functions/_lib/api.ts에 이식한 뒤 여기서 연결한다. 그 전까지
 * scheduled()는 아무것도 수집하지 않으므로 **배포하면 안 된다**
 * (wrangler.toml의 Cron도 주석 처리해 두었다).
 *
 * 무료 한도 설계는 functions/_lib/applyhomeStore.ts의
 * APPLYHOME_COLLECT_BUDGET 참고: 목록 최대 15회 + 주택형 20건
 * = 서브리퀘스트 최대 35회(한도 50), D1 쓰기는 batch().
 * 이 Worker는 HTTP 요청을 받지 않는다(fetch는 404).
 */

import type { Env } from "../../../functions/_lib/api.ts";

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
    _env: Env,
    _ctx: ExecutionContextLike,
  ): Promise<void> {
    // B블록에서 collectApplyhome(env) 연결. 지금은 수집하지 않는다.
    console.log("applyhome collect: not wired yet (port block B)");
  },

  fetch(): Response {
    return new Response("not found", { status: 404 });
  },
};
