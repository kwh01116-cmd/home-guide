// 주소가 없는 창(저축 계산, 대출 비교, 문장으로 넣기, 요인, 새 후보 찾기)의
// 파일. 새 버전 배포 뒤 새로고침으로 풀면(chunkLoad.ts) 주소가 있는 화면은
// 그대로 다시 열리지만, 이 창들은 닫혀 버린다. 그래서 앱이 뜬 뒤 한가할 때
// 미리 받아 둔다. 다 합쳐 압축 기준 약 35KB라 첫 화면과 다투지 않는다.

export const sheetChunks = {
  find: () => import("./addCandidate"),
  loan: () => import("./loan"),
  consult: () => import("./consult"),
  factors: () => import("./factors"),
  simulator: () => import("./simulate"),
};

/** 첫 화면의 글꼴·조회가 끝날 시간을 준다. */
const WARM_AFTER_MS = 3000;

/** 돌려준 함수를 부르면 그만둔다. 데이터 절약 모드에서는 받지 않는다. */
export function warmSheetChunks(): () => void {
  const connection = (navigator as { connection?: { saveData?: boolean } })
    .connection;
  if (connection?.saveData) return () => {};
  const timer = window.setTimeout(() => {
    // 미리 받기는 실패해도 알리지 않는다. 창을 열 때 다시 받는다.
    for (const load of Object.values(sheetChunks)) load().catch(() => {});
  }, WARM_AFTER_MS);
  return () => window.clearTimeout(timer);
}
