// 부동산 소식 코너 (블렌드 1안 헤더 진입점형 + 하단 배너 절충, 2026-12-21).
// 앱 전반 코너다: 어느 탭에서든 상단 '소식' 버튼으로 전용 화면에 들어가고,
// 홈에는 핵심 1건 코너, 새 핵심이 있을 때만 탭바 위 한 줄 배너가 뜬다.
// 조회는 앱에서 한 번만 해서 헤더 점·홈 코너·배너·전용 화면이 공유한다.
// 공식(A등급) 보도자료 제목·출처·날짜·원문 링크·태그·등급만 보여준다.
// 본문 요약·숫자 요약 없음. 계산 로직과 무관하다.
//
// 숏텐츠 배너 (2026-12-23 목업 확정안 적용): 홈 코너 축소 배너와 전용
// 화면 상단 카드가 같은 규칙으로 순환한다 — 핵심+주요+참고 최신 6건,
// 4초 자동 넘김(진행 막대는 Kim 지시 2026-12-24로 숨김 — 알아서
// 넘어가기만 한다), 직접 고르면 12초 멈췄다 재개,
// 일시정지/재생 버튼 상시, 포인터·키보드 포커스·숨은 탭에서는 멈춤,
// 움직임 줄이기 설정이면 자동 넘김을 끄고 문구로 알린다.
// 이미지·본문 요약은 데이터에 없어 분야 아이콘 타일+칩+출처·날짜+
// 원문 버튼으로만 보여준다. 등급 근거·신뢰도 코드는 화면에 내지 않는다.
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

