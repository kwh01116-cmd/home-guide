import { useEffect, useMemo, useState } from "react";
import {
  ceilingMan,
  DEFAULT_CONDITIONS,
  dsrCapMan,
  evaluateCandidate,
  formatMan,
  type Conditions,
} from "./calc";
import { CONDITION_CHIPS, SEED_CANDIDATES, type Candidate } from "./data";

type Tab = "today" | "map" | "candidates" | "conditions";

const TABS: { id: Tab; label: string }[] = [
  { id: "today", label: "오늘" },
  { id: "map", label: "지도" },
  { id: "candidates", label: "후보" },
  { id: "conditions", label: "내 조건" },
];

const STORAGE_KEY = "home-guide:v1";

interface SavedState {
  conditions: Conditions;
  chips: string[];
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
  const [candidates, setCandidates] = useState<Candidate[]>(SEED_CANDIDATES);
  const [dataSource, setDataSource] = useState<"seed" | "api">("seed");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const saved = useMemo(loadSaved, []);
  const [conditions, setConditions] = useState<Conditions>(
    saved?.conditions ?? DEFAULT_CONDITIONS,
  );
  const [chips, setChips] = useState<string[]>(saved?.chips ?? [...CONDITION_CHIPS]);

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
            setCandidates(adapted);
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
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ conditions, chips }));
    } catch {
      /* 저장 실패는 무시 */
    }
  }, [conditions, chips]);

  const cap = dsrCapMan(conditions.incomeMan);
  const ceiling = ceilingMan(conditions.cashMan, cap);

  const evaluated = useMemo(
    () =>
      candidates.map((candidate) => ({
        candidate,
        eval: evaluateCandidate(candidate.priceMan, conditions),
      })),
    [candidates, conditions],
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

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <h1>집 가이드</h1>
          <span className="source-badge">
            {dataSource === "api" ? "서버 연동" : "시드 데이터"}
          </span>
        </div>
        <nav className="tabs" aria-label="주요 탭">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={tab === t.id ? "tab active" : "tab"}
              aria-current={tab === t.id ? "page" : undefined}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {t.id === "candidates" && <span className="tab-count">{candidates.length}</span>}
            </button>
          ))}
        </nav>
      </header>

      <main className="main">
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
            onSeeConditions={() => setTab("conditions")}
          />
        )}

        {tab === "map" && (
          <MapTab candidates={candidates} conditions={conditions} onOpen={openCandidate} />
        )}

        {tab === "candidates" && (
          <section aria-label="후보 목록">
            <p className="section-note">부족액 적은 순 · 필요현금은 세금·수수료 제외</p>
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
                />
              ))}
            </div>
          </section>
        )}

        {tab === "conditions" && (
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
        )}
      </main>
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
  onSeeConditions: () => void;
}

