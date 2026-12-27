import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { BrandLogo } from "./brand/BrandLogo";
import { Icon } from "./brand/Icon";
import { TabIcon, type TabIconName } from "./brand/TabIcon";
import {
  applyUserTypeDefaults,
  cashBreakdown,
  combinedIncomeOf,
  combinedIncomeSource,
  conditionsForRegionSelection,
  DEFAULT_CONDITIONS,
  diagnose,
  orderPathsByUserType,
  evaluateCandidate,
  evaluatePaths,
  recommendPath,
  formatMan,
  resolveConditions,
  USER_TYPES,
  userTypeLabel,
  type Bottleneck,
  type Conditions,
  type ConditionsSource,
  formatEokMan,
  type JeonseQual,
  type PathVerdict,
} from "./calc";
import {
  CONDITION_CHIPS,
  isCandidateExpired,
  isDiscoverCandidateId,
  isExampleCandidateId,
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
  stationDisplayName,
  type CoordPrecision,
  type StationTuple,
} from "./transport";
const FindPanel = lazy(() =>
  loadChunk(sheetChunks.find).then((m) => ({ default: m.FindPanel })),
);
import {
  candidateMatchesPrefs,
  chipsFromPrefs,
  districtLabel,
  geocodeAddress,
  prefsFromChips,
  type SearchPrefs,
} from "./find";
import { FirstFlow, type FirstFlowResult } from "./firstFlow.tsx";
import { SearchPrefsEditor } from "./searchPrefs";
import { CandidateCard } from "./candidateCard";
import { loadChunk } from "./chunkLoad";
import { sheetChunks, warmSheetChunks } from "./sheetChunks";
import {
  conclusionWhyLine,
  exampleBannerText,
  shouldShowFirstFlow,
  type FirstFlowStep,
} from "./firstFlow";
import {
  candidateInChosenRegion,
  keptVerdictText,
  selectHomeFocus,
} from "./homeFocus";
import { BUYING_STEPS, plainPathText } from "./plainWords";
import { homeProgress } from "./ontology/stages";
import { bottleneckWhyCards, loanWaterfall } from "./waterfall";
import { WhyCardChips } from "./reasonChips";
import {
  CASH_SHORT_HEADLINE,
  conclusionCode,
  conclusionHeadline,
  FIT_STORAGE_KEY,
  guideFit,
  jeonseCashShort,
  loadFitInput,
  regionCompare,
  tieConclusion,
  type FitAxis,
  type FitInput,
} from "./fit";
import { AxesList, FitInputsEditor, RegionCompareView, useStations } from "./fitUi";
import { entriesForSido, queryMonthsCap, SIDO_LABEL } from "./regions";
import {
  isHomeHash,
  isTogetherHash,
  parseRoute,
  routeHash,
  type CardRoutePath,
  type FindView,
  type GuidePath,
  type MeSheet,
  type Tab,
} from "./route";
import { dongCenter } from "./dongCenters";
import { isKeptHome, isSavedHome, lookUpHome, mapHomes } from "./savedHomePins";
import { objectParticle } from "./swipeDeck.ts";
import { inputTarget } from "./ontology/inputs";
import {
  fillFactPlaceholders,
  withExpiredFactNotice,
} from "./ontology/facts";
const GuideCards = lazy(() =>
  loadChunk(sheetChunks.guide).then((m) => ({ default: m.GuideCards })),
);
const GuideCardSheet = lazy(() =>
  loadChunk(sheetChunks.guide).then((m) => ({ default: m.GuideCardSheet })),
);
const JeonseSupplyPanel = lazy(() =>
  loadChunk(() => import("./supplyPanels")).then((m) => ({ default: m.JeonseSupplyPanel })),
);
const ApplyhomePanel = lazy(() =>
  loadChunk(() => import("./supplyPanels")).then((m) => ({ default: m.ApplyhomePanel })),
);
const PublicRentalPanel = lazy(() =>
  loadChunk(() => import("./supplyPanels")).then((m) => ({ default: m.PublicRentalPanel })),
);
const YouthHousingPanel = lazy(() =>
  loadChunk(() => import("./supplyPanels")).then((m) => ({ default: m.YouthHousingPanel })),
);
import {
  NewsEntryButton,
  NewsHomeCorner,
  PolicyNewsScreen,
  usePolicyNewsFeed,
} from "./policyNewsPanel";
import { PrivacySheet } from "./privacy";
import { TogetherSheet } from "./together";
import {
  focusInputField,
  Fold,
  MarkedHeadline,
  OpenCardContext,
  Sheet,
  useBackLayer,
  type OpenCardOptions,
} from "./ui";
import { useMediaQuery } from "./useMediaQuery";
import { ListGroup, ListRow, SheetHead, StatusChip } from "./listUi";
import { netAssetCapFactId } from "./jeonseCalc";
import { JeonseLoanSection } from "./jeonsePanel";
import { JeonseCalcPanel, type JeonseSeed } from "./jeonseCalcPanel";
import {
  changedConditions,
  EXAMPLE_FIELDS,
  moneySourceLabel,
  nextExampleFields,
  parseExampleFields,
  registeredOf,
  sourceOf,
  togetherNeedText,
  withMarriage,
  withRegistered,
  type ExampleField,
} from "./qualSync";
import { AmountField } from "./amountField";
import { MAX_MONEY_MAN, MAX_MONEY_MESSAGE } from "./inputFx";
const LoanDashboard = lazy(() =>
  loadChunk(sheetChunks.loan).then((m) => ({ default: m.LoanDashboard })),
);
const CandidateDetail = lazy(() =>
  loadChunk(() => import("./detail")).then((m) => ({ default: m.CandidateDetail })),
);
import "./receipt.css";
const ReceiptSheet = lazy(() =>
  loadChunk(() => import("./receiptSheet")).then((m) => ({ default: m.ReceiptSheet })),
);
const MapTab = lazy(() =>
  loadChunk(() => import("./mapTab")).then((m) => ({ default: m.MapTab })),
);
const SwipeDeck = lazy(() =>
  loadChunk(() => import("./swipeDeck.tsx")).then((m) => ({ default: m.SwipeDeck })),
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
  JudgmentReport,
  loadJourney,
  loadMarks,
  setCandidateMark,
  type CandidateMark,
} from "./compare";
import type { ConsultApplyPatch } from "./consult";
import type { SimulatorApplyPatch } from "./simulate";
const Consult = lazy(() =>
  loadChunk(sheetChunks.consult).then((m) => ({ default: m.Consult })),
);
const FactorLibrary = lazy(() =>
  loadChunk(sheetChunks.factors).then((m) => ({ default: m.FactorLibrary })),
);
const Simulator = lazy(() =>
  loadChunk(sheetChunks.simulator).then((m) => ({ default: m.Simulator })),
);
import {
  classifyHousingType,
  HOUSING_TYPE_LABELS,
} from "./housingType";
import {
  DiscoverPanel,
  fetchDiscover,
  suggestionGeocodeQuery,
  suggestionCandidateId,
  suggestionGroups,
  suggestionKey,
  suggestionToCandidate,
  type DiscoverResult,
  type DiscoverSuggestion,
  type SuggestionCoordState,
  type SuggestionMapItem,
} from "./discover";
import { DiscoverDetail } from "./discoverDetail";
import { DISCOVER_SAVING_MONTHS } from "./discoverRange";
import {
  DISCOVER_MIN_AREA_SQM,
  defaultSuggestionFilter,
  representativeAtLeast,
} from "./discoverFilter";
import { groupByComplex } from "./grouping";
import {
  CANDIDATE_SORTS,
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

const TABS: { id: Tab; label: string; icon: TabIconName }[] = [
  { id: "home", label: "홈", icon: "home" },
  { id: "find", label: "집 찾기", icon: "find" },
  { id: "cheongyak", label: "청약", icon: "cheongyak" },
  { id: "ways", label: "방법", icon: "ways" },
  { id: "me", label: "내 정보", icon: "me" },
];

/* 데스크톱(1024px+) 본문 맨 위 제목줄. 모바일에서는 desktop.css가 숨긴다. */
const PAGE_HEADS: Record<Tab, { title: string; desc: string }> = {
  home: { title: "홈", desc: "지금 돈으로 어디까지 닿는지, 다음 행동 하나를 먼저 봐요." },
  find: { title: "집 찾기", desc: "목록 · 지도 · 전세 · 한 장씩 · 현금 가능 여부 우선 표시" },
  cheongyak: { title: "청약", desc: "지금 신청할 수 있는 공고와 마감, 내 조건에 맞는지를 봐요." },
  ways: { title: "방법", desc: "경로 비교 · 지금 사기 · 저축 후 · 전세 · 청약 병행" },
  me: { title: "내 정보", desc: "돈·지역·상황 숫자를 바꾸면 모든 판정이 다시 계산돼요." },
};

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

/* URL 라우팅(해시)은 src/route.ts가 해석·생성한다.
   카드 주소 #/ways/<경로>/<카드 id>, 경로 맥락이 없으면 #/ways/all/<카드 id>. */

/* ---------- 테마 (시스템/라이트/다크) ---------- */
type ThemePref = "system" | "light" | "dark";
const THEME_KEY = "home-guide:theme";
function loadThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    // 저장된 설정(시스템/라이트/다크)은 그대로 존중하고, 처음 온 경우만
    // 판정서형 기본인 라이트로 시작한다. 키는 바꾸지 않는다.
    return v === "light" || v === "dark" || v === "system" ? v : "light";
  } catch {
    return "light";
  }
}
function applyTheme(pref: ThemePref) {
  const dark =
    pref === "dark" ||
    (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", dark ? "#16140f" : "#f6f1e7");
}

function LazyFallback() {
  return (
    <p className="section-note" role="status" style={{ padding: "12px 4px" }}>
      불러오는 중…
    </p>
  );
}

interface SavedState {
  conditions: Conditions;
  /** 예시값인지 본인 입력인지. 첫 로드에서 예시값이 저장돼도 사라지지 않는다. */
  conditionsSource: ConditionsSource;
  /** 현금·소득 중 아직 예시인 칸. 예전 저장분에는 없다 */
  exampleFields: ExampleField[];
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

/** 혼인신고 "완료"인데 혼인 상태가 비어 있으면 같은 답으로 채운다. */
const adoptRegistered = (conditions: Conditions, fit: FitInput): Conditions =>
  conditions.marriageStatus === undefined && fit.marriageRegistered === true
    ? withRegistered(conditions, true)
    : conditions;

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
      exampleFields: parseExampleFields(parsed.exampleFields, conditionsSource),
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

/** 단계 탭 5개: 저장됨+검토중=검토, 임장예정+임장완료=임장, 계약검토+계약완료=계약. */
type ListFilter = "all" | "review" | "visit" | "contract" | "given-up";
const LIST_FILTERS: { id: ListFilter; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "review", label: "검토" },
  { id: "visit", label: "임장" },
  { id: "contract", label: "계약" },
  { id: "given-up", label: "포기" },
];

export default function App() {
  const [initialRoute] = useState(() => parseRoute(window.location.hash));
  const [tab, setTab] = useState<Tab>(initialRoute.tab);
  // 부동산 소식 코너(앱 전반): 전용 화면 열림 상태와 공유 조회 피드.
  // 탭이 아니므로 하단 탭 5개는 그대로고, 열면 보던 탭 위에 화면이 바뀐다.
  const [newsOpen, setNewsOpen] = useState(false);
  const newsScrollRef = useRef(0);
  const newsFeed = usePolicyNewsFeed();
  const openNews = () => {
    newsScrollRef.current = window.scrollY;
    setNewsOpen(true);
    newsFeed.markSeen();
    window.scrollTo({ top: 0 });
  };
  const closeNews = () => {
    setNewsOpen(false);
    requestAnimationFrame(() =>
      window.scrollTo({ top: newsScrollRef.current }),
    );
  };
  useBackLayer(newsOpen, closeNews);
  useEffect(() => warmSheetChunks(), []);
  // 탭 아이콘 모션 v2: 탭바/사이드바 버튼을 눌렀을 때만 600ms 장면을 1회 재생한다.
  // 초기 진입·본문 CTA 이동에서는 움직이지 않고, seq가 같은 탭 재탭도 다시 재생한다.
  // 재생이 끝나면(680ms) 클래스를 떼어 활성 상태 그림으로 조용히 남긴다.
  const [tabMotion, setTabMotion] = useState<{ id: Tab; seq: number } | null>(null);
  useEffect(() => {
    if (!tabMotion) return;
    const t = setTimeout(() => setTabMotion(null), 680);
    return () => clearTimeout(t);
  }, [tabMotion]);
  // 로고 홈 버튼 반응: 누를 때마다 지붕·고리 무브먼트를 1회 재생한다.
  // 이미 홈이어도 재생하고, 화면·스크롤은 홈 탭 재탭과 같은 규칙
  // (navigate가 탭이 바뀔 때만 맨 위로 올린다).
  const [logoMotionSeq, setLogoMotionSeq] = useState(0);
  const [logoMotionPlaying, setLogoMotionPlaying] = useState(false);
  useEffect(() => {
    if (!logoMotionPlaying) return;
    const t = setTimeout(() => setLogoMotionPlaying(false), 680);
    return () => clearTimeout(t);
  }, [logoMotionSeq, logoMotionPlaying]);
  const [findView, setFindView] = useState<FindView>(initialRoute.findView);
  useEffect(() => {
    if (newsOpen && newsFeed.result?.ok) newsFeed.markSeen();
    // markSeen은 결과 객체가 바뀔 때만 다시 부르면 된다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newsOpen, newsFeed.result]);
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
  const [conditions, setConditions] = useState<Conditions>(() =>
    // 혼인신고 "완료"만 저장된 예전 상태는 혼인 상태에도 옮겨 적는다
    adoptRegistered(saved?.conditions ?? DEFAULT_CONDITIONS, loadFitInput()),
  );
  // 예시인지는 현금·소득 칸마다 기억한다. 화면 전체 표시는 여기서 나온다.
  const [exampleFields, setExampleFields] = useState<ExampleField[]>(
    saved?.exampleFields ?? EXAMPLE_FIELDS,
  );
  const conditionsSource = sourceOf(exampleFields);
  /** 바뀐 칸(또는 직접 넣은 칸)만 본인 값으로 표시한다. */
  const updateConditions = (next: Conditions, touched: readonly string[] = []) => {
    setConditions(next);
    setExampleFields((prev) => nextExampleFields(prev, conditions, next, touched));
  };
  // 상황적합 입력(두 직장역·혼인신고·전세 만기·출산 계획). 조건 초안과
  // 달리 바로 저장·반영한다(테마와 같은 방식).
  const [storedFit, setFitInput] = useState<FitInput>(loadFitInput);
  // 혼인신고 여부는 혼인 상태와 같은 답이어야 한다. 상태를 알면 그쪽을 따른다.
  const fitInput: FitInput = {
    ...storedFit,
    marriageRegistered:
      conditions.marriageStatus === undefined
        ? storedFit.marriageRegistered
        : registeredOf(conditions),
  };
  const updateFitInput = (next: FitInput) => {
    setFitInput(next);
    safeSetItem(FIT_STORAGE_KEY, JSON.stringify(next));
    if (next.marriageRegistered !== fitInput.marriageRegistered)
      updateShared(withRegistered(conditions, next.marriageRegistered));
  };
  /**
   * 적용 버튼 없이 바로 바뀌는 자격 값(계산기·혼인신고 여부). 적용 전인 내 정보
   * 초안에도 같은 칸만 얹어, 초안을 적용할 때 옛 값으로 되돌아가지 않게 한다.
   */
  const updateShared = (next: Conditions, touched: readonly string[] = []) => {
    if (next === conditions && touched.length === 0) return;
    const changes = changedConditions(conditions, next);
    updateConditions(next, touched);
    setCondDraft((draft) =>
      draft
        ? { ...draft, conditions: { ...draft.conditions, ...changes } }
        : draft,
    );
  };
  /** 계산기 되돌리기: 값과 예시 표시를 함께 돌린다. */
  const restoreShared = (next: Conditions, fields: ExampleField[]) => {
    updateShared(next);
    setExampleFields(fields);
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
  /** 공유받은 주소로 처음 온 사람이면 문항 뒤에 그 화면으로 이어 준다. */
  const flowLandsOnLink = !flowRedo && !isHomeHash(window.location.hash);
  /** 3문항 완료(또는 예시로 먼저 보기): 고른 것만 적용하고 결론(또는 받은 주소)으로 착지. */
  const finishFlow = (result: FirstFlowResult) => {
    setPrefs(result.prefs);
    setConditions((prev) => {
      const withMoney =
        result.touched.length > 0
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
    setExampleFields((prev) => prev.filter((f) => !result.touched.includes(f)));
    if (flowLandsOnLink) {
      markRegionChosen();
      return;
    }
    setTab("home");
    setCardId(null);
    setCardPath(null);
    setMeSheet(null);
    setMeField(null);
    setCandidateField(null);
    if (!isHomeHash(window.location.hash)) {
      window.location.hash = routeHash("home");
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
  const [filterSheet, setFilterSheet] = useState(false);
  const [filterDraft, setFilterDraft] = useState<SearchPrefs | null>(null);
  const [sortSheet, setSortSheet] = useState(false);
  const [showDiscover, setShowDiscover] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [compareSheet, setCompareSheet] = useState(false);
  const [meToolSheet, setMeToolSheet] = useState<
    "loan" | "simulator" | "consult" | "factors" | "account" | "jeonse" | null
  >(null);
  /** 단지·예산에서 계산기를 열 때 가져가는 보증금 */
  const [jeonseSeed, setJeonseSeed] = useState<JeonseSeed | undefined>();
  const openJeonseCalc = (seed?: JeonseSeed) => {
    setJeonseSeed(seed);
    setMeToolSheet("jeonse");
  };
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [togetherOpen, setTogetherOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  /** 조건 적용 직후 무엇이 달라졌는지 보여주는 요약. 닫을 때까지 남는다. */
  const [appliedNotice, setAppliedNotice] = useState<string[] | null>(null);
  const [discover, setDiscover] = useState<{
    status: "idle" | "loading" | "error" | "done";
    result?: DiscoverResult;
    error?: string;
    forKey?: string;
  }>({ status: "idle" });
  // 한 장씩 덱 소형 포함 토글. 지역 상태라 저장하지 않는다(기본은
  // 40㎡ 이상·유형 확인된 제안만). 목록 거르기와 같은 기준을 쓴다.
  const [deckIncludeSmall, setDeckIncludeSmall] = useState(false);
  // 덱을 앱 안에서 열었는가. ✕ 닫기 때 history back으로 돌아갈지,
  // 직접 진입이라 #/find로 replace할지를 가른다.
  const deckEnteredInAppRef = useRef(false);
  /** 제안 단지 그룹 키 → 좌표 상태. 집 찾기 카드와 지도 핀이 공유한다. */
  const [suggestionCoords, setSuggestionCoords] = useState<
    Record<string, SuggestionCoordState>
  >({});
  const suggestionCoordsRef = useRef(suggestionCoords);
  const [focusSuggestionKey, setFocusSuggestionKey] = useState<string | null>(
    null,
  );
  const [showExamples, setShowExamples] = useState<boolean>(() => {
    try {
      // 예시는 접어 둔다. 관악구 예시는 대개 내 상한보다 비싸서, 첫 화면은
      // 내 돈에 맞춘 실거래 제안이 맡는다. 직접 펼친 기록("1")만 기억한다.
      // v2는 누구에게나 "1"이 적혀 있어 키를 새로 쓴다.
      return localStorage.getItem("home-guide:show-examples-v3") === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    safeSetItem("home-guide:show-examples-v3", showExamples ? "1" : "0");
  }, [showExamples]);
  const [guidePath, setGuidePath] = useState<GuidePath | null>(initialRoute.waysPath);
  // 열린 가이드 카드(주소 #/ways/<경로>/<카드>). 시트는 한 장만 뜬다.
  const [cardId, setCardId] = useState<string | null>(initialRoute.cardId);
  const [cardPath, setCardPath] = useState<CardRoutePath | null>(initialRoute.cardPath);
  // 열린 내 정보 시트·필드(주소 #/me/<시트>/<필드>, 정보 연결층 ④).
  const [meSheet, setMeSheet] = useState<MeSheet | null>(initialRoute.meSheet);
  const [meField, setMeField] = useState<string | null>(initialRoute.meField);
  // 후보 상세에서 포커스할 후보 속성(#/find/<후보>/areaSqm).
  const [candidateField, setCandidateField] = useState<"areaSqm" | null>(
    initialRoute.candidateField,
  );
  // 영수증 시트(#/receipt[/<가격>]). 상세에서 열면 가격·이름·면적을 채운다.
  const [receipt, setReceipt] = useState<{
    priceMan: number | null;
    label: string | null;
    exclusiveAreaSqm?: number;
  } | null>(
    initialRoute.receipt
      ? { priceMan: initialRoute.receiptPriceMan, label: null }
      : null,
  );
  const receiptEnteredInAppRef = useRef(false);
  const openReceipt = (
    priceMan?: number | null,
    label?: string | null,
    exclusiveAreaSqm?: number,
  ) => {
    receiptEnteredInAppRef.current = true;
    setReceipt({ priceMan: priceMan ?? null, label: label ?? null, exclusiveAreaSqm });
    const hash = routeHash("home", null, {
      receipt: true,
      receiptPriceMan: priceMan ?? null,
    });
    if (window.location.hash !== hash) window.location.hash = hash;
  };
  const closeReceipt = () => {
    if (receiptEnteredInAppRef.current) {
      receiptEnteredInAppRef.current = false;
      window.history.back();
      return;
    }
    setReceipt(null);
    window.history.replaceState(null, "", routeHash("home"));
  };
  const [cardNotice, setCardNotice] = useState<string | null>(null);
  // 카드 아래에 살려 둔 후보 상세: 상세에서 카드를 열면 상세를
  // 언마운트하지 않고 비활성 시트로 숨겨 접힘·스크롤을 보존한다.
  // 카드를 닫으면 이 상세가 그대로 다시 활성화된다.
  const [cardReturnCandidateId, setCardReturnCandidateId] =
    useState<string | null>(null);
  const cardReturnCandidateRef = useRef<string | null>(null);
  const setCardReturnCandidate = (id: string | null) => {
    cardReturnCandidateRef.current = id;
    setCardReturnCandidateId(id);
  };
  // hashchange 핸들러(빈 deps)가 최신 상세 id를 읽도록 거울을 둔다.
  const expandedIdRef = useRef(expandedId);
  expandedIdRef.current = expandedId;
  // 시트 뒤로가기 스택: openCard를 부른 화면으로 한 번에 돌아간다(깊이 2).
  const cardBackStackRef = useRef<{ hash: string; label: string }[]>([]);
  const [cardBackLabel, setCardBackLabel] = useState("방법으로");
  // 월세 패널 링크로 이동할 때 가이드 목록을 초기 상태(전세·월세·검색 없음)로 되돌린다.
  const [guideResetKey, setGuideResetKey] = useState(0);
  const guidePanelRef = useRef<HTMLDivElement | null>(null);
  // 경로 패널은 화면 아래에 열리므로, 열리면 그 위치로 부드럽게 이동한다.
  useEffect(() => {
    if (guidePath && tab === "ways") {
      guidePanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [guidePath, tab]);
  // 조건 초안은 App이 들고 있어 탭을 다녀와도 사라지지 않는다.
  const [condDraft, setCondDraft] = useState<{
    conditions: Conditions;
    prefs: SearchPrefs;
    touched?: ExampleField[];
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
  const stageGroupOf = (c: Candidate): Exclude<ListFilter, "all"> => {
    const stage = journeyOf(c.id).stage;
    if (stage === "given-up") return "given-up";
    if (stage === "contract-review" || stage === "contract-done") return "contract";
    if (stage === "visit-planned" || stage === "visit-done") return "visit";
    return "review"; // 저장됨·검토중
  };
  const prefsCandidates = visibleCandidates.filter(
    (c) => showOutsideFilter || matchOf(c).matches,
  );
  const listCandidates = prefsCandidates.filter(
    (c) => listFilter === "all" || stageGroupOf(c) === listFilter,
  );
  const stageCounts = LIST_FILTERS.map((f) => ({
    ...f,
    count:
      f.id === "all"
        ? prefsCandidates.length
        : prefsCandidates.filter((c) => stageGroupOf(c) === f.id).length,
  }));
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
      JSON.stringify({ conditions, conditionsSource, exampleFields, chips, customCandidates }),
    );
  }, [conditions, conditionsSource, exampleFields, chips, customCandidates, flowOpen, flowRedo]);

  // 로그인·동기화. 게스트면 localStorage만으로 동작한다.
  const auth = useAuthSync({
    buildPayload: (): UserStatePayload => ({
      v: 1,
      conditions,
      conditionsSource,
      exampleFields,
      chips,
      customCandidates,
      marks,
      extra: collectExtra(),
    }),
    applyPayload: (payload) => {
      // 동기화 payload가 왔다는 이유만으로 3문항을 닫지 않는다. 다른
      // 기기에서 지역을 골랐거나 자기 숫자가 함께 왔을 때만 닫는다.
      // 구버전 payload에는 source가 없어 값으로 추론한다(예시값과 같으면 예시).
      const payloadSource =
        payload.conditionsSource ?? inferSource(payload.conditions);
      setExampleFields(parseExampleFields(payload.exampleFields, payloadSource));
      setChips(payload.chips);
      setCustomCandidates(payload.customCandidates);
      setMarks(payload.marks);
      safeSetItem("home-guide:marks", JSON.stringify(payload.marks));
      applyExtra(payload.extra);
      const payloadFit = loadFitInput();
      setFitInput(payloadFit);
      setConditions(adoptRegistered(payload.conditions, payloadFit));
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
      exampleFields,
      chips,
      customCandidates,
      marks,
      seedTrades,
      candidateCoords,
      journeyVersion,
      fitInput,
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
  const stations = useStations(
    Boolean(fitInput.workMine || fitInput.workSpouse) ||
      tab === "me" ||
      expandedId !== null,
  );
  const fitArgs = {
    conditions,
    ceilingMan: ceiling,
    regionLabel: districtLabel(prefs.districts, prefs.sido ?? "seoul"),
    candidateKind: focusKind,
    candidates: focusCandidates,
    compareCandidates: activeCandidates,
    fit: fitInput,
    stations,
    contractCandidateName: activeCandidates.find(
      (c) => journeyOf(c.id).stage === "contract-review",
    )?.name,
  };
  const guide = guideFit(fitArgs);
  const compare = regionCompare(fitArgs);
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

  // 라우팅: 탭·상세·카드 시트를 hash에 반영한다. 뒤로가기/새로고침/딥링크가 동작한다.
  const navigate = (
    nextTab: Tab,
    candidateId: string | null = null,
    opts?: {
      findView?: FindView;
      waysPath?: GuidePath | null;
      cardId?: string | null;
      cardPath?: CardRoutePath | null;
      meSheet?: MeSheet | null;
      meField?: string | null;
      candidateField?: "areaSqm" | null;
    },
  ) => {
    if (nextTab !== tab && !opts?.cardId) window.scrollTo({ top: 0 });
    // 카드로 가는 이동이 아니면 카드 아래 살려 둔 상세는 버린다
    // (다른 화면으로 확정 이동한 뒤 옛 상세가 되살아나지 않게).
    if (!opts?.cardId) setCardReturnCandidate(null);
    if (opts?.findView === "deck" && findView !== "deck") {
      deckEnteredInAppRef.current = true;
    }
    setNewsOpen(false);
    setReceipt(null);
    receiptEnteredInAppRef.current = false;
    setTab(nextTab);
    setExpandedId(candidateId);
    if (opts?.findView) setFindView(opts.findView);
    if (opts && "waysPath" in opts) setGuidePath(opts.waysPath ?? null);
    setCardId(opts?.cardId ?? null);
    setCardPath(opts?.cardPath ?? null);
    // 시트는 한 장만: 다른 화면으로 가면 내 정보 시트·필드 주소는 비운다.
    setMeSheet(opts?.meSheet ?? null);
    setMeField(opts?.meField ?? null);
    setCandidateField(opts?.candidateField ?? null);
    const hash = routeHash(nextTab, candidateId, {
      findView: opts?.findView ?? findView,
      waysPath: opts && "waysPath" in opts ? opts.waysPath : guidePath,
      cardId: opts?.cardId ?? null,
      cardPath: opts?.cardPath ?? null,
      meSheet: opts?.meSheet ?? null,
      meField: opts?.meField ?? null,
      candidateField: opts?.candidateField ?? null,
    });
    if (window.location.hash !== hash) window.location.hash = hash;
  };
  /**
   * 입력칸 주소로 이동 (정보 연결층 ④). '?'·'해결' 칩은 input ID만 넘기고
   * 시트·필드는 ontology/inputs.ts 표가 정한다. 후보 속성이면 그 후보
   * 상세 주소로 간다. 대상을 모르면 내 정보 탭으로만 간다.
   */
  const goToInput = (inputId: string | undefined, candidateId?: string | null) => {
    const target = inputId ? inputTarget(inputId) : null;
    if (target?.kind === "me") {
      navigate("me", null, { meSheet: target.sheet, meField: target.field });
    } else if (target?.kind === "candidate" && candidateId) {
      navigate("find", candidateId, { candidateField: target.field });
    } else {
      navigate("me");
    }
  };
  /** 상황 축 '?' 칩: 축이 가리키는 필드로 바로 간다. */
  const onFitAxisAction = (axis: FitAxis) => goToInput(axis.actionInput);
  const openCandidate = (id: string) => navigate("find", id);
  const closeCandidate = () => {
    setExpandedId(null);
    setCandidateField(null);
    // 닫기는 히스토리를 쌓지 않는다(뒤로가기가 상세를 다시 열지 않게).
    window.history.replaceState(
      null,
      "",
      routeHash(tab, null, { findView, waysPath: guidePath }),
    );
  };
  /** 내 정보 시트 닫기: 후보 상세·카드 시트처럼 히스토리를 쌓지 않는다.
   *  navigate로 닫으면 주소가 새로 쌓여 뒤로가기가 시트를 다시 연다. */
  const closeMeSheet = () => {
    setMeSheet(null);
    setMeField(null);
    window.history.replaceState(null, "", routeHash("me"));
  };
  /**
   * 어느 화면에서나 부르는 카드 열기 (정보 연결층 ②).
   * 주소는 #/ways/<경로>/<카드 id>. 경로 맥락이 없으면 all을 쓴다.
   * 부른 화면 주소를 스택에 쌓아 시트 뒤로가기 한 번으로 돌아간다(깊이 2:
   * 후보 상세 → 카드 → '← 상세로'). 상세에서 열면 상세 시트는 카드
   * 아래 비활성으로 남아 접힘·스크롤이 보존된다.
   */
  const openCard = (id: string, opts?: OpenCardOptions) => {
    const path: CardRoutePath = opts?.path ?? guidePath ?? "all";
    const label = opts?.backLabel ?? "뒤로";
    cardBackStackRef.current = [
      ...cardBackStackRef.current,
      { hash: window.location.hash || routeHash(tab, expandedId, { findView, waysPath: guidePath }), label },
    ];
    // 상세에서 연 카드면 상세를 살려 둔다. 카드끼리 건너갈 때는
    // expandedId가 비어 있어 처음 상세가 그대로 유지된다.
    if (expandedId) setCardReturnCandidate(expandedId);
    setCardBackLabel(label);
    setCardNotice(null);
    navigate("ways", null, {
      waysPath: path === "all" ? null : path,
      cardId: id,
      cardPath: path,
    });
  };
  /**
   * 카드에서 스택 주소로 복귀: 히스토리를 쌓지 않는다.
   * location.hash 대입으로 돌아가면 카드 주소가 스택에 남아
   * 브라우저 뒤로가기가 카드를 다시 연다. replaceState로 현재
   * 카드 항목을 복귀 주소로 바꾸고 화면 상태는 직접 적용한다
   * (replaceState는 hashchange를 일으키지 않는다).
   */
  const returnFromCard = (hash: string) => {
    const route = parseRoute(hash);
    const canonical = routeHash(route.tab, route.candidateId, route);
    // 살려 둔 상세로 돌아갈 때는 전용면적 착지 스크롤을 다시
    // 일으키지 않는다(보던 스크롤 위치가 우선이다).
    const returningToKeptDetail =
      route.candidateId !== null &&
      route.candidateId === cardReturnCandidateRef.current;
    if (!route.cardId && route.tab !== tab && !returningToKeptDetail) {
      window.scrollTo({ top: 0 });
    }
    setTab(route.tab);
    setFindView((prev) => (route.candidateId ? prev : route.findView));
    setGuidePath(route.waysPath);
    setExpandedId(route.candidateId);
    setCardId(route.cardId);
    setCardPath(route.cardPath);
    setMeSheet(route.meSheet);
    setMeField(route.meField);
    setCandidateField(returningToKeptDetail ? null : route.candidateField);
    if (!route.cardId) setCardReturnCandidate(null);
    window.history.replaceState(null, "", canonical);
  };
  /**
   * 카드 시트 닫기(✕·Esc·배경): 카드를 처음 연 화면으로 돌아간다.
   * 후보 상세·홈에서 연 카드는 방법 탭에 남지 않고 그 화면으로 복귀하고,
   * 이어서 칩으로 카드끼리 건너간 경우에도 처음 화면까지 한 번에 닫힌다.
   * 닫기는 히스토리를 쌓지 않아 뒤로가기가 카드·시트를 다시 열지 않는다.
   * 딥링크로 바로 연 카드처럼 돌아갈 화면이 없으면 주소의 경로 화면으로
   * 간다(히스토리는 쌓지 않음).
   */
  const closeCard = () => {
    const origin = cardBackStackRef.current.find(
      (entry) => !parseRoute(entry.hash).cardId,
    );
    cardBackStackRef.current = [];
    setCardBackLabel("방법으로");
    if (origin) {
      returnFromCard(origin.hash);
      return;
    }
    setCardReturnCandidate(null);
    setCardId(null);
    setCardPath(null);
    // 청약 카드 딥링크를 닫으면 대시보드가 있는 청약 탭으로 간다
    // (#/ways/cheongyak은 이제 그쪽으로 리다이렉트되는 옛 주소다).
    if (cardPath === "cheongyak") setTab("cheongyak");
    window.history.replaceState(
      null,
      "",
      cardPath === "cheongyak"
        ? routeHash("cheongyak")
        : routeHash("ways", null, {
            waysPath: cardPath && cardPath !== "all" ? cardPath : null,
          }),
    );
  };
  /** 시트 안 뒤로가기: openCard를 부른 화면으로 한 칸 돌아간다(히스토리 안 쌓음). */
  const backFromCard = () => {
    const stack = cardBackStackRef.current;
    const prev = stack[stack.length - 1];
    if (!prev) {
      closeCard();
      return;
    }
    cardBackStackRef.current = stack.slice(0, -1);
    const next = cardBackStackRef.current[cardBackStackRef.current.length - 1];
    setCardBackLabel(next?.label ?? "방법으로");
    returnFromCard(prev.hash);
  };
  /** 없는 카드 id: 경로 화면으로 돌아가며 안내한다. */
  const unknownCard = (id: string) => {
    void id;
    cardBackStackRef.current = [];
    setCardReturnCandidate(null);
    setCardNotice(
      cardPath === "cheongyak"
        ? "링크의 카드를 찾을 수 없습니다. 청약 탭으로 돌아왔습니다."
        : "링크의 카드를 찾을 수 없습니다. 방법 화면으로 돌아왔습니다.",
    );
    setCardId(null);
    setCardPath(null);
    if (cardPath === "cheongyak") setTab("cheongyak");
    window.history.replaceState(
      null,
      "",
      cardPath === "cheongyak"
        ? routeHash("cheongyak")
        : routeHash("ways", null, {
            waysPath: cardPath && cardPath !== "all" ? cardPath : null,
          }),
    );
  };
  // 탭 전환 시 상단부터: 브라우저 스크롤 복원이 이전 위치를 되살리지
  // 않게 manual로 두고, 탭이 실제로 바뀐 뒤 렌더 후 상단으로 보낸다.
  useEffect(() => {
    if ("scrollRestoration" in window.history) {
      window.history.scrollRestoration = "manual";
    }
  }, []);
  const prevTabRef = useRef(tab);
  useEffect(() => {
    if (prevTabRef.current !== tab) {
      prevTabRef.current = tab;
      if (!cardId && !expandedId) {
        requestAnimationFrame(() => window.scrollTo({ top: 0 }));
      }
    }
  }, [tab, cardId, expandedId]);
  useEffect(() => {
    const applyRoute = () => {
      // 받은 링크를 앱을 켜 둔 창에서 열면 main.tsx가 읽기 전용 화면으로 바꾼다.
      if (isTogetherHash(window.location.hash)) return;
      // 주소가 바뀌면(뒤로가기 포함) 주소에 없는 로컬 시트는 닫는다.
      // 검색 조건 시트를 연 채 뒤로가기하면 시트만 남던 문제 방지.
      setShowFind(false);
      setFilterSheet(false);
      setSortSheet(false);
      setCompareSheet(false);
      setSettingsOpen(false);
      setMeToolSheet(null);
      const route = parseRoute(window.location.hash);
      // 카드 아래 살려 둔 상세 처리: 브라우저 뒤로가기로 상세 주소에
      // 닿으면 그 상세를 그대로 활성화하고(접힘·스크롤 유지), 앞으로
      // 가기로 카드에 다시 닿으면 지금 상세를 살려 둔다.
      const returningToKeptDetail =
        !route.cardId &&
        route.candidateId !== null &&
        route.candidateId === cardReturnCandidateRef.current;
      if (route.cardId) {
        if (expandedIdRef.current) {
          setCardReturnCandidate(expandedIdRef.current);
        }
      } else if (cardReturnCandidateRef.current) {
        setCardReturnCandidate(null);
      }
      setTab((prev) => {
        if (prev !== route.tab && !route.cardId && !returningToKeptDetail) {
          window.scrollTo({ top: 0 });
        }
        return route.tab;
      });
      // 상세 주소(#/find/<id>)는 목록/지도 중 어디서 열었는지 담지 않으므로 지금 보기를 유지한다.
      setFindView((prev) => (route.candidateId ? prev : route.findView));
      setGuidePath(route.waysPath);
      setExpandedId(route.candidateId);
      setCardId(route.cardId);
      setCardPath(route.cardPath);
      setMeSheet(route.meSheet);
      setMeField(route.meField);
      // 살려 둔 상세 복귀 때는 전용면적 착지 스크롤을 다시 일으키지 않는다.
      setCandidateField(returningToKeptDetail ? null : route.candidateField);
      // 영수증 주소면 시트를 열고(상세에서 연 경우 이름·면적은 유지),
      // 아니면 닫는다(뒤로가기로 상세·홈에 돌아오는 흐름).
      if (route.receipt) {
        setReceipt((prev) =>
          prev ?? { priceMan: route.receiptPriceMan, label: null },
        );
      } else {
        setReceipt(null);
      }
      // 브라우저 뒤로가기로 스택 맨 위 주소에 닿으면 그 항목은 소비된 것이다.
      const stack = cardBackStackRef.current;
      if (stack.length > 0 && stack[stack.length - 1].hash === window.location.hash) {
        cardBackStackRef.current = stack.slice(0, -1);
        const next = cardBackStackRef.current[cardBackStackRef.current.length - 1];
        setCardBackLabel(next?.label ?? "방법으로");
      }
      // 옛 주소로 들어왔으면 새 주소로 바꿔 둔다(히스토리는 쌓지 않음).
      const canonical = routeHash(route.tab, route.candidateId, route);
      if (window.location.hash && window.location.hash !== canonical) {
        window.history.replaceState(null, "", canonical);
      }
    };
    applyRoute();
    window.addEventListener("hashchange", applyRoute);
    return () => window.removeEventListener("hashchange", applyRoute);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const detailCandidate = candidates.find((c) => c.id === expandedId) ?? null;
  // 카드가 떠 있는 동안에는 살려 둔 상세가 시트에 남는다(비활성).
  const sheetCandidate =
    detailCandidate ??
    candidates.find((c) => c.id === cardReturnCandidateId) ??
    null;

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
    applySettings({ ...resolveConditions(conditions), ...patch }, prefs, "시뮬레이터 조건", Object.keys(patch));
  };

  /* ---------- 조건 적용: 초안 → 적용 → 무엇이 달라졌는지 ---------- */
  const settingKey = (c: Conditions, p: SearchPrefs) =>
    JSON.stringify({ c: resolveConditions(c), p });
  const currentSettingKey = settingKey(conditions, prefs);
  const settingSummary = (p: SearchPrefs) =>
    [
      districtLabel(p.districts, p.sido ?? "seoul"),
      (p.budgetMinMan ?? 0) > 0 && p.budgetMan > 0
        ? `예산 ${formatMan(p.budgetMinMan)} ~ ${formatMan(p.budgetMan)}`
        : (p.budgetMinMan ?? 0) > 0
          ? `예산 ${formatMan(p.budgetMinMan)} 이상`
          : p.budgetMan > 0
            ? `${formatMan(p.budgetMan)} 이하`
            : "예산 무관",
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
    touched: readonly string[] = [],
  ) {
    const before = statsFor(conditions, prefs);
    const after = statsFor(nextConditions, nextPrefs);
    updateConditions(nextConditions, touched);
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

  const discoverRunRef = useRef(0);
  const runDiscover = async (
    forPrefs: SearchPrefs = prefs,
    forConditions: Conditions = conditions,
  ) => {
    // 지역 미선택([])은 선택 시도 전역 조회다. 서버가 기간·동시성을 제한·캐시해 조회한다.
    const key = settingKey(forConditions, forPrefs);
    const run = ++discoverRunRef.current;
    setDiscover({ status: "loading", forKey: key });
    try {
      const result = await fetchDiscover(forPrefs, forConditions);
      // 조건을 바꿔 새 조회를 시작했으면 옛 응답이 재료를 덮지 않게 버린다.
      if (discoverRunRef.current !== run) return;
      setDiscover({ status: "done", result, forKey: key });
    } catch (err) {
      if (discoverRunRef.current !== run) return;
      setDiscover({
        status: "error",
        error: err instanceof Error ? err.message : "단지 제안을 불러오지 못했습니다.",
        forKey: key,
      });
    }
  };
  // 제안 결과는 누른 버튼보다 위에 생긴다. 직접 눌러 받았을 때만 결과로
  // 화면을 옮겨, 아무 일도 없는 것처럼 보이지 않게 한다.
  const discoverTopRef = useRef<HTMLDivElement | null>(null);
  const discoverAskedRef = useRef(false);
  const askDiscover = () => {
    discoverAskedRef.current = true;
    setShowDiscover(true);
    void runDiscover();
  };
  useEffect(() => {
    if (discover.status !== "done" || !discoverAskedRef.current) return;
    discoverAskedRef.current = false;
    requestAnimationFrame(() => {
      discoverTopRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }, [discover.status, discover.result]);
  /** 검색 조건 적용: 목록·지도·실거래 제안이 같이 바뀐다. */
  const applyFindPrefs = (next: SearchPrefs) => {
    setPrefsWithPremise(next);
    setFilterSheet(false);
    if (discover.status === "done" || discover.status === "error") {
      // 지역 전제까지 반영한 새 조건으로 조회해야 결과가 곧바로
      // stale로 판정돼 같은 조회를 두 번 하지 않는다.
      void runDiscover(
        next,
        conditionsForRegionSelection(conditions, next.sido ?? "seoul", next.districts),
      );
    }
  };
  const discoverStale =
    discover.status !== "idle" && discover.forKey !== currentSettingKey;
  const existingSuggestionKeys = new Set(
    candidates.map((c) => {
      // 제안에서 담은 집은 id에 키가 있다. 주소를 띄어쓰기로 자르면
      // "성남 분당구 정자동"처럼 두 단어인 지역에서 어긋난다.
      if (isDiscoverCandidateId(c.id)) return c.id.replace(/^custom-discover-/, "");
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
      // 1초 간격은 geocodeAddress가 지킨다. 답이 없으면 스스로 묻기를 쉰다.
      const ask = (query: string) =>
        geocodeAddress(query, { addressOnly: true, auto: true }).catch(() => null);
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
        // 동네 위치표에 있으면 묻지 않는다. 서비스가 답이 없어도 바로 찍힌다.
        const center = await dongCenter(list[0]!.dongQuery);
        if (cancelled) return;
        let dongCoord: CachedCoord | null = center
          ? { ...center, precision: "dong" }
          : usable(cache[dongKey])
            ? cache[dongKey]
            : null;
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
            reason: "단지·동 좌표 미확인",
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

  /**
   * 제안 후보 담기. id가 결정적이라 같은 단지를 두 번 담으면 중복이
   * 되므로, 이미 있으면 새로 넣지 않고 기존 후보를 연다.
   */
  const addDiscoverCandidate = (candidate: Candidate) => {
    keepSuggestion(candidate);
    openCandidate(candidate.id);
  };
  /** 제안을 담은 집에 넣기만 한다. 한 장씩은 보던 화면에 그대로 남는다. */
  const keepSuggestion = (candidate: Candidate) => {
    setCustomCandidates((prev) =>
      prev.some((c) => c.id === candidate.id) ? prev : [...prev, candidate],
    );
    // 위치는 담은 뒤에 찾는다. 못 찾으면 지도를 열 때 다시 찾는다.
    if (!candidate.lat || !candidate.lng) {
      void lookUpHome(candidate).then((found) => {
        if (found) updateCandidateCoords(candidate.id, found.lat, found.lng, found.precision);
      });
    }
  };

  const removeCandidate = (id: string) => {
    setCustomCandidates((prev) => prev.filter((c) => c.id !== id));
    safeRemoveItem(`home-guide:journey:${id}`);
    const next = { ...marks };
    delete next[id];
    safeSetItem("home-guide:marks", JSON.stringify(next));
    setMarks(next);
    if (expandedId === id) closeCandidate();
  };
  const deleteCandidate = (candidate: Candidate): boolean => {
    if (!window.confirm(`${candidate.name} 후보를 삭제할까요?`)) return false;
    removeCandidate(candidate.id);
    return true;
  };

  const isSaved = (candidate: Candidate) =>
    isSavedHome(candidate.id, marks[candidate.id]);

  /** 책갈피 한 번. 담은 집이 지워졌으면 true(열린 상세를 닫아야 한다). */
  const toggleSaved = (candidate: Candidate): boolean => {
    const { id, name } = candidate;
    const saved = isSaved(candidate);
    if (saved && !isExampleCandidateId(id)) {
      if (!window.confirm(`${name}${objectParticle(name)} 담은 집에서 뺄까요? 적어 둔 내용도 같이 지워져요.`))
        return false;
      removeCandidate(id);
      return true;
    }
    setCandidateMark(id, saved || !isExampleCandidateId(id) ? null : "saved");
    setMarks(loadMarks());
    return false;
  };
  const renderCandidateCard = (
    candidate: Candidate,
    ev: ReturnType<typeof evaluateCandidate>,
    variantSelector?: React.ReactNode,
  ) => (
    <CandidateCard
      key={candidate.id}
      candidate={candidate}
      requiredCashMan={ev.requiredCashMan}
      shortfallMan={ev.shortfallMan}
      verdict={ev.verdict}
      ceilingMan={ceiling}
      matchFailures={showOutsideFilter ? matchOf(candidate).failures : undefined}
      onOpen={() => openCandidate(candidate.id)}
      saved={isSaved(candidate)}
      onToggleSaved={() => toggleSaved(candidate)}
      variantSelector={variantSelector}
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
      <div className="card-list candidate-card-list">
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
  // 담은 후보 = 직접 담은 내 후보(예시 제외, 제외 표시 제외). 탭 숫자·빈 상태 기준.
  const myCandidateCount = visibleCandidates.filter((c) =>
    c.id.startsWith("custom-"),
  ).length;
  // 담은 집 = 직접 담은 후보 + 북마크(담기)한 예시 후보. 저장·담기·
  // 덱 남기기가 하나의 개념으로 보이게 같은 개수를 쓴다.
  // 북마크를 눌러 담은 예시 후보. 지도에서도 담은 집으로 센다.
  const keptExampleIds = new Set(
    visibleCandidates
      .filter((c) => isExampleCandidateId(c.id) && marks[c.id] === "saved")
      .map((c) => c.id),
  );
  const savedExampleCount = visibleCandidates.filter(
    (c) => isExampleCandidateId(c.id) && marks[c.id] === "saved",
  ).length;
  const keptCount = myCandidateCount + savedExampleCount;
  // 둘이 같이 보기로 보낼 집: 담은 집 중 만료·끝난 집을 뺀 것. 목록 거르기는 따르지 않는다.
  const togetherEntries = evaluated.filter(
    (e) =>
      e.candidate.id.startsWith("custom-") || marks[e.candidate.id] === "saved",
  );
  const exampleEntries: CandidateEntry[] = [
    ...exampleList,
    ...listExpired.map((candidate) => ({
      candidate,
      eval: evaluateCandidate(candidate.priceMan, conditions, {
          exclusiveAreaSqm: candidate.areaSqm,
        }),
    })),
  ];
  // 담은 집 목록: 직접 담은 후보 + 담기(북마크)한 예시 후보.
  // 예시 목록에서는 담은 집을 빼서 같은 집이 두 번 나오지 않게 한다.
  const keptEntries: CandidateEntry[] = [
    ...myList,
    ...exampleEntries.filter((e) => marks[e.candidate.id] === "saved"),
  ];
  const keptGroupCount = groupCandidateEntries(keptEntries).length;
  const keptVerdict = keptVerdictText(keptEntries.map((e) => e.eval.verdict));
  const remainingExampleEntries = exampleEntries.filter(
    (e) => marks[e.candidate.id] !== "saved",
  );
  const remainingExampleGroupCount =
    groupCandidateEntries(remainingExampleEntries).length;

  // 예시는 관악구 집뿐이라 다른 지역에서는 0곳이 된다. 그때는 제목도 버튼도 내지 않는다.
  const hasExamples = remainingExampleGroupCount > 0;
  const examplesSection = showExamples && hasExamples ? (
    <>
      <h2 className="section-title">
        예시 후보 {remainingExampleGroupCount}곳
        {savedExampleCount > 0
          ? ` (담은 집 ${savedExampleCount}곳은 위에 있어요)`
          : ""}
        {listExpired.some(
          (c) => isExampleCandidateId(c.id) && marks[c.id] !== "saved",
        )
          ? ` (만료 ${listExpired.filter((c) => isExampleCandidateId(c.id) && marks[c.id] !== "saved").length}곳 포함 · 홈 결론에서는 만료를 빼요)`
          : ""}
      </h2>
      {exampleExcludedByRegion && (
        <p className="section-note" role="status">
          예시 후보는 서울 관악구 기준이라 지금 지역(
          {districtLabel(prefs.districts, prefs.sido ?? "seoul")}) 홈
          결론 제외 · 목록 참고용
        </p>
      )}
      {renderCandidateGroups(remainingExampleEntries)}
    </>
  ) : null;

  /** 집 찾기 첫 화면 안내: 무엇에 맞춰 골랐는지. 직접 정한 예산이 있으면 그 값. */
  const findIntroText = `${
    prefs.budgetMan > 0
      ? `찾기 예산 ${formatMan(prefs.budgetMan)}에 맞춰 골라요.`
      : ceiling > 0
        ? `살 수 있는 상한 ${formatMan(ceiling)}과 저축 계획에 맞춰 골라요.`
        : "넣어 둔 현금과 소득에 맞춰 골라요."
  } 마음에 드는 집은 북마크를 눌러 담을 수 있어요.`;
  const discoverPanel = discover.result ? (
    <div ref={discoverTopRef} className="discover-anchor">
      <DiscoverPanel
        result={discover.result}
        conditions={conditions}
        prefs={prefs}
        existingKeys={existingSuggestionKeys}
        coordStates={suggestionCoords}
        onShowOnMap={(groupKey) => {
          setFocusSuggestionKey(groupKey);
          navigate("find", null, { findView: "map" });
        }}
        onAdd={addDiscoverCandidate}
      />
    </div>
  ) : null;
  const keptRow = (
    <div className="dashed-row">
      <span>담은 집 {keptCount}</span>
      <span className="dashed-row-actions">
        <button
          type="button"
          className="text-btn"
          onClick={() => setShowFind(true)}
        >
          + 직접 추가
        </button>
        {hasExamples && (
          <>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              className="text-btn"
              aria-expanded={showExamples}
              onClick={() => setShowExamples((v) => !v)}
            >
              {showExamples
                ? "예시 접기"
                : `예시 집 ${remainingExampleGroupCount}곳 ›`}
            </button>
          </>
        )}
      </span>
    </div>
  );

  /* ---------- 한 장씩 덱 재료 ----------
   * 직접 추가한 후보(조건 통과)가 있으면 내 후보만 본다. 없으면 조건에
   * 맞는 실거래 단지 제안(Discover, 닿는 범위 그룹 대표 면적형)을 자동
   * 조회해 채운다 — 빈 화면으로 두지 않는다. 제안이 없거나 조회가
   * 실패했을 때만 예시 후보로 폴백하고, 그 사실을 화면에 밝힌다.
   * 제안에서 담은 집은 덱을 "내 후보"로 바꾸지 않는다. 바꾸면 하나 담는
   * 순간 남은 제안이 사라진다. 이미 고른 카드로 제자리에 두고 이어서 본다. */
  const deckOwnPool = myList.some((e) => !isDiscoverCandidateId(e.candidate.id));
  const deckKept = deckOwnPool ? undefined : togetherEntries;
  const discoverDeckGroupsAll = (discoverGrouping?.groups ?? []).filter(
    (group) =>
      !group.variants.some((v) => existingSuggestionKeys.has(suggestionKey(v))),
  );
  // 덱 기본 거르기: 목록과 같은 공유 함수로 40㎡ 미만·유형 미확인
  // 그룹을 빼고, 대표는 40㎡ 이상 변형 중 부족액 최소로 고른다.
  // (전에는 이 거르기가 덱 재료에 없어 15㎡ 소형이 맨 앞에 왔다.)
  const deckGroupHidden = (
    group: (typeof discoverDeckGroupsAll)[number],
  ) =>
    !deckIncludeSmall &&
    discoverGrouping !== null &&
    defaultSuggestionFilter(group, {
      minAreaOn: true,
      knownTypeOn: true,
      byShortfall: discoverGrouping.byShortfall,
      representativeMode: "atLeast",
    });
  const deckHiddenSmallCount = discoverDeckGroupsAll.filter(deckGroupHidden).length;
  const discoverDeckGroups = discoverDeckGroupsAll.filter(
    (group) => !deckGroupHidden(group),
  );
  const deckRepresentative = (
    group: (typeof discoverDeckGroupsAll)[number],
  ) =>
    deckIncludeSmall || !discoverGrouping
      ? discoverGrouping!.representativeOf(group)
      : (representativeAtLeast(
          group,
          DISCOVER_MIN_AREA_SQM,
          discoverGrouping.byShortfall,
        ) ?? discoverGrouping.representativeOf(group));
  const discoverDeckEntries = (discoverGrouping?.groups ?? []).flatMap((group) => {
    const keptIds = new Set(group.variants.map(suggestionCandidateId));
    const keptEntry = deckKept?.find((e) => keptIds.has(e.candidate.id));
    if (keptEntry) return [keptEntry];
    if (!discoverDeckGroups.includes(group)) return [];
    // 이미 찾아 둔 위치가 있으면 같이 담아 지도에 바로 보이게 한다.
    const coord = suggestionCoords[group.key];
    const candidate = suggestionToCandidate(
      deckRepresentative(group),
      coord?.status === "located" ? coord : null,
    );
    return [
      {
        candidate,
        eval: evaluateCandidate(candidate.priceMan, conditions, {
          exclusiveAreaSqm: candidate.areaSqm,
        }),
      },
    ];
  });
  const deckNeedsDiscover =
    tab === "find" && findView === "deck" && customLoaded && !deckOwnPool;
  const deckDiscoverPending =
    tab === "find" &&
    findView === "deck" &&
    !deckOwnPool &&
    (!customLoaded ||
      discover.status === "idle" ||
      discover.status === "loading" ||
      discoverStale);
  const deckDiscoverFailed =
    !deckOwnPool && discover.status === "error" && !discoverStale;
  // 거른 뒤 0곳이어도 소형 제안은 있는 경우: 예시 후보로 폴백하지
  // 않고 "소형까지 포함해서 보기"를 고를 수 있는 빈 화면을 낸다.
  const deckSmallOnlyEmpty =
    !deckOwnPool &&
    discover.status === "done" &&
    !discoverStale &&
    discoverDeckEntries.length === 0 &&
    deckHiddenSmallCount > 0;
  const deckDiscoverEmpty =
    !deckOwnPool &&
    discover.status === "done" &&
    !discoverStale &&
    discoverDeckEntries.length === 0 &&
    !deckSmallOnlyEmpty;
  const deckFromDiscover =
    !deckOwnPool &&
    (discoverDeckEntries.length > 0 || deckSmallOnlyEmpty) &&
    !discoverStale;
  // 이미 담은 집이 있는 사람에게는 제안이 없어도 예시를 내지 않는다.
  const deckUsesExamples =
    !deckFromDiscover && !deckDiscoverPending && myCandidateCount === 0;
  const deckEntries = deckOwnPool
    ? myList
    : deckFromDiscover
      ? discoverDeckEntries
      : deckUsesExamples
        ? exampleList
        : [];
  const deckPoolLabel = deckOwnPool
    ? "내 후보"
    : deckUsesExamples
      ? "예시 후보"
      : "실거래 제안";
  const deckFarCount = discoverGrouping?.farGroups.length ?? 0;
  // 상단 재료 안내는 한 줄 짧은 형태만 내고(말줄임으로 뺀 개수가
  // 가려지지 않게), 긴 설명은 aria-label로 읽힌다.
  const deckPoolNoteLong = deckFromDiscover
    ? `조건에 맞는 실거래 단지 표시. ※ 실거래 기록입니다. 현재 매물이 있다는 뜻이 아닙니다.${discoverDeckEntries.length <= 3 ? ` 닿는 범위(부족액을 월 저축 ${DISCOVER_SAVING_MONTHS}개월 안에 메울 수 있는 단지)가 ${discoverDeckEntries.length}곳뿐입니다. 소형 포함을 켜거나 목록에서 지역·예산을 넓히면 늘어납니다.` : ""}${deckFarCount > 0 ? ` 예산 밖 ${deckFarCount}곳은 추천에서 제외했습니다.` : ""}${deckHiddenSmallCount > 0 ? ` ${DISCOVER_MIN_AREA_SQM}㎡ 미만·유형 미확인 ${deckHiddenSmallCount}곳은 제외했습니다.` : ""}${deckIncludeSmall ? " 소형 포함 표시 중." : ""}`
    : deckEntries.length > 0 && deckDiscoverFailed
      ? "실거래 제안을 불러오지 못해 예시 후보를 표시합니다."
      : deckEntries.length > 0 && deckDiscoverEmpty
        ? `닿는 범위 실거래 제안이 없어 예시 후보를 표시합니다.${deckFarCount > 0 ? ` 예산 밖 ${deckFarCount}곳은 목록에서 볼 수 있습니다(추천 아님).` : ""}`
        : undefined;
  const deckHiddenParts = [
    deckHiddenSmallCount > 0 ? `소형·미확인 ${deckHiddenSmallCount}곳` : null,
    deckFarCount > 0 ? `예산 밖 ${deckFarCount}곳` : null,
  ].filter(Boolean);
  const deckPoolNote = deckFromDiscover
    ? [
        discoverDeckEntries.length <= 3
          ? `닿는 범위 ${discoverDeckEntries.length}곳뿐`
          : null,
        deckHiddenParts.length > 0 ? `${deckHiddenParts.join(", ")} 뺌` : null,
        deckIncludeSmall ? "소형 포함" : null,
      ]
        .filter(Boolean)
        .join(" · ") || undefined
    : deckEntries.length > 0 && (deckDiscoverFailed || deckDiscoverEmpty)
      ? "제안 없음 · 예시로 봄"
      : undefined;
  const deckEmptyNote = deckDiscoverEmpty
    ? deckFarCount > 0
      ? `닿는 범위 실거래 제안 없음. 예산 밖 ${deckFarCount}곳은 목록 표시(추천 아님). 지역·찾기 예산·저축 계획 조정 필요.`
      : "조건에 맞는 최근 거래 단지 없음. 목록에서 지역·찾기 예산을 넓혀 다시 적용할 수 있어요."
    : undefined;
  const retryDiscover = () => {
    setShowDiscover(true);
    void runDiscover();
  };
  // 목록도 담은 집이 없으면 덱처럼 제안을 스스로 받는다. 첫 화면이 버튼
  // 하나로 비지 않고, 상한을 넘는 예시가 먼저 나오지도 않게 한다.
  const listNeedsDiscover =
    !flowOpen &&
    !newsOpen &&
    tab === "find" &&
    findView === "list" &&
    customLoaded &&
    keptCount === 0;
  const autoDiscover = deckNeedsDiscover || listNeedsDiscover;
  // 덱이 비어 있으면 실거래 제안을 자동으로 받는다. 조건이 바뀌어
  // 제안이 낡으면(stale) 새 조건으로 다시 받아 재료가 교체된다.
  // 실패한 조회는 자동으로 반복하지 않고 다시 시도 버튼에 맡긴다.
  useEffect(() => {
    if (!autoDiscover) return;
    if (discover.status === "loading") return;
    if (!discoverStale && discover.status !== "idle") return;
    setShowDiscover(true);
    void runDiscover();
    // runDiscover는 currentSettingKey가 바뀔 때만 새로 잡으면 된다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoDiscover, discover.status, discoverStale, currentSettingKey]);
  /** 덱 닫기: 앱 안에서 열었으면 뒤로가기, 직접 진입이면 #/find replace. */
  const closeDeck = () => {
    if (deckEnteredInAppRef.current) {
      deckEnteredInAppRef.current = false;
      window.history.back();
      return;
    }
    setFindView("list");
    window.history.replaceState(
      null,
      "",
      routeHash("find", null, { findView: "list" }),
    );
  };

  /**
   * 덱 안 상세 시트 본문: 실거래 제안은 DiscoverDetail, 담은·예시
   * 후보는 기존 CandidateDetail을 그대로 재사용한다. 주소는 바꾸지
   * 않는다(덱 레이어 위 시트, history 칸은 SwipeDeck이 쌓는다).
   */
  const renderDeckDetail = (
    candidateId: string,
    opts: { onClose: () => void; afterHead: React.ReactNode },
  ) => {
    const inKept = deckKept?.some((e) => e.candidate.id === candidateId);
    if (deckFromDiscover && !inKept && discoverGrouping && discover.result) {
      const group = discoverDeckGroups.find(
        (g) => suggestionCandidateId(deckRepresentative(g)) === candidateId,
      );
      if (group) {
        const suggestion = deckRepresentative(group);
        return (
          <DiscoverDetail
            key={suggestionKey(suggestion)}
            suggestion={suggestion}
            variants={group.variants}
            months={discover.result.months}
            conditions={conditions}
            prefs={prefs}
            alreadyAdded={existingSuggestionKeys.has(
              suggestionKey(suggestion),
            )}
            onShowOnMap={
              suggestionCoords[group.key]?.status === "located"
                ? () => {
                    setFocusSuggestionKey(group.key);
                    navigate("find", null, { findView: "map" });
                  }
                : undefined
            }
            onAdd={(picked) => {
              const coord = suggestionCoords[group.key];
              keepSuggestion(
                suggestionToCandidate(
                  picked,
                  coord?.status === "located" ? coord : null,
                ),
              );
              opts.onClose();
            }}
            onClose={opts.onClose}
            afterHead={
              <>
                {opts.afterHead}
                <button
                  type="button"
                  className="receipt-detail-btn"
                  onClick={() =>
                    openReceipt(
                      deckRepresentative(group).latestPriceMan,
                      deckRepresentative(group).name,
                      deckRepresentative(group).areaSqm > 0
                        ? deckRepresentative(group).areaSqm
                        : undefined,
                    )
                  }
                >
                  <span>이 집, 영수증으로 보기</span>
                  <span>{formatMan(deckRepresentative(group).latestPriceMan)} ›</span>
                </button>
              </>
            }
          />
        );
      }
    }
    const candidate = candidates.find((c) => c.id === candidateId);
    if (!candidate) return null;
    return (
      <Suspense fallback={<LazyFallback />}>
        <CandidateDetail
          candidate={candidate}
          conditions={conditions}
          fitInput={fitInput}
          stations={stations}
          recommendedPathId={guide.recommendation.pathId}
          inChosenRegion={candidateInChosenRegion(candidate, prefs)}
          regionLabel={districtLabel(prefs.districts, prefs.sido ?? "seoul")}
          onFitAction={onFitAxisAction}
          onSolveInput={(inputId) => goToInput(inputId, candidate.id)}
          onClose={opts.onClose}
          onMarkChange={() => setMarks(loadMarks())}
          saved={isSaved(candidate)}
          onToggleSaved={() => { if (toggleSaved(candidate)) opts.onClose(); }}
          onDelete={
            candidate.id.startsWith("custom-")
              ? () => {
                  if (deleteCandidate(candidate)) opts.onClose();
                }
              : undefined
          }
          onJourneyChange={() => setJourneyVersion((v) => v + 1)}
          onTradesUpdate={(result) => updateCustomTrades(candidate, result)}
          afterHead={
            <>
              {opts.afterHead}
              <button
                type="button"
                className="receipt-detail-btn"
                onClick={() =>
                  openReceipt(
                    candidate.priceMan,
                    candidate.name,
                    candidate.areaSqm > 0 ? candidate.areaSqm : undefined,
                  )
                }
              >
                <span>이 집, 영수증으로 보기</span>
                <span>{formatMan(candidate.priceMan)} ›</span>
              </button>
            </>
          }
        />
      </Suspense>
    );
  };

  return (
    <OpenCardContext.Provider value={openCard}>
    <div className="app" data-tab={tab}>
      {!flowOpen && (
        <header className="topbar">
          <div className="topbar-inner">
            <h1 className="brand-title">
              <button
                type="button"
                className={logoMotionPlaying ? "logo-home-btn logo-motion" : "logo-home-btn"}
                aria-label="홈으로"
                onClick={() => {
                  setLogoMotionSeq((v) => v + 1);
                  setLogoMotionPlaying(true);
                  navigate("home");
                }}
              >
                <BrandLogo key={logoMotionSeq} height={26} title="" />
              </button>
            </h1>
            <div className="topbar-actions">
              <NewsEntryButton
                hasNewCore={newsFeed.hasNewCore && !newsOpen}
                onOpen={openNews}
              />
              {conditionsSource === "example" && (
                <button
                  type="button"
                  className="example-chip"
                  onClick={() => navigate("me")}
                  aria-label="예시 숫자 적용 중. 내 정보에서 내 숫자로 변경"
                >
                  예시 숫자
                </button>
              )}
              <button
                type="button"
                className="settings-btn"
                aria-label="설정"
                aria-haspopup="dialog"
                onClick={() => setSettingsOpen(true)}
              >
                <Icon name="gear" size={24} />
              </button>
            </div>
          </div>
        </header>
      )}

      {/* 탭바: 모바일은 하단 고정, 데스크톱(1024px+)은 왼쪽 사이드바.
          DOM에서 본문 앞에 둬 키보드 Tab 순서가 사이드바→본문이 된다
          (모바일은 고정 위치라 화면 변화 없음). .sidebar-* 요소는
          데스크톱 전용이라 모바일에서는 desktop.css가 숨긴다. */}
      {!flowOpen && (
        <nav className="tabbar" aria-label="주요 탭">
          <h1 className="sidebar-logo">
            <button
              type="button"
              className={logoMotionPlaying ? "logo-home-btn logo-motion" : "logo-home-btn"}
              aria-label="홈으로"
              onClick={() => {
                setLogoMotionSeq((v) => v + 1);
                setLogoMotionPlaying(true);
                navigate("home");
              }}
            >
              <span className="sidebar-logo-symbol">
                <BrandLogo key={logoMotionSeq} variant="symbol" height={30} title="" />
              </span>
              <span className="sidebar-logo-lockup">
                <BrandLogo key={logoMotionSeq} height={26} title="" />
              </span>
            </button>
          </h1>
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              data-tab-item={t.id}
              className={tab === t.id ? "tab active" : "tab"}
              aria-current={tab === t.id && !newsOpen ? "page" : undefined}
              onClick={() => {
                setTabMotion((prev) => ({ id: t.id, seq: (prev?.seq ?? 0) + 1 }));
                navigate(t.id);
              }}
            >
              <TabIcon
                key={tabMotion?.id === t.id ? `${t.id}-${tabMotion.seq}` : t.id}
                name={t.icon}
                size={28}
                className={
                  tabMotion?.id === t.id ? "tab-icon tab-icon-motion" : "tab-icon"
                }
              />
              <span className="tab-label">
                {t.label}
                {t.id === "find" && keptCount > 0 && (
                  <span className="tab-count">{keptCount}</span>
                )}
              </span>
            </button>
          ))}
          <div className="sidebar-spacer" aria-hidden="true" />
          <button
            type="button"
            className="sidebar-summary"
            onClick={() => navigate("me")}
            aria-label="내 숫자 요약. 눌러서 내 정보로 가기"
          >
            <span className="sidebar-summary-head">
              내 숫자
              {conditionsSource === "example" && (
                <span className="sidebar-example-badge">예시</span>
              )}
            </span>
            <span className="sidebar-summary-row">
              <span>모아둔 현금</span>
              <strong>{formatMan(resolveConditions(conditions).cashMan)}</strong>
            </span>
            <span className="sidebar-summary-row">
              <span>한 해 소득</span>
              <strong>{formatMan(resolveConditions(conditions).incomeMan)}</strong>
            </span>
            <span className="sidebar-summary-row">
              <span>찾는 지역</span>
              <strong>{districtLabel(prefs.districts, prefs.sido ?? "seoul")}</strong>
            </span>
            <span className="sidebar-summary-action">내 숫자로 바꾸기 ›</span>
          </button>
          <button
            type="button"
            className="settings-btn sidebar-settings"
            aria-label="설정"
            aria-haspopup="dialog"
            onClick={() => setSettingsOpen(true)}
          >
            <Icon name="gear" size={24} />
            <span className="sidebar-settings-label">설정</span>
          </button>
        </nav>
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
                navigate("find", null, { findView: "list" });
              }}
            >
              바뀐 후보 보기
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setAppliedNotice(null);
                setShowDiscover(true);
                navigate("find", null, { findView: "list" });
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

      {cardNotice && (
        <div className="storage-banner" role="status">
          <p>{cardNotice}</p>
          <button type="button" className="chip-btn" onClick={() => setCardNotice(null)}>
            닫기
          </button>
        </div>
      )}

      {expandedId && !detailCandidate && customLoaded && (
        <div className="storage-banner" role="status">
          <p>
            링크의 후보를 이 기기에서 찾을 수 없습니다. 직접 추가한 후보는 추가한
            기기·계정에만 있습니다.
          </p>
          <button type="button" className="chip-btn" onClick={closeCandidate}>
            닫기
          </button>
        </div>
      )}

      <main className={flowOpen ? "main flow-main" : tab === "find" && findView === "map" ? "main map-main" : "main"}>
        {!flowOpen && (
          <div className="page-head">
            <div className="page-head-text">
              <h1>{newsOpen ? "부동산 소식" : PAGE_HEADS[tab].title}</h1>
              <p>
                {newsOpen
                  ? "오늘 마감 공고와 핵심 소식을 먼저 봐요."
                  : PAGE_HEADS[tab].desc}
              </p>
            </div>
            <div className="page-head-actions">
              <NewsEntryButton
                hasNewCore={newsFeed.hasNewCore && !newsOpen}
                onOpen={openNews}
              />
              {conditionsSource === "example" && (
                <button
                  type="button"
                  className="example-chip page-head-example"
                  onClick={() => navigate("me")}
                  aria-label="예시 숫자 적용 중. 내 정보에서 내 숫자로 변경"
                >
                  예시 숫자
                </button>
              )}
            </div>
          </div>
        )}
        {flowOpen && (
          <FirstFlow
            key={flowSession}
            initialStep={flowStep}
            initialSituation={resolveConditions(conditions).userType}
            initialPrefs={prefs}
            initialCashMan={resolveConditions(conditions).cashMan}
            initialIncomeMan={resolveConditions(conditions).incomeMan}
            exampleFields={exampleFields}
            isRedo={flowRedo}
            finishLabel={flowLandsOnLink ? "이어서 보기" : undefined}
            onFinish={finishFlow}
            onCancel={() => setFlowOpen(false)}
          />
        )}
        {!flowOpen && newsOpen && (
          <PolicyNewsScreen
            feed={newsFeed}
            userType={resolveConditions(conditions).userType}
            onClose={closeNews}
            onOpenCheongyak={() => navigate("cheongyak")}
          />
        )}
        {!flowOpen && !newsOpen && tab === "home" && (
          <TodayTab
            ceilingRangeLow={diagnosis.ceilingRange.lowMan}
            ceiling={ceiling}
            conditions={conditions}
            conditionsSource={conditionsSource}
            exampleFields={exampleFields}
            affordableCount={affordableCount}
            borderlineCount={borderlineCount}
            ceilingRangeNote={diagnosis.ceilingRange.note}
            bottleneck={diagnosis.bottleneck}
            candidateCount={focusCandidates.length}
            candidateKind={focusKind}
            exampleExcludedByRegion={exampleExcludedByRegion}
            regionLabel={districtLabel(prefs.districts, prefs.sido ?? "seoul")}
            expiredCount={
              // 홈 분모와 같은 종류(예시/내 후보)의 만료만 센다.
              // 목록의 전체 개수와 산술이 맞게 하기 위해서다.
              expiredCandidates.filter((c) =>
                focusKind === "예시 후보"
                  ? isExampleCandidateId(c.id)
                  : !isExampleCandidateId(c.id),
              ).length
            }
            guide={guide}
            compare={compare}
            fitInput={fitInput}
            onSeeCandidates={() => navigate("find", null, { findView: "list" })}
            onSeeBasis={() => guide.basis && openCandidate(guide.basis.candidateId)}
            onGoJeonse={() => navigate("find", null, { findView: "jeonse" })}
            onGoJeonseCalc={() => {
              navigate("ways", null, { waysPath: "jeonse" });
              window.setTimeout(scrollToJeonseCalc, 450);
            }}
            onOpenJeonseCalc={() => openJeonseCalc()}
            onSeeWays={() => navigate("ways")}
            onEditConditions={() => navigate("me")}
            onFitAction={onFitAxisAction}
            onChangeSituation={() => openFlow(1)}
            onChangeRegion={() => openFlow(2)}
            onOpenReceipt={() => openReceipt()}
            togetherCount={togetherEntries.length}
            onOpenTogether={() => setTogetherOpen(true)}
            onOpenLoan={() => setMeToolSheet("loan")}
            onOpenSimulator={() => setMeToolSheet("simulator")}
            onPath={(path) =>
              path === "cheongyak"
                ? navigate("cheongyak", null, { waysPath: "cheongyak" })
                : navigate("ways", null, { waysPath: path })
            }
            activePath={guidePath}
            candidateStages={visibleCandidates
              .filter((c) => c.id.startsWith("custom-"))
              .map((c) => journeyOf(c.id).stage)}
          />
        )}
        {!flowOpen && !newsOpen && tab === "home" && (
          <NewsHomeCorner feed={newsFeed} onOpen={openNews} />
        )}
        {!flowOpen && !newsOpen && tab === "ways" && (
          <div ref={guidePanelRef}>
            <WaysTab
              conditions={conditions}
              conditionsSource={conditionsSource}
              exampleFields={exampleFields}
              onQualChange={updateShared}
              onQualRestore={restoreShared}
              marriageRegistered={fitInput.marriageRegistered}
              prefs={prefs}
              candidatePricesMan={focusCandidates.map((c) => c.priceMan)}
              activePath={guidePath}
              onPath={(path) =>
                navigate("ways", null, {
                  waysPath: guidePath === path ? null : path,
                })
              }
              onGoFind={() => navigate("find", null, { findView: "list" })}
              onGoJeonse={() => navigate("find", null, { findView: "jeonse" })}
              onGoCheongyak={() =>
                navigate("cheongyak", null, { waysPath: "cheongyak" })
              }
              onGoMe={() => navigate("me", null, { meSheet: "qual" })}
              onGoSavingField={() =>
                navigate("me", null, {
                  meSheet: "money",
                  meField: "monthlySavingMan",
                })
              }
              onOpenFactors={() => setMeToolSheet("factors")}
              guideResetKey={guideResetKey}
            />
          </div>
        )}
        {!flowOpen && !newsOpen && tab === "cheongyak" && (
          <CheongyakTab prefs={prefs} conditions={conditions} />
        )}
        {!flowOpen && !newsOpen && tab === "find" && (
          <div className={`find-head${findView === "map" ? " in-map" : ""}`}>
            <div className="segmented" role="group" aria-label="집 찾기 보기">
              {(
                [
                  ["list", "목록"],
                  ["map", "지도"],
                  ["jeonse", "전세"],
                  ["deck", "한 장씩"],
                ] as [FindView, string][]
              ).map(([view, label]) => (
                <button
                  key={view}
                  type="button"
                  className={findView === view ? "segmented-btn on" : "segmented-btn"}
                  aria-pressed={findView === view}
                  onClick={() => navigate("find", null, { findView: view })}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="find-filter-line">
              <button
                type="button"
                className="filter-btn"
                onClick={() => {
                  setFilterDraft(prefs);
                  setFilterSheet(true);
                }}
              >
                {districtLabel(prefs.districts, prefs.sido ?? "seoul")} ▾
              </button>
              {findView !== "jeonse" && (
                <button type="button" className="filter-btn" onClick={() => setSortSheet(true)}>
                  정렬 ▾
                </button>
              )}
            </div>
          </div>
        )}
        {!flowOpen && !newsOpen && tab === "find" && findView === "map" && (
          <>
            <Suspense fallback={<LazyFallback />}>
              <MapTab
                candidates={mapHomes(listCandidates, keptExampleIds)}
                keptExampleIds={keptExampleIds}
                onToggleSaved={toggleSaved}
                conditions={conditions}
                sido={prefs.sido ?? "seoul"}
                onOpen={openCandidate}
                onLocate={updateCandidateCoords}
                hiddenSavedCount={
                  visibleCandidates.filter(
                    (c) => isKeptHome(c.id, keptExampleIds) && !listCandidates.includes(c),
                  ).length
                }
                regionLabel={districtLabel(prefs.districts, prefs.sido ?? "seoul")}
                suggestions={suggestionMapItems}
                focusSuggestionKey={focusSuggestionKey}
                onAddSuggestion={(
                  suggestion: DiscoverSuggestion,
                  coord: SuggestionCoordState,
                ) => {
                  addDiscoverCandidate(
                    suggestionToCandidate(
                      suggestion,
                      coord.status === "located" ? coord : null,
                    ),
                  );
                }}
                fitInput={fitInput}
                onShowSuggestions={() => { setShowDiscover(true); setMoreOpen(true); navigate("find", null, { findView: "list" }); }}
                onEmptyAction={() => {
                  setShowDiscover(true);
                  setMoreOpen(true);
                  navigate("find", null, { findView: "list" });
                  void runDiscover();
                }}
                onCompare={() => setCompareSheet(true)}
                compareCount={listCandidates.length}
              />
            </Suspense>
          </>
        )}

        {!flowOpen && !newsOpen && tab === "find" && findView === "jeonse" && (
          <section aria-label="전세 단지 찾기">
            <Suspense fallback={<LazyFallback />}>
              <JeonseSupplyPanel
                prefs={prefs}
                conditions={conditions}
                onOpenCalc={openJeonseCalc}
                calcOpen={meToolSheet === "jeonse"}
              />
            </Suspense>
          </section>
        )}

        {!flowOpen && !newsOpen && tab === "find" && findView === "deck" && (
          <>
            <Suspense fallback={<LazyFallback />}>
              <SwipeDeck
                entries={deckEntries}
                kept={deckKept}
                onKeep={keepSuggestion}
                onUnkeep={removeCandidate}
                poolLabel={deckPoolLabel}
                poolNote={deckPoolNote}
                poolNoteLong={deckPoolNoteLong}
                status={
                  deckDiscoverPending
                    ? "loading"
                    : deckDiscoverFailed && deckEntries.length === 0
                      ? "error"
                      : "ready"
                }
                errorMessage={discover.error}
                emptyNote={deckEmptyNote}
                onRetry={deckDiscoverFailed ? retryDiscover : undefined}
                smallHiddenCount={deckFromDiscover ? deckHiddenSmallCount : 0}
                includeSmall={deckIncludeSmall}
                onToggleSmall={
                  deckFromDiscover || deckSmallOnlyEmpty
                    ? () => setDeckIncludeSmall((v) => !v)
                    : undefined
                }
                conditions={conditions}
                onCloseDeck={closeDeck}
                onMarkChange={() => setMarks(loadMarks())}
                renderDetail={renderDeckDetail}
                onGoList={() => navigate("find", null, { findView: "list" })}
                canSendTogether={conditionsSource !== "example"}
              />
            </Suspense>
          </>
        )}

        {!flowOpen && !newsOpen && tab === "find" && findView === "list" && (
          <section aria-label="집 찾기 목록">
            {keptCount > 0 && keptEntries.length > 0 && (
              <>
                <h2 className="find-verdict">
                  {keptVerdict.headline}
                </h2>
                <p className="find-verdict-sub" role="status">
                  상한 {formatMan(ceiling)} · 담은 집 {keptGroupCount}곳
                  {keptVerdict.sub}
                  {prefs.budgetMan > ceiling
                    ? ` · 찾기 예산 ${formatMan(prefs.budgetMan)}이 상한보다 높아 조건을 충족해도 못 살 수 있어요`
                    : ""}
                </p>
              </>
            )}
            {keptCount === 0 ? (
              <>
                <h2 className="find-verdict">내 돈으로 닿는 집부터 찾아요</h2>
                <p className="find-verdict-sub">{findIntroText}</p>
                {discover.status === "done" && discover.result && !discoverStale ? (
                  discoverPanel
                ) : discover.status === "error" && !discoverStale ? (
                  <div className="card empty-card" role="alert">
                    <h3>단지 제안을 받지 못했어요</h3>
                    <p className="card-meta">{discover.error}</p>
                    <div className="empty-actions">
                      <button
                        type="button"
                        className="btn primary"
                        onClick={askDiscover}
                      >
                        다시 받기
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="card find-loading" role="status">
                    <p>최근 실거래에서 찾고 있어요…</p>
                    <p className="card-meta">
                      처음 여는 지역은 조금 더 걸려요.
                    </p>
                  </div>
                )}
                {keptRow}
              </>
            ) : (
              <>
                {keptEntries.length > 0 && (
                  <>
                    <h2 className="section-title">담은 집 {keptGroupCount}곳</h2>
                    {listCandidates.length >= 2 && (
                      <button
                        type="button"
                        className="btn find-open"
                        onClick={() => setCompareSheet(true)}
                      >
                        {listCandidates.length}곳 비교표 열기
                      </button>
                    )}
                    {renderCandidateGroups(keptEntries)}
                  </>
                )}
                {keptCount > 0 && keptEntries.length === 0 && (
                  <div className="card" role="status">
                    <h3>필터에 맞는 내 후보가 없어요</h3>
                    <p className="card-meta">
                      검색 조건·단계 탭 범위 확대 필요
                    </p>
                    <div className="card-actions">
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
                    </div>
                  </div>
                )}
                {keptRow}
                {showDiscover && discover.status === "error" && !discoverStale && (
                  <div className="card" role="alert" style={{ marginBottom: 12 }}>
                    <h3>단지 제안을 받지 못했습니다</h3>
                    <p className="card-meta">{discover.error}</p>
                  </div>
                )}
                {showDiscover && discover.status === "done" && discover.result && !discoverStale ? (
                  discoverPanel
                ) : (
                  <button
                    type="button"
                    className="discover-entry"
                    aria-expanded={showDiscover}
                    disabled={discover.status === "loading"}
                    onClick={askDiscover}
                  >
                    <span className="discover-entry-main">
                      <span className="discover-entry-title">
                        {discover.status === "loading"
                          ? "실거래 조회 중…"
                          : discoverStale
                            ? "조건 변경됨 — 새 실거래 제안 받기"
                            : "실거래 단지 제안 받기"}
                      </span>
                      <span className="discover-entry-sub">
                        지금 살 수 있거나 저축으로 닿는 범위의 단지. 지금
                        매물이 있다는 뜻은 아니며, 방·역도보·언덕은 실거래로 알 수 없습니다.
                        {prefs.districts.length === 0
                          ? ` ${SIDO_LABEL[prefs.sido ?? "seoul"]} 전역은 최근 ${queryMonthsCap(
                              entriesForSido(prefs.sido ?? "seoul").length,
                              12,
                             )}개월만 조회.`
                          : ""}
                      </span>
                    </span>
                    <span className="me-row-action">받기 ›</span>
                  </button>
                )}
              </>
            )}
            {examplesSection}
            <Fold
              title="후보 더 찾기"
              summary={[
                "비교표 · 검색 조건 · 단계",
                outsideFilterCount > 0 && !showOutsideFilter
                  ? `조건 밖 ${outsideFilterCount}곳 숨김`
                  : null,
                excludedCandidates.length > 0
                  ? `제외 ${excludedCandidates.length}곳`
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
              open={moreOpen}
              onOpenChange={setMoreOpen}
            >
            {excludedCandidates.length > 0 && (
              <p className="section-note">
                제외한 후보 {excludedCandidates.length}곳 ({excludedCandidates.map((c) => c.name).join(", ")}){" "}
                <button type="button" className="text-btn" onClick={restoreExcluded}>
                  되돌리기
                </button>
              </p>
            )}
            {expiredCandidates.length > 0 && listFilter === "all" && (
              <p className="section-note">
                만료 {expiredCandidates.length}곳은 목록 맨 뒤에 있고 홈·비교 계산에서 빠집니다.
              </p>
            )}
            {listCandidates.length > 0 && (
              <button
                type="button"
                className="btn find-open"
                onClick={() => setCompareSheet(true)}
              >
                {listCandidates.length}곳 비교표
              </button>
            )}
            <button
              type="button"
              className="btn find-open"
              onClick={() => {
                setFilterDraft(prefs);
                setFilterSheet(true);
              }}
            >
              검색 조건
            </button>
            <div className="stage-tabs" role="group" aria-label="진행 단계">
              {stageCounts.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={listFilter === f.id ? "stage-tab on" : "stage-tab"}
                  aria-pressed={listFilter === f.id}
                  onClick={() => setListFilter(f.id)}
                >
                  {f.label} {f.count}
                </button>
              ))}
            </div>
            {outsideFilterCount > 0 && (
              <p className="section-note">
                검색 조건 밖 {outsideFilterCount}곳
                {showOutsideFilter ? " 표시 중" : " 숨김"}{" "}
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => setShowOutsideFilter((v) => !v)}
                >
                  {showOutsideFilter ? "조건 밖 숨기기" : "조건 밖도 보기"}
                </button>
              </p>
            )}
            </Fold>
            {showFind && (
              <Sheet label="새 후보 찾기" onClose={() => setShowFind(false)}>
              <SheetHead title="새 후보 찾기" onClose={() => setShowFind(false)} />
              <Suspense fallback={<LazyFallback />}>
              <FindPanel
                prefs={prefs}
                onPrefsChange={setPrefsWithPremise}
                ceilingMan={ceiling}
                conditions={conditions}
                existing={candidates}
                onAdd={(c) => {
                  setCustomCandidates((prev) =>
                    prev.some((x) => x.id === c.id) ? prev : [...prev, c],
                  );
                  setShowFind(false);
                  openCandidate(c.id);
                }}
              />
              </Suspense>
              </Sheet>
            )}
          </section>
        )}

        {!flowOpen && !newsOpen && tab === "me" && (
          <ConditionsTab
            conditions={conditions}
            conditionsSource={conditionsSource}
            exampleFields={exampleFields}
            prefs={prefs}
            ceiling={ceiling}
            guideHeadline={guide.headline}
            guideDecisive={guide.decisive}
            affordableCount={affordableCount}
            borderlineCount={borderlineCount}
            candidateCount={focusCandidates.length}
            candidateKind={focusKind}
            draft={condDraft}
            sheet={meSheet}
            field={meField}
            onSheetChange={(sheet) =>
              sheet ? navigate("me", null, { meSheet: sheet }) : closeMeSheet()
            }
            onFieldChange={(sheet, field) =>
              navigate("me", null, { meSheet: sheet, meField: field })
            }
            fitInput={fitInput}
            stations={stations}
            onFitChange={updateFitInput}
            onDraftChange={setCondDraft}
            onApply={(nextConditions, nextPrefs, touched) =>
              applySettings(nextConditions, nextPrefs, undefined, touched)
            }
            onConsult={() => setMeToolSheet("consult")}
            onOpenRegion={() => {
              setFilterDraft(prefs);
              setFilterSheet(true);
            }}
          />
        )}
        {meToolSheet === "loan" && (
          <Sheet label="대출 한도 비교" onClose={() => setMeToolSheet(null)}>
            <SheetHead title="대출 한도 비교" onClose={() => setMeToolSheet(null)} />
            <Suspense fallback={<LazyFallback />}><LoanDashboard /></Suspense>
          </Sheet>
        )}
        {meToolSheet === "jeonse" && (
          <Sheet label="전세대출 한도 계산" onClose={() => setMeToolSheet(null)}>
            <SheetHead title="전세대출 한도 계산" onClose={() => setMeToolSheet(null)} />
            <JeonseCalcPanel
              conditions={conditions}
              exampleFields={exampleFields}
              onQualChange={updateShared}
              onQualRestore={restoreShared}
              seed={jeonseSeed}
              hideTitle
            />
          </Sheet>
        )}
        {meToolSheet === "simulator" && (
          <Sheet label="조건 시뮬레이터" onClose={() => setMeToolSheet(null)}>
            <SheetHead title="조건 시뮬레이터" onClose={() => setMeToolSheet(null)} />
            <Suspense fallback={<LazyFallback />}><Simulator conditions={conditions} basis={guide.basis} onApply={applySimulator} /></Suspense>
          </Sheet>
        )}
        {meToolSheet === "consult" && (
          <Sheet label="문장으로 조건 넣기" onClose={() => setMeToolSheet(null)}>
            <SheetHead title="문장으로 조건 넣기" onClose={() => setMeToolSheet(null)} />
            <Suspense fallback={<LazyFallback />}><Consult onApply={applyConsult} /></Suspense>
          </Sheet>
        )}
        {meToolSheet === "factors" && (
          <Sheet label="요인 219개" onClose={() => setMeToolSheet(null)}>
            <SheetHead title="요인 219개" onClose={() => setMeToolSheet(null)} />
            <Suspense fallback={<LazyFallback />}><FactorLibrary /></Suspense>
          </Sheet>
        )}
        {settingsOpen && (
          <Sheet label="설정" onClose={() => setSettingsOpen(false)}>
            <SheetHead title="설정" onClose={() => setSettingsOpen(false)} />
            <ListGroup label="화면">
              <div className="list-row">
                <span className="list-row-main">
                  <span className="list-row-name">테마</span>
                  <span
                    className="theme-segmented"
                    role="group"
                    aria-label="화면 테마"
                  >
                    {(
                      [
                        ["light", "라이트"],
                        ["dark", "다크"],
                        ["system", "기기 따라"],
                      ] as [ThemePref, string][]
                    ).map(([pref, label]) => (
                      <button
                        key={pref}
                        type="button"
                        className={themePref === pref ? "on" : ""}
                        aria-pressed={themePref === pref}
                        onClick={() => setThemePref(pref)}
                      >
                        {label}
                      </button>
                    ))}
                  </span>
                </span>
              </div>
            </ListGroup>
            <ListGroup label="계정">
              <ListRow
                name="계정·동기화"
                value={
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
                onClick={() => {
                  setSettingsOpen(false);
                  setMeToolSheet("account");
                }}
              />
            </ListGroup>
            <ListGroup label="데이터">
              <ListRow
                name="개인정보처리방침"
                onClick={() => {
                  setSettingsOpen(false);
                  setPrivacyOpen(true);
                }}
              />
              <ListRow
                name="처음부터 다시 하기"
                onClick={() => {
                  setSettingsOpen(false);
                  openFlow(1);
                }}
              />
            </ListGroup>
          </Sheet>
        )}
        {privacyOpen && <PrivacySheet onClose={() => setPrivacyOpen(false)} />}
        {meToolSheet === "account" && (
          <Sheet label="계정 · 동기화" onClose={() => setMeToolSheet(null)}>
            <SheetHead title="계정 · 동기화" onClose={() => setMeToolSheet(null)} />
            <AccountCard auth={auth} />
          </Sheet>
        )}
        {filterSheet && filterDraft && (
          <Sheet label="검색 조건" onClose={() => setFilterSheet(false)}>
            <SheetHead title="검색 조건" onClose={() => setFilterSheet(false)} />
            <SearchPrefsEditor
              prefs={filterDraft}
              onChange={setFilterDraft}
              ceilingMan={ceiling}
            />
            <div className="sheet-footer">
              <button
                type="button"
                className="btn"
                onClick={() => setFilterDraft(prefs)}
              >
                되돌리기
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => applyFindPrefs(filterDraft)}
              >
                적용하기
              </button>
            </div>
          </Sheet>
        )}
        {sortSheet && (
          <Sheet label="정렬" onClose={() => setSortSheet(false)}>
            <SheetHead title="정렬" onClose={() => setSortSheet(false)} />
            {CANDIDATE_SORTS.map((sort) => (
              <MeRow
                key={sort.id}
                title={sort.label}
                summary={candidateSort === sort.id ? "현재 순서" : ""}
                action={candidateSort === sort.id ? "선택됨" : "선택"}
                onClick={() => {
                  setCandidateSort(sort.id);
                  setSortSheet(false);
                }}
              />
            ))}
          </Sheet>
        )}
        {compareSheet && (
          <Sheet label="비교표" onClose={() => setCompareSheet(false)}>
            <SheetHead title={`${listCandidates.length}곳 비교표`} onClose={() => setCompareSheet(false)} />
            <CompareTable candidates={listCandidates} conditions={conditions} />
            <Fold title="판단 리포트" summary={`${listCandidates.length}곳 복사해서 공유`}>
              <JudgmentReport candidates={listCandidates} conditions={conditions} />
            </Fold>
          </Sheet>
        )}
      </main>

      {/* 상세 시트는 카드 시트보다 먼저 그린다: 카드가 위에 뜨고,
          카드가 떠 있는 동안 상세는 비활성으로 남아 상태가 보존된다. */}
      {sheetCandidate && (
        <Sheet
          label={`${sheetCandidate.name} 상세`}
          ownHistory
          onClose={closeCandidate}
          inactive={Boolean(cardId)}
        >
            <Suspense fallback={<LazyFallback />}>
            <CandidateDetail
              candidate={sheetCandidate}
              conditions={conditions}
              fitInput={fitInput}
              stations={stations}
              recommendedPathId={guide.recommendation.pathId}
              inChosenRegion={candidateInChosenRegion(sheetCandidate, prefs)}
              regionLabel={districtLabel(prefs.districts, prefs.sido ?? "seoul")}
              focusField={candidateField}
              onFitAction={(axis) => {
                // 상세 시트를 닫고(겹치지 않게) 입력칸 주소로 이동한다.
                onFitAxisAction(axis);
              }}
              onSolveInput={(inputId) => {
                // 사유 '해결' 칩: 입력칸 주소로 이동한다. 후보 속성
                // (전용면적)이면 이 상세의 표시 위치로 포커스한다.
                goToInput(inputId, sheetCandidate.id);
              }}
              onClose={closeCandidate}
              onMarkChange={() => setMarks(loadMarks())}
              saved={isSaved(sheetCandidate)}
              onToggleSaved={() => toggleSaved(sheetCandidate)}
              onDelete={
                sheetCandidate.id.startsWith("custom-")
                  ? () => deleteCandidate(sheetCandidate)
                  : undefined
              }
              onJourneyChange={() => setJourneyVersion((v) => v + 1)}
              onTradesUpdate={(result) => updateCustomTrades(sheetCandidate, result)}
              afterHead={
                <button
                  type="button"
                  className="receipt-detail-btn"
                  onClick={() =>
                    openReceipt(
                      sheetCandidate.priceMan,
                      sheetCandidate.name,
                      sheetCandidate.areaSqm > 0
                        ? sheetCandidate.areaSqm
                        : undefined,
                    )
                  }
                >
                  <span>이 집, 영수증으로 보기</span>
                  <span>{formatMan(sheetCandidate.priceMan)} ›</span>
                </button>
              }
            />
            </Suspense>
        </Sheet>
      )}

      {cardId && (
        <Suspense fallback={<LazyFallback />}>
          <GuideCardSheet
            cardId={cardId}
            cardPath={cardPath ?? "all"}
            conditions={conditions}
            conditionsSource={conditionsSource}
            marriageRegistered={fitInput.marriageRegistered}
            backLabel={cardBackLabel}
            onBack={backFromCard}
            onClose={closeCard}
            onUnknownCard={unknownCard}
            onGoMeQual={() => {
              // '해결' 칩: 자격 정보 시트 주소(#/me/qual)로 바로 연다.
              cardBackStackRef.current = [];
              navigate("me", null, { meSheet: "qual" });
            }}
            onGoWolsePanel={() => {
              // 패널은 전세·월세 경로·검색 아님일 때만 그려지므로 그 보기로
              // 되돌리고 패널 위치로 이동한다.
              cardBackStackRef.current = [];
              setGuideResetKey((v) => v + 1);
              navigate("ways", null, { waysPath: "jeonse" });
              window.setTimeout(() => {
                document
                  .getElementById("wolse-panel")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" });
              }, 450);
            }}
          />
        </Suspense>
      )}

      {togetherOpen && (
        <TogetherSheet
          code={conclusionCode(guide.paths, guide.recommendation)}
          ceilingMan={ceiling}
          entries={togetherEntries}
          conditions={conditions}
          onClose={() => setTogetherOpen(false)}
        />
      )}

      {receipt && (
        <Suspense fallback={<LazyFallback />}>
          <ReceiptSheet
            conditions={conditions}
            conditionsSource={conditionsSource}
            initialPriceMan={receipt.priceMan}
            basis={guide.basis}
            homeHeadline={guide.headline}
            label={receipt.label}
            exclusiveAreaSqm={receipt.exclusiveAreaSqm}
            onClose={closeReceipt}
            onEditConditions={() => navigate("me")}
          />
        </Suspense>
      )}
    </div>
    </OpenCardContext.Provider>
  );
}

/* ---------- 오늘 ---------- */

interface TodayProps {
  ceilingRangeLow: number;
  ceiling: number;
  conditions: Conditions;
  conditionsSource: ConditionsSource;
  exampleFields: ExampleField[];
  affordableCount: number;
  borderlineCount: number;
  ceilingRangeNote: string;
  bottleneck: Bottleneck;
  candidateCount: number;
  candidateKind: string;
  exampleExcludedByRegion: boolean;
  regionLabel: string;
  expiredCount: number;
  guide: ReturnType<typeof guideFit>;
  compare: ReturnType<typeof regionCompare>;
  fitInput: FitInput;
  onSeeCandidates: () => void;
  /** 결론의 기준 집 상세를 연다 */
  onSeeBasis: () => void;
  onGoJeonse: () => void;
  onSeeWays: () => void;
  onEditConditions: () => void;
  /** 상황 축 '?' 칩: 축이 가리키는 입력칸으로 이동 */
  onFitAction: (axis: FitAxis) => void;
  onChangeSituation: () => void;
  onChangeRegion: () => void;
  /** 영수증 시트 열기(홈 진입점) */
  onOpenReceipt: () => void;
  /** 둘이 같이 보기로 보낼 담은 집 수 */
  togetherCount: number;
  onOpenTogether: () => void;
  /** '산출 근거 보기' 아래 링크: 금리 유형별 한도 비교(loan 시트) */
  onOpenLoan: () => void;
  /** 저축액 바꿔 보기·숫자 바꿔 보기(simulator 시트) */
  onOpenSimulator: () => void;
  onPath: (path: GuidePath) => void;
  activePath: GuidePath | null;
  /** 내 후보들의 진행 상태(예시 후보 제외). 홈 진행바 계산용. */
  candidateStages: string[];
  /** '전세 먼저' 결론을 누르면 방법 탭 전세대출 계산기로 */
  onGoJeonseCalc: () => void;
  /** 전세가 추천이 아닐 때 홈에서 계산기를 바로 연다 */
  onOpenJeonseCalc: () => void;
}

/** 대출 waterfall: 각 항이 허용하는 대출액, 가장 작은 항(병목)만 강조.
 *  숫자는 도식에서 한 번만 보여준다(diagram_design).
 *  병목 줄에는 '왜?' 칩이 붙는다(방공제→mci, DSR→고정금리·기존대출).
 *  칩이 버튼이라 도식 전체를 role="img"로 묶지 않고 group으로 둔다. */
export function LoanWaterfall({
  conditions,
  isExample,
  backLabel = "뒤로",
  cardPath = "all",
}: {
  conditions: Conditions;
  isExample: boolean;
  /** '왜?' 카드 시트 뒤로가기 문구(예: "홈으로") */
  backLabel?: string;
  cardPath?: CardRoutePath;
}) {
  const wf = loanWaterfall(conditions);
  const max = Math.max(1, ...wf.rows.map((r) => r.man ?? 0));
  return (
    <div
      role="group"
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
            alignItems: "start",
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
              marginTop: 4,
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
          {bottleneckWhyCards(r).length > 0 && (
            <span style={{ gridColumn: "1 / -1" }}>
              <WhyCardChips
                cards={bottleneckWhyCards(r)}
                backLabel={backLabel}
                path={cardPath}
              />
            </span>
          )}
        </div>
      ))}
      <p className="card-meta" style={{ marginTop: 8 }}>
        대출은 가장 작은 항으로 정해집니다. 방공제는 LTV 항에서만 빠집니다
        {wf.bangUnconfirmed ? " — 면제(MCI·MCG) 확인 전, 차감 가정" : ""}.
        {isExample ? " 예시 숫자 기준." : ""}
      </p>
      <Fold title="용어 풀이" summary="방공제·LTV·DSR·괴리">
        <p className="section-note">
          방공제: 세입자 보증금을 먼저 떼어 대출 한도에서 빼는 금액.
          LTV: 집값 대비 빌릴 수 있는 비율. DSR: 소득 대비 갚아야
          하는 빚 비율로 정해지는 한도. 괴리: 호가가 최근 실거래가보다
          얼마나 비싼지. 규제지역: 대출 한도가 더 빡빡한 지역.
        </p>
      </Fold>
    </div>
  );
}

/* ---------- 청약 ---------- */

/**
 * 청약 탭: 청약 대시보드(청약홈 분양·무순위·오피스텔)가 첫 화면이고,
 * 공공임대(LH·마이홈)·청년안심 패널이 그 아래 이어진다. 방법 탭 청약
 * 경로에는 링크와 가이드 카드만 남겼다(중복 마운트·이중 조회 방지).
 * 대시보드 목록이 길어 아래 패널이 묻히지 않게 바로가기 칩을 둔다.
 */
function CheongyakTab(p: { prefs: SearchPrefs; conditions: Conditions }) {
  const jump = (id: string) => {
    document
      .getElementById(id)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return (
    <section aria-label="청약" className="cheongyak-tab">
      <div
        className="chip-row chip-scroll cheongyak-jump"
        role="group"
        aria-label="청약 탭 바로가기"
      >
        <button
          type="button"
          className="chip"
          onClick={() => jump("cheongyak-dashboard")}
        >
          청약 공고
        </button>
        <button
          type="button"
          className="chip"
          onClick={() => jump("cheongyak-public-rental")}
        >
          공공임대 공고
        </button>
        <button
          type="button"
          className="chip"
          onClick={() => jump("cheongyak-youth")}
        >
          청년안심주택
        </button>
      </div>
      <div id="cheongyak-dashboard" className="cheongyak-anchor">
        <Suspense fallback={<LazyFallback />}>
          <ApplyhomePanel prefs={p.prefs} conditions={p.conditions} />
        </Suspense>
      </div>
      <div id="cheongyak-public-rental" className="cheongyak-anchor">
        <Suspense fallback={<LazyFallback />}>
          <PublicRentalPanel prefs={p.prefs} />
        </Suspense>
      </div>
      <div id="cheongyak-youth" className="cheongyak-anchor">
        <Suspense fallback={<LazyFallback />}>
          <YouthHousingPanel prefs={p.prefs} conditions={p.conditions} />
        </Suspense>
      </div>
    </section>
  );
}

/* ---------- 방법 ---------- */

/** 긴 결론 설명을 문장마다 문단으로 나눈다. 금액 범위(~)는 줄이 갈라지지 않게. */
function Paragraphs({ text }: { text: string }) {
  const paragraphs: string[] = [];
  // "3억 4,500만원"이 억과 만 사이에서 줄바꿈되지 않게 붙여 둔다.
  text.replace(/(\d억) (?=\d)/g, "$1\u00a0").split(". ").forEach((part, i, all) => {
    const sentence = i < all.length - 1 ? `${part}.` : part;
    // "상한 1.63억." 같은 짧은 토막은 앞 문단에 붙인다.
    if (sentence.length < 14 && paragraphs.length > 0)
      paragraphs[paragraphs.length - 1] += ` ${sentence}`;
    else paragraphs.push(sentence);
  });
  return paragraphs.map((sentence) => (
    <span className="para" key={sentence}>
      {sentence.split(/(\S+[~·]\S+)/).map((part, i) =>
        i % 2 ? <span className="nowrap" key={i}>{part}</span> : part,
      )}
    </span>
  ));
}

function scrollToJeonseCalc() {
  document
    .getElementById("jeonse-calc")
    ?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** 정책대출 자격이 미입력·불가·가능 중 어디인지 한 줄로 */
function qualSummary(qual: JeonseQual): { word: string; notes: string[] } {
  if (qual.state === "missing") return { word: "미입력", notes: qual.missing };
  if (qual.state === "ineligible")
    return { word: "불가", notes: ["넣은 조건으로 되는 상품 없음"] };
  if (qual.state === "confirm") return { word: "확인 필요", notes: qual.confirm };
  return { word: "가능", notes: qual.eligibleNames };
}

/** "A · B · C"를 항목 사이에서만 줄바꿈한다. 긴 문장은 그대로 접힌다 */
function DotList({ items }: { items: string[] }) {
  return items.map((item, i) => (
    <Fragment key={item}>
      {i > 0 && " "}
      <span className={item.length <= 14 ? "nowrap" : undefined}>
        {item}
        {i < items.length - 1 ? " ·" : ""}
      </span>
    </Fragment>
  ));
}

/** 방법 탭 전세 결론: 자격 상태와, 대출마다 필요한 내 현금을 한 줄에 하나씩 */
function JeonseCashRows({
  cash,
  qual,
}: {
  cash: NonNullable<PathVerdict["jeonseCashMan"]>;
  qual?: JeonseQual;
}) {
  const summary = qual && qualSummary(qual);
  const rows: [string, number | null, JeonseQual["newlywed"] | null | undefined][] = [
    ["서울시 이자지원", cash.seoulMan, qual?.seoul],
    ["신혼 버팀목", cash.newlywedMan, qual?.newlywed],
    ["은행 전세대출", cash.bankMan, undefined],
  ];
  /** 현금은 되지만 자격을 모르면 "충분"이라고만 하지 않는다 */
  const enough = (name: string, state: JeonseQual["state"] | undefined) => {
    const items = [name === "신혼 버팀목" ? "HUG 보증이면 현금 충분" : "현금 충분"];
    if (state === "missing") items.push("자격 미입력");
    if (state === "confirm") items.push("자격 확인 필요");
    return <DotList items={items} />;
  };
  return (
    <>
      {summary && (
        <dl className="ways-cash ways-qual">
          <div>
            <dt>정책대출 자격</dt>
            <dd>
              {summary.word}
              <span className="ways-cash-gap"><DotList items={summary.notes} /></span>
            </dd>
          </div>
        </dl>
      )}
      <p className="ways-cash-title">
        대출별로 필요한 내 현금
        <span>가진 현금 {formatEokMan(cash.cashMan)}</span>
      </p>
      <dl className="ways-cash">
        {rows.map(([name, need, own]) =>
          need === null ? (
            own?.state === "ineligible" && (
              <div key={name}>
                <dt>{name}</dt>
                <dd className="ways-cash-none">불가</dd>
              </div>
            )
          ) : (
            <div key={name}>
              <dt>{name}</dt>
              <dd>
                <span className="nowrap">
                  {formatEokMan(need)}
                  {name === "신혼 버팀목" ? "부터" : ""}
                </span>
                <span className="ways-cash-gap">
                  {need <= cash.cashMan
                    ? enough(name, own?.state)
                    : name === "신혼 버팀목"
                      ? `최소 ${formatEokMan(need - cash.cashMan)} 부족`
                      : `${formatEokMan(need - cash.cashMan)} 부족`}
                </span>
              </dd>
            </div>
          ),
        )}
      </dl>
    </>
  );
}

function WaysTab(p: {
  conditions: Conditions;
  conditionsSource: ConditionsSource;
  exampleFields: ExampleField[];
  onQualChange: (next: Conditions, touched: ExampleField[]) => void;
  onQualRestore: (conditions: Conditions, exampleFields: ExampleField[]) => void;
  marriageRegistered?: boolean;
  prefs: SearchPrefs;
  candidatePricesMan: number[];
  activePath: GuidePath | null;
  onPath: (path: GuidePath) => void;
  onGoFind: () => void;
  onGoJeonse: () => void;
  /** 청약 경로 링크·CTA → 청약 탭 (대시보드·공공임대·청년안심) */
  onGoCheongyak: () => void;
  onGoMe: () => void;
  /** 저축 후 사기 '저축 계획 넣기' → 한 달 저축 칸으로 바로 */
  onGoSavingField: () => void;
  onOpenFactors: () => void;
  guideResetKey: number;
}) {
  const isDesktop = useMediaQuery();
  const c = resolveConditions(p.conditions);
  const isExample = p.conditionsSource === "example";
  const paths = evaluatePaths(p.conditions, p.candidatePricesMan);
  const recommendation = recommendPath(paths, c.userType);
  const recommended = paths.find((path) => path.id === recommendation.pathId);
  // 계산기에 숫자를 치는 동안 추천이 바뀌어도 계산기가 자리를 옮기거나
  // 사라지지 않게, 들어올 때의 자리를 이 화면에 있는 동안 지킨다.
  const [calcStart] = useState(recommended?.id === "jeonse" ? "top" : "detail");
  const calcInDetail =
    calcStart === "detail" &&
    (recommended?.id !== "jeonse" || p.activePath === "jeonse");
  const calcOnTop =
    !calcInDetail && (calcStart === "top" || recommended?.id === "jeonse");
  const ordered = [
    ...(recommended ? [recommended] : []),
    ...orderPathsByUserType(
      paths.filter((path) => path.id !== recommended?.id),
      c.userType,
    ),
  ];

  // 전세대출 계산기는 접힘 안에 두면 찾을 수 없어, 전세가 추천이면 다음
  // 행동 바로 아래에, 아니면 '다른 방법'의 전세를 열자마자 보여준다.
  const jeonseCalc = (
    <div id="jeonse-calc" className="ways-calc">
      <JeonseCalcPanel
        conditions={p.conditions}
        exampleFields={p.exampleFields}
        onQualChange={p.onQualChange}
        onQualRestore={p.onQualRestore}
      />
    </div>
  );

  // 청약 대시보드·공공임대·청년안심은 청약 탭으로 옮겼다. 방법 탭 청약
  // 경로에는 탭으로 가는 링크와 가이드 카드만 남긴다(중복 조회 방지).
  const detailFor = (pathId: GuidePath, withCalc = false) => (
    <div className="way-detail">
      {pathId === "jeonse" && withCalc && jeonseCalc}
      {pathId === "now" && (
        <div className="card" style={{ marginBottom: 12 }}>
          <p className="field-label" style={{ marginTop: 0 }}>
            산출 근거 보기
            <span className="field-hint">
              {isExample ? "예시 " : ""}현금 합산 {formatMan(cashBreakdown(p.conditions).totalMan)} · 연소득 {formatMan(c.incomeMan)} 기준
            </span>
          </p>
          <LoanWaterfall conditions={p.conditions} isExample={isExample} backLabel="방법으로" cardPath="now" />
        </div>
      )}
      {pathId === "jeonse" && (
        <button type="button" className="way-card" onClick={p.onGoJeonse}>
          <span className="path-name">전세 단지 찾기</span>
          <span className="path-reason">
            최근 3개월 전세 계약으로 보증금 예산 안의 단지를 봅니다. 집 찾기
            탭 &lsquo;전세&rsquo;에 있습니다.
          </span>
          <span className="path-next">열기 ›</span>
        </button>
      )}
      {pathId === "cheongyak" && (
        <button type="button" className="way-card" onClick={p.onGoCheongyak}>
          <span className="path-name">청약 탭에서 공고 보기</span>
          <span className="path-reason">
            청약 대시보드(분양·무순위·오피스텔)와 공공임대·청년안심 공고는
            청약 탭에 모아 뒀습니다.
          </span>
          <span className="path-next">열기 ›</span>
        </button>
      )}
      <Suspense fallback={<LazyFallback />}>
        <GuideCards
          key={`${pathId}-${p.guideResetKey}`}
          initialPath={pathId}
          conditions={p.conditions}
          conditionsSource={p.conditionsSource}
          marriageRegistered={p.marriageRegistered}
          onOpenFactors={p.onOpenFactors}
        />
      </Suspense>
    </div>
  );

  const others = ordered.filter(
    (path) =>
      path.id !== recommended?.id || (path.id === "jeonse" && calcInDetail),
  );
  const recPlain = recommended ? plainPathText(recommended) : null;
  // 다음 행동 하나: 자격이 비어 잠정 추천이면 자격 채우기, 아니면 경로별 입구.
  // 자격을 다 넣었으면 채우라고 하지 않는다(불가여도 마찬가지).
  const qual = paths.find((path) => path.id === "jeonse")?.jeonseQual;
  const needsQual =
    qual?.state === "missing" &&
    (recommendation.uncertain || recommended?.id === "jeonse");
  const cta = needsQual
    ? { label: "자격 정보 채우기", onClick: p.onGoMe }
    : recommended?.id === "now"
      ? { label: "후보 집 보기", onClick: p.onGoFind }
      : recommended?.id === "jeonse"
        ? { label: "전세 단지 찾기", onClick: p.onGoJeonse }
        : recommended?.id === "save"
          ? { label: "저축 계획 넣기", onClick: p.onGoSavingField }
          : recommended?.id === "cheongyak"
            ? { label: "청약 공고 보기", onClick: p.onGoCheongyak }
            : { label: "내 정보 보기", onClick: p.onGoMe };
  const particle = (name: string) =>
    /[가-힣]$/.test(name) && (name.charCodeAt(name.length - 1) - 0xac00) % 28 !== 0
      ? "이"
      : "가";

  const nextStep = (
    <div className="next-step-card">
      <button
        type="button"
        className="btn primary conclusion-primary"
        onClick={cta.onClick}
      >
        {cta.label}
      </button>
      {needsQual && recommended?.id === "jeonse" && (
        <button
          type="button"
          className="text-btn"
          style={{ display: "block", margin: "8px auto 0" }}
          onClick={p.onGoJeonse}
        >
          전세 단지 먼저 보기 ›
        </button>
      )}
      {recommended?.id === "jeonse" && (
        <button
          type="button"
          className="text-btn"
          style={{ display: "block", margin: "8px auto 0" }}
          onClick={scrollToJeonseCalc}
        >
          전세대출 한도 보기 ↓
        </button>
      )}
    </div>
  );
  const premise = recommended && (
    <Fold
      key={`basis-${p.activePath ?? "none"}`}
      className="ways-premise"
      title="판정 전제와 출처"
      summary={`${recommended.name} ${recommended.id === "cheongyak" ? "청약 공고 · " : ""}전제·출처·확인일`}
      defaultOpen={p.activePath === recommended.id}
    >
      {detailFor(recommended.id)}
    </Fold>
  );

  return (
    <section aria-label="방법 비교" className="ways-tab">
      {/* 대시보드 스타일 시도: 홈과 같은 딥그린 히어로 패널(문구·순서 그대로) */}
      <div className="verdict-head ways-head">
        <p className="hero-label">
          네 가지 방법 중, {moneySourceLabel(p.exampleFields)} 기준
        </p>
        <p className="fit-verdict ways-verdict">
          {recommended
            ? recommended.id === "jeonse" && jeonseCashShort(recommended.jeonseCashMan)
              ? CASH_SHORT_HEADLINE
              : `${recommended.name}${particle(recommended.name)} 맞아요`
            : conclusionHeadline(paths, recommendation)}
        </p>
        {recommended && recPlain ? (
          <>
            <div className="ceiling-row">
              <span className="ceiling-label">{recommended.verdict.text}</span>
              <span className="way-key-num">{recPlain.numberLabel}</span>
            </div>
            {recommended.jeonseCashMan ? (
              <JeonseCashRows cash={recommended.jeonseCashMan} qual={recommended.jeonseQual} />
            ) : (
              <p className="fit-decisive">
                <Paragraphs text={recPlain.reason} />
              </p>
            )}
            {(recommendation.uncertain || recommended.jeonseCashMan) && (
              <p className="ways-notice">
                {recommended.jeonseCashMan ? (
                  <>
                    앱 계산 기준입니다.
                    {(qual?.state === "missing" || qual?.state === "confirm") && (
                      <>
                        <br />
                        자격 확인 전이라 확정 추천이 아닙니다.
                      </>
                    )}
                  </>
                ) : (
                  "※ 자격 확인 전 잠정 판정입니다. 확정 추천이 아니며, 표시 금액은 앱 계산 기준입니다."
                )}
              </p>
            )}
          </>
        ) : (
          <p className="fit-decisive">
            <Paragraphs
              text={tieConclusion(recommendation)?.reason ?? recommendation.reason}
            />
          </p>
        )}
      </div>
      {isDesktop ? (
        <div className="ways-side">
          {nextStep}
          {premise}
        </div>
      ) : (
        nextStep
      )}

      {calcOnTop && jeonseCalc}

      <Fold
        key={`others-${p.activePath ?? "none"}`}
        className="ways-compare"
        title="다른 방법과 비교"
        summary={others
          .map((path) => `${path.name} ${path.verdict.text}`)
          .join(" · ")}
        defaultOpen={
          isDesktop ||
          Boolean(
            p.activePath &&
              (p.activePath !== recommended?.id || calcInDetail),
          )
        }
      >
        {others.map((path) => {
          const plain = plainPathText(path);
          const open = p.activePath === path.id;
          return (
            <div key={path.id}>
              <button
                type="button"
                className="way-card"
                aria-expanded={open}
                onClick={() => p.onPath(path.id)}
              >
                <span className="path-head">
                  <span className="path-name">{path.name}</span>
                  <span className={path.ok ? "verdict ok" : "verdict"}>
                    {path.verdict.text}
                  </span>
                </span>
                <span className="way-number">{plain.numberLabel}</span>
                <span className="path-reason">{plain.reason}</span>
                <span className="path-next">
                  다음: {path.nextAction} {open ? "· 접기" : "›"}
                </span>
              </button>
              {open && detailFor(path.id, calcInDetail)}
            </div>
          );
        })}
      </Fold>
      {!isDesktop && premise}
    </section>
  );
}

/**
 * 대시보드 스타일 시도: 홈 상한 숫자만 1회 카운트업(600ms 이내).
 * 최종값은 aria-label로 고정하고 움직이는 숫자는 aria-hidden이라
 * 스크린리더는 최종값만 읽는다. prefers-reduced-motion이면 끈다.
 * 목록 숫자에는 쓰지 않는다. 방법 핵심 숫자는 "약 N개월" 같은 텍스트
 * 라벨이라 파싱 없이 셀 수 없어 이번 시도에서 제외했다.
 */
function CountUpMan(p: { valueMan: number; className?: string }) {
  const [display, setDisplay] = useState(0);
  const displayRef = useRef(0);
  useEffect(() => {
    const target = p.valueMan;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || !(target > 0)) {
      displayRef.current = target;
      setDisplay(target);
      return;
    }
    // 시작값은 0 아래로 내리지 않는다(0 이하 값이 displayRef에 남았어도).
    const from = Math.max(0, displayRef.current);
    const start = performance.now();
    const duration = 600;
    let raf = 0;
    const tick = (now: number) => {
      // rAF 타임스탬프는 프레임 시작 시각이라 effect 실행 시각(start)보다
      // 앞설 수 있다. t가 음수면 이징도 음수가 돼 표시값이 시작값 아래
      // (음수)로 내려가므로, t도 0 아래로 내리지 않는다.
      const t = Math.min(1, Math.max(0, (now - start) / duration));
      const eased = 1 - Math.pow(1 - t, 3);
      const value = Math.round(from + (target - from) * eased);
      displayRef.current = value;
      setDisplay(value);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    // 탭이 가려져 rAF가 멈춰도 최종값에 닿게 한다.
    const fallback = window.setTimeout(() => {
      displayRef.current = target;
      setDisplay(target);
    }, duration + 150);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(fallback);
    };
  }, [p.valueMan]);
  return (
    <span className={p.className} aria-label={formatMan(p.valueMan)}>
      <span aria-hidden="true">{formatMan(display)}</span>
    </span>
  );
}

/** 다섯 축 접힘 요약: 기호 대신 말로. 예: 막힘: 돈·지역 · 확인 필요: 두 직장·시기 */
function axesSummary(axes: FitAxis[]): string {
  const names = (mark: FitAxis["mark"]) =>
    axes.filter((a) => a.mark === mark).map((a) => a.name);
  const blocked = names("no");
  const check = names("q");
  const parts = [
    blocked.length ? `막힘: ${blocked.join("·")}` : null,
    check.length ? `확인 필요: ${check.join("·")}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "다섯 축 모두 통과했어요";
}

function TodayTab(p: TodayProps) {
  const isDesktop = useMediaQuery();
  const c = resolveConditions(p.conditions);
  const isExample = p.conditionsSource === "example";
  const cash = cashBreakdown(p.conditions);
  const { guide } = p;
  const workText =
    p.fitInput.workMine && p.fitInput.workSpouse
      ? `직장 ${stationDisplayName(p.fitInput.workMine.name)} / ${stationDisplayName(p.fitInput.workSpouse.name)}`
      : "직장역 미입력";
  const marriageText =
    p.fitInput.marriageRegistered === true
      ? "혼인신고 완료"
      : p.fitInput.marriageRegistered === false
        ? "혼인신고 전"
        : c.marriageStatus === "unmarried"
          ? "미혼"
          : "혼인신고 미입력";
  const sub = [
    `최대 ${formatMan(p.ceiling)}까지`,
    p.candidateCount > 0
      ? p.expiredCount > 0
        ? `${p.candidateKind} ${p.candidateCount + p.expiredCount}곳 중 만료 ${p.expiredCount}곳을 빼고 ${p.candidateCount}곳 기준, 살 수 있는 곳 ${p.affordableCount}곳${p.borderlineCount > 0 ? ` · 경계 ${p.borderlineCount}곳` : ""}`
        : `${p.candidateKind} ${p.candidateCount}곳 중 살 수 있는 곳 ${p.affordableCount}곳${p.borderlineCount > 0 ? ` · 경계 ${p.borderlineCount}곳` : ""}`
      : p.exampleExcludedByRegion
        ? `예시 후보는 서울 관악구 기준이라 ${p.regionLabel} 결론에서 제외`
        : null,
    conclusionWhyLine(p.bottleneck),
  ]
    .filter(Boolean)
    .join(" · ");
  const progress = homeProgress({
    candidateStages: p.candidateStages,
    hasOwnValues: !isExample,
  });
  const nowStep = progress.step;

  // 지금 할 일 하나: 예시면 내 숫자 넣기, 아니면 판정 경로의 다음 행동.
  const primary = isExample
    ? {
        label: "내 현금·소득 입력",
        hint: "넣으면 이 화면이 내 숫자로 바로 바뀌어요.",
        onClick: p.onEditConditions,
      }
    : guide.tie
      ? {
          label: `${guide.basis?.kindLabel === "담은 집" ? "담은" : "예시"} 집 자세히 보기`,
          hint: "은행에 “방공제 없이 대출되나요?”라고 물어보면 정해져요.",
          onClick: p.onSeeBasis,
        }
    : guide.headlinePath === "jeonse"
      ? {
          label: "전세로 볼 지역부터 좁히기",
          hint: "두 직장 사이에서, 전세금 상한 안으로요.",
          onClick: p.onGoJeonse,
        }
      : guide.headlinePath === "cheongyak"
        ? {
            label: "청약 공고 보기",
            hint: "※ 신청 자격은 공고문 확인이 필요합니다.",
            onClick: () => p.onPath("cheongyak"),
          }
        : guide.headlinePath === "save"
            ? {
                label: "저축액 바꿔 보기",
                hint: "바꾸면 닿는 시기가 바로 바뀌어요.",
                onClick: p.onOpenSimulator,
              }
            : p.affordableCount >= 1
              ? {
                  label: "후보 집 보기",
                  hint: "호가와 최근 실거래의 차이(괴리)부터 표시",
                  onClick: p.onSeeCandidates,
                }
              : {
                  label: "다른 방법 비교하기",
                  hint: "전세·월세 · 저축 후 사기 · 청약 · 같은 기준 비교",
                  onClick: p.onSeeWays,
                };

  // 오른쪽 경로 카드 본문: 모바일 접힘·데스크톱 고정 카드가 같이 쓴다.
  const pathsSummary = guide.paths
    .filter((path) => path.id !== guide.recommendation.pathId)
    .map((path) => `${path.name} ${path.verdict.text}`)
    .join(" · ");
  const pathsBody = (
    <div className="fit-paths" role="group" aria-label="경로 판정">
      <span className="fit-paths-label">경로 판정</span>
      {guide.paths.map((path) => {
        const recommended = guide.recommendation.pathId === path.id;
        const off =
          path.verdict.code === "verdict:impossible" ||
          path.verdict.code === "verdict:no-cash" ||
          path.verdict.code === "verdict:no-candidate";
        // 데스크톱 배지 색: 추천 초록, 불가·현금 없음 빨강, 나머지 주황.
        const badgeTone = recommended
          ? "ok"
          : path.verdict.code === "verdict:impossible" ||
              path.verdict.code === "verdict:no-cash"
            ? "bad"
            : "warn";
        return (
          <button
            key={path.id}
            type="button"
            className={`fit-path${recommended ? " on" : ""}${off ? " off" : ""}${
              p.activePath === path.id ? " active" : ""
            }`}
            aria-expanded={path.id === "cheongyak" ? undefined : p.activePath === path.id}
            onClick={() => p.onPath(path.id)}
          >
            {isDesktop ? (
              <>
                <span className="fit-path-head">
                  <span className="fit-path-name">{path.name}</span>
                  <span className={`fit-path-badge ${badgeTone}`}>
                    {path.verdict.text}
                  </span>
                </span>
                <span className="fit-path-number">
                  {plainPathText(path).numberLabel}
                </span>
              </>
            ) : (
              <>
                {path.name}
                {recommended ? " ✓" : off ? " ✕" : ""}
              </>
            )}
          </button>
        );
      })}
    </div>
  );

  return (
    <section aria-label="홈 결론" className="verdict-home">
      <div className="verdict-head">
        <p className="hero-label">
          {c.userType === "newlywed-buy"
            ? isExample
              ? `${moneySourceLabel(p.exampleFields)} 기준, 두 분 상황에선`
              : "두 분 상황에선"
            : c.userType
              ? isExample
                ? `${moneySourceLabel(p.exampleFields)} 기준, 지금 상황에선`
                : "지금 상황에선"
              : isExample
                ? "상황을 정하지 않은 예시 기준에선"
                : "상황을 정하지 않은 기준에선"}
        </p>
        <p className="fit-verdict">
          {guide.headlinePath === "jeonse" ? (
            <button type="button" className="verdict-go" onClick={p.onGoJeonseCalc}>
              <MarkedHeadline headline={guide.headline} />
              <span className="verdict-go-chip">전세대출 한도 보기 ›</span>
            </button>
          ) : (
            <MarkedHeadline headline={guide.headline} />
          )}
        </p>
        <div className="ceiling-row">
          <span className="ceiling-label">살 수 있는 상한</span>
          <CountUpMan className="ceiling-num" valueMan={p.ceiling} />
        </div>
        <p className="fit-decisive">
          <Paragraphs text={guide.decisive} />
        </p>
      </div>

      <div className="next-step-card">
        <button
          type="button"
          className="btn primary conclusion-primary"
          onClick={primary.onClick}
        >
          {primary.label}
        </button>
        {(guide.headlinePath === "save" || guide.tie) && !isExample && (
          <p className="primary-hint">{primary.hint}</p>
        )}
      </div>

      {/* 줄은 늘 보인다. 예시 숫자로 나온 결론은 상대에게 내 결론처럼 보이므로
          보내는 창 대신 숫자 넣는 화면으로 간다. */}
      <button
        type="button"
        className="receipt-entry"
        onClick={isExample ? p.onEditConditions : p.onOpenTogether}
      >
        <span className="receipt-entry-main">
          <span className="receipt-entry-title">둘이 같이 보기</span>
          <span className="receipt-entry-sub">
            {isExample
              ? togetherNeedText(p.exampleFields)
              : `${
                  p.togetherCount > 0
                    ? `결론과 담은 집 ${p.togetherCount}곳을 링크로 보내요.`
                    : "결론을 링크로 보내요."
                } 내 현금과 소득은 안 보여요.`}
          </span>
        </span>
        <span className="receipt-entry-go">{isExample ? "숫자 넣기 ›" : "보내기 ›"}</span>
      </button>

      <button type="button" className="receipt-entry" onClick={p.onOpenReceipt}>
        <span className="receipt-entry-main">
          <span className="receipt-entry-title">집값 영수증 뽑아보기</span>
          <span className="receipt-entry-sub">
            얼마짜리 집인지 하나만 고르면 필요한 현금과 매달 갚을 돈을
            영수증으로 찍어 드려요.
          </span>
        </span>
        <span className="receipt-entry-go">뽑아보기 ›</span>
      </button>

      {guide.headlinePath !== "jeonse" && (
        <button type="button" className="receipt-entry" onClick={p.onOpenJeonseCalc}>
          <span className="receipt-entry-main">
            <span className="receipt-entry-title">전세대출 한도 계산</span>
            <span className="receipt-entry-sub">
              보증금을 넣으면 상품별 한도와 매달 이자를 보여 드려요.
            </span>
          </span>
          <span className="receipt-entry-go">계산하기 ›</span>
        </button>
      )}

      <Fold title="판정 근거 보기" summary={axesSummary(guide.axes)} defaultOpen={isDesktop}>
        {isExample && (
          <p className="example-banner" role="status">
            {exampleBannerText(c.cashMan, c.incomeMan, p.exampleFields)}
          </p>
        )}
        <p className="conclusion-basis">
          현금 합산 {formatMan(cash.totalMan)} · {workText} · {marriageText}
        </p>
        <p className="conclusion-basis">{sub}</p>
        <AxesList axes={guide.axes} onAction={p.onFitAction} />
        {guide.triggers.map((trigger) => (
          <p key={trigger.id} className="fit-trigger" role="note">
            {trigger.line}
            {trigger.whyCard && (
              <WhyCardChips
                cards={[trigger.whyCard]}
                backLabel="홈으로"
                path="all"
              />
            )}
          </p>
        ))}
        <div className="conclusion-chips">
          <button type="button" className="conclusion-chip" onClick={p.onChangeRegion}>
            지역: {p.regionLabel} ▾
          </button>
          <span aria-hidden="true" className="premise-sep">·</span>
          <button type="button" className="conclusion-chip" onClick={p.onChangeSituation}>
            상황: {c.userType ? userTypeLabel(c.userType) : "상황 미정"} ▾
          </button>
        </div>
      {p.compare && (
        <>
          <h3 className="find-title">같은 돈이면 어디? ({p.compare.columns[0].label} vs {p.compare.columns[1].label})</h3>
          <RegionCompareView compare={p.compare} />
        </>
      )}

      <h3 className="find-title">산출 근거 보기</h3>
        <p className="card-meta">
          {moneySourceLabel(p.exampleFields)}: 본인 연소득{" "}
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
        <LoanWaterfall conditions={p.conditions} isExample={isExample} backLabel="홈으로" />
        {p.ceilingRangeLow < p.ceiling && (
          <div className="ceiling-note-box" role="note">
            <p>
              ※ 확인이 끝나기 전에는 {formatMan(p.ceilingRangeLow)}까지만 확실합니다.
            </p>
            <p>{p.ceilingRangeNote}</p>
          </div>
        )}
        <div className="ceiling-links">
          <button type="button" className="text-btn" onClick={p.onOpenLoan}>
            금리 유형별 한도 비교 ›
          </button>
          <button
            type="button"
            className="text-btn"
            onClick={p.onOpenSimulator}
          >
            숫자 바꿔 보기 ›
          </button>
        </div>
      <div
        className="buying-progress"
        role="img"
        aria-label={`집 사기 순서 ${BUYING_STEPS.length}단계 중 ${nowStep}단계 ${BUYING_STEPS[nowStep - 1]}${progress.isExample ? " (예시 값 기준)" : ""}`}
      >
        <div className="buying-progress-bar" aria-hidden="true">
          <span style={{ width: `${(nowStep / BUYING_STEPS.length) * 100}%` }} />
        </div>
        <ol className="buying-steps" aria-hidden="true">
          {BUYING_STEPS.map((label, i) => (
            <li key={label} className={i + 1 === nowStep ? "now" : undefined}>
              <span className="buying-step-num">{i + 1}</span>
              {label}
            </li>
          ))}
        </ol>
        {progress.isExample && (
          <p className="card-meta">예시 값 기준 단계 · 내 숫자 입력 시 재계산</p>
        )}
      </div>
      </Fold>

      {isDesktop ? (
        /* 데스크톱: 접지 않는 고정 카드. 접기 버튼 대신 제목 오른쪽에
           방법 탭 비교 링크를 둔다(기존 onSeeWays 핸들러 재사용). */
        <section className="fold home-paths">
          <div className="fold-head home-paths-head">
            <span className="fold-title">다른 경로 보기</span>
            <button
              type="button"
              className="text-btn home-paths-link"
              onClick={p.onSeeWays}
            >
              방법에서 비교 ›
            </button>
            <span className="fold-summary">{pathsSummary}</span>
          </div>
          <div className="fold-body">{pathsBody}</div>
        </section>
      ) : (
        <Fold
          className="home-paths"
          title="다른 경로 보기"
          summary={pathsSummary}
        >
          {pathsBody}
        </Fold>
      )}
    </section>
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

/* ---------- 내 정보 ---------- */

interface ConditionsProps {
  conditions: Conditions;
  conditionsSource: ConditionsSource;
  exampleFields: ExampleField[];
  prefs: SearchPrefs;
  ceiling: number;
  /** 데스크톱 오른쪽 결론 카드용 홈 결론 문장(guide 그대로, 표시만) */
  guideHeadline: string;
  /** 결론 문장 핵심 구절 하이라이트용(홈 히어로와 같은 MarkedHeadline) */
  guideDecisive: string;
  affordableCount: number;
  borderlineCount: number;
  candidateCount: number;
  candidateKind: string;
  draft: { conditions: Conditions; prefs: SearchPrefs; touched?: ExampleField[] } | null;
  /** 주소(#/me/<시트>/<필드>)가 정하는 열린 시트와 포커스 필드 (④) */
  sheet: MeSheet | null;
  field: string | null;
  onSheetChange: (sheet: MeSheet | null) => void;
  /** 줄 클릭: 그 칸 주소(#/me/<시트>/<필드>)로 바로 */
  onFieldChange: (sheet: MeSheet, field: string) => void;
  fitInput: FitInput;
  stations?: StationTuple[];
  onFitChange: (next: FitInput) => void;
  onDraftChange: (
    next: { conditions: Conditions; prefs: SearchPrefs; touched?: ExampleField[] } | null,
  ) => void;
  onApply: (
    nextConditions: Conditions,
    nextPrefs: SearchPrefs,
    touched: ExampleField[],
  ) => void;
  /** 맨 아래 '한 문장으로 한 번에 넣기' → consult 시트 */
  onConsult: () => void;
  /** '찾는 지역' 줄 → 검색 조건 시트 */
  onOpenRegion: () => void;
}

/** 내 정보 요약 행: 한 줄 요약 → 눌러서 시트 입력. */
function MeRow(p: {
  title: string;
  summary: string;
  sub?: string;
  action: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="me-row" onClick={p.onClick}>
      <span className="me-row-main">
        <span className="me-row-title">{p.title}</span>
        <span className="me-row-summary">{p.summary}</span>
        {p.sub && <span className="me-row-sub">{p.sub}</span>}
      </span>
      <span className="me-row-action">{p.action ? `${p.action} ›` : "›"}</span>
    </button>
  );
}

/**
 * 조건 편집은 초안으로만 바뀐다. "이 조건 적용하기"를 눌러야
 * 홈 결론·후보·지도·가이드에 반영되고, 적용 요약이 뜬다.
 */
function ConditionsTab(p: ConditionsProps) {
  const isDesktop = useMediaQuery();
  const draft = p.draft?.conditions ?? resolveConditions(p.conditions);
  const draftPrefs = p.draft?.prefs ?? p.prefs;
  // 예시와 같은 숫자를 직접 넣어도 내 숫자로 적용할 수 있게, 넣은 칸을 기억한다
  const touched = p.draft?.touched ?? [];
  const setDraft = (
    next: Conditions | ((prev: Conditions) => Conditions),
    key?: ExampleField,
  ) => {
    const value =
      typeof next === "function"
        ? (next as (prev: Conditions) => Conditions)(resolveConditions(draft))
        : next;
    p.onDraftChange({
      conditions: value,
      prefs: draftPrefs,
      touched: key && !touched.includes(key) ? [...touched, key] : touched,
    });
  };
  const c = resolveConditions(draft);
  const isExample = p.conditionsSource === "example";
  const dirty =
    JSON.stringify(c) !== JSON.stringify(resolveConditions(p.conditions)) ||
    JSON.stringify(draftPrefs) !== JSON.stringify(p.prefs) ||
    touched.some((key) => p.exampleFields.includes(key));
  const draftDiagnosis = diagnose(c);
  // 입력 오류가 있는 칸들 — 적용 바(④)를 비활성으로 막는다.
  const [fieldErrors, setFieldErrors] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [fieldResetKey, setFieldResetKey] = useState(0);
  const onFieldValidity = (fieldId: string, valid: boolean) =>
    setFieldErrors((prev) => {
      if (valid === !prev.has(fieldId)) return prev;
      const next = new Set(prev);
      if (valid) next.delete(fieldId);
      else next.add(fieldId);
      return next;
    });
  const hasFieldError = fieldErrors.size > 0;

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
  // 비금액 칸 상한: 정상 범위를 막지 않는 선에서만 오류로 알린다.
  const optCap = (
    key: OptNumKey,
    unit: string,
    money: boolean,
  ): { max: number; maxMessage: string } =>
    money
      ? { max: MAX_MONEY_MAN, maxMessage: MAX_MONEY_MESSAGE }
      : key === "ageYears"
        ? { max: 150, maxMessage: "150세를 넘게 입력할 수 없어요." }
        : key === "marriageYears"
          ? { max: 100, maxMessage: "100년을 넘게 입력할 수 없어요." }
          : { max: 100, maxMessage: `100${unit}를 넘게 입력할 수 없어요.` };
  const optField = (
    key: OptNumKey,
    label: string,
    hint: string,
    unit = "만원",
    money = true,
  ) => (
    <AmountField
      key={`${key}-${fieldResetKey}`}
      fieldId={key}
      dataField={key}
      label={label}
      hint={hint}
      unit={unit}
      value={c[key]}
      decimal
      {...optCap(key, unit, money)}
      eokText={
        money && c[key] !== undefined && c[key] >= 10_000
          ? formatMan(c[key])
          : undefined
      }
      onChange={(value) => setDraft({ ...c, [key]: value })}
      onValidityChange={onFieldValidity}
      className="fx-row"
    />
  );
  const reqField = (
    key: "cashMan" | "incomeMan" | "existingDebtMan" | "monthlySavingMan",
    label: string,
    hint: string,
  ) => (
    <AmountField
      key={`${key}-${fieldResetKey}`}
      fieldId={key}
      dataField={key}
      label={label}
      hint={hint}
      unit="만원"
      value={c[key]}
      emptyValue={0}
      max={MAX_MONEY_MAN}
      maxMessage={MAX_MONEY_MESSAGE}
      integerMessage="만원 단위 정수만 입력할 수 있어요."
      eokText={c[key] >= 10_000 ? formatMan(c[key]) : undefined}
      onChange={(value) =>
        setDraft(
          { ...c, [key]: value ?? 0 },
          key === "cashMan" || key === "incomeMan" ? key : undefined,
        )
      }
      onValidityChange={onFieldValidity}
      className="fx-row"
    />
  );

  const cash = cashBreakdown(c);
  const combined = combinedIncomeOf(c);
  const combinedSource = combinedIncomeSource(c);
  // 유형 연동 노출: 전세 거주면 반환액, 기존 보유면 매도 순현금을 먼저.
  // 다른 유형도 입력값이 있으면 계속 보여준다(숨기면 값이 사라진 것처럼 보임).
  const showJeonseReturn =
    c.userType === "jeonse" || (c.jeonseReturnMan ?? 0) > 0 || c.userType === undefined ||
    p.field === "jeonseReturnMan";
  const showHomeSale =
    c.userType === "owner" || (c.homeSaleNetMan ?? 0) > 0 || c.userType === undefined ||
    p.field === "homeSaleNetMan";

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

  // 시트 열림은 주소가 정한다(#/me/<시트>/<필드>). 행 클릭(열기)은 주소
  // 이동이고, 닫기(null)는 히스토리를 쌓지 않는다(closeMeSheet).
  const meSheet = p.sheet;
  const setMeSheet = p.onSheetChange;
  // 필드 주소 착지: 시트가 열린 뒤 해당 입력칸으로 스크롤·포커스한다.
  // 초안→적용 흐름은 그대로다(포커스만 옮기고 값은 바꾸지 않는다).
  useEffect(() => {
    if (meSheet && p.field) focusInputField(p.field);
  }, [meSheet, p.field]);
  const qualTotal = 9;
  const qualEmpty = [
    c.marriageStatus,
    c.ageYears,
    // 미혼은 부부 소득이 없다. 본인 소득이 곧 합산이다
    c.marriageStatus === "unmarried" ? c.incomeMan : combined,
    c.netAssetsMan,
    c.homeCount,
    c.newlywed,
    c.childCount,
    c.temporaryTwoHome,
    c.dualIncome,
  ].filter((v) => v === undefined).length;
  const applyBar =
    dirty || hasFieldError ? (
      <div className="apply-cta" role="status">
        {hasFieldError && (
          <p className="apply-cta-note">
            입력 오류를 고치면 적용할 수 있어요.
          </p>
        )}
        <button
          type="button"
          className="btn primary"
          disabled={hasFieldError}
          onClick={() => {
            p.onApply(c, draftPrefs, touched);
            setMeSheet(null);
          }}
        >
          바꾼 값 적용하기 · 상한 {formatMan(p.ceiling)} →{" "}
          {formatMan(draftDiagnosis.ceilingMan)}
        </button>
        <button
          type="button"
          className="apply-cta-undo"
          onClick={() => {
            p.onDraftChange(null);
            setFieldErrors(new Set());
            setFieldResetKey((v) => v + 1);
          }}
        >
          되돌리기
        </button>
      </div>
    ) : null;

  // 줄 목록 표시값은 초안 기준이다. 적용 전 바뀐 줄만 표시한다.
  const applied = resolveConditions(p.conditions);
  const changed = (key: "cashMan" | "incomeMan" | "monthlySavingMan" | "existingDebtMan" | "userType") =>
    c[key] !== applied[key];
  const regionChanged =
    JSON.stringify(draftPrefs.districts) !== JSON.stringify(p.prefs.districts) ||
    draftPrefs.sido !== p.prefs.sido;
  // 직접 넣지 않은 한 달 저축(예시·미입력 기본값)은 가정이라고 표시한다.
  const savingAssumed =
    (isExample || p.conditions.monthlySavingMan === undefined) &&
    !changed("monthlySavingMan");
  const exampleTag = (key: ExampleField) =>
    p.exampleFields.includes(key) && !touched.includes(key) && !changed(key) ? (
      <StatusChip tone="warn">예시</StatusChip>
    ) : undefined;
  const workValue =
    p.fitInput.workMine && p.fitInput.workSpouse
      ? `${stationDisplayName(p.fitInput.workMine.name)} · ${stationDisplayName(p.fitInput.workSpouse.name)}`
      : p.fitInput.workMine || p.fitInput.workSpouse
        ? `${stationDisplayName((p.fitInput.workMine ?? p.fitInput.workSpouse)!.name)} · 한쪽 비어 있음`
        : "비어 있음";
  const goField = (sheet: MeSheet, field: string) =>
    p.onFieldChange(sheet, field);

  return (
    <section aria-label="내 정보">
      <h2 className="me-title-big">내 정보</h2>
      <p className="me-sub-line">
        두 분 숫자와 상황 입력. 바꾸면 결론이 바로 다시 계산돼요.
        {isExample ? ` ${moneySourceLabel(p.exampleFields)} 적용 중.` : ""}
      </p>

      <div className="me-grid">
      <div className="me-list">
      <ListGroup label="돈">
        <ListRow
          name="모아둔 현금"
          value={formatMan(c.cashMan)}
          tag={exampleTag("cashMan")}
          changed={changed("cashMan")}
          onClick={() => goField("money", "cashMan")}
        />
        <ListRow
          name="한 해 소득"
          value={formatMan(c.incomeMan)}
          tag={exampleTag("incomeMan")}
          changed={changed("incomeMan")}
          onClick={() => goField("money", "incomeMan")}
        />
        <ListRow
          name="한 달 저축"
          value={formatMan(c.monthlySavingMan)}
          tag={
            savingAssumed ? <StatusChip tone="warn">가정</StatusChip> : undefined
          }
          changed={changed("monthlySavingMan")}
          onClick={() => goField("money", "monthlySavingMan")}
        />
        <ListRow
          name="기존 대출"
          value={c.existingDebtMan > 0 ? formatMan(c.existingDebtMan) : "없음"}
          changed={changed("existingDebtMan")}
          onClick={() => goField("money", "existingDebtMan")}
        />
      </ListGroup>

      <ListGroup label="상황">
        <ListRow
          name="상황"
          value={c.userType ? userTypeLabel(c.userType) : "비어 있음"}
          empty={!c.userType}
          changed={changed("userType")}
          onClick={() => goField("situation", "userType")}
        />
        <ListRow
          name="찾는 지역"
          value={districtLabel(draftPrefs.districts, draftPrefs.sido ?? "seoul")}
          changed={regionChanged}
          onClick={p.onOpenRegion}
        />
        <ListRow
          name="두 직장역"
          value={workValue}
          empty={!p.fitInput.workMine && !p.fitInput.workSpouse}
          onClick={() => goField("qual", "workMine")}
        />
        <ListRow
          name="혼인신고"
          value={
            p.fitInput.marriageRegistered === true
              ? "신고 완료"
              : p.fitInput.marriageRegistered === false
                ? "아직 전"
                : p.conditions.marriageStatus === "unmarried"
                  ? "미혼"
                  : "비어 있음"
          }
          empty={
            p.fitInput.marriageRegistered === undefined &&
            p.conditions.marriageStatus !== "unmarried"
          }
          onClick={() => goField("qual", "marriageRegistered")}
        />
      </ListGroup>

      <ListGroup label="대출 자격">
        <ListRow
          name={`${qualTotal}개 중 ${qualTotal - qualEmpty}개 채움`}
          value={<span className="qual-fill">채우기</span>}
          sub={
            <span className="list-row-sub">
              <span
                className="qual-bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={qualTotal}
                aria-valuenow={qualTotal - qualEmpty}
                aria-label={`대출 자격 ${qualTotal}개 중 ${qualTotal - qualEmpty}개 채움`}
              >
                <span
                  style={{
                    width: `${((qualTotal - qualEmpty) / qualTotal) * 100}%`,
                  }}
                />
              </span>
            </span>
          }
          onClick={() => setMeSheet("qual")}
        />
      </ListGroup>

      <button
        type="button"
        className="text-btn me-consult-link"
        onClick={p.onConsult}
      >
        한 문장으로 한 번에 넣기 ›
      </button>
      </div>
      {isDesktop && (
        <aside aria-label="지금 결론" className="me-aside">
          <p className="me-aside-label">
            지금 숫자로 본 결론{isExample ? " · 예시 숫자 기준" : ""}
          </p>
          <p className="me-aside-headline">
            <MarkedHeadline headline={p.guideHeadline} />
          </p>
          <div className="me-aside-ceiling">
            <span className="me-aside-ceiling-label">살 수 있는 상한</span>
            <CountUpMan className="me-aside-ceiling-num" valueMan={p.ceiling} />
          </div>
          <p className="me-aside-decisive">{p.guideDecisive}</p>
        </aside>
      )}
      </div>

      {meSheet === "money" && (
        <Sheet label="내 돈 바꾸기" ownHistory onClose={() => setMeSheet(null)}>
          <SheetHead title="내 돈" onClose={() => setMeSheet(null)} />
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
            <p className="section-note">현금·소득·기존대출·월저축 네 가지만 넣으면 살 수 있는 집 값이 나와요.</p>
      <div className="card">
        <p className="section-note" style={{ marginTop: 0 }}>
          {dirty
            ? "바꾼 값은 아래 적용 버튼을 눌러야 반영돼요."
            : isExample
              ? "예시 숫자 적용 중. 내 숫자로 바꾸면 상한 변화와 적용 버튼이 표시돼요. 예시와 금액이 같아도 지우고 다시 넣으면 적용할 수 있어요."
              : "숫자를 바꾸면 아래에 상한 변화와 적용 버튼이 나와요. 눌러야 반영돼요."}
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
              "만기·이사 시 반환 · 잔금일 전 수령 가능 시에만 포함",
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
              "매도가에서 대출 상환·세금·비용을 뺀 돈. 매도 잔금일 이후 사용 가능",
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

        <p className="field-label" style={{ marginTop: 0 }}>
          소득
          <span className="field-hint">매수 상한은 본인 기준 · 정책·전세대출은 합산 기준</span>
        </p>
        {reqField(
          "incomeMan",
          "본인 연소득",
          c.incomeType === "business"
            ? "사업소득은 소득금액(순소득) 기준 · 매출 아님"
            : "DSR 대출상한 산정 기준",
        )}
        <div className="chip-row" role="group" aria-label="본인 소득 종류" data-input-field="incomeType">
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
          <p className="section-note" style={{ marginTop: 0, marginBottom: 8 }}>
            사업소득은 종합소득세 신고 소득금액 기준. 매출로 넣으면
            대출상한이 과대평가돼요. 배우자 소득도 같은 기준이에요.
          </p>
        )}
        {optField(
          "spouseIncomeMan",
          "배우자 연소득",
          "합산 자동 계산용 · 없으면 0 입력",
        )}
        <p className="section-note">
          부부합산{" "}
          {combined !== undefined
            ? `${formatMan(combined)} (${combinedSource === "manual" ? "직접 입력" : "본인+배우자 자동"})`
            : "미입력 — 정책·전세대출 합산 판정은 확인 필요 상태"}
          {" · "}직접 입력은 위 자격 정보에서 변경할 수 있어요.
        </p>
        {reqField("existingDebtMan", "기존 대출", "종류에 따라 차감이 달라요")}
        {reqField("monthlySavingMan", "월 저축 가능액", "저축 후 사기 도달 기간 계산")}
      </div>

      <Fold
        key={p.field ?? "none"}
        title="더 정확하게"
        summary="전제·기존대출 종류·방공제 면제 — 몰라도 계산 가능"
        defaultOpen={
          p.field === "existingDebtType" ||
          p.field === "existingDebtLimitMan" ||
          p.field === "bangGongjeExempt" ||
          p.field === "bangGongjeRooms" ||
          p.field === "hasJeonseLoan"
        }
      >
        <div className="card" style={{ margin: 0 }}>
        <p className="field-label" style={{ marginTop: 0 }}>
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
        <p className="section-note">
          ✓ 켜짐 = 지금 계산에 들어간 전제. 규제지역은 대출 한도가 더
          빡빡한 지역, 생애최초는 처음 집 사는 사람 우대(배우자 포함 세대원
          전원 무소유 이력일 때만), 서민·실수요는 합산소득 9,000만·가격 8억
          이하 무주택 우대. 지역 선택 시 규제 여부 자동 반영.
        </p>
        <p className="field-label" style={{ marginTop: 0 }}>
          기존대출 종류
          <span className="field-hint">
            기존대출이 새 대출 한도를 줄이는 정도.{" "}
            {draftDiagnosis.debtDeduction.note}
          </span>
        </p>
        <div className="chip-row" role="group" aria-label="기존대출 종류" data-input-field="existingDebtType">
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
        {(c.existingDebtType === "credit" || (c.existingDebtLimitMan ?? 0) > 0 ||
          p.field === "existingDebtLimitMan") && (
          <AmountField
            key={`existingDebtLimitMan-${fieldResetKey}`}
            fieldId="existingDebtLimitMan"
            dataField="existingDebtLimitMan"
            label="마이너스통장 약정한도"
            hint="잔액이 아닌 약정한도 기준 차감"
            unit="만원"
            value={c.existingDebtLimitMan}
            max={MAX_MONEY_MAN}
            maxMessage={MAX_MONEY_MESSAGE}
            integerMessage="만원 단위 정수만 입력할 수 있어요."
            eokText={
              (c.existingDebtLimitMan ?? 0) >= 10_000
                ? formatMan(c.existingDebtLimitMan ?? 0)
                : undefined
            }
            onChange={(value) =>
              setDraft({
                ...c,
                existingDebtLimitMan:
                  value !== undefined && value > 0 ? value : undefined,
              })
            }
            onValidityChange={onFieldValidity}
            className="fx-row"
          />
        )}
        <p className="field-label" style={{ marginTop: 12 }}>
          방공제 면제
          <span className="field-hint">
            방공제: 세입자 보증금을 먼저 떼어 대출 한도에서 빼는 금액.
            MCI·MCG 보증 가입 시 면제 가능. 확인된 경우에만 선택
          </span>
        </p>
        <div className="chip-row" role="group" aria-label="방공제 면제 여부" data-input-field="bangGongjeExempt">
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
        <p className="field-label" style={{ marginTop: 0 }}>
          방공제 방 수
          <span className="field-hint">아파트 1개 · 다가구·다세대는 방 수만큼</span>
        </p>
        <div className="chip-row" role="group" aria-label="방공제 방 수" data-input-field="bangGongjeRooms">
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
        <p className="field-label" style={{ marginTop: 0 }}>
          전세대출 보유
          <span className="field-hint">보유 중이면 규제지역 3억 초과 아파트 취득 제한</span>
        </p>
        <div className="chip-row" role="group" aria-label="전세대출 보유 여부" data-input-field="hasJeonseLoan">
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
          {applyBar}
        </Sheet>
      )}
      {meSheet === "situation" && (
        <Sheet label="상황 바꾸기" ownHistory onClose={() => setMeSheet(null)}>
          <SheetHead title="상황" onClose={() => setMeSheet(null)} />
            <div className="card">
        <div className="chip-row" role="group" aria-label="사용자 유형" style={{ marginBottom: 0 }} data-input-field="userType">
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
            : "고르면 경로 순서·추천·기본값이 맞춰져요. 안 골라도 사용할 수 있어요."}
        </p>
      </div>
          {applyBar}
        </Sheet>
      )}
      {meSheet === "qual" && (
        <Sheet label="자격 정보 채우기" ownHistory onClose={() => setMeSheet(null)}>
          <SheetHead title="자격 정보" onClose={() => setMeSheet(null)} />
            <p className="section-note">
        전세대출·정책대출·청년월세 판정이 이 값을 함께 써요.
      </p>
      <div className="card">
        <FitInputsEditor
          value={p.fitInput}
          stations={p.stations}
          onChange={p.onFitChange}
        />
        <p className="field-label" style={{ marginTop: 16 }}>
          혼인 상태
          <span className="field-hint">신혼 버팀목·서울시 이자지원·청년월세 판정용</span>
        </p>
        <div className="chip-row" role="group" aria-label="혼인 상태" data-input-field="marriageStatus">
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
              onClick={() => {
                if (c.marriageStatus !== chip.value)
                  setDraft(withMarriage(c, chip.value));
              }}
            >
              {chip.label}
            </button>
          ))}
        </div>
        {(c.marriageStatus === "married" || p.field === "marriageYears") &&
          optField("marriageYears", "혼인기간", "신혼 버팀목은 혼인 7년 이내", "년", false)}
        {optField("ageYears", "나이", "청년전용·청년월세는 만 19~34세", "세", false)}
        {optField(
          "combinedIncomeMan",
          "부부합산 소득 직접 입력",
          combinedSource === "auto"
            ? `비우면 본인+배우자 ${formatMan(combined as number)} 자동 계산을 써요`
            : "정책·전세대출 판정 기준 · 비우면 본인+배우자 자동 계산",
        )}
        {optField("netAssetsMan", "순자산", withExpiredFactNotice(fillFactPlaceholders(`버팀목 상한 {${netAssetCapFactId()}} · 청년월세 자산 요건`), [netAssetCapFactId()]), "만원")}
        {optField("homeCount", "주택 수", "1채 이상이면 정책 전세대출 불가 쪽", "채", false)}
        <p className="field-label" style={{ marginTop: 12 }}>
          정책대출 소득 상향 요건
          <span className="field-hint">
            신혼(혼인 7년 이내)·자녀 수 기준 보금자리 상향·신혼 1인 소득특례 판정
          </span>
        </p>
        <div className="chip-row" role="group" aria-label="신혼 여부" data-input-field="newlywed">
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
          fillFactPlaceholders(
            "보금자리 1자녀 {fact:bogeumjari.income-cap.one-child}·2자녀 이상 {fact:bogeumjari.income-cap.two-children}, 디딤돌 신혼·2자녀 한도 {fact:didimdol.loan-limit.raised}원",
          ),
          "명",
          false,
        )}
        <div className="chip-row" role="group" aria-label="일시적 2주택 여부" data-input-field="temporaryTwoHome">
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
        <div className="chip-row" role="group" aria-label="맞벌이 여부" style={{ marginBottom: 0 }} data-input-field="dualIncome">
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
            ? `보증금 ${formatMan(c.jeonseDepositMan)} · 상품 5개 판정 · 자격은 위 입력 공유`
            : "상품 5개 판정 · 자격 정보는 위에서 입력"
        }
      >
        <JeonseLoanSection
          conditions={c}
          onChange={(next) => setDraft(next)}
          onValidityChange={onFieldValidity}
          fieldResetKey={fieldResetKey}
        />
      </Fold>
          {applyBar}
        </Sheet>
      )}
      {!meSheet && applyBar}
    </section>
  );
}