function NewsCard({ item }: { item: PolicyNewsItem }) {
  return (
    <article className="card policy-news-card">
      <NewsTags item={item} />
      <h3 className="policy-news-title">
        <a href={item.url} target="_blank" rel="noreferrer">
          {item.title}
        </a>
      </h3>
      <NewsSummary item={item} />
      <p className="card-meta">
        {item.source} · {item.publishedAt ?? "날짜 미확인"}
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

function dateShort(iso: string | null): string {
  if (!iso) return "날짜 미확인";
  const [, m, d] = iso.split("-");
  return `${Number(m)}.${Number(d)}`;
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

function rotationStatus(r: ShorttentsRotation, length: number): {
  live: string;
  paused: boolean;
  message: string;
} {
  if (length <= 1) {
    return { live: "소식 1건", paused: true, message: "지금 보여드릴 소식은 1건이에요." };
  }
  if (r.reduced) {
    return {
      live: "자동 넘김 꺼짐",
      paused: true,
      message: "움직임 줄이기 설정이라 자동으로 넘어가지 않아요. 행을 누르면 그 소식을 볼 수 있어요.",
    };
  }
  if (!r.playing) {
    return {
      live: "멈춤",
      paused: true,
      message: "자동 넘김을 멈췄어요. 재생 버튼을 누르면 다시 넘어가요.",
    };
  }
  if (r.manualLeftSec !== null) {
    return {
      live: "잠시 멈춤",
      paused: true,
      message: `직접 고른 소식을 보는 중이에요. ${r.manualLeftSec}초 뒤 자동으로 다시 넘어가요.`,
    };
  }
  return {
    live: "자동 넘김",
    paused: false,
    message: "알아서 다음 소식으로 넘어가요. 행을 누르면 그 소식을 볼 수 있어요.",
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
 * 전용 화면 상단 숏텐츠 카드: 제목 행이 쌓이고 한 행만 펼쳐지며
 * 자동으로 다음 행으로 넘어간다. 헤더부터 펼쳐진 행까지 한 장의
 * 카드 표면으로 읽히게, 카드 전체에 그린 틴트 그라데이션과 왼쪽
 * 등급 레일(헤더까지 연장)을 깔고 활성 행 경계선은 없앴다.
 */
function ShorttentsCard(p: { pool: PolicyNewsItem[] }) {
  const r = useShorttentsRotation(p.pool.length);
  const active = p.pool[r.index];
  const status = rotationStatus(r, p.pool.length);
  if (!active) return null;
  return (
    <section
      className="shorttents"
      aria-label="지금 봐야 할 소식"
      style={
        { "--st-rail": railColor(active.grade), "--st-dir": r.dir } as CSSProperties
      }
      {...r.handlers}
    >
      <div className="st-head">
        <span className="st-head-title">지금 봐야 할 소식</span>
        <span className={status.paused ? "st-live paused" : "st-live"}>
          <i aria-hidden="true" />
          {status.live}
        </span>
        <span className="st-head-spacer" />
        <RotationToggle rotation={r} />
      </div>
      <p className="st-status">{status.message}</p>
      <div className="st-rows">
        {p.pool.map((item, i) => {
          const isActive = i === r.index;
          return (
            <div
              key={item.url}
              className={isActive ? "st-row active" : "st-row"}
              style={{ "--st-row-rail": railColor(item.grade) } as CSSProperties}
            >
              <button
                type="button"
                className="st-rowhead"
                onClick={() => r.goTo(i, true)}
                aria-expanded={isActive}
                aria-label={item.title}
              >
                <span className="st-tile">
                  <FieldIcon field={item.fields[0]} size={22} />
                </span>
                <span className="st-title">{item.title}</span>
                {/* 등급·날짜는 활성 행에서 접히며 사라진다(즉시 언마운트하면
                    제목 폭이 뚝 넓어져 전환이 끊긴다). 버튼 aria-label이
                    제목이라 보조기술에는 중복으로 읽히지 않는다. */}
                <span
                  className={`st-grade-mini${
                    item.grade === "핵심" ? " g-core" : ""
                  }`}
                  aria-hidden="true"
                >
                  {item.grade}
                </span>
                <span className="st-date" aria-hidden="true">
                  {dateShort(item.publishedAt)}
                </span>
              </button>
              <div className="st-detail" aria-hidden={!isActive}>
                <div className="st-detail-in">
                  <div
                    className="st-detail-body"
                    data-ui-audit-allow="child-outside-parent off-token"
                    data-ui-audit-reason="접힌 행 상세는 grid 0fr로 접혀 bbox가 행 밖에 있는 게 정상, 왼쪽 72px는 카드 패딩16+타일44+간격12 정렬값"
                  >
                    <NewsTags item={item} />
                    <p className="st-meta">
                      <b>{item.source}</b> · {dateLabel(item.publishedAt)}
                      {item.publishedAt ? " 발표" : ""}
                    </p>
                    <NewsSummary item={item} compact />
                    <div className="st-actions">
                      <a
                        className="st-origin-btn"
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        tabIndex={isActive ? undefined : -1}
                      >
                        원문 보기 ›
                      </a>
                      <span className="st-count">
                        {i + 1} / {p.pool.length}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="st-foot">
        <RotationDots pool={p.pool} rotation={r} />
      </div>
    </section>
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

/**
 * 마감 임박 공고(청약홈 분양정보 API, 블록 ④). 소식은 선별만 보여주고
 * 상세는 청약 탭과 공고 원문이 맡는다. 조회 실패·해당 없음이면 조용히
 * 숨는다 — 소식 본문을 막지 않는다.
 */
function ClosingNotices() {
  const [notices, setNotices] = useState<ApplyhomeNotice[]>([]);
  useEffect(() => {
    let alive = true;
    fetchApplyhome("nationwide")
      .then((result) => {
        if (alive && result.status === "ok") {
          setNotices(selectClosingNotices(result.notices));
        }
      })
      .catch(() => {
        // 숨김 유지
      });
    return () => {
      alive = false;
    };
  }, []);
  if (notices.length === 0) return null;
  return (
    <section className="card policy-news-card" aria-label="마감 임박 공고">
      <h3 className="section-title">마감 임박 공고</h3>
      <p className="card-meta">청약홈 분양정보 · 접수 마감 빠른 순</p>
      <div className="closing-notice-list">
        {notices.map((notice) => (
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
            <span className="signal-chip news-grade-core">
              {notice.statusLabel}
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
    </section>
  );
}

/**
 * 받을 수 있는 혜택(정부24 공공서비스 API, 블록 ④b). 활용신청 전이면
 * 서버가 not_registered를 돌려주고 카드는 조용히 숨는다.
 */
function GovBenefitsCard() {
  const [items, setItems] = useState<
    Array<{
      name: string;
      summary: string;
      agency: string;
      deadline: string;
      url: string | null;
    }>
  >([]);
  useEffect(() => {
    let alive = true;
    fetch("/api/gov-benefits", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    })
      .then((res) => res.json())
      .then((data) => {
        if (alive && data?.status === "ok" && Array.isArray(data.items)) {
          setItems(data.items);
        }
      })
      .catch(() => {
        // 숨김 유지
      });
    return () => {
      alive = false;
    };
  }, []);
  if (items.length === 0) return null;
  return (
    <section className="card policy-news-card" aria-label="받을 수 있는 혜택">
      <h3 className="section-title">받을 수 있는 혜택</h3>
      <p className="card-meta">정부24 공공서비스 · 신혼·주거 관련</p>
      <div className="closing-notice-list">
        {items.map((item) => (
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
    </section>
  );
}

/**
 * 주택가격지수 카드(KOSIS, 2026-12-24). 한국부동산원
 * 전국주택가격동향조사의 매매·전세·월세 지수 최신값만 보여주고,
 * 키가 없거나 조회가 실패하면 조용히 숨는다. 지표명·수치·기준시점·
 * 출처·원문 링크만 표시한다.
 */
function KosisCard() {
  const [items, setItems] = useState<
    Array<{
      name: string;
      value: number;
      period: string;
      changePct: number | null;
      unit: string | null;
      tableName: string;
      url: string | null;
    }>
  >([]);
  useEffect(() => {
    let alive = true;
    fetch("/api/kosis-indicators", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    })
      .then((res) => res.json())
      .then((data) => {
        if (alive && data?.status === "ok" && Array.isArray(data.items)) {
          setItems(data.items);
        }
      })
      .catch(() => {
        // 숨김 유지
      });
    return () => {
      alive = false;
    };
  }, []);
  if (items.length === 0) return null;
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
    <section className="card policy-news-card" aria-label="주택가격지수">
      <h3 className="section-title">주택가격지수</h3>
      <p className="card-meta">
        한국부동산원 전국주택가격동향조사 · 전국 주택종합
      </p>
      <p className="news-summary-line">
        전국 주택종합 지수와 전월 대비 변동을 보여줘요.
      </p>
      <div className="closing-notice-list">
        {items.map((item) => (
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
      <p className="news-summary-source">
        출처: 한국부동산원 전국주택가격동향조사, 통계청 KOSIS. 지수는
        기준시점을 100으로 본 값입니다. 확정 내용은 원문에서
        확인하시기 바랍니다.
      </p>
    </section>
  );
}

/**
 * 유튜브 독립 블록(블록 ⑤). 공식 소식과 섞지 않고 따로 보여주며,
 * API 키가 없으면 조용히 숨는다. 제목·채널·링크만 표시한다.
 */
function YoutubeBlock() {
  const [items, setItems] = useState<
    Array<{ title: string; channel: string; publishedAt: string | null; url: string }>
  >([]);
  useEffect(() => {
    let alive = true;
    fetch("/api/youtube-news", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    })
      .then((res) => res.json())
      .then((data) => {
        if (alive && data?.status === "ok" && Array.isArray(data.items)) {
          setItems(data.items);
        }
      })
      .catch(() => {
        // 숨김 유지
      });
    return () => {
      alive = false;
    };
  }, []);
  if (items.length === 0) return null;
  return (
    <section className="card policy-news-card" aria-label="공식 채널 주거 영상">
      <h3 className="section-title">공식 채널 주거 영상</h3>
      <p className="card-meta">유튜브 공식 채널 최신 영상 · 영상 보기를 누르면 유튜브로 이동해요</p>
      <div className="closing-notice-list">
        {items.map((item) => (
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
    </section>
  );
}

/**
 * 출처 안내 푸터 토글 (Kim 지시 2026-12-24: "저 푸터도 좀 토글형식으로").
 * 기본은 접힌 상태로 제목 줄만 보이고, 누르면 설명문이 펼쳐진다.
 * 문구 내용은 푸터 시절 그대로다.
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
            정책브리핑(국토교통부·보건복지부·국세청·고용노동부·
            성평등가족부·국무조정실)·금융위원회·재정경제부·
            서울시·한국부동산원·한국은행·한국주택금융공사·SH공사의
            보도자료·공고 목록을 조회 시점에 읽어 제목·출처·날짜·원문
            링크를 보여줍니다. 공공누리 제1유형(출처표시) 표시가 건별로
            확인된 정책브리핑 자료만 자체 문장으로 요약해 함께 보여드리며,
            사진·이미지는 사용하지 않습니다. 표시가 없는 자료는 제목과
            원문 링크만 보여줍니다. 목록 반영이 늦어질 수 있어 확정 내용은
            원문에서 확인하시기 바랍니다.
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

/** 전용 소식 화면: 분야·등급·공식만·내 상황 필터 + 날짜 그룹. */
export function PolicyNewsScreen(p: {
  feed: PolicyNewsFeed;
  userType: string | undefined;
  onClose: () => void;
}) {
  const { result, failed, reload } = p.feed;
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

  const visible = useMemo(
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
  const groups = useMemo(
    () => groupPolicyNewsByDate(visible, kstToday()),
    [visible],
  );
  // 숏텐츠 풀은 아래 목록 필터와 무관하게 핵심+주요+참고 최신 6건 고정.
  // 필터를 바꿀 때마다 배너가 재구성되면 읽던 흐름이 끊긴다.
  const shorttentsPool = useMemo(
    () => (result?.ok ? selectShorttentsPool(result.items, undefined, kstToday()) : []),
    [result],
  );
  const resetFilters = () => {
    setField(DEFAULT_POLICY_NEWS_FILTER.field);
    setGrades(DEFAULT_POLICY_NEWS_FILTER.grades);
    setOfficialOnly(DEFAULT_POLICY_NEWS_FILTER.officialOnly);
    setMineOnly(false);
  };

  return (
    <section aria-label="부동산 소식" className="policy-news">
      <div className="news-screen-head">
        <button type="button" className="text-btn" onClick={p.onClose}>
          ‹ 뒤로
        </button>
      </div>
      <div className="card policy-news-card">
        <h2 className="section-title policy-news-heading">부동산 소식</h2>
        <p className="card-meta">
          공식 출처 13곳 · 조회 시점 기준 · 출처 원문 링크
          {result && (
            <>
              <br />
              {fetchedAtLabel(result.fetchedAt)}
              {result.stale ? " · 이전 조회 결과" : ""}
            </>
          )}
        </p>
        {result?.note && <p className="section-note">{result.note}</p>}

        <div className="chip-row chip-scroll" role="group" aria-label="분야 필터">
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
              className={grades.join() === opt.grades.join() ? "chip on" : "chip"}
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

        {!result && !failed && (
          <p className="section-note">공식 출처를 조회하고 있습니다…</p>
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
        {result?.ok && visible.length === 0 && (
          <div className="dup-box">
            <p className="card-meta">
              이 조건에 맞는 공식 발표가 아직 없어요.
              {mineOnly
                ? " 내 상황 필터는 제목에 대상이 드러난 발표만 남겨서 비는 날이 많습니다."
                : " 등급 범위 확대 필요."}
            </p>
            <button type="button" className="btn" onClick={resetFilters}>
              전체 보기
            </button>
          </div>
        )}
      </div>

      {result?.ok && shorttentsPool.length > 0 && (
        <ShorttentsCard pool={shorttentsPool} />
      )}

      <ClosingNotices />
      <KosisCard />
      <GovBenefitsCard />
      <YoutubeBlock />

      {groups.map((group) => (
        <div key={group.label} className="news-date-group">
          <h3 className="news-date-label">{group.label}</h3>
          <div className="card-list policy-news-list">
            {group.items.map((item) => (
              <NewsCard key={item.url} item={item} />
            ))}
          </div>
        </div>
      ))}

      {/* 출처 안내는 카드가 아니라 화면 맨 아래 푸터 토글로 작게 둔다
          (Kim 지시 2026-12-24). 기본 접힘, 제목 줄을 누르면 펼쳐진다. */}
      <NewsSourceFooter />
    </section>
  );
}
