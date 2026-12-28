// 청약 대시보드 순수 로직 — 오늘 결론·마감 온도계·7일 일정·지역 히트·
// D-day 앵커·가격 막대·담기 저장. 화면(supplyPanels)과 테스트가 공유한다.
// 운영 프로토콜(v2.0) 규칙:
// - 마감 임박 = 접수 중이고 접수 마감 D-3부터. 결론·필터·정렬이 같은
//   기준을 쓴다. 아직 시작 안 한 공고는 마감이 가까워도 접수 예정이다.
// - 같은 라벨은 화면 어디서든 같은 숫자다. 온도계·상태 칩·섹션·KPI는
//   상태(status) 하나로 세고, 마감 임박을 뺀 접수 중 구간은 "마감
//   여유"로 라벨을 구분한다(접수 중 전체 = 마감 임박 + 마감 여유).
// - D-day는 앵커(접수 시작/접수 마감)를 라벨에 붙인다. 접수기간은
//   특별공급·순위 중 가장 이른 시작~가장 늦은 마감까지 합친 기간이라
//   구분별 일정은 원문 확인이 필요하다(화면 고지).
// - 화면에는 숫자만 낸다. 분모·구간 정의·포함 기준 같은 내부 집계
//   설명은 사용자 화면에 병기하지 않는다(Kim 지시 2026-12-22).

import type { ApplyhomeNotice } from "./rents";
import { formatDateShort, formatDday, formatDdayLabel } from "./format.ts";

/** 청약홈 공급지역명 17개(광주·전남 분리 유지 — regions.ts 실측 주석 참고). */
export const APPLYHOME_AREAS = [
  "서울", "경기", "인천",
  "부산", "대구", "광주", "대전", "울산", "세종",
  "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주",
] as const;

/** 마감 임박 기준(일). 프로토콜 §3.2 — 서버 분류와 같은 값이어야 한다. */
export const CLOSING_SOON_DAYS = 3;

/** 갱신 지연 경고 기준(시간). 마지막 수집 성공이 이보다 오래면 크게 알린다. */
export const COLLECT_DELAYED_HOURS = 2;
/** 목록을 내리고 청약홈 링크만 보여주는 기준(시간). */
export const COLLECT_STALE_HOURS = 24;

/** ISO 시각 → KST "12.26 09:30" (format.ts 좁은 자리형). 깨진 값이면 null. */
export function kstDateTimeLabel(iso: string | null): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const kst = new Date(ms + 9 * 60 * 60 * 1000);
  const hh = String(kst.getUTCHours()).padStart(2, "0");
  const min = String(kst.getUTCMinutes()).padStart(2, "0");
  return `${kst.getUTCMonth() + 1}.${kst.getUTCDate()} ${hh}:${min}`;
}

export type CollectFreshness = "fresh" | "delayed" | "stale" | "never";

/** 변경 감지로 숨긴 필드의 화면 이름. 서버 APPLYHOME_FIELD_LABELS와 같은 값. */
export const APPLYHOME_HIDDEN_FIELD_LABELS: Record<string, string> = {
  receiptPhases: "접수 일정",
  winnerDate: "당첨자 발표일",
  contractBegin: "계약 시작일",
  contractEnd: "계약 종료일",
  totalHouseholds: "공급세대",
  houseTypeDetails: "주택형별 세대·금액",
  minPriceMan: "분양가",
  maxPriceMan: "분양가",
};

/**
 * 수집 신선도 판정(PR #52 선별 이식 A블록). collectedAt은 마지막 수집
 * 성공 시각(ISO). 2시간 이내 fresh, 2시간 초과 delayed(경고 크게),
 * 24시간 초과 stale(목록 대신 청약홈 링크만), 기록 없음 never.
 * 읽기 경로 전환(E블록)부터 서버 판정과 같은 기준으로 쓴다.
 */
export function collectFreshness(
  collectedAt: string | null,
  nowMs: number = Date.now(),
): CollectFreshness {
  if (!collectedAt) return "never";
  const ms = Date.parse(collectedAt);
  if (!Number.isFinite(ms)) return "never";
  const ageMs = nowMs - ms;
  if (ageMs > COLLECT_STALE_HOURS * 60 * 60 * 1000) return "stale";
  if (ageMs > COLLECT_DELAYED_HOURS * 60 * 60 * 1000) return "delayed";
  return "fresh";
}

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

// 좁은 자리 날짜는 format.ts 규칙 하나로 통일(D2).
const shortDate = formatDateShort;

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
    return formatDdayLabel(d, "접수 시작");
  }
  if (receiptEnd && today > receiptEnd) {
    if (notice.winnerDate && notice.winnerDate >= today) {
      const d = dayDiffISO(today, notice.winnerDate);
      return d === 0
        ? "오늘 당첨자 발표"
        : `발표 대기 · 발표 ${shortDate(notice.winnerDate)} (${formatDday(d)})`;
    }
    const contractEnd = notice.contractEnd ?? notice.contractBegin;
    if (contractEnd && contractEnd >= today) {
      const begin = notice.contractBegin;
      return begin && begin > today
        ? `계약 대기 · 계약 ${shortDate(begin)}부터 (${formatDday(dayDiffISO(today, begin))})`
        : `계약 기간 · ${begin ? `${shortDate(begin)}~` : ""}${shortDate(contractEnd)}`;
    }
    return "접수 종료";
  }
  if (receiptEnd) {
    const left = dayDiffISO(today, receiptEnd);
    // 서버 statusLabel과 같은 문장 유지: 오늘/내일 마감은 시작일 미확인을 붙이지 않는다.
    if (left <= 1 || receiptBegin) return formatDdayLabel(left, "접수 마감");
    return `${formatDdayLabel(left, "접수 마감")} · 시작일 미확인`;
  }
  return "접수 중 · 마감일 미확인";
}

