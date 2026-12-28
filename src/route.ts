// 해시 라우트 해석·생성 (정보 연결층 ②).
// App.tsx에서 떼어낸 순수 모듈이라 node 테스트가 직접 import할 수 있다.
//
// 주소 형식:
//   #/home · #/find(/map|/jeonse|/deck|/<후보 id>) · #/cheongyak · #/ways(/<경로>) · #/me
//     - 청약 탭(#/cheongyak): 청약 대시보드·공공임대·청년안심 패널.
//       옛 방법 탭 주소 #/ways/cheongyak(카드 없음)은 여기로 리다이렉트한다.
//       방법 탭 청약 경로(탭 링크·가이드 카드)는 #/ways/cheongyak-guide로
//       따로 적는다. 같은 주소를 쓰면 방법 탭으로 갈 때마다 청약 탭으로
//       튕기기 때문이다. 카드 주소 #/ways/cheongyak/<카드>는 그대로다.
//     - 집 찾기 보기: 목록(#/find)·지도(#/find/map)·전세(#/find/jeonse)·
//       한 장씩(#/find/deck). "map"·"jeonse"·"deck"은 예약어라 후보 id로 읽지 않는다.
//   카드 시트: #/ways/<경로>/<카드 id>
//     - 경로 맥락이 있으면 그 경로를 그대로 쓴다(검색·'전체' 칩에서 열어도
//       지금 보고 있는 경로 화면으로 닫힌다).
//     - 경로 맥락이 없으면(홈·후보 상세 등에서 openCard) <경로> 자리에
//       "all"을 쓴다: #/ways/all/<카드 id>. 닫으면 #/ways로 돌아간다.
//   내 정보 시트·입력칸 (④): #/me/<시트> · #/me/<시트>/<필드>
//     시트는 money·situation·qual, 필드는 ontology/inputs.ts 표에 있는
//     것만 읽는다. 모르는 시트는 #/me로, 시트는 맞고 필드만 모르면
//     #/me/<시트>로 canonicalize된다(방법 카드 주소와 같은 규칙).
//   후보 전용면적 (④): #/find/<후보 id>/areaSqm — 후보 상세의 면적
//     표시 위치로 스크롤·포커스한다(input:exclusiveAreaSqm은 후보 속성).
//   옛 주소(#/today·#/map·#/candidates·#/conditions)는
//   새 주소로 리다이렉트한다(호출 쪽이 canonical 주소로 replace).
//   #/cheongyak/<후보 id>도 옛 주소라 후보 상세로 보낸다.

import {
  isMeField,
  isMeSheet,
  type MeSheet,
} from "./ontology/inputs.ts";

export type { MeSheet };
export type Tab = "home" | "find" | "cheongyak" | "ways" | "me";
export type FindView = "list" | "map" | "jeonse" | "deck";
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
  /** 열린 내 정보 시트. 시트 주소가 아니면 null. */
  meSheet: MeSheet | null;
  /** 시트 안에서 스크롤·포커스할 필드. 필드 주소가 아니면 null. */
  meField: string | null;
  /** 후보 상세에서 스크롤·포커스할 후보 속성. 지금은 전용면적만. */
  candidateField: "areaSqm" | null;
  /** 영수증 시트(#/receipt[/<가격 만원>])가 열려 있는가. 탭은 홈으로 둔다. */
  receipt: boolean;
  /** 영수증 시작 가격(만원). 주소에 없거나 이상하면 null(기본값 사용). */
  receiptPriceMan: number | null;
}

