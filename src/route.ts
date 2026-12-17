// 해시 라우트 해석·생성 (정보 연결층 ②).
// App.tsx에서 떼어낸 순수 모듈이라 node 테스트가 직접 import할 수 있다.
//
// 주소 형식:
//   #/home · #/find(/map|/<후보 id>) · #/ways(/<경로>) · #/me
//   카드 시트: #/ways/<경로>/<카드 id>
//     - 경로 맥락이 있으면 그 경로를 그대로 쓴다(검색·'전체' 칩에서 열어도
//       지금 보고 있는 경로 화면으로 닫힌다).
//     - 경로 맥락이 없으면(홈·후보 상세 등에서 openCard) <경로> 자리에
//       "all"을 쓴다: #/ways/all/<카드 id>. 닫으면 #/ways로 돌아간다.
//   옛 주소(#/today·#/map·#/candidates·#/cheongyak·#/conditions)는
//   새 주소로 리다이렉트한다(호출 쪽이 canonical 주소로 replace).

export type Tab = "home" | "find" | "ways" | "me";
export type FindView = "list" | "map";
export type GuidePath = "now" | "save" | "jeonse" | "cheongyak";
/** 카드 주소의 경로 자리. "all"은 경로 맥락 없음(전체 보기)이다. */
export type CardRoutePath = GuidePath | "all";

export const GUIDE_PATHS: GuidePath[] = ["now", "save", "jeonse", "cheongyak"];

export interface Route {
  tab: Tab;
  candidateId: string | null;
  findView: FindView;
  waysPath: GuidePath | null;
  /** 열린 가이드 카드 id. 카드 주소가 아니면 null. */
  cardId: string | null;
  /** 카드 주소의 경로 자리. 카드 주소가 아니면 null. */
  cardPath: CardRoutePath | null;
}

const base = (tab: Tab): Route => ({
  tab,
  candidateId: null,
  findView: "list",
  waysPath: null,
  cardId: null,
  cardPath: null,
});

function decode(segment: string | undefined): string | null {
  if (!segment) return null;
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const [head, second, third] = parts;
  const candidateId = decode(second);
  // 옛 주소 → 새 탭
  if (head === "today")
    return { ...base(candidateId ? "find" : "home"), candidateId };
  if (head === "map")
    return { ...base("find"), candidateId, findView: "map" };
  if (head === "candidates") return { ...base("find"), candidateId };
  if (head === "cheongyak")
    return {
      ...base(candidateId ? "find" : "ways"),
      candidateId,
      waysPath: "cheongyak",
    };
  if (head === "conditions")
    return { ...base(candidateId ? "find" : "me"), candidateId };
  if (head === "find") {
    if (second === "map") return { ...base("find"), findView: "map" };
    return { ...base("find"), candidateId };
  }
  if (head === "ways") {
    if (second === "all") {
      // #/ways/all/<카드> — 경로 맥락 없는 카드 주소.
      // 카드가 없으면(#/ways/all) 방법 화면으로 canonicalize된다.
      return { ...base("ways"), cardId: decode(third), cardPath: third ? "all" : null };
    }
    const waysPath = GUIDE_PATHS.includes(second as GuidePath)
      ? (second as GuidePath)
      : null;
    if (!waysPath) return base("ways");
    return {
      ...base("ways"),
      waysPath,
      cardId: decode(third),
      cardPath: third ? waysPath : null,
    };
  }
  if (head === "me") return base("me");
  return base("home");
}

export function routeHash(
  tab: Tab,
  candidateId?: string | null,
  opts?: {
    findView?: FindView;
    waysPath?: GuidePath | null;
    cardId?: string | null;
    cardPath?: CardRoutePath | null;
  },
): string {
  if (opts?.cardId) {
    const path = opts.cardPath ?? opts.waysPath ?? "all";
    return `#/ways/${path}/${encodeURIComponent(opts.cardId)}`;
  }
  if (candidateId) return `#/find/${encodeURIComponent(candidateId)}`;
  if (tab === "find" && opts?.findView === "map") return "#/find/map";
  if (tab === "ways" && opts?.waysPath) return `#/ways/${opts.waysPath}`;
  return `#/${tab}`;
}
