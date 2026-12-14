import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import {
  ASSUMPTION_TEXT,
  DEFAULT_CONDITIONS,
  diagnose,
  evaluateCandidate,
  evaluatePaths,
  formatMan,
  resolveConditions,
  type Conditions,
  type ConditionsSource,
} from "./calc";
import {
  candidateSourceLine,
  CONDITION_CHIPS,
  isCandidateExpired,
  isCandidateStale,
  SEED_CANDIDATES,
  type Candidate,
} from "./data";
import {
  safeRemoveItem,
  safeSetItem,
  STORAGE_ERROR_EVENT,
  STORAGE_ERROR_MESSAGE,
  STORAGE_OK_EVENT,
} from "./storage";
const FindPanel = lazy(() =>
  import("./addCandidate").then((m) => ({ default: m.FindPanel })),
);
import {
  candidateMatchesPrefs,
  chipsFromPrefs,
  prefsFromChips,
  type SearchPrefs,
} from "./find";
import { SearchPrefsEditor } from "./searchPrefs";
import type { GuidePath } from "./guide";
const GuideCards = lazy(() =>
  import("./guide").then((m) => ({ default: m.GuideCards })),
);
import { Fold, Sheet } from "./ui";
const LoanDashboard = lazy(() =>
  import("./loan").then((m) => ({ default: m.LoanDashboard })),
);
const CandidateDetail = lazy(() =>
  import("./detail").then((m) => ({ default: m.CandidateDetail })),
);
const MapTab = lazy(() =>
  import("./mapTab").then((m) => ({ default: m.MapTab })),
);
import {
  pickReferenceTrade,
  tradeGapPct,
  type Trade,
  type TradeMatchInfo,
  type TradesResult,
} from "./trades";
import {
  CompareTable,
  isTerminalStage,
  JourneyChecklist,
  JOURNEY_STAGE_LABELS,
  JudgmentReport,
  loadJourney,
  loadMarks,
  SaveExcludeButtons,
  type CandidateMark,
  type JourneyStageId,
} from "./compare";
import type { ConsultApplyPatch } from "./consult";
import type { SimulatorApplyPatch } from "./simulate";
const Consult = lazy(() =>
  import("./consult").then((m) => ({ default: m.Consult })),
);
const FactorLibrary = lazy(() =>
  import("./factors").then((m) => ({ default: m.FactorLibrary })),
);
const Simulator = lazy(() =>
  import("./simulate").then((m) => ({ default: m.Simulator })),
);
import {
  AccountCard,
  applyExtra,
  collectExtra,
  useAuthSync,
  type UserStatePayload,
} from "./auth";

type Tab = "today" | "map" | "candidates" | "conditions";

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "today", label: "가이드", icon: "M3 11.5 12 4l9 7.5M5.5 10v9h13v-9M9.5 19v-5h5v5" },
  { id: "map", label: "지도", icon: "M12 21s-6.5-5.4-6.5-10.2A6.5 6.5 0 0 1 12 4a6.5 6.5 0 0 1 6.5 6.8C18.5 15.6 12 21 12 21Zm0-8.2a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6Z" },
  { id: "candidates", label: "후보", icon: "M5 20V9m7 11V4m7 16v-8" },
  { id: "conditions", label: "내 조건", icon: "M12 12.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8c.8-3.2 3.6-5 7-5s6.2 1.8 7 5" },
];

const STORAGE_KEY = "home-guide:v1";

/* ---------- URL 라우팅 (hash) ----------
   #/today · #/map · #/candidates · #/conditions, 상세는 #/<탭>/<후보 id>.
   새로고침해도 같은 화면이 열리고, 상세 링크를 공유할 수 있다. */
function parseRoute(): { tab: Tab; candidateId: string | null } {
  const parts = window.location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const tab = (TABS.some((t) => t.id === parts[0]) ? parts[0] : "today") as Tab;
  const candidateId = parts[1] ? decodeURIComponent(parts[1]) : null;
  return { tab, candidateId };
}
function routeHash(tab: Tab, candidateId?: string | null): string {
  return candidateId ? `#/${tab}/${encodeURIComponent(candidateId)}` : `#/${tab}`;
}

/* ---------- 테마 (시스템/라이트/다크) ---------- */
type ThemePref = "system" | "light" | "dark";
const THEME_KEY = "home-guide:theme";
function loadThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}
function applyTheme(pref: ThemePref) {
  const dark =
    pref === "dark" ||
    (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", dark ? "#0c1016" : "#f4f6f9");
}
const THEME_LABELS: Record<ThemePref, string> = {
  system: "시스템",
  light: "라이트",
  dark: "다크",
};

function LazyFallback() {
  return (
    <p className="section-note" role="status" style={{ padding: "16px 4px" }}>
      불러오는 중…
    </p>
  );
}

interface SavedState {
  conditions: Conditions;
  /** 예시값인지 본인 입력인지. 첫 로드에서 예시값이 저장돼도 사라지지 않는다. */
  conditionsSource: ConditionsSource;
  chips: string[];
  customCandidates?: Candidate[];
}

/** source가 없는 구버전 저장값: 예시값과 같으면 예시로 본다(값 자체는 동일). */
function inferSource(conditions: Conditions): ConditionsSource {
  const c = resolveConditions(conditions);
  const d = DEFAULT_CONDITIONS;
  return c.cashMan === d.cashMan &&
    c.incomeMan === d.incomeMan &&
    c.existingDebtMan === d.existingDebtMan
    ? "example"
    : "user";
}

function loadSaved(): SavedState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedState>;
    if (!parsed.conditions) return null;
    const conditions = { ...DEFAULT_CONDITIONS, ...parsed.conditions };
    return {
      conditions,
      conditionsSource:
        parsed.conditionsSource === "user" || parsed.conditionsSource === "example"
          ? parsed.conditionsSource
          : inferSource(conditions),
      chips: Array.isArray(parsed.chips) ? parsed.chips : [...CONDITION_CHIPS],
      customCandidates: Array.isArray(parsed.customCandidates) ? parsed.customCandidates : [],
    };
  } catch {
    return null;
  }
}

