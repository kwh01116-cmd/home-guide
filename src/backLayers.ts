// 뒤로가기로 닫는 화면들(시트·첫 문항·소식 화면)의 순서를 한 곳에서 맞춘다.
//
// 주소가 없는 화면은 뒤로가기를 누르면 앱 밖으로 나가 버렸다. 열릴 때
// 같은 주소로 히스토리 한 칸을 쌓고, 뒤로가기가 오면 맨 위 화면만 닫는다.
// ✕·Esc·배경으로 닫으면 쌓아 둔 칸도 함께 치운다.
//
// 주소로 여닫는 시트(후보 상세·카드·영수증·내 정보)와 덱 시트는 자기
// 규칙이 따로 있어 여기에 넣지 않는다(Sheet의 ownHistory).

/** 이 칸에서 열려 있어야 하는 화면 수. history.state에 함께 적는다. */
const DEPTH_KEY = "hgDepth";
/** 주소가 바뀐 직후에는 React가 옛 시트를 걷어낼 시간을 준다. */
const SETTLE_MS = 60;
/** go()가 끝났다는 신호가 안 오는 경우에도 다시 움직이게 한다. */
const RETURN_TIMEOUT_MS = 600;

export interface BackEnv {
  history: Pick<History, "state" | "pushState" | "go">;
  href: () => string;
  later: (fn: () => void, ms: number) => unknown;
}

interface Layer {
  close: () => void;
  href: string;
}

export function createBackLayers(env: BackEnv) {
  const layers: Layer[] = [];
  let returning = 0;
  let turn = 0;

  const depth = (): number => {
    const state = env.history.state as Record<string, unknown> | null;
    const value = state?.[DEPTH_KEY];
    return typeof value === "number" && value > 0 ? value : 0;
  };

  /** 히스토리 칸 수를 열린 화면 수에 맞춘다. */
  const sync = () => {
    if (returning) return;
    const now = depth();
    if (now < layers.length) {
      for (let i = now; i < layers.length; i += 1) {
        layers[i]!.href = env.href();
        env.history.pushState(
          { ...(env.history.state as object | null), [DEPTH_KEY]: i + 1 },
          "",
          env.href(),
        );
      }
    } else if (now > layers.length) {
      turn += 1;
      const mine = turn;
      returning = mine;
      env.later(() => {
        if (returning !== mine) return;
        returning = 0;
        sync();
      }, RETURN_TIMEOUT_MS);
      env.history.go(layers.length - now);
    }
  };

  return {
    /** 화면을 연다. 돌려준 함수는 화면이 사라질 때 부른다. */
    open(close: () => void): () => void {
      const layer: Layer = { close, href: env.href() };
      layers.push(layer);
      env.later(sync, 0);
      return () => {
        const at = layers.indexOf(layer);
        if (at < 0) return;
        layers.splice(at, 1);
        env.later(sync, 0);
      };
    },
    /** popstate 처리. 여기서 다 처리했으면 true. */
    handlePop(): boolean {
      if (returning) {
        returning = 0;
        sync();
        return true;
      }
      const now = depth();
      const top = layers[layers.length - 1];
      if (top && now < layers.length) {
        // 다른 주소로 옮겨 간 것이면 닫기를 부르지 않는다. 화면 이동이
        // 옛 시트를 이미 걷어내고, 남은 것이 있으면 칸만 다시 맞춘다.
        if (top.href !== env.href()) {
          env.later(sync, SETTLE_MS);
          return false;
        }
        while (layers.length > now) layers.pop()!.close();
        return true;
      }
      if (now > layers.length) env.later(sync, SETTLE_MS);
      return false;
    },
    sync,
    count: () => layers.length,
  };
}

type BackLayers = ReturnType<typeof createBackLayers>;
let shared: BackLayers | null = null;

/** 브라우저에서 쓰는 하나뿐인 목록. 처음 부를 때 popstate를 듣기 시작한다. */
export function backLayers(): BackLayers {
  if (shared) return shared;
  const made = createBackLayers({
    history: window.history,
    href: () => window.location.href,
    later: (fn, ms) => window.setTimeout(fn, ms),
  });
  shared = made;
  // 덱 시트의 popstate보다 먼저 받아, 위에 뜬 시트 하나만 닫히게 한다.
  window.addEventListener(
    "popstate",
    (e) => {
      if (made.handlePop()) e.stopImmediatePropagation();
    },
    true,
  );
  // 시트를 연 채 새로고침하면 남은 칸을 치운다.
  window.setTimeout(made.sync, 0);
  return made;
}
