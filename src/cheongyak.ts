// 청약 대시보드 순수 로직 — 오늘 결론·마감 온도계·7일 일정·지역 히트·
// D-day 앵커·가격 막대·담기 저장. 화면(supplyPanels)과 테스트가 공유한다.
// 운영 프로토콜(v2.0) 규칙:
// - 마감 임박 = 접수 마감 D-3부터. 결론·필터·정렬이 같은 기준을 쓴다.
// - D-day는 앵커(접수 시작/접수 마감)를 라벨에 붙인다. 접수기간은
//   특별공급·순위 중 가장 이른 시작~가장 늦은 마감까지 합친 기간이라
//   구분별 일정은 원문 확인이 필요하다(화면 고지).
// - 집계 숫자는 분모(표시 중 공고 수)와 함께만 낸다. 이 모듈은 분모를
//   같이 돌려주고, 화면이 병기한다.

import type { ApplyhomeNotice } from "./rents";

/** 청약홈 공급지역명 17개(광주·전남 분리 유지 — regions.ts 실측 주석 참고). */
export const APPLYHOME_AREAS = [
  "서울", "경기", "인천",
  "부산", "대구", "광주", "대전", "울산", "세종",
  "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주",
] as const;

/** 마감 임박 기준(일). 프로토콜 §3.2 — 서버 분류와 같은 값이어야 한다. */
export const CLOSING_SOON_DAYS = 3;

export function dayDiffISO(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      (24 * 60 * 60 * 1000),
  );
}