const SEED_TRADES_KEY = "home-guide:seed-trades:v1";

interface SeedTradeOverride {
  trades: Trade[];
  fetchedAt: string;
  match?: TradeMatchInfo;
}

function loadSeedTrades(): Record<string, SeedTradeOverride> {
  try {
    const raw = localStorage.getItem(SEED_TRADES_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return {};
    const out: Record<string, SeedTradeOverride> = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value !== "object" || value === null) continue;
      const v = value as Record<string, unknown>;
      if (!Array.isArray(v.trades) || v.trades.length === 0) continue;
      out[id] = {
        trades: v.trades as Trade[],
        fetchedAt: typeof v.fetchedAt === "string" ? v.fetchedAt : "",
        ...(typeof v.match === "object" && v.match !== null
          ? { match: v.match as TradeMatchInfo }
          : {}),
      };
    }
    return out;
  } catch {
    return {};
  }
}

/** 시드 후보에 저장된 실거래 조회 결과를 반영한다. */
function applySeedTrades(
  candidate: Candidate,
  override: SeedTradeOverride | undefined,
): Candidate {
  if (!override) return candidate;
  const reference = pickReferenceTrade(override.trades, candidate.areaSqm);
  const gap = reference ? tradeGapPct(candidate.priceMan, reference.priceMan) : null;
  return {
    ...candidate,
    trades: override.trades,
    tradesFetchedAt: override.fetchedAt,
    tradesMatch: override.match,
    lastTradeMan: reference?.priceMan ?? candidate.lastTradeMan,
    lastTradeDate: reference?.date ?? candidate.lastTradeDate,
    gapPct: gap ?? candidate.gapPct,
    gapNote: gap !== null ? undefined : candidate.gapNote,
    builtYear: candidate.builtYear || reference?.buildYear || 0,
    detail: {
      ...candidate.detail,
      priceBasis:
        reference && gap !== null
          ? `호가 ${formatMan(candidate.priceMan)} vs 자동 조회 실거래 ${formatMan(reference.priceMan)} (${reference.date}), ${gap >= 0 ? "+" : ""}${gap}%`
          : candidate.detail.priceBasis,
    },
  };
}

type ListFilter = "all" | "saved" | JourneyStageId;

