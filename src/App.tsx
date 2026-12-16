import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  applyUserTypeDefaults,
  cashBreakdown,
  combinedIncomeOf,
  combinedIncomeSource,
  conditionsForRegionSelection,
  DEFAULT_CONDITIONS,
  diagnose,
  evaluateCandidate,
  evaluatePaths,
  orderPathsByUserType,
  recommendPath,
  formatMan,
  resolveConditions,
  USER_TYPES,
  userTypeLabel,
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
import {
  canComputeStationDistance,
  isCoordPrecision,
  type CoordPrecision,
} from "./transport";
const FindPanel = lazy(() =>
  import("./addCandidate").then((m) => ({ default: m.FindPanel })),
);
import {
  candidateMatchesPrefs,
  chipsFromPrefs,
  districtLabel,
  geocodeAddress,
  prefsFromChips,
  type SearchPrefs,
} from "./find";
import { SearchPrefsEditor } from "./searchPrefs";
import { FirstFlow, type FirstFlowResult } from "./firstFlow.tsx";
import {
  conclusionWhyLine,
  exampleBannerText,
  moneySourceAfterFlow,
  shouldShowFirstFlow,
  type FirstFlowStep,
} from "./firstFlow";
import { candidateInChosenRegion, selectHomeFocus } from "./homeFocus";
import { BUYING_STEPS, plainPathText } from "./plainWords";
import { loanWaterfall } from "./waterfall";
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
  suggestionGeocodeQuery,
  suggestionGroups,
  suggestionKey,
  suggestionToCandidate,
  type DiscoverResult,
  type DiscoverSuggestion,
  type SuggestionCoordState,
  type SuggestionMapItem,
} from "./discover";
import { groupByComplex } from "./grouping";
import {
  CANDIDATE_SORTS,
  candidateSortLabel,
  sortCandidateEntries,
  type CandidateSortId,
} from "./candidateSort";
import {
  AccountCard,
  applyExtra,
  collectExtra,
  useAuthSync,
  type UserStatePayload,
} from "./auth";

