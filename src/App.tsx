import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import {
  ceilingMan,
  DEFAULT_CONDITIONS,
  dsrCapMan,
  evaluateCandidate,
  formatMan,
  type Conditions,
} from "./calc";
import { CONDITION_CHIPS, SEED_CANDIDATES, type Candidate } from "./data";
import { FindPanel } from "./addCandidate";
import { GuideCards, type GuidePath } from "./guide";
import { Fold } from "./ui";
import { LoanDashboard } from "./loan";
import { CandidateDetail } from "./detail";
import {
  CompareTable,
  JourneyChecklist,
  JudgmentReport,
  loadMarks,
  SaveExcludeButtons,
  type CandidateMark,
} from "./compare";
import { Consult } from "./consult";
import { FactorLibrary } from "./factors";
import { Simulator } from "./simulate";

type Tab = "today" | "map" | "candidates" | "conditions";

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "today", label: "가이드", icon: "M3 11.5 12 4l9 7.5M5.5 10v9h13v-9M9.5 19v-5h5v5" },
  { id: "map", label: "지도", icon: "M12 21s-6.5-5.4-6.5-10.2A6.5 6.5 0 0 1 12 4a6.5 6.5 0 0 1 6.5 6.8C18.5 15.6 12 21 12 21Zm0-8.2a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6Z" },
  { id: "candidates", label: "후보", icon: "M5 20V9m7 11V4m7 16v-8" },
  { id: "conditions", label: "내 조건", icon: "M12 12.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8c.8-3.2 3.6-5 7-5s6.2 1.8 7 5" },
];

const STORAGE_KEY = "home-guide:v1";

interface SavedState {
  conditions: Conditions;
  chips: string[];
  customCandidates?: Candidate[];
}

function loadSaved(): SavedState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedState>;
    if (!parsed.conditions) return null;
    return {
      conditions: { ...DEFAULT_CONDITIONS, ...parsed.conditions },
      chips: Array.isArray(parsed.chips) ? parsed.chips : [...CONDITION_CHIPS],
      customCandidates: Array.isArray(parsed.customCandidates) ? parsed.customCandidates : [],
    };
  } catch {
    return null;
  }
}

/**
 * /api/state 후보 형태(worker/README-api.md):
 * { id, name, priceManwon, areaM2, address, stationWalkMin, gapPercent,
 *   source, sourceId, lat|null, lng|null, triage, stage }
 * 상세·강점·약점은 API에 없으므로 같은 id의 시드에서 가져오고,
 * 가격·좌표 등 수치 필드는 API 값을 우선한다.
 */
function adaptApiCandidate(value: unknown): Candidate | null {
  if (typeof value !== "object" || value === null) return null;
  const c = value as Record<string, unknown>;
  if (typeof c.id !== "string" || typeof c.priceManwon !== "number") return null;
  const seed = SEED_CANDIDATES.find((s) => s.id === c.id);
  const num = (v: unknown, fallback: number) => (typeof v === "number" ? v : fallback);
  const str = (v: unknown, fallback: string) => (typeof v === "string" ? v : fallback);
  const base: Candidate =
    seed ??
    ({
      id: c.id,
      name: str(c.name, c.id),
      priceMan: c.priceManwon,
      areaSqm: num(c.areaM2, 0),
      address: str(c.address, ""),
      stationWalkMin: num(c.stationWalkMin, 0),
      gapPct: num(c.gapPercent, 0),
      lastTradeMan: 0,
      lastTradeDate: "미확인",
      builtYear: 0,
      orientation: "",
      floor: "",
      strength: "서버 등록 후보",
      weakness: "상세 미입력",
      detail: {
        verdict: "서버에서 불러온 후보. 상세 분석 미입력.",
        priceBasis: "실거래 근거 미입력.",
        neighborhood: str(c.address, ""),
        risk: "미확인.",
        nextAction: "상세 분석 입력 필요.",
      },
      source: str(c.source, ""),
      sourceId: str(c.sourceId, ""),
    } satisfies Candidate);
  return {
    ...base,
    name: seed ? base.name : str(c.name, base.name),
    priceMan: c.priceManwon,
    areaSqm: num(c.areaM2, base.areaSqm),
    address: str(c.address, base.address),
    stationWalkMin: num(c.stationWalkMin, base.stationWalkMin),
    gapPct: num(c.gapPercent, base.gapPct),
    source: str(c.source, base.source),
    sourceId: str(c.sourceId, base.sourceId),
    lat: typeof c.lat === "number" ? c.lat : undefined,
    lng: typeof c.lng === "number" ? c.lng : undefined,
  };
}

