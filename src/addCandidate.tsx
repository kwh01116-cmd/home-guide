// 후보 추가: 링크 / 텍스트 붙여넣기 / 직접 입력 3경로 + 자동 분석.
// 플랫폼 페이지를 읽어오는 스크래핑은 하지 않는다. 붙여넣은 텍스트만 분석한다.

import { useEffect, useMemo, useRef, useState } from "react";
import { formatMan, type Conditions } from "./calc";
import type { Candidate } from "./data";
import {
  ADD_DRAFT_KEY,
  brokerQuestions,
  findDuplicates,
  geocodeAddress,
  parseAddDraftSnapshot,
  jeonseSearchPhrase,
  parseListing,
  parsePriceMan,
  platformSearches,
  searchPhrase,
  validateDraft,
  type ParsedListing,
  type SearchPrefs,
} from "./find";
import { SearchPrefsEditor } from "./searchPrefs";
import { safeRemoveItem, safeSetItem } from "./storage";
import { analyzeDraft, GAP_WARN_PCT } from "./candidateAnalysis";
import { Fold } from "./ui";
import { TradeLookup } from "./tradeLookup";
import { RentLookup } from "./rentLookup";
import type { Trade, TradeMatchInfo, TradesResult } from "./trades";
import type { CoordPrecision } from "./transport";

type Mode = "link" | "text" | "manual";

interface Draft {
  name: string;
  priceMan: number;
  areaSqm: number;
  rooms: number;
  baths: number;
  floor: string;
  orientation: string;
  stationName: string;
  walkMin: number;
  address: string;
  memo: string;
  url: string;
  lastTradeMan: number;
  lastTradeDate: string;
  maintenanceFeeMan: number;
  hill: boolean | null;
  builtYear: number;
  lat: number;
  lng: number;
  /** 좌표 정밀도. 지오코딩 결과 또는 직접 입력(manual). 비면 미상. */
  coordPrecision: CoordPrecision | "";
  signals: string[];
  sourceLabel: string;
}

const EMPTY: Draft = {
  name: "", priceMan: 0, areaSqm: 0, rooms: 0, baths: 0, floor: "",
  orientation: "", stationName: "", walkMin: 0, address: "", memo: "",
  url: "", lastTradeMan: 0, lastTradeDate: "", maintenanceFeeMan: 0,
  hill: null, builtYear: 0, lat: 0, lng: 0, coordPrecision: "", signals: [], sourceLabel: "",
};

export interface FindPanelProps {
  prefs: SearchPrefs;
  onPrefsChange: (next: SearchPrefs) => void;
  /** 매수 상한(만원) — 찾기 예산 연동 경고용 */
  ceilingMan?: number;
  conditions: Conditions;
  existing: Candidate[];
  onAdd: (c: Candidate) => void;
}

function loadDraftSnapshot() {
  try {
    return parseAddDraftSnapshot(localStorage.getItem(ADD_DRAFT_KEY));
  } catch {
    return null;
  }
}

