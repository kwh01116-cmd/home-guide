// 새 후보 찾기: 조건 → 검색 문구, 붙여넣은 매물 텍스트 분석.
// 플랫폼 수집·스크래핑은 하지 않는다. 사용자가 직접 본 매물을 붙여넣는 방식만 지원.
// 링크만 붙여넣은 경우에도 페이지를 열어 읽지 않는다. 도메인 등 링크 자체의
// 단서만 표시하고, 단지명·가격은 추정하지 않은 채 직접 입력을 안내한다.

import {
  addressMatchesEntry,
  entriesForSido,
  entryByName,
  entryFromAddress,
  GYEONGGI_ENTRIES,
  REGION_ENTRIES,
  regionLabel,
  SEOUL_ENTRIES,
  SIDO_FULL,
  SIDO_LABEL,
  SIDO_ORDER,
  sidoFromAddress,
  type RegionEntry,
  type Sido,
} from "./regions.ts";
import {
  classifyHousingType,
  housingTypeMatches,
  HOUSING_TYPE_LABELS,
  SELECTABLE_HOUSING_TYPES,
  type HousingType,
} from "./housingType.ts";
import type { CoordPrecision } from "./transport.ts";

export type { CoordPrecision } from "./transport.ts";

export interface SearchPrefs {
  /** 검색 시도. districts가 비면 이 시도 전역이다. */
  sido: Sido;
  /** 빈 배열 = sido 전역(그 시도 시군구 전부). */
  districts: string[];
  /** 찾기 예산 하한(만원). 0 = 하한 없음 (하한 칩이 없던 기존 저장 조건의 기본값). */
  budgetMinMan: number;
  /** 찾기 예산 상한(만원). 0 = 무관. */
  budgetMan: number;
  rooms: number;
  walkMin: number; // 0 = 무관
  avoids: string[];
  /** 주거 유형 선택. 빈 배열 = 전체 (유형 칩이 없던 기존 저장 조건의 기본값). */
  housingTypes: HousingType[];
}

export const SEOUL_DISTRICTS = SEOUL_ENTRIES.map((e) => e.name);
export const GYEONGGI_DISTRICTS = GYEONGGI_ENTRIES.map((e) => e.name);

/** 지역 표시 문구. 미선택이면 시도 전역으로 명시한다. */
export function districtLabel(districts: string[], sido: Sido = "seoul"): string {
  return regionLabel(sido, districts);
}

/**
 * 상담 문장에서 지역(시도·시군구·전역 여부)을 읽는다. 전국 시도명·
 * 시군구 표시이름·행정주소 형태를 보고, "부산 중구" 속 "중구"가 서울
 * 중구로 잡히지 않게 시도 맥락이 있으면 그 시도 안에서만 찾는다.
 * "광주"는 경기 맥락이 있을 때만 경기 광주시다.
 */
export function regionFromConsultText(t: string): {
  sido: Sido;
  districts: string[];
  regionAny: boolean;
} {
  const wholeSido = SIDO_ORDER.find((id) =>
    new RegExp(`${SIDO_LABEL[id]}\\s*(전역|전체|어디든|무관)`).test(t),
  );
  const contextSido = wholeSido ?? sidoFromAddress(t);
  const stemWord = (stem: string) =>
    stem.length >= 2 &&
    new RegExp(`${stem}(시|군|구)?(?=[\\s,·이나와과]|$)`).test(t);
  const matchesEntry = (e: RegionEntry): boolean => {
    if (t.includes(e.name)) return true;
    if (e.gu) {
      if (e.sido === "seoul") return stemWord(e.gu.replace(/구$/, ""));
      const cityStem = e.city.replace(/(특별시|광역시|특별자치시|시)$/, "");
      if (t.includes(e.gu) && (t.includes(e.city) || t.includes(cityStem)))
        return true;
      // 옛 표기 "광주광역시 동구"
      return e.sido === "jeonnamgwangju" && t.includes(e.gu) && /광주/.test(t);
    }
    const stem = e.city.replace(/(시|군)$/, "");
    if (stem === "광주")
      return /경기/.test(t) && /광주/.test(t) && !/광주광역시/.test(t);
    if (stem === "고성") return false; // 경남·강원 동명이라 수식 이름만 인정
    return stemWord(stem);
  };
  const pool = contextSido ? entriesForSido(contextSido) : REGION_ENTRIES;
  let matched = pool.filter(matchesEntry);
  if (
    !contextSido &&
    matched.some((e) => e.sido === "seoul") &&
    matched.some((e) => e.sido !== "seoul")
  ) {
    // 맥락 없이 서울 구와 타 지역이 섞이면 기존처럼 서울을 우선한다.
    matched = matched.filter((e) => e.sido === "seoul");
  }
  const sido: Sido = wholeSido ?? matched[0]?.sido ?? "seoul";
  const districts = matched
    .filter((e) => e.sido === sido)
    .sort(
      (a, b) =>
        t.indexOf(a.name.split(" ")[0]) - t.indexOf(b.name.split(" ")[0]),
    )
    .map((e) => e.name);
  return {
    sido,
    districts,
    regionAny: wholeSido !== undefined || /지역\s*무관/.test(t),
  };
}

export const AVOID_CHIPS = ["언덕", "저층", "복도식", "소규모 단지", "주차 부족", "북향"];

export function prefsFromChips(chips: string[]): SearchPrefs {
  const text = chips.join(" ");
  // 명시적 "무관" 칩이 있으면 기본값으로 되돌리지 않는다(값 편집 결과 보존).
  // 지역 칩: "지역 서울 전역" / "지역 부산 전역" / "지역 부산 중구·부산 동구".
  // 기존 저장 칩(서울 구 이름·서울/경기 전역)은 그대로 읽힌다(하위호환).
  const regionChip = chips.find((c) => c.startsWith("지역")) ?? "";
  // 전역 칩: "지역 부산 전역"처럼 시도 라벨로 읽는다. "지역 무관"은
  // 기존 저장 칩 호환으로 서울 전역이다.
  const wholeSido = SIDO_ORDER.find((id) =>
    new RegExp(`${SIDO_LABEL[id]}\\s*(전역|전체)`).test(regionChip),
  );
  // 시군구 칩은 "·"로 나열된 표시이름을 토큰 단위로 정확히 맞춘다.
  // 부분 문자열로 찾으면 "부산 중구" 속 "중구"가 서울 중구로도 잡힌다.
  const namedEntries = regionChip
    .replace(/^지역\s*/, "")
    .split("·")
    .map((token) => entryByName(token.trim()))
    .filter((e): e is NonNullable<typeof e> => Boolean(e));
  // 칩이 아닌 곳(상담 문장 등)에서 온 서울 구 이름도 기존처럼 읽는다.
  const seoulLoose = SEOUL_DISTRICTS.filter((d) =>
    chips.some((c) => c.includes(d.replace(/구$/, ""))),
  );
  const sido: Sido =
    wholeSido ??
    namedEntries[0]?.sido ??
    (/지역\s*무관/.test(text) ? "seoul" : "seoul");
  const districts = wholeSido
    ? []
    : namedEntries.length
      ? namedEntries.filter((e) => e.sido === sido).map((e) => e.name)
      : seoulLoose;
  const budget = text.match(/([\d.]+)\s*억/);
  const budgetManWon = text.match(/([\d,]+)\s*만원\s*이하/);
  // 하한 칩("예산 하한 49000만원")이 없는 기존 저장 조건은 하한 없음(0)으로
  // 읽는다 — 조건이 갑자기 좁아지지 않게.
  const budgetMinChip = text.match(/예산\s*하한\s*([\d,]+)\s*만원/);
  const budgetMan = /예산\s*무관/.test(text)
    ? 0
    : budgetManWon
      ? Number(budgetManWon[1].replace(/,/g, ""))
      : budget
        ? Math.round(Number(budget[1]) * 10_000)
        : 0;
  const budgetMinRaw = budgetMinChip
    ? Number(budgetMinChip[1].replace(/,/g, ""))
    : 0;
  const rooms = text.match(/방\s*(\d)/);
  const walk = text.match(/도보\s*(\d+)\s*분/);
  return {
    sido,
    districts,
    // 하한이 상한을 넘은 저장값은 상한까지로 맞춘다(빈 범위로 후보가
    // 전부 사라지지 않게).
    budgetMinMan:
      budgetMan > 0 && budgetMinRaw > budgetMan ? budgetMan : budgetMinRaw,
    budgetMan,
    rooms: /방\s*무관/.test(text) ? 0 : rooms ? Number(rooms[1]) : 0,
    walkMin: /도보\s*무관/.test(text) ? 0 : walk ? Number(walk[1]) : 0,
    avoids: [
      ...new Set([
        ...AVOID_CHIPS.filter((a) => text.includes(a)),
        // 상담에서 온 "소음 기피" 같은 확장 피할 조건도 잃지 않는다.
        ...chips
          .map((c) => c.match(/^(.+?)\s*기피$/)?.[1]?.trim())
          .filter((a): a is string => Boolean(a)),
      ]),
    ],
    // 유형 칩이 없는 기존 저장 조건은 전체([])로 읽는다 — 조건이 갑자기 좁아지지 않게.
    housingTypes: housingTypesFromChips(chips),
  };
}