const base = (tab: Tab): Route => ({
  tab,
  candidateId: null,
  findView: "list",
  waysPath: null,
  cardId: null,
  cardPath: null,
  meSheet: null,
  meField: null,
  candidateField: null,
  receipt: false,
  receiptPriceMan: null,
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
  if (head === "cheongyak") {
    // 옛 #/cheongyak/<후보 id>는 후보 상세, 그 외에는 청약 탭이다.
    // waysPath를 남겨 방법 탭으로 가면 청약 경로 맥락이 이어진다.
    if (candidateId) return { ...base("find"), candidateId };
    return { ...base("cheongyak"), waysPath: "cheongyak" };
  }
  if (head === "conditions")
    return { ...base(candidateId ? "find" : "me"), candidateId };
  if (head === "find") {
    if (second === "map" || second === "jeonse" || second === "deck")
      return { ...base("find"), findView: second };
    return {
      ...base("find"),
      candidateId,
      // 모르는 후보 필드는 상세 주소로 canonicalize된다.
      candidateField: candidateId && third === "areaSqm" ? "areaSqm" : null,
    };
  }
  if (head === "ways") {
    if (second === "all") {
      // #/ways/all/<카드> — 경로 맥락 없는 카드 주소.
      // 카드가 없으면(#/ways/all) 방법 화면으로 canonicalize된다.
      return { ...base("ways"), cardId: decode(third), cardPath: third ? "all" : null };
    }
    // 방법 탭 청약 경로 화면(링크·가이드 카드) 주소.
    if (second === "cheongyak-guide")
      return { ...base("ways"), waysPath: "cheongyak" };
    const waysPath = GUIDE_PATHS.includes(second as GuidePath)
      ? (second as GuidePath)
      : null;
    if (!waysPath) return base("ways");
    // 대시보드가 청약 탭으로 옮겨 가서, 카드 없는 옛 주소는 청약 탭으로
    // 리다이렉트한다. 카드 주소(#/ways/cheongyak/<카드>)는 아래 그대로다.
    if (waysPath === "cheongyak" && !third)
      return { ...base("cheongyak"), waysPath };
    return {
      ...base("ways"),
      waysPath,
      cardId: decode(third),
      cardPath: third ? waysPath : null,
    };
  }
  if (head === "receipt") {
    const price = second ? Number(second) : NaN;
    return {
      ...base("home"),
      receipt: true,
      receiptPriceMan:
        Number.isFinite(price) && price > 0 ? Math.round(price) : null,
    };
  }
  if (head === "me") {
    if (!isMeSheet(second)) return base("me");
    const field = decode(third);
    return {
      ...base("me"),
      meSheet: second,
      meField: isMeField(second, field) ? field : null,
    };
  }
  return base("home");
}

/**
 * 둘이 같이 보기로 받은 주소(#/together/<내용>)인가. 이 주소는 앱 탭이 아니라
 * 따로 그리는 읽기 전용 화면이라(main.tsx) parseRoute가 다루지 않는다.
 */
export function isTogetherHash(hash: string): boolean {
  return /^#\/?together(\/|$)/.test(hash);
}

/**
 * 청약 운영자 확인 화면 주소(#/ops)인가. 앱 탭이 아니라 따로 그리는
 * 화면이라(main.tsx) parseRoute가 다루지 않는다. 토큰이 없으면
 * 서버가 전부 401로 막으므로 주소 자체는 비밀이 아니다.
 */
export function isOpsHash(hash: string): boolean {
  return /^#\/?ops\/?$/.test(hash);
}

/** 홈 결론 화면 주소인가. 빈 주소도 홈이고, 영수증처럼 홈 위에 뜨는 주소는 아니다. */
export function isHomeHash(hash: string): boolean {
  const route = parseRoute(hash);
  return routeHash(route.tab, route.candidateId, route) === routeHash("home");
}

export function routeHash(
  tab: Tab,
  candidateId?: string | null,
  opts?: {
    findView?: FindView;
    waysPath?: GuidePath | null;
    cardId?: string | null;
    cardPath?: CardRoutePath | null;
    meSheet?: MeSheet | null;
    meField?: string | null;
    candidateField?: "areaSqm" | null;
    receipt?: boolean;
    receiptPriceMan?: number | null;
  },
): string {
  if (opts?.receipt) {
    return opts.receiptPriceMan
      ? `#/receipt/${Math.round(opts.receiptPriceMan)}`
      : "#/receipt";
  }
  if (opts?.cardId) {
    const path = opts.cardPath ?? opts.waysPath ?? "all";
    return `#/ways/${path}/${encodeURIComponent(opts.cardId)}`;
  }
  if (candidateId) {
    const field = opts?.candidateField === "areaSqm" ? "/areaSqm" : "";
    return `#/find/${encodeURIComponent(candidateId)}${field}`;
  }
  if (tab === "me" && isMeSheet(opts?.meSheet)) {
    const field = isMeField(opts.meSheet, opts.meField)
      ? `/${encodeURIComponent(opts.meField as string)}`
      : "";
    return `#/me/${opts.meSheet}${field}`;
  }
  if (
    tab === "find" &&
    (opts?.findView === "map" || opts?.findView === "jeonse" || opts?.findView === "deck")
  )
    return `#/find/${opts.findView}`;
  if (tab === "ways" && opts?.waysPath)
    return opts.waysPath === "cheongyak"
      ? "#/ways/cheongyak-guide"
      : `#/ways/${opts.waysPath}`;
  return `#/${tab}`;
}
