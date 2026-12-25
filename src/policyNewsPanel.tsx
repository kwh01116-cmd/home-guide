// 부동산 소식 코너 (2026-12-24 제안 ① 오늘 결론형으로 개편).
// 전용 화면: 날짜 제목+갱신 메타 → 초록 "오늘 결론" 히어로
// (오늘 마감 공고 수 + 핵심 소식 1줄) → 요약 카드 1개 → 종류별
// 진입점 행(공고/혜택/공식 소식/가격 지표/공식 채널 영상) →
// 오늘 마감 공고 → 혜택 → 공식 소식 전체(필터는 목록 바로 위) →
// 가격 지표 → 영상 독립 블록 → 고지·출처 안내.
// 요약 카드 건은 아래 목록에서 빼 중복을 없앤다. 필터는 목록에만
// 적용되므로 히어로 아래가 아니라 목록 가까이에 둔다.
// 홈 코너 숏텐츠 배너와 하단 한 줄 배너는 유지한다 — 홈 진입점
// 역할이라 전용 화면 구조와 무관하고, 자동 넘김(4초, 진행 막대
// 비표시)·크로스페이드 규칙도 그대로다. 전용 화면 숏텐츠 카드는
// 결론 히어로와 겹치고 목록 중복의 원인이라 걷어냈다.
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
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  audiencesForSituation,
  coreNewsKey,
  DEFAULT_POLICY_NEWS_FILTER,
  fetchPolicyNews,
  filterPolicyNews,
  groupPolicyNewsByDate,
  newCoreItems,
  selectClosingNotices,
  type PolicyNewsField,
  type PolicyNewsGrade,
  type PolicyNewsItem,
  type PolicyNewsResult,
} from "./policyNews";
import { selectShorttentsPool } from "./policyNewsPool";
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
/** 닫은 배너의 핵심 키. 같은 핵심은 다시 뜨지 않는다. */
const DISMISSED_KEY = "home-guide:news-banner-dismissed:v1";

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
  /** 마지막 열람 이후 새로 생긴 핵심(점·배너 판단용) */
  freshCore: PolicyNewsItem[];
  hasNewCore: boolean;
  /** 배너에 띄울 핵심 1건. 닫은 핵심은 제외하고, 없으면 null */
  bannerItem: PolicyNewsItem | null;
  dismissBanner: () => void;
  /** 전용 화면을 열 때 호출: 지금 핵심을 전부 본 것으로 기록해 점을 끈다 */
  markSeen: () => void;
}

