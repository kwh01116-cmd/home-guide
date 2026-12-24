// 소식 화면 "오늘 결론" 규칙 (2026-12-24, 제안 ① 오늘 결론형).
// 결론은 실데이터 숫자만으로 만든다: 오늘 접수 마감 공고 수 + 핵심
// 소식 1건. 자격을 단정하는 문장("신청할 수 있어요" 등)은 만들지
// 않는다 — 공고 자격·일정은 원문이 맡는다. 공고 조회가 끝나기 전이나
// 실패했을 때는 0건이라고 말하지 않는다(모르는 것을 없다고 하지 않음).
import {
  policyNewsAgeDays,
  type PolicyNewsItem,
} from "./policyNews.ts";
import { selectShorttentsPool } from "./policyNewsPool.ts";

/** 오늘 마감 판정용 최소 모양(청약홈 API 응답). */
export interface TodayClosingLike {
  status: string;
  receiptEnd: string | null;
  name: string;
  areaName: string;
  categoryLabel: string;
}

/**
 * 오늘 접수 마감 공고: 접수 중(closing/open)이면서 마감일이 오늘인 건.
 * 전체 목록에서 세므로 화면에 보여주는 개수와 결론 숫자가 어긋나지 않는다.
 */
export function todayClosingNotices<T extends TodayClosingLike>(
  notices: T[],
  today: string,
): T[] {
  return notices.filter(
    (n) =>
      (n.status === "closing" || n.status === "open") &&
      n.receiptEnd === today,
  );
}

/** 핵심 소식 1건: 숏텐츠 풀(유효 등급·신선도) 첫 건. 없으면 null. */
export function pickCoreNews(
  items: PolicyNewsItem[],
  today: string,
): PolicyNewsItem | null {
  return selectShorttentsPool(items, undefined, today)[0] ?? null;
}

/**
 * 요약 카드 1건: 풀 안에서 공공누리 자체 요약이 있는 첫 건을 우선하고,
 * 없으면 핵심 소식 자체를 카드로 쓴다(요약 없는 날도 카드는 1개).
 * 풀 밖 오래된 요약 건을 끌어오지 않는다 — 대표 카드는 신선해야 한다.
 */
export function pickSummaryNews(
  items: PolicyNewsItem[],
  today: string,
): PolicyNewsItem | null {
  const pool = selectShorttentsPool(items, undefined, today);
  return (
    pool.find((item) => item.summary && item.summary.length > 0) ??
    pool[0] ??
    null
  );
}

/** 공식 소식 진입점 숫자: 오늘 발표 수와 최근 7일(오늘 포함) 발표 수. */
export function newsDayCounts(
  items: PolicyNewsItem[],
  today: string,
): { today: number; recent7: number } {
  let todayCount = 0;
  let recent7 = 0;
  for (const item of items) {
    const age = policyNewsAgeDays(item.publishedAt, today);
    if (age === null || age < 0) continue;
    if (age === 0) todayCount += 1;
    if (age <= 7) recent7 += 1;
  }
  return { today: todayCount, recent7 };
}

/** 오늘 마감 공고의 지역·종류 한 줄(데이터 명사형). 없으면 null. */
export function closingDetailLine(
  notices: TodayClosingLike[],
): string | null {
  if (notices.length === 0) return null;
  const areas = [...new Set(notices.map((n) => n.areaName).filter(Boolean))];
  const cats = [
    ...new Set(notices.map((n) => n.categoryLabel).filter(Boolean)),
  ];
  const areaText =
    areas.length > 3
      ? `${areas.slice(0, 3).join("·")} 외 ${areas.length - 3}곳`
      : areas.join("·");
  return [areaText, cats.join("·")].filter(Boolean).join(" · ") || null;
}

export type ConclusionActionKind = "closing" | "benefits" | "summary";

export interface NewsConclusion {
  headline: string;
  /** 핵심 소식 1줄. 핵심이 없으면 null */
  coreLine: string | null;
  action: { kind: ConclusionActionKind; label: string } | null;
}

/**
 * 오늘 결론 문장 조립.
 * - 오늘 마감 n건(>0): "오늘 마감 공고 n건 있어요" + 마감 공고 보기
 * - 오늘 마감 0건: "오늘 마감 공고는 없어요" + 혜택(있으면)/핵심 소식 진입
 * - 조회 중·실패: 건수를 단정하지 않고 핵심 소식 진입만 둔다
 */
export function buildNewsConclusion(input: {
  noticesState: "loading" | "ok" | "failed";
  todayClosingCount: number;
  coreItem: PolicyNewsItem | null;
  benefitsCount: number;
  today: string;
}): NewsConclusion {
  const { noticesState, todayClosingCount, coreItem, benefitsCount, today } =
    input;
  // 핵심 소식 1줄은 제목으로 알린다. 요약 첫 줄은 길이가 일정하지
  // 않아(실측 4줄) 히어로를 무겁게 만들므로 쓰지 않는다 — 요약은
  // 바로 아래 요약 카드가 맡는다.
  const coreLine = coreItem
    ? coreItem.publishedAt === today
      ? `오늘 나온 핵심 소식은 「${coreItem.title}」이에요.`
      : `핵심 소식은 「${coreItem.title}」이에요.`
    : null;
  const summaryAction = coreItem
    ? { kind: "summary" as const, label: "핵심 소식 보기 ›" }
    : null;

  if (noticesState === "loading") {
    return {
      headline: "오늘 마감 공고를 확인하고 있어요",
      coreLine,
      action: summaryAction,
    };
  }
  if (noticesState === "failed") {
    return {
      headline: "마감 공고를 불러오지 못했습니다",
      coreLine,
      action: summaryAction,
    };
  }
  if (todayClosingCount > 0) {
    return {
      headline: `오늘 마감 공고 ${todayClosingCount}건 있어요`,
      coreLine,
      action: { kind: "closing", label: "마감 공고 보기 ›" },
    };
  }
  return {
    headline: "오늘 마감 공고는 없어요",
    coreLine,
    action:
      benefitsCount > 0
        ? { kind: "benefits", label: "받을 수 있는 혜택 보기 ›" }
        : summaryAction,
  };
}