export default function App() {
  const [initialRoute] = useState(parseRoute);
  const [tab, setTab] = useState<Tab>(initialRoute.tab);
  const [storageError, setStorageError] = useState(false);
  useEffect(() => {
    const onError = () => setStorageError(true);
    const onOk = () => setStorageError(false);
    window.addEventListener(STORAGE_ERROR_EVENT, onError);
    window.addEventListener(STORAGE_OK_EVENT, onOk);
    return () => {
      window.removeEventListener(STORAGE_ERROR_EVENT, onError);
      window.removeEventListener(STORAGE_OK_EVENT, onOk);
    };
  }, []);
  const [seedTrades, setSeedTrades] = useState<Record<string, SeedTradeOverride>>(
    loadSeedTrades,
  );
  const [customCandidates, setCustomCandidates] = useState<Candidate[]>([]);
  const candidates = useMemo(
    () => [
      ...SEED_CANDIDATES.map((c) => applySeedTrades(c, seedTrades[c.id])),
      ...customCandidates,
    ],
    [seedTrades, customCandidates],
  );
  useEffect(() => {
    safeSetItem(SEED_TRADES_KEY, JSON.stringify(seedTrades));
  }, [seedTrades]);
  const [expandedId, setExpandedId] = useState<string | null>(initialRoute.candidateId);
  const [customLoaded, setCustomLoaded] = useState(false);
  const [themePref, setThemePref] = useState<ThemePref>(loadThemePref);
  useEffect(() => {
    applyTheme(themePref);
    safeSetItem(THEME_KEY, themePref);
    if (themePref !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [themePref]);

  const saved = useMemo(loadSaved, []);
  const [conditions, setConditions] = useState<Conditions>(
    saved?.conditions ?? DEFAULT_CONDITIONS,
  );
  const [conditionsSource, setConditionsSource] = useState<ConditionsSource>(
    saved?.conditionsSource ?? "example",
  );
  /** 조건 입력은 본인 값으로 바뀐 것으로 표시한다. */
  const updateConditions = (next: Conditions) => {
    setConditions(next);
    setConditionsSource("user");
  };
  const [chips, setChips] = useState<string[]>(saved?.chips ?? [...CONDITION_CHIPS]);
  // 검색 조건은 칩 문자열로 저장·동기화하고, 화면에서는 구조화된 값으로 편집한다.
  const prefs = useMemo(() => prefsFromChips(chips), [chips]);
  const setPrefs = (next: SearchPrefs) => setChips(chipsFromPrefs(next));
  const [listFilter, setListFilter] = useState<ListFilter>("all");
  const [showOutsideFilter, setShowOutsideFilter] = useState(false);
  const [journeyVersion, setJourneyVersion] = useState(0);
  const [showFind, setShowFind] = useState(false);
  const [guidePath, setGuidePath] = useState<GuidePath | null>(null);
  const [marks, setMarks] = useState<Record<string, CandidateMark>>(() => loadMarks());
  const visibleCandidates = useMemo(
    () => candidates.filter((c) => marks[c.id] !== "excluded"),
    [candidates, marks],
  );
  const excludedCandidates = candidates.filter((c) => marks[c.id] === "excluded");
  // 단계는 localStorage가 원본이라 journeyVersion으로 재계산을 강제한다.
  const journeyOf = (id: string) => {
    void journeyVersion;
    return loadJourney(id);
  };
  // 만료·종착(계약완료·포기) 후보는 홈·조건 분모에서 제외하고 목록에는 남긴다.
  const expiredCandidates = visibleCandidates.filter((c) => isCandidateExpired(c));
  const activeCandidates = visibleCandidates.filter(
    (c) => !isCandidateExpired(c) && !isTerminalStage(journeyOf(c.id).stage),
  );
  // 검색 조건 + 저장/단계 필터를 목록·지도에 실제 적용한다.
  const matchOf = (c: Candidate) => candidateMatchesPrefs(c, prefs);
  const listCandidates = visibleCandidates.filter((c) => {
    if (!showOutsideFilter && !matchOf(c).matches) return false;
    if (listFilter === "saved") return marks[c.id] === "saved";
    if (listFilter !== "all") return journeyOf(c.id).stage === listFilter;
    return true;
  });
  const outsideFilterCount = visibleCandidates.filter((c) => !matchOf(c).matches).length;
  useEffect(() => {
    if (saved?.customCandidates?.length) setCustomCandidates(saved.customCandidates);
    setCustomLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    safeSetItem(
      STORAGE_KEY,
      JSON.stringify({ conditions, conditionsSource, chips, customCandidates }),
    );
  }, [conditions, conditionsSource, chips, customCandidates]);

  // 로그인·동기화. 게스트면 localStorage만으로 동작한다.
  const auth = useAuthSync({
    buildPayload: (): UserStatePayload => ({
      v: 1,
      conditions,
      conditionsSource,
      chips,
      customCandidates,
      marks,
      extra: collectExtra(),
    }),
    applyPayload: (payload) => {
      setConditions(payload.conditions);
      // 구버전 payload에는 source가 없어 값으로 추론한다(예시값과 같으면 예시).
      setConditionsSource(payload.conditionsSource ?? inferSource(payload.conditions));
      setChips(payload.chips);
      setCustomCandidates(payload.customCandidates);
      setMarks(payload.marks);
      safeSetItem("home-guide:marks", JSON.stringify(payload.marks));
      applyExtra(payload.extra);
      setSeedTrades(loadSeedTrades());
      setJourneyVersion((v) => v + 1);
    },
    watchKey: JSON.stringify({
      conditions,
      conditionsSource,
      chips,
      customCandidates,
      marks,
      seedTrades,
      journeyVersion,
    }),
  });

  const diagnosis = diagnose(conditions);
  const ceiling = diagnosis.ceilingMan;
  const cap = diagnosis.effectiveCapMan;

  const evaluated = useMemo(
    () =>
      activeCandidates.map((candidate) => ({
        candidate,
        eval: evaluateCandidate(candidate.priceMan, conditions),
      })),
    [activeCandidates, conditions],
  );
  const affordableCount = evaluated.filter((e) => e.eval.affordable).length;
  const cheapest = [...evaluated].sort(
    (a, b) => a.eval.shortfallMan - b.eval.shortfallMan,
  )[0];
  const listIds = new Set(listCandidates.map((c) => c.id));
  const byShortfall = [...evaluated]
    .filter((e) => listIds.has(e.candidate.id))
    .sort((a, b) => a.eval.shortfallMan - b.eval.shortfallMan);
  const listExpired = expiredCandidates.filter((c) => listIds.has(c.id));

  const restoreExcluded = () => {
    const next = { ...marks };
    excludedCandidates.forEach((c) => delete next[c.id]);
    safeSetItem("home-guide:marks", JSON.stringify(next));
    setMarks(next);
  };

  // 라우팅: 탭·상세를 hash에 반영한다. 뒤로가기/새로고침/딥링크가 동작한다.
  const navigate = (nextTab: Tab, candidateId: string | null = null) => {
    setTab(nextTab);
    setExpandedId(candidateId);
    const hash = routeHash(nextTab, candidateId);
    if (window.location.hash !== hash) window.location.hash = hash;
  };
  const openCandidate = (id: string) => navigate(tab, id);
  const closeCandidate = () => {
    setExpandedId(null);
    // 닫기는 히스토리를 쌓지 않는다(뒤로가기가 상세를 다시 열지 않게).
    window.history.replaceState(null, "", routeHash(tab));
  };
  useEffect(() => {
    const onHash = () => {
      const route = parseRoute();
      setTab(route.tab);
      setExpandedId(route.candidateId);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const detailCandidate = candidates.find((c) => c.id === expandedId) ?? null;

  // 실거래 자동 조회 결과를 저장한다. 직접 추가 후보는 후보 자체에,
  // 시드 후보는 별도 저장소에 남겨 새로고침·동기화 후에도 반영한다.
  const updateCustomTrades = (candidate: Candidate, result: TradesResult) => {
    if (result.trades.length === 0) return;
    if (!candidate.id.startsWith("custom-")) {
      setSeedTrades((prev) => ({
        ...prev,
        [candidate.id]: {
          trades: result.trades,
          fetchedAt: result.fetchedAt,
          ...(result.match ? { match: result.match } : {}),
        },
      }));
      return;
    }
    const reference = pickReferenceTrade(result.trades, candidate.areaSqm);
    const gap = reference
      ? tradeGapPct(candidate.priceMan, reference.priceMan)
      : null;
    setCustomCandidates((prev) =>
      prev.map((c) =>
        c.id !== candidate.id
          ? c
          : {
              ...c,
              trades: result.trades,
              tradesFetchedAt: result.fetchedAt,
              tradesMatch: result.match,
              lastTradeMan: reference?.priceMan ?? c.lastTradeMan,
              lastTradeDate: reference?.date ?? c.lastTradeDate,
              gapPct: gap ?? c.gapPct,
              gapNote: gap !== null ? undefined : c.gapNote,
              builtYear: c.builtYear || reference?.buildYear || 0,
              detail: {
                ...c.detail,
                priceBasis:
                  reference && gap !== null
                    ? `호가 ${formatMan(c.priceMan)} vs 자동 조회 실거래 ${formatMan(reference.priceMan)} (${reference.date}), ${gap >= 0 ? "+" : ""}${gap}%`
                    : c.detail.priceBasis,
              },
            },
      ),
    );
  };


  const applyConsult = (patch: ConsultApplyPatch) => {
    if (patch.cashMan !== undefined || patch.incomeMan !== undefined) {
      const c = resolveConditions(conditions);
      updateConditions({
        ...c,
        ...(patch.cashMan !== undefined ? { cashMan: patch.cashMan } : {}),
        ...(patch.incomeMan !== undefined ? { incomeMan: patch.incomeMan } : {}),
      });
    }
    setPrefs({
      ...prefs,
      ...(patch.budgetMan !== undefined ? { budgetMan: patch.budgetMan } : {}),
      ...(patch.districts ? { districts: patch.districts } : {}),
      ...(patch.rooms !== undefined ? { rooms: patch.rooms } : {}),
      ...(patch.walkMin !== undefined ? { walkMin: patch.walkMin } : {}),
      ...(patch.avoids
        ? { avoids: [...new Set([...prefs.avoids, ...patch.avoids])] }
        : {}),
    });
  };
  const applySimulator = (patch: SimulatorApplyPatch) => {
    updateConditions({ ...resolveConditions(conditions), ...patch });
  };

  return (
    <div className="app">
      {tab !== "map" && (
        <header className="topbar">
          <div className="topbar-inner">
            <h1>집 가이드</h1>
            <span className="source-badge">
              {conditionsSource === "example" ? "예시 조건" : "내 조건"}
            </span>
            <span className="source-badge">예시 후보 포함</span>
            <button
              type="button"
              className="theme-toggle"
              aria-label={`테마: ${THEME_LABELS[themePref]}. 눌러서 바꾸기`}
              onClick={() =>
                setThemePref((prev) =>
                  prev === "system" ? "light" : prev === "light" ? "dark" : "system",
                )
              }
            >
              {THEME_LABELS[themePref]}
            </button>
          </div>
        </header>
      )}

      {storageError && (
        <div className="storage-banner" role="alert">
          <p>{STORAGE_ERROR_MESSAGE}</p>
          <button type="button" className="chip-btn" onClick={() => setStorageError(false)}>
            닫기
          </button>
        </div>
      )}

      {expandedId && !detailCandidate && customLoaded && (
        <div className="storage-banner" role="status">
          <p>
            링크의 후보를 이 기기에서 찾을 수 없어요. 직접 추가한 후보는 추가한
            기기·계정에만 있어요.
          </p>
          <button type="button" className="chip-btn" onClick={closeCandidate}>
            닫기
          </button>
        </div>
      )}

      <main className={tab === "map" ? "main map-main" : "main"}>
        {tab === "today" && (
          <TodayTab
            affordableCount={affordableCount}
            ceiling={ceiling}
            conditions={conditions}
            conditionsSource={conditionsSource}
            bottleneckLabel={diagnosis.bottleneckLabel}
            bottleneckExplanation={diagnosis.explanation}
            cheapestName={cheapest?.candidate.name ?? null}
            cheapestShortfall={cheapest?.eval.shortfallMan ?? null}
            candidateCount={activeCandidates.length}
            candidatePricesMan={activeCandidates.map((c) => c.priceMan)}
            excludedCount={excludedCandidates.length}
            expiredCount={expiredCandidates.length}
            onSeeCandidates={() => navigate("candidates")}
            onEditConditions={() => navigate("conditions")}
            onPath={(path) => setGuidePath((prev) => (prev === path ? null : path))}
            activePath={guidePath}
          />
        )}
        {tab === "today" && guidePath && (
          <Suspense fallback={<LazyFallback />}>
          <GuideCards
            key={guidePath}
            initialPath={guidePath}
            conditions={conditions}
            conditionsSource={conditionsSource}
          />
          </Suspense>
        )}
        {tab === "map" && (
          <>
            {(outsideFilterCount > 0 || listFilter !== "all") && (
              <p className="section-note" style={{ margin: "8px 16px" }}>
                목록과 같은 필터 적용 중 · {listCandidates.length}곳 표시
                {outsideFilterCount > 0 && !showOutsideFilter
                  ? ` · 검색 조건 밖 ${outsideFilterCount}곳 숨김`
                  : ""}
              </p>
            )}
            <Suspense fallback={<LazyFallback />}>
              <MapTab candidates={listCandidates} conditions={conditions} onOpen={openCandidate} />
            </Suspense>
          </>
        )}

        {tab === "candidates" && (
          <section aria-label="후보 목록">
            <button
              type="button"
              className="btn primary find-open"
              aria-expanded={showFind}
              onClick={() => setShowFind((v) => !v)}
            >
              {showFind ? "새 후보 찾기 접기" : "+ 새 후보 찾기"}
            </button>
            {showFind && (
              <Sheet label="새 후보 찾기" onClose={() => setShowFind(false)}>
              <div className="sheet-head"><h2 className="sheet-title">새 후보 찾기</h2><button type="button" className="sheet-close" aria-label="닫기" onClick={() => setShowFind(false)}>✕</button></div>
              <Suspense fallback={<LazyFallback />}>
              <FindPanel
                prefs={prefs}
                onPrefsChange={setPrefs}
                ceilingMan={ceiling}
                conditions={conditions}
                existing={candidates}
                onAdd={(c) => {
                  setCustomCandidates((prev) => [...prev, c]);
                  setShowFind(false);
                  openCandidate(c.id);
                }}
              />
              </Suspense>
              </Sheet>
            )}
            <div className="chip-row" role="group" aria-label="후보 필터">
              {(
                [
                  ["all", "전체"],
                  ["saved", "저장됨"],
                  ["reviewing", "검토중"],
                  ["visit-planned", "임장예정"],
                  ["visit-done", "임장완료"],
                  ["contract-review", "계약검토"],
                  ["contract-done", "계약완료"],
                  ["given-up", "포기"],
                ] as [ListFilter, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={listFilter === id ? "chip on" : "chip"}
                  aria-pressed={listFilter === id}
                  onClick={() => setListFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="section-note">
              부족액 적은 순 · 검색 조건 충족 {visibleCandidates.length - outsideFilterCount}곳
              {outsideFilterCount > 0
                ? ` · 조건 밖 ${outsideFilterCount}곳 ${showOutsideFilter ? "포함 중" : "숨김"}`
                : ""}
              {prefs.budgetMan > ceiling
                ? ` · 찾기 예산 ${formatMan(prefs.budgetMan)}이 매수 상한 ${formatMan(ceiling)}보다 높아 조건 충족이어도 못 살 수 있어요`
                : ""}
              {expiredCandidates.length > 0
                ? ` · 만료 ${expiredCandidates.length}곳은 홈·비교 계산에서 제외`
                : ""}{" "}
              {outsideFilterCount > 0 && (
                <button
                  type="button"
                  className="expand-btn"
                  onClick={() => setShowOutsideFilter((v) => !v)}
                >
                  {showOutsideFilter ? "조건 밖 숨기기" : "조건 밖도 보기"}
                </button>
              )}
            </p>
            {excludedCandidates.length > 0 && (
              <p className="section-note">
                제외한 후보 {excludedCandidates.length}곳 ({excludedCandidates.map((c) => c.name).join(", ")}){" "}
                <button type="button" className="expand-btn" onClick={restoreExcluded}>
                  되돌리기
                </button>
              </p>
            )}
            {listCandidates.length === 0 ? (
              <div className="card" role="status">
                <h3>
                  {candidates.length === 0
                    ? "아직 후보가 없어요"
                    : visibleCandidates.length === 0
                      ? "후보를 전부 제외했어요"
                      : "필터에 맞는 후보가 없어요"}
                </h3>
                <p className="card-meta">
                  {visibleCandidates.length > 0
                    ? "검색 조건이나 저장·단계 필터를 넓혀 보세요."
                    : "비교할 후보가 없어 부족액을 계산하지 않아요."}{" "}
                  {excludedCandidates.length > 0
                    ? "제외를 해제하거나 새 후보를 추가하세요."
                    : visibleCandidates.length === 0
                      ? "새 후보를 추가하면 필요현금과 부족액을 계산해요."
                      : ""}
                </p>
                <div className="card-actions">
                  {visibleCandidates.length > 0 && (
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() => {
                        setListFilter("all");
                        setShowOutsideFilter(true);
                      }}
                    >
                      필터 넓혀 보기
                    </button>
                  )}
                  {excludedCandidates.length > 0 && (
                    <button type="button" className="btn primary" onClick={restoreExcluded}>
                      제외 해제 ({excludedCandidates.length}곳)
                    </button>
                  )}
                  <button
                    type="button"
                    className={excludedCandidates.length > 0 ? "btn" : "btn primary"}
                    onClick={() => setShowFind(true)}
                  >
                    + 후보 추가
                  </button>
                </div>
              </div>
            ) : (
            <div className="card-list">
              {byShortfall.map(({ candidate, eval: ev }) => (
                <CandidateCard
                  key={candidate.id}
                  candidate={candidate}
                  loanMan={ev.loanMan}
                  requiredCashMan={ev.requiredCashMan}
                  closingCostsMan={ev.closingCostsMan}
                  shortfallMan={ev.shortfallMan}
                  affordable={ev.affordable}
                  saved={marks[candidate.id] === "saved"}
                  stageLabel={JOURNEY_STAGE_LABELS[journeyOf(candidate.id).stage]}
                  stageMemo={journeyOf(candidate.id).memo}
                  matchFailures={matchOf(candidate).failures}
                  matchUnknowns={matchOf(candidate).unknowns}
                  onOpen={() => openCandidate(candidate.id)}
                  onMarkChange={() => setMarks(loadMarks())}
                  onDelete={
                    candidate.id.startsWith("custom-")
                      ? () => {
                          if (!window.confirm(`${candidate.name} 후보를 삭제할까요?`)) return;
                          setCustomCandidates((prev) =>
                            prev.filter((c) => c.id !== candidate.id),
                          );
                          safeRemoveItem(`home-guide:journey:${candidate.id}`);
                          const next = { ...marks };
                          delete next[candidate.id];
                          safeSetItem("home-guide:marks", JSON.stringify(next));
                          setMarks(next);
                          if (expandedId === candidate.id) closeCandidate();
                        }
                      : undefined
                  }
                />
              ))}
              {listExpired.map((candidate) => {
                const ev = evaluateCandidate(candidate.priceMan, conditions);
                return (
                  <CandidateCard
                    key={candidate.id}
                    candidate={candidate}
                    loanMan={ev.loanMan}
                    requiredCashMan={ev.requiredCashMan}
                    closingCostsMan={ev.closingCostsMan}
                    shortfallMan={ev.shortfallMan}
                    affordable={false}
                    saved={marks[candidate.id] === "saved"}
                    stageLabel={JOURNEY_STAGE_LABELS[journeyOf(candidate.id).stage]}
                    stageMemo={journeyOf(candidate.id).memo}
                    matchFailures={matchOf(candidate).failures}
                    matchUnknowns={matchOf(candidate).unknowns}
                    onOpen={() => openCandidate(candidate.id)}
                    onMarkChange={() => setMarks(loadMarks())}
                  />
                );
              })}
            </div>
            )}
            {listCandidates.length > 0 && (
              <>
                <Fold title="비교표" summary={`${listCandidates.length}곳 한눈에`}>
                  <CompareTable candidates={listCandidates} conditions={conditions} />
                </Fold>
                <Fold title="판단 리포트" summary="복사해서 공유">
                  <JudgmentReport candidates={listCandidates} conditions={conditions} />
                </Fold>
              </>
            )}
          </section>
        )}

        {tab === "conditions" && (
          <>
          <ConditionsTab
            conditions={conditions}
            conditionsSource={conditionsSource}
            onChange={updateConditions}
            prefs={prefs}
            onPrefsChange={setPrefs}
            ceiling={ceiling}
            cap={cap}
            bottleneckLabel={diagnosis.bottleneckLabel}
            affordableCount={affordableCount}
            candidateCount={activeCandidates.length}
          />
          <div className="card theme-card">
            <p className="field-label">
              화면 테마
              <span className="field-hint">시스템은 기기 설정을 따라가요</span>
            </p>
            <div className="chip-row" role="group" aria-label="화면 테마" style={{ marginBottom: 0 }}>
              {(Object.keys(THEME_LABELS) as ThemePref[]).map((pref) => (
                <button
                  key={pref}
                  type="button"
                  className={themePref === pref ? "chip on" : "chip"}
                  aria-pressed={themePref === pref}
                  onClick={() => setThemePref(pref)}
                >
                  {THEME_LABELS[pref]}
                </button>
              ))}
            </div>
          </div>
          <AccountCard auth={auth} />
          <Fold title="대출 대시보드" summary="한도·금리·서류·타임라인">
            <Suspense fallback={<LazyFallback />}><LoanDashboard /></Suspense>
          </Fold>
          <Fold title="조건 시뮬레이터" summary="현금·소득 바꿔보기">
            <Suspense fallback={<LazyFallback />}><Simulator conditions={conditions} onApply={applySimulator} /></Suspense>
          </Fold>
          <Fold title="조건 상담" summary="문장으로 조건 입력">
            <Suspense fallback={<LazyFallback />}><Consult onApply={applyConsult} /></Suspense>
          </Fold>
          <Fold title="팩터 219개" summary="집값·살기 요인 검색">
            <Suspense fallback={<LazyFallback />}><FactorLibrary /></Suspense>
          </Fold>
          </>
        )}
      </main>

      {detailCandidate && (
        <Sheet label={`${detailCandidate.name} 상세`} onClose={closeCandidate}>
            <Suspense fallback={<LazyFallback />}>
            <CandidateDetail
              candidate={detailCandidate}
              conditions={conditions}
              onClose={closeCandidate}
              onMarkChange={() => setMarks(loadMarks())}
              onTradesUpdate={(result) => updateCustomTrades(detailCandidate, result)}
            />
            </Suspense>
            <Fold title="진행 단계">
              <JourneyChecklist
                candidateId={detailCandidate.id}
                candidateName={detailCandidate.name}
                onChange={() => setJourneyVersion((v) => v + 1)}
              />
            </Fold>
        </Sheet>
      )}

      <nav className="tabbar" aria-label="주요 탭">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={tab === t.id ? "tab active" : "tab"}
            aria-current={tab === t.id ? "page" : undefined}
            onClick={() => navigate(t.id)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" className="tab-icon">
              <path d={t.icon} />
            </svg>
            <span>
              {t.label}
              {t.id === "candidates" && <span className="tab-count">{candidates.length}</span>}
            </span>
          </button>
        ))}
      </nav>
    </div>
  );
}

/* ---------- 오늘 ---------- */

interface TodayProps {
  affordableCount: number;
  ceiling: number;
  conditions: Conditions;
  conditionsSource: ConditionsSource;
  bottleneckLabel: string;
  bottleneckExplanation: string;
  cheapestName: string | null;
  cheapestShortfall: number | null;
  candidateCount: number;
  candidatePricesMan: number[];
  excludedCount: number;
  expiredCount: number;
  onSeeCandidates: () => void;
  onEditConditions: () => void;
  onPath: (path: GuidePath) => void;
  activePath: GuidePath | null;
}

function TodayTab(p: TodayProps) {
  const c = resolveConditions(p.conditions);
  const isExample = p.conditionsSource === "example";
  // 경로 판정은 calc.evaluatePaths가 실제 입력·후보 가격으로 계산한다.
  const paths = evaluatePaths(p.conditions, p.candidatePricesMan);

  return (
    <section aria-label="오늘의 결론">
      <p className="conclusion">
        {p.candidateCount === 0
          ? p.expiredCount > 0
            ? `후보가 전부 만료됐어요 (만료 ${p.expiredCount}곳 제외)`
            : p.excludedCount > 0
              ? "후보를 전부 제외해 비교할 곳이 없어요"
              : "아직 비교할 후보가 없어요"
          : `후보 ${p.candidateCount}곳 중 지금 살 수 있는 곳 ${p.affordableCount}곳${
              p.expiredCount > 0 ? ` (만료 ${p.expiredCount}곳 제외)` : ""
            }`}
      </p>
      <div className="hero">
        <p className="hero-label">
          매수 상한 · {isExample ? "예시 조건" : "내 조건"}
        </p>
        <p className="hero-big">{formatMan(p.ceiling)}</p>
        <p className="hero-bottleneck">
          병목 <strong>{p.bottleneckLabel}</strong>
          {p.cheapestShortfall !== null && p.cheapestName
            ? ` · 가장 가까운 ${p.cheapestName} 부족 ${formatMan(p.cheapestShortfall)}`
            : " · 비교할 후보 없음"}
        </p>
        <p className="card-meta" style={{ marginTop: 8 }}>
          {isExample ? "예시 숫자" : "내 숫자"}: 현금 {formatMan(c.cashMan)} · 연소득{" "}
          {formatMan(c.incomeMan)} · 기존대출 {formatMan(c.existingDebtMan)} · 월저축{" "}
          {formatMan(c.monthlySavingMan)}
        </p>
        <p className="card-meta">
          전제: {c.region === "seoul" ? "서울" : c.region === "capital" ? "수도권" : "그 외 지역"} ·{" "}
          {c.regulated ? "규제지역" : "비규제지역"} · {c.firstHome ? "생애최초" : "생애최초 아님"}
        </p>
        <p className="card-meta">{p.bottleneckExplanation}</p>
        <p className="card-meta">{ASSUMPTION_TEXT}</p>
      </div>

      {isExample ? (
        <>
          <button type="button" className="btn primary next-cta" onClick={p.onEditConditions}>
            내 숫자로 바꾸기
          </button>
          <button
            type="button"
            className="btn next-cta"
            style={{ marginTop: 8 }}
            onClick={p.onSeeCandidates}
          >
            예시 후보 보기
          </button>
        </>
      ) : (
        <button type="button" className="btn primary next-cta" onClick={p.onSeeCandidates}>
          후보 보기
        </button>
      )}

      <div className="path-grid" role="group" aria-label="경로 4개">
        {paths.map((path) => (
          <button
            key={path.id}
            type="button"
            className={`path-card${p.activePath === path.id ? " active" : ""}`}
            aria-expanded={p.activePath === path.id}
            onClick={() => p.onPath(path.id)}
          >
            <span className="path-head">
              <span className="path-name">{path.name}</span>
              <span className={path.ok ? "verdict ok" : "verdict"}>{path.verdict}</span>
            </span>
            <span className="path-number">{path.numberLabel}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/* ---------- 후보 카드 ---------- */

interface CardProps {
  candidate: Candidate;
  loanMan: number;
  requiredCashMan: number;
  closingCostsMan: number;
  shortfallMan: number;
  affordable: boolean;
  saved?: boolean;
  stageLabel?: string;
  stageMemo?: string;
  matchFailures?: string[];
  matchUnknowns?: string[];
  onOpen: () => void;
  onDelete?: () => void;
  onMarkChange?: () => void;
}

function CandidateCard(p: CardProps) {
  const c = p.candidate;
  const expired = isCandidateExpired(c);
  const stale = !expired && isCandidateStale(c);
  return (
    <article className="card" id={`candidate-${c.id}`}>
      <div className="card-head">
        <div>
          <h3>{c.name}</h3>
          <p className="card-meta">
            {c.areaSqm > 0 ? `${c.areaSqm}㎡` : "면적 미입력"}
            {c.rooms ? ` · 방${c.rooms}` : ""}
            {c.builtYear > 0 ? ` · ${c.builtYear}년` : ""}
            {c.orientation || c.floor ? ` · ${c.orientation} ${c.floor}` : ""}
          </p>
        </div>
        <span
          className={
            expired ? "verdict expired-badge" : p.affordable ? "verdict ok" : "verdict"
          }
        >
          {expired ? "매물 만료" : p.affordable ? "구매 가능" : "현금 부족"}
        </span>
      </div>

      <div className="chip-row" aria-label="저장·단계·조건">
        {p.saved && <span className="signal-chip">저장됨</span>}
        {p.stageLabel && <span className="signal-chip">{p.stageLabel}</span>}
        {p.matchFailures && p.matchFailures.length > 0 ? (
          <span className="signal-chip">조건 밖: {p.matchFailures.join("·")}</span>
        ) : !expired && !p.affordable ? (
          <span className="signal-chip">조건 충족 · 현금 부족</span>
        ) : (
          <span className="signal-chip">조건 충족</span>
        )}
        {p.matchUnknowns && p.matchUnknowns.length > 0 && (
          <span className="signal-chip">{p.matchUnknowns.join("·")}</span>
        )}
        {p.stageMemo && <span className="signal-chip">메모: {p.stageMemo}</span>}
      </div>

      <div className="stat-3col">
        <div>
          <p className="stat-label">가격</p>
          <p className="stat-num">{formatMan(c.priceMan)}</p>
        </div>
        <div>
          <p className="stat-label">실거래 괴리</p>
          <p className="stat-num warn">{c.lastTradeMan > 0 ? `${c.gapPct >= 0 ? "+" : ""}${c.gapPct}%` : "미입력"}</p>
        </div>
        <div>
          <p className="stat-label">{c.stationName ?? "역"} 도보</p>
          <p className="stat-num">{c.stationWalkMin > 0 ? `${c.stationWalkMin}분` : "미입력"}</p>
        </div>
      </div>

      <p className="cash-line">
        <span className="nowrap">
          필요현금 {formatMan(p.requiredCashMan)} (세금·중개 추정 {formatMan(p.closingCostsMan)} 포함)
        </span>
        {" · "}
        <strong className="nowrap">부족 {formatMan(p.shortfallMan)}</strong>
      </p>

      <p className="card-meta">
        {candidateSourceLine(c)}
        {stale ? " · 확인한 지 오래됨, 다시 확인 필요" : ""}
      </p>
      <p className="strength">
        <span aria-hidden="true">＋</span> {c.strength}
      </p>
      <p className="weakness">
        <span aria-hidden="true">－</span> {c.weakness}
      </p>

      <div className="card-actions">
        <button type="button" className="btn primary card-open" onClick={p.onOpen}>
          상세 보기
        </button>
        <SaveExcludeButtons candidateId={c.id} compact onChange={p.onMarkChange} />
        {p.onDelete && (
          <button
            type="button"
            className="chip-btn danger"
            aria-label={`${c.name} 후보 삭제`}
            onClick={p.onDelete}
          >
            삭제
          </button>
        )}
      </div>
    </article>
  );
}

/* ---------- 내 조건 ---------- */

interface ConditionsProps {
  conditions: Conditions;
  conditionsSource: ConditionsSource;
  onChange: (next: Conditions) => void;
  prefs: SearchPrefs;
  onPrefsChange: (next: SearchPrefs) => void;
  ceiling: number;
  cap: number;
  bottleneckLabel: string;
  affordableCount: number;
  candidateCount: number;
}

function ConditionsTab(p: ConditionsProps) {
  const c = resolveConditions(p.conditions);
  const isExample = p.conditionsSource === "example";
  const set = (key: "cashMan" | "incomeMan" | "existingDebtMan" | "monthlySavingMan") =>
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = Number(e.target.value.replace(/[^0-9]/g, ""));
      p.onChange({ ...c, [key]: Number.isFinite(value) ? value : 0 });
    };

  const fields: {
    key: "cashMan" | "incomeMan" | "existingDebtMan" | "monthlySavingMan";
    label: string;
    hint: string;
  }[] = [
    { key: "cashMan", label: "보유 현금", hint: "병목 변수. 상한을 직접 결정" },
    { key: "incomeMan", label: "연 소득", hint: "DSR 대출상한 산정 기준" },
    {
      key: "existingDebtMan",
      label: "기존 대출",
      hint: "DSR 상한에서 전액 차감 가정 (보수적, 실제는 금리·만기 따라 다름)",
    },
    { key: "monthlySavingMan", label: "월 저축 가능액", hint: "저축 후 사기 도달 기간 계산" },
  ];

  const premiseChips: { label: string; active: boolean; onClick: () => void }[] = [
    { label: "서울", active: c.region === "seoul", onClick: () => p.onChange({ ...c, region: "seoul" }) },
    { label: "수도권", active: c.region === "capital", onClick: () => p.onChange({ ...c, region: "capital" }) },
    { label: "그 외 지역", active: c.region === "other", onClick: () => p.onChange({ ...c, region: "other" }) },
    {
      label: c.regulated ? "규제지역" : "비규제지역",
      active: c.regulated,
      onClick: () => p.onChange({ ...c, regulated: !c.regulated }),
    },
    {
      label: c.firstHome ? "생애최초" : "생애최초 아님",
      active: c.firstHome,
      onClick: () => p.onChange({ ...c, firstHome: !c.firstHome }),
    },
  ];

  return (
    <section aria-label="내 조건">
      <div className="hero compact">
        <p className="hero-label">매수 상한 · {isExample ? "예시 조건" : "내 조건"}</p>
        <p className="hero-big small">{formatMan(p.ceiling)}</p>
        <p className="hero-bottleneck">
          병목 {p.bottleneckLabel} · 대출 상한 {formatMan(p.cap)}
          {c.existingDebtMan > 0 ? ` (기존대출 ${formatMan(c.existingDebtMan)} 차감 후)` : ""} ·{" "}
          {p.candidateCount === 0
            ? "비교할 후보 없음"
            : `살 수 있는 후보 ${p.affordableCount}곳`}
        </p>
        <p className="card-meta" style={{ marginTop: 8 }}>{ASSUMPTION_TEXT}</p>
      </div>

      <div className="card">
        <p className="section-note" style={{ marginTop: 0 }}>
          {isExample
            ? "지금은 예시 숫자예요. 본인 값으로 바꾸면 내 조건으로 저장돼요."
            : "내 숫자로 계산 중이에요. 이 기기에 저장돼요."}
        </p>
        {fields.map((f) => (
          <label key={f.key} className="field">
            <span className="field-label">
              {f.label}
              <span className="field-hint">{f.hint}</span>
            </span>
            <span className="field-input">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={c[f.key] || ""}
                placeholder="0"
                onChange={set(f.key)}
                aria-label={`${f.label} (만원)`}
              />
              <span className="field-unit">만원</span>
              <span className="field-eok">{formatMan(c[f.key])}</span>
            </span>
          </label>
        ))}
        <p className="field-label" style={{ marginTop: 12 }}>
          전제
          <span className="field-hint">LTV·가격별 상한·취득세 감면에 반영</span>
        </p>
        <div className="chip-row">
          {premiseChips.map((chip) => (
            <button
              key={chip.label}
              type="button"
              className={chip.active ? "chip on" : "chip"}
              aria-pressed={chip.active}
              onClick={chip.onClick}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      <h2 className="section-title">검색 조건</h2>
      <p className="section-note">
        여기서 고친 지역·예산·방·역도보·언덕 조건이 후보 목록과 지도 필터에
        바로 적용돼요.
      </p>
      <div className="card">
        <SearchPrefsEditor
          prefs={p.prefs}
          onChange={p.onPrefsChange}
          ceilingMan={p.ceiling}
        />
      </div>
    </section>
  );
}