/**
 * 마감 온도계 구간. 상태(status)를 그대로 나눈 것이라 구간 합이 전체와
 * 같고, 접수 예정·발표·계약 대기·일정 미확인은 상태 칩·섹션과 같은
 * 숫자가 된다. 마감 임박만 마감까지 남은 날로 다시 나눈다.
 */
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
    // 마감 임박을 뺀 접수 중 구간. KPI·상태 칩의 "접수 중"은 임박을
    // 포함하므로 같은 라벨을 쓰면 숫자가 갈려 보인다.
    { id: "open", label: "마감 여유", count: 0 },
    { id: "upcoming", label: "접수 예정", count: 0 },
    { id: "waiting", label: "발표·계약 대기", count: 0 },
    { id: "unknown", label: "일정 미확인", count: 0 },
  ];
  const byId = new Map(buckets.map((b) => [b.id, b]));
  for (const n of notices) {
    // 날짜가 아니라 상태로 센다. 내일 시작해 내일 마감하는 공고는 아직
    // 접수 전이라 접수 예정이다. 마감일로 먼저 세면 접수 예정 숫자가
    // 상태 칩과 갈리고 마감 구간 합이 마감 임박과 맞지 않는다
    // (2026-12-22 라이브 무순위 2곳, Kim 지적).
    switch (n.status) {
      case "closing": {
        // 마감 임박을 오늘/내일/2~3일로 나눈다. 조회 뒤 자정을 넘겨
        // 남은 날이 구간 밖이어도 임박 합이 칩 숫자와 같아야 하므로
        // 가장 가까운 구간에 넣는다.
        const left = n.receiptEnd ? dayDiffISO(today, n.receiptEnd) : 2;
        if (left <= 0) byId.get("today")!.count += 1;
        else if (left === 1) byId.get("tomorrow")!.count += 1;
        else byId.get("soon")!.count += 1;
        break;
      }
      case "open":
      case "upcoming":
      case "waiting":
      case "unknown":
        byId.get(n.status)!.count += 1;
        break;
      default:
        // 접수 종료(closed) 공고는 서버 목록에서 빠지고 담은 것만
        // 보기에만 남는다. 온도계 입력에 섞이면 일정 미확인으로 세어
        // 구간 합을 전체와 맞춘다.
        byId.get("unknown")!.count += 1;
    }
  }
  return { buckets, total: notices.length };
}

/**
 * 오늘부터 7일 일정 스트립 — 날짜별 접수 시작/마감 건수.
 * 마감(ends)은 이미 접수가 시작된 공고만 센다. 아직 시작 안 한 공고는
 * 그날 마감하더라도 시작(starts) 쪽에만 들어간다. 그래야 일정표
 * "내일 마감"이 온도계·목록 카드의 "내일 마감"과 같은 숫자가 된다
 * (2026-12-22 감사 P0: 내일 시작해 내일 마감하는 무순위 2곳 때문에
 * 온도계 6 vs 일정표 8로 갈려 보였다). 그날 시작해 그날 마감하는
 * 건수는 endsSameDay로 따로 내어 접근성 라벨에서만 밝힌다.
 */
export interface WeekDay {
  date: string;
  /** "오늘" | "내일" | 요일 한 글자 */
  label: string;
  /** "12.21" (format.ts 좁은 자리형) */
  short: string;
  starts: number;
  /** 그날 마감하는 공고 중 이미 접수 중인 것(온도계와 같은 기준) */
  ends: number;
  /** 그날 시작해 그날 마감하는 공고(아직 접수 전이라 ends에 없음) */
  endsSameDay: number;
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
      short: formatDateShort(date),
      starts: notices.filter((n) => n.receiptBegin === date).length,
      ends: notices.filter(
        (n) =>
          n.receiptEnd === date &&
          (n.receiptBegin === null || n.receiptBegin <= today),
      ).length,
      endsSameDay: notices.filter(
        (n) =>
          n.receiptBegin === date && n.receiptEnd === date && date > today,
      ).length,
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

/**
 * 상태 섹션 순서·라벨. 목록을 상태별로 나눌 때 쓴다. 접수 중 중 마감
 * 임박을 뺀 구간은 온도계와 같은 "마감 여유"로 적는다. "접수 중"은
 * 임박을 포함한 KPI·상태 칩 숫자의 라벨이다.
 */
export const APPLYHOME_SECTIONS = [
  { id: "closing", label: "마감 임박" },
  { id: "open", label: "마감 여유" },
  { id: "upcoming", label: "접수 예정" },
  { id: "unknown", label: "일정 미확인" },
  { id: "waiting", label: "발표·계약 대기" },
  { id: "closed", label: "접수 종료" },
] as const;

export type ApplyhomeSectionId = (typeof APPLYHOME_SECTIONS)[number]["id"];

/**
 * 공고를 상태 섹션으로 나눈다. 입력 순서를 섹션 안에서 유지하고,
 * 빈 섹션은 뺀다. 섹션 건수는 입력(필터 후) 기준이다.
 */
export function groupNoticesBySection<T extends Pick<ApplyhomeNotice, "status">>(
  notices: T[],
): { id: ApplyhomeSectionId; label: string; notices: T[] }[] {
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

/**
 * 상태 칩 건수. 접수 중(open)은 마감 임박을 포함한다. 온도계·섹션의
 * "마감 여유" 구간과 더하면 접수 중 숫자가 된다.
 */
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
