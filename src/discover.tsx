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
import { ComplexSpecRows } from "./specRows";
import { groupByComplex } from "./grouping";
import {
  DISCOVER_SAVING_MONTHS,
  discoverBudgetMan,
  discoverShortfallCapMan,
  withinDiscoverRange,
} from "./discoverRange";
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
  conditions: Conditions,
  fetchFn: typeof fetch = fetch,
): Promise<DiscoverResult> {
  const res = await fetchFn("/api/discover", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sido: prefs.sido ?? "seoul",
      districts: prefs.districts,
      // "예산 무관"(0)을 그대로 보내면 서버 중앙값 필터가 꺼져 부족액이
      // 수십억인 단지가 거래 건수순으로 올라온다. 내 조건의 닿는 범위
      // (discoverRange)로 바꿔 보낸다. 직접 정한 찾기 예산은 존중한다.
      budgetMan: discoverBudgetMan(prefs.budgetMan, conditions),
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

/** 제안 단지 좌표 상태. 지도 핀과 집 찾기 카드가 같은 값을 본다. */
export type SuggestionCoordState =
  | { status: "pending" }
  | {
      status: "located";
      lat: number;
      lng: number;
      precision: CoordPrecision;
    }
  | { status: "unlocated"; reason: string };

/** 지도에 넘기는 제안 단지 한 곳 (면적형 변형 포함). */
export interface SuggestionMapItem {
  /** groupByComplex 키 */
  key: string;
  name: string;
  district: string;
  dong: string;
  variants: DiscoverSuggestion[];
  coord: SuggestionCoordState;
}

export function suggestionGeocodeQuery(s: DiscoverSuggestion): string {
  // 실측(2026-12-16): "구 동 지번 단지명" 질의는 Nominatim에서 거의
  // 잡히지 않고, "단지명 동 구"가 단지·인근 POI로 잡힌다.
  return [s.name, s.dong, s.district].filter(Boolean).join(" ");
}

/**
 * 집 찾기 제안 목록과 지도 핀이 같은 단지를 보도록 그룹핑을 한 곳에서 한다.
 * 주거 유형 필터 → 부족액순 정렬 → 같은 단지 면적형 묶기 → 닿는 범위 분리.
 *
 * groups는 지금·저축으로 닿는 범위(부족액 ≤ 월 저축 36개월분)만 담는다.
 * 지도 핀·제안 개수·기본 목록은 이쪽만 본다. 범위를 넘는 단지는
 * farGroups로 분리해, 닿는 범위 후보가 없을 때만 "예산 밖" 구간으로
 * 보여준다(추천이 아님을 명시). 중앙값은 조회 예산 안이어도 최근
 * 실거래가 튀면 부족액이 범위를 넘을 수 있어 여기서 한 번 더 가른다.
 */
export function suggestionGroups(
  result: DiscoverResult,
  prefs: SearchPrefs,
  conditions: Conditions,
) {
  const typeFiltered = result.suggestions.filter((s) =>
    housingTypeMatches(
      classifyHousingType(s.name, s.areaSqm),
      prefs.housingTypes,
    ),
  );
  const byShortfall = (a: DiscoverSuggestion, b: DiscoverSuggestion) =>
    evaluateCandidate(a.latestPriceMan, conditions).shortfallMan -
    evaluateCandidate(b.latestPriceMan, conditions).shortfallMan;
  const sortedAll = [...typeFiltered].sort(byShortfall);
  const allGroups = groupByComplex(sortedAll, {
    name: (s) => s.name,
    district: (s) => s.district,
    dong: (s) => s.dong,
    areaSqm: (s) => s.areaSqm,
  }).sort(
    (a, b) =>
      Math.min(
        ...a.variants.map(
          (s) => evaluateCandidate(s.latestPriceMan, conditions).shortfallMan,
        ),
      ) -
      Math.min(
        ...b.variants.map(
          (s) => evaluateCandidate(s.latestPriceMan, conditions).shortfallMan,
        ),
      ),
  );
  const inRange = (group: (typeof allGroups)[number]) =>
    group.variants.some((s) =>
      withinDiscoverRange(s.latestPriceMan, conditions),
    );
  const groups = allGroups.filter(inRange);
  const farGroups = allGroups.filter((g) => !inRange(g));
  const inRangeKeys = new Set(
    groups.flatMap((g) => g.variants.map((s) => suggestionKey(s))),
  );
  return {
    groups,
    farGroups,
    sorted: sortedAll.filter((s) => inRangeKeys.has(suggestionKey(s))),
    farSorted: sortedAll.filter((s) => !inRangeKeys.has(suggestionKey(s))),
    hiddenByType: result.suggestions.length - typeFiltered.length,
    shortfallCapMan: discoverShortfallCapMan(conditions),
    /** 그룹 대표 면적형: 부족액이 가장 적은 변형 (카드 기본 선택과 동일) */
    representativeOf: (group: (typeof allGroups)[number]) =>
      [...group.variants].sort(byShortfall)[0]!,
  };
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
  coordStates,
  onShowOnMap,
}: {
  result: DiscoverResult;
  conditions: Conditions;
  prefs: SearchPrefs;
  existingKeys: Set<string>;
  onAdd: (candidate: Candidate) => void;
  /** 그룹 키 → 좌표 상태 (지도 핀과 동기화) */
  coordStates?: Record<string, SuggestionCoordState>;
  onShowOnMap?: (groupKey: string) => void;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string>>({});
  const [addingKey, setAddingKey] = useState<string | null>(null);
  // 지도 핀용으로 이미 찾은 좌표가 있으면 재사용하고, 없을 때만
  // 추가 시점에 한 번 지오코딩한다. 실패하면 좌표 없이 추가되고
  // 지도 위치 미확인 목록에 남는다.
  const addSuggestion = async (s: DiscoverSuggestion, groupKey?: string) => {
    const key = suggestionKey(s);
    if (addingKey) return;
    const known = groupKey ? coordStates?.[groupKey] : undefined;
    if (known?.status === "located") {
      onAdd(suggestionToCandidate(s, known));
      return;
    }
    setAddingKey(key);
    const coord = await geocodeAddress(suggestionGeocodeQuery(s)).catch(
      () => null,
    );
    setAddingKey(null);
    onAdd(suggestionToCandidate(s, coord));
  };
  // 지도 핀과 같은 그룹핑(suggestionGroups)을 쓴다.
  const {
    groups,
    farGroups,
    sorted,
    farSorted,
    hiddenByType,
    shortfallCapMan,
    representativeOf,
  } = suggestionGroups(result, prefs, conditions);
  const selectedOf = (group: (typeof groups)[number]) =>
    group.variants.find((s) => suggestionKey(s) === selectedByGroup[group.key]) ??
    representativeOf(group);
  const isUnknownGroup = (group: (typeof groups)[number]) =>
    group.variants.every(
      (s) => classifyHousingType(s.name, s.areaSqm).type === "unknown",
    );
  const knownGroups = groups.filter((g) => !isUnknownGroup(g));
  const unknownGroups = groups.filter(isUnknownGroup);
  const openSuggestion =
    [...sorted, ...farSorted].find((s) => suggestionKey(s) === openKey) ??
    null;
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
                  <div className="card-title-row">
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
                    <span className="spec-type-chip">{housingTypeChipText(cls)}</span>
                  </div>
                  <span className={ev.affordable ? "verdict ok" : "verdict"}>
                    {ev.affordable
                      ? "실거래가면 가능"
                      : ev.verdict === "borderline"
                        ? "경계 · 확인 필요"
                        : "현금 부족"}
                  </span>
                </div>
                {(() => {
                  const coord = coordStates?.[group.key];
                  return (
                    <ComplexSpecRows
                      location={`${s.district} ${s.dong}`.trim()}
                      areaSqm={s.areaSqm}
                      buildYear={s.buildYear}
                      pinNote={
                        coord?.status === "located"
                          ? coord.precision === "dong"
                            ? "동 중심 대략 핀"
                            : "지도 핀 표시됨"
                          : null
                      }
                      mapAction={
                        coord?.status === "located"
                          ? {
                              label: "지도 →",
                              onClick: () => onShowOnMap?.(group.key),
                            }
                          : null
                      }
                      locationStatus={
                        coord && coord.status !== "located"
                          ? coord.status === "pending"
                            ? "위치 확인 중…"
                            : "위치 미확인"
                          : null
                      }
                    />
                  );
                })()}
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
                          전용 {v.areaSqm}㎡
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
                    <p className="stat-label">부족액</p>
                    <p className={`stat-num${ev.shortfallMan > 0 ? " warn" : ""}`}>{formatMan(ev.shortfallMan)}</p>
                    <p className="stat-note">필요현금 {formatMan(ev.requiredCashMan)}</p>
                  </div>
                  <div>
                    <p className="stat-label">거래 건수</p>
                    <p className="stat-num">{s.tradeCount}건</p>
                    <p className="stat-note">중앙값 {formatMan(s.medianPriceMan)}</p>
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
                      void addSuggestion(s, group.key);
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
  const rangeNote =
    shortfallCapMan > 0
      ? `지금 살 수 있거나 부족액이 월 저축 ${DISCOVER_SAVING_MONTHS}개월분(${formatMan(shortfallCapMan)}) 이내인 단지만 제안해요.`
      : "월 저축이 0이라 지금 살 수 있는 단지만 제안해요.";
  return (
    <section aria-label="실거래 단지 제안">
      <h2 className="section-title">
        {groups.length > 0
          ? `실거래 단지 제안 ${groups.length}곳`
          : farGroups.length > 0
            ? "닿는 범위 제안은 없어요"
            : "실거래 단지 제안 0곳"}
      </h2>
      <p className="section-note">
        {result.districts.length ? result.districts.join("·") : districtLabel(prefs.districts, prefs.sido ?? "seoul")} · 최근 {result.months}개월
        {result.budgetMan > 0 ? ` · 중앙값 ${formatMan(result.budgetMan)} 이하` : ""} ·
        부족액 적은 순
        {result.warnings ? ` · 일부 기간 조회 실패 ${result.warnings.failedMonths}건` : ""}
      </p>
      <p className="section-note">
        {prefs.budgetMan > 0
          ? `찾기 예산 ${formatMan(prefs.budgetMan)} 기준으로 조회했어요. ${rangeNote}`
          : `예산 무관이어도 무제한으로 보지 않아요. ${rangeNote}`}
      </p>
      <p className="section-note">{result.note}</p>
      <p className="section-note" role="status">
        {(() => {
          const states = groups.map((g) => coordStates?.[g.key]);
          const located = states.filter((c) => c?.status === "located").length;
          const pending = states.filter((c) => c?.status === "pending").length;
          const unlocated = states.filter(
            (c) => c?.status === "unlocated",
          ).length;
          return `지도 보기 핀 ${located}곳${pending ? ` · 위치 확인 중 ${pending}곳` : ""}${unlocated ? ` · 위치 미확인 ${unlocated}곳 (핀 없음)` : ""}`;
        })()}
      </p>
      {hiddenByType > 0 && (
        <p className="section-note" role="status">
          주거 유형 조건으로 면적형 {hiddenByType}개를 숨겼어요. 유형 미확인 단지는
          아래 별도 섹션에 모아 보여줘요.
        </p>
      )}
      {groups.length === 0 && farGroups.length === 0 ? (
        <div className="card" role="status">
          <h3>조건에 맞는 최근 거래 단지가 없어요</h3>
          <p className="card-meta">
            찾기 예산을 올리거나 지역을 넓혀 다시 적용해 보세요. 거래가 드문
            지역은 제안이 비어 있을 수 있어요.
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
              <p className="section-note">유형 근거가 약해 따로 모았어요.</p>
              <div className="card-list">{unknownGroups.map(renderGroup)}</div>
            </>
          )}
          {farGroups.length > 0 &&
            (groups.length > 0 ? (
              <p className="section-note" role="status">
                예산 밖 {farGroups.length}곳은 추천에서 뺐어요. 부족액이 월
                저축 {DISCOVER_SAVING_MONTHS}개월분을 넘어요.
              </p>
            ) : (
              <>
                <h3 className="section-title">
                  예산 밖 {farGroups.length}곳 (추천 아님)
                </h3>
                <p className="section-note">
                  닿는 범위 단지가 없어 가장 가까운 순으로만 보여줘요. 부족액이
                  월 저축 {DISCOVER_SAVING_MONTHS}개월분을 넘어 지금 계획으로는
                  닿지 않아요. 지역을 넓히거나 찾기 예산·저축 계획을 바꿔
                  보세요.
                </p>
                <div className="card-list">
                  {farGroups.slice(0, 5).map(renderGroup)}
                </div>
                {farGroups.length > 5 && (
                  <p className="section-note" role="status">
                    나머지 예산 밖 {farGroups.length - 5}곳은 숨겼어요.
                  </p>
                )}
              </>
            ))}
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
              void addSuggestion(
                openSuggestion,
                [...groups, ...farGroups].find((g) =>
                  g.variants.some(
                    (v) => suggestionKey(v) === suggestionKey(openSuggestion),
                  ),
                )?.key,
              );
            }}
            onClose={() => setOpenKey(null)}
          />
        </Sheet>
      )}
    </section>
  );
}
