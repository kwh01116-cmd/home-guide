// 실거래 기반 단지 후보 제안: 공공데이터 실거래만 묶어 보여준다.
// 플랫폼 매물 수집은 하지 않으며, 제안 단지에 지금 매물이 있다는 뜻이 아니다.

import { useState } from "react";
import { evaluateCandidate, formatMan, type Conditions } from "./calc";
import type { Candidate } from "./data";
import { DiscoverDetail } from "./discoverDetail";
import { districtLabel, geocodeAddress, type SearchPrefs } from "./find";
import {
  classifyHousingType,
  housingTypeChipText,
  housingTypeMatches,
} from "./housingType";
import { Sheet } from "./ui";
import { groupByComplex } from "./grouping";
import type { CoordPrecision } from "./transport";

export interface DiscoverSuggestion {
  name: string;
  district: string;
  dong: string;
  areaSqm: number;
  buildYear: number | null;
  tradeCount: number;
  latestDate: string;
  latestPriceMan: number;
  latestFloor: number | null;
  medianPriceMan: number;
  minPriceMan: number;
  maxPriceMan: number;
  /** 단지 정보 조회용 지번 코드. 구버전 캐시 제안에는 없을 수 있다. */
  jibun?: string;
  sggCd?: string;
  umdCd?: string;
  bonbun?: string;
  bubun?: string;
  landCd?: string;
}

export interface DiscoverResult {
  suggestions: DiscoverSuggestion[];
  source: string;
  fetchedAt: string;
  districts: string[];
  districtCount?: number;
  budgetMan: number;
  months: number;
  note: string;
  warnings?: { failedMonths: number };
}

export async function fetchDiscover(
  prefs: SearchPrefs,
  fetchFn: typeof fetch = fetch,
): Promise<DiscoverResult> {
  const res = await fetchFn("/api/discover", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sido: prefs.sido ?? "seoul",
      districts: prefs.districts,
      budgetMan: prefs.budgetMan,
      months: 6,
    }),
  });
  const body = (await res.json().catch(() => null)) as
    | (DiscoverResult & { ok: true })
    | { ok: false; error?: { message?: string } }
    | null;
  if (!res.ok || !body || !("suggestions" in body)) {
    const message =
      body && "error" in body && body.error?.message
        ? body.error.message
        : "단지 제안을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.";
    throw new Error(message);
  }
  return body;
}

export function suggestionKey(s: DiscoverSuggestion): string {
  const name = s.name.replace(/[\s·\-_]/g, "").replace(/아파트$/, "");
  return `${s.district}|${s.dong}|${name}|${Math.round(s.areaSqm)}`;
}

