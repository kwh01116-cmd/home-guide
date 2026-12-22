// 부동산 소식 코너 (블렌드 1안 헤더 진입점형 + 하단 배너 절충, 2026-12-21).
// 앱 전반 코너다: 어느 탭에서든 상단 '소식' 버튼으로 전용 화면에 들어가고,
// 홈에는 핵심 1건 코너, 새 핵심이 있을 때만 탭바 위 한 줄 배너가 뜬다.
// 조회는 앱에서 한 번만 해서 헤더 점·홈 코너·배너·전용 화면이 공유한다.
// 공식(A등급) 보도자료 제목·출처·날짜·원문 링크·태그·등급만 보여준다.
// 본문 요약·숫자 요약 없음. 계산 로직과 무관하다.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  audiencesForSituation,
  coreNewsKey,
  DEFAULT_POLICY_NEWS_FILTER,
  fetchPolicyNews,
  filterPolicyNews,
  groupPolicyNewsByDate,
  newCoreItems,
  type PolicyNewsField,
  type PolicyNewsGrade,
  type PolicyNewsItem,
  type PolicyNewsResult,
} from "./policyNews";
import { safeSetItem } from "./storage";
import { Fold } from "./ui";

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
    () => (result?.ok ? newCoreItems(result.items, seenKeys) : []),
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
      <span className="signal-chip news-tag-plain">
        {item.trust === "A" ? "공식 원문" : "언론 신호"}
      </span>
      {item.direction && (
        <span className="signal-chip news-tag-plain">{item.direction}</span>
      )}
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
      <p className="card-meta">
        {item.source} · {item.publishedAt ?? "날짜 미확인"}
        {item.alsoFrom && item.alsoFrom.length > 0
          ? ` · 관련 보도 ${item.alsoFrom.join(", ")}`
          : ""}
      </p>
      {(item.gradeReasons.length > 0 || item.audiences.length > 0) && (
        <p className="card-meta">
          {item.gradeReasons.length > 0
            ? `등급 근거: ${item.gradeReasons.join(", ")}`
            : ""}
          {item.gradeReasons.length > 0 && item.audiences.length > 0
            ? " · "
            : ""}
          {item.audiences.length > 0
            ? `영향 대상: ${item.audiences.join(", ")}`
            : ""}
        </p>
      )}
      <p className="policy-news-origin">
        <a href={item.url} target="_blank" rel="noreferrer">
          원문 보기 ›
        </a>
      </p>
    </article>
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
 * 홈 코너: 핵심 1건만. 핵심이 없는 날은 한 줄로 접힌다.
 * 조회 실패가 홈 결론·행동을 막지 않게 코너 안에서만 안내한다.
 */
export function NewsHomeCorner(p: {
  feed: PolicyNewsFeed;
  onOpen: () => void;
}) {
  const { result, failed } = p.feed;
  const core = result?.ok
    ? result.items.find((item) => item.grade === "핵심")
    : undefined;
  const majorCount = result?.ok
    ? result.items.filter((item) => item.grade === "주요").length
    : 0;

  if (!core) {
    const line = !result && !failed
      ? "부동산 소식을 불러오는 중…"
      : failed || (result && !result.ok)
        ? "부동산 소식을 불러오지 못했습니다"
        : majorCount > 0
          ? `새 핵심 없음 · 주요 ${majorCount}건`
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
      <article className="card policy-news-card">
        <NewsTags item={core} />
        <h3 className="policy-news-title">
          <a href={core.url} target="_blank" rel="noreferrer">
            {core.title}
          </a>
        </h3>
        <p className="card-meta">
          {core.source} · {core.publishedAt ?? "날짜 미확인"}
        </p>
      </article>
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
          공식 출처 7곳 · 조회 시점 기준 · 출처 원문 링크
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

      <Fold title="출처 안내" summary="공식 7곳">
        <p className="card-meta">
          정책브리핑(국토교통부)·금융위원회·재정경제부·서울시·한국부동산원·
          한국은행·한국주택금융공사의 보도자료 목록을 조회 시점에 읽어
          제목·출처·날짜·원문 링크만 보여줍니다. 본문은 복제하지 않으며,
          금리 등 숫자는 원제목에 있는 경우에만 그대로 표시됩니다. 목록
          반영이 늦어질 수 있어 확정 내용은 원문에서 확인하시기 바랍니다.
        </p>
      </Fold>
    </section>
  );
}
