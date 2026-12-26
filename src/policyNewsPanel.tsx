// 부동산 소식 코너 (2026-12-24 제안 ① 오늘 결론형으로 개편).
// 전용 화면: 날짜 제목+갱신 메타 → 초록 "오늘 결론" 히어로
// (오늘 마감 공고 수 + 핵심 소식 1줄) → 요약 카드 1개 → 종류별
// 진입점 행(공고/혜택/공식 소식/가격 지표/공식 채널 영상) →
// 오늘 마감 공고 → 혜택 → 공식 소식 전체(필터는 목록 바로 위) →
// 가격 지표 → 영상 독립 블록 → 고지·출처 안내.
// 요약 카드 건은 아래 목록에서 빼 중복을 없앤다. 필터는 목록에만
// 적용되므로 히어로 아래가 아니라 목록 가까이에 둔다.
// 전용 화면 밖에서 소식을 알리는 곳은 두 군데뿐이다(2026-12-26: 같은
// 소식이 배너·점 두 개·순환 카드 네 군데에 나와 줄였다): 위쪽 "소식"
// 버튼의 점, 홈 아래 카드 1건. 떠 있는 배너와 자동 넘김은 두지 않는다.
// 공식(A등급) 보도자료 제목·출처·날짜·원문 링크·태그만 보여주고,
// 공공누리 제1유형 확인 건만 자체 요약+출처표시를 병기한다.
// 출처 설명은 한 군데로 모은다(Kim 지시 2026-12-24: "Source 언급하는건
// 한군데 몰아서 출처 토글형으로"): 종류별 출처·이용 조건 설명은 화면
// 아래 출처 안내 토글 하나에만 두고, 섹션 머리말·머리 메타에서는
// 출처 문구를 걷어낸다. 단 건별 법적 출처표시(공공누리 요약 줄, KOSIS
// 출처 줄)와 카드 데이터인 기관명·채널명·원문 링크는 카드에 남긴다.
// 계산 로직과 무관하다.
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  audiencesForSituation,
  coreNewsKey,
  DEFAULT_POLICY_NEWS_FILTER,
  fetchPolicyNewsWithRetry,
  filterPolicyNews,
  groupPolicyNewsByDate,
  newCoreItems,
  selectClosingNotices,
  type PolicyNewsField,
  type PolicyNewsGrade,
  type PolicyNewsItem,
  type PolicyNewsResult,
} from "./policyNews";
import {
  buildNewsConclusion,
  closingDetailLine,
  newsDayCounts,
  pickCoreNews,
  pickSummaryNews,
  todayClosingNotices,
  type ConclusionActionKind,
} from "./newsConclusion";
import { fetchApplyhome, type ApplyhomeNotice } from "./rents";
import { safeSetItem } from "./storage";
import { PrivacySheet } from "./privacy";

const FIELDS: Array<PolicyNewsField | "전체"> = [
  "전체", "정책", "청약·공급", "대출·금리", "세금", "규제지역", "전월세",
  "시장·가격지표", "은행·금융상품",
];
const GRADE_OPTIONS: Array<{ label: string; grades: PolicyNewsGrade[] }> = [
  { label: "핵심만", grades: ["핵심"] },
  { label: "핵심+주요", grades: ["핵심", "주요"] },
  { label: "참고까지", grades: ["핵심", "주요", "참고"] },
];

/** 전용 화면에서 본 핵심 키. 여기에 없는 핵심이 생기면 금색 점이 뜬다. */
const SEEN_KEY = "home-guide:news-seen:v1";

function loadKeys(key: string): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "[]") as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

export interface PolicyNewsFeed {
  result: PolicyNewsResult | null;
  failed: boolean;
  reload: () => void;
  /** 마지막 열람 이후 새로 생긴 핵심(점 판단용) */
  freshCore: PolicyNewsItem[];
  hasNewCore: boolean;
  /** 전용 화면을 열 때 호출: 지금 핵심을 전부 본 것으로 기록해 점을 끈다 */
  markSeen: () => void;
}