export function suggestionToCandidate(
  s: DiscoverSuggestion,
  coord?: { lat: number; lng: number; precision?: CoordPrecision } | null,
): Candidate {
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: `custom-discover-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: s.name,
    // 호가가 아니라 최근 실거래가를 기준가로 둔다. 화면·상세에 명시한다.
    priceMan: s.latestPriceMan,
    areaSqm: s.areaSqm,
    address: `${s.district} ${s.dong}`.trim(),
    stationWalkMin: 0,
    gapPct: 0,
    gapNote: "기준가가 실거래라 괴리 0",
    lastTradeMan: s.latestPriceMan,
    lastTradeDate: s.latestDate,
    builtYear: s.buildYear ?? 0,
    orientation: "",
    floor: s.latestFloor ? `최근 거래 ${s.latestFloor}층` : "",
    strength: `최근 6개월 실거래 ${s.tradeCount}건 · 중앙값 ${formatMan(s.medianPriceMan)}`,
    weakness: "현재 매물·호가 미확인",
    detail: {
      verdict: "실거래로 찾은 단지예요. 실제 매물 호가를 확인해야 판단할 수 있어요.",
      priceBasis: `기준가 ${formatMan(s.latestPriceMan)}는 ${s.latestDate} 실거래예요 (호가 아님). 최근 거래 ${s.tradeCount}건, ${formatMan(s.minPriceMan)}~${formatMan(s.maxPriceMan)}.`,
      neighborhood: `${s.district} ${s.dong}. 역 도보·언덕은 아직 확인하지 않았어요.`,
      risk: "지금 팔리는 매물이 없을 수 있어요. 호가가 실거래보다 높으면 부족액이 커져요.",
      nextAction: "플랫폼에서 이 단지 매물을 찾아 호가를 붙여넣어 다시 분석하세요.",
    },
    ...(coord
      ? {
          lat: coord.lat,
          lng: coord.lng,
          coordApprox: coord.precision !== "exact",
          coordPrecision: coord.precision ?? "unknown",
        }
      : {}),
    source: "국토교통부 실거래 (공공데이터)",
    sourceId: "",
    checkedAt: today,
    addedAt: today,
    memo: "실거래 단지 제안에서 추가",
  };
}

export function DiscoverPanel({
  result,
  conditions,
  prefs,
  existingKeys,
  onAdd,
}: {
  result: DiscoverResult;
  conditions: Conditions;
  prefs: SearchPrefs;
  existingKeys: Set<string>;
  onAdd: (candidate: Candidate) => void;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string>>({});
  const [addingKey, setAddingKey] = useState<string | null>(null);
  // 추가 버튼을 누른 시점에 한 번만 지오코딩해 지도 핀에 바로 반영한다.
  // 실패하면 좌표 없이 추가되고 지도 위치 미확인 목록에 남는다.
  const addSuggestion = async (s: DiscoverSuggestion) => {
    const key = suggestionKey(s);
    if (addingKey) return;
    setAddingKey(key);
    const query = [s.district, s.dong, s.jibun, s.name].filter(Boolean).join(" ");
    const coord = await geocodeAddress(query).catch(() => null);
    setAddingKey(null);
    onAdd(suggestionToCandidate(s, coord));
  };
  const typeFiltered = result.suggestions.filter((s) =>
    housingTypeMatches(
      classifyHousingType(s.name, s.areaSqm),
      prefs.housingTypes,
    ),
  );
  const hiddenByType = result.suggestions.length - typeFiltered.length;
  const sorted = [...typeFiltered].sort(
    (a, b) =>
      evaluateCandidate(a.latestPriceMan, conditions).shortfallMan -
      evaluateCandidate(b.latestPriceMan, conditions).shortfallMan,
  );
  // 같은 단지의 면적형은 카드 하나로 묶고, 카드 안에서 면적형을 고른다.
  const groups = groupByComplex(sorted, {
    name: (s) => s.name,
    district: (s) => s.district,
    dong: (s) => s.dong,
    areaSqm: (s) => s.areaSqm,
  }).sort(
    (a, b) =>
      Math.min(...a.variants.map((s) => evaluateCandidate(s.latestPriceMan, conditions).shortfallMan)) -
      Math.min(...b.variants.map((s) => evaluateCandidate(s.latestPriceMan, conditions).shortfallMan)),
  );
  const selectedOf = (group: (typeof groups)[number]) =>
    group.variants.find((s) => suggestionKey(s) === selectedByGroup[group.key]) ??
    [...group.variants].sort(
      (a, b) =>
        evaluateCandidate(a.latestPriceMan, conditions).shortfallMan -
        evaluateCandidate(b.latestPriceMan, conditions).shortfallMan,
    )[0]!;
  const isUnknownGroup = (group: (typeof groups)[number]) =>
    group.variants.every(
      (s) => classifyHousingType(s.name, s.areaSqm).type === "unknown",
    );
  const knownGroups = groups.filter((g) => !isUnknownGroup(g));
  const unknownGroups = groups.filter(isUnknownGroup);
  const openSuggestion =
    sorted.find((s) => suggestionKey(s) === openKey) ?? null;
  const renderGroup = (group: (typeof groups)[number]) => {

            const s = selectedOf(group);
            const ev = evaluateCandidate(s.latestPriceMan, conditions);
            const added = existingKeys.has(suggestionKey(s));
            const cls = classifyHousingType(s.name, s.areaSqm);
            return (
              <article
                className="card card-tappable"
                key={group.key}
                onClick={() => setOpenKey(suggestionKey(s))}
              >
                <div className="card-head">
                  <div>
                    <h3>
                      <button
                        type="button"
                        className="card-title-btn"
                        aria-label={`${s.name} 단지 상세 보기`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenKey(suggestionKey(s));
                        }}
                      >
                        {s.name}
                      </button>
                    </h3>
                    <p className="card-meta">
                      {s.district} {s.dong}
                      {s.areaSqm > 0 ? ` · 전용 ${s.areaSqm}㎡` : ""}
                      {s.buildYear ? ` · ${s.buildYear}년` : ""}
                    </p>
                    <div className="chip-row" style={{ margin: "8px 0 0" }}>
                      <span className="signal-chip">{housingTypeChipText(cls)}</span>
                    </div>
                  </div>
                  <span className={ev.affordable ? "verdict ok" : "verdict"}>
                    {ev.affordable
                      ? "실거래가면 가능"
                      : ev.verdict === "borderline"
                        ? "경계 · 확인 필요"
                        : "현금 부족"}
                  </span>
                </div>
                  {group.variants.length > 1 && (
                    <div className="chip-row variant-row" role="group" aria-label={`${s.name} 면적형 선택`}>
                      {group.variants.map((v) => (
                        <button
                          key={suggestionKey(v)}
                          type="button"
                          className={suggestionKey(v) === suggestionKey(s) ? "chip variant-chip on" : "chip variant-chip"}
                          aria-pressed={suggestionKey(v) === suggestionKey(s)}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedByGroup((prev) => ({ ...prev, [group.key]: suggestionKey(v) }));
                          }}
                        >
                          전용 {v.areaSqm}㎡ · {formatMan(v.latestPriceMan)}
                        </button>
                      ))}
                    </div>
                  )}
                <div className="stat-3col">
                  <div>
                    <p className="stat-label">최근 실거래</p>
                    <p className="stat-num">{formatMan(s.latestPriceMan)}</p>
                    <p className="stat-note">{s.latestDate}</p>
                  </div>
                  <div>
                    <p className="stat-label">거래 건수</p>
                    <p className="stat-num">{s.tradeCount}건</p>
                    <p className="stat-note">중앙값 {formatMan(s.medianPriceMan)}</p>
                  </div>
                  <div>
                    <p className="stat-label">부족액</p>
                    <p className="stat-num">{formatMan(ev.shortfallMan)}</p>
                    <p className="stat-note">필요현금 {formatMan(ev.requiredCashMan)}</p>
                  </div>
                </div>
                <div className="card-actions">
                  <button
                    type="button"
                    className="btn card-open"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenKey(suggestionKey(s));
                    }}
                  >
                    단지 상세
                  </button>
                  <button
                    type="button"
                    className="btn primary card-open"
                    disabled={added || addingKey !== null}
                    onClick={(e) => {
                      e.stopPropagation();
                      void addSuggestion(s);
                    }}
                  >
                    {added
                      ? "이미 후보에 있어요"
                      : addingKey === suggestionKey(s)
                        ? "좌표 찾는 중…"
                        : "내 후보로 추가"}
                  </button>
                </div>
              </article>
            );
  };
  return (
    <section aria-label="실거래 단지 제안">
      <h2 className="section-title">실거래 단지 제안 {groups.length}곳</h2>
      <p className="section-note">
        {result.districts.length ? result.districts.join("·") : districtLabel(prefs.districts, prefs.sido ?? "seoul")} · 최근 {result.months}개월
        {result.budgetMan > 0 ? ` · 중앙값 ${formatMan(result.budgetMan)} 이하` : ""} ·
        부족액 적은 순
        {result.warnings ? ` · 일부 기간 조회 실패 ${result.warnings.failedMonths}건` : ""}
      </p>
      <p className="section-note">{result.note}</p>
      {hiddenByType > 0 && (
        <p className="section-note" role="status">
          주거 유형 조건으로 면적형 {hiddenByType}개를 숨겼어요. 유형 미확인 단지는
          아래 별도 섹션에 모아 보여줘요.
        </p>
      )}
      {sorted.length === 0 ? (
        <div className="card" role="status">
          <h3>조건에 맞는 최근 거래 단지가 없어요</h3>
          <p className="card-meta">
            예산을 올리거나 지역을 넓혀 다시 적용해 보세요. 거래가 드문 지역은
            제안이 비어 있을 수 있어요.
          </p>
        </div>
      ) : (
        <>
          {knownGroups.length > 0 && (
            <div className="card-list">{knownGroups.map(renderGroup)}</div>
          )}
          {unknownGroups.length > 0 && (
            <>
              <h3 className="section-title">유형 미확인 {unknownGroups.length}곳</h3>
              <p className="section-note">아파트인지 오피스텔인지 근거가 약한 단지예요. 대출·세금 전제가 달라질 수 있어 따로 모았어요.</p>
              <div className="card-list">{unknownGroups.map(renderGroup)}</div>
            </>
          )}
        </>
      )}
      {openSuggestion && (
        <Sheet
          label={`${openSuggestion.name} 단지 상세`}
          onClose={() => setOpenKey(null)}
        >
          <DiscoverDetail
            key={suggestionKey(openSuggestion)}
            suggestion={openSuggestion}
            conditions={conditions}
            prefs={prefs}
            alreadyAdded={existingKeys.has(suggestionKey(openSuggestion))}
            onAdd={() => {
              setOpenKey(null);
              void addSuggestion(openSuggestion);
            }}
            onClose={() => setOpenKey(null)}
          />
        </Sheet>
      )}
    </section>
  );
}
