import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import {
  assumptionText,
  conditionsForRegionSelection,
  DEFAULT_CONDITIONS,
  diagnose,
  evaluateCandidate,
  evaluatePaths,
  formatMan,
  resolveConditions,
  type AffordabilityVerdict,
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
import { isCoordPrecision, type CoordPrecision } from "./transport";
const FindPanel = lazy(() =>
  import("./addCandidate").then((m) => ({ default: m.FindPanel })),
);
import {
  candidateMatchesPrefs,
  chipsFromPrefs,
  districtLabel,
  prefsFromChips,
  type SearchPrefs,
} from "./find";
import { SearchPrefsEditor } from "./searchPrefs";
import { entriesForSido, queryMonthsCap, SIDO_LABEL } from "./regions";
import type { GuidePath } from "./guide";
const GuideCards = lazy(() =>
  import("./guide").then((m) => ({ default: m.GuideCards })),
);
const JeonseSupplyPanel = lazy(() =>
  import("./supplyPanels").then((m) => ({ default: m.JeonseSupplyPanel })),
);
const ApplyhomePanel = lazy(() =>
  import("./supplyPanels").then((m) => ({ default: m.ApplyhomePanel })),
);
import { Fold, Sheet } from "./ui";
import { JeonseLoanSection } from "./jeonsePanel";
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
  classifyHousingType,
  housingTypeChipText,
  HOUSING_TYPE_LABELS,
} from "./housingType";
import {
  DiscoverPanel,
  fetchDiscover,
  suggestionKey,
  type DiscoverResult,
} from "./discover";
import { groupByComplex } from "./grouping";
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
/**
 * 지역을 명시적으로 고른 기록. 이게 없으면 저장값·예시 조건·로그인 여부와
 * 무관하게 첫 진입 지역 선택 게이트를 한 번 띄운다. 기본값(서울 전역 등)이
 * 저장돼 있다는 사실만으로는 사용자가 지역을 골랐다고 보지 않는다.
 */
export const REGION_CHOSEN_KEY = "home-guide:region-chosen:v1";
function loadRegionChosen(): boolean {
  try {
    return localStorage.getItem(REGION_CHOSEN_KEY) === "1";
  } catch {
    return false;
  }
}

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
    const conditionsSource =
      parsed.conditionsSource === "user" || parsed.conditionsSource === "example"
        ? parsed.conditionsSource
        : inferSource(conditions);
    const savedChips = Array.isArray(parsed.chips) ? parsed.chips : [...CONDITION_CHIPS];
    // 예전 기본값(동작·관악)을 그대로 저장한 예시 상태는 새 기본값(서울 전역)으로 옮긴다.
    // 사용자가 직접 고른 조건(값이 하나라도 다름)은 건드리지 않는다.
    const legacyDefault = ["동작·관악", "7억 이하", "방 3개", "역 도보 10분", "언덕 기피"];
    const chips =
      conditionsSource === "example" &&
      savedChips.length === legacyDefault.length &&
      savedChips.every((chip, i) => chip === legacyDefault[i])
        ? [...CONDITION_CHIPS]
        : savedChips;
    return {
      conditions,
      conditionsSource,
      chips,
      customCandidates: Array.isArray(parsed.customCandidates) ? parsed.customCandidates : [],
    };
  } catch {
    return null;
  }
}

const SEED_TRADES_KEY = "home-guide:seed-trades:v1";
export const CANDIDATE_COORDS_KEY = "home-guide:candidate-coords:v1";

interface CandidateCoord {
  lat: number;
  lng: number;
  /** 좌표 정밀도. 과거 저장분에는 없어 등급 미상으로 본다. */
  precision?: CoordPrecision;
}

