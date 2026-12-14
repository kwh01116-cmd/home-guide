// 후보 추가: 링크 / 텍스트 붙여넣기 / 직접 입력 3경로 + 자동 분석.
// 플랫폼 페이지를 읽어오는 스크래핑은 하지 않는다. 붙여넣은 텍스트만 분석한다.

import { useMemo, useState } from "react";
import { formatMan, type Conditions } from "./calc";
import type { Candidate } from "./data";
import {
  AVOID_CHIPS,
  brokerQuestions,
  findDuplicates,
  geocodeAddress,
  parseListing,
  parsePriceMan,
  prefsFromChips,
  searchPhrase,
  SEOUL_DISTRICTS,
  validateDraft,
  type ParsedListing,
  type SearchPrefs,
} from "./find";
import { analyzeDraft } from "./candidateAnalysis";
import { TradeLookup } from "./tradeLookup";
import type { Trade, TradesResult } from "./trades";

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
  lat: number;
  lng: number;
  signals: string[];
  sourceLabel: string;
}

const EMPTY: Draft = {
  name: "", priceMan: 0, areaSqm: 0, rooms: 0, baths: 0, floor: "",
  orientation: "", stationName: "", walkMin: 0, address: "", memo: "",
  url: "", lastTradeMan: 0, lastTradeDate: "", maintenanceFeeMan: 0,
  hill: null, lat: 0, lng: 0, signals: [], sourceLabel: "",
};

export interface FindPanelProps {
  chips: string[];
  conditions: Conditions;
  existing: Candidate[];
  onAdd: (c: Candidate) => void;
}

