// 청약 대시보드 순수 로직 — 오늘 결론·마감 온도계·7일 일정·지역 히트·
// D-day 앵커·가격 범위 막대·담기 저장·수집 신선도. 화면(supplyPanels)과
// 테스트가 공유한다.
// 운영 프로토콜 출시판 v1 규칙:
// - 마감 임박 = 접수 중 구분의 마감 D-3부터. 결론·필터·정렬이 같은 기준.
// - D-day는 가장 가까운 구분의 시작/마감을 라벨에 붙인다
//   (예: "특별공급 마감 D-1", "1순위 해당지역 내일 시작").
//   라벨 없는 D-day는 만들지 않는다. 서버 applyhomeNoticeStatus와 같은 규칙.
// - 집계 숫자는 분모(표시 중 공고 수)와 함께만 낸다.
// - 수집 신선도: 마지막 수집 성공 2시간 초과면 갱신 지연 경고,
//   24시간 초과(또는 수집 기록 없음)면 목록 대신 청약홈 링크만 보여준다.

import type { ApplyhomeNotice, ApplyhomeReceiptPhase } from "./rents";

/** 청약홈 공급지역명 17개(광주·전남 분리 유지 — regions.ts 실측 주석 참고). */
export const APPLYHOME_AREAS = [
  "서울", "경기", "인천",
  "부산", "대구", "광주", "대전", "울산", "세종",
  "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주",
] as const;

/**
 * 마감 임박 기준(일). 서버 APPLYHOME_CLOSING_SOON_DAYS와 같은 값이어야 한다.
 * 한 곳에서만 바꾸지 말고 양쪽을 함께 고친다.
 */
export const CLOSING_SOON_DAYS = 3;

/** 갱신 지연 경고 기준(시간). 마지막 수집 성공이 이보다 오래면 크게 알린다. */
export const COLLECT_DELAYED_HOURS = 2;
/** 목록을 내리고 청약홈 링크만 보여주는 기준(시간). */
export const COLLECT_STALE_HOURS = 24;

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

