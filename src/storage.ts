// localStorage 저장 실패를 조용히 삼키지 않는다.
// 실패하면 전역 이벤트를 쏘고 App이 배너로 표시한다. 성공하면 배너를 걷는다.

export const STORAGE_ERROR_EVENT = "home-guide:storage-error";
export const STORAGE_OK_EVENT = "home-guide:storage-ok";

export const STORAGE_ERROR_MESSAGE =
  "이 기기에 저장하지 못했습니다. 브라우저 저장 공간이 꽉 찼거나 사생활 모드일 수 있습니다. " +
  "내 정보에서 데이터를 내보내 백업해 두시기 바랍니다.";

function dispatch(name: string): void {
  try {
    window.dispatchEvent(new CustomEvent(name));
  } catch {
    /* 이벤트 실패는 무시 */
  }
}

/** 저장 성공 여부 반환. 실패 시 전역 배너 이벤트 발생. */
export function safeSetItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    dispatch(STORAGE_OK_EVENT);
    return true;
  } catch {
    dispatch(STORAGE_ERROR_EVENT);
    return false;
  }
}

export function safeRemoveItem(key: string): boolean {
  try {
    localStorage.removeItem(key);
    return true;
  } catch {
    dispatch(STORAGE_ERROR_EVENT);
    return false;
  }
}