type Tab = "today" | "map" | "candidates" | "cheongyak" | "conditions";

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "today", label: "가이드", icon: "M3 11.5 12 4l9 7.5M5.5 10v9h13v-9M9.5 19v-5h5v5" },
  { id: "map", label: "지도", icon: "M12 21s-6.5-5.4-6.5-10.2A6.5 6.5 0 0 1 12 4a6.5 6.5 0 0 1 6.5 6.8C18.5 15.6 12 21 12 21Zm0-8.2a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6Z" },
  { id: "candidates", label: "후보", icon: "M5 20V9m7 11V4m7 16v-8" },
  { id: "cheongyak", label: "청약", icon: "M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4Z" },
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
   #/today · #/map · #/candidates · #/cheongyak · #/conditions, 상세는 #/<탭>/<후보 id>.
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
    const legacyDefaults = [
      ["동작·관악", "7억 이하", "방 3개", "역 도보 10분", "언덕 기피"],
      ["지역 서울 전역", "7억 이하", "방 3개", "역 도보 10분", "언덕 기피"],
    ];
    const chips =
      conditionsSource === "example" &&
      legacyDefaults.some(
        (legacy) =>
          savedChips.length === legacy.length &&
          savedChips.every((chip, i) => chip === legacy[i]),
      )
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
  // 첫 화면 A(상황→지역→돈 3문항). 지역을 고른 기록이 있거나 자기 숫자를
  // 저장한 재방문자는 건너뛰고 바로 결론(B)으로 간다. 예시 기본값만
  // 저장된 상태는 처음 온 것으로 본다(기본값 저장은 고른 게 아니다).
  const [flowOpen, setFlowOpen] = useState(() =>
    shouldShowFirstFlow({
      regionChosen: loadRegionChosen(),
      hasSavedUserConditions: saved?.conditionsSource === "user",
    }),
  );
  const [flowStep, setFlowStep] = useState<FirstFlowStep>(1);
  // 다시 열 때마다 문항 상태를 지금 값으로 새로 채운다.
  const [flowSession, setFlowSession] = useState(0);
  const [flowRedo, setFlowRedo] = useState(false);
  const markRegionChosen = () => {
    safeSetItem(REGION_CHOSEN_KEY, "1");
    setFlowOpen(false);
    window.scrollTo({ top: 0 });
  };
  const openFlow = (step: FirstFlowStep) => {
    setFlowStep(step);
    setFlowRedo(true);
    setFlowSession((v) => v + 1);
    setFlowOpen(true);
    window.scrollTo({ top: 0 });
  };
  /** 3문항 완료(또는 예시로 먼저 보기): 고른 것만 적용하고 결론으로 착지. */
  const finishFlow = (result: FirstFlowResult) => {
    setPrefs(result.prefs);
    setConditions((prev) => {
      const withMoney = result.moneyTouched
        ? { ...prev, cashMan: result.cashMan, incomeMan: result.incomeMan }
        : prev;
      const withSituation =
        result.situation === "undecided"
          ? { ...withMoney, userType: undefined }
          : applyUserTypeDefaults(withMoney, result.situation);
      return conditionsForRegionSelection(
        withSituation,
        result.prefs.sido ?? "seoul",
        result.prefs.districts,
      );
    });
    setConditionsSource(
      moneySourceAfterFlow({
        moneyTouched: result.moneyTouched,
        wasExample: conditionsSource === "example",
      }),
    );
    setTab("today");
    if (window.location.hash !== routeHash("today")) {
      window.location.hash = routeHash("today");
    }
    markRegionChosen();
  };
  /** 검색 지역 변경을 계산 전제(규제·방공제)에 자동 연동한다. */
  const setPrefsWithPremise = (next: SearchPrefs) => {
    setPrefs(next);
    setConditions((prev) =>
      conditionsForRegionSelection(prev, next.sido ?? "seoul", next.districts),
    );
  };
  const [listFilter, setListFilter] = useState<ListFilter>("all");
  const [candidateSort, setCandidateSort] = useState<CandidateSortId>("shortfall");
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
  /** 제안 단지 그룹 키 → 좌표 상태. 후보 탭 카드와 지도 핀이 공유한다. */
  const [suggestionCoords, setSuggestionCoords] = useState<
    Record<string, SuggestionCoordState>
  >({});
  const suggestionCoordsRef = useRef(suggestionCoords);
  const [focusSuggestionKey, setFocusSuggestionKey] = useState<string | null>(
    null,
  );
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
  const guidePanelRef = useRef<HTMLDivElement | null>(null);
  // 경로 패널은 화면 아래에 열리므로, 열리면 그 위치로 부드럽게 이동한다.
  useEffect(() => {
    if (guidePath && tab === "today") {
      guidePanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [guidePath, tab]);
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
    if (flowOpen && !flowRedo) return; // 첫 3문항 전에는 예시 기본값을 저장하지 않는다
    safeSetItem(
      STORAGE_KEY,
      JSON.stringify({ conditions, conditionsSource, chips, customCandidates }),
    );
  }, [conditions, conditionsSource, chips, customCandidates, flowOpen, flowRedo]);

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
      // 동기화 payload가 왔다는 이유만으로 3문항을 닫지 않는다. 다른
      // 기기에서 지역을 골랐거나 자기 숫자가 함께 왔을 때만 닫는다.
      setConditions(payload.conditions);
      // 구버전 payload에는 source가 없어 값으로 추론한다(예시값과 같으면 예시).
      const payloadSource =
        payload.conditionsSource ?? inferSource(payload.conditions);
      setConditionsSource(payloadSource);
      setChips(payload.chips);
      setCustomCandidates(payload.customCandidates);
      setMarks(payload.marks);
      safeSetItem("home-guide:marks", JSON.stringify(payload.marks));
      applyExtra(payload.extra);
      if (loadRegionChosen() || payloadSource === "user") {
        setFlowOpen(false);
      } else {
        // 3문항이 열려 있으면 동기화된 값으로 다시 채운다.
        setFlowSession((v) => v + 1);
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
        eval: evaluateCandidate(candidate.priceMan, conditions, {
          exclusiveAreaSqm: candidate.areaSqm,
        }),
      })),
    [activeCandidates, conditions],
  );
  // 홈 결론은 고른 지역 안의 후보만 기준이다(목록·지도와 같은 지역 판정).
  // 내 후보가 지역 안에 있으면 내 후보, 없으면 지역 안 예시 후보 기준.
  const homeFocus = selectHomeFocus(activeCandidates, prefs);
  const focusCandidates = homeFocus.candidates;
  const focusKind = homeFocus.kind;
  const exampleExcludedByRegion = homeFocus.exampleExcludedByRegion;
  const focusEvaluated = evaluated.filter((e) =>
    focusCandidates.some((c) => c.id === e.candidate.id),
  );
  const affordableCount = focusEvaluated.filter((e) => e.eval.affordable).length;
  const borderlineCount = focusEvaluated.filter(
    (e) => e.eval.verdict === "borderline",
  ).length;
  const listIds = new Set(listCandidates.map((c) => c.id));
  const sortedEntries = sortCandidateEntries(
    evaluated.filter((e) => listIds.has(e.candidate.id)),
    candidateSort,
  );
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
    const focus = selectHomeFocus(activeCandidates, p).candidates;
    const evals = focus.map((cand) =>
      evaluateCandidate(cand.priceMan, c, { exclusiveAreaSqm: cand.areaSqm }),
    );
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
      (after.focusCount === 0
        ? "이 지역엔 아직 비교할 집이 없어요"
        : `결론 후보 ${after.focusCount}곳 중 살 수 있는 곳 ${before.affordable}곳 → ${after.affordable}곳`) +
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

  // 제안 목록과 지도 핀은 같은 그룹핑을 본다.
  const discoverGrouping = useMemo(
    () =>
      discover.status === "done" && discover.result && !discoverStale
        ? suggestionGroups(discover.result, prefs, conditions)
        : null,
    [discover, discoverStale, prefs, conditions],
  );
  const discoverGroupKeys =
    discoverGrouping?.groups.map((g) => g.key).join("|") ?? "";
  const lastDiscoverResultRef = useRef<DiscoverResult | null>(null);
  // 제안이 나오면 단지 좌표를 순차로 찾는다. Nominatim 정책(초당 1회 이하)을
  // 지키려 1.1초 간격으로 한 곳씩 묻고, 찾은 좌표는 로컬에 캐시해
  // 같은 단지를 다시 묻지 않는다.
  // 실측(2026-12-16, 서울 전역 제안 24곳): 단지명 질의로 단지 좌표가
  // 잡히는 건 일부뿐이라, 못 찾으면 동 중심점 핀으로 대신 찍되
  // "동 중심 대략"으로 명시한다 (기존 후보 근사 좌표 규칙과 동일).
  // 구 중심점 수준이면 핀을 찍지 않고 위치 미확인으로 남긴다.
  useEffect(() => {
    if (!discoverGrouping || !discover.result) return;
    let cancelled = false;
    if (lastDiscoverResultRef.current !== discover.result) {
      lastDiscoverResultRef.current = discover.result;
      suggestionCoordsRef.current = {};
      setSuggestionCoords({});
    }
    const setCoord = (key: string, state: SuggestionCoordState) => {
      suggestionCoordsRef.current = {
        ...suggestionCoordsRef.current,
        [key]: state,
      };
      setSuggestionCoords(suggestionCoordsRef.current);
    };
    type CachedCoord = { lat: number; lng: number; precision: CoordPrecision };
    let cache: Record<string, CachedCoord> = {};
    try {
      cache = JSON.parse(
        localStorage.getItem("home-guide:suggestion-geocode-cache") ?? "{}",
      ) as Record<string, CachedCoord>;
    } catch {
      cache = {};
    }
    const saveCache = () => {
      try {
        const entries = Object.entries(cache).slice(-500);
        localStorage.setItem(
          "home-guide:suggestion-geocode-cache",
          JSON.stringify(Object.fromEntries(entries)),
        );
      } catch {
        // 캐시 실패는 무시한다. 다음에 다시 물으면 된다.
      }
    };
    void (async () => {
      // Nominatim 정책(초당 1회 이하) 때문에 병렬화는 못 한다. 대신
      // 순서를 바꾼다: 1단계에서 동 중심 대략 핀을 먼저 찍고(같은 동은
      // 한 번만 묻고 캐시), 2단계에서 단지 좌표로 업그레이드한다.
      // 전에는 단지마다 단지 질의+동 질의를 순차로 해서 핀이 1~2분
      // 걸려 다 찍혔다.
      let asked = false;
      const ask = async (query: string) => {
        if (asked) await new Promise((r) => setTimeout(r, 1_100));
        asked = true;
        return geocodeAddress(query, { addressOnly: true }).catch(() => null);
      };
      const usable = (c: CachedCoord | null | undefined): c is CachedCoord =>
        !!c &&
        Number.isFinite(c.lat) &&
        Number.isFinite(c.lng) &&
        (canComputeStationDistance(c.precision) || c.precision === "dong");

      type Job = {
        key: string;
        query: string;
        dongKey: string;
        dongQuery: string;
      };
      const jobs: Job[] = [];
      for (const group of discoverGrouping.groups) {
        const existing = suggestionCoordsRef.current[group.key];
        if (existing && existing.status === "located" &&
            canComputeStationDistance(existing.precision)) continue;
        const rep =
          group.variants.find((v) => v.jibun) ??
          discoverGrouping.representativeOf(group);
        const query = suggestionGeocodeQuery(rep);
        const hit = cache[query];
        if (usable(hit) && canComputeStationDistance(hit.precision)) {
          setCoord(group.key, { status: "located", ...hit });
          continue;
        }
        jobs.push({
          key: group.key,
          query,
          dongKey: `dong:${rep.district} ${rep.dong}`,
          dongQuery: `${rep.district} ${rep.dong}`,
        });
        if (!existing) setCoord(group.key, { status: "pending" });
      }

      // 1단계: 동 중심 대략 핀. 같은 동 단지는 한 번의 질의로 함께 찍힌다.
      const dongJobs = new Map<string, Job[]>();
      for (const job of jobs) {
        const list = dongJobs.get(job.dongKey) ?? [];
        list.push(job);
        dongJobs.set(job.dongKey, list);
      }
      for (const [dongKey, list] of dongJobs) {
        if (cancelled) return;
        let dongCoord = usable(cache[dongKey]) ? cache[dongKey] : null;
        if (!dongCoord) {
          const found = await ask(list[0]!.dongQuery);
          if (cancelled) return;
          if (found && usable(found)) {
            dongCoord = {
              lat: found.lat,
              lng: found.lng,
              precision: canComputeStationDistance(found.precision)
                ? "dong"
                : found.precision,
            };
            cache[dongKey] = dongCoord;
            saveCache();
          }
        }
        if (dongCoord) {
          for (const job of list) {
            const existing = suggestionCoordsRef.current[job.key];
            if (existing?.status === "located" &&
                canComputeStationDistance(existing.precision)) continue;
            setCoord(job.key, { status: "located", ...dongCoord });
          }
        }
      }

      // 2단계: 단지 좌표로 업그레이드. 못 찾으면 동 핀을 그대로 둔다.
      for (const job of jobs) {
        if (cancelled) return;
        const cachedExact = cache[job.query];
        if (usable(cachedExact) && canComputeStationDistance(cachedExact.precision)) {
          setCoord(job.key, { status: "located", ...cachedExact });
          continue;
        }
        const found = await ask(job.query);
        if (cancelled) return;
        if (found && canComputeStationDistance(found.precision)) {
          const exact: CachedCoord = {
            lat: found.lat,
            lng: found.lng,
            precision: found.precision,
          };
          cache[job.query] = exact;
          saveCache();
          setCoord(job.key, { status: "located", ...exact });
        } else if (suggestionCoordsRef.current[job.key]?.status !== "located") {
          setCoord(job.key, {
            status: "unlocated",
            reason: "단지·동 좌표를 찾지 못했어요",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // 그룹 집합이 바뀔 때만 다시 돈다. 이미 찾은 단지는 건너뛴다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discoverGroupKeys, discover.result]);
  // 이미 내 후보로 추가한 단지는 제안 핀에서 빼고 후보 핀으로만 보여준다.
  const suggestionMapItems: SuggestionMapItem[] = (
    discoverGrouping?.groups ?? []
  )
    .filter(
      (group) =>
        !group.variants.some((v) =>
          existingSuggestionKeys.has(suggestionKey(v)),
        ),
    )
    .map((group) => {
      const rep = discoverGrouping!.representativeOf(group);
      return {
        key: group.key,
        name: rep.name,
        district: rep.district,
        dong: rep.dong,
        variants: group.variants,
        coord: suggestionCoords[group.key] ?? { status: "pending" as const },
      };
    });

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
      conditionsSource={conditionsSource}
      exampleRegionMismatch={
        !candidate.id.startsWith("custom-") &&
        !candidateInChosenRegion(candidate, prefs)
      }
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
  const myList = sortedEntries.filter((e) => e.candidate.id.startsWith("custom-"));
  const exampleList = sortedEntries.filter((e) => !e.candidate.id.startsWith("custom-"));
  type CandidateEntry = (typeof sortedEntries)[number];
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
            <p className="section-note">유형 근거가 약해 따로 모았어요.</p>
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
      eval: evaluateCandidate(candidate.priceMan, conditions, {
          exclusiveAreaSqm: candidate.areaSqm,
        }),
    })),
  ];
  const exampleGroupCount = groupCandidateEntries(exampleEntries).length;

  return (
    <div className="app">
      {!flowOpen && tab !== "map" && (
        <header className="topbar">
          <div className="topbar-inner">
            <h1>집 가이드</h1>
            <span className="source-badge">
              {conditionsSource === "example" ? "예시 조건" : "내 조건"}
            </span>
            <span className="source-badge">
              {focusKind === "내 후보"
                ? "내 후보 기준"
                : focusKind === "예시 후보"
                  ? "예시 후보 포함"
                  : "이 지역 후보 없음"}
            </span>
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

      <main className={flowOpen ? "main flow-main" : tab === "map" ? "main map-main" : "main"}>
        {flowOpen && (
          <FirstFlow
            key={flowSession}
            initialStep={flowStep}
            initialSituation={resolveConditions(conditions).userType}
            initialPrefs={prefs}
            initialCashMan={resolveConditions(conditions).cashMan}
            initialIncomeMan={resolveConditions(conditions).incomeMan}
            isExample={conditionsSource === "example"}
            isRedo={flowRedo}
            onFinish={finishFlow}
            onCancel={() => setFlowOpen(false)}
          />
        )}
        {!flowOpen && tab === "today" && (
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
            candidateCount={focusCandidates.length}
            candidateKind={focusKind}
            exampleExcludedByRegion={exampleExcludedByRegion}
            regionLabel={districtLabel(prefs.districts, prefs.sido ?? "seoul")}
            candidatePricesMan={focusCandidates.map((c) => c.priceMan)}
            excludedCount={excludedCandidates.length}
            expiredCount={expiredCandidates.length}
            onSeeCandidates={() => navigate("candidates")}
            onEditConditions={() => navigate("conditions")}
            onChangeSituation={() => openFlow(1)}
            onChangeRegion={() => openFlow(2)}
            onRestart={() => openFlow(1)}
            onPath={(path) =>
              path === "cheongyak"
                ? navigate("cheongyak")
                : setGuidePath((prev) => (prev === path ? null : path))
            }
            activePath={guidePath}
          />
        )}
        {!flowOpen && tab === "today" && guidePath === "jeonse" && (
          <div ref={guidePanelRef}>
          <Suspense fallback={<LazyFallback />}>
            <JeonseSupplyPanel
              key={currentSettingKey}
              prefs={prefs}
              conditions={conditions}
            />
          </Suspense>
          </div>
        )}
        {!flowOpen && tab === "cheongyak" && (
          <Suspense fallback={<LazyFallback />}>
            <ApplyhomePanel
              key={currentSettingKey}
              prefs={prefs}
              conditions={conditions}
            />
          </Suspense>
        )}
        {!flowOpen && tab === "today" && guidePath && (
          <div ref={guidePath === "jeonse" ? undefined : guidePanelRef}>
          <Suspense fallback={<LazyFallback />}>
          <GuideCards
            key={guidePath + currentSettingKey}
            initialPath={guidePath}
            conditions={conditions}
            conditionsSource={conditionsSource}
          />
          </Suspense>
          </div>
        )}
        {!flowOpen && tab === "map" && (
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
                regionLabel={districtLabel(prefs.districts, prefs.sido ?? "seoul")}
                suggestions={suggestionMapItems}
                focusSuggestionKey={focusSuggestionKey}
                onAddSuggestion={(
                  suggestion: DiscoverSuggestion,
                  coord: SuggestionCoordState,
                ) => {
                  const candidate = suggestionToCandidate(
                    suggestion,
                    coord.status === "located" ? coord : null,
                  );
                  setCustomCandidates((prev) => [...prev, candidate]);
                  openCandidate(candidate.id);
                }}
                onShowSuggestions={() => navigate("candidates")}
                onEmptyAction={() => {
                  navigate("candidates");
                  void runDiscover();
                }}
              />
            </Suspense>
          </>
        )}

        {!flowOpen && tab === "candidates" && (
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
              {listCandidates.length > 0 && (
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
                      : "실거래 단지 제안 받기"}
                </button>
              </div>
              )}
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
                coordStates={suggestionCoords}
                onShowOnMap={(groupKey) => {
                  setFocusSuggestionKey(groupKey);
                  navigate("map");
                }}
                onAdd={(c) => {
                  setCustomCandidates((prev) => [...prev, c]);
                  openCandidate(c.id);
                }}
              />
            )}
            {listCandidates.length > 0 && (
            <button
              type="button"
              className="btn primary find-open"
              aria-expanded={showFind}
              onClick={() => setShowFind((v) => !v)}
            >
              {showFind ? "새 후보 찾기 접기" : "+ 새 후보 찾기"}
            </button>
            )}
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
            <div className="chip-row" role="group" aria-label="후보 정렬">
              {CANDIDATE_SORTS.map((sort) => (
                <button
                  key={sort.id}
                  type="button"
                  className={candidateSort === sort.id ? "chip on" : "chip"}
                  aria-pressed={candidateSort === sort.id}
                  onClick={() => setCandidateSort(sort.id)}
                >
                  {sort.label}
                </button>
              ))}
            </div>
            <p className="section-note">
              {candidateSortLabel(candidateSort)} · 검색 조건 충족 {visibleCandidates.length - outsideFilterCount}곳
              {outsideFilterCount > 0
                ? ` · 조건 밖 ${outsideFilterCount}곳 ${showOutsideFilter ? "포함 중" : "숨김"}`
                : ""}
              {prefs.budgetMan > ceiling
                ? ` · 찾기 예산 ${formatMan(prefs.budgetMan)}이 매수 상한보다 높아 조건 충족이어도 못 살 수 있어요`
                : ""}
              {expiredCandidates.length > 0
                ? ` · 만료 ${expiredCandidates.length}곳은 목록 맨 뒤, 홈·비교 계산에서 제외`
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
                  {visibleCandidates.length > 0 ? (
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
                  ) : excludedCandidates.length > 0 ? (
                    <button type="button" className="btn primary" onClick={restoreExcluded}>
                      제외 해제 ({excludedCandidates.length}곳)
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn primary"
                      disabled={discover.status === "loading"}
                      onClick={() => void runDiscover()}
                    >
                      {discover.status === "loading"
                        ? "실거래 조회 중…"
                        : "실거래 단지 제안 받기"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn"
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
              {exampleExcludedByRegion && (
                <p className="section-note" role="status">
                  예시 후보는 서울 관악구 기준이라 지금 지역(
                  {districtLabel(prefs.districts, prefs.sido ?? "seoul")}) 홈
                  결론에서는 뺐어요. 목록에서 참고만 하세요.
                </p>
              )}
              {showExamples ? (
                renderCandidateGroups(exampleEntries)
              ) : (
                <p className="section-note">
                  예시 후보를 숨겼어요. 홈 결론은 {focusKind} 기준으로
                  계산돼요.
                </p>
              )}
            </>
            )}
            {listCandidates.length > 0 && (
              <>
                <Fold title="비교표" summary={`${listCandidates.length}곳 한눈에`}>
                  <CompareTable candidates={listCandidates} conditions={conditions} />
                </Fold>
                <Fold title="판단 리포트" summary={`${listCandidates.length}곳 복사해서 공유`}>
                  <JudgmentReport candidates={listCandidates} conditions={conditions} />
                </Fold>
              </>
            )}
          </section>
        )}

        {!flowOpen && tab === "conditions" && (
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
          <Fold title="대출 대시보드" summary="금리 유형 4개 한도 비교">
            <Suspense fallback={<LazyFallback />}><LoanDashboard /></Suspense>
          </Fold>
          <Fold title="조건 시뮬레이터" summary="현금·소득 2개 축 바꿔보기">
            <Suspense fallback={<LazyFallback />}><Simulator conditions={conditions} onApply={applySimulator} /></Suspense>
          </Fold>
          <Fold title="조건 상담" summary="문장 1개로 조건 입력">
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
            <Fold
              title="진행 단계"
              summary={JOURNEY_STAGE_LABELS[journeyOf(detailCandidate.id).stage]}
            >
              <JourneyChecklist
                candidateId={detailCandidate.id}
                candidateName={detailCandidate.name}
                onChange={() => setJourneyVersion((v) => v + 1)}
              />
            </Fold>
        </Sheet>
      )}

      {!flowOpen && (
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
              {t.id === "candidates" && (
                <span className="tab-count">{listCandidates.length}</span>
              )}
            </span>
          </button>
        ))}
      </nav>
      )}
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
  candidateCount: number;
  candidateKind: string;
  exampleExcludedByRegion: boolean;
  regionLabel: string;
  candidatePricesMan: number[];
  excludedCount: number;
  expiredCount: number;
  onSeeCandidates: () => void;
  onEditConditions: () => void;
  onChangeSituation: () => void;
  onChangeRegion: () => void;
  onRestart: () => void;
  onPath: (path: GuidePath) => void;
  activePath: GuidePath | null;
}

/** 대출 waterfall: 각 항이 허용하는 대출액, 가장 작은 항(병목)만 강조.
 *  숫자는 도식에서 한 번만 보여준다(diagram_design). */
function LoanWaterfall({
  conditions,
  isExample,
}: {
  conditions: Conditions;
  isExample: boolean;
}) {
  const wf = loanWaterfall(conditions);
  const max = Math.max(1, ...wf.rows.map((r) => r.man ?? 0));
  return (
    <div
      role="img"
      aria-label={`대출 한도 비교. 병목은 ${wf.bottleneckLabel}. ${wf.rows
        .map((r) => `${r.label} ${r.man === null ? "확인 필요" : formatMan(r.man)}`)
        .join(", ")}`}
      style={{ marginTop: 12 }}
    >
      {wf.rows.map((r) => (
        <div
          key={r.id}
          style={{
            display: "grid",
            gridTemplateColumns: "104px 1fr 76px",
            alignItems: "center",
            gap: 8,
            margin: "8px 0",
            fontSize: 14,
          }}
        >
          <span style={{ color: "var(--muted)", wordBreak: "keep-all" }}>
            {r.label}
            {r.binding ? " · 병목" : ""}
          </span>
          <span
            aria-hidden="true"
            style={{
              height: 14,
              borderRadius: 7,
              background: "var(--surface-2)",
              overflow: "hidden",
              display: "block",
            }}
          >
            {r.man !== null && (
              <span
                style={{
                  display: "block",
                  height: "100%",
                  width: `${Math.max(2, (r.man / max) * 100)}%`,
                  borderRadius: 7,
                  background: r.binding ? "var(--warn)" : "var(--blue)",
                  opacity: r.binding ? 1 : 0.55,
                }}
              />
            )}
          </span>
          <span style={{ textAlign: "right", fontWeight: 700 }}>
            {r.man === null ? "확인 필요" : formatMan(r.man)}
          </span>
        </div>
      ))}
      <p className="card-meta" style={{ marginTop: 8 }}>
        대출은 가장 작은 항으로 정해져요. 방공제는 LTV 항에서만 빠져요
        {wf.bangUnconfirmed ? " — 면제(MCI·MCG) 확인 전이라 차감 가정이에요" : ""}.
        {isExample ? " 예시 숫자예요." : ""}
      </p>
    </div>
  );
}

function TodayTab(p: TodayProps) {
  const c = resolveConditions(p.conditions);
  const isExample = p.conditionsSource === "example";
  // 경로 판정·추천은 calc가 실제 입력·후보 가격으로 계산한다.
  const paths = evaluatePaths(p.conditions, p.candidatePricesMan);
  const recommendation = recommendPath(paths, c.userType);
  const recommended =
    paths.find((path) => path.id === recommendation.pathId) ?? null;
  const otherPaths = orderPathsByUserType(
    recommended ? paths.filter((path) => path.id !== recommended.id) : paths,
    c.userType,
  );
  const cash = cashBreakdown(p.conditions);
  const conclusion =
    p.candidateCount === 0
      ? `이 지역엔 아직 비교할 집이 없어요${
          p.exampleExcludedByRegion
            ? ` (예시 후보는 서울 관악구 기준이라 ${p.regionLabel} 결론에서 뺐어요)`
            : p.expiredCount > 0
              ? ` (만료 ${p.expiredCount}곳 제외)`
              : p.excludedCount > 0
                ? " (제외한 후보는 빼고 봤어요)"
                : ""
        }`
      : `${p.candidateKind} ${p.candidateCount}곳 중 지금 살 수 있는 곳 ${p.affordableCount}곳${p.borderlineCount > 0 ? ` · 경계(확인 필요) ${p.borderlineCount}곳` : ""}${
          p.expiredCount > 0 ? ` (만료 ${p.expiredCount}곳 제외)` : ""
        }`;

  const pathCard = (
    path: (typeof paths)[number],
    variant: "large" | "small",
  ) => {
    const plain = plainPathText(path);
    return (
      <button
        key={path.id}
        type="button"
        className={`path-card${variant === "large" ? " path-card-large" : ""}${
          p.activePath === path.id ? " active" : ""
        }`}
        aria-expanded={path.id === "cheongyak" ? undefined : p.activePath === path.id}
        onClick={() => p.onPath(path.id)}
      >
        <span className="path-head">
          <span className="path-name">
            {variant === "large" ? `추천 · ${path.name}` : path.name}
          </span>
          <span className={path.ok ? "verdict ok" : "verdict"}>{path.verdict}</span>
        </span>
        <span className="path-number">{plain.numberLabel}</span>
        <span className="path-reason">{plain.reason}</span>
        <span className="path-next">다음: {path.nextAction}</span>
      </button>
    );
  };

  // 처음 온 사람이 길을 잃지 않게: 지금 할 일 하나와 전체 순서를 먼저.
  const nextStep = isExample
    ? {
        title: "지금 할 일: 내 현금·소득 넣기",
        body: "넣으면 이 화면이 내 숫자로 바로 바뀌어요.",
        button: "내 현금·소득 넣기",
        onClick: p.onEditConditions,
      }
    : p.candidateCount === 0
      ? {
          title: "지금 할 일: 이 지역 집 찾기",
          body: `${p.regionLabel}에서 비교할 집을 먼저 모아 보세요.`,
          button: `${p.regionLabel} 후보 찾기`,
          onClick: p.onSeeCandidates,
        }
      : {
          title: "지금 할 일: 후보 집 비교하기",
          body: "가격이 실거래보다 얼마나 비싼지, 내 현금이 얼마 부족한지부터 보세요.",
          button: "후보 보기",
          onClick: p.onSeeCandidates,
        };

  const nowStep = isExample ? 1 : 3;

  return (
    <section aria-label="오늘의 결론">
      <div className="conclusion-chips">
        <button type="button" className="conclusion-chip" onClick={p.onChangeRegion}>
          {p.regionLabel} ▾
        </button>
        <button type="button" className="conclusion-chip" onClick={p.onChangeSituation}>
          {c.userType ? userTypeLabel(c.userType) : "상황 미정"} ▾
        </button>
        <span className="conclusion-chips-hint">눌러서 바꿔요</span>
      </div>

      {isExample && (
        <p className="example-banner" role="status">
          {exampleBannerText(c.cashMan, c.incomeMan)}
        </p>
      )}

      <div className="hero conclusion-card">
        <p className="hero-label">{isExample ? "예시로는 최대" : "최대"}</p>
        <p className="conclusion-big">
          <strong>{formatMan(p.ceiling)}</strong>까지
          <br />
          살 수 있어요
        </p>
        <p className="conclusion-why">{conclusionWhyLine(p.bottleneckLabel)}</p>
        <p className="conclusion-basis">
          {isExample ? "예시 " : ""}현금 합산 {formatMan(cash.totalMan)} · 연소득{" "}
          {formatMan(c.incomeMan)} 기준
          {p.ceilingRangeLow < p.ceiling
            ? ` · 확인이 끝나기 전에는 ${formatMan(p.ceilingRangeLow)}까지만 확실해요`
            : ""}
        </p>
        <p className="conclusion-basis">{conclusion}</p>
      </div>

      <button
        type="button"
        className="btn primary conclusion-primary"
        onClick={nextStep.onClick}
      >
        {nextStep.button}
      </button>
      <p className="conclusion-primary-hint">{nextStep.body}</p>

      <ol className="buying-steps" aria-label="집 사기 순서">
        {BUYING_STEPS.map((label, i) => (
          <li key={label} className={i + 1 === nowStep ? "now" : undefined}>
            <span className="buying-step-num" aria-hidden="true">
              {i + 1}
            </span>
            {label}
          </li>
        ))}
      </ol>
      <p className="restart-row">
        <button type="button" className="flow-text-btn" onClick={p.onRestart}>
          처음부터 다시 하기
        </button>
      </p>

      {recommended ? (
        <>
          <h2 className="section-title">추천 경로</h2>
          {pathCard(recommended, "large")}
          <p className="section-note" style={{ margin: "10px 0 0" }}>
            {recommendation.reason}
            {recommendation.uncertain ? " · 확정 아님" : ""}
          </p>
        </>
      ) : (
        <p className="section-note" style={{ margin: "16px 0 0" }}>
          추천 경로를 하나로 정하지 않았어요. {recommendation.reason}
        </p>
      )}

      <Fold
        title="왜 이 상한인가요"
        summary={`${isExample ? "예시 " : ""}현금 합산 ${formatMan(cash.totalMan)}`}
      >
        <p className="card-meta">
          {isExample ? "예시 숫자" : "내 숫자"}: 본인 연소득{" "}
          {formatMan(c.incomeMan)}
          {combinedIncomeOf(c) !== undefined
            ? ` · 합산 ${formatMan(combinedIncomeOf(c) as number)}`
            : ""}{" "}
          · 기존대출 {formatMan(c.existingDebtMan)} · 월저축{" "}
          {formatMan(c.monthlySavingMan)}
        </p>
        {(cash.jeonseReturnIncludedMan > 0 ||
          cash.homeSaleNetIncludedMan > 0 ||
          cash.excludedMan > 0) && (
          <p className="card-meta">
            현금 합산 = 보유 {formatMan(cash.heldMan)}
            {cash.jeonseReturnIncludedMan > 0
              ? ` + 보증금 반환 ${formatMan(cash.jeonseReturnIncludedMan)}(포함)`
              : ""}
            {cash.homeSaleNetIncludedMan > 0
              ? ` + 매도 순현금 ${formatMan(cash.homeSaleNetIncludedMan)}(포함)`
              : ""}
            {cash.excludedMan > 0
              ? ` · 반환·매도 ${formatMan(cash.excludedMan)} 제외 중`
              : ""}
          </p>
        )}
        <LoanWaterfall conditions={p.conditions} isExample={isExample} />
        {p.ceilingRangeLow < p.ceiling && (
          <p className="card-meta">구간 사유: {p.ceilingRangeNote}</p>
        )}
      </Fold>

      {isExample && p.candidateCount > 0 && (
        <button
          type="button"
          className="btn next-cta"
          onClick={p.onSeeCandidates}
        >
          예시 후보 보기
        </button>
      )}

      <h2 className="section-title">
        {recommended ? "다른 경로" : "경로 4개"}
      </h2>
      <div className="path-grid" role="group" aria-label="다른 경로">
        {otherPaths.map((path) => pathCard(path, "small"))}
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
  conditionsSource?: ConditionsSource;
  exampleRegionMismatch?: boolean;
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
        {p.conditionsSource === "example" && (
          <span className="signal-chip">예시 조건 기준</span>
        )}
        {p.exampleRegionMismatch && (
          <span className="signal-chip">지역 불일치 · 결론 제외</span>
        )}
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
        {p.conditionsSource === "example" && (
          <span className="signal-chip">예시 조건</span>
        )}{" "}
        <span className="nowrap">
          필요현금 {formatMan(p.requiredCashMan)} (세금·중개 추정 {formatMan(p.closingCostsMan)} 포함)
        </span>
        {p.requiredCashHighMan > p.requiredCashMan && (
          <span className="nowrap">
            {" "}· 구간 상단 {formatMan(p.requiredCashHighMan)}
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
            전용 {e.candidate.areaSqm}㎡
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

  type OptNumKey =
    | "spouseIncomeMan"
    | "combinedIncomeMan"
    | "jeonseReturnMan"
    | "homeSaleNetMan"
    | "marriageYears"
    | "ageYears"
    | "netAssetsMan"
    | "homeCount"
    | "childCount";
  const setOpt = (key: OptNumKey) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(/[^0-9.]/g, "");
    const value = raw === "" ? undefined : Number(raw);
    setDraft({
      ...c,
      [key]: value !== undefined && Number.isFinite(value) ? value : undefined,
    });
  };
  const optField = (
    key: OptNumKey,
    label: string,
    hint: string,
    unit = "만원",
    money = true,
  ) => (
    <label key={key} className="field">
      <span className="field-label">
        {label}
        <span className="field-hint">{hint}</span>
      </span>
      <span className="field-input">
        <input
          type="number"
          inputMode="decimal"
          min={0}
          value={c[key] ?? ""}
          placeholder="미입력"
          onChange={setOpt(key)}
          aria-label={`${label} (${unit})`}
        />
        <span className="field-unit">{unit}</span>
        {money && (
          <span className="field-eok">
            {c[key] !== undefined ? formatMan(c[key]) : "-"}
          </span>
        )}
      </span>
    </label>
  );
  const reqField = (
    key: "cashMan" | "incomeMan" | "existingDebtMan" | "monthlySavingMan",
    label: string,
    hint: string,
  ) => (
    <label key={key} className="field">
      <span className="field-label">
        {label}
        <span className="field-hint">{hint}</span>
      </span>
      <span className="field-input">
        <input
          type="number"
          inputMode="numeric"
          min={0}
          value={c[key] || ""}
          placeholder="0"
          onChange={set(key)}
          aria-label={`${label} (만원)`}
        />
        <span className="field-unit">만원</span>
        <span className="field-eok">{formatMan(c[key])}</span>
      </span>
    </label>
  );

  const cash = cashBreakdown(c);
  const combined = combinedIncomeOf(c);
  const combinedSource = combinedIncomeSource(c);
  // 유형 연동 노출: 전세 거주면 반환액, 기존 보유면 매도 순현금을 먼저.
  // 다른 유형도 입력값이 있으면 계속 보여준다(숨기면 값이 사라진 것처럼 보임).
  const showJeonseReturn =
    c.userType === "jeonse" || (c.jeonseReturnMan ?? 0) > 0 || c.userType === undefined;
  const showHomeSale =
    c.userType === "owner" || (c.homeSaleNetMan ?? 0) > 0 || c.userType === undefined;

  const premiseChips: { label: string; active: boolean; onClick: () => void }[] = [
    { label: "서울", active: c.region === "seoul", onClick: () => setDraft({ ...c, region: "seoul" }) },
    { label: "수도권", active: c.region === "capital", onClick: () => setDraft({ ...c, region: "capital" }) },
    { label: "그 외 지역", active: c.region === "other", onClick: () => setDraft({ ...c, region: "other" }) },
    {
      label: "규제지역",
      active: c.regulated,
      onClick: () => setDraft({ ...c, regulated: !c.regulated }),
    },
    {
      label: "생애최초",
      active: c.firstHome,
      onClick: () => setDraft({ ...c, firstHome: !c.firstHome }),
    },
    {
      label: "서민·실수요",
      active: Boolean(c.seominRealDemand),
      onClick: () => setDraft({ ...c, seominRealDemand: !c.seominRealDemand }),
    },
  ];

  return (
    <section aria-label="내 조건">
      <div className="hero compact">
        <p className="hero-label">
          살 수 있는 집 값은 최대 · {dirty ? "적용 전 미리보기" : isExample ? "예시 숫자" : "내 숫자"}
        </p>
        <p className="hero-big small">{formatMan(draftDiagnosis.ceilingMan)}</p>
        <p className="hero-bottleneck">
          막히는 건 {draftDiagnosis.bottleneckLabel} · 대출은 최대{" "}
          {formatMan(draftDiagnosis.effectiveCapMan)}
          {c.existingDebtMan > 0 ? ` (기존대출 ${formatMan(c.existingDebtMan)} 차감 후)` : ""}
          {dirty
            ? ` · 지금 적용된 상한은 ${formatMan(p.ceiling)}`
            : p.candidateCount === 0
              ? " · 이 지역엔 아직 비교할 집이 없어요"
              : ` · ${p.candidateKind} ${p.candidateCount}곳 중 살 수 있는 곳 ${p.affordableCount}곳${p.borderlineCount > 0 ? ` · 경계 ${p.borderlineCount}곳` : ""}`}
        </p>
        {(cash.jeonseReturnIncludedMan > 0 || cash.homeSaleNetIncludedMan > 0) && (
          <p className="hero-bottleneck">
            현금 합산 {formatMan(cash.totalMan)} = 보유 {formatMan(cash.heldMan)}
            {cash.jeonseReturnIncludedMan > 0
              ? ` + 반환 ${formatMan(cash.jeonseReturnIncludedMan)}`
              : ""}
            {cash.homeSaleNetIncludedMan > 0
              ? ` + 매도 ${formatMan(cash.homeSaleNetIncludedMan)}`
              : ""}{" "}
            · 상한에 포함 중
          </p>
        )}
      </div>

      {draftDiagnosis.ceilingRange.lowMan < draftDiagnosis.ceilingMan && (
        <Fold
          title="상한 구간 사유"
          summary={`${formatMan(draftDiagnosis.ceilingRange.lowMan)}~${formatMan(draftDiagnosis.ceilingMan)}`}
        >
          <p className="card-meta">{draftDiagnosis.ceilingRange.note}</p>
        </Fold>
      )}

      <h2 className="section-title">내 돈부터 넣기</h2>
      <p className="section-note">현금·소득·기존대출·월저축 네 가지만 넣으면 살 수 있는 집 값이 나와요.</p>
      <div className="card">
        <p className="section-note" style={{ marginTop: 0 }}>
          {isExample && !dirty
            ? "지금은 예시 숫자예요."
            : "바꾼 값은 아래 적용 버튼을 눌러야 반영돼요."}
        </p>
        <p className="field-label" style={{ marginTop: 4 }}>
          현금
          <span className="field-hint">
            상한 현금 합산 {formatMan(cash.totalMan)}
            {cash.excludedMan > 0
              ? ` · 반환·매도 ${formatMan(cash.excludedMan)} 제외 중`
              : ""}
          </span>
        </p>
        {reqField("cashMan", "보유 현금", "지금 쓸 수 있는 돈. 병목 변수")}
        {showJeonseReturn && (
          <>
            {optField(
              "jeonseReturnMan",
              "전세 보증금 반환액",
              "만기·이사 때 돌려받는 돈. 잔금일 전에 받을 수 있을 때만 포함하세요",
            )}
            {(c.jeonseReturnMan ?? 0) > 0 && (
              <div className="chip-row" role="group" aria-label="보증금 반환액 상한 포함 여부">
                {(
                  [
                    { label: "상한에 포함", value: true },
                    { label: "상한에서 제외", value: false },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    className={
                      (c.includeJeonseReturn !== false) === opt.value ? "chip on" : "chip"
                    }
                    aria-pressed={(c.includeJeonseReturn !== false) === opt.value}
                    onClick={() => setDraft({ ...c, includeJeonseReturn: opt.value })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {showHomeSale && (
          <>
            {optField(
              "homeSaleNetMan",
              "기존 주택 매도 순현금",
              "매도가에서 대출 상환·세금·비용을 뺀 돈. 매도 잔금일 이후 쓸 수 있어요",
            )}
            {(c.homeSaleNetMan ?? 0) > 0 && (
              <div className="chip-row" role="group" aria-label="매도 순현금 상한 포함 여부">
                {(
                  [
                    { label: "상한에 포함", value: true },
                    { label: "상한에서 제외", value: false },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    className={
                      (c.includeHomeSaleNet !== false) === opt.value ? "chip on" : "chip"
                    }
                    aria-pressed={(c.includeHomeSaleNet !== false) === opt.value}
                    onClick={() => setDraft({ ...c, includeHomeSaleNet: opt.value })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        <p className="section-note">
          상한 현금 = 보유 {formatMan(cash.heldMan)}
          {cash.jeonseReturnIncludedMan > 0
            ? ` + 반환 ${formatMan(cash.jeonseReturnIncludedMan)}`
            : ""}
          {cash.homeSaleNetIncludedMan > 0
            ? ` + 매도 ${formatMan(cash.homeSaleNetIncludedMan)}`
            : ""}
          {" = "}
          {formatMan(cash.totalMan)}
          {cash.excludedMan > 0
            ? ` (반환·매도 ${formatMan(cash.excludedMan)}은 제외 중)`
            : ""}
        </p>

        <p className="field-label" style={{ marginTop: 12 }}>
          소득
          <span className="field-hint">매수 상한은 본인 기준 · 정책·전세대출은 합산 기준</span>
        </p>
        {reqField(
          "incomeMan",
          "본인 연소득",
          c.incomeType === "business"
            ? "사업소득은 매출이 아니라 소득금액(순소득) 기준이에요"
            : "DSR 대출상한 산정 기준",
        )}
        <div className="chip-row" role="group" aria-label="본인 소득 종류">
          {(
            [
              { label: "근로소득", value: "earned" },
              { label: "사업소득", value: "business" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.label}
              type="button"
              className={c.incomeType === opt.value ? "chip on" : "chip"}
              aria-pressed={c.incomeType === opt.value}
              onClick={() =>
                setDraft({
                  ...c,
                  incomeType: c.incomeType === opt.value ? undefined : opt.value,
                })
              }
            >
              {opt.label}
            </button>
          ))}
        </div>
        {c.incomeType === "business" && (
          <p className="section-note" style={{ marginTop: -8 }}>
            사업소득은 종합소득세 신고 소득금액으로 넣으세요. 매출로 넣으면
            대출상한이 과대평가돼요. 배우자 소득도 같은 기준이에요.
          </p>
        )}
        {optField(
          "spouseIncomeMan",
          "배우자 연소득",
          "합산 자동 계산용. 없으면 0을 입력하세요",
        )}
        <p className="section-note">
          부부합산{" "}
          {combined !== undefined
            ? `${formatMan(combined)} (${combinedSource === "manual" ? "직접 입력" : "본인+배우자 자동"})`
            : "미입력 — 정책·전세대출 합산 판정은 확인 필요로 남아요"}
          {" · "}직접 입력은 위 자격 정보에서 바꿀 수 있어요.
        </p>
        {reqField("existingDebtMan", "기존 대출", "종류에 따라 차감이 달라요")}
        {reqField("monthlySavingMan", "월 저축 가능액", "저축 후 사기 도달 기간 계산")}
      </div>

      <Fold
        title="더 정확하게"
        summary="전제·기존대출 종류·방공제 면제 — 몰라도 계산은 돼요"
      >
        <div className="card" style={{ margin: 0 }}>
        <p className="field-label" style={{ marginTop: 12 }}>
          전제
          <span className="field-hint">지역에서 자동 연동 · 직접 바꾸면 유지</span>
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
              {chip.active ? "✓ " : "○ "}
              {chip.label}
              {chip.active ? " 켜짐" : " 꺼짐"}
            </button>
          ))}
        </div>
        <p className="section-note" style={{ marginTop: 8 }}>
          ✓ 켜짐은 지금 계산에 들어간 전제예요. 규제지역은 대출 한도가 더
          빡빡한 지역, 생애최초는 처음 집 사는 사람 우대(배우자 포함 세대원
          전원 무소유 이력일 때만), 서민·실수요는 합산소득 9,000만·가격 8억
          이하 무주택 우대예요. 지역을 고르면 규제 여부는 자동으로 맞춰져요.
        </p>
        <p className="field-label" style={{ marginTop: 12 }}>
          기존대출 종류
          <span className="field-hint">
            이미 있는 대출이 새 대출 한도를 얼마나 줄이는지 정해요.{" "}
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
              <span className="field-hint">잔액이 아닌 약정한도 기준 차감</span>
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
            방공제는 세입자 보증금을 먼저 떼어 대출 한도에서 빼는 금액이에요.
            MCI·MCG 보증에 가입하면 면제될 수 있어요. 확인됐을 때만 고르세요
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
          <span className="field-hint">아파트 1개 · 다가구·다세대는 방 수만큼</span>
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
          <span className="field-hint">보유 중이면 규제지역 3억 초과 아파트 취득 제한</span>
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
      </Fold>

      <h2 className="section-title">지역 · 검색 조건</h2>
      <p className="section-note">적용하면 후보·지도·제안이 이 조건으로 다시 구성돼요.</p>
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

      <h2 className="section-title">사용자 유형</h2>
      <div className="card">
        <div className="chip-row" role="group" aria-label="사용자 유형" style={{ marginBottom: 0 }}>
          {USER_TYPES.map((t) => (
            <button
              key={t.id}
              type="button"
              className={c.userType === t.id ? "chip on" : "chip"}
              aria-pressed={c.userType === t.id}
              onClick={() => setDraft(applyUserTypeDefaults(c, t.id))}
            >
              {t.label}
            </button>
          ))}
        </div>
        <p className="section-note" style={{ marginBottom: 0 }}>
          {c.userType
            ? `${userTypeLabel(c.userType)} · ${USER_TYPES.find((t) => t.id === c.userType)?.hint}. 적용 버튼을 눌러야 반영돼요.`
            : "고르면 경로 순서·추천·기본값이 맞춰져요. 안 골라도 쓸 수 있어요."}
        </p>
      </div>

      <h2 className="section-title">자격 정보</h2>
      <p className="section-note">
        전세대출·정책대출·청년월세 판정이 이 값을 함께 써요.
      </p>
      <div className="card">
        <p className="field-label" style={{ marginTop: 0 }}>
          혼인 상태
          <span className="field-hint">신혼 버팀목·서울시 이자지원·청년월세 판정용</span>
        </p>
        <div className="chip-row" role="group" aria-label="혼인 상태">
          {(
            [
              { label: "미입력", value: undefined },
              { label: "결혼 예정", value: "planned" },
              { label: "기혼", value: "married" },
              { label: "미혼", value: "unmarried" },
            ] as const
          ).map((chip) => (
            <button
              key={chip.label}
              type="button"
              className={c.marriageStatus === chip.value ? "chip on" : "chip"}
              aria-pressed={c.marriageStatus === chip.value}
              onClick={() => setDraft({ ...c, marriageStatus: chip.value })}
            >
              {chip.label}
            </button>
          ))}
        </div>
        {c.marriageStatus === "married" &&
          optField("marriageYears", "혼인기간", "신혼 버팀목은 혼인 7년 이내", "년", false)}
        {optField("ageYears", "나이", "청년전용·청년월세는 만 19~34세", "세", false)}
        {optField(
          "combinedIncomeMan",
          "부부합산 소득 직접 입력",
          combinedSource === "auto"
            ? `비우면 본인+배우자 ${formatMan(combined as number)} 자동 계산을 써요`
            : "정책·전세대출 판정 기준. 비우면 본인+배우자로 자동 계산해요",
        )}
        {optField("netAssetsMan", "순자산", "버팀목 상한 3.45억 · 청년월세 자산 요건", "만원")}
        {optField("homeCount", "주택 수", "1채 이상이면 정책 전세대출 불가 쪽", "채", false)}
        <p className="field-label" style={{ marginTop: 12 }}>
          정책대출 소득 상향 요건
          <span className="field-hint">
            신혼(혼인 7년 이내)·자녀 수로 보금자리 상향 단계와 신혼 1인 소득특례를 판정해요
          </span>
        </p>
        <div className="chip-row" role="group" aria-label="신혼 여부">
          {(
            [
              { label: "신혼 미입력", value: undefined },
              { label: "신혼", value: true },
              { label: "신혼 아님", value: false },
            ] as const
          ).map((opt) => (
            <button
              key={opt.label}
              type="button"
              className={c.newlywed === opt.value ? "chip on" : "chip"}
              aria-pressed={c.newlywed === opt.value}
              onClick={() => setDraft({ ...c, newlywed: opt.value })}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {optField(
          "childCount",
          "자녀 수",
          "보금자리 1자녀 9,000만·2자녀 이상 1억, 디딤돌 신혼·2자녀 한도 3.2억원",
          "명",
          false,
        )}
        <div className="chip-row" role="group" aria-label="일시적 2주택 여부">
          {(
            [
              { label: "일시적 2주택 미입력", value: undefined },
              { label: "일시적 2주택(처분 조건)", value: true },
              { label: "일시적 2주택 아님", value: false },
            ] as const
          ).map((opt) => (
            <button
              key={opt.label}
              type="button"
              className={c.temporaryTwoHome === opt.value ? "chip on" : "chip"}
              aria-pressed={c.temporaryTwoHome === opt.value}
              onClick={() => setDraft({ ...c, temporaryTwoHome: opt.value })}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <div className="chip-row" role="group" aria-label="맞벌이 여부" style={{ marginBottom: 0 }}>
          {(
            [
              { label: "맞벌이 미입력", value: undefined },
              { label: "맞벌이", value: true },
              { label: "맞벌이 아님", value: false },
            ] as const
          ).map((opt) => (
            <button
              key={opt.label}
              type="button"
              className={c.dualIncome === opt.value ? "chip on" : "chip"}
              aria-pressed={c.dualIncome === opt.value}
              onClick={() => setDraft({ ...c, dualIncome: opt.value })}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <Fold
        title="전세대출 보증금 · 상품 판정"
        summary={
          c.jeonseDepositMan
            ? `보증금 ${formatMan(c.jeonseDepositMan)} · 상품 5개 판정 · 자격은 상단 공유`
            : "상품 5개 판정 · 자격 정보는 상단에서 입력"
        }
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