/** KST 오늘(YYYY-MM-DD). 자정 경계는 한국 시간 기준이다. */
export function kstToday(nowMs: number = Date.now()): string {
  return new Date(nowMs + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** ISO 시각 → KST "MM.DD HH:mm". 깨진 값이면 null. */
export function kstDateTimeLabel(iso: string | null): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const kst = new Date(ms + 9 * 60 * 60 * 1000);
  const mm = String(kst.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(kst.getUTCDate()).padStart(2, "0");
  const hh = String(kst.getUTCHours()).padStart(2, "0");
  const min = String(kst.getUTCMinutes()).padStart(2, "0");
  return `${mm}.${dd} ${hh}:${min}`;
}

export type CollectFreshness = "fresh" | "delayed" | "stale" | "never";

/**
 * 수집 신선도 판정. collectedAt은 마지막 수집 성공 시각(ISO).
 * 2시간 이내 fresh, 2시간 초과 delayed(경고 크게), 24시간 초과 stale
 * (목록 대신 청약홈 링크만), 기록 없음 never(stale과 같은 화면).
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

type NoticeDates = Pick<
  ApplyhomeNotice,
  "status" | "receiptBegin" | "receiptEnd" | "receiptPhases"
>;

function validPhases(notice: NoticeDates): ApplyhomeReceiptPhase[] {
  return (notice.receiptPhases ?? []).filter(
    (p) => p.begin !== null || p.end !== null,
  );
}

/**
 * D-day 앵커 라벨. 서버 statusLabel과 같은 규칙을 클라이언트 오늘(KST)
 * 기준으로 다시 계산한다 — 화면을 열어 둔 채 자정을 넘겨도 어긋나지 않게.
 * 가장 가까운 구분의 시작/마감이 기준이고 구분명을 라벨에 붙인다.
 */
export function noticeDdayLabel(notice: NoticeDates, today: string): string {
  const { receiptBegin, receiptEnd } = notice;
  const phases = validPhases(notice);
  if (notice.receiptPhases === null) return "일정 확인 필요";
  if (phases.length === 0) {
    if (!receiptBegin && !receiptEnd) return "접수 일정 미확인";
    if (receiptBegin && receiptEnd && receiptBegin > receiptEnd) {
      return "접수 일정 확인 필요";
    }
    if (receiptBegin && today < receiptBegin) {
      const d = dayDiffISO(today, receiptBegin);
      return d === 1 ? "내일 접수 시작" : `접수 시작 D-${d}`;
    }
    if (receiptEnd && today > receiptEnd) return "접수 종료";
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
  if (phases.some((p) => p.begin && p.end && p.end < p.begin)) {
    return "일정 확인 필요";
  }
  type Event = { days: number; kind: "start" | "end"; label: string };
  const events: Event[] = [];
  let openWithoutEnd: string | null = null;
  let allEnded = true;
  for (const phase of phases) {
    if (phase.end === null || phase.end >= today) allEnded = false;
    if (phase.begin && phase.begin > today) {
      events.push({ days: dayDiffISO(today, phase.begin), kind: "start", label: phase.label });
    }
    const started = phase.begin !== null && phase.begin <= today;
    const notEnded = phase.end === null || phase.end >= today;
    if ((started || phase.begin === null) && notEnded) {
      const staleStart =
        phase.begin !== null &&
        phase.end === null &&
        dayDiffISO(phase.begin, today) > 14;
      if (!staleStart) {
        if (phase.end) {
          events.push({ days: dayDiffISO(today, phase.end), kind: "end", label: phase.label });
        } else {
          openWithoutEnd = phase.label;
        }
      }
    }
  }
  if (allEnded) return "접수 종료";
  events.sort(
    (a, b) => a.days - b.days || (a.kind === b.kind ? 0 : a.kind === "end" ? -1 : 1),
  );
  const nearest = events[0];
  if (nearest) {
    if (nearest.kind === "start") {
      return nearest.days === 1
        ? `${nearest.label} 내일 시작`
        : `${nearest.label} 시작 D-${nearest.days}`;
    }
    return nearest.days === 0
      ? `${nearest.label} 오늘 마감`
      : `${nearest.label} 마감 D-${nearest.days}`;
  }
  if (openWithoutEnd) return `${openWithoutEnd} 접수 중 · 마감일 미확인`;
  return "일정 확인 필요";
}

/** 마감 온도계 구간. 접수 중 구분의 가장 가까운 마감 기준. */
export interface ThermometerBucket {
  id: "today" | "tomorrow" | "soon" | "open" | "upcoming" | "unknown";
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
    { id: "open", label: "접수 중", count: 0 },
    { id: "upcoming", label: "접수 예정", count: 0 },
    { id: "unknown", label: "일정 미확인", count: 0 },
  ];
  const byId = new Map(buckets.map((b) => [b.id, b]));
  for (const n of notices) {
    const phases = validPhases(n);
    if (n.receiptPhases === null) {
      byId.get("unknown")!.count += 1;
      continue;
    }
    if (phases.length === 0) {
      const { receiptBegin, receiptEnd } = n;
      if (!receiptBegin && !receiptEnd) {
        byId.get("unknown")!.count += 1;
      } else if (receiptBegin && today < receiptBegin) {
        byId.get("upcoming")!.count += 1;
      } else if (receiptEnd) {
        const left = dayDiffISO(today, receiptEnd);
        if (left < 0) byId.get("unknown")!.count += 1;
        else if (left === 0) byId.get("today")!.count += 1;
        else if (left === 1) byId.get("tomorrow")!.count += 1;
        else if (left <= CLOSING_SOON_DAYS) byId.get("soon")!.count += 1;
        else byId.get("open")!.count += 1;
      } else {
        byId.get("open")!.count += 1;
      }
      continue;
    }
    // 접수 중 구분 중 가장 가까운 마감으로 구간을 정한다.
    const openEnds = phases
      .filter(
        (p) =>
          (p.begin === null || p.begin <= today) &&
          p.end !== null &&
          p.end >= today,
      )
      .map((p) => dayDiffISO(today, p.end as string));
    const anyOpen = phases.some(
      (p) =>
        (p.begin === null || p.begin <= today) &&
        (p.end === null || p.end >= today),
    );
    const anyFuture = phases.some((p) => p.begin !== null && p.begin > today);
    if (openEnds.length > 0) {
      const left = Math.min(...openEnds);
      if (left === 0) byId.get("today")!.count += 1;
      else if (left === 1) byId.get("tomorrow")!.count += 1;
      else if (left <= CLOSING_SOON_DAYS) byId.get("soon")!.count += 1;
      else byId.get("open")!.count += 1;
    } else if (anyOpen) {
      byId.get("open")!.count += 1;
    } else if (anyFuture) {
      byId.get("upcoming")!.count += 1;
    } else {
      byId.get("unknown")!.count += 1;
    }
  }
  return { buckets, total: notices.length };
}

/** 오늘부터 7일 일정 스트립 — 날짜별 구분 시작/마감이 있는 공고 수. */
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
    let starts = 0;
    let ends = 0;
    for (const n of notices) {
      const phases = validPhases(n);
      if (phases.length > 0) {
        // 같은 공고의 구분이 같은 날 여럿 시작/마감해도 공고 1곳으로 센다.
        if (phases.some((p) => p.begin === date)) starts += 1;
        if (phases.some((p) => p.end === date)) ends += 1;
      } else {
        if (n.receiptBegin === date) starts += 1;
        if (n.receiptEnd === date) ends += 1;
      }
    }
    return {
      date,
      label: i === 0 ? "오늘" : i === 1 ? "내일" : weekday,
      short: `${Number(date.slice(5, 7))}.${Number(date.slice(8, 10))}`,
      starts,
      ends,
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
 * 주택형별 분양 최고가 범위 막대 비율(0~1). 가장 낮은 주택형(min)과
 * 가장 높은 주택형(max)의 위치만 보여준다. 내 현금 같은 개인 기준선은
 * 긋지 않는다(추정·개인 재무값 금지).
 */
export function priceBarRatios(
  notice: Pick<ApplyhomeNotice, "minPriceMan" | "maxPriceMan">,
): { minRatio: number; maxRatio: number } | null {
  const { minPriceMan, maxPriceMan } = notice;
  if (minPriceMan === null || maxPriceMan === null || maxPriceMan <= 0) {
    return null;
  }
  const scale = maxPriceMan * 1.08;
  return {
    minRatio: Math.min(1, minPriceMan / scale),
    maxRatio: Math.min(1, maxPriceMan / scale),
  };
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

/** 출시판 범위 고정 문구. 청약 탭 하단에 항상 붙는다. */
export const CHEONGYAK_SCOPE_NOTE =
  "청약홈 분양정보 API 기준이에요. LH 공공임대·SH·GH·청년안심주택은 포함하지 않아요.";

/**
 * 오류 신고 메일 주소. 아직 정해지지 않아 비워 둔다.
 * TODO(Kim): 신고 받을 메일 주소를 정하면 여기에 넣는다. 비어 있으면
 * 카드의 "오류 신고"는 메일 링크 없이 안내 문구만 보여준다.
 */
export const CHEONGYAK_ERROR_REPORT_EMAIL = "";

/**
 * 공공임대·청년안심 패널 숨김 플래그. 출시판은 청약홈 분양정보 카드
 * 하나만 내보내므로 기본 true(숨김). 코드 삭제 없이 플래그만 끄면
 * 패널이 돌아온다.
 */
export const CHEONGYAK_LAUNCH_ONLY = true;

/** 숨김·변경 이력에 쓰는 필드 이름. 서버 APPLYHOME_FIELD_LABELS와 같다. */
export const APPLYHOME_FIELD_LABELS: Record<string, string> = {
  receiptPhases: "접수 일정",
  winnerDate: "당첨자 발표일",
  contractBegin: "계약 시작일",
  contractEnd: "계약 종료일",
  totalHouseholds: "공급세대",
  houseTypeDetails: "주택형별 세대·금액",
  minPriceMan: "주택형별 분양 최고가(가장 낮은 주택형)",
  maxPriceMan: "주택형별 분양 최고가(가장 높은 주택형)",
};