export function FindPanel({ prefs, onPrefsChange, ceilingMan, conditions, existing, onAdd }: FindPanelProps) {
  // 시트를 닫아도 초안이 남도록 localStorage에서 복원한다.
  const [restored] = useState(loadDraftSnapshot);
  const [mode, setMode] = useState<Mode>(restored?.mode ?? "text");
  const [paste, setPaste] = useState(restored?.paste ?? "");
  const [link, setLink] = useState(restored?.link ?? "");
  const [draft, setDraft] = useState<Draft>(() =>
    restored ? { ...EMPTY, ...(restored.draft as Partial<Draft>) } : EMPTY,
  );
  const [priceText, setPriceText] = useState(restored?.priceText ?? "");
  const [tradeText, setTradeText] = useState(restored?.tradeText ?? "");
  const submittedRef = useRef(false);
  const priceInputRef = useRef<HTMLInputElement | null>(null);

  // 초안 자동 저장. 추가 완료 후에는 저장하지 않는다(삭제 유지).
  useEffect(() => {
    if (submittedRef.current) return;
    safeSetItem(
      ADD_DRAFT_KEY,
      JSON.stringify({
        v: 1,
        mode,
        paste,
        link,
        priceText,
        tradeText,
        draft,
        savedAt: new Date().toISOString(),
      }),
    );
  }, [mode, paste, link, priceText, tradeText, draft]);

  const clearDraft = () => {
    safeRemoveItem(ADD_DRAFT_KEY);
    setPaste("");
    setLink("");
    setDraft(EMPTY);
    setPriceText("");
    setTradeText("");
    setParsedInfo(null);
    setLookup(null);
    setErrors([]);
  };
  const [errors, setErrors] = useState<string[]>([]);
  const [copied, setCopied] = useState("");
  const [geoState, setGeoState] = useState<"idle" | "loading" | "done" | "fail">("idle");
  const [geoName, setGeoName] = useState("");
  const [dupAck, setDupAck] = useState(false);
  const [adding, setAdding] = useState(false);
  const [parsedInfo, setParsedInfo] = useState<ParsedListing | null>(null);
  // 자동 조회 결과. 단지명·주소가 바뀌면 다른 단지 결과일 수 있어 비운다.
  const [lookup, setLookup] = useState<{
    trades: Trade[];
    fetchedAt: string;
    reference: Trade | null;
    match?: TradeMatchInfo;
  } | null>(null);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const applyParsed = (p: ParsedListing) => {
    setParsedInfo(p);
    setDraft((d) => ({
      ...d,
      name: p.name || d.name,
      priceMan: p.priceMan || d.priceMan,
      areaSqm: p.areaSqm || d.areaSqm,
      rooms: p.rooms || d.rooms,
      baths: p.baths || d.baths,
      floor: p.floor || d.floor,
      orientation: p.orientation || d.orientation,
      stationName: p.stationName || d.stationName,
      walkMin: p.walkMin || d.walkMin,
      address: p.address || d.address,
      url: p.url || d.url,
      maintenanceFeeMan: p.maintenanceFeeMan || d.maintenanceFeeMan,
      hill: p.terrain === "언덕" ? true : p.terrain === "평지" ? false : d.hill,
      builtYear: p.buildYear || d.builtYear,
      signals: p.signals,
      sourceLabel: p.sourceLabel || d.sourceLabel,
    }));
    if (p.priceMan) setPriceText(String(p.priceMan));
    setDupAck(false);
    setLookup(null);
  };

  const onTradeResult = (result: TradesResult, reference: Trade | null) => {
    setLookup({ trades: result.trades, fetchedAt: result.fetchedAt, reference, match: result.match });
    if (reference) {
      // 기준 거래(면적 ±3㎡ 내 최신)로 수동 입력 칸을 자동 채운다. 이후 수정 가능.
      setDraft((d) => ({
        ...d,
        lastTradeMan: reference.priceMan,
        lastTradeDate: reference.date,
      }));
      setTradeText(String(reference.priceMan));
    }
  };

  const analysis = useMemo(
    () =>
      analyzeDraft(
        {
          name: draft.name, priceMan: draft.priceMan, areaSqm: draft.areaSqm,
          rooms: draft.rooms, walkMin: draft.walkMin, address: draft.address,
          orientation: draft.orientation, floor: draft.floor, hill: draft.hill,
          lastTradeMan: draft.lastTradeMan, signals: draft.signals,
        },
        prefs,
        conditions,
        existing,
      ),
    [draft, prefs, conditions, existing],
  );

  const duplicates = useMemo(
    () =>
      draft.name.trim()
        ? findDuplicates(existing, {
            name: draft.name, priceMan: draft.priceMan,
            areaSqm: draft.areaSqm, address: draft.address, url: draft.url,
          })
        : [],
    [existing, draft.name, draft.priceMan, draft.areaSqm, draft.address, draft.url],
  );
  const highDup = duplicates.some((d) => d.level === "high");

  const phrase = searchPhrase(prefs);
  const copy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(`${label} 복사됨`);
    } catch {
      setCopied(`${label} 복사 실패 — 길게 눌러 복사하세요`);
    }
  };
  const geocode = async () => {
    const query = [draft.address, draft.name].filter(Boolean).join(" ");
    if (!query.trim()) {
      setGeoState("fail");
      setGeoName("주소를 먼저 입력하세요");
      return;
    }
    setGeoState("loading");
    const result = await geocodeAddress(query);
    if (result) {
      setDraft((d) => ({ ...d, lat: result.lat, lng: result.lng, coordPrecision: result.precision }));
      setGeoName(result.displayName);
      setGeoState("done");
    } else {
      setGeoState("fail");
      setGeoName("좌표를 못 찾았어요. 주소를 구체적으로 쓰거나 좌표를 직접 입력하세요");
    }
  };

  const add = async () => {
    if (adding) return;
    const errs = validateDraft({
      name: draft.name, priceMan: draft.priceMan, areaSqm: draft.areaSqm,
      rooms: draft.rooms, baths: draft.baths, walkMin: draft.walkMin,
      maintenanceFeeMan: draft.maintenanceFeeMan,
      lat: draft.lat || undefined, lng: draft.lng || undefined,
    });
    if (highDup && !dupAck) errs.push("같은 매물로 보이는 후보가 있어요. 아래에서 확인 후 체크하세요");
    setErrors(errs);
    if (errs.length > 0) return;
    // 좌표가 없으면 추가 버튼을 누른 이 시점에 한 번만 지오코딩해 지도 핀에 반영한다.
    // 실패하면 좌표 없이 추가하고 지도 위치 미확인 목록에 남는다.
    let lat = draft.lat;
    let lng = draft.lng;
    let coordPrecision: CoordPrecision | "" = draft.coordPrecision;
    if (!lat || !lng) {
      const query = [draft.address, draft.name].filter(Boolean).join(" ").trim();
      if (query) {
        setAdding(true);
        const result = await geocodeAddress(query).catch(() => null);
        setAdding(false);
        if (result) {
          lat = result.lat;
          lng = result.lng;
          coordPrecision = result.precision;
        }
      }
    }
    submittedRef.current = true;
    safeRemoveItem(ADD_DRAFT_KEY);

    const passDetails = analysis.checks.filter((c) => c.status === "pass").map((c) => c.detail);
    const failDetails = analysis.checks.filter((c) => c.status === "fail").map((c) => c.detail);
    onAdd({
      id: `custom-${Date.now()}`,
      name: draft.name.trim(),
      priceMan: draft.priceMan,
      areaSqm: draft.areaSqm,
      address: draft.address || prefs.districts.join("·"),
      stationWalkMin: draft.walkMin,
      stationName: draft.stationName || undefined,
      gapPct: analysis.gapPct ?? 0,
      gapNote: analysis.gapPct === null ? "실거래 미입력" : undefined,
      lastTradeMan: draft.lastTradeMan,
      lastTradeDate: draft.lastTradeMan > 0 ? draft.lastTradeDate || "직접 입력" : "미확인",
      builtYear: lookup?.reference?.buildYear ?? draft.builtYear,
      orientation: draft.orientation,
      floor: draft.floor,
      strength: passDetails[0] ?? "직접 추가한 후보",
      weakness: failDetails[0] ?? analysis.signals[0] ?? "현장 확인 필요",
      detail: {
        verdict: analysis.conclusion,
        priceBasis:
          analysis.gapPct !== null
            ? `호가 ${formatMan(draft.priceMan)} vs ${lookup ? "자동 조회" : "입력"} 실거래 ${formatMan(draft.lastTradeMan)}, ${analysis.gapPct >= 0 ? "+" : ""}${analysis.gapPct}%${analysis.pricePerPyeongMan ? ` · 평당 ${formatMan(analysis.pricePerPyeongMan)}` : ""}`
            : `실거래 미입력${analysis.pricePerPyeongMan ? ` · 평당 ${formatMan(analysis.pricePerPyeongMan)}` : ""} — 국토부 실거래가에서 확인 후 입력`,
        neighborhood: [draft.address, draft.stationName && `${draft.stationName} 도보 ${draft.walkMin}분`, draft.hill === true ? "언덕" : draft.hill === false ? "평지" : "경사 미확인"]
          .filter(Boolean).join(" · "),
        risk: analysis.signals.join(" · ") || "미확인 — 등기부·명도·융자 확인 필요",
        nextAction: "중개사 질문으로 실존·명도·융자 확인",
      },
      source: draft.sourceLabel || (mode === "manual" ? "직접 입력" : "붙여넣기"),
      sourceId: draft.url,
      lat: lat || undefined,
      lng: lng || undefined,
      coordApprox: lat ? coordPrecision !== "exact" : undefined,
      coordPrecision: lat ? coordPrecision || "unknown" : undefined,
      rooms: draft.rooms || undefined,
      baths: draft.baths || undefined,
      memo: draft.memo || undefined,
      url: draft.url || undefined,
      sourceUrl: draft.url || undefined,
      checkedAt: new Date().toISOString().slice(0, 10),
      maintenanceFeeMan: draft.maintenanceFeeMan || undefined,
      hill: draft.hill,
      signals: analysis.signals,
      addedAt: new Date().toISOString().slice(0, 10),
      trades: lookup && lookup.trades.length > 0 ? lookup.trades : undefined,
      tradesFetchedAt:
        lookup && lookup.trades.length > 0 ? lookup.fetchedAt : undefined,
      tradesMatch:
        lookup && lookup.trades.length > 0 ? lookup.match : undefined,
    });
  };

  const numField = (
    label: string, value: number, onChange: (n: number) => void, unit: string, step = "1",
  ) => (
    <label className="find-field">
      <span>{label}</span>
      <span className="field-input">
        <input type="number" inputMode="decimal" min={0} step={step}
          value={value || ""} aria-label={label}
          onChange={(e) => onChange(Number(e.target.value) || 0)} />
        <span className="field-unit">{unit}</span>
      </span>
    </label>
  );
  const textField = (
    label: string, value: string, onChange: (s: string) => void, placeholder = "",
  ) => (
    <label className="find-field">
      <span>{label}</span>
      <span className="field-input">
        <input type="text" value={value} aria-label={label} placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)} />
      </span>
    </label>
  );

  // 결론 1줄: 숫자는 아래 3열에서 한 번만 보여주므로 문장에는 넣지 않는다.
  const failLabels = analysis.checks.filter((c) => c.status === "fail").map((c) => c.label);
  const unknownLabels = analysis.checks
    .filter((c) => c.status === "unknown")
    .map((c) => c.label);
  const verdict = !draft.priceMan
    ? "가격부터 입력하세요."
    : failLabels.length > 0
      ? `${failLabels.join("·")} 미충족이에요.`
      : unknownLabels.length > 0
        ? `${unknownLabels.join("·")} 확인이 필요해요.`
        : analysis.gapPct !== null && analysis.gapPct >= GAP_WARN_PCT
          ? "실거래 괴리부터 확인하세요."
          : analysis.affordable
            ? "조건 충족 · 방공제·등기비용까지 반영해도 지금 현금으로 가능해요."
            : analysis.affordabilityVerdict === "borderline"
              ? "조건 충족 · 경계예요 — 방공제 면제·등기비용 확인이 필요해요."
              : "조건 충족 · 부족액을 모으면 가능해요.";

  // 접힌 그룹 요약: 붙여넣기로 채워진 값을 열지 않고 확인할 수 있게 핵심만.
  const homeSummary =
    [
      draft.areaSqm ? `전용 ${draft.areaSqm}㎡` : "",
      draft.rooms ? `방${draft.rooms}` : "",
      draft.orientation,
      draft.hill === true ? "언덕" : draft.hill === false ? "평지" : "",
    ]
      .filter(Boolean)
      .join(" · ") || "면적·방·층·향·경사";
  const locSummary =
    [
      draft.stationName && draft.walkMin
        ? `${draft.stationName} 도보 ${draft.walkMin}분`
        : draft.stationName || (draft.walkMin ? `도보 ${draft.walkMin}분` : ""),
      draft.lat ? "좌표 있음" : draft.address ? "주소 입력됨" : "",
    ]
      .filter(Boolean)
      .join(" · ") || "역·주소·좌표";
  const tradeSummary = draft.lastTradeMan
    ? `${formatMan(draft.lastTradeMan)}${draft.lastTradeDate ? ` · ${draft.lastTradeDate}` : ""}`
    : "자동 조회·직접 입력";
  const copiedIn = (label: string) => copied.startsWith(label) ? copied : "";

  return (
    <div className="find-panel">
      {/* 1. 찾기: 보조 경로라 접어 둔다. 검색 문구는 요약에서 한 번만 */}
      <Fold title="조건으로 찾기" summary={phrase}>
        <SearchPrefsEditor prefs={prefs} onChange={onPrefsChange} ceilingMan={ceilingMan} />
        <div className="chip-row">
          <button type="button" className="chip-btn" onClick={() => copy("검색 문구", phrase)}>
            매매 문구 복사
          </button>
          <button
            type="button"
            className="chip-btn"
            onClick={() => copy("전세 문구", jeonseSearchPhrase(prefs, 0))}
          >
            전세 문구 복사
          </button>
        </div>
        {platformSearches(prefs).map((ps) => (
          <div key={`${ps.platform}-${ps.label}`} style={{ marginTop: 8 }}>
            <div className="chip-row" style={{ margin: 0 }}>
              <a className="chip-btn link-btn" target="_blank" rel="noreferrer" href={ps.href}>
                {ps.label} 열기
              </a>
              <button
                type="button"
                className="chip-btn"
                onClick={() => copy(`${ps.label} 문구`, ps.phrase)}
              >
                문구 복사
              </button>
              <span className="section-note">{ps.phrase}</span>
            </div>
            <p className="section-note" style={{ margin: "4px 0 0" }}>{ps.note}</p>
          </div>
        ))}
        {(copiedIn("검색 문구") || copiedIn("전세 문구")) && (
          <p className="section-note" role="status">
            {copiedIn("검색 문구") || copiedIn("전세 문구")}
          </p>
        )}
        <p className="section-note">
          문구에는 지역·방·예산·역 도보·유형이 들어가요. 여기서 고친 조건은
          목록·지도 필터에도 바로 적용돼요.
        </p>
      </Fold>

      {/* 2. 후보 추가: 필수(단지명·가격)만 열고 나머지는 그룹 접힘 */}
      <h3 className="find-title">후보 추가</h3>
      <p className="section-note" style={{ margin: "0 0 10px" }}>
        매물 화면을 복사해 아래 텍스트 탭에 붙여넣으세요.
      </p>
      <div className="mode-row" role="tablist" aria-label="입력 방식">
        {([["link", "링크"], ["text", "텍스트"], ["manual", "직접 입력"]] as [Mode, string][]).map(
          ([m, label]) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m}
              aria-label={m === "text" ? "텍스트 붙여넣기" : label}
              className={mode === m ? "chip on" : "chip"} onClick={() => setMode(m)}>
              {label}
            </button>
          ),
        )}
      </div>

      {mode === "link" && (
        <>
          <label className="find-field">
            <span>매물 링크</span>
            <span className="field-input">
              <input type="url" inputMode="url" value={link} aria-label="매물 링크"
                placeholder="https://…"
                onChange={(e) => {
                  setLink(e.target.value);
                  if (e.target.value.trim()) applyParsed(parseListing(e.target.value));
                }} />
            </span>
          </label>
          <p className="section-note">
            링크 페이지는 열어 읽지 않아요 — 단지명·가격은 아래 칸에 직접 입력하세요.
            {parsedInfo?.sourceLabel ? ` 출처 ${parsedInfo.sourceLabel}` : ""}
            {parsedInfo?.sourceArticleId ? ` · 매물번호 ${parsedInfo.sourceArticleId}` : ""}
          </p>
          <div className="chip-row">
            <button
              type="button"
              className="chip-btn"
              onClick={() => {
                priceInputRef.current?.scrollIntoView({
        block: "center",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
                priceInputRef.current?.focus();
              }}
            >
              가격 직접 입력하기
            </button>
            <button type="button" className="chip-btn" onClick={() => setMode("text")}>
              설명 붙여넣기로 바꾸기
            </button>
          </div>
          <Fold title="링크 입력 자세히" summary="설명 복사 방법">
            <p className="section-note">
              링크만으론 가격·단지명을 못 읽어요(페이지를 열어 읽지 않아요).
              매물 화면에서 단지명과 매매가를 보고 아래 칸에 직접 입력하거나,
              설명을 복사해 텍스트 탭에 붙여넣으세요.
            </p>
          </Fold>
        </>
      )}
      {mode === "text" && (
        <>
          <textarea className="find-textarea" value={paste} rows={4}
            aria-label="매물 텍스트 붙여넣기"
            placeholder="매물 설명 붙여넣기 — ○○아파트 매매 6억5천 방3"
            onChange={(e) => {
              setPaste(e.target.value);
              if (e.target.value.trim()) applyParsed(parseListing(e.target.value));
            }} />
          {parsedInfo && paste.trim() && (
            <p className="section-note" role="status">
              {[
                parsedInfo.name && `단지명 ${parsedInfo.name}`,
                parsedInfo.priceMan > 0 &&
                  `매매가 ${formatMan(parsedInfo.priceMan)}`,
                parsedInfo.tradeType &&
                  parsedInfo.tradeType !== "매매" &&
                  `${parsedInfo.tradeType} 보증금 ${formatMan(parsedInfo.depositMan)}`,
                parsedInfo.areaSqm > 0 && `전용 ${parsedInfo.areaSqm}㎡`,
                parsedInfo.rooms > 0 && `방${parsedInfo.rooms}`,
                parsedInfo.floor && parsedInfo.floor,
                parsedInfo.stationName &&
                  parsedInfo.walkMin > 0 &&
                  `${parsedInfo.stationName} 도보 ${parsedInfo.walkMin}분`,
                parsedInfo.households > 0 &&
                  `${parsedInfo.households.toLocaleString()}세대`,
                parsedInfo.buildYear > 0 && `${parsedInfo.buildYear}년 준공`,
              ]
                .filter(Boolean)
                .join(" · ") || "읽은 항목이 없어요"}
              {parsedInfo.missingFields.length > 0
                ? ` — 직접 입력 필요: ${parsedInfo.missingFields.join(", ")}`
                : ""}
            </p>
          )}
        </>
      )}

      <p className="section-note" role="status">
        {restored ? "이전 초안 복원됨 · " : ""}자동 저장 중{" "}
        <button type="button" className="expand-btn" onClick={clearDraft}>
          초안 지우기
        </button>
      </p>
      <Fold title="붙여넣는 법" summary="복사 범위·예시">
        <ol className="section-note" style={{ margin: "0 0 10px", paddingLeft: 20, lineHeight: 1.7 }}>
          <li>위 링크로 네이버부동산·직방 등에서 매물을 여세요. 예산·방·도보 필터는 플랫폼에서 맞추세요.</li>
          <li>
            매물 화면에서 <strong>단지명(제목)부터 정보 표까지</strong> 복사하세요.
            매매가·전용면적·방/욕실·층·향·주소·역 도보·관리비가 표에 있어요.
            PC는 드래그, 모바일은 길게 눌러 선택하세요.
          </li>
          <li>
            텍스트 탭에 붙여넣으세요. 매물 링크도 함께 붙이면 출처가 남아요.
            표 복사가 어려우면 제목·가격·전용·방/욕실·층·주소·역 도보만
            한 줄로 적어 붙여넣어도 돼요.
          </li>
          <li>링크만 있으면 링크 탭에 넣고 단지명·가격은 직접 입력하세요. 링크 페이지는 열어 읽지 않아요.</li>
        </ol>
        <div className="chip-row">
          <button
            type="button"
            className="chip-btn"
            onClick={() =>
              copy(
                "붙여넣기 예시",
                "○○아파트 매매 6억5천 전용 84.97㎡ 방3 욕실2 남향 7층/15층 ○○구 ○○동 ○○역 도보 8분 관리비 월 18만원",
              )
            }
          >
            붙여넣기 예시 복사
          </button>
          {copiedIn("붙여넣기 예시") && (
            <span className="section-note" role="status">{copiedIn("붙여넣기 예시")}</span>
          )}
        </div>
        <p className="section-note">
          {restored ? "이전 초안을 복원했어요. " : ""}입력 중 자동 저장돼 시트를
          닫아도 이어서 쓸 수 있어요. 추가하면 초안은 지워져요.
        </p>
      </Fold>

      <div className="find-grid">
        {textField("단지명 *", draft.name, (s) => { set("name", s); setLookup(null); }, "예: ○○아파트")}
        <label className="find-field">
          <span>가격 *</span>
          <span className="field-input">
            <input ref={priceInputRef} type="text" inputMode="decimal" value={priceText} aria-label="가격"
              placeholder="6억5천"
              onChange={(e) => {
                setPriceText(e.target.value);
                set("priceMan", parsePriceMan(e.target.value));
              }} />
          </span>
        </label>
      </div>

      {/* 실거래 조회는 접힘 밖에 둔다 — 버튼을 찾으려고 펼칠 필요가 없게 */}
      <h4 className="find-title">실거래 조회</h4>
      <TradeLookup
        key={`${draft.name}|${draft.address}`}
        name={draft.name}
        address={draft.address || undefined}
        district={draft.address ? undefined : prefs.districts[0]}
        priceMan={draft.priceMan}
        areaSqm={draft.areaSqm}
        onResult={onTradeResult}
      />
      {lookup && lookup.trades.length > 0 && (
        <p className="section-note" role="status">추가하면 조회 결과도 함께 저장돼요.</p>
      )}
      <h4 className="find-title">전월세·전세가율</h4>
      <RentLookup
        key={`rent-${draft.name}|${draft.address}`}
        name={draft.name}
        address={draft.address || undefined}
        district={draft.address ? undefined : prefs.districts[0]}
        basePriceMan={draft.priceMan}
        areaSqm={draft.areaSqm}
      />

      <Fold title="집 정보" summary={homeSummary}>
        <div className="find-grid">
          {numField("면적", draft.areaSqm, (n) => set("areaSqm", n), "㎡", "0.01")}
          {numField("방", draft.rooms, (n) => set("rooms", n), "개")}
          {numField("욕실", draft.baths, (n) => set("baths", n), "개")}
          {textField("층", draft.floor, (s) => set("floor", s), "5층/15층")}
          {numField("관리비", draft.maintenanceFeeMan, (n) => set("maintenanceFeeMan", n), "만원/월", "0.1")}
        </div>
        <div className="chip-row" aria-label="향">
          {["남향", "남동향", "남서향", "동향", "서향", "북향"].map((o) => (
            <button key={o} type="button" className={draft.orientation === o ? "chip on" : "chip"}
              aria-pressed={draft.orientation === o}
              onClick={() => set("orientation", draft.orientation === o ? "" : o)}>
              {o}
            </button>
          ))}
        </div>
        <div className="chip-row" aria-label="경사">
          {([["평지", false], ["언덕", true], ["모름", null]] as [string, boolean | null][]).map(
            ([label, v]) => (
              <button key={label} type="button" className={draft.hill === v ? "chip on" : "chip"}
                aria-pressed={draft.hill === v} onClick={() => set("hill", v)}>
                {label}
              </button>
            ),
          )}
        </div>
        {textField("메모", draft.memo, (s) => set("memo", s), "수리·입주 일정")}
      </Fold>

      <Fold title="위치" summary={locSummary}>
        <div className="find-grid">
          {textField("역", draft.stationName, (s) => set("stationName", s), "사당역")}
          {numField("도보", draft.walkMin, (n) => set("walkMin", n), "분")}
        </div>
        {textField("주소", draft.address, (s) => { set("address", s); setLookup(null); }, "관악구 봉천동 123-4")}
        <div className="chip-row">
          <button type="button" className="chip-btn" disabled={geoState === "loading"} onClick={geocode}>
            {geoState === "loading" ? "좌표 찾는 중…" : "좌표 찾기"}
          </button>
          <span className="section-note" role="status">
            {draft.lat ? "지도 핀 반영" : "없으면 지도 미검증"}
          </span>
        </div>
        {geoName && <p className="section-note">{geoName}</p>}
        <div className="find-grid">
          {numField("위도", draft.lat, (n) => setDraft((d) => ({ ...d, lat: n, coordPrecision: "manual" })), "", "0.00001")}
          {numField("경도", draft.lng, (n) => setDraft((d) => ({ ...d, lng: n, coordPrecision: "manual" })), "", "0.00001")}
        </div>
      </Fold>

      <Fold title="실거래 직접 입력" summary={tradeSummary}>
        <div className="find-grid">
          <label className="find-field">
            <span>최근 실거래</span>
            <span className="field-input">
              <input type="text" inputMode="decimal" value={tradeText} aria-label="최근 실거래"
                placeholder="5억9천"
                onChange={(e) => {
                  setTradeText(e.target.value);
                  set("lastTradeMan", parsePriceMan(e.target.value));
                }} />
            </span>
          </label>
          {textField("날짜", draft.lastTradeDate, (s) => set("lastTradeDate", s), "2026-05-22")}
        </div>

      </Fold>

      {/* 3. 분석: 결론 1줄 + 숫자 3열 1번만, 근거는 접힘 */}
      <p className="sheet-verdict">{verdict}</p>
      {draft.priceMan > 0 && (
        <>
          <div className="stat-3col sheet-stats">
            <div>
              <p className="stat-label">필요현금</p>
              <p className="stat-num nowrap">
                {analysis.requiredCashMan !== null ? formatMan(analysis.requiredCashMan) : "?"}
              </p>
            </div>
            <div>
              <p className="stat-label">부족액</p>
              <p className="stat-num warn nowrap">
                {analysis.shortfallMan !== null ? formatMan(analysis.shortfallMan) : "?"}
              </p>
            </div>
            <div>
              <p className="stat-label">실거래 괴리</p>
              <p className="stat-num nowrap">
                {analysis.gapPct !== null
                  ? `${analysis.gapPct >= 0 ? "+" : ""}${analysis.gapPct}%`
                  : "미입력"}
              </p>
            </div>
          </div>
          <p className="cash-line">
            평당 {analysis.pricePerPyeongMan !== null ? formatMan(analysis.pricePerPyeongMan) : "?"}
            {" · "}조건 {analysis.passCount}/{analysis.totalChecks}
            {analysis.unknownCount > 0 ? ` · 미확인 ${analysis.unknownCount}` : ""}
          </p>
          <Fold title="조건 체크" summary="순위·의심 신호">
            <ul className="check-list">
              {analysis.checks.map((c) => (
                <li key={c.label} className={`check-item ${c.status}`}>
                  <span>{c.status === "pass" ? "✓" : c.status === "fail" ? "✕" : "?"}</span>
                  {c.label} — {c.detail}
                </li>
              ))}
            </ul>
            <p className="section-note">
              순위 {analysis.ranks.shortfall.label} · {analysis.ranks.price.label} ·{" "}
              {analysis.ranks.pricePerPyeong.label}
            </p>
            <p className="section-note">필요현금에 세금·중개 추정 포함(등기·채권 제외) · 기존 대출은 DSR 상한에서 차감 반영</p>
            {analysis.signals.length > 0 && (
              <div className="chip-row">
                {analysis.signals.map((s) => (
                  <span key={s} className="signal-chip">{s}</span>
                ))}
              </div>
            )}
          </Fold>
        </>
      )}

      {duplicates.length > 0 && (
        <div className="dup-box" role="alert">
          {duplicates.map((d) => (
            <p key={d.candidate.id} className="section-note">
              {d.level === "high" ? "같은 매물 의심" : "같은 단지 의심"}: {d.candidate.name}
              {" "}{formatMan(d.candidate.priceMan)} ({d.reasons.join(", ")})
            </p>
          ))}
          {highDup && (
            <label className="dup-ack">
              <input type="checkbox" checked={dupAck} onChange={(e) => setDupAck(e.target.checked)} />
              다른 매물 확인함 — 그래도 추가
            </label>
          )}
        </div>
      )}
      {errors.length > 0 && (
        <ul className="error-list" role="alert">
          {errors.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}
      <div className="chip-row">
        <button type="button" className="chip-btn"
          onClick={() => copy("중개사 질문", brokerQuestions(draft.name))}>
          중개사 질문 복사
        </button>
        {copiedIn("중개사 질문") && (
          <span className="section-note" role="status">{copiedIn("중개사 질문")}</span>
        )}
      </div>
      <button
        type="button"
        className="btn primary"
        style={{ width: "100%" }}
        disabled={adding}
        onClick={() => void add()}
      >
        {adding ? "좌표 찾는 중…" : "후보 추가"}
      </button>
    </div>
  );
}