function housingTypesFromChips(chips: string[]): HousingType[] {
  const chip = chips.find((c) => c.startsWith("유형 "));
  if (!chip || chip.includes("전체")) return [];
  return SELECTABLE_HOUSING_TYPES.filter((t) =>
    chip.includes(HOUSING_TYPE_LABELS[t]),
  );
}

/**
 * 검색 조건을 저장·동기화용 칩 문자열로 인코딩한다.
 * prefsFromChips(chipsFromPrefs(p))가 p로 돌아오는 것이 계약이다.
 */
export function chipsFromPrefs(p: SearchPrefs): string[] {
  const chips: string[] = [];
  chips.push(`지역 ${districtLabel(p.districts, p.sido ?? "seoul")}`);
  chips.push(
    p.budgetMan > 0
      ? p.budgetMan % 100 === 0
        ? `${trimEok(p.budgetMan)} 이하`
        : `${p.budgetMan}만원 이하`
      : "예산 무관",
  );
  if ((p.budgetMinMan ?? 0) > 0) chips.push(`예산 하한 ${p.budgetMinMan}만원`);
  chips.push(p.rooms > 0 ? `방 ${p.rooms}개` : "방 무관");
  chips.push(p.walkMin > 0 ? `역 도보 ${p.walkMin}분` : "역 도보 무관");
  const types = (p.housingTypes ?? []).filter((t) =>
    SELECTABLE_HOUSING_TYPES.includes(t),
  );
  chips.push(
    types.length
      ? `유형 ${types.map((t) => HOUSING_TYPE_LABELS[t]).join("·")}`
      : "유형 전체",
  );
  for (const a of p.avoids) chips.push(`${a} 기피`);
  return chips;
}

export function searchPhrase(p: SearchPrefs): string {
  const parts = [
    districtLabel(p.districts, p.sido ?? "seoul"),
    p.rooms > 0 ? `방${p.rooms}개` : "",
    (p.budgetMinMan ?? 0) > 0 && p.budgetMan > 0
      ? `${trimEok(p.budgetMinMan)}~${trimEok(p.budgetMan)}`
      : (p.budgetMinMan ?? 0) > 0
        ? `${trimEok(p.budgetMinMan)} 이상`
        : p.budgetMan > 0
          ? `${trimEok(p.budgetMan)} 이하`
          : "",
    p.walkMin > 0 ? `역 도보 ${p.walkMin}분 이내` : "",
    p.housingTypes?.length
      ? `${p.housingTypes.map((t) => HOUSING_TYPE_LABELS[t]).join("·")} 매매`
      : "아파트 매매",
    p.avoids.length ? `(${p.avoids.join("·")} 제외)` : "",
  ];
  return parts.filter(Boolean).join(" ");
}

/** 전세 경로용 검색 문구. 보증금 예산은 매매 예산과 달라 따로 받는다. */
export function jeonseSearchPhrase(p: SearchPrefs, depositBudgetMan: number): string {
  const parts = [
    districtLabel(p.districts, p.sido ?? "seoul"),
    p.rooms > 0 ? `방${p.rooms}개` : "",
    depositBudgetMan > 0 ? `보증금 ${trimEok(depositBudgetMan)} 이하` : "",
    p.walkMin > 0 ? `역 도보 ${p.walkMin}분 이내` : "",
    p.housingTypes?.length
      ? `${p.housingTypes.map((t) => HOUSING_TYPE_LABELS[t]).join("·")} 전세`
      : "아파트 전세",
    p.avoids.length ? `(${p.avoids.join("·")} 제외)` : "",
  ];
  return parts.filter(Boolean).join(" ");
}

export interface PlatformSearch {
  platform: string;
  /** 링크 버튼 문구 */
  label: string;
  href: string;
  /** 이 플랫폼 검색창에 붙여넣을 문구 (지역·유형·예산·방·도보 반영) */
  phrase: string;
  /** 무엇이 링크로 전달되고 무엇은 직접 맞춰야 하는지 정직하게 적는다 */
  note: string;
}

/**
 * 플랫폼별 찾기 링크·문구. 검색어 전달이 확인된 패턴(네이버부동산
 * /search/result/{검색어})만 검색어를 실어 보내고, 나머지는 홈/목록
 * 링크 + 복사 문구로 연결한다. 확인 안 된 검색 URL은 만들지 않는다.
 * 구가 여럿이면 네이버는 구별로 나눠 문구를 만든다(한 번에 한 구 검색).
 */
export function platformSearches(p: SearchPrefs): PlatformSearch[] {
  const typeLabel = p.housingTypes?.length
    ? p.housingTypes.map((t) => HOUSING_TYPE_LABELS[t]).join(" ")
    : "아파트";
  const sidoName = SIDO_LABEL[p.sido ?? "seoul"];
  const districts = p.districts.length ? p.districts : [sidoName];
  const naver = districts.map((d) => ({
    platform: "네이버부동산",
    label: `네이버부동산 ${d === sidoName ? `${sidoName} 전역` : d}`,
    href: `https://m.land.naver.com/search/result/${encodeURIComponent(`${d} ${typeLabel}`)}`,
    phrase: searchPhrase({ ...p, districts: d === sidoName ? [] : [d] }),
    note: "지역·유형은 검색어로 전달 · 예산·방·도보는 플랫폼 필터 적용",
  }));
  const phrase = searchPhrase(p);
  return [
    ...naver,
    {
      platform: "직방",
      label: "직방 아파트 목록",
      href: "https://www.zigbang.com/home/apt/item-catalog",
      phrase,
      note: "검색어 전달 링크 미확인 · 문구 복사 후 붙여넣기",
    },
    {
      platform: "호갱노노",
      label: "호갱노노 홈",
      href: "https://hogangnono.com/",
      phrase,
      note: "검색어 전달 링크 미확인 · 문구 복사 후 붙여넣기",
    },
    {
      platform: "아실",
      label: "아실 홈",
      href: "https://asil.kr/",
      phrase,
      note: "검색어 전달 링크 미확인 · 문구 복사 후 붙여넣기",
    },
  ];
}

function trimEok(man: number): string {
  const eok = man / 10_000;
  return `${Number.isInteger(eok) ? eok : eok.toFixed(2).replace(/0$/, "")}억`;
}

/* ------------------------------------------------------------------ */
/* 붙여넣기 파싱                                                        */
/* ------------------------------------------------------------------ */

export interface ParsedListing {
  // 기존 필드 (호환 유지)
  name: string;
  priceMan: number; // 만원. 못 찾으면 0
  areaSqm: number; // 전용면적 ㎡. 못 찾으면 0 (공급면적을 넣지 않는다)
  floor: string; // 예: "7층/15층", "저층"
  orientation: string; // 예: "남동향"
  rooms: number; // 못 찾으면 0
  walkMin: number; // 역 도보 분. 못 찾으면 0
  address: string;
  url: string;
  signals: string[]; // 확인이 필요한 단서·누락 안내
  // 확장 필드
  /** 입력 형태: 링크만 / 텍스트만 / 링크+텍스트 / 빈 입력 */
  sourceKind: "url" | "text" | "mixed" | "empty";
  /** 링크 도메인 (www 제외). 링크가 없으면 "" */
  sourceDomain: string;
  /** 알려진 매물 플랫폼 이름. 모르면 도메인, 링크 없으면 "" */
  sourceLabel: string;
  /** 링크 경로·쿼리에서 읽은 매물 번호(articleNo 등). 없으면 "" */
  sourceArticleId: string;
  baths: number; // 욕실 수. 못 찾으면 0
  supplyAreaSqm: number; // 공급면적 ㎡. 못 찾으면 0
  floorNum: number; // 해당 층 (지하는 음수). 못 찾으면 0
  totalFloors: number; // 총층. 못 찾으면 0
  stationName: string; // 예: "사당역". 못 찾으면 ""
  district: string; // 예: "관악구"
  dong: string; // 예: "봉천동"
  maintenanceFeeMan: number; // 월 관리비(만원). 못 찾으면 0
  moveIn: string; // 입주 단서 원문 요약. 없으면 ""
  parking: string; // 주차 단서 요약. 없으면 ""
  parkingPerHousehold: number; // 세대당 주차 대수. 못 찾으면 0
  structure: string; // 복도식/계단식/타워형/판상형 등. 없으면 ""
  terrain: string; // "언덕" | "평지" | ""
  hasTenant: boolean; // 세입자·임차 승계 단서
  hasLoan: boolean; // 융자·근저당 단서
  isUrgentSale: boolean; // 급매 주장 단서
  /** 거래 유형 단서. 전세·월세 매물을 매매가로 오인하지 않기 위해 구분한다. */
  tradeType: "매매" | "전세" | "월세" | "";
  depositMan: number; // 전세·월세 보증금(만원). 못 찾으면 0
  monthlyRentMan: number; // 월세(만원). 못 찾으면 0
  households: number; // 총세대수. 못 찾으면 0
  buildYear: number; // 사용승인·준공 연도. 못 찾으면 0
  /** 아직 비어 있어 직접 입력이 필요한 항목 이름들 */
  missingFields: string[];
}

