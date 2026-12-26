// 다른 탭에 다녀와도 남아 있어야 하는 화면 상태(고른 거르기·찾아 둔 결과).
// 메모리에만 두어 새로고침하면 사라지고, 기기나 서버에는 저장하지 않는다.
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

const kept = new Map<string, unknown>();

export function keepValue(key: string, value: unknown): void {
  kept.set(key, value);
}

/**
 * useState와 같지만 같은 key로 다시 그리면 마지막 값에서 이어진다.
 * shouldKeep이 false인 값(조회 중 같은 지나가는 상태)은 남기지 않는다.
 */
export function useKeptState<T>(
  key: string,
  initial: T | (() => T),
  shouldKeep?: (value: T) => boolean,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() =>
    kept.has(key)
      ? (kept.get(key) as T)
      : typeof initial === "function"
        ? (initial as () => T)()
        : initial,
  );
  useEffect(() => {
    if (!shouldKeep || shouldKeep(value)) kept.set(key, value);
    // shouldKeep은 고정 규칙이라 값이 바뀔 때만 본다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, value]);
  return [value, setValue];
}
