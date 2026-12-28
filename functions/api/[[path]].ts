/**
 * Pages Functions 진입점 — /api/* 전체를 코어 핸들러로 넘긴다.
 * 라우팅·인증·검증 로직은 ../_lib/api.ts 참고.
 * waitUntil은 월 원본 캐시 백그라운드 갱신(SWR)에 쓴다.
 */
import { handleApiRequest, type Env } from "../_lib/api";

interface PagesContext {
  request: Request;
  env: Env;
  waitUntil(promise: Promise<unknown>): void;
}

export const onRequest = (context: PagesContext): Promise<Response> =>
  handleApiRequest(context.request, context.env, {
    waitUntil: (promise) => context.waitUntil(promise),
  });