const KNOWN_SOURCES: Array<[RegExp, string]> = [
  [/(^|\.)land\.naver\.com$/, "네이버부동산"],
  [/(^|\.)new\.land\.naver\.com$/, "네이버부동산"],
  [/(^|\.)zigbang\.com$/, "직방"],
  [/(^|\.)dabangapp\.com$/, "다방"],
  [/(^|\.)hogangnono\.com$/, "호갱노노"],
  [/(^|\.)zippoom\.com$/, "집품"],
  [/(^|\.)asil\.kr$/, "아실"],
  [/(^|\.)kbland\.kr$/, "KB부동산"],
  [/(^|\.)r114\.com$/, "부동산114"],
  [/(^|\.)mk\.co\.kr$/, "매경부동산"],
  [/(^|\.)hankyung\.com$/, "한경부동산"],
  [/(^|\.)etoday\.co\.kr$/, "이투데이부동산"],
  [/(^|\.)peterpanz\.com$/, "피터팬의 좋은방 구하기"],
  [/(^|\.)serve\.co\.kr$/, "부동산써브"],
  [/(^|\.)budongsan\.co\.kr$/, "부동산뱅크"],
];

/** 링크 도메인으로 출처 이름을 돌려준다. 링크가 아니거나 모르면 도메인/빈 문자열. */
export function listingSourceLabel(url: string): string {
  const host = hostOf(url);
  if (!host) return "";
  return KNOWN_SOURCES.find(([re]) => re.test(host))?.[1] ?? host;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

function articleIdOf(url: string): string {
  try {
    const u = new URL(url);
    for (const key of ["articleNo", "article_no", "itemId", "item_id", "id", "no", "idx"]) {
      const v = u.searchParams.get(key);
      if (v && /^[\w-]{3,}$/.test(v)) return v;
    }
    // 경로 끝의 긴 숫자 id (예: /articles/12345678)
    const seg = u.pathname.split("/").filter(Boolean).pop() ?? "";
    if (/^\d{5,}$/.test(seg)) return seg;
  } catch {
    /* 링크 형식이 아니면 무시 */
  }
  return "";
}

const toNum = (s: string) => Number(s.replace(/,/g, ""));

/**
 * 금액 표기를 만원 숫자로 바꾼다. 못 읽으면 0.
 * 예: "5억 6,500만원"→56500, "5.65억"→56500, "6억5천"→65000,
 *     "56,500만원"→56500, "56500"→56500(직접 입력용 맨숫자는 만원으로 본다)
 */
export function parsePriceMan(text: string): number {
  const t = text.replace(/\s+/g, " ").trim();
  const eok = t.match(/(\d+(?:\.\d+)?)\s*억(.*)$/);
  if (eok) {
    let man = Math.round(Number(eok[1]) * 10_000);
    // 억 뒤 꼬리: "6천5백만원" / "6,500만원" / "6500" / "5천" 모두 처리
    let rest = (eok[2] ?? "").trim();
    const units: Array<[RegExp, number]> = [
      [/^(\d[\d,]*)\s*천\s*(?:만\s*원|만원|만)?/, 1_000],
      [/^(\d[\d,]*)\s*백\s*(?:만\s*원|만원|만)?/, 100],
      [/^(\d[\d,]*)\s*십\s*(?:만\s*원|만원|만)?/, 10],
      [/^(\d[\d,]*)\s*(?:만\s*원|만원|만)/, 1],
      [/^(\d[\d,]*)(?![\d,])/, 1],
    ];
    for (let i = 0; i < 4 && rest; i++) {
      const hit = units.map(([re, mul]) => {
        const m = rest.match(re);
        return m ? { m, mul } : null;
      }).find(Boolean);
      if (!hit) break;
      man += toNum(hit.m[1]) * hit.mul;
      rest = rest.slice(hit.m[0].length).trim();
      // 꼬리가 가격과 무관한 문구로 이어지면 중단 (예: "5억 전용 84㎡")
      if (!/^\d/.test(rest)) break;
    }
    return man;
  }
  const manwon = t.match(/(\d[\d,]*)\s*만\s*원/);
  if (manwon) return toNum(manwon[1]);
  const bare = t.match(/^[\d,]+$/);
  if (bare) return toNum(bare[0]);
  return 0;
}

/** 금액 앞 맥락으로 매매가가 아닌 금액(전세·보증금·실거래·융자 등)을 거른다. */
function priceFromText(t: string): number {
  interface Cand { man: number; score: number; index: number }
  const cands: Cand[] = [];
  const push = (man: number, index: number, raw: string) => {
    if (man < 1_000 || man > 2_000_000) return; // 1천만원 미만/200억 초과는 매매가로 보지 않음
    const before = t.slice(Math.max(0, index - 16), index);
    const after = t.slice(index + raw.length, index + raw.length + 8);
    let score = 0;
    if (/(매매가|호가|가격|매매)\s*[:：]?\s*$/.test(before)) score += 3;
    else if (/(매매|호가)/.test(before)) score += 1;
    // 전세·보증금·월세·융자·대출·실거래·관리비에 붙은 금액은 매매가가 아니다
    if (/(전세|보증금|월세|융자|대출|근저당|실거래|관리비|장기수선)/.test(before)) score -= 5;
    if (/^(에|으로)?\s*(전세|보증금)/.test(after)) score -= 5;
    cands.push({ man, score, index });
  };

  for (const m of t.matchAll(
    /(\d+(?:\.\d+)?)\s*억(?:\s*\d[\d,]*\s*(?:천|백|십)?\s*(?:만\s*원|만원|만)?)*/g,
  )) {
    push(parsePriceMan(m[0]), m.index, m[0]);
  }
  for (const m of t.matchAll(/(\d[\d,]{3,})\s*만\s*원/g)) {
    // 억 표기에 이미 포함된 "…만원" 꼬리는 중복 후보로 넣지 않는다
    if (/억\s*$/.test(t.slice(Math.max(0, m.index - 12), m.index).replace(/[\d,.\s]+$/, ""))) continue;
    push(toNum(m[1]), m.index, m[0]);
  }
  cands.sort((a, b) => b.score - a.score || a.index - b.index);
  return cands.find((c) => c.score > -5)?.man ?? 0;
}

function areasFromText(t: string): { areaSqm: number; supplyAreaSqm: number; notes: string[] } {
  const notes: string[] = [];
  let areaSqm = 0;
  let supplyAreaSqm = 0;
  const PYEONG = 3.3058;
  const round1 = (n: number) => Math.round(n * 10) / 10;

  // "공급/전용 114.2/84.9㎡" 또는 "전용/공급 84.9/114.2㎡"
  const slash = t.match(/(공급|전용)\s*\/\s*(공급|전용)\s*([\d.]+)\s*\/\s*([\d.]+)\s*(?:㎡|m2|제곱)/i);
  if (slash) {
    const [first, second] = [Number(slash[3]), Number(slash[4])];
    if (slash[1] === "전용") { areaSqm = first; supplyAreaSqm = second; }
    else { supplyAreaSqm = first; areaSqm = second; }
  }

  if (!supplyAreaSqm) {
    const supply = t.match(/공급\s*(?:면적)?\s*[:：]?\s*([\d.]+)\s*(㎡|m2|제곱|평)/i);
    if (supply) {
      supplyAreaSqm = supply[2] === "평"
        ? round1(Number(supply[1]) * PYEONG)
        : Number(supply[1]);
    }
  }
  if (!areaSqm) {
    const excl = t.match(/전용\s*(?:면적)?\s*[:：]?\s*([\d.]+)[A-Za-z]?\s*(㎡|m2|제곱|평)/i)
      ?? t.match(/([\d.]+)[A-Za-z]?\s*(㎡|m2|제곱)\s*\(?\s*전용/i);
    if (excl) {
      areaSqm = excl[2] === "평" ? round1(Number(excl[1]) * PYEONG) : Number(excl[1]);
    }
  }
  // 라벨 없는 ㎡: 공급으로 이미 잡힌 값과 같으면 전용으로 중복 채택하지 않는다
  if (!areaSqm) {
    for (const m of t.matchAll(/([\d.]+)[A-Za-z]?\s*(?:㎡|m2|제곱)/gi)) {
      const v = Number(m[1]);
      if (v > 0 && v !== supplyAreaSqm) { areaSqm = v; break; }
    }
  }
  // 평 표기: "34평형"은 보통 공급 기준이라 전용으로 넣지 않는다
  if (!areaSqm && !supplyAreaSqm) {
    const pyeongType = t.match(/([\d.]+)\s*평형/);
    const barePyeong = t.match(/([\d.]+)\s*평(?![형])/);
    if (pyeongType) {
      supplyAreaSqm = round1(Number(pyeongType[1]) * PYEONG);
      notes.push("평형 표기는 공급 기준일 수 있습니다. 전용면적 확인이 필요합니다");
    } else if (barePyeong) {
      areaSqm = round1(Number(barePyeong[1]) * PYEONG);
      notes.push("평을 ㎡로 환산한 값입니다. 전용면적인지 확인이 필요합니다");
    }
  } else if (!areaSqm && supplyAreaSqm) {
    notes.push("공급면적만 확인됨 · 전용면적 직접 입력 필요");
  }
  return { areaSqm, supplyAreaSqm, notes };
}

function stationFromText(t: string): { stationName: string; walkMin: number; note: string } {
  // "사당역 도보 7분" / "2호선 사당역까지 도보 약 7분"
  const near = t.match(/([가-힣A-Za-z0-9]{1,12}역)(?:까지|에서)?\s*(?:도보로?|걸어서)\s*(?:약\s*)?(\d+)\s*분/);
  // "도보 7분 사당역" 순서
  const reversed = t.match(/(?:도보로?|걸어서)\s*(?:약\s*)?(\d+)\s*분[^가-힣]{0,4}([가-힣A-Za-z0-9]{1,12}역)/);
  const cleanStation = (raw: string) =>
    raw.replace(/^(?:\d+호선|지하철|인근|가까운|도보)/, "").trim();

  if (near && !/^(지하철역|전철역)$/.test(near[1])) {
    return { stationName: cleanStation(near[1]), walkMin: Number(near[2]), note: "" };
  }
  if (reversed && !/^(지하철역|전철역)$/.test(reversed[2])) {
    return { stationName: cleanStation(reversed[2]), walkMin: Number(reversed[1]), note: "" };
  }
  const walkOnly = t.match(/(?:역\s*)?(?:도보로?|걸어서)\s*(?:약\s*)?(\d+)\s*분/);
  const stationOnly = t.match(/(?:^|[\s,·/])([가-힣]{2,10}역)(?=[\s,·/]|$)/);
  const distOnly = t.match(/([가-힣]{2,10}역)(?:까지|에서)?\s*(?:약\s*)?(\d[\d,]*)\s*(m|미터)/);
  if (distOnly) {
    return {
      stationName: cleanStation(distOnly[1]),
      walkMin: walkOnly ? Number(walkOnly[1]) : 0,
      note: walkOnly ? "" : `역까지 ${distOnly[2]}m 표기만 있음 · 도보 시간 확인 필요`,
    };
  }
  return {
    stationName: stationOnly ? cleanStation(stationOnly[1]) : "",
    walkMin: walkOnly ? Number(walkOnly[1]) : 0,
    note: "",
  };
}

function addressFromText(t: string): { address: string; district: string; dong: string } {
  const entry = entryFromAddress(t);
  const district = entry?.name
    ?? t.match(/([가-힣]{2,4}구)(?=[\s,·]|$)/)?.[1]
    ?? "";
  // "101동" 같은 건물 동, "동향"은 주소 동이 아니다
  const dong = [...t.matchAll(/([가-힣]{1,6}동)(?=[\s,·]|$)/g)]
    .map((m) => m[1])
    .find((d) => !/^(동향|공동|이동|자동)$/.test(d)) ?? "";
  const lot = dong
    ? t.match(new RegExp(`${dong}\\s*(\\d+(?:-\\d+)?)(?:번지)?(?=[\\s,·]|$)`))?.[1] ?? ""
    : "";
  // 도로명주소: "관악로29길 12", "사당로 123-4"
  const road = t.match(/([가-힣0-9]{2,}(?:대로|로|길))\s*(\d+(?:-\d+)?)(?=[\s,·]|$)/);
  const detectedSido = entry?.sido ?? sidoFromAddress(t);
  const city = entry
    ? entry.gu && entry.city !== SIDO_FULL[entry.sido]
      ? `${SIDO_FULL[entry.sido]} ${entry.city}`
      : SIDO_FULL[entry.sido]
    : detectedSido
      ? SIDO_FULL[detectedSido]
      : "";
  // 구는 표시이름("성남 분당구"·"부산 중구") 대신 행정주소
  // ("경기도 성남시 분당구"·"부산광역시 중구")로 적는다. 서울 구는
  // 표시이름 자체가 구 이름이라 그대로 둔다.
  const districtPart =
    entry?.name === "세종시"
      ? ""
      : entry?.gu && entry.sido !== "seoul"
        ? entry.gu
        : district;

  const parts = road && !lot
    ? [city, districtPart, `${road[1]} ${road[2]}`]
    : [city, districtPart, dong, lot];
  return { address: parts.filter(Boolean).join(" "), district, dong };
}

function nameFromText(
  t: string,
  firstLine: string,
  district: string,
  dong: string,
): string {
  const labeled = t.match(/(?:단지명|아파트명|건물명|단지)\s*[:：]\s*([가-힣A-Za-z0-9· ]{2,30})/);
  if (labeled) return labeled[1].trim().slice(0, 40);

  const suffixed = t.match(/([가-힣A-Za-z0-9· ]{2,30}?(?:아파트|연립주택|연립|빌라|오피스텔|타운하우스|맨션))/);
  if (suffixed) {
    // 앞부분에 주소·가격 문구가 섞였으면 마지막 조각만 이름으로 본다
    let name = suffixed[1].split(/[,·/|]/).pop() ?? suffixed[1];
    name = name
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/[가-힣A-Za-z0-9]+역\s*(?:도보|걸어서)\s*(?:약\s*)?\d+\s*분/g, " ")
      .replace(/(?:도보|걸어서)\s*(?:약\s*)?\d+\s*분/g, " ")
      .replace(/서울특별시|서울시|인천광역시|경기도|부산광역시|대구광역시|대전광역시|울산광역시|세종특별자치시|강원특별자치도|충청북도|충청남도|전북특별자치도|전남광주통합특별시|광주광역시|전라남도|경상북도|경상남도|제주특별자치도/g, "")
      .replace(district, "")
      .replace(district.split(" ").pop() ?? "", "")
      .replace(`${district.split(" ")[0] ?? ""}시`, "")
      .replace(dong, "")
      .replace(/^(?:매매|급매|전세|신규|추천)\s*/g, "")
      .replace(/[가-힣0-9]+(?:대로|로|길)\s*\d+(?:-\d+)?/g, "") // 도로명주소 제거
      .replace(/\d+(?:-\d+)?(?:번지)?(?=\s)/g, "") // 번지 제거
      .replace(/\d+(?:\.\d+)?\s*(?:억|만원|㎡|평|층|호|동)\b/g, "")
      .replace(/^[\d\s,-]+/, "")
      .replace(/\s+/g, " ")
      .trim();
    if (name.length >= 2) return name.slice(0, 40);
  }

  // 접미사 없는 단지명: 첫 줄에서 면적타입(84A㎡)·가격·거래유형 토큰을
  // 걷어낸 나머지가 단지명처럼 보일 때만 채택한다. 예: "관악드림타운 84A㎡"
  const line = firstLine
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[\d.]+[A-Za-z]?\s*(?:㎡|m2|평형|평)/gi, " ")
    .replace(/\d+(?:\.\d+)?\s*억(?:\s*[\d,]+\s*(?:천|백|십)?\s*(?:만원|만)?)?/g, " ")
    .replace(/(?:매매|전세|월세|급매|신규|추천)\b/g, " ")
    .replace(/서울특별시|서울시|인천광역시|경기도|부산광역시|대구광역시|대전광역시|울산광역시|세종특별자치시|강원특별자치도|충청북도|충청남도|전북특별자치도|전남광주통합특별시|광주광역시|전라남도|경상북도|경상남도|제주특별자치도/g, " ")
    .replace(district, " ")
    .replace(district.split(" ").pop() ?? "", " ")
    .replace(`${district.split(" ")[0] ?? ""}시`, " ")
    .replace(dong, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (
    line.length >= 2 && line.length <= 30
    && /[가-힣]/.test(line)
    && !/https?:|도보|층|관리비|방\d|욕실|전용|공급|주소|가격/.test(line)
    && line !== district && line !== dong
  ) {
    return line.slice(0, 40);
  }
  return "";
}

/**
 * 키워드가 부정 표현 없이 언급됐는가. "융자금 없음"·"세입자 없음"·
 * "주차 부족하지 않음"을 위험 신호로 오인하지 않기 위해, 언급 뒤
 * 짧은 구간에 없음/아님/하지 않 등이 붙으면 부정으로 본다.
 */
function mentionedPositively(t: string, pattern: RegExp): boolean {
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
  for (const m of t.matchAll(new RegExp(pattern.source, flags))) {
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 10);
    if (/^\s*(?:금|권)?\s*(?:은|는|이|가|도)?\s*(?:없|아닙|아님|하지\s*않|무(?=[\s,·]|$))/.test(after)) {
      continue;
    }
    return true;
  }
  return false;
}