function loadCandidateCoords(): Record<string, CandidateCoord> {
  try {
    const raw = localStorage.getItem(CANDIDATE_COORDS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return {};
    const out: Record<string, CandidateCoord> = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value !== "object" || value === null) continue;
      const v = value as Record<string, unknown>;
      if (
        typeof v.lat === "number" && Number.isFinite(v.lat) &&
        typeof v.lng === "number" && Number.isFinite(v.lng)
      ) {
        out[id] = {
          lat: v.lat,
          lng: v.lng,
          ...(isCoordPrecision(v.precision) ? { precision: v.precision } : {}),
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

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
  const [candidateCoords, setCandidateCoords] =
    useState<Record<string, CandidateCoord>>(loadCandidateCoords);
  const candidates = useMemo(
    () =>
      [
        ...SEED_CANDIDATES.map((c) => applySeedTrades(c, seedTrades[c.id])),
        ...customCandidates,
      ].map((c) => {
        const coord = candidateCoords[c.id];
        return coord
          ? {
              ...c,
              lat: coord.lat,
              lng: coord.lng,
              coordApprox: coord.precision !== "exact",
              coordPrecision: coord.precision ?? "unknown",
            }
          : c;
      }),
    [seedTrades, customCandidates, candidateCoords],
  );
  useEffect(() => {
    safeSetItem(SEED_TRADES_KEY, JSON.stringify(seedTrades));
  }, [seedTrades]);
  useEffect(() => {
    safeSetItem(CANDIDATE_COORDS_KEY, JSON.stringify(candidateCoords));
  }, [candidateCoords]);
  /** 지도에서 찾은 좌표를 후보에 붙인다. 시드·내 후보 모두 저장·동기화된다. */
  const updateCandidateCoords = (
    id: string,
    lat: number,
    lng: number,
    precision: CoordPrecision = "unknown",
  ) => {
    setCandidateCoords((prev) => ({ ...prev, [id]: { lat, lng, precision } }));
    setCustomCandidates((prev) =>
      prev.map((c) =>
        c.id === id
          ? { ...c, lat, lng, coordApprox: precision !== "exact", coordPrecision: precision }
          : c,
      ),
    );
  };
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
  // 지역을 명시적으로 고른 기록이 없으면 게이트가 먼저 온다. 저장값이
  // 있거나 예시 조건이거나 로그인 상태여도 마찬가지다(기본값이 저장된
  // 것만으로는 고른 게 아니다). 한 번 고르면 기록이 남아 다시 안 뜬다.
  const [regionGateOpen, setRegionGateOpen] = useState(() => !loadRegionChosen());
  const markRegionChosen = () => {
    safeSetItem(REGION_CHOSEN_KEY, "1");
    setRegionGateOpen(false);
  };
  const [gatePrefs, setGatePrefs] = useState<SearchPrefs>(() =>
    prefsFromChips(saved?.chips ?? [...CONDITION_CHIPS]),
  );
  /** 검색 지역 변경을 계산 전제(규제·방공제)에 자동 연동한다. */
  const setPrefsWithPremise = (next: SearchPrefs) => {
    setPrefs(next);
    setConditions((prev) =>
      conditionsForRegionSelection(prev, next.sido ?? "seoul", next.districts),
    );
  };
  const [listFilter, setListFilter] = useState<ListFilter>("all");
  const [showOutsideFilter, setShowOutsideFilter] = useState(false);
  const [journeyVersion, setJourneyVersion] = useState(0);
  const [showFind, setShowFind] = useState(false);
  /** 조건 적용 직후 무엇이 달라졌는지 보여주는 요약. 닫을 때까지 남는다. */
  const [appliedNotice, setAppliedNotice] = useState<string[] | null>(null);
  const [discover, setDiscover] = useState<{
    status: "idle" | "loading" | "error" | "done";
    result?: DiscoverResult;
    error?: string;
    forKey?: string;
  }>({ status: "idle" });
  const [showExamples, setShowExamples] = useState<boolean>(() => {
    try {
      return localStorage.getItem("home-guide:show-examples") !== "0";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    safeSetItem("home-guide:show-examples", showExamples ? "1" : "0");
  }, [showExamples]);
  const [guidePath, setGuidePath] = useState<GuidePath | null>(null);
  // 조건 초안은 App이 들고 있어 탭을 다녀와도 사라지지 않는다.
  const [condDraft, setCondDraft] = useState<{
    conditions: Conditions;
    prefs: SearchPrefs;
  } | null>(null);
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
    if (regionGateOpen) return; // 지역 선택 전에는 예시 기본값을 저장하지 않는다
    safeSetItem(
      STORAGE_KEY,
      JSON.stringify({ conditions, conditionsSource, chips, customCandidates }),
    );
  }, [conditions, conditionsSource, chips, customCandidates, regionGateOpen]);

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
      // 동기화 payload가 왔다는 이유만으로 게이트를 닫지 않는다. 다른
      // 기기에서 지역을 골라 그 기록이 extra로 함께 왔을 때만 닫는다.
      setConditions(payload.conditions);
      // 구버전 payload에는 source가 없어 값으로 추론한다(예시값과 같으면 예시).
      setConditionsSource(payload.conditionsSource ?? inferSource(payload.conditions));
      setChips(payload.chips);
      setCustomCandidates(payload.customCandidates);
      setMarks(payload.marks);
      safeSetItem("home-guide:marks", JSON.stringify(payload.marks));
      applyExtra(payload.extra);
      if (loadRegionChosen()) {
        setRegionGateOpen(false);
      } else {
        // 게이트가 열려 있으면 동기화된 지역을 미리 채워 둔다.
        setGatePrefs(prefsFromChips(payload.chips));
      }
      setSeedTrades(loadSeedTrades());
      setCandidateCoords(loadCandidateCoords());
      setJourneyVersion((v) => v + 1);
    },
    watchKey: JSON.stringify({
      conditions,
      conditionsSource,
      chips,
      customCandidates,
      marks,
      seedTrades,
      candidateCoords,
      journeyVersion,
    }),
  });

  const diagnosis = diagnose(conditions);
  const ceiling = diagnosis.ceilingMan;

  const evaluated = useMemo(
    () =>
      activeCandidates.map((candidate) => ({
        candidate,
        eval: evaluateCandidate(candidate.priceMan, conditions),
      })),
    [activeCandidates, conditions],
  );
  // 내 후보가 있으면 홈 결론은 내 후보 기준, 없으면 예시 후보 기준이라고 표시한다.
  const myActive = activeCandidates.filter((c) => c.id.startsWith("custom-"));
  const focusCandidates = myActive.length > 0 ? myActive : activeCandidates;
  const focusKind = myActive.length > 0 ? "내 후보" : "예시 후보";
  const focusEvaluated = evaluated.filter((e) =>
    focusCandidates.some((c) => c.id === e.candidate.id),
  );
  const affordableCount = focusEvaluated.filter((e) => e.eval.affordable).length;
  const borderlineCount = focusEvaluated.filter(
    (e) => e.eval.verdict === "borderline",
  ).length;
  const cheapest = [...focusEvaluated].sort(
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
    if (nextTab !== tab) window.scrollTo({ top: 0 });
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
      setTab((prev) => {
        if (prev !== route.tab) window.scrollTo({ top: 0 });
        return route.tab;
      });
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
    const c = resolveConditions(conditions);
    const nextSido = patch.sido ?? prefs.sido ?? "seoul";
    const nextDistricts = patch.districts ?? prefs.districts;
    applySettings(
      conditionsForRegionSelection(
        {
          ...c,
          ...(patch.cashMan !== undefined ? { cashMan: patch.cashMan } : {}),
          ...(patch.incomeMan !== undefined ? { incomeMan: patch.incomeMan } : {}),
        },
        nextSido,
        nextDistricts,
      ),
      {
        ...prefs,
        sido: nextSido,
        ...(patch.budgetMan !== undefined ? { budgetMan: patch.budgetMan } : {}),
        ...(patch.districts ? { districts: patch.districts } : {}),
        ...(patch.rooms !== undefined ? { rooms: patch.rooms } : {}),
        ...(patch.walkMin !== undefined ? { walkMin: patch.walkMin } : {}),
        ...(patch.avoids
          ? { avoids: [...new Set([...prefs.avoids, ...patch.avoids])] }
          : {}),
      },
      "상담 조건",
    );
  };
  const applySimulator = (patch: SimulatorApplyPatch) => {
    applySettings({ ...resolveConditions(conditions), ...patch }, prefs, "시뮬레이터 조건");
  };

  /* ---------- 조건 적용: 초안 → 적용 → 무엇이 달라졌는지 ---------- */
  const settingKey = (c: Conditions, p: SearchPrefs) =>
    JSON.stringify({ c: resolveConditions(c), p });
  const currentSettingKey = settingKey(conditions, prefs);
  const settingSummary = (p: SearchPrefs) =>
    [
      districtLabel(p.districts, p.sido ?? "seoul"),
      p.budgetMan > 0 ? `${formatMan(p.budgetMan)} 이하` : "예산 무관",
      p.rooms > 0 ? `방 ${p.rooms}개` : "방 무관",
      p.walkMin > 0 ? `역 ${p.walkMin}분` : "도보 무관",
      p.housingTypes.length
        ? `유형 ${p.housingTypes.map((t) => HOUSING_TYPE_LABELS[t]).join("·")}`
        : "유형 전체",
      ...(p.avoids.length ? [`${p.avoids.join("·")} 제외`] : []),
    ].join(" · ");
  const statsFor = (c: Conditions, p: SearchPrefs) => {
    const focus = myActive.length > 0 ? myActive : activeCandidates;
    const evals = focus.map((cand) => evaluateCandidate(cand.priceMan, c));
    return {
      ceiling: diagnose(c).ceilingMan,
      affordable: evals.filter((e) => e.affordable).length,
      focusCount: focus.length,
      matchCount: visibleCandidates.filter(
        (cand) => candidateMatchesPrefs(cand, p).matches,
      ).length,
      visibleCount: visibleCandidates.length,
      cheapestShortfall: evals.length
        ? Math.min(...evals.map((e) => e.shortfallMan))
        : null,
    };
  };
  function applySettings(
    nextConditions: Conditions,
    nextPrefs: SearchPrefs,
    label = "새 조건",
  ) {
    const before = statsFor(conditions, prefs);
    const after = statsFor(nextConditions, nextPrefs);
    updateConditions(nextConditions);
    setPrefs(nextPrefs);
    setCondDraft(null);
    // 조건을 명시적으로 적용했으면 지역도 고른 것으로 본다.
    markRegionChosen();
    const lines = [
      `세팅: ${settingSummary(nextPrefs)}`,
      `매수 상한 ${formatMan(before.ceiling)} → ${formatMan(after.ceiling)}`,
      `${focusKind} ${after.focusCount}곳 중 살 수 있는 곳 ${before.affordable}곳 → ${after.affordable}곳` +
        (after.cheapestShortfall !== null
          ? ` · 가장 가까운 부족 ${formatMan(after.cheapestShortfall)}`
          : ""),
      `검색 조건 충족 후보 ${before.matchCount}곳 → ${after.matchCount}곳 (전체 ${after.visibleCount}곳 중) · 목록·지도·가이드에 반영됐어요`,
    ];
    setAppliedNotice([`${label} 적용 완료`, ...lines]);
  }

  const runDiscover = async () => {
    // 지역 미선택([])은 선택 시도 전역 조회다. 서버가 기간·동시성을 제한·캐시해 조회한다.
    setDiscover({ status: "loading", forKey: currentSettingKey });
    try {
      const result = await fetchDiscover(prefs);
      setDiscover({ status: "done", result, forKey: currentSettingKey });
    } catch (err) {
      setDiscover({
        status: "error",
        error: err instanceof Error ? err.message : "단지 제안을 불러오지 못했어요.",
        forKey: currentSettingKey,
      });
    }
  };
  const discoverStale =
    discover.status !== "idle" && discover.forKey !== currentSettingKey;
  const existingSuggestionKeys = new Set(
    candidates.map((c) => {
      const parts = c.address.split(/\s+/);
      return suggestionKey({
        name: c.name,
        district: parts[0] ?? "",
        dong: parts[1] ?? "",
        areaSqm: c.areaSqm,
        buildYear: null,
        tradeCount: 0,
        latestDate: "",
        latestPriceMan: 0,
        latestFloor: null,
        medianPriceMan: 0,
        minPriceMan: 0,
        maxPriceMan: 0,
      });
    }),
  );

  const renderCandidateCard = (
    candidate: Candidate,
    ev: ReturnType<typeof evaluateCandidate>,
    variantSelector?: React.ReactNode,
  ) => (
    <CandidateCard
      key={candidate.id}
      candidate={candidate}
      loanMan={ev.loanMan}
      requiredCashMan={ev.requiredCashMan}
      requiredCashHighMan={ev.requiredCashRangeMan.highMan}
      closingCostsMan={ev.closingCostsMan}
      shortfallMan={ev.shortfallMan}
      verdict={ev.verdict}
      verdictLabel={ev.verdictLabel}
      saved={marks[candidate.id] === "saved"}
      stageLabel={JOURNEY_STAGE_LABELS[journeyOf(candidate.id).stage]}
      stageMemo={journeyOf(candidate.id).memo}
      matchFailures={matchOf(candidate).failures}
      matchUnknowns={matchOf(candidate).unknowns}
      onOpen={() => openCandidate(candidate.id)}
      onMarkChange={() => setMarks(loadMarks())}
      variantSelector={variantSelector}
      onDelete={
        candidate.id.startsWith("custom-")
          ? () => {
              if (!window.confirm(`${candidate.name} 후보를 삭제할까요?`)) return;
              setCustomCandidates((prev) => prev.filter((c) => c.id !== candidate.id));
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
  );
  const myList = byShortfall.filter((e) => e.candidate.id.startsWith("custom-"));
  const exampleList = byShortfall.filter((e) => !e.candidate.id.startsWith("custom-"));
  type CandidateEntry = (typeof byShortfall)[number];
  const groupCandidateEntries = (entries: CandidateEntry[]) =>
    groupByComplex(entries, {
      name: (e) => e.candidate.name,
      district: (e) => e.candidate.address.split(/\s+/)[0] ?? "",
      dong: (e) => e.candidate.address.split(/\s+/)[1] ?? "",
      areaSqm: (e) => e.candidate.areaSqm,
    });
  const isUnknownCandidateGroup = (
    group: ReturnType<typeof groupCandidateEntries>[number],
  ) =>
    group.variants.every(
      (e) => classifyHousingType(e.candidate.name, e.candidate.areaSqm).type === "unknown",
    );
  const renderCandidateGroups = (entries: CandidateEntry[]) => {
    const groups = groupCandidateEntries(entries);
    const known = groups.filter((g) => !isUnknownCandidateGroup(g));
    const unknown = groups.filter(isUnknownCandidateGroup);
    const renderGroups = (list: typeof groups) => (
      <div className="card-list">
        {list.map((group) => (
          <CandidateGroupCard
            key={group.key}
            variants={group.variants}
            renderCard={renderCandidateCard}
          />
        ))}
      </div>
    );
    return (
      <>
        {known.length > 0 && renderGroups(known)}
        {unknown.length > 0 && (
          <>
            <h3 className="section-title">유형 미확인 {unknown.length}곳</h3>
            <p className="section-note">
              아파트인지 오피스텔인지 근거가 약한 후보예요. 대출·세금 전제가
              달라질 수 있어 따로 모았어요.
            </p>
            {renderGroups(unknown)}
          </>
        )}
      </>
    );
  };
  const myGroupCount = groupCandidateEntries(myList).length;
  const exampleEntries: CandidateEntry[] = [
    ...exampleList,
    ...listExpired.map((candidate) => ({
      candidate,
      eval: evaluateCandidate(candidate.priceMan, conditions),
    })),
  ];
  const exampleGroupCount = groupCandidateEntries(exampleEntries).length;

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
            <span className="source-badge">
              {auth.authStatus === "authed" ? "로그인됨" : "게스트"}
            </span>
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

      {appliedNotice && (
        <div className="applied-banner" role="status">
          <h2>{appliedNotice[0]}</h2>
          <ul>
            {appliedNotice.slice(1).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <div className="card-actions">
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setAppliedNotice(null);
                navigate("candidates");
              }}
            >
              바뀐 후보 보기
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setAppliedNotice(null);
                navigate("candidates");
                void runDiscover();
              }}
            >
              실거래 단지 제안 받기
            </button>
            <button type="button" className="chip-btn" onClick={() => setAppliedNotice(null)}>
              닫기
            </button>
          </div>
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

      <main className={tab === "map" && !regionGateOpen ? "main map-main" : "main"}>
        {regionGateOpen && (
          <section aria-label="지역 선택" className="card" style={{ marginTop: 16 }}>
            <h2 style={{ marginTop: 0 }}>어디에서 집을 찾으세요?</h2>
            <p className="section-note">
              지역을 먼저 고르면 규제지역·방공제·실거래 조회 전제가 그 지역에
              맞춰져요.
              {conditionsSource === "example"
                ? " 숫자는 예시 조건으로 시작하고, 내 조건 탭에서 바꿀 수 있어요."
                : " 지금 저장된 조건은 그대로 두고 지역만 확인할게요."}
            </p>
            <SearchPrefsEditor prefs={gatePrefs} onChange={setGatePrefs} regionOnly />
            <button
              type="button"
              className="btn primary"
              style={{ width: "100%" }}
              onClick={() => {
                setPrefs(gatePrefs);
                setConditions((prev) =>
                  conditionsForRegionSelection(
                    prev,
                    gatePrefs.sido ?? "seoul",
                    gatePrefs.districts,
                  ),
                );
                markRegionChosen();
              }}
            >
              {districtLabel(gatePrefs.districts, gatePrefs.sido ?? "seoul")}으로 시작하기
            </button>
            <button
              type="button"
              className="btn"
              style={{ width: "100%", marginTop: 8 }}
              onClick={markRegionChosen}
            >
              지금 지역({districtLabel(prefs.districts, prefs.sido ?? "seoul")}) 그대로 쓰기
            </button>
          </section>
        )}
        {!regionGateOpen && tab === "today" && (
          <TodayTab
            affordableCount={affordableCount}
            borderlineCount={borderlineCount}
            ceilingRangeLow={diagnosis.ceilingRange.lowMan}
            ceilingRangeNote={diagnosis.ceilingRange.note}
            ceiling={ceiling}
            conditions={conditions}
            conditionsSource={conditionsSource}
            bottleneckLabel={diagnosis.bottleneckLabel}
            bottleneckExplanation={diagnosis.explanation}
            cheapestName={cheapest?.candidate.name ?? null}
            cheapestShortfall={cheapest?.eval.shortfallMan ?? null}
            candidateCount={focusCandidates.length}
            candidateKind={focusKind}
            candidatePricesMan={focusCandidates.map((c) => c.priceMan)}
            excludedCount={excludedCandidates.length}
            expiredCount={expiredCandidates.length}
            onSeeCandidates={() => navigate("candidates")}
            onEditConditions={() => navigate("conditions")}
            onPath={(path) => setGuidePath((prev) => (prev === path ? null : path))}
            activePath={guidePath}
          />
        )}
        {!regionGateOpen && tab === "today" && guidePath === "jeonse" && (
          <Suspense fallback={<LazyFallback />}>
            <JeonseSupplyPanel
              key={currentSettingKey}
              prefs={prefs}
              conditions={conditions}
            />
          </Suspense>
        )}
        {!regionGateOpen && tab === "today" && guidePath === "cheongyak" && (
          <Suspense fallback={<LazyFallback />}>
            <ApplyhomePanel
              key={currentSettingKey}
              prefs={prefs}
              conditions={conditions}
            />
          </Suspense>
        )}
        {!regionGateOpen && tab === "today" && guidePath && (
          <Suspense fallback={<LazyFallback />}>
          <GuideCards
            key={guidePath + currentSettingKey}
            initialPath={guidePath}
            conditions={conditions}
            conditionsSource={conditionsSource}
          />
          </Suspense>
        )}
        {!regionGateOpen && tab === "map" && (
          <>
            <p className="section-note" style={{ margin: "8px 16px" }} role="status">
              {districtLabel(prefs.districts, prefs.sido ?? "seoul")} · 목록과 같은 필터 적용 중 ·{" "}
              {listCandidates.length}곳 표시
              {outsideFilterCount > 0 && !showOutsideFilter
                ? ` · 검색 조건 밖 ${outsideFilterCount}곳 숨김`
                : ""}
            </p>
            <Suspense fallback={<LazyFallback />}>
              <MapTab
                candidates={listCandidates}
                conditions={conditions}
                sido={prefs.sido ?? "seoul"}
                onOpen={openCandidate}
                onLocate={updateCandidateCoords}
              />
            </Suspense>
          </>
        )}

        {!regionGateOpen && tab === "candidates" && (
          <section aria-label="후보 목록">
            <div className="card setting-summary">
              <p className="field-label" style={{ marginTop: 0 }}>
                현재 세팅
                <span className="field-hint">
                  {conditionsSource === "example" ? "예시 조건" : "내 조건"} · 상한{" "}
                  {formatMan(ceiling)}
                </span>
              </p>
              <p className="card-meta" style={{ margin: 0 }}>
                {settingSummary(prefs)} · 조건 충족{" "}
                {visibleCandidates.length - outsideFilterCount}곳 / 전체{" "}
                {visibleCandidates.length}곳 · 내 후보 {customCandidates.length}곳 ·
                예시 후보 {candidates.length - customCandidates.length}곳
              </p>
              <div className="card-actions">
                <button type="button" className="btn" onClick={() => navigate("conditions")}>
                  조건 바꾸기
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={discover.status === "loading"}
                  onClick={() => void runDiscover()}
                >
                  {discover.status === "loading"
                    ? "실거래 조회 중…"
                    : discover.status === "done" && !discoverStale
                      ? "실거래 단지 제안 다시 받기"
                      : "새 조건으로 실거래 단지 제안 받기"}
                </button>
              </div>
              <p className="section-note" style={{ marginBottom: 0 }}>
                제안은 최근 실거래가 예산권인 단지예요. 지금 매물이 있다는 뜻은
                아니고, 방·역도보·언덕은 실거래로 알 수 없어요.
                {prefs.districts.length === 0
                  ? ` ${SIDO_LABEL[prefs.sido ?? "seoul"]} 전역은 호출량을 줄이려 최근 ${queryMonthsCap(
                      entriesForSido(prefs.sido ?? "seoul").length,
                      12,
                    )}개월만 조회해요.`
                  : ""}
              </p>
            </div>
            {discoverStale && discover.status === "done" && (
              <div className="card" role="status" style={{ marginBottom: 16 }}>
                <h3>조건이 바뀌어 이전 제안은 낡았어요</h3>
                <p className="card-meta">위 버튼으로 새 조건 제안을 다시 받아 주세요.</p>
              </div>
            )}
            {discover.status === "error" && !discoverStale && (
              <div className="card" role="alert" style={{ marginBottom: 16 }}>
                <h3>단지 제안을 받지 못했어요</h3>
                <p className="card-meta">{discover.error}</p>
              </div>
            )}
            {discover.status === "done" && discover.result && !discoverStale && (
              <DiscoverPanel
                result={discover.result}
                conditions={conditions}
                prefs={prefs}
                existingKeys={existingSuggestionKeys}
                onAdd={(c) => {
                  setCustomCandidates((prev) => [...prev, c]);
                  openCandidate(c.id);
                }}
              />
            )}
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
                onPrefsChange={setPrefsWithPremise}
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
            <>
              <h2 className="section-title">내 후보 {myGroupCount}곳</h2>
              {myList.length === 0 ? (
                <p className="section-note">
                  아직 직접 추가한 후보가 없어요. 위 실거래 제안에서 추가하거나,
                  플랫폼 매물을 붙여넣어 추가해 보세요.
                </p>
              ) : (
                renderCandidateGroups(myList)
              )}
              <h2 className="section-title">
                예시 후보 {exampleGroupCount}곳{" "}
                <button
                  type="button"
                  className="expand-btn"
                  aria-pressed={!showExamples}
                  onClick={() => setShowExamples((v) => !v)}
                >
                  {showExamples ? "예시 숨기기" : "예시 보기"}
                </button>
              </h2>
              {showExamples ? (
                renderCandidateGroups(exampleEntries)
              ) : (
                <p className="section-note">
                  예시 후보를 숨겼어요. 홈 결론은{" "}
                  {myActive.length > 0 ? "내 후보" : "예시 후보"} 기준으로 계산돼요.
                </p>
              )}
            </>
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

        {!regionGateOpen && tab === "conditions" && (
          <>
          <ConditionsTab
            key={currentSettingKey + conditionsSource}
            conditions={conditions}
            conditionsSource={conditionsSource}
            prefs={prefs}
            ceiling={ceiling}
            affordableCount={affordableCount}
            borderlineCount={borderlineCount}
            candidateCount={focusCandidates.length}
            candidateKind={focusKind}
            draft={condDraft}
            onDraftChange={setCondDraft}
            onApply={(nextConditions, nextPrefs) =>
              applySettings(nextConditions, nextPrefs)
            }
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
          {/* 계정은 맨 뒤. 게스트로 다 쓸 수 있고, 로그인은 기기 간 동기화용이다.
              충돌·재설정 링크로 들어온 경우만 펼쳐서 보여준다. */}
          <Fold
            key={
              auth.syncStatus === "conflict" ||
              new URLSearchParams(window.location.search).has("reset_token")
                ? "account-open"
                : "account-closed"
            }
            title="계정 · 동기화"
            summary={
              auth.authStatus === "authed"
                ? `${auth.email ?? "로그인됨"} · ${
                    auth.syncStatus === "conflict"
                      ? "충돌 확인 필요"
                      : auth.syncStatus === "failed"
                        ? "동기화 실패"
                        : "동기화됨"
                  }`
                : "게스트 · 이 기기에만 저장"
            }
            defaultOpen={
              auth.syncStatus === "conflict" ||
              new URLSearchParams(window.location.search).has("reset_token")
            }
          >
            <AccountCard auth={auth} />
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
  borderlineCount: number;
  ceilingRangeLow: number;
  ceilingRangeNote: string;
  ceiling: number;
  conditions: Conditions;
  conditionsSource: ConditionsSource;
  bottleneckLabel: string;
  bottleneckExplanation: string;
  cheapestName: string | null;
  cheapestShortfall: number | null;
  candidateCount: number;
  candidateKind: string;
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
          : `${p.candidateKind} ${p.candidateCount}곳 중 지금 살 수 있는 곳 ${p.affordableCount}곳${p.borderlineCount > 0 ? ` · 경계(확인 필요) ${p.borderlineCount}곳` : ""}${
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
        {p.ceilingRangeLow < p.ceiling && (
          <p className="card-meta" style={{ marginTop: 8 }}>
            확인 전 상한 구간 {formatMan(p.ceilingRangeLow)}~{formatMan(p.ceiling)}
          </p>
        )}
      </div>

      <Fold
        title="계산 전제·공식·출처"
        summary={
          p.ceilingRangeLow < p.ceiling
            ? "병목 · 구간 사유"
            : `${isExample ? "예시" : "내"} 숫자 · 병목 이유`
        }
      >
        <p className="card-meta">
          {isExample ? "예시 숫자" : "내 숫자"}: 현금 {formatMan(c.cashMan)} · 연소득{" "}
          {formatMan(c.incomeMan)} · 기존대출 {formatMan(c.existingDebtMan)} · 월저축{" "}
          {formatMan(c.monthlySavingMan)}
        </p>
        <p className="card-meta">
          전제: {c.districtName ?? (c.region === "seoul" ? "서울" : c.region === "capital" ? "수도권" : "그 외 지역")} ·{" "}
          {c.regulated ? "규제지역" : "비규제지역"} · {c.firstHome ? "생애최초" : "생애최초 아님"}
        </p>
        <p className="card-meta">{p.bottleneckExplanation}</p>
        {p.ceilingRangeLow < p.ceiling && (
          <p className="card-meta">
            확인 전 상한 구간 {formatMan(p.ceilingRangeLow)}~{formatMan(p.ceiling)} — {p.ceilingRangeNote}
          </p>
        )}
        <p className="card-meta">{assumptionText(p.conditions)}</p>
      </Fold>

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
  requiredCashHighMan: number;
  closingCostsMan: number;
  shortfallMan: number;
  verdict: AffordabilityVerdict;
  verdictLabel: string;
  saved?: boolean;
  stageLabel?: string;
  stageMemo?: string;
  matchFailures?: string[];
  matchUnknowns?: string[];
  onOpen: () => void;
  onDelete?: () => void;
  onMarkChange?: () => void;
  variantSelector?: React.ReactNode;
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
            expired
              ? "verdict expired-badge"
              : p.verdict === "affordable"
                ? "verdict ok"
                : "verdict"
          }
        >
          {expired ? "매물 만료" : p.verdictLabel}
        </span>
      </div>

      <div className="chip-row" aria-label="저장·단계·조건">
        <span className="signal-chip">
          {c.id.startsWith("custom-") ? "내 후보" : "예시 후보"}
        </span>
        <span className="signal-chip">
          {housingTypeChipText(classifyHousingType(c.name, c.areaSqm))}
        </span>
        {c.source.startsWith("국토교통부 실거래") && (
          <span className="signal-chip">기준가=실거래 · 호가 미확인</span>
        )}
        {p.saved && <span className="signal-chip">저장됨</span>}
        {p.stageLabel && <span className="signal-chip">{p.stageLabel}</span>}
        {p.matchFailures && p.matchFailures.length > 0 ? (
          <span className="signal-chip">조건 밖: {p.matchFailures.join("·")}</span>
        ) : !expired && p.verdict !== "affordable" ? (
          <span className="signal-chip">
            조건 충족 · {p.verdict === "borderline" ? "경계 확인 필요" : "현금 부족"}
          </span>
        ) : (
          <span className="signal-chip">조건 충족</span>
        )}
        {p.matchUnknowns && p.matchUnknowns.length > 0 && (
          <span className="signal-chip">{p.matchUnknowns.join("·")}</span>
        )}
        {p.stageMemo && <span className="signal-chip">메모: {p.stageMemo}</span>}
      </div>

      {p.variantSelector}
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
        {p.requiredCashHighMan > p.requiredCashMan && (
          <span className="nowrap">
            {" "}· 구간 상단(등기비용·방공제 실제 영향 반영) {formatMan(p.requiredCashHighMan)}
          </span>
        )}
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

function CandidateGroupCard({
  variants,
  renderCard,
}: {
  variants: { candidate: Candidate; eval: ReturnType<typeof evaluateCandidate> }[];
  renderCard: (
    candidate: Candidate,
    ev: ReturnType<typeof evaluateCandidate>,
    variantSelector?: React.ReactNode,
  ) => React.ReactNode;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected =
    variants.find((e) => e.candidate.id === selectedId) ??
    [...variants].sort((a, b) => a.eval.shortfallMan - b.eval.shortfallMan)[0]!;
  const selector =
    variants.length > 1 ? (
      <div
        className="chip-row variant-row"
        role="group"
        aria-label={`${selected.candidate.name} 면적형 선택`}
      >
        {variants.map((e) => (
          <button
            key={e.candidate.id}
            type="button"
            className={e.candidate.id === selected.candidate.id ? "chip variant-chip on" : "chip variant-chip"}
            aria-pressed={e.candidate.id === selected.candidate.id}
            onClick={() => setSelectedId(e.candidate.id)}
          >
            전용 {e.candidate.areaSqm}㎡ · {formatMan(e.candidate.priceMan)}
          </button>
        ))}
      </div>
    ) : undefined;
  return <>{renderCard(selected.candidate, selected.eval, selector)}</>;
}

/* ---------- 내 조건 ---------- */

interface ConditionsProps {
  conditions: Conditions;
  conditionsSource: ConditionsSource;
  prefs: SearchPrefs;
  ceiling: number;
  affordableCount: number;
  borderlineCount: number;
  candidateCount: number;
  candidateKind: string;
  draft: { conditions: Conditions; prefs: SearchPrefs } | null;
  onDraftChange: (
    next: { conditions: Conditions; prefs: SearchPrefs } | null,
  ) => void;
  onApply: (nextConditions: Conditions, nextPrefs: SearchPrefs) => void;
}

/**
 * 조건 편집은 초안으로만 바뀐다. "이 조건 적용하기"를 눌러야
 * 홈 결론·후보·지도·가이드에 반영되고, 적용 요약이 뜬다.
 */
function ConditionsTab(p: ConditionsProps) {
  const draft = p.draft?.conditions ?? resolveConditions(p.conditions);
  const draftPrefs = p.draft?.prefs ?? p.prefs;
  const setDraft = (
    next: Conditions | ((prev: Conditions) => Conditions),
  ) => {
    const value =
      typeof next === "function"
        ? (next as (prev: Conditions) => Conditions)(resolveConditions(draft))
        : next;
    p.onDraftChange({ conditions: value, prefs: draftPrefs });
  };
  const c = resolveConditions(draft);
  const isExample = p.conditionsSource === "example";
  const dirty =
    JSON.stringify(c) !== JSON.stringify(resolveConditions(p.conditions)) ||
    JSON.stringify(draftPrefs) !== JSON.stringify(p.prefs);
  const draftDiagnosis = diagnose(c);

  const set = (key: "cashMan" | "incomeMan" | "existingDebtMan" | "monthlySavingMan") =>
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = Number(e.target.value.replace(/[^0-9]/g, ""));
      setDraft({ ...c, [key]: Number.isFinite(value) ? value : 0 });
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
      hint: "종류를 고르면 원리금 환산으로 차감해요. 신용대출은 잔액보다 크게, 장기 주담대는 작게 차감돼요",
    },
    { key: "monthlySavingMan", label: "월 저축 가능액", hint: "저축 후 사기 도달 기간 계산" },
  ];

  const premiseChips: { label: string; active: boolean; onClick: () => void }[] = [
    { label: "서울", active: c.region === "seoul", onClick: () => setDraft({ ...c, region: "seoul" }) },
    { label: "수도권", active: c.region === "capital", onClick: () => setDraft({ ...c, region: "capital" }) },
    { label: "그 외 지역", active: c.region === "other", onClick: () => setDraft({ ...c, region: "other" }) },
    {
      label: c.regulated ? "규제지역" : "비규제지역",
      active: c.regulated,
      onClick: () => setDraft({ ...c, regulated: !c.regulated }),
    },
    {
      label: c.firstHome ? "생애최초" : "생애최초 아님",
      active: c.firstHome,
      onClick: () => setDraft({ ...c, firstHome: !c.firstHome }),
    },
    {
      label: c.seominRealDemand ? "서민·실수요 해당" : "서민·실수요 아님",
      active: Boolean(c.seominRealDemand),
      onClick: () => setDraft({ ...c, seominRealDemand: !c.seominRealDemand }),
    },
  ];

  return (
    <section aria-label="내 조건">
      <div className="hero compact">
        <p className="hero-label">
          매수 상한 · {dirty ? "적용 전 미리보기" : isExample ? "예시 조건" : "내 조건"}
        </p>
        <p className="hero-big small">{formatMan(draftDiagnosis.ceilingMan)}</p>
        <p className="hero-bottleneck">
          병목 {draftDiagnosis.bottleneckLabel} · 대출 상한{" "}
          {formatMan(draftDiagnosis.effectiveCapMan)}
          {c.existingDebtMan > 0 ? ` (기존대출 ${formatMan(c.existingDebtMan)} 차감 후)` : ""}
          {dirty
            ? ` · 지금 적용된 상한은 ${formatMan(p.ceiling)}`
            : ` · ${p.candidateKind} ${p.candidateCount}곳 중 살 수 있는 곳 ${p.affordableCount}곳${p.borderlineCount > 0 ? ` · 경계 ${p.borderlineCount}곳` : ""}`}
        </p>
        {draftDiagnosis.ceilingRange.lowMan < draftDiagnosis.ceilingMan && (
          <p className="card-meta" style={{ marginTop: 8 }}>
            확인 전 상한 구간 {formatMan(draftDiagnosis.ceilingRange.lowMan)}~
            {formatMan(draftDiagnosis.ceilingMan)}
          </p>
        )}
      </div>

      <Fold
        title="계산 전제·공식·출처"
        summary={
          draftDiagnosis.ceilingRange.lowMan < draftDiagnosis.ceilingMan
            ? "구간 사유 · 출처"
            : "방공제 · DSR · 출처"
        }
      >
        {draftDiagnosis.ceilingRange.lowMan < draftDiagnosis.ceilingMan && (
          <p className="card-meta">
            확인 전 상한 구간 {formatMan(draftDiagnosis.ceilingRange.lowMan)}~
            {formatMan(draftDiagnosis.ceilingMan)} — {draftDiagnosis.ceilingRange.note}
          </p>
        )}
        <p className="card-meta">{assumptionText(c)}</p>
      </Fold>

      <h2 className="section-title">지역 · 검색 조건</h2>
      <p className="section-note">
        지역·예산·방·역도보·피할 조건을 고르고 적용하면 후보 목록과 지도가
        그 조건으로 다시 구성돼요. 실거래 단지 제안도 이 지역·예산으로 받아요.
      </p>
      <div className="card">
        <SearchPrefsEditor
          prefs={draftPrefs}
          onChange={(next) => {
            // 지역을 바꾸면 규제·방공제 전제가 자동으로 따라온다.
            // 아래 전제 칩으로 다시 바꾸면 그 수동값이 override로 남는다.
            // 초안은 한 번에 갱신해야 prefs와 conditions가 서로 덮지 않는다.
            p.onDraftChange({
              conditions: conditionsForRegionSelection(
                c,
                next.sido ?? "seoul",
                next.districts,
              ),
              prefs: next,
            });
          }}
          ceilingMan={draftDiagnosis.ceilingMan}
        />
      </div>

      <div className="card">
        <p className="section-note" style={{ marginTop: 0 }}>
          {isExample && !dirty
            ? "지금은 예시 숫자예요. 본인 값으로 바꾸고 적용하면 내 조건이 돼요."
            : "값을 바꾸는 것만으로는 반영되지 않아요. 아래 적용 버튼을 눌러야 홈·후보·지도·가이드가 새 세팅으로 다시 계산돼요."}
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
          <span className="field-hint">검색 지역에서 자동 연동 · 직접 바꾸면 수동 override로 유지돼요</span>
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
        <p className="section-note" style={{ marginTop: 8 }}>
          생애최초는 세대원 전원 주택 소유 이력이 없을 때만 해당해요(배우자
          소유 이력이 있으면 무효). 서민·실수요는 부부합산 소득 9,000만원
          이하·주택가격 8억원 이하·무주택세대주일 때 규제지역 LTV 60%가
          적용돼요.
        </p>
        <p className="field-label" style={{ marginTop: 12 }}>
          기존대출 종류
          <span className="field-hint">
            {draftDiagnosis.debtDeduction.note}
          </span>
        </p>
        <div className="chip-row" role="group" aria-label="기존대출 종류">
          {(
            [
              { label: "모름 (구간 표시)", value: undefined },
              { label: "신용대출", value: "credit" },
              { label: "장기 주담대", value: "mortgage" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.label}
              type="button"
              className={c.existingDebtType === opt.value ? "chip on" : "chip"}
              aria-pressed={c.existingDebtType === opt.value}
              onClick={() => setDraft({ ...c, existingDebtType: opt.value })}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {(c.existingDebtType === "credit" || (c.existingDebtLimitMan ?? 0) > 0) && (
          <label className="field">
            <span className="field-label">
              마이너스통장 약정한도
              <span className="field-hint">
                마이너스통장은 잔액이 아니라 약정한도 전액이 DSR에 잡혀요.
                한도를 넣으면 잔액 대신 한도 기준으로 차감해요
              </span>
            </span>
            <span className="field-input">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={c.existingDebtLimitMan || ""}
                placeholder="0"
                onChange={(e) => {
                  const value = Number(e.target.value.replace(/[^0-9]/g, ""));
                  setDraft({
                    ...c,
                    existingDebtLimitMan: Number.isFinite(value) && value > 0 ? value : undefined,
                  });
                }}
                aria-label="마이너스통장 약정한도 (만원)"
              />
              <span className="field-unit">만원</span>
              <span className="field-eok">{formatMan(c.existingDebtLimitMan ?? 0)}</span>
            </span>
          </label>
        )}
        <p className="field-label" style={{ marginTop: 12 }}>
          방공제 면제
          <span className="field-hint">
            MCI·MCG 가입 등으로 면제가 확인됐을 때만 "면제 확인됨"을 고르세요. 미확인이면 경계 판정이에요
          </span>
        </p>
        <div className="chip-row" role="group" aria-label="방공제 면제 여부">
          {(
            [
              { label: "미확인", value: undefined },
              { label: "면제 확인됨 (MCI·MCG 등)", value: true },
              { label: "면제 안 됨 (차감)", value: false },
            ] as const
          ).map((opt) => (
            <button
              key={opt.label}
              type="button"
              className={c.bangGongjeExempt === opt.value ? "chip on" : "chip"}
              aria-pressed={c.bangGongjeExempt === opt.value}
              onClick={() => setDraft({ ...c, bangGongjeExempt: opt.value })}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <p className="field-label" style={{ marginTop: 12 }}>
          방공제 방 수
          <span className="field-hint">
            아파트는 보통 1개분, 다가구·다세대는 방 수만큼 차감돼요(지역 금액 × 방 수, LTV 한도에서 차감)
          </span>
        </p>
        <div className="chip-row" role="group" aria-label="방공제 방 수">
          {[1, 2, 3].map((rooms) => (
            <button
              key={rooms}
              type="button"
              className={(c.bangGongjeRooms ?? 1) === rooms ? "chip on" : "chip"}
              aria-pressed={(c.bangGongjeRooms ?? 1) === rooms}
              onClick={() => setDraft({ ...c, bangGongjeRooms: rooms })}
            >
              {rooms}개
            </button>
          ))}
        </div>
        <p className="field-label" style={{ marginTop: 12 }}>
          전세대출 보유
          <span className="field-hint">
            전세대출 보유자는 규제지역 3억원 초과 아파트 취득이 제한돼요. 보유
            중으로 표시하면 후보 상세에 자격 제한이 떠요
          </span>
        </p>
        <div className="chip-row" role="group" aria-label="전세대출 보유 여부">
          {(
            [
              { label: "전세대출 없음", value: false },
              { label: "전세대출 보유 중", value: true },
            ] as const
          ).map((opt) => (
            <button
              key={opt.label}
              type="button"
              className={Boolean(c.hasJeonseLoan) === opt.value ? "chip on" : "chip"}
              aria-pressed={Boolean(c.hasJeonseLoan) === opt.value}
              onClick={() => setDraft({ ...c, hasJeonseLoan: opt.value })}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <Fold
        title="전세대출 자격 · 보증금"
        summary="혼인·합산소득·순자산·주택 수·보증금 입력 · 상품별 판정"
      >
        <JeonseLoanSection conditions={c} onChange={(next) => setDraft(next)} />
      </Fold>

      {dirty && (
        <div className="apply-bar" role="status">
          <p>
            바뀐 조건이 있어요. 아직 적용 안 됐어요.
            <br />
            상한 {formatMan(p.ceiling)} → {formatMan(draftDiagnosis.ceilingMan)}
          </p>
          <button
            type="button"
            className="chip-btn"
            onClick={() => p.onDraftChange(null)}
          >
            되돌리기
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => p.onApply(c, draftPrefs)}
          >
            이 조건 적용하기
          </button>
        </div>
      )}
    </section>
  );
}