function TodayTab(p: TodayProps) {
  const paths = [
    {
      name: "지금 사기",
      verdict: p.affordableCount > 0 ? "가능" : "불가",
      ok: p.affordableCount > 0,
      number: `상한 ${formatMan(p.ceiling)}`,
      note: `후보 ${p.candidateCount}곳 중 살 수 있는 곳 ${p.affordableCount}곳`,
    },
    {
      name: "저축 후 사기",
      verdict: "현실적",
      ok: true,
      number: `부족 ${formatMan(p.cheapestShortfall)}`,
      note: `${p.cheapestName} 필요현금 ${formatMan(p.cheapestRequired)} 기준`,
    },
    {
      name: "전세 먼저",
      verdict: "검토",
      ok: false,
      number: `현금 ${formatMan(p.cashMan)}`,
      note: "전세보증금 반환액 확인 후 재계산",
    },
    {
      name: "청약",
      verdict: "장기",
      ok: false,
      number: "자격 확인 필요",
      note: "신혼부부·소득 기준부터 확인",
    },
  ];

  return (
    <section aria-label="오늘의 결론">
      <div className="hero">
        <p className="hero-label">지금 살 수 있는 곳</p>
        <p className="hero-big">
          {p.affordableCount}
          <span className="hero-unit">곳</span>
        </p>
        <div className="hero-grid">
          <div>
            <p className="hero-sub-label">매수 상한</p>
            <p className="hero-sub-num">{formatMan(p.ceiling)}</p>
          </div>
          <div>
            <p className="hero-sub-label">보유 현금</p>
            <p className="hero-sub-num">{formatMan(p.cashMan)}</p>
          </div>
          <div>
            <p className="hero-sub-label">대출 상한 (DSR)</p>
            <p className="hero-sub-num">{formatMan(p.cap)}</p>
          </div>
        </div>
        <p className="hero-bottleneck">
          병목은 소득이 아니라 <strong>현금</strong>입니다. LTV 70%라 가격의 30%가
          현금으로 필요합니다.
        </p>
      </div>

      <div className="next-action">
        <p className="next-label">다음 행동</p>
        <p className="next-text">
          {p.cheapestName} 기준 부족액 {formatMan(p.cheapestShortfall)}을 메울 저축
          계획을 세우고, 센텀 실거래·좌표를 확인하세요.
        </p>
        <div className="next-buttons">
          <button type="button" className="btn primary" onClick={p.onSeeCandidates}>
            후보 보기
          </button>
          <button type="button" className="btn" onClick={p.onSeeConditions}>
            내 조건 바꾸기
          </button>
        </div>
      </div>

      <h2 className="section-title">경로 4개</h2>
      <div className="path-grid">
        {paths.map((path) => (
          <article key={path.name} className="path-card">
            <div className="path-head">
              <h3>{path.name}</h3>
              <span className={path.ok ? "verdict ok" : "verdict"}>{path.verdict}</span>
            </div>
            <p className="path-number">{path.number}</p>
            <p className="path-note">{path.note}</p>
          </article>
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
}

function CandidateCard(p: CardProps) {
  const c = p.candidate;
  return (
    <article className="card">
      <div className="card-head">
        <div>
          <h3>{c.name}</h3>
          <p className="card-meta">
            {c.address} · {c.areaSqm}㎡
            {c.builtYear > 0 ? ` · ${c.builtYear}년` : ""}
            {c.households ? ` · ${c.households}세대` : ""}
            {c.orientation ? ` · ${c.orientation} ${c.floor}` : ""}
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
          <p className="stat-num warn">+{c.gapPct}%</p>
          {c.gapNote && <p className="stat-note">{c.gapNote}</p>}
        </div>
        <div>
          <p className="stat-label">{c.stationName ?? "역"} 도보</p>
          <p className="stat-num">{c.stationWalkMin}분</p>
        </div>
      </div>

      <div className="cash-row">
        <div>
          <p className="stat-label">필요현금</p>
          <p className="cash-num">{formatMan(p.requiredCashMan)}</p>
        </div>
        <div>
          <p className="stat-label">부족액</p>
          <p className="cash-num strong">{formatMan(p.shortfallMan)}</p>
        </div>
        <div>
          <p className="stat-label">대출</p>
          <p className="cash-num">{formatMan(p.loanMan)}</p>
        </div>
      </div>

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

      {p.expanded && (
        <dl className="detail">
          <div>
            <dt>결론</dt>
            <dd>{c.detail.verdict}</dd>
          </div>
          <div>
            <dt>가격 근거</dt>
            <dd>{c.detail.priceBasis}</dd>
          </div>
          <div>
            <dt>동네</dt>
            <dd>{c.detail.neighborhood}</dd>
          </div>
          <div>
            <dt>리스크</dt>
            <dd>{c.detail.risk}</dd>
          </div>
          <div>
            <dt>다음 행동</dt>
            <dd>{c.detail.nextAction}</dd>
          </div>
          <div>
            <dt>출처</dt>
            <dd>
              {c.source} {c.sourceId} · 실거래 {c.lastTradeDate} {formatMan(c.lastTradeMan)}
              {c.coordApprox ? " · 좌표 근사" : ""}
              {c.lat === undefined ? " · 좌표 미확인" : ""}
            </dd>
          </div>
        </dl>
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

function MapTab({ candidates, conditions, onOpen }: MapProps) {
  const located = candidates.filter(
    (c): c is Candidate & { lat: number; lng: number } =>
      typeof c.lat === "number" && typeof c.lng === "number",
  );
  const unlocated = candidates.filter((c) => c.lat === undefined || c.lng === undefined);

  const W = 360;
  const H = 300;
  const PAD = 44;
  const lats = located.map((c) => c.lat);
  const lngs = located.map((c) => c.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const x = (lng: number) =>
    PAD + ((lng - minLng) / Math.max(maxLng - minLng, 0.0001)) * (W - PAD * 2);
  const y = (lat: number) =>
    H - PAD - ((lat - minLat) / Math.max(maxLat - minLat, 0.0001)) * (H - PAD * 2);

  return (
    <section aria-label="후보 지도">
      <p className="section-note">개략 위치 · 외부 타일 없음 · 핀을 누르면 후보 상세로 이동</p>
      <div className="map-box">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="후보 위치 개략도">
          {Array.from({ length: 7 }, (_, i) => (
            <line
              key={`v${i}`}
              x1={(W / 6) * i}
              y1={0}
              x2={(W / 6) * i}
              y2={H}
              className="map-grid"
            />
          ))}
          {Array.from({ length: 6 }, (_, i) => (
            <line
              key={`h${i}`}
              x1={0}
              y1={(H / 5) * i}
              x2={W}
              y2={(H / 5) * i}
              className="map-grid"
            />
          ))}
          <text x={W - 14} y={20} className="map-north">
            N ↑
          </text>
          {located.map((c, i) => (
            <g
              key={c.id}
              className="map-pin"
              onClick={() => onOpen(c.id)}
              role="button"
              aria-label={`${c.name} ${formatMan(c.priceMan)}`}
            >
              <circle cx={x(c.lng)} cy={y(c.lat)} r={15} />
              <text x={x(c.lng)} y={y(c.lat) + 5} className="map-pin-num">
                {i + 1}
              </text>
              <text x={x(c.lng)} y={y(c.lat) + 32} className="map-pin-price">
                {formatMan(c.priceMan)}
              </text>
            </g>
          ))}
        </svg>
      </div>

      <ol className="pin-list">
        {located.map((c, i) => {
          const ev = evaluateCandidate(c.priceMan, conditions);
          return (
            <li key={c.id}>
              <button type="button" className="pin-row" onClick={() => onOpen(c.id)}>
                <span className="pin-badge">{i + 1}</span>
                <span className="pin-name">
                  {c.name}
                  {c.coordApprox && <span className="pin-approx"> 좌표 근사</span>}
                </span>
                <span className="pin-price">{formatMan(c.priceMan)}</span>
                <span className="pin-shortfall">부족 {formatMan(ev.shortfallMan)}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {unlocated.length > 0 && (
        <>
          <h2 className="section-title">좌표 미확인</h2>
          <ul className="pin-list">
            {unlocated.map((c) => {
              const ev = evaluateCandidate(c.priceMan, conditions);
              return (
                <li key={c.id}>
                  <button type="button" className="pin-row" onClick={() => onOpen(c.id)}>
                    <span className="pin-badge muted">?</span>
                    <span className="pin-name">{c.name}</span>
                    <span className="pin-price">{formatMan(c.priceMan)}</span>
                    <span className="pin-shortfall">부족 {formatMan(ev.shortfallMan)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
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
        <div className="hero-grid">
          <div>
            <p className="hero-sub-label">대출 상한 (DSR)</p>
            <p className="hero-sub-num">{formatMan(p.cap)}</p>
          </div>
          <div>
            <p className="hero-sub-label">살 수 있는 후보</p>
            <p className="hero-sub-num">{p.affordableCount}곳</p>
          </div>
          <div>
            <p className="hero-sub-label">{p.cheapestName} 부족액</p>
            <p className="hero-sub-num">{formatMan(p.cheapestShortfall)}</p>
          </div>
        </div>
        <p className="hero-bottleneck">
          {p.cheapestName} 필요현금 {formatMan(p.cheapestRequired)} · 세금·수수료 제외 ·
          입력값은 이 기기에 저장됩니다.
        </p>
      </div>

      <div className="card">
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
      <p className="section-note">
        기본값은 예시값(현금 5,000만 · 소득 6,000만 · 기존대출 0)입니다. 본인 값으로 바꿔 쓰세요.
        LTV 70% · DSR 상한은 소득 1억 = 4.23억(변동형) 기준 비례 계산
      </p>
    </section>
  );
}