export function usePolicyNewsFeed(): PolicyNewsFeed {
  const [result, setResult] = useState<PolicyNewsResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [seenKeys, setSeenKeys] = useState<string[]>(() => loadKeys(SEEN_KEY));
  const loadingRef = useRef(false);

  const reload = useCallback(() => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    fetchPolicyNewsWithRetry()
      .then((next) => {
        setResult(next);
        setFailed(false);
      })
      .catch(() => setFailed(true))
      .finally(() => {
        loadingRef.current = false;
      });
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const freshCore = useMemo(
    () => (result?.ok ? newCoreItems(result.items, seenKeys, kstToday()) : []),
    [result, seenKeys],
  );

  const markSeen = useCallback(() => {
    setResult((current) => {
      if (current?.ok) {
        const keys = [
          ...new Set([
            ...loadKeys(SEEN_KEY),
            ...current.items
              .filter((item) => item.grade === "핵심")
              .map(coreNewsKey),
          ]),
        ].slice(-100);
        safeSetItem(SEEN_KEY, JSON.stringify(keys));
        setSeenKeys(keys);
      }
      return current;
    });
  }, []);

  return {
    result,
    failed,
    reload,
    freshCore,
    hasNewCore: freshCore.length > 0,
    markSeen,
  };
}

function fetchedAtLabel(iso: string | null): string {
  if (!iso) return "갱신 시각 미확인";
  const kst = new Date(Date.parse(iso) + 9 * 60 * 60 * 1000);
  const hh = String(kst.getUTCHours()).padStart(2, "0");
  const mm = String(kst.getUTCMinutes()).padStart(2, "0");
  return `마지막 갱신 ${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일 ${hh}:${mm}`;
}

function kstToday(): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

const GRADE_CLASS: Record<PolicyNewsGrade, string> = {
  핵심: "news-grade-core",
  주요: "news-grade-major",
  참고: "news-grade-ref",
};

function NewsTags({ item }: { item: PolicyNewsItem }) {
  return (
    <div className="chip-row policy-news-tags">
      <span className={`signal-chip ${GRADE_CLASS[item.grade]}`}>
        {item.grade}
      </span>
      {item.fields.map((f) => (
        <span key={f} className="signal-chip news-tag-plain">{f}</span>
      ))}
      {item.audiences.map((a) => (
        <span key={a} className="signal-chip news-tag-aud">{a} 대상</span>
      ))}
      <span className="signal-chip news-tag-plain">
        {item.trust === "A" ? "공식 원문" : "언론 신호"}
      </span>
      {item.direction && (
        <span className="signal-chip news-tag-plain">{item.direction}</span>
      )}
    </div>
  );
}

/**
 * 공공누리 제1유형 확인 건의 자체 요약. 요약이 없는 건은 아무것도
 * 그리지 않는다(제목+링크만). 출처표시는 공공누리 조건이라 항상 병기.
 */
function NewsSummary({ item, compact }: { item: PolicyNewsItem; compact?: boolean }) {
  if (!item.summary || item.summary.length === 0) return null;
  const lines = compact ? item.summary.slice(0, 2) : item.summary;
  return (
    <div className="news-summary">
      {lines.map((line) => (
        <p key={line} className="news-summary-line">{line}</p>
      ))}
      {item.keyNumbers && item.keyNumbers.length > 0 && (
        <div className="chip-row news-key-numbers" aria-label="핵심 숫자">
          {item.keyNumbers.map((n) => (
            <span key={n} className="signal-chip news-key-number">{n}</span>
          ))}
        </div>
      )}
      <p className="news-summary-source">
        자체 요약 · 출처 {item.source} (공공누리 제1유형)
      </p>
    </div>
  );
}

function NewsCard(p: { item: PolicyNewsItem; summaryCard?: boolean }) {
  const { item } = p;
  return (
    <article
      className={`card policy-news-card${p.summaryCard ? " news-summary-card" : ""}`}
    >
      <NewsTags item={item} />
      <h3 className="policy-news-title">
        <a href={item.url} target="_blank" rel="noreferrer">
          {item.title}
        </a>
      </h3>
      <NewsSummary item={item} compact={p.summaryCard} />
      {/* 요약이 있으면 출처는 요약 아래 법적 출처표시 줄이 맡으므로
          메타에서 기관명을 반복하지 않는다. 요약이 없는 건은 이
          메타가 유일한 기관 표기라 그대로 둔다. */}
      <p className="card-meta">
        {item.summary && item.summary.length > 0
          ? ""
          : `${item.source} · `}
        {dateLabel(item.publishedAt)}
        {item.publishedAt ? " 발표" : ""}
        {item.alsoFrom && item.alsoFrom.length > 0
          ? ` · 관련 보도 ${item.alsoFrom.join(", ")}`
          : ""}
      </p>
      <p className="policy-news-origin">
        <a href={item.url} target="_blank" rel="noreferrer">
          원문 보기 ›
        </a>
      </p>
    </article>
  );
}

/* ── 홈 소식 카드 ── */

/** 분야 선 아이콘. 썸네일 데이터가 없어 분야 아이콘 타일로 대신한다. */
const FIELD_ICON_PATHS: Record<PolicyNewsField, string[]> = {
  정책: ["M4 20h16", "M6 20v-8", "M10 20v-8", "M14 20v-8", "M18 20v-8", "M3 12l9-7 9 7z"],
  "청약·공급": ["M11.5 11.5 20 3", "M16 7l3 3", "M13.5 9.5l2.5 2.5"],
  "대출·금리": ["M18 5 6 19"],
  세금: ["M6 3h12v18l-2-1.6L14 21l-2-1.6L10 21l-2-1.6L6 21z", "M9 8h6", "M9 12h6"],
  규제지역: ["M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11z"],
  전월세: ["M4 11 12 4l8 7", "M6.5 9.5V20h11V9.5", "M10 20v-5h4v5"],
  "시장·가격지표": ["M4 4v16h16", "m7 15 4-5 3.5 3L19 7"],
  "은행·금융상품": [
    "M3 9.5 12 4l9 5.5", "M5 9.5V18", "M9.7 9.5V18", "M14.3 9.5V18",
    "M19 9.5V18", "M3 21h18",
  ],
};
const FIELD_ICON_CIRCLES: Partial<
  Record<PolicyNewsField, Array<{ cx: number; cy: number; r: number }>>
> = {
  "청약·공급": [{ cx: 8, cy: 15, r: 4.5 }],
  "대출·금리": [
    { cx: 7.5, cy: 7.5, r: 2.6 },
    { cx: 16.5, cy: 16.5, r: 2.6 },
  ],
  규제지역: [{ cx: 12, cy: 10, r: 2.8 }],
};

function FieldIcon(p: { field: PolicyNewsField | undefined; size?: number }) {
  const field = p.field ?? "정책";
  const size = p.size ?? 20;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {(FIELD_ICON_CIRCLES[field] ?? []).map((c) => (
        <circle key={`${c.cx}-${c.cy}`} cx={c.cx} cy={c.cy} r={c.r} />
      ))}
      {FIELD_ICON_PATHS[field].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

function dateLabel(iso: string | null): string {
  if (!iso) return "날짜 미확인";
  const [, m, d] = iso.split("-");
  return `${Number(m)}월 ${Number(d)}일`;
}

/** 등급 레일 색. 세이지·토프는 글자 금지 토큰이라 레일·점에만 쓴다. */
function railColor(grade: PolicyNewsGrade): string {
  if (grade === "핵심") return "var(--primary-bg)";
  if (grade === "주요") return "var(--sage)";
  return "var(--taupe)";
}

/**
 * 홈 소식 카드: 가장 중요한 소식 한 건만 보여준다. 넘기는 점·일시정지
 * 없이 가만히 있고, 누르면 소식 전체 화면으로 간다.
 */
function NewsHomeCard(p: { item: PolicyNewsItem; onOpen: () => void }) {
  const { item } = p;
  return (
    <button
      type="button"
      className="news-home-card"
      style={{ "--st-rail": railColor(item.grade) } as CSSProperties}
      onClick={p.onOpen}
      aria-label={`부동산 소식: ${item.title}. 눌러서 소식 전체 보기`}
    >
      <span className="hb-tile">
        <FieldIcon field={item.fields[0]} size={24} />
      </span>
      <span className="hb-main-text">
        <NewsTags item={item} />
        <span className="hb-title">{item.title}</span>
        <span className="hb-meta">
          {item.source} · {dateLabel(item.publishedAt)}
          {item.publishedAt ? " 발표" : ""}
        </span>
      </span>
    </button>
  );
}

/** 상단 '소식' 진입 버튼. 새 핵심이 있으면 금색 점(숫자 배지 없음). */
export function NewsEntryButton(p: {
  hasNewCore: boolean;
  onOpen: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`news-entry-btn${p.className ? ` ${p.className}` : ""}`}
      onClick={p.onOpen}
      aria-label={
        p.hasNewCore
          ? "부동산 소식. 새 핵심 소식이 있어요"
          : "부동산 소식 보기"
      }
    >
      소식
      {p.hasNewCore && <span className="news-dot" aria-hidden="true" />}
    </button>
  );
}

/**
 * 홈 코너: 소식 카드 1건(소식 화면의 핵심 소식과 같은 건).
 * 보여줄 소식이 없는 날·조회 실패는 한 줄로 접힌다.
 * 조회 실패가 홈 결론·행동을 막지 않게 코너 안에서만 안내한다.
 */
export function NewsHomeCorner(p: {
  feed: PolicyNewsFeed;
  onOpen: () => void;
}) {
  const { result, failed } = p.feed;
  const item = useMemo(
    () => (result?.ok ? pickCoreNews(result.items, kstToday()) : null),
    [result],
  );

  if (!item) {
    const line = !result && !failed
      ? "부동산 소식을 불러오는 중…"
      : failed || (result && !result.ok)
        ? "부동산 소식을 불러오지 못했습니다"
        : "새 핵심 발표는 없어요";
    return (
      <button
        type="button"
        className="news-corner-line"
        onClick={p.onOpen}
        aria-label="부동산 소식 전체 보기"
      >
        <span className="news-corner-line-label">부동산 소식</span>
        <span className="news-corner-line-text">{line}</span>
        <span className="news-corner-chevron" aria-hidden="true">›</span>
      </button>
    );
  }

  return (
    <section aria-label="부동산 소식" className="news-corner">
      <div className="news-corner-head">
        <h2 className="news-corner-title">부동산 소식</h2>
        <button type="button" className="text-btn" onClick={p.onOpen}>
          전체 보기 ›
        </button>
      </div>
      <NewsHomeCard item={item} onOpen={p.onOpen} />
    </section>
  );
}

/* ── 오늘 결론형 전용 화면 블록 (2026-12-24) ──
 * 공고·혜택·가격 지표·영상은 한 번만 조회해 결론 히어로 숫자,
 * 진입점 행, 각 섹션이 같은 데이터를 나눠 쓴다. 조회 실패한 종류는
 * 섹션과 진입점 행이 조용히 숨고, 공고만은 결론 문장이 건수를
 * 단정하지 않도록 상태를 따로 들고 있는다. */

interface GovBenefit {
  name: string;
  summary: string;
  agency: string;
  deadline: string;
  url: string | null;
}

interface KosisIndicator {
  name: string;
  value: number;
  period: string;
  changePct: number | null;
  unit: string | null;
  tableName: string;
  url: string | null;
}

interface YoutubeItem {
  title: string;
  channel: string;
  publishedAt: string | null;
  url: string;
}

interface NewsExtras {
  noticesState: "loading" | "ok" | "failed";
  notices: ApplyhomeNotice[];
  benefits: GovBenefit[];
  kosis: KosisIndicator[];
  videos: YoutubeItem[];
}

function useNewsExtras(): NewsExtras {
  const [extras, setExtras] = useState<NewsExtras>({
    noticesState: "loading",
    notices: [],
    benefits: [],
    kosis: [],
    videos: [],
  });
  useEffect(() => {
    let alive = true;
    const patch = (part: Partial<NewsExtras>) => {
      if (alive) setExtras((prev) => ({ ...prev, ...part }));
    };
    fetchApplyhome("nationwide")
      .then((result) => {
        if (result.status === "ok") {
          patch({ noticesState: "ok", notices: result.notices });
        } else {
          patch({ noticesState: "failed" });
        }
      })
      .catch(() => patch({ noticesState: "failed" }));
    const post = (path: string) =>
      fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }).then((res) => res.json());
    post("/api/gov-benefits")
      .then((data) => {
        if (data?.status === "ok" && Array.isArray(data.items)) {
          patch({ benefits: data.items });
        }
      })
      .catch(() => {});
    post("/api/kosis-indicators")
      .then((data) => {
        if (data?.status === "ok" && Array.isArray(data.items)) {
          patch({ kosis: data.items });
        }
      })
      .catch(() => {});
    post("/api/youtube-news")
      .then((data) => {
        if (data?.status === "ok" && Array.isArray(data.items)) {
          patch({ videos: data.items });
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return extras;
}

/** 섹션으로 부드럽게 이동. 움직임 줄이기 설정이면 즉시 이동한다. */
function scrollToSection(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const reduced = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
}

/**
 * 오늘 결론 히어로: 초록 카드에 오늘 마감 공고 수와 핵심 소식 1줄,
 * 다음 행동 버튼 하나. 숫자는 실데이터 그대로, 자격 단정은 없다.
 */
function ConclusionHero(p: {
  headline: string;
  detail: string | null;
  coreLine: string | null;
  action: { kind: ConclusionActionKind; label: string } | null;
  onAction: (kind: ConclusionActionKind) => void;
}) {
  return (
    <section className="news-hero" aria-label="오늘 결론">
      <p className="news-hero-kicker">오늘 결론</p>
      <h3 className="news-hero-headline">{p.headline}</h3>
      {p.detail && <p className="news-hero-detail">{p.detail}</p>}
      {p.coreLine && <p className="news-hero-core">{p.coreLine}</p>}
      {p.action && (
        <button
          type="button"
          className="news-hero-btn"
          onClick={() => p.onAction(p.action!.kind)}
        >
          {p.action.label}
        </button>
      )}
    </section>
  );
}

const ENTRY_ICON_PATHS: Record<string, string[]> = {
  closing: ["M3 5h18v16H3z", "M3 10h18", "M8 3v4", "M16 3v4"],
  benefits: [
    "M4 10h16v10H4z",
    "M12 10v10",
    "M4 14h16",
    "M12 10c-4 0-5-5-2-5 2 0 2 3 2 5z",
    "M12 10c4 0 5-5 2-5-2 0-2 3-2 5z",
  ],
  list: ["M5 4h14v16H5z", "M9 9h6", "M9 13h6"],
  kosis: ["M4 19V9", "M10 19V5", "M16 19v-8", "M22 19H2"],
  video: ["M7 5v14l12-7z"],
};

interface EntryRow {
  id: string;
  icon: keyof typeof ENTRY_ICON_PATHS;
  name: string;
  /** 숫자 부분(굵게) — 없으면 null */
  strong: string | null;
  rest: string;
}

/** 종류별 진입점 행 카드: 누르면 해당 섹션으로 이동한다. */
function NewsEntryRows(p: { rows: EntryRow[] }) {
  if (p.rows.length === 0) return null;
  return (
    <nav className="card news-entry-card" aria-label="종류별 바로가기">
      {p.rows.map((row) => (
        <button
          key={row.id}
          type="button"
          className="news-entry-row"
          onClick={() => scrollToSection(row.id)}
          aria-label={`${row.name} 섹션으로 이동`}
        >
          <span className="news-entry-icon" aria-hidden="true">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill={row.icon === "video" ? "currentColor" : "none"}
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {ENTRY_ICON_PATHS[row.icon].map((d) => (
                <path key={d} d={d} />
              ))}
            </svg>
          </span>
          <span className="news-entry-main">
            <span className="news-entry-name">{row.name}</span>
            <span className="news-entry-num">
              {row.strong && <b>{row.strong}</b>}
              {row.rest}
            </span>
          </span>
          <span className="news-corner-chevron" aria-hidden="true">›</span>
        </button>
      ))}
    </nav>
  );
}

function NewsSectionHead(p: {
  title: string;
  sub?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="news-sec-head">
      <div className="news-sec-head-text">
        <h3 className="news-sec-title">{p.title}</h3>
        {p.sub && <p className="news-sec-sub">{p.sub}</p>}
      </div>
      {p.actionLabel && p.onAction && (
        <button type="button" className="text-btn" onClick={p.onAction}>
          {p.actionLabel}
        </button>
      )}
    </div>
  );
}

/**
 * 마감 공고 섹션(청약홈 분양정보 API). 오늘 마감 건이 있으면 그
 * 전부를(많으면 5건+외 n건), 없으면 마감 임박 선별을 보여준다.
 * 상세는 청약 탭과 공고 원문이 맡는다.
 */
function ClosingSection(p: {
  todayNotices: ApplyhomeNotice[];
  soonNotices: ApplyhomeNotice[];
  today: string;
  onOpenCheongyak?: () => void;
}) {
  const isToday = p.todayNotices.length > 0;
  const shown = isToday ? p.todayNotices.slice(0, 5) : p.soonNotices;
  if (shown.length === 0) return null;
  const rest = isToday ? p.todayNotices.length - shown.length : 0;
  return (
    <section
      id="news-sec-closing"
      className="news-sec"
      aria-label={isToday ? "오늘 마감 공고" : "마감 임박 공고"}
    >
      <NewsSectionHead
        title={isToday ? "오늘 마감 공고" : "마감 임박 공고"}
        sub="접수 마감 빠른 순 · 자격과 일정은 공고에서 확인해요"
        actionLabel={p.onOpenCheongyak ? "공고 전체 ›" : undefined}
        onAction={p.onOpenCheongyak}
      />
      <div className="card policy-news-card news-rows-card">
        <div className="closing-notice-list">
          {shown.map((notice) => (
            <div
              key={`${notice.houseManageNo}-${notice.pblancNo}`}
              className="closing-notice"
            >
              <div className="closing-notice-main">
                <p className="closing-notice-name">{notice.name}</p>
                <p className="card-meta">
                  {notice.areaName} · {notice.categoryLabel}
                  {notice.receiptEnd
                    ? ` · 접수 마감 ${dateLabel(notice.receiptEnd)}`
                    : ""}
                </p>
              </div>
              <span
                className={
                  notice.receiptEnd === p.today
                    ? "signal-chip news-closing-today"
                    : "signal-chip news-grade-core"
                }
              >
                {notice.receiptEnd === p.today
                  ? "오늘 접수 마감"
                  : notice.statusLabel}
              </span>
              {notice.url && (
                <a
                  className="closing-notice-link"
                  href={notice.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  공고 보기 ›
                </a>
              )}
            </div>
          ))}
        </div>
        {rest > 0 && (
          <p className="news-rows-rest">
            오늘 마감 공고가 {rest}건 더 있어요. 공고 전체에서 볼 수 있어요.
          </p>
        )}
      </div>
    </section>
  );
}

/**
 * 받을 수 있는 혜택(정부24 공공서비스 API). 활용신청 전이면 서버가
 * not_registered를 돌려주고 섹션은 조용히 숨는다.
 */
function BenefitsSection(p: { items: GovBenefit[] }) {
  if (p.items.length === 0) return null;
  return (
    <section
      id="news-sec-benefits"
      className="news-sec"
      aria-label="받을 수 있는 혜택"
    >
      <NewsSectionHead
        title="받을 수 있는 혜택"
        sub="신혼·주거 관련 혜택을 골랐어요"
      />
      <div className="card policy-news-card news-rows-card">
        <div className="closing-notice-list">
          {p.items.map((item) => (
            <div key={item.name} className="closing-notice">
              <div className="closing-notice-main">
                <p className="closing-notice-name">{item.name}</p>
                {item.summary && (
                  <p className="news-summary-line">{item.summary}</p>
                )}
                <p className="card-meta">
                  {item.agency}
                  {item.deadline ? ` · 신청기한 ${item.deadline}` : ""}
                </p>
              </div>
              {item.url && (
                <a
                  className="closing-notice-link"
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  자세히 보기 ›
                </a>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/**
 * 주택가격지수(KOSIS, 2026-12-24). 한국부동산원 전국주택가격동향조사의
 * 매매·전세·월세 지수 최신값만 보여주고, 키가 없거나 조회가
 * 실패하면 조용히 숨는다. 지표명·수치·기준시점·출처·원문 링크만.
 */
function KosisSection(p: { items: KosisIndicator[] }) {
  if (p.items.length === 0) return null;
  const periodText = (period: string) => {
    const [year, month] = period.split("-");
    return year && month ? `${year}년 ${Number(month)}월` : period;
  };
  const changeText = (changePct: number | null) => {
    if (changePct === null) return null;
    const sign = changePct > 0 ? "+" : "";
    return `전월 대비 ${sign}${changePct.toFixed(2)}%`;
  };
  return (
    <section id="news-sec-kosis" className="news-sec" aria-label="가격 지표">
      <NewsSectionHead
        title="가격 지표"
        sub="전국 주택종합 지수와 전월 대비 변동을 보여줘요"
      />
      <div className="card policy-news-card news-rows-card">
        <div className="closing-notice-list">
          {p.items.map((item) => (
            <div key={item.name} className="closing-notice">
              <div className="closing-notice-main">
                <p className="closing-notice-name">{item.name}</p>
                <p className="card-meta">
                  {periodText(item.period)} 기준
                  {changeText(item.changePct)
                    ? ` · ${changeText(item.changePct)}`
                    : ""}
                  {item.unit ? ` · ${item.unit}` : ""}
                </p>
              </div>
              <span className="signal-chip news-grade-core">
                {String(item.value)}
              </span>
              {item.url && (
                <a
                  className="closing-notice-link"
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  원문 보기 ›
                </a>
              )}
            </div>
          ))}
        </div>
        {/* KOSIS 이용 지침상 출처 명시는 의무라 이 한 줄만 카드에
            남긴다. 지수 설명·확정 고지는 출처 안내 토글로 모았다. */}
        <p className="news-summary-source">
          출처: 한국부동산원 전국주택가격동향조사 · 통계청 KOSIS
        </p>
      </div>
    </section>
  );
}

/**
 * 유튜브 독립 블록. 공식 소식과 섞지 않고 따로 보여주며, API 키가
 * 없으면 조용히 숨는다. 제목·채널·링크만 표시한다.
 */
function YoutubeSection(p: { items: YoutubeItem[] }) {
  if (p.items.length === 0) return null;
  return (
    <section
      id="news-sec-video"
      className="news-sec"
      aria-label="공식 채널 주거 영상"
    >
      <NewsSectionHead
        title="공식 채널 주거 영상"
        sub="영상 보기를 누르면 유튜브로 이동해요"
      />
      <div className="card policy-news-card news-rows-card">
        <div className="closing-notice-list">
          {p.items.map((item) => (
            <div key={item.url} className="closing-notice">
              <div className="closing-notice-main">
                <p className="closing-notice-name">{item.title}</p>
                <p className="card-meta">
                  {item.channel}
                  {item.publishedAt ? ` · ${dateLabel(item.publishedAt)}` : ""}
                </p>
              </div>
              <a
                className="closing-notice-link"
                href={item.url}
                target="_blank"
                rel="noreferrer"
              >
                영상 보기 ›
              </a>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/**
 * 출처 안내 토글 — 소식 화면의 출처 설명은 여기 한 군데에만 둔다
 * (Kim 지시 2026-12-24: "Source 언급하는건 한군데 몰아서 출처
 * 토글형으로"). 공식 소식 13곳뿐 아니라 공고(청약홈)·혜택(정부24)·
 * 가격 지표(KOSIS)·영상(유튜브) 출처와 고지 문구까지 이 토글로
 * 모았다. 기본은 접힌 상태로 제목 줄만 보이고, 누르면 펼쳐진다.
 * 건별 법적 출처표시(공공누리 요약 줄·KOSIS 출처 줄)는 카드에 남는다.
 */
function NewsSourceFooter() {
  const [open, setOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const bodyId = useId();
  return (
    <footer className="news-source-footer">
      <button
        type="button"
        className="news-source-footer-toggle"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="news-source-footer-title">출처 안내 · 공식 13곳</span>
        <svg
          className="news-source-footer-chevron"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <div
        className={`news-source-footer-body${open ? " open" : ""}`}
        id={bodyId}
        role="region"
        aria-label="출처 안내"
        aria-hidden={!open}
      >
        <div className="news-source-footer-body-in">
          <p>
            <b>공식 소식</b> 정책브리핑(국토교통부·보건복지부·국세청·
            고용노동부·성평등가족부·국무조정실)·금융위원회·재정경제부·
            서울시·한국부동산원·한국은행·한국주택금융공사·SH공사의
            보도자료·공고 목록을 조회 시점에 읽어 제목·출처·날짜·원문
            링크를 보여줍니다. 공공누리 제1유형(출처표시) 표시가 건별로
            확인된 정책브리핑 자료만 자체 문장으로 요약해 함께 보여드리며,
            사진·이미지는 사용하지 않습니다. 표시가 없는 자료는 제목과
            원문 링크만 보여줍니다.
          </p>
          <p>
            <b>공고</b> 청약홈 분양정보를 조회 시점에 읽어 보여줍니다.
            자격과 일정은 공고 원문에서 확인하시기 바랍니다.
          </p>
          <p>
            <b>혜택</b> 정부24 공공서비스에서 신혼·주거 관련 혜택을
            골라 보여줍니다. 신청 조건과 기한은 자세히 보기에서
            확인하시기 바랍니다.
          </p>
          <p>
            <b>가격 지표</b> 한국부동산원 전국주택가격동향조사를
            통계청 KOSIS에서 조회해 보여줍니다. 지수는 기준시점을
            100으로 본 값입니다.
          </p>
          <p>
            <b>영상</b> 유튜브 공식 채널의 최신 영상 제목·채널·게시일·
            링크만 보여줍니다.
          </p>
          <p>
            소식의 제목과 날짜는 공식 출처 원문을 기준으로 합니다.
            요약은 공공누리 제1유형 자료를 자체 요약한 것이며, 목록
            반영이 늦어질 수 있어 확정 내용은 원문에서 확인하시기
            바랍니다.
          </p>
        </div>
      </div>
      <button
        type="button"
        className="news-source-footer-privacy"
        onClick={() => setPrivacyOpen(true)}
      >
        개인정보처리방침
      </button>
      {privacyOpen && <PrivacySheet onClose={() => setPrivacyOpen(false)} />}
    </footer>
  );
}

/**
 * 전용 소식 화면(오늘 결론형): 날짜 제목 → 오늘 결론 히어로 → 요약
 * 카드 1개 → 종류별 진입점 → 마감 공고 → 혜택 → 공식 소식 전체
 * (필터는 목록 바로 위, 요약 카드 건은 목록에서 제외) → 가격 지표
 * → 영상 독립 블록 → 고지·출처 안내.
 */
export function PolicyNewsScreen(p: {
  feed: PolicyNewsFeed;
  userType: string | undefined;
  onClose: () => void;
  onOpenCheongyak?: () => void;
}) {
  const { result, failed, reload } = p.feed;
  const extras = useNewsExtras();
  const today = kstToday();
  const [field, setField] = useState<PolicyNewsField | "전체">(
    DEFAULT_POLICY_NEWS_FILTER.field,
  );
  const [grades, setGrades] = useState<PolicyNewsGrade[]>(
    DEFAULT_POLICY_NEWS_FILTER.grades,
  );
  const [officialOnly, setOfficialOnly] = useState(
    DEFAULT_POLICY_NEWS_FILTER.officialOnly,
  );
  const [mineOnly, setMineOnly] = useState(false);
  const myAudiences = useMemo(
    () => audiencesForSituation(p.userType),
    [p.userType],
  );

  const items = useMemo(
    () => (result?.ok ? result.items : []),
    [result],
  );
  const coreItem = useMemo(
    () => (result?.ok ? pickCoreNews(items, today) : null),
    [result, items, today],
  );
  const summaryItem = useMemo(
    () => (result?.ok ? pickSummaryNews(items, today) : null),
    [result, items, today],
  );
  const todayNotices = useMemo(
    () =>
      extras.noticesState === "ok"
        ? todayClosingNotices(extras.notices, today)
        : [],
    [extras, today],
  );
  const soonNotices = useMemo(
    () =>
      extras.noticesState === "ok"
        ? selectClosingNotices(extras.notices)
        : [],
    [extras],
  );
  const conclusion = buildNewsConclusion({
    noticesState: extras.noticesState,
    todayClosingCount: todayNotices.length,
    coreItem,
    benefitsCount: extras.benefits.length,
    today,
  });
  const onConclusionAction = (kind: ConclusionActionKind) => {
    if (kind === "closing") scrollToSection("news-sec-closing");
    else if (kind === "benefits") scrollToSection("news-sec-benefits");
    else scrollToSection("news-summary-card");
  };

  const filtered = useMemo(
    () =>
      result
        ? filterPolicyNews(result.items, {
            field,
            grades,
            officialOnly,
            audiences: mineOnly ? myAudiences : undefined,
          })
        : [],
    [result, field, grades, officialOnly, mineOnly, myAudiences],
  );
  // 요약 카드에 나온 건은 목록에서 뺀다(같은 소식을 두 번 읽지 않게).
  const summaryInList = summaryItem
    ? filtered.some((item) => item.url === summaryItem.url)
    : false;
  const visible = useMemo(
    () =>
      summaryItem
        ? filtered.filter((item) => item.url !== summaryItem.url)
        : filtered,
    [filtered, summaryItem],
  );
  const groups = useMemo(
    () => groupPolicyNewsByDate(visible, today),
    [visible, today],
  );
  const resetFilters = () => {
    setField(DEFAULT_POLICY_NEWS_FILTER.field);
    setGrades(DEFAULT_POLICY_NEWS_FILTER.grades);
    setOfficialOnly(DEFAULT_POLICY_NEWS_FILTER.officialOnly);
    setMineOnly(false);
  };

  const entryRows: EntryRow[] = [];
  if (extras.noticesState === "ok" && todayNotices.length > 0) {
    const detail = closingDetailLine(todayNotices);
    entryRows.push({
      id: "news-sec-closing",
      icon: "closing",
      name: "공고",
      strong: `오늘 마감 ${todayNotices.length}건`,
      rest: detail ? ` · ${detail}` : "",
    });
  } else if (extras.noticesState === "ok" && soonNotices.length > 0) {
    const closingCount = extras.notices.filter(
      (n) => n.status === "closing",
    ).length;
    entryRows.push({
      id: "news-sec-closing",
      icon: "closing",
      name: "공고",
      strong: null,
      rest:
        closingCount > 0
          ? `마감 임박 ${closingCount}건 · 가장 빠른 마감 ${dateLabel(soonNotices[0].receiptEnd)}`
          : `접수 중 공고 · 가장 빠른 마감 ${dateLabel(soonNotices[0].receiptEnd)}`,
    });
  }
  if (extras.benefits.length > 0) {
    entryRows.push({
      id: "news-sec-benefits",
      icon: "benefits",
      name: "혜택",
      strong: null,
      rest: `받을 수 있는 혜택 ${extras.benefits.length}건`,
    });
  }
  if (result?.ok && items.length > 0) {
    const counts = newsDayCounts(items, today);
    entryRows.push({
      id: "news-sec-list",
      icon: "list",
      name: "공식 소식",
      strong: null,
      rest: `오늘 ${counts.today}건 · 최근 7일 ${counts.recent7}건`,
    });
  }
  if (extras.kosis.length > 0) {
    const first = extras.kosis[0];
    const [year, month] = first.period.split("-");
    entryRows.push({
      id: "news-sec-kosis",
      icon: "kosis",
      name: "가격 지표",
      strong: null,
      rest: `${first.name} ${String(first.value)}${
        year && month ? ` · ${year}년 ${Number(month)}월 기준` : ""
      }`,
    });
  }
  if (extras.videos.length > 0) {
    const todayVideos = extras.videos.filter(
      (v) => v.publishedAt === today,
    ).length;
    const channels = [...new Set(extras.videos.map((v) => v.channel))];
    entryRows.push({
      id: "news-sec-video",
      icon: "video",
      name: "공식 채널 영상",
      strong: null,
      rest:
        todayVideos > 0
          ? `오늘 게시 ${todayVideos}건 · ${channels.join("·")}`
          : `최신 영상 ${extras.videos.length}건 · ${channels.join("·")}`,
    });
  }

  const showHero = Boolean(result?.ok) || extras.noticesState === "ok";

  return (
    <section aria-label="부동산 소식" className="policy-news">
      <div className="news-screen-head">
        <button type="button" className="text-btn" onClick={p.onClose}>
          ‹ 뒤로
        </button>
      </div>
      <div className="news-date-head">
        <h2 className="news-date-title">{dateLabel(today)} 소식</h2>
        {result && (
          <p className="card-meta news-date-meta">
            {fetchedAtLabel(result.fetchedAt)}
            {result.stale ? " · 이전 조회 결과" : ""}
          </p>
        )}
        {result?.note && <p className="section-note">{result.note}</p>}
      </div>

      {!result && !failed && (
        <p className="section-note">소식을 불러오는 중이에요…</p>
      )}
      {(failed || (result && !result.ok)) && (
        <div className="dup-box">
          <p className="card-meta">
            {result?.note ??
              "소식을 불러오지 못했습니다. 다른 탭은 그대로 볼 수 있습니다."}
          </p>
          <button type="button" className="btn" onClick={reload}>
            다시 조회하기
          </button>
        </div>
      )}

      {showHero && (
        <ConclusionHero
          headline={conclusion.headline}
          detail={
            todayNotices.length > 0
              ? closingDetailLine(todayNotices)
              : null
          }
          coreLine={conclusion.coreLine}
          action={conclusion.action}
          onAction={onConclusionAction}
        />
      )}

      {summaryItem && (
        <div id="news-summary-card" className="news-anchor">
          <NewsCard item={summaryItem} summaryCard />
        </div>
      )}

      <NewsEntryRows rows={entryRows} />

      <ClosingSection
        todayNotices={todayNotices}
        soonNotices={soonNotices}
        today={today}
        onOpenCheongyak={p.onOpenCheongyak}
      />
      <BenefitsSection items={extras.benefits} />

      {result?.ok && (
        <section
          id="news-sec-list"
          className="news-sec"
          aria-label="공식 소식 전체"
        >
          <NewsSectionHead
            title="공식 소식 전체"
            sub={
              summaryInList
                ? "위 요약 카드 1건은 목록에서 뺐어요."
                : undefined
            }
          />
          {/* 필터는 목록에만 적용되므로 목록 바로 위에 둔다. */}
          <div className="news-list-filters">
            <div
              className="chip-row chip-scroll"
              role="group"
              aria-label="분야 필터"
            >
              {FIELDS.map((f) => (
                <button
                  key={f}
                  type="button"
                  className={field === f ? "chip on" : "chip"}
                  aria-pressed={field === f}
                  onClick={() => setField(f)}
                >
                  {f}
                </button>
              ))}
            </div>
            <div className="chip-row" role="group" aria-label="중요도 필터">
              {GRADE_OPTIONS.map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  className={
                    grades.join() === opt.grades.join() ? "chip on" : "chip"
                  }
                  aria-pressed={grades.join() === opt.grades.join()}
                  onClick={() => setGrades(opt.grades)}
                >
                  {opt.label}
                </button>
              ))}
              <button
                type="button"
                className={officialOnly ? "chip on" : "chip"}
                aria-pressed={officialOnly}
                onClick={() => setOfficialOnly((v) => !v)}
              >
                공식만 보기
              </button>
              <button
                type="button"
                className={mineOnly ? "chip on" : "chip"}
                aria-pressed={mineOnly}
                onClick={() => setMineOnly((v) => !v)}
              >
                내 상황만 보기
              </button>
            </div>
            {mineOnly && (
              <p className="section-note">
                {myAudiences.length > 0
                  ? `제목에 ${myAudiences.join("·")} 대상이 드러난 발표만 표시합니다. 규제·금리처럼 모두에게 중요한 발표도 제목에 대상이 없으면 빠질 수 있습니다.`
                  : "내 정보에서 상황을 먼저 고르면, 제목에 그 대상이 드러난 발표만 골라 표시합니다."}
              </p>
            )}
          </div>

          {visible.length === 0 && (
            <div className="dup-box">
              <p className="card-meta">
                {filtered.length > 0
                  ? "이 조건에 맞는 소식은 위 요약 카드에 나온 1건뿐이에요."
                  : mineOnly
                    ? "이 조건에 맞는 공식 발표가 아직 없어요. 내 상황 필터는 제목에 대상이 드러난 발표만 남겨서 비는 날이 많습니다."
                    : "이 조건에 맞는 공식 발표가 아직 없어요. 등급 범위 확대 필요."}
              </p>
              <button type="button" className="btn" onClick={resetFilters}>
                전체 보기
              </button>
            </div>
          )}

          {groups.map((group) => (
            <div key={group.label} className="news-date-group">
              <h4 className="news-date-label">{group.label}</h4>
              <div className="card-list policy-news-list">
                {group.items.map((item) => (
                  <NewsCard key={item.url} item={item} />
                ))}
              </div>
            </div>
          ))}
        </section>
      )}

      <KosisSection items={extras.kosis} />
      <YoutubeSection items={extras.videos} />

      {/* 출처 설명·고지 문구는 출처 안내 토글 한 군데에만 둔다
          (Kim 지시 2026-12-24). 기본 접힘, 제목 줄을 누르면 펼쳐진다. */}
      <NewsSourceFooter />
    </section>
  );
}