export function FindPanel({ chips, conditions, existing, onAdd }: FindPanelProps) {
  const [prefs, setPrefs] = useState<SearchPrefs>(() => prefsFromChips(chips));
  const [mode, setMode] = useState<Mode>("text");
  const [paste, setPaste] = useState("");
  const [link, setLink] = useState("");
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [priceText, setPriceText] = useState("");
  const [tradeText, setTradeText] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [copied, setCopied] = useState("");
  const [geoState, setGeoState] = useState<"idle" | "loading" | "done" | "fail">("idle");
  const [geoName, setGeoName] = useState("");
  const [dupAck, setDupAck] = useState(false);
  const [parsedInfo, setParsedInfo] = useState<ParsedListing | null>(null);
  // 자동 조회 결과. 단지명·주소가 바뀌면 다른 단지 결과일 수 있어 비운다.
  const [lookup, setLookup] = useState<{
    trades: Trade[];
    fetchedAt: string;
    reference: Trade | null;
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
      signals: p.signals,
      sourceLabel: p.sourceLabel || d.sourceLabel,
    }));
    if (p.priceMan) setPriceText(String(p.priceMan));
    setDupAck(false);
    setLookup(null);
  };

  const onTradeResult = (result: TradesResult, reference: Trade | null) => {
    setLookup({ trades: result.trades, fetchedAt: result.fetchedAt, reference });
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
      setCopied("복사 실패 — 길게 눌러 복사하세요");
    }
  };
  const toggleIn = (list: string[], v: string) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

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
      setDraft((d) => ({ ...d, lat: result.lat, lng: result.lng }));
      setGeoName(result.displayName);
      setGeoState("done");
    } else {
      setGeoState("fail");
      setGeoName("좌표를 못 찾았어요. 주소를 구체적으로 쓰거나 좌표를 직접 입력하세요");
    }
  };

  const add = () => {
    const errs = validateDraft({
      name: draft.name, priceMan: draft.priceMan, areaSqm: draft.areaSqm,
      rooms: draft.rooms, baths: draft.baths, walkMin: draft.walkMin,
      maintenanceFeeMan: draft.maintenanceFeeMan,
      lat: draft.lat || undefined, lng: draft.lng || undefined,
    });
    if (highDup && !dupAck) errs.push("같은 매물로 보이는 후보가 있어요. 아래에서 확인 후 체크하세요");
    setErrors(errs);
    if (errs.length > 0) return;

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
      builtYear: lookup?.reference?.buildYear ?? 0,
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
      lat: draft.lat || undefined,
      lng: draft.lng || undefined,
      coordApprox: draft.lat ? true : undefined,
      rooms: draft.rooms || undefined,
      baths: draft.baths || undefined,
      memo: draft.memo || undefined,
      url: draft.url || undefined,
      maintenanceFeeMan: draft.maintenanceFeeMan || undefined,
      hill: draft.hill,
      signals: analysis.signals,
      addedAt: new Date().toISOString().slice(0, 10),
      trades: lookup && lookup.trades.length > 0 ? lookup.trades : undefined,
      tradesFetchedAt:
        lookup && lookup.trades.length > 0 ? lookup.fetchedAt : undefined,
    });
  };

  const numField = (
    label: string, value: number, onChange: (n: number) => void, unit: string, step = "1",
  ) => (
    <label className="find-field">
      <span>{label}</span>
      <span className="field-input">
        <input type="number" inputMode="decimal" min={0} step={step}
          value={value || ""} placeholder="0" aria-label={label}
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

  return (
    <div className="card find-panel">
      <h3 className="find-title">1. 조건으로 찾기</h3>
      <div className="chip-row chip-scroll" aria-label="지역">
        {SEOUL_DISTRICTS.map((d) => (
          <button key={d} type="button"
            className={prefs.districts.includes(d) ? "chip on" : "chip"}
            aria-pressed={prefs.districts.includes(d)}
            onClick={() => setPrefs({ ...prefs, districts: toggleIn(prefs.districts, d) })}>
            {d}
          </button>
        ))}
      </div>
      <div className="find-grid">
        <label className="find-field">
          <span>예산 상한</span>
          <span className="field-input">
            <input type="number" inputMode="numeric" min={0} value={prefs.budgetMan || ""}
              placeholder="0" aria-label="예산 상한 만원"
              onChange={(e) => setPrefs({ ...prefs, budgetMan: Number(e.target.value) || 0 })} />
            <span className="field-unit">만원</span>
            <span className="field-eok">{formatMan(prefs.budgetMan)}</span>
          </span>
        </label>
      </div>
      <div className="chip-row">
        {[1, 2, 3, 4].map((r) => (
          <button key={r} type="button" className={prefs.rooms === r ? "chip on" : "chip"}
            aria-pressed={prefs.rooms === r} onClick={() => setPrefs({ ...prefs, rooms: r })}>
            방 {r}{r === 4 ? "+" : ""}
          </button>
        ))}
        {[5, 10, 15, 0].map((w) => (
          <button key={w} type="button" className={prefs.walkMin === w ? "chip on" : "chip"}
            aria-pressed={prefs.walkMin === w} onClick={() => setPrefs({ ...prefs, walkMin: w })}>
            {w === 0 ? "도보 무관" : `역 ${w}분`}
          </button>
        ))}
        {AVOID_CHIPS.map((a) => (
          <button key={a} type="button" className={prefs.avoids.includes(a) ? "chip on" : "chip"}
            aria-pressed={prefs.avoids.includes(a)}
            onClick={() => setPrefs({ ...prefs, avoids: toggleIn(prefs.avoids, a) })}>
            {a} 제외
          </button>
        ))}
      </div>
      <p className="find-phrase">{phrase}</p>
      <div className="find-links">
        <button type="button" className="btn primary" onClick={() => copy("검색 문구", phrase)}>
          검색 문구 복사
        </button>
        <a className="btn link-btn" target="_blank" rel="noreferrer"
          href={`https://m.land.naver.com/search/result/${encodeURIComponent(prefs.districts[0] ?? "서울")}`}>
          네이버부동산 열기
        </a>
        <a className="btn link-btn" target="_blank" rel="noreferrer"
          href="https://www.zigbang.com/home/apt/item-catalog">직방 아파트 열기</a>
        <a className="btn link-btn" target="_blank" rel="noreferrer" href="https://hogangnono.com/">
          호갱노노 열기
        </a>
      </div>
      <p className="section-note">
        네이버는 지역 검색으로 열려요. 직방·호갱노노는 검색어가 전달되지 않아 문구를 복사해 붙여넣으세요.
      </p>

      <h3 className="find-title">2. 후보 추가</h3>
      <div className="mode-row" role="tablist" aria-label="입력 방식">
        {([["link", "링크"], ["text", "텍스트 붙여넣기"], ["manual", "직접 입력"]] as [Mode, string][]).map(
          ([m, label]) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m}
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
            링크만으로는 가격을 알 수 없어요. 페이지를 읽어오지 않으니, 매물 설명을 복사해
            텍스트 탭에 붙여넣거나 아래 칸을 직접 채우세요.
            {parsedInfo?.sourceLabel ? ` 출처: ${parsedInfo.sourceLabel}` : ""}
            {parsedInfo?.sourceArticleId ? ` · 매물번호 ${parsedInfo.sourceArticleId}` : ""}
          </p>
        </>
      )}
      {mode === "text" && (
        <>
          <textarea className="find-textarea" value={paste} rows={4}
            aria-label="매물 텍스트 붙여넣기"
            placeholder="매물 설명을 붙여넣으세요. 예: 관악구 봉천동 ○○아파트 매매 6억 5,000 전용 84.3㎡ 방3 남향 5층/15층 사당역 도보 7분"
            onChange={(e) => {
              setPaste(e.target.value);
              if (e.target.value.trim()) applyParsed(parseListing(e.target.value));
            }} />
          {parsedInfo && paste.trim() && (
            <p className="section-note" role="status">
              읽은 값: {parsedInfo.name || "단지명 ?"} · {parsedInfo.priceMan ? formatMan(parsedInfo.priceMan) : "가격 ?"}
              {parsedInfo.areaSqm ? ` · 전용 ${parsedInfo.areaSqm}㎡` : ""}
              {parsedInfo.missingFields.length > 0 ? ` · 직접 입력 필요: ${parsedInfo.missingFields.join(", ")}` : ""}
            </p>
          )}
        </>
      )}

      <div className="find-grid">
        {textField("단지명 *", draft.name, (s) => { set("name", s); setLookup(null); }, "예: 무학아파트")}
        <label className="find-field">
          <span>가격 *</span>
          <span className="field-input">
            <input type="text" inputMode="decimal" value={priceText} aria-label="가격"
              placeholder="6억5천 또는 65000"
              onChange={(e) => {
                setPriceText(e.target.value);
                set("priceMan", parsePriceMan(e.target.value));
              }} />
            <span className="field-eok">{draft.priceMan ? formatMan(draft.priceMan) : ""}</span>
          </span>
        </label>
        {numField("전용면적", draft.areaSqm, (n) => set("areaSqm", n), "㎡", "0.01")}
        {numField("방", draft.rooms, (n) => set("rooms", n), "개")}
        {numField("욕실", draft.baths, (n) => set("baths", n), "개")}
        {textField("층", draft.floor, (s) => set("floor", s), "예: 5층/15층")}
        {textField("역 이름", draft.stationName, (s) => set("stationName", s), "예: 사당역")}
        {numField("역 도보", draft.walkMin, (n) => set("walkMin", n), "분")}
        {textField("주소", draft.address, (s) => { set("address", s); setLookup(null); }, "예: 관악구 봉천동 123-4")}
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
        {([["평지", false], ["언덕", true], ["경사 모름", null]] as [string, boolean | null][]).map(
          ([label, v]) => (
            <button key={label} type="button" className={draft.hill === v ? "chip on" : "chip"}
              aria-pressed={draft.hill === v} onClick={() => set("hill", v)}>
              {label}
            </button>
          ),
        )}
      </div>
      <div className="find-grid">
        <label className="find-field">
          <span>최근 실거래</span>
          <span className="field-input">
            <input type="text" inputMode="decimal" value={tradeText} aria-label="최근 실거래"
              placeholder="5억9천 또는 59000"
              onChange={(e) => {
                setTradeText(e.target.value);
                set("lastTradeMan", parsePriceMan(e.target.value));
              }} />
            <span className="field-eok">{draft.lastTradeMan ? formatMan(draft.lastTradeMan) : ""}</span>
          </span>
        </label>
        {textField("실거래 날짜", draft.lastTradeDate, (s) => set("lastTradeDate", s), "예: 2026-05-22")}
      </div>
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
        <p className="section-note" role="status">
          기준 거래로 최근 실거래 칸을 채웠어요. 후보로 추가하면 조회 결과{" "}
          {lookup.trades.length}건이 함께 저장돼요.
        </p>
      )}
      {textField("메모", draft.memo, (s) => set("memo", s), "수리 상태, 입주 일정 등")}

      <div className="find-links">
        <button type="button" className="btn" disabled={geoState === "loading"} onClick={geocode}>
          {geoState === "loading" ? "좌표 찾는 중…" : "주소로 좌표 찾기"}
        </button>
        <span className="section-note" role="status">
          {draft.lat ? `좌표 ${draft.lat.toFixed(5)}, ${draft.lng.toFixed(5)} · 지도 핀 반영` : "좌표 없으면 지도 미검증 목록에 들어가요"}
        </span>
      </div>
      {geoName && <p className="section-note">{geoName}</p>}
      <div className="find-grid">
        {numField("위도 직접 입력", draft.lat, (n) => set("lat", n), "", "0.00001")}
        {numField("경도 직접 입력", draft.lng, (n) => set("lng", n), "", "0.00001")}
      </div>

      <h3 className="find-title">3. 분석</h3>
      <p className="find-phrase">{analysis.conclusion}</p>
      <div className="stat-3col">
        <div>
          <p className="stat-label">필요현금</p>
          <p className="stat-num">{analysis.requiredCashMan !== null ? formatMan(analysis.requiredCashMan) : "?"}</p>
        </div>
        <div>
          <p className="stat-label">부족액</p>
          <p className="stat-num warn">{analysis.shortfallMan !== null ? formatMan(analysis.shortfallMan) : "?"}</p>
        </div>
        <div>
          <p className="stat-label">평당가</p>
          <p className="stat-num">{analysis.pricePerPyeongMan !== null ? formatMan(analysis.pricePerPyeongMan) : "?"}</p>
        </div>
        <div>
          <p className="stat-label">실거래 괴리</p>
          <p className="stat-num">{analysis.gapPct !== null ? `${analysis.gapPct >= 0 ? "+" : ""}${analysis.gapPct}%` : "미입력"}</p>
        </div>
        <div>
          <p className="stat-label">조건 적합</p>
          <p className="stat-num">{analysis.passCount}/{analysis.totalChecks}</p>
          <p className="stat-note">미확인 {analysis.unknownCount}</p>
        </div>
        <div>
          <p className="stat-label">기존 후보 중</p>
          <p className="stat-num">{analysis.ranks.shortfall.rank ? `${analysis.ranks.shortfall.rank}위` : "?"}</p>
          <p className="stat-note">{analysis.ranks.shortfall.label}</p>
        </div>
      </div>
      <ul className="check-list">
        {analysis.checks.map((c) => (
          <li key={c.label} className={`check-item ${c.status}`}>
            <span>{c.status === "pass" ? "✓" : c.status === "fail" ? "✕" : "?"}</span>
            {c.label} — {c.detail}
          </li>
        ))}
      </ul>
      <p className="section-note">
        순위: {analysis.ranks.price.label} · {analysis.ranks.pricePerPyeong.label}.
        필요현금은 세금·수수료 제외, 기존 대출은 한도에 반영되지 않아요.
      </p>
      {analysis.signals.length > 0 && (
        <div className="chip-row">
          {analysis.signals.map((s) => (
            <span key={s} className="signal-chip">{s}</span>
          ))}
        </div>
      )}
      {duplicates.length > 0 && (
        <div className="dup-box" role="alert">
          <p className="find-label">중복 의심</p>
          {duplicates.map((d) => (
            <p key={d.candidate.id} className="section-note">
              {d.level === "high" ? "같은 매물일 수 있어요" : "같은 단지일 수 있어요"}: {d.candidate.name}
              {" "}{formatMan(d.candidate.priceMan)} ({d.reasons.join(", ")})
            </p>
          ))}
          {highDup && (
            <label className="dup-ack">
              <input type="checkbox" checked={dupAck} onChange={(e) => setDupAck(e.target.checked)} />
              다른 매물인 것 확인했어요, 그래도 추가
            </label>
          )}
        </div>
      )}
      {errors.length > 0 && (
        <ul className="error-list" role="alert">
          {errors.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}
      <div className="find-links">
        <button type="button" className="btn" onClick={() => copy("중개사 질문", brokerQuestions(draft.name))}>
          중개사 질문 복사
        </button>
        <button type="button" className="btn primary" onClick={add}>
          후보로 추가하고 상세 보기
        </button>
      </div>
      {copied && <p className="section-note" role="status">{copied}</p>}
      <p className="section-note">추가한 후보는 이 기기에 저장돼요. 상세에서 저장·제외·단계·삭제를 할 수 있어요.</p>
    </div>
  );
}