export function usePolicyNewsFeed(): PolicyNewsFeed {
  const [result, setResult] = useState<PolicyNewsResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [seenKeys, setSeenKeys] = useState<string[]>(() => loadKeys(SEEN_KEY));
  const [dismissedKeys, setDismissedKeys] = useState<string[]>(() =>
    loadKeys(DISMISSED_KEY),
  );
  const loadingRef = useRef(false);

  const reload = useCallback(() => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    fetchPolicyNews()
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
  const bannerItem = useMemo(
    () =>
      freshCore.find((item) => !dismissedKeys.includes(coreNewsKey(item))) ??
      null,
    [freshCore, dismissedKeys],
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

  const dismissBanner = useCallback(() => {
    if (!bannerItem) return;
    // 닫으면 지금 새 핵심 묶음 전체가 다시 뜨지 않는다. 하나씩 닫게 하면
    // 핵심이 여러 건인 날 배너가 연달아 떠 광고처럼 느껴진다. 이후 새로
    // 생긴 핵심만 다시 배너로 알린다. (헤더 점은 열람 전까지 남는다)
    const keys = [
      ...new Set([...dismissedKeys, ...freshCore.map(coreNewsKey)]),
    ].slice(-100);
    safeSetItem(DISMISSED_KEY, JSON.stringify(keys));
    setDismissedKeys(keys);
  }, [bannerItem, dismissedKeys, freshCore]);

  return {
    result,
    failed,
    reload,
    freshCore,
    hasNewCore: freshCore.length > 0,
    bannerItem,
    dismissBanner,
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

/* ── 숏텐츠 순환 (홈 축소 배너 · 전용 화면 카드 공용) ── */

const ROTATE_MS = 4000; // 자동 넘김 주기
const RESUME_AFTER_MS = 12000; // 직접 고른 뒤 자동 넘김 재개까지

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

interface ShorttentsRotation {
  index: number;
  playing: boolean;
  reduced: boolean;
  /** 직접 고른 뒤 재개까지 남은 초. 해당 없으면 null */
  manualLeftSec: number | null;
  goTo: (next: number, manual: boolean) => void;
  toggle: () => void;
  /** 마지막 이동 방향(다음 +1 / 이전 -1). 전환이 흐르는 방향을 맞춘다 */
  dir: number;
  handlers: {
    onPointerEnter: (e: ReactPointerEvent) => void;
    onPointerLeave: () => void;
    onPointerDown: (e: ReactPointerEvent) => void;
    onPointerUp: (e: ReactPointerEvent) => void;
    onClickCapture: (e: { preventDefault: () => void; stopPropagation: () => void }) => void;
    onFocus: (e: { target: EventTarget }) => void;
    onBlur: (e: {
      currentTarget: HTMLElement;
      relatedTarget: EventTarget | null;
    }) => void;
    onKeyDown: (e: { key: string }) => void;
  };
}

/**
 * 순환 시계: 4초가 차면 다음 항목으로 넘어간다. 진행 막대는 보여주지
 * 않는다(Kim 지시 2026-12-24) — 멈춤 여부는 일시정지 버튼 아이콘과
 * 상태 문구(자동 넘김/멈춤/잠시 멈춤)로 읽힌다.
 */
function useShorttentsRotation(length: number): ShorttentsRotation {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [manualUntil, setManualUntil] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [dir, setDir] = useState(1);
  const elapsedRef = useRef(0);
  const holdRef = useRef(false);
  const swipeRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickUntilRef = useRef(0);
  const stateRef = useRef({ index, playing, reduced, manualUntil, length });
  stateRef.current = { index, playing, reduced, manualUntil, length };

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // 풀 크기가 줄면 인덱스를 범위 안으로 되돌린다.
  useEffect(() => {
    if (index >= length) setIndex(0);
  }, [index, length]);

  const goTo = useCallback((next: number, manual: boolean) => {
    const s = stateRef.current;
    if (s.length === 0) return;
    if (next !== s.index) setDir(next > s.index ? 1 : -1);
    setIndex(((next % s.length) + s.length) % s.length);
    elapsedRef.current = 0;
    if (manual && s.playing && !s.reduced) {
      setManualUntil(Date.now() + RESUME_AFTER_MS);
      setNowMs(Date.now());
    }
  }, []);

  const toggle = useCallback(() => {
    const s = stateRef.current;
    if (s.reduced) return;
    setPlaying((v) => !v);
    setManualUntil(0);
    elapsedRef.current = 0;
  }, []);

  useEffect(() => {
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = now - last;
      last = now;
      const s = stateRef.current;
      if (s.manualUntil > Date.now() - 1000) {
        // 남은 초 문구는 1초 단위로만 다시 그린다. 만료 직후 1초까지
        // 갱신해야 문구가 '잠시 멈춤 1초 뒤'에 고정되지 않고
        // '자동 넘김'으로 돌아온다(실제 재개와 표시 일치).
        setNowMs((prev) =>
          Math.floor(Date.now() / 1000) !== Math.floor(prev / 1000)
            ? Date.now()
            : prev,
        );
      }
      const running =
        s.playing &&
        !s.reduced &&
        s.length > 1 &&
        !holdRef.current &&
        !document.hidden &&
        Date.now() >= s.manualUntil;
      if (running) {
        elapsedRef.current += dt / ROTATE_MS;
        if (elapsedRef.current >= 1) {
          elapsedRef.current = 0;
          setDir(1);
          setIndex((i) => (i + 1) % s.length);
        }
      }
    }, 100);
    return () => window.clearInterval(id);
  }, []);

  const manualLeftSec =
    manualUntil > nowMs ? Math.ceil((manualUntil - nowMs) / 1000) : null;

  return {
    index: length === 0 ? 0 : Math.min(index, length - 1),
    playing,
    reduced,
    manualLeftSec,
    goTo,
    toggle,
    dir,
    handlers: {
      // 마우스가 카드 위에 머무는 동안만 멈춘다. 터치는 탭 뒤에도
      // pointerenter가 남을 수 있어 제외한다(12초 재개 규칙이 우선).
      onPointerEnter: (e) => {
        if (e.pointerType === "mouse") holdRef.current = true;
      },
      onPointerLeave: () => {
        holdRef.current = false;
        swipeRef.current = null;
      },
      onPointerDown: (e) => {
        swipeRef.current = { x: e.clientX, y: e.clientY };
      },
      onPointerUp: (e) => {
        const start = swipeRef.current;
        swipeRef.current = null;
        if (!start) return;
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          suppressClickUntilRef.current = Date.now() + 350;
          goTo(stateRef.current.index + (dx < 0 ? 1 : -1), true);
        }
      },
      onClickCapture: (e) => {
        // 스와이프 직후 따라오는 클릭이 행 선택으로 오인되지 않게 막는다.
        if (Date.now() < suppressClickUntilRef.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      // 키보드 포커스가 카드 안에 있을 때만 멈춘다. 마우스 클릭으로
      // 생긴 포커스까지 멈추면 12초 뒤 재개가 영영 오지 않는다.
      onFocus: (e) => {
        const target = e.target as HTMLElement | null;
        if (target?.matches?.(":focus-visible")) holdRef.current = true;
      },
      onBlur: (e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          holdRef.current = false;
        }
      },
      onKeyDown: (e) => {
        if (e.key === "ArrowRight") goTo(stateRef.current.index + 1, true);
        if (e.key === "ArrowLeft") goTo(stateRef.current.index - 1, true);
      },
    },
  };
}

function RotationToggle(p: { rotation: ShorttentsRotation }) {
  const r = p.rotation;
  const showPause = r.playing && !r.reduced;
  return (
    <button
      type="button"
      className="st-toggle"
      onClick={r.toggle}
      disabled={r.reduced}
      aria-label={
        r.reduced
          ? "자동 넘김 꺼짐 (움직임 줄이기 설정)"
          : r.playing
            ? "자동 넘김 멈추기"
            : "자동 넘김 다시 켜기"
      }
    >
      {showPause ? (
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <rect x="2.5" y="2" width="3.2" height="10" rx="1" fill="currentColor" />
          <rect x="8.3" y="2" width="3.2" height="10" rx="1" fill="currentColor" />
        </svg>
      ) : (
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <path
            d="M4 2.2v9.6c0 .8.9 1.3 1.6.9l7-4.8c.6-.4.6-1.4 0-1.8l-7-4.8C4.9.9 4 1.4 4 2.2z"
            fill="currentColor"
          />
        </svg>
      )}
    </button>
  );
}

function RotationDots(p: {
  pool: PolicyNewsItem[];
  rotation: ShorttentsRotation;
}) {
  const r = p.rotation;
  return (
    <div className="st-dots" role="group" aria-label="소식 순서">
      {p.pool.map((item, i) => (
        <button
          key={item.url}
          type="button"
          className={i === r.index ? "st-dot on" : "st-dot"}
          onClick={() => r.goTo(i, true)}
          aria-label={`${i + 1}번째 소식: ${item.title}`}
          aria-current={i === r.index ? "true" : undefined}
        >
          <i aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

/**
 * 홈 코너 축소 배너: 한 건만 보여주고 같은 규칙으로 순환한다.
 * 본문을 누르면 소식 전체 화면으로 가고, 점·일시정지는 배너 안에서
 * 바로 쓸 수 있다(버튼 중첩 없이 영역을 나눴다).
 */
function NewsHomeBanner(p: { pool: PolicyNewsItem[]; onOpen: () => void }) {
  const r = useShorttentsRotation(p.pool.length);
  const item = p.pool[r.index];
  // 겹친 스택 높이는 활성 항목 높이로 맞추고 CSS 전환으로 움직인다.
  // 가장 긴 항목 높이를 고정하면 짧은 소식에서 빈 공간이 남고, 높이를
  // 그냥 두면 제목 줄 수만큼 한 프레임에 점프한다.
  const bodyRefs = useRef<Array<HTMLElement | null>>([]);
  const [stackH, setStackH] = useState<number | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const el = bodyRefs.current[r.index];
      if (el) setStackH(el.offsetHeight);
    };
    measure();
    const ro = new ResizeObserver(measure);
    bodyRefs.current.forEach((el) => el && ro.observe(el));
    return () => ro.disconnect();
  }, [r.index, p.pool]);
  if (!item) return null;
  const hint = r.reduced
    ? "눌러서 전체 보기"
    : !r.playing || r.manualLeftSec !== null
      ? "잠시 멈춤"
      : "자동으로 넘어가요";
  return (
    <section
      className="news-home-banner"
      aria-label="부동산 소식 배너"
      style={
        { "--st-rail": railColor(item.grade), "--st-dir": r.dir } as CSSProperties
      }
      {...r.handlers}
    >
      <button
        type="button"
        className="hb-main"
        onClick={p.onOpen}
        aria-label={`부동산 소식: ${item.title}. 눌러서 소식 전체 보기`}
      >
        {/* 풀 전체를 같은 칸에 겹쳐 두고 투명도·위치만 전환한다.
            한 건만 갈아 끼우면 옛 내용이 즉시 사라지고 제목 줄 수만큼
            배너 높이가 점프해 아래 내용이 흔들린다. 겹친 스택은 가장
            긴 제목 높이를 유지해 높이가 고정되고, 옛/새 내용이
            크로스페이드한다. 비활성은 aria-hidden이라 중복으로 읽히지
            않는다(버튼 aria-label이 현재 제목을 말한다). */}
        <span
          className="hb-stack"
          style={stackH === null ? undefined : { height: stackH }}
          data-ui-audit-allow="child-outside-parent vertical-clip"
          data-ui-audit-reason="겹친 스택의 비활성 항목은 활성 높이로 잘리는 게 정상(visibility hidden)"
        >
          {p.pool.map((entry, i) => (
            <span
              key={entry.url}
              ref={(el) => {
                bodyRefs.current[i] = el;
              }}
              className={i === r.index ? "hb-body on" : "hb-body"}
              aria-hidden={i !== r.index}
            >
              <span className="hb-tile">
                <FieldIcon field={entry.fields[0]} size={24} />
              </span>
              <span className="hb-main-text">
                <NewsTags item={entry} />
                <span className="hb-title">{entry.title}</span>
                <span className="hb-meta">
                  {entry.source} · {dateLabel(entry.publishedAt)}
                  {entry.publishedAt ? " 발표" : ""}
                </span>
              </span>
            </span>
          ))}
        </span>
      </button>
      <div className="hb-foot">
        <span className="hb-hint">{hint}</span>
        <RotationDots pool={p.pool} rotation={r} />
        <RotationToggle rotation={r} />
      </div>
    </section>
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
 * 홈 코너: 숏텐츠 축소 배너(핵심+주요+참고 최신 6건 순환).
 * 보여줄 소식이 없는 날·조회 실패는 한 줄로 접힌다.
 * 조회 실패가 홈 결론·행동을 막지 않게 코너 안에서만 안내한다.
 */
export function NewsHomeCorner(p: {
  feed: PolicyNewsFeed;
  onOpen: () => void;
}) {
  const { result, failed } = p.feed;
  const pool = useMemo(
    () => (result?.ok ? selectShorttentsPool(result.items, undefined, kstToday()) : []),
    [result],
  );

  if (pool.length === 0) {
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
      <NewsHomeBanner pool={pool} onOpen={p.onOpen} />
    </section>
  );
}

/**
 * 하단 한 줄 배너 절충: 새 핵심이 있을 때만 탭바 위에 뜬다.
 * 헤더 점은 '있다'는 신호만 주고 제목을 못 보여주므로, 배너가 제목 한 줄을
 * 맡는다. 대신 같은 핵심은 닫으면 다시 뜨지 않고, 덱·시트·모달이 열리면
 * 숨겨 광고처럼 따라다니지 않는다(App에서 suppressed로 제어).
 * 본문을 가리지 않게: 아래로 스크롤하거나 8초가 지나면 오른쪽 아래
 * '핵심 소식' 알약으로 축소된다(2026-12-22 감사 P1 — 스크롤 중 본문
 * 글자를 한 줄씩 가렸다). 맨 위로 돌아오면 다시 펼쳐지고, 알약을
 * 눌러도 소식 화면이 열리며, 닫기(✕)는 축소 상태에서도 된다.
 */
export function NewsBanner(p: {
  item: PolicyNewsItem;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (y < 40) setCollapsed(false);
      else if (y > lastY + 4) setCollapsed(true);
      lastY = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    const timer = window.setTimeout(() => setCollapsed(true), 8000);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.clearTimeout(timer);
    };
  }, []);
  return (
    <div
      className={collapsed ? "news-banner collapsed" : "news-banner"}
      role="status"
    >
      <button
        type="button"
        className="news-banner-main"
        onClick={p.onOpen}
        aria-label={`새 핵심 소식: ${p.item.title}. 눌러서 소식 화면 열기`}
      >
        <span className="news-banner-label">핵심 소식</span>
        <span className="news-banner-title">{p.item.title}</span>
        <span className="news-corner-chevron" aria-hidden="true">›</span>
      </button>
      <button
        type="button"
        className="news-banner-close"
        onClick={p.onDismiss}
        aria-label="이 소식 배너 닫기"
      >
        ✕
      </button>
    </div>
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
