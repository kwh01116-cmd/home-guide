// 나눠 받는 파일(지도·카드·계산기)을 새 버전 배포 뒤에도 열리게 한다.
//
// 파일 이름에는 버전마다 다른 해시가 붙고, 새 버전이 올라가면 옛 파일은
// 서버에서 사라진다. 앱을 열어 둔 사람이 그 뒤에 처음 여는 화면을 누르면
// 받을 파일이 없어 "화면을 불러오지 못했습니다"가 전체를 덮었다
// (2026-12-26 시험판에서 확인). 이때는 새로고침이 유일한 답이라 앱이
// 스스로 한 번 새로고침한다. 화면은 주소로 다시 열린다.

const RELOADED_AT_KEY = "home-guide:chunk-reloaded-at:v1";
/** 이 안에 또 실패하면 새로고침으로 풀리는 문제가 아니다. */
const RELOAD_GAP_MS = 60_000;

export interface ChunkEnv {
  now: () => number;
  online: () => boolean;
  storage: () => Pick<Storage, "getItem" | "setItem">;
  reload: () => void;
}

/** env만 바꿔 테스트할 수 있게 만드는 함수. 앱은 아래 loadChunk를 쓴다. */
export function createChunkLoader(env: ChunkEnv) {
  // 한 화면이 파일을 여러 개 부르면 실패도 여러 번 온다(청약 패널 3개).
  // 이미 새로고침을 시작했으면 나머지도 오류로 띄우지 않고 기다린다.
  let reloading = false;

  /** 새로고침 중이면 true. 끊겼거나, 방금 했거나, 기록을 못 남기면 false. */
  const reloadOnce = (): boolean => {
    if (reloading) return true;
    if (!env.online()) return false;
    try {
      const storage = env.storage();
      const last = Number(storage.getItem(RELOADED_AT_KEY) ?? NaN);
      if (env.now() - last < RELOAD_GAP_MS) return false;
      // 기록하지 못하면(사생활 모드 등) 끝없이 새로고침할 수 있어 하지 않는다.
      storage.setItem(RELOADED_AT_KEY, String(env.now()));
    } catch {
      return false;
    }
    reloading = true;
    env.reload();
    return true;
  };

  /**
   * 나눠 받는 파일을 불러온다. 못 받으면 한 번 새로고침하고, 그동안은
   * 끝나지 않는 약속을 돌려줘 오류 화면 대신 "불러오는 중"이 남는다.
   */
  return function loadChunk<T>(load: () => Promise<T>): Promise<T> {
    return load().catch((error: unknown) => {
      if (!reloadOnce()) throw error;
      return new Promise<T>(() => {});
    });
  };
}

export const loadChunk = createChunkLoader({
  now: () => Date.now(),
  online: () => navigator.onLine !== false,
  storage: () => window.sessionStorage,
  reload: () => window.location.reload(),
});
