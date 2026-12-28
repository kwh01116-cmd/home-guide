// 서버 오류를 사용자 문구로 바꾸는 단일 창구 (B3 데이터 신뢰 다듬기).
//
// 규칙:
// - 서버 오류 원문·HTTP 상태 코드는 화면에 내보내지 않는다.
//   코드로만 분기하고, 문구는 여기서 정한다.
// - 말투 3층: 설명은 해요체 한 줄 + 다음 행동. 명령형 어미는 쓰지 않는다.
// - 모르는 코드는 호출부가 준 fallback(무엇을 못 불러왔는지 + 다음 행동)을
//   그대로 쓴다. fallback도 이 규칙으로 쓴다.

const MESSAGES: Record<string, string> = {
  // 입력·지역
  VALIDATION_ERROR: "입력한 내용을 확인하면 다시 시도할 수 있어요.",
  DISTRICT_NOT_FOUND:
    "지역 이름을 찾지 못했어요. 구·시 이름을 확인하면 다시 조회할 수 있어요.",
  // 공공데이터 조회
  TRADE_KEY_NOT_SET:
    "실거래 자동 조회를 아직 사용할 수 없어요. 실거래를 직접 입력하면 계산은 그대로 돼요.",
  RENT_KEY_NOT_SET:
    "전월세 자동 조회를 아직 사용할 수 없어요. 보증금을 직접 입력하면 계산은 그대로 돼요.",
  COMPLEX_INFO_KEY_NOT_SET:
    "단지 정보를 아직 불러올 수 없어요. 잠시 뒤 다시 조회하면 볼 수 있어요.",
  TRADE_UPSTREAM_ERROR:
    "공공데이터 서버가 잠시 응답하지 않아요. 잠시 뒤 다시 조회하면 볼 수 있어요.",
  RENT_UPSTREAM_ERROR:
    "공공데이터 서버가 잠시 응답하지 않아요. 잠시 뒤 다시 조회하면 볼 수 있어요.",
  // 계정
  EMAIL_TAKEN: "이미 가입된 이메일이에요. 로그인하면 이어서 볼 수 있어요.",
  INVALID_CREDENTIALS:
    "이메일이나 비밀번호가 맞지 않아요. 다시 입력하면 로그인할 수 있어요.",
  UNAUTHORIZED: "로그인이 필요해요. 로그인하면 이어서 볼 수 있어요.",
  RESET_NOT_READY:
    "비밀번호 재설정 메일을 아직 보낼 수 없어요. 로그인 상태인 기기에서 비밀번호를 바꾸면 돼요.",
  RESET_TOKEN_INVALID:
    "재설정 링크가 만료됐거나 올바르지 않아요. 링크를 다시 받으면 바꿀 수 있어요.",
  STATE_CONFLICT:
    "다른 기기에서 먼저 저장된 내용이 있어요. 어느 쪽을 쓸지 고르면 이어서 쓸 수 있어요.",
  // 서버 상태
  DB_NOT_BOUND:
    "서버 동기화를 아직 사용할 수 없어요. 이 기기에는 그대로 저장돼요.",
  INTERNAL_ERROR:
    "서버에서 문제가 생겼어요. 잠시 뒤 다시 시도하면 볼 수 있어요.",
  NOT_FOUND: "찾는 내용을 불러오지 못했어요. 잠시 뒤 다시 시도하면 볼 수 있어요.",
  METHOD_NOT_ALLOWED:
    "요청을 처리하지 못했어요. 잠시 뒤 다시 시도하면 볼 수 있어요.",
  FORBIDDEN: "요청을 처리하지 못했어요. 잠시 뒤 다시 시도하면 볼 수 있어요.",
  PAYLOAD_TOO_LARGE:
    "보낸 내용이 너무 커서 저장하지 못했어요. 내용을 줄이면 저장할 수 있어요.",
  UNSUPPORTED_MEDIA_TYPE:
    "요청을 처리하지 못했어요. 잠시 뒤 다시 시도하면 볼 수 있어요.",
  NETWORK_ERROR:
    "연결하지 못했어요. 연결이 돌아오면 다시 조회할 수 있어요.",
};

export interface ServerErrorLike {
  code?: unknown;
  status?: unknown;
}

/**
 * 서버 오류 코드 → 사용자 문구. 코드가 없거나 모르는 코드면 fallback.
 * HTTP 상태 코드는 문구에 넣지 않는다.
 */
export function userFacingErrorMessage(
  error: ServerErrorLike | null | undefined,
  fallback: string,
): string {
  const code = typeof error?.code === "string" ? error.code : "";
  return MESSAGES[code] ?? fallback;
}

/** 응답 본문 {error:{code,message}}에서 코드만 꺼낸다. 원문은 버린다. */
export function serverErrorCode(body: unknown): string {
  if (typeof body !== "object" || body === null) return "";
  const error = (body as Record<string, unknown>).error;
  if (typeof error !== "object" || error === null) return "";
  const code = (error as Record<string, unknown>).code;
  return typeof code === "string" ? code : "";
}