export default function App() {
  const [tab, setTab] = useState<Tab>("today");
  const [baseCandidates, setBaseCandidates] = useState<Candidate[]>(SEED_CANDIDATES);
  const [customCandidates, setCustomCandidates] = useState<Candidate[]>([]);
  const candidates = useMemo(
    () => [...baseCandidates, ...customCandidates],
    [baseCandidates, customCandidates],
  );
  const [dataSource, setDataSource] = useState<"seed" | "api">("seed");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const saved = useMemo(loadSaved, []);
  const [conditions, setConditions] = useState<Conditions>(
    saved?.conditions ?? DEFAULT_CONDITIONS,
  );
  const [chips, setChips] = useState<string[]>(saved?.chips ?? [...CONDITION_CHIPS]);
  const [showFind, setShowFind] = useState(false);
  const [guidePath, setGuidePath] = useState<GuidePath | null>(null);
  const [marks, setMarks] = useState<Record<string, CandidateMark>>(() => loadMarks());
  const visibleCandidates = useMemo(
    () => candidates.filter((c) => marks[c.id] !== "excluded"),
    [candidates, marks],
  );
  const excludedCandidates = candidates.filter((c) => marks[c.id] === "excluded");
  useEffect(() => {
    if (saved?.customCandidates?.length) setCustomCandidates(saved.customCandidates);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // /api/state 시도 → 실패하면 시드 데이터 유지.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/state")
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json() as Promise<unknown>;
      })
      .then((json) => {
        if (cancelled) return;
        const root = (json ?? {}) as Record<string, unknown>;
        const state = (root.state ?? root) as Record<string, unknown>;
        const list = state.candidates;
        if (Array.isArray(list) && list.length > 0) {
          const adapted = list
            .map(adaptApiCandidate)
            .filter((c): c is Candidate => c !== null);
          if (adapted.length > 0) {
            setBaseCandidates(adapted);
            setDataSource("api");
          }
        }
        // profile: { cashManwon, incomeManwon, debtManwon }
        // 이 기기에 저장된 입력값이 있으면 그쪽을 우선한다.
        const profile = state.profile as Record<string, unknown> | undefined;
        if (profile && !saved) {
          const num = (v: unknown, fallback: number) =>
            typeof v === "number" ? v : fallback;
          setConditions({
            cashMan: num(profile.cashManwon, DEFAULT_CONDITIONS.cashMan),
            incomeMan: num(profile.incomeManwon, DEFAULT_CONDITIONS.incomeMan),
            existingDebtMan: num(profile.debtManwon, DEFAULT_CONDITIONS.existingDebtMan),
          });
        }
      })
      .catch(() => {
        /* 시드 폴백: 아무것도 하지 않는다 */
      });
    return () => {
      cancelled = true;
    };
    // saved는 최초 1회만 본다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ conditions, chips, customCandidates }),
      );
    } catch {
      /* 저장 실패는 무시 */
    }
  }, [conditions, chips, customCandidates]);

  const cap = dsrCapMan(conditions.incomeMan);
  const ceiling = ceilingMan(conditions.cashMan, cap);

  const evaluated = useMemo(
    () =>
      visibleCandidates.map((candidate) => ({
        candidate,
        eval: evaluateCandidate(candidate.priceMan, conditions),
      })),
    [visibleCandidates, conditions],
  );
  const affordableCount = evaluated.filter((e) => e.eval.affordable).length;
  const cheapest = [...evaluated].sort(
    (a, b) => a.eval.shortfallMan - b.eval.shortfallMan,
  )[0];
  const byShortfall = [...evaluated].sort(
    (a, b) => a.eval.shortfallMan - b.eval.shortfallMan,
  );

  const openCandidate = (id: string) => {
    setExpandedId(id);
    setTab("candidates");
  };

  // 추가·선택한 후보 상세로 스크롤
  useEffect(() => {
    if (!expandedId || tab !== "candidates") return;
    const t = setTimeout(() => {
      document.getElementById(`candidate-${expandedId}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
    return () => clearTimeout(t);
  }, [expandedId, tab]);

  return (
    <div className="app">
      {tab !== "map" && (
        <header className="topbar">
          <div className="topbar-inner">
            <h1>집 가이드</h1>
            <span className="source-badge">
              {dataSource === "api" ? "서버 연동" : "예시 데이터"}
            </span>
          </div>
        </header>
      )}

      <main className={tab === "map" ? "main map-main" : "main"}>
        {tab === "today" && (
          <TodayTab
            affordableCount={affordableCount}
            ceiling={ceiling}
            cashMan={conditions.cashMan}
            cap={cap}
            cheapestName={cheapest?.candidate.name ?? "-"}
            cheapestRequired={cheapest?.eval.requiredCashMan ?? 0}
            cheapestShortfall={cheapest?.eval.shortfallMan ?? 0}
            candidateCount={candidates.length}
            onSeeCandidates={() => setTab("candidates")}
            onPath={(path) => setGuidePath((prev) => (prev === path ? null : path))}
            activePath={guidePath}
          />
        )}
        {tab === "today" && guidePath && (
          <GuideCards key={guidePath} initialPath={guidePath} />
        )}
        {tab === "today" && (
          <Fold title="대출 대시보드" summary="한도·금리·서류·타임라인">
            <LoanDashboard />
          </Fold>
        )}

        {tab === "map" && (
          <MapTab candidates={visibleCandidates} conditions={conditions} onOpen={openCandidate} />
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
              <FindPanel
                chips={chips}
                conditions={conditions}
                existing={candidates}
                onAdd={(c) => {
                  setCustomCandidates((prev) => [...prev, c]);
                  setExpandedId(c.id);
                  setShowFind(false);
                }}
              />
            )}
            <p className="section-note">부족액 적은 순</p>
            {excludedCandidates.length > 0 && (
              <p className="section-note">
                제외한 후보 {excludedCandidates.length}곳 ({excludedCandidates.map((c) => c.name).join(", ")}){" "}
                <button
                  type="button"
                  className="expand-btn"
                  onClick={() => {
                    const next = { ...marks };
                    excludedCandidates.forEach((c) => delete next[c.id]);
                    try { localStorage.setItem("home-guide:marks", JSON.stringify(next)); } catch { /* 무시 */ }
                    setMarks(next);
                  }}
                >
                  되돌리기
                </button>
              </p>
            )}
            <div className="card-list">
              {byShortfall.map(({ candidate, eval: ev }) => (
                <CandidateCard
                  key={candidate.id}
                  candidate={candidate}
                  loanMan={ev.loanMan}
                  requiredCashMan={ev.requiredCashMan}
                  shortfallMan={ev.shortfallMan}
                  affordable={ev.affordable}
                  expanded={expandedId === candidate.id}
                  onToggle={() =>
                    setExpandedId(expandedId === candidate.id ? null : candidate.id)
                  }
                  conditions={conditions}
                  onMarkChange={() => setMarks(loadMarks())}
                  onDelete={
                    candidate.id.startsWith("custom-")
                      ? () => {
                          if (!window.confirm(`${candidate.name} 후보를 삭제할까요?`)) return;
                          setCustomCandidates((prev) =>
                            prev.filter((c) => c.id !== candidate.id),
                          );
                          try {
                            localStorage.removeItem(`home-guide:journey:${candidate.id}`);
                            const next = { ...marks };
                            delete next[candidate.id];
                            localStorage.setItem("home-guide:marks", JSON.stringify(next));
                            setMarks(next);
                          } catch { /* 무시 */ }
                          if (expandedId === candidate.id) setExpandedId(null);
                        }
                      : undefined
                  }
                />
              ))}
            </div>
            <Fold title="비교표" summary={`${visibleCandidates.length}곳 한눈에`}>
              <CompareTable candidates={visibleCandidates} conditions={conditions} />
            </Fold>
            <Fold title="판단 리포트" summary="복사해서 공유">
              <JudgmentReport candidates={visibleCandidates} conditions={conditions} />
            </Fold>
          </section>
        )}

        {tab === "conditions" && (
          <>
          <ConditionsTab
            conditions={conditions}
            onChange={setConditions}
            chips={chips}
            onToggleChip={(chip) =>
              setChips((prev) =>
                prev.includes(chip) ? prev.filter((c) => c !== chip) : [...prev, chip],
              )
            }
            ceiling={ceiling}
            cap={cap}
            affordableCount={affordableCount}
            cheapestName={cheapest?.candidate.name ?? "-"}
            cheapestRequired={cheapest?.eval.requiredCashMan ?? 0}
            cheapestShortfall={cheapest?.eval.shortfallMan ?? 0}
          />
          <Fold title="대출 대시보드" summary="한도·금리·서류·타임라인">
            <LoanDashboard />
          </Fold>
          <Fold title="조건 시뮬레이터" summary="현금·소득 바꿔보기">
            <Simulator />
          </Fold>
          <Fold title="조건 상담" summary="문장으로 조건 입력">
            <Consult />
          </Fold>
          <Fold title="팩터 219개" summary="집값·살기 요인 검색">
            <FactorLibrary />
          </Fold>
          </>
        )}
      </main>

      <nav className="tabbar" aria-label="주요 탭">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={tab === t.id ? "tab active" : "tab"}
            aria-current={tab === t.id ? "page" : undefined}
            onClick={() => setTab(t.id)}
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
  cashMan: number;
  cap: number;
  cheapestName: string;
  cheapestRequired: number;
  cheapestShortfall: number;
  candidateCount: number;
  onSeeCandidates: () => void;
  onPath: (path: GuidePath) => void;
  activePath: GuidePath | null;
}

function TodayTab(p: TodayProps) {
  const paths: { id: GuidePath; name: string; verdict: string; ok: boolean; number: string }[] = [
    {
      id: "now",
      name: "지금 사기",
      verdict: p.affordableCount > 0 ? "가능" : "불가",
      ok: p.affordableCount > 0,
      number: `${p.affordableCount}곳`,
    },
    {
      id: "save",
      name: "저축 후 사기",
      verdict: "현실적",
      ok: true,
      number: `부족 ${formatMan(p.cheapestShortfall)}`,
    },
    {
      id: "jeonse",
      name: "전세 먼저",
      verdict: "검토",
      ok: false,
      number: `현금 ${formatMan(p.cashMan)}`,
    },
    {
      id: "cheongyak",
      name: "청약",
      verdict: "장기",
      ok: false,
      number: "자격 확인",
    },
  ];

  return (
    <section aria-label="오늘의 결론">
      <p className="conclusion">
        후보 {p.candidateCount}곳 중 지금 살 수 있는 곳 {p.affordableCount}곳
      </p>
      <div className="hero">
        <p className="hero-label">매수 상한</p>
        <p className="hero-big">{formatMan(p.ceiling)}</p>
        <p className="hero-bottleneck">
          병목 <strong>현금</strong> · 가장 가까운 곳 부족 {formatMan(p.cheapestShortfall)}
        </p>
      </div>

      <button type="button" className="btn primary next-cta" onClick={p.onSeeCandidates}>
        다음 행동 · 후보 {p.candidateCount}곳 보기
      </button>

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
            <span className="path-number">{path.number}</span>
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
  shortfallMan: number;
  affordable: boolean;
  expanded: boolean;
  onToggle: () => void;
  onDelete?: () => void;
  conditions?: Conditions;
  onMarkChange?: () => void;
}

function CandidateCard(p: CardProps) {
  const c = p.candidate;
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
        <span className={p.affordable ? "verdict ok" : "verdict"}>
          {p.affordable ? "구매 가능" : "현금 부족"}
        </span>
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
        필요현금 {formatMan(p.requiredCashMan)} · <strong>부족 {formatMan(p.shortfallMan)}</strong>
      </p>

      <p className="strength">
        <span aria-hidden="true">＋</span> {c.strength}
      </p>
      <p className="weakness">
        <span aria-hidden="true">－</span> {c.weakness}
      </p>

      <button
        type="button"
        className="expand-btn"
        aria-expanded={p.expanded}
        onClick={p.onToggle}
      >
        {p.expanded ? "상세 접기" : "상세 펼치기"}
      </button>

      {p.onDelete && (
        <button type="button" className="expand-btn danger" onClick={p.onDelete}>
          이 후보 삭제
        </button>
      )}
      {p.expanded && (
        <>
          <SaveExcludeButtons candidateId={c.id} onChange={p.onMarkChange} />
          <CandidateDetail candidate={c} conditions={p.conditions} onClose={p.onToggle} />
          <JourneyChecklist candidateId={c.id} candidateName={c.name} />
        </>
      )}
    </article>
  );
}

/* ---------- 지도 ---------- */

interface MapProps {
  candidates: Candidate[];
  conditions: Conditions;
  onOpen: (id: string) => void;
}

type Located = Candidate & { lat: number; lng: number };

function formatEok(priceMan: number): string {
  const eok = priceMan / 10_000;
  return `${Number.isInteger(eok) ? eok.toFixed(0) : eok.toFixed(2).replace(/0$/, "")}억`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch,
  );
}

function MapTab({ candidates, conditions, onOpen }: MapProps) {
  const located = useMemo(
    () =>
      candidates.filter(
        (c): c is Located => typeof c.lat === "number" && typeof c.lng === "number",
      ),
    [candidates],
  );
  const unlocated = candidates.filter((c) => c.lat === undefined || c.lng === undefined);
  const [selectedId, setSelectedId] = useState<string | null>(located[0]?.id ?? null);
  const [layers, setLayers] = useState<string[]>([]);
  const [showRest, setShowRest] = useState(false);
  const toggleLayer = (layer: string) =>
    setLayers((prev) => (prev.includes(layer) ? prev.filter((l) => l !== layer) : [...prev, layer]));
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());
  const rowRefs = useRef<Map<string, HTMLLIElement>>(new Map());
  const selectedRef = useRef<string | null>(selectedId);
  selectedRef.current = selectedId;

  const fitAll = () => {
    const map = mapRef.current;
    if (!map || located.length === 0) return;
    const bounds = L.latLngBounds(located.map((c) => [c.lat, c.lng] as [number, number]));
    // 이전 앱처럼 동네 전체가 보이는 축소 줌으로 시작 (선택 시에만 확대)
    map.fitBounds(bounds, { paddingTopLeft: [90, 110], paddingBottomRight: [90, 90], maxZoom: 13 });
  };

  // 지도 초기화 (탭 진입 시 1회)
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const map = L.map(mapElRef.current, { scrollWheelZoom: true, zoomControl: false });
    L.control.zoom({ position: "bottomright" }).addTo(map);
    // 키 불필요 OSM 타일 + CSS 다크 필터(styles.css .leaflet-tile-pane)
    // CARTO dark_all은 API 키 요구 워터마크가 떠서 사용 금지
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      markersRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 핀 동기화
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const seen = new Set<string>();
    located.forEach((c) => {
      seen.add(c.id);
      const selected = c.id === selectedId;
      const icon = L.divIcon({
        className: "price-pin-wrap",
        html: `<div class="price-pin${selected ? " selected" : ""}" aria-label="${escapeHtml(c.name)} ${formatEok(c.priceMan)}"><span class="price-pin-price">${formatEok(c.priceMan)}</span><span class="price-pin-meta">${c.lastTradeMan > 0 ? `괴리 ${c.gapPct >= 0 ? "+" : ""}${c.gapPct}%` : "괴리 미입력"} · 역 ${c.stationWalkMin > 0 ? `${c.stationWalkMin}분` : "도보 미입력"}${c.coordApprox ? " (대략)" : ""}</span></div>`,
        iconSize: selected ? [168, 58] : [152, 52],
        iconAnchor: selected ? [84, 29] : [76, 26],
      });
      const existing = markersRef.current.get(c.id);
      if (existing) {
        existing.setLatLng([c.lat, c.lng]);
        existing.setIcon(icon);
        existing.setZIndexOffset(selected ? 1000 : 0);
      } else {
        const marker = L.marker([c.lat, c.lng], { icon, title: c.name })
          .addTo(map)
          .on("click", () => {
            setSelectedId(c.id);
            map.setView([c.lat, c.lng], Math.max(map.getZoom(), 15), { animate: true });
          });
        markersRef.current.set(c.id, marker);
      }
    });
    markersRef.current.forEach((marker, id) => {
      if (!seen.has(id)) {
        marker.remove();
        markersRef.current.delete(id);
      }
    });
  }, [located, selectedId]);

  // 최초 진입 시 전체 보기
  const fittedRef = useRef(false);
  useEffect(() => {
    if (fittedRef.current || located.length === 0) return;
    fittedRef.current = true;
    fitAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [located]);

  // 선택 시 하단 목록으로 스크롤
  useEffect(() => {
    if (!selectedId) return;
    rowRefs.current.get(selectedId)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedId]);

  const selectAndPan = (c: Located) => {
    setSelectedId(c.id);
    const map = mapRef.current;
    if (map) map.setView([c.lat, c.lng], Math.max(map.getZoom(), 15), { animate: true });
  };

  return (
    <section aria-label="후보 지도" className="map-section">
      <div className="map-box">
        <div ref={mapElRef} className="leaflet-map" role="application" aria-label="후보 위치 지도" />
        <div className="map-layers" role="group" aria-label="지도 레이어">
          {["학군", "상권", "교통", "인프라"].map((layer) => (
            <button
              key={layer}
              type="button"
              className={layers.includes(layer) ? "map-layer on" : "map-layer"}
              aria-pressed={layers.includes(layer)}
              onClick={() => toggleLayer(layer)}
            >
              {layer}
            </button>
          ))}
        </div>
        <button type="button" className="map-fit-btn" onClick={fitAll}>
          전체 보기
        </button>
      </div>
      {(() => {
        const selected = located.find((c) => c.id === selectedId) ?? located[0];
        const rest = located.filter((c) => c.id !== selected?.id);
        const renderRow = (c: Located, i: number) => {
          const ev = evaluateCandidate(c.priceMan, conditions);
          const isSel = c.id === selectedId;
          return (
            <li
              key={c.id}
              ref={(el) => {
                if (el) rowRefs.current.set(c.id, el);
                else rowRefs.current.delete(c.id);
              }}
            >
              <div className={`pin-row${isSel ? " selected" : ""}`}>
                <button
                  type="button"
                  className="pin-main"
                  aria-pressed={isSel}
                  onClick={() => selectAndPan(c)}
                >
                  <span className="pin-badge">{i + 1}</span>
                  <span className="pin-name">
                    {c.name}
                    <span className="pin-approx"> 역 {c.stationWalkMin > 0 ? `${c.stationWalkMin}분` : "도보 미입력"}{c.coordApprox ? " · 좌표 근사" : ""}</span>
                  </span>
                  <span className="pin-price">{formatMan(c.priceMan)}</span>
                </button>
                <button type="button" className="pin-detail" onClick={() => onOpen(c.id)}>
                  상세
                </button>
              </div>
              {isSel && (
                <p className="pin-selected-note">
                  {c.lastTradeMan > 0 ? `괴리 ${c.gapPct >= 0 ? "+" : ""}${c.gapPct}%` : "괴리 미입력"} · 부족 {formatMan(ev.shortfallMan)}
                </p>
              )}
            </li>
          );
        };
        return (
          <>
            {selected && (
              <ol className="pin-list map-selected">
                {renderRow(selected, located.indexOf(selected))}
              </ol>
            )}
            <button
              type="button"
              className="expand-btn map-rest-btn"
              aria-expanded={showRest}
              onClick={() => setShowRest((v) => !v)}
            >
              {showRest ? "접기" : `나머지 ${rest.length + unlocated.length}곳 보기`}
            </button>
            {showRest && (
              <>
                <ol className="pin-list">
                  {rest.map((c) => renderRow(c, located.indexOf(c)))}
                </ol>
                {unlocated.length > 0 && (
                  <>
                    <p className="unlocated-note">
                      <span className="unverified-badge">위치 미검증</span> 좌표 없음
                    </p>
                    <ul className="pin-list">
                      {unlocated.map((c) => (
                        <li key={c.id}>
                          <div className="pin-row">
                            <button type="button" className="pin-main" onClick={() => onOpen(c.id)}>
                              <span className="pin-badge muted">?</span>
                              <span className="pin-name">{c.name}</span>
                              <span className="pin-price">{formatMan(c.priceMan)}</span>
                            </button>
                            <button type="button" className="pin-detail" onClick={() => onOpen(c.id)}>
                              상세
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}
          </>
        );
      })()}
    </section>
  );
}

/* ---------- 내 조건 ---------- */

interface ConditionsProps {
  conditions: Conditions;
  onChange: (next: Conditions) => void;
  chips: string[];
  onToggleChip: (chip: string) => void;
  ceiling: number;
  cap: number;
  affordableCount: number;
  cheapestName: string;
  cheapestRequired: number;
  cheapestShortfall: number;
}

function ConditionsTab(p: ConditionsProps) {
  const set = (key: keyof Conditions) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = Number(e.target.value.replace(/[^0-9]/g, ""));
    p.onChange({ ...p.conditions, [key]: Number.isFinite(value) ? value : 0 });
  };

  const fields: { key: keyof Conditions; label: string; hint: string }[] = [
    { key: "cashMan", label: "보유 현금", hint: "병목 변수. 상한을 직접 결정" },
    { key: "incomeMan", label: "연 소득", hint: "DSR 대출상한 산정 기준" },
    { key: "existingDebtMan", label: "기존 대출", hint: "기록용. 아래 값은 예시값" },
  ];

  return (
    <section aria-label="내 조건">
      <div className="hero compact">
        <p className="hero-label">매수 상한</p>
        <p className="hero-big small">{formatMan(p.ceiling)}</p>
        <p className="hero-bottleneck">
          대출 상한 {formatMan(p.cap)} · 살 수 있는 후보 {p.affordableCount}곳 ·{" "}
          {p.cheapestName} 부족 {formatMan(p.cheapestShortfall)}
        </p>
      </div>

      <div className="card">
        {fields.map((f) => (
          <label key={f.key} className="field">
            <span className="field-label">{f.label}</span>
            <span className="field-input">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={p.conditions[f.key] || ""}
                placeholder="0"
                onChange={set(f.key)}
                aria-label={`${f.label} (만원)`}
              />
              <span className="field-unit">만원</span>
              <span className="field-eok">{formatMan(p.conditions[f.key])}</span>
            </span>
          </label>
        ))}
      </div>

      <h2 className="section-title">검색 조건</h2>
      <div className="chip-row">
        {CONDITION_CHIPS.map((chip) => {
          const on = p.chips.includes(chip);
          return (
            <button
              key={chip}
              type="button"
              className={on ? "chip on" : "chip"}
              aria-pressed={on}
              onClick={() => p.onToggleChip(chip)}
            >
              {chip}
            </button>
          );
        })}
      </div>
      <p className="section-note">예시값입니다. 본인 값으로 바꿔 쓰세요.</p>
    </section>
  );
}