export function addDaysISO(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

type NoticeDates = Pick<
  ApplyhomeNotice,
  "status" | "receiptBegin" | "receiptEnd"
> &
  Partial<
    Pick<ApplyhomeNotice, "winnerDate" | "contractBegin" | "contractEnd">
  >;

function shortDate(d: string): string {
  return `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;
}

/**
 * D-day 앵커 라벨. 서버 statusLabel과 같은 규칙을 클라이언트 오늘(KST)
 * 기준으로 다시 계산한다 — 화면을 열어 둔 채 자정을 넘겨도 어긋나지 않게.
 */
export function noticeDdayLabel(notice: NoticeDates, today: string): string {
  const { receiptBegin, receiptEnd } = notice;
  if (!receiptBegin && !receiptEnd) return "접수 일정 미확인";
  if (receiptBegin && receiptEnd && receiptBegin > receiptEnd) {
    return "접수 일정 확인 필요";
  }
  if (receiptBegin && today < receiptBegin) {
    const d = dayDiffISO(today, receiptBegin);
    return d === 1 ? "내일 접수 시작" : `접수 시작 D-${d}`;
  }
  if (receiptEnd && today > receiptEnd) {
    if (notice.winnerDate && notice.winnerDate >= today) {
      const d = dayDiffISO(today, notice.winnerDate);
      return d === 0
        ? "오늘 당첨자 발표"
        : `발표 대기 · 발표 ${shortDate(notice.winnerDate)} (D-${d})`;
    }
    const contractEnd = notice.contractEnd ?? notice.contractBegin;
    if (contractEnd && contractEnd >= today) {
      const begin = notice.contractBegin;
      return begin && begin > today
        ? `계약 대기 · 계약 ${shortDate(begin)}부터 (D-${dayDiffISO(today, begin)})`
        : `계약 기간 · ${begin ? `${shortDate(begin)}~` : ""}${shortDate(contractEnd)}`;
    }
    return "접수 종료";
  }
  if (receiptEnd) {
    const left = dayDiffISO(today, receiptEnd);
    if (left === 0) return "오늘 접수 마감";
    if (left === 1) return "내일 접수 마감";
    return receiptBegin
      ? `접수 마감 D-${left}`
      : `접수 마감 D-${left} · 시작일 미확인`;
  }
  return "접수 중 · 마감일 미확인";
}

/** 마감 온도계 구간. 접수 중 공고의 마감까지 남은 날 기준. */
export interface ThermometerBucket {
  id:
    | "today"
    | "tomorrow"
    | "soon"
    | "open"
    | "upcoming"
    | "waiting"
    | "unknown";
  label: string;
  count: number;
}

export function closingThermometer(
  notices: NoticeDates[],
  today: string,
): { buckets: ThermometerBucket[]; total: number } {
  const buckets: ThermometerBucket[] = [
    { id: "today", label: "오늘 마감", count: 0 },
    { id: "tomorrow", label: "내일 마감", count: 0 },
    { id: "soon", label: `2~${CLOSING_SOON_DAYS}일 안 마감`, count: 0 },
    // 온도계 접수 중 구간은 마감 임박(오늘~D-3)을 뺀 나머지다.
    // 접수 중 전체 건수는 화면 KPI·상태 칩에서 임박을 포함해 센다.
    { id: "open", label: "접수 중 · 임박 제외", count: 0 },
    { id: "upcoming", label: "접수 예정", count: 0 },
    { id: "waiting", label: "발표·계약 대기", count: 0 },
    { id: "unknown", label: "일정 미확인", count: 0 },
  ];
  const byId = new Map(buckets.map((b) => [b.id, b]));
  for (const n of notices) {
    const { receiptBegin, receiptEnd } = n;
    if (!receiptBegin && !receiptEnd) {
      byId.get("unknown")!.count += 1;
      continue;
    }
    // 마감일이 임박 구간(오늘~D-3)이면 접수 시작 전이어도 마감 구간으로
    // 센다. 7일 일정표의 날짜별 마감 건수와 같은 기준이어야 숫자가
    // 갈리지 않는다(내일 시작해 내일 마감하는 공고 등).
    if (receiptEnd) {
      const left = dayDiffISO(today, receiptEnd);
      if (left >= 0 && left <= CLOSING_SOON_DAYS) {
        if (left === 0) byId.get("today")!.count += 1;
        else if (left === 1) byId.get("tomorrow")!.count += 1;
        else byId.get("soon")!.count += 1;
        continue;
      }
      if (left < 0) {
        // 접수 종료 후 발표·계약이 남으면 대기, 모두 끝났으면 미확인
        // 구간에 섞지 않고 대기로도 세지 않는다(담은 종료 공고는
        // 온도계 분모에 넣지 않는 것이 화면 규칙이다).
        const waiting =
          (n.winnerDate && n.winnerDate >= today) ||
          ((n.contractEnd ?? n.contractBegin) &&
            (n.contractEnd ?? n.contractBegin)! >= today);
        byId.get(waiting ? "waiting" : "unknown")!.count += 1;
        continue;
      }
    }
    if (receiptBegin && today < receiptBegin) {
      byId.get("upcoming")!.count += 1;
    } else {
      byId.get("open")!.count += 1;
    }
  }
  return { buckets, total: notices.length };
}

/** 오늘부터 7일 일정 스트립 — 날짜별 접수 시작/마감 건수. */
export interface WeekDay {
  date: string;
  /** "오늘" | "내일" | 요일 한 글자 */
  label: string;
  /** "12.21" */
  short: string;
  starts: number;
  ends: number;
}

const WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"];

export function weekStrip(notices: NoticeDates[], today: string): WeekDay[] {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDaysISO(today, i);
    const weekday =
      WEEKDAY_LABELS[new Date(`${date}T00:00:00Z`).getUTCDay()];
    return {
      date,
      label: i === 0 ? "오늘" : i === 1 ? "내일" : weekday,
      short: `${Number(date.slice(5, 7))}.${Number(date.slice(8, 10))}`,
      starts: notices.filter((n) => n.receiptBegin === date).length,
      ends: notices.filter((n) => n.receiptEnd === date).length,
    };
  });
}

/** 지역 히트 타일 — 17개 지역 고정 순서, 0건도 표시한다(분모 왜곡 방지). */
export function areaHeat(
  notices: Pick<ApplyhomeNotice, "areaName">[],
): { area: string; count: number; ratio: number }[] {
  const counts = new Map<string, number>();
  for (const n of notices) {
    if (n.areaName) counts.set(n.areaName, (counts.get(n.areaName) ?? 0) + 1);
  }
  const max = Math.max(1, ...counts.values());
  return APPLYHOME_AREAS.map((area) => ({
    area,
    count: counts.get(area) ?? 0,
    ratio: (counts.get(area) ?? 0) / max,
  }));
}

/**
 * 가격 막대 비율(0~1). 분양가 범위(min~max)를 채우고, 상한(capMan)이
 * 있으면 눈금 위치를 준다. 상한은 계약금 10% 가정으로 닿는 분양가
 * (현금×10) 같은 파생값이라 화면이 가정을 병기해야 한다.
 */
export function priceBarRatios(
  notice: Pick<ApplyhomeNotice, "minPriceMan" | "maxPriceMan">,
  capMan: number | null,
): { fillRatio: number; overRatio: number; capRatio: number | null } | null {
  const { minPriceMan, maxPriceMan } = notice;
  if (minPriceMan === null || maxPriceMan === null || maxPriceMan <= 0) {
    return null;
  }
  const scale = Math.max(maxPriceMan, capMan ?? 0) * 1.08;
  const capRatio = capMan !== null && capMan > 0 ? capMan / scale : null;
  const fillEnd = capMan !== null ? Math.min(maxPriceMan, capMan) : maxPriceMan;
  return {
    fillRatio: Math.min(1, fillEnd / scale),
    overRatio:
      capMan !== null && maxPriceMan > capMan
        ? Math.min(1, maxPriceMan / scale) - Math.min(1, capMan / scale)
        : 0,
    capRatio,
  };
}


/**
 * 날짜만으로 상태 재계산. 서버 목록에서 빠진 담은 공고 스냅샷을
 * 오늘 기준으로 다시 분류할 때 쓴다(서버 분류와 같은 규칙).
 */
export function deriveNoticeStatus(
  notice: NoticeDates,
  today: string,
): ApplyhomeNotice["status"] {
  const { receiptBegin, receiptEnd } = notice;
  if (!receiptBegin && !receiptEnd) return "unknown";
  if (receiptBegin && receiptEnd && receiptBegin > receiptEnd) return "unknown";
  if (receiptBegin && today < receiptBegin) return "upcoming";
  if (receiptEnd && today > receiptEnd) {
    const waiting =
      (notice.winnerDate && notice.winnerDate >= today) ||
      ((notice.contractEnd ?? notice.contractBegin) &&
        (notice.contractEnd ?? notice.contractBegin)! >= today);
    return waiting ? "waiting" : "closed";
  }
  if (receiptEnd) {
    return dayDiffISO(today, receiptEnd) <= CLOSING_SOON_DAYS
      ? "closing"
      : "open";
  }
  return "open";
}

/** 상태 섹션 순서·라벨. 목록을 상태별로 나눌 때 쓴다. */
export const APPLYHOME_SECTIONS = [
  { id: "closing", label: "마감 임박", note: "접수 마감 D-3 이내" },
  { id: "open", label: "접수 중", note: "마감 임박 제외 구간" },
  { id: "upcoming", label: "접수 예정", note: "접수 시작 전" },
  { id: "unknown", label: "일정 미확인", note: "접수 일정 확인 필요" },
  { id: "waiting", label: "발표·계약 대기", note: "접수 종료 · 발표·계약 일정 남음" },
  { id: "closed", label: "접수 종료", note: "담은 공고만 표시" },
] as const;

export type ApplyhomeSectionId = (typeof APPLYHOME_SECTIONS)[number]["id"];

/**
 * 공고를 상태 섹션으로 나눈다. 입력 순서를 섹션 안에서 유지하고,
 * 빈 섹션은 뺀다. 섹션 건수는 입력(필터 후) 기준이다.
 */
export function groupNoticesBySection<T extends Pick<ApplyhomeNotice, "status">>(
  notices: T[],
): { id: ApplyhomeSectionId; label: string; note: string; notices: T[] }[] {
  return APPLYHOME_SECTIONS.map((section) => ({
    ...section,
    notices: notices.filter((n) => n.status === section.id),
  })).filter((section) => section.notices.length > 0);
}

/**
 * 유형 분포 — 데이터에 실제로 있는 값만 센다. categoryLabel(APT 분양·
 * 무순위·잔여세대·오피스텔·도시형)과 houseTypeName(민영·국민 등)을
 * 각각 세며, 공공분양·민간임대 같은 없는 구분은 만들지 않는다.
 * 한 공고가 두 축에 모두 잡힐 수 있어 합계는 공고 수와 다를 수 있다.
 */
export function typeCounts(
  notices: Pick<ApplyhomeNotice, "categoryLabel" | "houseTypeName">[],
): { type: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const n of notices) {
    for (const type of new Set([n.categoryLabel, n.houseTypeName].filter(Boolean))) {
      counts.set(type, (counts.get(type) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}

/** 상태 칩 건수. 접수 중(open)은 마감 임박을 포함한다. */
export function statusCounts(
  notices: Pick<ApplyhomeNotice, "status" | "category">[],
): Record<string, number> {
  const count = (status: string) =>
    notices.filter((n) => n.status === status).length;
  return {
    all: notices.length,
    closing: count("closing"),
    open: count("open") + count("closing"),
    upcoming: count("upcoming"),
    waiting: count("waiting"),
    unknown: count("unknown"),
    remndr: notices.filter((n) => n.category === "remndr").length,
  };
}

/** 가장 가까운 접수 마감 공고. 마감일이 오늘 이후인 것 중 가장 이른 것. */
export function nearestClosing<T extends NoticeDates>(notices: T[], today: string): T | null {
  const candidates = notices.filter(
    (n) => n.receiptEnd !== null && n.receiptEnd >= today,
  );
  candidates.sort(
    (a, b) =>
      (a.receiptEnd as string).localeCompare(b.receiptEnd as string) ||
      (a.receiptBegin ?? "9999-12-31").localeCompare(
        b.receiptBegin ?? "9999-12-31",
      ),
  );
  return candidates[0] ?? null;
}

/* ---------------- 담기(★) ---------------- */

/**
 * 담은 공고 키 목록. localStorage가 원본이고, 로그인 시 기존 extra
 * 동기화(auth.tsx EXTRA_KEYS)에 실려 계정 동기화된다.
 */
export const CHEONGYAK_SAVED_KEY = "home-guide:cheongyak-saved:v1";

export function parseSavedKeys(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((v): v is string => typeof v === "string" && v.length > 0))];
  } catch {
    return [];
  }
}

export function toggleSavedKey(keys: string[], key: string): string[] {
  return keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key];
}

/**
 * 담은 공고 스냅샷. 접수·발표·계약이 모두 끝나 서버 목록에서 빠진
 * 담은 공고도 담은 것만 보기에서 유지하기 위한 기기 저장본이다.
 * 숫자는 담은 시점 기관 제공값이라 화면이 그 사실을 병기한다.
 */
export const CHEONGYAK_SAVED_NOTICES_KEY =
  "home-guide:cheongyak-saved-notices:v1";

export function parseSavedNotices(raw: string | null): ApplyhomeNotice[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (v): v is ApplyhomeNotice =>
        typeof v === "object" &&
        v !== null &&
        typeof (v as ApplyhomeNotice).name === "string" &&
        typeof (v as ApplyhomeNotice).houseManageNo === "string",
    );
  } catch {
    return [];
  }
}