/** "전세 3억5천"·"보증금 5,000만원"처럼 라벨 뒤 금액(만원)을 읽는다. */
function amountAfterLabel(t: string, label: RegExp): number {
  const m = t.match(
    new RegExp(
      String.raw`(?:${label.source})\s*[:：]?\s*(\d+(?:\.\d+)?\s*억(?:\s*[\d,]+\s*(?:천|백|십)?\s*(?:만원|만)?)?|[\d,]+\s*(?:만원|만))`,
    ),
  );
  return m ? parsePriceMan(m[1]) : 0;
}

export function parseListing(text: string): ParsedListing {
  const raw = text ?? "";
  const url = raw.match(/https?:\/\/[^\s"'<>]+/)?.[0]?.replace(/[)\].,]+$/, "") ?? "";
  // 링크는 본문 분석에서 빼서 도메인·경로가 단지명으로 오인되지 않게 한다
  const body = url ? raw.replace(url, " ") : raw;
  const t = body.replace(/\s+/g, " ").trim();
  const firstLine = body.split("\n").map((s) => s.trim()).find(Boolean) ?? "";
  const signals: string[] = [];

  const sourceDomain = hostOf(url);
  const sourceLabel = listingSourceLabel(url);
  const sourceArticleId = articleIdOf(url);
  const sourceKind: ParsedListing["sourceKind"] =
    !url && !t ? "empty" : url && !t ? "url" : url ? "mixed" : "text";

  if (sourceKind === "url") {
    signals.push(
      `${sourceLabel || "링크"} 링크만으로는 단지명·가격을 알 수 없습니다. 매물 화면 텍스트를 함께 붙여넣거나 직접 입력하시기 바랍니다`,
    );
  }

  const priceMan = t ? priceFromText(t) : 0;

  const { areaSqm, supplyAreaSqm, notes: areaNotes } = t
    ? areasFromText(t)
    : { areaSqm: 0, supplyAreaSqm: 0, notes: [] as string[] };
  signals.push(...areaNotes);
  if (t && !areaSqm && !supplyAreaSqm) signals.push("면적 미확인");

  // 층: "7층/15층", "7/15층", "지하1층", "저층"
  let floorNum = 0;
  let totalFloors = 0;
  let floor = "";
  const floorPair = t.match(/(지하\s*)?(\d+)\s*층?\s*\/\s*(?:총\s*)?(\d+)\s*층/);
  const floorLabelPair = t.match(/(저층|중층|고층|최상층|탑층)\s*\/\s*(?:총\s*)?(\d+)\s*층/);
  const floorSingle = t.match(/(지하|지상)?\s*(\d+)\s*층/);
  if (floorPair) {
    floorNum = Number(floorPair[2]) * (floorPair[1] ? -1 : 1);
    totalFloors = Number(floorPair[3]);
    floor = `${floorPair[1] ? "지하" : ""}${floorPair[2]}층/${floorPair[3]}층`;
  } else if (floorLabelPair) {
    totalFloors = Number(floorLabelPair[2]);
    floor = `${floorLabelPair[1]}/${floorLabelPair[2]}층`;
    if (floorLabelPair[1] === "탑층") signals.push("탑층 표기 — 누수·단열 이력 확인 필요");
  } else if (floorSingle) {
    floorNum = Number(floorSingle[2]) * (floorSingle[1] === "지하" ? -1 : 1);
    floor = `${floorSingle[1] === "지하" ? "지하" : ""}${floorSingle[2]}층`;
    const total = t.match(/총\s*(\d+)\s*층/);
    if (total) { totalFloors = Number(total[1]); floor = `${floor}/${total[1]}층`; }
  } else {
    floor = t.match(/(저층|중층|고층|최상층|탑층)/)?.[1] ?? "";
    if (floor === "탑층") signals.push("탑층 표기 — 누수·단열 이력 확인 필요");
  }

  const orientation = t.match(/(남동향|남서향|북동향|북서향|정남향|남향|동향|서향|북향)/)?.[1]
    ?? (t.match(/향\s*[:：]?\s*(남동|남서|북동|북서|남|동|서|북)(?=[\s,·]|$)/)
      ? `${t.match(/향\s*[:：]?\s*(남동|남서|북동|북서|남|동|서|북)(?=[\s,·]|$)/)![1]}향`
      : "");
  if (orientation === "북향") signals.push("북향 — 채광 현장 확인 필요");

  // 방/욕실: "방3 화장실2", "3룸", "침실 3개", "방/욕실 3/2", 네이버 표 "방수/욕실수 3/2개"
  const roomBath = t.match(/방수?\s*\/\s*(?:욕실|화장실)수?\s*[:：]?\s*(\d)\s*\/\s*(\d)/);
  const rooms = roomBath
    ? Number(roomBath[1])
    : Number(
        t.match(/(?:방수|침실수)\s*[:：]?\s*(\d)/)?.[1]
          ?? t.match(/(?:방|침실)\s*(\d)\s*(?:개|룸)?/)?.[1]
          ?? t.match(/(\d)\s*룸/)?.[1]
          ?? 0,
      );
  const baths = roomBath
    ? Number(roomBath[2])
    : Number(
        t.match(/(?:욕실수|화장실수)\s*[:：]?\s*(\d)/)?.[1]
          ?? t.match(/(?:욕실|화장실)\s*(\d)\s*(?:개)?/)?.[1]
          ?? 0,
      );

  const { stationName, walkMin, note: stationNote } = stationFromText(t);
  if (stationNote) signals.push(stationNote);
  if (t && !walkMin && !stationNote) signals.push("역 도보 정보 없음");

  const { address, district, dong } = addressFromText(t);
  const name = t ? nameFromText(t, firstLine, district, dong) : "";

  // 관리비: "관리비 월 18만원", "관리비 18.5만원", "월평균 관리비 182,000원"
  const fee = t.match(/관리비\s*(?:는|은)?\s*(?:월\s*(?:평균\s*)?)?(?:약\s*)?(\d+(?:\.\d+)?)\s*만\s*원?/);
  const feeWon = fee
    ? null
    : t.match(/관리비\s*(?:는|은)?\s*(?:월\s*(?:평균\s*)?)?(?:약\s*)?([\d,]{5,})\s*원/);
  const maintenanceFeeMan = fee
    ? Number(fee[1])
    : feeWon
      ? Math.round((toNum(feeWon[1]) / 10_000) * 10) / 10
      : 0;
  const households = Number(
    (t.match(/(?:총\s*)?세대수\s*[:：]?\s*([\d,]+)\s*세대/)?.[1] ?? "0").replace(/,/g, ""),
  );
  const buildYear = Number(
    t.match(/사용승인일?\s*[:：]?\s*((?:19|20)\d{2})/)?.[1]
      ?? t.match(/준공\s*[:：]?\s*((?:19|20)\d{2})/)?.[1]
      ?? t.match(/((?:19|20)\d{2})\s*년\s*준공/)?.[1]
      ?? 0,
  );
  if (/장기수선충당금/.test(t)) signals.push("장기수선충당금 언급 — 정산 주체 확인 필요");

  // 입주·세입자·융자·급매 신호
  const moveInMatch = t.match(
    /(즉시\s*입주(?:\s*가능)?|입주\s*협의|입주\s*가능일?\s*[:：]?\s*[\d./년월일 ]{0,14}|공실|주인\s*거주|세입자\s*거주|임차인\s*거주|전세\s*안고|전세\s*승계)/,
  );
  const moveIn = moveInMatch ? moveInMatch[1].replace(/\s+/g, " ").trim() : "";
  const hasTenant = mentionedPositively(
    t,
    /세입자|임차인|전세\s*안고|전세\s*승계|임차\s*승계/,
  );
  const hasLoan = mentionedPositively(t, /융자|근저당|담보대출/);
  const isUrgentSale = /급매|급처분|시세보다\s*(?:싸|저렴)|가격\s*인하|호가\s*인하/.test(t);

  if (isUrgentSale) signals.push("급매 주장 — 실거래로 검증 필요");
  if (/전세/.test(t) && /매매/.test(t) && !hasTenant) {
    signals.push("매매·전세 동시 표기 — 임차 승계 확인");
  }
  if (hasTenant) signals.push("세입자 거주·승계 단서 — 만기·명도 일정 확인");
  if (hasLoan) signals.push("융자·근저당 언급 — 등기부 확인");
  if (/공실/.test(t)) signals.push("공실 표기 — 즉시 입주 가능 여부 확인");
  if (mentionedPositively(t, /누수|결로|곰팡이/)) signals.push("누수·결로 언급 — 이력·보수 범위 확인 필요");
  if (/엘리베이터\s*(?:없음|무)|승강기\s*(?:없음|무)/.test(t)) signals.push("엘리베이터 없음 표기");
  if (/재건축|리모델링/.test(t)) signals.push("재건축·리모델링 언급 — 추진 단계·분담금 확인 필요");

  // 언덕/평지, 구조, 주차 단서
  const terrain = /언덕|경사|고지대|오르막/.test(t)
    ? "언덕"
    : /평지|평탄/.test(t) ? "평지" : "";
  if (terrain === "언덕") signals.push("언덕·경사 단서 — 실제 경사 확인 필요");

  const structure = t.match(/(복도식|계단식|타워형|판상형|혼합식)/)?.[1] ?? "";
  if (structure === "복도식") signals.push("복도식 — 방음·프라이버시 확인 필요");

  const parkingPerHousehold = Number(
    t.match(/세대당\s*(?:주차\s*)?(\d+(?:\.\d+)?)\s*대/)?.[1]
      ?? t.match(/주차\s*[:：]?\s*세대당\s*(\d+(?:\.\d+)?)/)?.[1]
      ?? t.match(/(\d+(?:\.\d+)?)\s*대\s*\/\s*세대/)?.[1]
      ?? 0,
  );
  const parkingShort = mentionedPositively(t, /주차\s*(?:부족|어려움|힘듦|불편)/);
  const parkingTotal = t.match(/주차\s*(?:총\s*)?(\d[\d,]*)\s*대/)?.[1] ?? "";
  const parking = [
    parkingPerHousehold ? `세대당 ${parkingPerHousehold}대` : "",
    parkingTotal ? `총 ${parkingTotal}대` : "",
    parkingShort ? "주차 부족 언급" : "",
    /주차\s*(?:여유|넉넉|편리)/.test(t) ? "주차 여유 언급" : "",
    /기계식\s*주차/.test(t) ? "기계식 주차" : "",
  ].filter(Boolean).join(" · ");
  if (parkingPerHousehold > 0 && parkingPerHousehold < 1) {
    signals.push(`세대당 주차 ${parkingPerHousehold}대 — 주차난 가능성 확인 필요`);
  }
  if (parkingShort) signals.push("주차 부족 언급 — 야간 주차 상황 확인 필요");

  // 거래 유형: 전세·월세 매물의 보증금을 매매가로 오인하지 않는다.
  const depositMan = amountAfterLabel(t, /전세\s*보증금|보증금|전세/);
  const monthlyRentMan = amountAfterLabel(t, /월세/);
  const tradeType: ParsedListing["tradeType"] = priceMan
    ? "매매"
    : monthlyRentMan > 0
      ? "월세"
      : depositMan > 0 && /전세/.test(t)
        ? "전세"
        : /매매/.test(t)
          ? "매매"
          : "";
  if (t && !priceMan && tradeType === "전세") {
    signals.push(
      `전세 매물로 보여요. 보증금 ${depositMan.toLocaleString()}만원은 매매가가 아닙니다 — 매수 후보로 넣으려면 매매가 직접 입력이 필요합니다`,
    );
  } else if (t && !priceMan && tradeType === "월세") {
    signals.push(
      `월세 매물로 보여요. 보증금 ${depositMan.toLocaleString()}만원·월세 ${monthlyRentMan.toLocaleString()}만원은 매매가가 아니에요`,
    );
  } else if (t && !priceMan) {
    signals.push("가격 미확인 · 직접 입력 필요");
  }
  if (priceMan && depositMan > 0 && hasTenant) {
    signals.push(
      `전세 보증금 ${depositMan.toLocaleString()}만원 승계 단서 — 갭(매매가−보증금)·만기 확인 필요`,
    );
  }

  if (t && !url) signals.push("원본 링크 없음 — 매물 실존 확인 필요");

  const missingFields = [
    !name && "단지명",
    !priceMan && "가격",
    !areaSqm && "전용면적",
    !address && "주소",
    !walkMin && "역 도보",
  ].filter((v): v is string => Boolean(v));

  return {
    name, priceMan, areaSqm, floor, orientation, rooms, walkMin, address, url, signals,
    sourceKind, sourceDomain, sourceLabel, sourceArticleId,
    baths, supplyAreaSqm, floorNum, totalFloors,
    stationName, district, dong, maintenanceFeeMan,
    moveIn, parking, parkingPerHousehold, structure, terrain,
    hasTenant, hasLoan, isUrgentSale, missingFields,
    tradeType, depositMan, monthlyRentMan, households, buildYear,
  };
}

/* ------------------------------------------------------------------ */
/* 주소 지오코딩 (키 없는 공개 Nominatim)                                */
/* ------------------------------------------------------------------ */

export interface GeocodeResult {
  lat: number;
  lng: number;
  displayName: string;
  /**
   * 좌표 정밀도. 주소·단지 단위로 잡히면 "address",
   * 동 중심점 수준이면 "dong", 구 중심점 수준이면 "district".
   * dong/district 좌표로는 역 거리를 계산하지 않는다.
   */
  precision: CoordPrecision;
}

/** 지오코딩 검색 단계. 단계가 내려갈수록 좌표는 중심점에 가까워진다. */
export type GeocodeAttemptKind = "address" | "dong" | "district";

/**
 * 검색 단계와 Nominatim 결과 종류로 정밀도를 정한다.
 * 주소로 검색했어도 결과가 행정구역(동·구 등)이면 중심점으로 강등한다.
 */
export function classifyGeocodePrecision(
  attemptKind: GeocodeAttemptKind,
  result: { class?: string; type?: string; addresstype?: string },
): CoordPrecision {
  const addressType = (result.addresstype ?? "").toLowerCase();
  const type = (result.type ?? "").toLowerCase();
  const cls = (result.class ?? "").toLowerCase();
  const districtTypes = new Set([
    "city_district", "borough", "county", "city", "town", "state",
    "province", "region", "municipality",
  ]);
  const dongTypes = new Set([
    "suburb", "neighbourhood", "neighborhood", "quarter", "village",
    "hamlet", "isolated_dwelling",
  ]);
  if (districtTypes.has(addressType)) return "district";
  if (dongTypes.has(addressType)) return "dong";
  if (cls === "boundary" && type === "administrative") {
    // 행정구역 경계 중심점. 단계가 주소였어도 동 이하로 본다.
    return attemptKind === "district" ? "district" : "dong";
  }
  return attemptKind;
}

/**
 * Nominatim에 묻는 순서표. 제안 단지·담은 집·추가 화면이 함께 물어도
 * 앱 전체에서 1.1초에 한 번만 나가게 한다(이용 정책: 초당 1회 이하).
 */
let nextAskAt = 0;
async function waitMyTurn(): Promise<void> {
  const now = Date.now();
  const at = Math.max(now, nextAskAt);
  nextAskAt = at + 1_100;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

/**
 * 서비스가 답을 안 하면(거절·오류·시간 초과) 앱이 스스로 묻는 것은 1분 쉰다.
 * 답 없는 곳에 제안 단지 수십 곳을 줄줄이 물으면 더 오래 막힐 수 있다.
 * 사람이 버튼을 눌러 묻는 것은 막지 않는다.
 */
const REST_MS = 60_000;
let restUntil = 0;

export interface GeocodeOptions {
  timeoutMs?: number;
  addressOnly?: boolean;
  skipDistrict?: boolean;
  /** 사람이 누른 것이 아니라 앱이 스스로 묻는다. 답 없는 동안 쉰다. */
  auto?: boolean;
}

export interface GeocodeAnswer {
  found: GeocodeResult | null;
  /** 서비스가 끝까지 답했는가. false면 "없는 곳"이 아니라 "모르는 곳"이다. */
  answered: boolean;
}

/**
 * 주소를 좌표로 바꾼다. 실패·타임아웃·범위 밖 좌표면 null.
 *
 * 호출 규칙: 사용자가 버튼을 누르거나 지도를 열었을 때만 호출한다.
 * 입력 중 자동완성·주기 호출 금지 (Nominatim 이용 정책: 초당 1회 이하).
 * 간격은 waitMyTurn이 지킨다. 찾은 좌표는 저장해 다시 묻지 않는다
 * (제안 단지는 App의 로컬 캐시, 담은 집은 후보에 저장).
 * 매물 페이지를 읽어오는 스크래핑과는 무관하며, 주소 문자열만 질의한다.
 */
export async function geocodeAddress(
  address: string,
  options?: GeocodeOptions,
): Promise<GeocodeResult | null> {
  return (await askGeocoder(address, options)).found;
}

/** geocodeAddress와 같지만, 못 찾은 것과 답이 없던 것을 나눠 알려준다. */
export async function askGeocoder(
  address: string,
  options?: GeocodeOptions,
): Promise<GeocodeAnswer> {
  const raw = (address ?? "").replace(/\s+/g, " ").trim();
  if (!raw) return { found: null, answered: true };

  // 실측: "서울특별시 … , 대한민국" 형태는 Nominatim에서 빈 결과가 나온다.
  // "관악구 봉천동" / "봉천동 관악구 서울" 형태가 맞는다. 번지까지는 잘 안 잡혀
  // 동 단위 근사 좌표가 될 수 있다 (UI에서 근사 표기 + 결과 주소 확인 필요).
  const cleaned = raw
    .replace(/서울특별시/g, "서울")
    .replace(/,?\s*(대한민국|한국|Korea)\s*$/i, "")
    .trim();
  const entry = entryFromAddress(cleaned);
  const district = entry?.name ?? "";
  const sidoName = entry ? SIDO_LABEL[entry.sido] : "서울";
  const dong = cleaned.match(/([가-힣]{1,6}동)(?=[\s,·]|$)/)?.[1] ?? "";
  const attemptList: Array<{ query: string; kind: GeocodeAttemptKind }> = [
    { query: cleaned, kind: "address" },
    {
      query: cleaned.replace(/\s*\d+(?:-\d+)?(?:번지)?\s*$/, "").trim(),
      kind: "address",
    },
    {
      query: dong && district ? `${dong} ${district} ${sidoName}` : "",
      kind: "dong",
    },
    { query: district ? `${district} ${sidoName}` : "", kind: "district" },
  ];
  const attempts = attemptList.filter(
    (a, i, arr) =>
      a.query &&
      // addressOnly: 동·구 중심점 폴백 없이 주소 단위만 (지도 핀용).
      // 중심점 좌표로 핀을 찍으면 단지 위치인 것처럼 보인다.
      (!options?.addressOnly || a.kind === "address") &&
      // skipDistrict: 구 중심점은 핀으로 쓰지 않으므로 묻지도 않는다.
      (!options?.skipDistrict || a.kind !== "district") &&
      arr.findIndex((b) => b.query === a.query) === i,
  );

  const noAnswer: GeocodeAnswer = { found: null, answered: false };
  for (const attempt of attempts) {
    if (options?.auto && Date.now() < restUntil) return noAnswer;
    await waitMyTurn();
    if (options?.auto && Date.now() < restUntil) return noAnswer;
    const params = new URLSearchParams({
      q: attempt.query,
      format: "jsonv2",
      limit: "1",
      countrycodes: "kr",
      "accept-language": "ko",
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 8_000);
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`geocoder ${res.status}`);
      const data: unknown = await res.json();
      restUntil = 0;
      if (!Array.isArray(data) || data.length === 0) continue;
      const first = data[0] as {
        lat?: string;
        lon?: string;
        display_name?: string;
        class?: string;
        type?: string;
        addresstype?: string;
      };
      const lat = Number(first.lat);
      const lng = Number(first.lon);
      if (!isKoreaCoord(lat, lng)) continue;
      return {
        found: {
          lat,
          lng,
          displayName: first.display_name ?? raw,
          precision: classifyGeocodePrecision(attempt.kind, first),
        },
        answered: true,
      };
    } catch {
      // 거절·네트워크 실패·시간 초과. 다른 형태로 물어도 같으니 그만 묻는다.
      restUntil = Date.now() + REST_MS;
      return noAnswer;
    } finally {
      clearTimeout(timer);
    }
  }
  return { found: null, answered: true };
}

function isKoreaCoord(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng)
    && lat >= 33 && lat <= 39.5 && lng >= 124 && lng <= 132;
}

/* ------------------------------------------------------------------ */
/* 중복 감지                                                            */
/* ------------------------------------------------------------------ */

/** 후보·초안 공통의 구조적 타입. data.ts의 Candidate를 import하지 않아 순환을 피한다. */
export interface CandidateLike {
  id?: string;
  name?: string;
  priceMan?: number;
  areaSqm?: number;
  address?: string;
  url?: string;
  sourceId?: string;
}

export type ListingDraftLike = CandidateLike;

/**
 * 단지명 비교용 정규화: 공백·기호 제거, 소문자화,
 * "아파트/연립/빌라/오피스텔" 같은 접미사를 떼어 "무학"과 "무학아파트"를 같게 본다.
 */
export function normalizeName(name: string): string {
  return (name ?? "")
    .toLowerCase()
    .replace(/\(주\)|주식회사/g, "")
    .replace(/[\s·・.,\-_/()[\]]/g, "")
    .replace(/(아파트|연립주택|연립|빌라|오피스텔|타운하우스|맨션|단지)$/, "");
}

export interface DuplicateMatch<T extends CandidateLike = CandidateLike> {
  candidate: T;
  /** high: 같은 매물일 가능성이 큼 / possible: 같은 단지일 수 있어 확인 필요 */
  level: "high" | "possible";
  reasons: string[];
}

/** 같은 단지·같은 링크 후보를 모두 찾는다. 경고 표시용이며 자동 병합하지 않는다. */
export function findDuplicates<T extends CandidateLike>(
  candidates: readonly T[],
  draft: ListingDraftLike,
): Array<DuplicateMatch<T>> {
  const draftName = normalizeName(draft.name ?? "");
  const draftUrl = (draft.url ?? draft.sourceId ?? "").trim();
  const matches: Array<DuplicateMatch<T>> = [];

  for (const candidate of candidates) {
    if (draft.id && candidate.id === draft.id) continue; // 자기 자신 수정 중
    const reasons: string[] = [];
    let level: "high" | "possible" | null = null;

    const candUrl = (candidate.url ?? candidate.sourceId ?? "").trim();
    if (draftUrl && candUrl && draftUrl === candUrl) {
      reasons.push("원본 링크 동일");
      level = "high";
    }

    const candName = normalizeName(candidate.name ?? "");
    const sameName = draftName.length >= 2 && candName.length >= 2
      && (draftName === candName || draftName.includes(candName) || candName.includes(draftName));
    if (sameName) {
      reasons.push("단지명 동일");
      level = level ?? "possible";

      const price = draft.priceMan ?? 0;
      const candPrice = candidate.priceMan ?? 0;
      if (price > 0 && candPrice > 0) {
        if (price === candPrice) { reasons.push("가격도 동일"); level = "high"; }
        else if (Math.abs(price - candPrice) / candPrice <= 0.01) {
          reasons.push("가격 거의 동일");
          level = "high";
        }
      }
      const area = draft.areaSqm ?? 0;
      const candArea = candidate.areaSqm ?? 0;
      if (area > 0 && candArea > 0 && Math.abs(area - candArea) <= 1) {
        reasons.push("전용면적도 동일");
        level = "high";
      }
    } else if (
      draft.address && candidate.address
      && draft.address.replace(/\s/g, "") === candidate.address.replace(/\s/g, "")
      && (draft.priceMan ?? 0) > 0 && draft.priceMan === candidate.priceMan
    ) {
      reasons.push("주소·가격 동일");
      level = "possible";
    }

    if (level) matches.push({ candidate, level, reasons });
  }
  return matches.sort((a, b) => (a.level === b.level ? 0 : a.level === "high" ? -1 : 1));
}

/** 가장 유력한 중복 후보 하나만 돌려준다. 없으면 null. */
export function findDuplicate<T extends CandidateLike>(
  candidates: readonly T[],
  draft: ListingDraftLike,
): DuplicateMatch<T> | null {
  return findDuplicates(candidates, draft)[0] ?? null;
}

/* ------------------------------------------------------------------ */
/* 입력 검증                                                            */
/* ------------------------------------------------------------------ */

export interface DraftLike extends CandidateLike {
  rooms?: number;
  baths?: number;
  walkMin?: number;
  stationWalkMin?: number;
  maintenanceFeeMan?: number;
  lat?: number;
  lng?: number;
}

/**
 * 후보 초안 검증. 에러 메시지 배열을 돌려준다 (빈 배열 = 통과).
 * 필수: 단지명, 가격. 나머지는 입력된 경우에만 범위 검사한다.
 */
export function validateDraft(draft: DraftLike): string[] {
  const errors: string[] = [];
  const name = (draft.name ?? "").trim();
  if (!name) errors.push("단지명 입력 필요");
  else if (name.length > 60) errors.push("단지명은 60자 이하입니다");

  const price = draft.priceMan ?? 0;
  if (!Number.isFinite(price) || price <= 0) errors.push("가격 입력 필요");
  else if (price < 1_000) errors.push("가격이 너무 낮습니다. 만원 단위인지 확인이 필요합니다 (예: 5억 = 50000)");
  else if (price > 2_000_000) errors.push("가격이 너무 높습니다. 만원 단위인지 확인이 필요합니다 (200억 초과)");

  const area = draft.areaSqm ?? 0;
  if (area !== 0 && (!Number.isFinite(area) || area < 10 || area > 500)) {
    errors.push("전용면적 비정상 범위 (10~500㎡). 평 입력 시 ㎡로 바꿔 입력 필요");
  }

  const walk = draft.walkMin ?? draft.stationWalkMin ?? 0;
  if (walk !== 0 && (!Number.isFinite(walk) || walk < 0 || walk > 60)) {
    errors.push("역 도보 시간 비정상 범위 (0~60분)");
  }

  const rooms = draft.rooms ?? 0;
  if (rooms !== 0 && (!Number.isInteger(rooms) || rooms < 1 || rooms > 10)) {
    errors.push("방 개수 비정상 범위 (1~10개)");
  }
  const baths = draft.baths ?? 0;
  if (baths !== 0 && (!Number.isInteger(baths) || baths < 1 || baths > 6)) {
    errors.push("욕실 개수 비정상 범위 (1~6개)");
  }

  const fee = draft.maintenanceFeeMan ?? 0;
  if (fee !== 0 && (!Number.isFinite(fee) || fee < 0 || fee > 500)) {
    errors.push("관리비 비정상 범위 (월 0~500만원)");
  }

  const hasLat = draft.lat !== undefined && draft.lat !== 0;
  const hasLng = draft.lng !== undefined && draft.lng !== 0;
  if (hasLat !== hasLng) {
    errors.push("좌표는 위도·경도 함께 입력 필요");
  } else if (hasLat && hasLng && !isKoreaCoord(draft.lat as number, draft.lng as number)) {
    errors.push("좌표가 한국 범위 밖입니다. 위도·경도 순서 확인이 필요합니다");
  }

  return errors;
}

export function brokerQuestions(name: string): string {
  return [
    `[${name || "매물"} 문의]`,
    "1. 지금도 거래 가능한 매물인가요? 확인일자는 언제인가요?",
    "2. 같은 단지·같은 평형 최근 실거래가 얼마인가요?",
    "3. 세입자 거주 여부와 만기, 명도 일정은 어떻게 되나요?",
    "4. 융자·근저당이 있나요? 등기부등본 확인 가능한가요?",
    "5. 관리비와 장기수선충당금은 월 얼마인가요?",
    "6. 주차 대수와 세대당 주차는 어떻게 되나요?",
    "7. 누수·결로·곰팡이 이력이 있나요?",
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* 검색 조건 필터 (목록·지도 공통)                                      */
/* ------------------------------------------------------------------ */

export interface FilterCandidateLike {
  name?: string;
  areaSqm?: number;
  priceMan?: number;
  rooms?: number;
  stationWalkMin?: number;
  address?: string;
  hill?: boolean | null;
  floor?: string;
  orientation?: string;
  strength?: string;
  weakness?: string;
  detail?: { verdict?: string; neighborhood?: string; risk?: string };
}

/** 언덕 여부: 명시값 우선, 없으면 강점·약점·동네 설명의 표기로 추정, 그래도 없으면 null. */
export function hillOfCandidate(c: FilterCandidateLike): boolean | null {
  if (typeof c.hill === "boolean") return c.hill;
  const text = [c.strength, c.weakness, c.detail?.neighborhood, c.detail?.verdict]
    .filter(Boolean)
    .join(" ");
  if (/평지|평탄/.test(text) && !/언덕|급경사|경사/.test(text.replace(/평지|평탄/g, ""))) {
    return false;
  }
  if (/언덕|급경사|오르막|고지대/.test(text)) return true;
  if (/평지|평탄/.test(text)) return false;
  return null;
}

/** 조건 실패·미확인 코드. text는 표시 전용이고 분기는 code로만 한다. */
export type PrefsMatchCode =
  | "match:region-outside"
  | "match:region-unknown"
  | "match:over-budget"
  | "match:under-budget-min"
  | "match:budget-min-unknown"
  | "match:rooms-unknown"
  | "match:rooms-short"
  | "match:walk-unknown"
  | "match:walk-over"
  | "match:hill"
  | "match:hill-unknown"
  | "match:low-floor"
  | "match:floor-unknown"
  | "match:north-facing"
  | "match:orientation-unknown"
  | "match:housing-type-unknown"
  | "match:housing-type-mismatch";

export interface PrefsMatchItem {
  code: PrefsMatchCode;
  text: string;
}

export interface PrefsMatch {
  /** 확정 위반이 없으면 true (미확인은 통과시키되 unknowns에 남긴다) */
  matches: boolean;
  /** 확정 위반 사유 */
  failures: PrefsMatchItem[];
  /** 정보가 없어 판정 못 한 조건 */
  unknowns: PrefsMatchItem[];
}

/**
 * 후보가 검색 조건에 맞는지 판정한다.
 * 방·도보·언덕·지역이 미입력이면 숨기지 않고 미확인으로 표시한다
 * (정보 없음으로 후보를 지우면 사용자가 왜 사라졌는지 알 수 없다).
 */
export function candidateMatchesPrefs(
  c: FilterCandidateLike,
  p: SearchPrefs,
): PrefsMatch {
  const failures: PrefsMatchItem[] = [];
  const unknowns: PrefsMatchItem[] = [];

  {
    const address = c.address ?? "";
    const sido = p.sido ?? "seoul";
    const addressEntry = entryFromAddress(address);
    if (p.districts.length > 0) {
      const selected = p.districts
        .map((d) => entryByName(d))
        .filter((e): e is NonNullable<typeof e> => Boolean(e));
      if (selected.some((e) => addressMatchesEntry(address, e))) {
        // 통과
      } else if (addressEntry || sidoFromAddress(address)) {
        failures.push({ code: "match:region-outside", text: `지역 ${p.districts.join("·")} 밖` });
      } else {
        unknowns.push({ code: "match:region-unknown", text: "지역 미확인" });
      }
    } else if (addressEntry) {
      // 전역: 같은 시도면 통과, 다른 시도면 위반
      if (addressEntry.sido !== sido)
        failures.push({ code: "match:region-outside", text: `${districtLabel([], sido)} 밖` });
    } else if (sidoFromAddress(address) === sido) {
      // 시도 전역 통과
    } else if (sidoFromAddress(address)) {
      failures.push({ code: "match:region-outside", text: `${districtLabel([], sido)} 밖` });
    } else {
      unknowns.push({ code: "match:region-unknown", text: "지역 미확인" });
    }
  }
  if (p.budgetMan > 0 && (c.priceMan ?? 0) > p.budgetMan) {
    failures.push({ code: "match:over-budget", text: "예산 초과" });
  }
  if ((p.budgetMinMan ?? 0) > 0) {
    if (!c.priceMan)
      unknowns.push({ code: "match:budget-min-unknown", text: "가격 미확인" });
    else if (c.priceMan < p.budgetMinMan)
      failures.push({ code: "match:under-budget-min", text: "예산 하한 미만" });
  }
  if (p.rooms > 0) {
    if (!c.rooms) unknowns.push({ code: "match:rooms-unknown", text: "방 수 미확인" });
    else if (c.rooms < p.rooms)
      failures.push({ code: "match:rooms-short", text: `방 ${c.rooms}개` });
  }
  if (p.walkMin > 0) {
    if (!c.stationWalkMin)
      unknowns.push({ code: "match:walk-unknown", text: "역 도보 미확인" });
    else if (c.stationWalkMin > p.walkMin)
      failures.push({ code: "match:walk-over", text: `역 도보 ${c.stationWalkMin}분` });
  }
  if (p.avoids.includes("언덕")) {
    const hill = hillOfCandidate(c);
    if (hill === true) failures.push({ code: "match:hill", text: "언덕" });
    else if (hill === null)
      unknowns.push({ code: "match:hill-unknown", text: "언덕 여부 미확인" });
  }
  if (p.avoids.includes("저층")) {
    const floor = c.floor ?? "";
    if (/저층/.test(floor) || /^[12]층/.test(floor))
      failures.push({ code: "match:low-floor", text: "저층" });
    else if (!floor) unknowns.push({ code: "match:floor-unknown", text: "층 미확인" });
  }
  if (p.avoids.includes("북향")) {
    const orientation = c.orientation ?? "";
    if (orientation.includes("북"))
      failures.push({ code: "match:north-facing", text: "북향" });
    else if (!orientation)
      unknowns.push({ code: "match:orientation-unknown", text: "향 미확인" });
  }
  if (p.housingTypes && p.housingTypes.length > 0) {
    const cls = classifyHousingType(c.name ?? "", c.areaSqm);
    if (cls.type === "unknown")
      unknowns.push({ code: "match:housing-type-unknown", text: "주거 유형 미확인" });
    else if (!housingTypeMatches(cls, p.housingTypes))
      failures.push({ code: "match:housing-type-mismatch", text: `유형 ${cls.label}` });
  }
  return { matches: failures.length === 0, failures, unknowns };
}

/* ------------------------------------------------------------------ */
/* 후보 추가 초안 자동 저장                                             */
/* ------------------------------------------------------------------ */

export const ADD_DRAFT_KEY = "home-guide:add-draft:v1";

export interface AddDraftSnapshot {
  v: 1;
  mode: "link" | "text" | "manual";
  paste: string;
  link: string;
  priceText: string;
  tradeText: string;
  /** Draft 본체. 형태 검증은 호출 쪽에서 필드별로 한다. */
  draft: Record<string, unknown>;
  savedAt: string;
}

/** 저장된 초안 JSON을 안전하게 읽는다. 깨졌거나 빈 초안이면 null. */
export function parseAddDraftSnapshot(raw: string | null): AddDraftSnapshot | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const v = value as Record<string, unknown>;
    if (typeof v.draft !== "object" || v.draft === null) return null;
    const str = (x: unknown) => (typeof x === "string" ? x : "");
    const snapshot: AddDraftSnapshot = {
      v: 1,
      mode: v.mode === "link" || v.mode === "manual" ? v.mode : "text",
      paste: str(v.paste),
      link: str(v.link),
      priceText: str(v.priceText),
      tradeText: str(v.tradeText),
      draft: v.draft as Record<string, unknown>,
      savedAt: str(v.savedAt),
    };
    const d = snapshot.draft;
    const hasContent =
      snapshot.paste.trim() ||
      snapshot.link.trim() ||
      snapshot.priceText.trim() ||
      (typeof d.name === "string" && d.name.trim()) ||
      (typeof d.address === "string" && d.address.trim()) ||
      (typeof d.memo === "string" && d.memo.trim());
    return hasContent ? snapshot : null;
  } catch {
    return null;
  }
}
