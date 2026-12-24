// 실거래 기반 단지 후보 제안: 공공데이터 실거래만 묶어 보여준다.
// 플랫폼 매물 수집은 하지 않으며, 제안 단지에 지금 매물이 있다는 뜻이 아니다.

import { useState } from "react";
import { evaluateCandidate, formatMan, type Conditions } from "./calc";
import type { Candidate } from "./data";
import { DiscoverDetail } from "./discoverDetail";
import { districtLabel, geocodeAddress, type SearchPrefs } from "./find";
import {
  classifyHousingType,
  housingTypeMatches,
} from "./housingType";
import { Sheet } from "./ui";
import { ListGroup, StatusChip } from "./listUi";
import { Icon } from "./brand/Icon";
import { groupByComplex } from "./grouping";
import {
  DISCOVER_SAVING_MONTHS,
  discoverBudgetMan,
  discoverHeadline,
  discoverShortfallCapMan,
  withinDiscoverRange,
} from "./discoverRange";
import type { CoordPrecision } from "./transport";
import { defaultSuggestionFilter } from "./discoverFilter";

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
        : "단지 제안을 불러오지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.";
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
  const typeFiltered = result.suggestions.filter(
    (s) =>
      housingTypeMatches(
        classifyHousingType(s.name, s.areaSqm),
        prefs.housingTypes,
      ) &&
      // 찾기 예산 하한보다 싼 면적형은 제안에서 뺀다. 하한이 없으면(0)
      // 기존처럼 전부 본다.
      ((prefs.budgetMinMan ?? 0) <= 0 ||
        s.latestPriceMan >= (prefs.budgetMinMan ?? 0)),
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
    /** 부족액 비교자: 덱 거르기·대표 선택(discoverFilter)이 같은 기준을 쓴다 */
    byShortfall,
  };
}

export function suggestionKey(s: DiscoverSuggestion): string {
  const name = s.name.replace(/[\s·\-_]/g, "").replace(/아파트$/, "");
  return `${s.district}|${s.dong}|${name}|${Math.round(s.areaSqm)}`;
}

/**
 * 제안 단지의 결정적 후보 id. 같은 단지·면적형이면 언제 불러와도 같은
 * id라, 한 장씩 덱 판정(localStorage)과 담은 후보가 조회마다 갈라지지
 * 않는다. 담은 후보 추가 쪽에서는 같은 id 중복을 막는다(App).
 */
export function suggestionCandidateId(s: DiscoverSuggestion): string {
  return `custom-discover-${suggestionKey(s)}`;
}

export function suggestionToCandidate(
  s: DiscoverSuggestion,
  coord?: { lat: number; lng: number; precision?: CoordPrecision } | null,
): Candidate {
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: suggestionCandidateId(s),
    name: s.name,
    // 호가가 아니라 최근 실거래가를 기준가로 둔다. 화면·상세에 명시한다.
    priceMan: s.latestPriceMan,
    areaSqm: s.areaSqm,
    address: `${s.district} ${s.dong}`.trim(),
    stationWalkMin: 0,
    // 기준가 자체가 실거래라 괴리는 0%가 아니라 미확인이다.
    // hasKnownGap(data.ts)이 이 후보의 괴리 숫자 표시를 막는다.
    gapPct: 0,
    gapNote: "실거래 기준 · 호가 미확인",
    lastTradeMan: s.latestPriceMan,
    lastTradeDate: s.latestDate,
    builtYear: s.buildYear ?? 0,
    orientation: "",
    floor: s.latestFloor ? `최근 거래 ${s.latestFloor}층` : "",
    strength: `최근 6개월 실거래 ${s.tradeCount}건 · 중앙값 ${formatMan(s.medianPriceMan)}`,
    weakness: "현재 매물·호가 미확인",
    detail: {
      verdict: "실거래로 찾은 단지입니다. 실제 매물 호가를 확인해야 판단할 수 있습니다.",
      priceBasis: `기준가 ${formatMan(s.latestPriceMan)}는 ${s.latestDate} 실거래 (호가 아님). 최근 거래 ${s.tradeCount}건, ${formatMan(s.minPriceMan)}~${formatMan(s.maxPriceMan)}.`,
      neighborhood: `${s.district} ${s.dong}. 역 도보·언덕은 아직 확인하지 않았습니다.`,
      risk: "지금 팔리는 매물이 없을 수 있습니다. 호가가 실거래보다 높으면 부족액이 커집니다.",
      nextAction: "플랫폼에서 매물 호가 확인 후 붙여넣어 재분석",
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
  const [infoOpen, setInfoOpen] = useState(false);
  // 기본 거르기: 작은 평형·유형 미확인 단지는 숨기고 끝에 한 줄로 알린다.
  const [minAreaOn, setMinAreaOn] = useState(true);
  const [knownTypeOn, setKnownTypeOn] = useState(true);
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
    byShortfall,
  } = suggestionGroups(result, prefs, conditions);
  const selectedOf = (group: (typeof groups)[number]) =>
    representativeOf(group);
  const openSuggestion =
    [...sorted, ...farSorted].find((s) => suggestionKey(s) === openKey) ??
    null;
  const verdictChip = (s: DiscoverSuggestion) => {
    const ev = evaluateCandidate(s.latestPriceMan, conditions);
    if (ev.affordable) return <StatusChip tone="ok">매수 가능</StatusChip>;
    if (ev.verdict === "borderline")
      return <StatusChip tone="warn">경계</StatusChip>;
    return (
      <StatusChip tone="bad">{formatMan(ev.shortfallMan)} 부족</StatusChip>
    );
  };
  const renderGroup = (group: (typeof groups)[number]) => {
    const s = selectedOf(group);
    const added = existingKeys.has(suggestionKey(s));
    return (
      <div className="list-row suggest-row" key={group.key}>
        <div className="suggest-row-main">
          <button
            type="button"
            className="suggest-open"
            aria-label={`${s.name} 단지 상세 보기`}
            onClick={() => setOpenKey(suggestionKey(s))}
          >
            <span className="suggest-name">{s.name}</span>
            <span className="suggest-meta">
              <span>{`${s.district} ${s.dong}`.trim()}</span>
              <span aria-hidden="true">·</span>
              <span>{s.areaSqm}㎡</span>
              <span aria-hidden="true">·</span>
              <span>{s.buildYear ? `${s.buildYear}년` : "준공 미확인"}</span>
            </span>
          </button>
          <span className="suggest-side">
            <span className="suggest-price">{formatMan(s.latestPriceMan)}</span>
            {verdictChip(s)}
          </span>
          <button
            type="button"
            className={`suggest-save${added ? " on" : ""}`}
            aria-pressed={added}
            aria-label={
              added ? `${s.name} 이미 후보에 있음` : `${s.name} 후보로 담기`
            }
            disabled={added || addingKey !== null}
            onClick={() => void addSuggestion(s, group.key)}
          >
            <Icon name="bookmark" size={22} />
          </button>
        </div>
      </div>
    );
  };
  // 거르기 적용: 대표 면적형이 40㎡ 미만이거나 유형 미확인이면 숨긴다.
  // 한 장씩 덱과 같은 공유 함수(discoverFilter)를 쓴다. 목록은 기존
  // 동작 그대로 overall 방식(부족액 최소 대표가 기준 미만이면 숨김).
  const hiddenByFilter = (group: (typeof groups)[number]) =>
    defaultSuggestionFilter(group, { minAreaOn, knownTypeOn, byShortfall });
  const shownGroups = groups.filter((g) => !hiddenByFilter(g));
  const hiddenCount = groups.length - shownGroups.length;
  const rangeNote =
    shortfallCapMan > 0
      ? `지금 살 수 있거나 부족액이 월 저축 ${DISCOVER_SAVING_MONTHS}개월분(${formatMan(shortfallCapMan)}) 이내인 단지만 제안.`
      : "월 저축 0 · 지금 살 수 있는 단지만 제안";
  const openGroup = openSuggestion
    ? [...groups, ...farGroups].find((g) =>
        g.variants.some(
          (v) => suggestionKey(v) === suggestionKey(openSuggestion),
        ),
      )
    : undefined;
  // 제목은 보이는 단지의 실제 판정 구성대로(전부 부족이면 "닿는 단지" 아님).
  const shownEvals = shownGroups.map((g) =>
    evaluateCandidate(selectedOf(g).latestPriceMan, conditions),
  );
  const headline = discoverHeadline({
    shown: shownGroups.length,
    affordable: shownEvals.filter((ev) => ev.affordable).length,
    borderline: shownEvals.filter((ev) => ev.verdict === "borderline").length,
  });
  return (
    <section aria-label="실거래 단지 제안">
      <div className="discover-head">
        <h2>
          {groups.length > 0
            ? headline.title
            : farGroups.length > 0
              ? "닿는 범위 제안은 없어요"
              : "닿는 단지 0곳"}
        </h2>
        <span className="discover-head-meta">
          최근 {result.months}개월 실거래 · 매물 아님
          <button
            type="button"
            className="discover-info-btn"
            aria-label="실거래 제안 안내 보기"
            aria-expanded={infoOpen}
            onClick={() => setInfoOpen((v) => !v)}
          >
            <Icon name="info" size={18} />
          </button>
        </span>
      </div>
      {groups.length > 0 && headline.note && (
        <p className="section-note discover-head-note" role="status">
          {headline.note}
        </p>
      )}
      {infoOpen && (
        <div className="discover-notes">
          <p className="section-note">
            {result.districts.length ? result.districts.join("·") : districtLabel(prefs.districts, prefs.sido ?? "seoul")} · 최근 {result.months}개월
            {result.budgetMan > 0 ? ` · 중앙값 ${formatMan(result.budgetMan)} 이하` : ""} ·
            부족액 적은 순
            {result.warnings ? ` · 일부 기간 조회 실패 ${result.warnings.failedMonths}건` : ""}
          </p>
          <p className="section-note">
            {prefs.budgetMan > 0 || (prefs.budgetMinMan ?? 0) > 0
              ? `찾기 예산 ${(prefs.budgetMinMan ?? 0) > 0 ? `${formatMan(prefs.budgetMinMan)} 이상 ` : ""}${prefs.budgetMan > 0 ? `${formatMan(prefs.budgetMan)} 이하 ` : ""}기준으로 조회했습니다. ${rangeNote}`
              : `예산 무관이어도 무제한으로 보지 않습니다. ${rangeNote}`}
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
              주거 유형 조건으로 면적형 {hiddenByType}개를 숨겼습니다.
            </p>
          )}
        </div>
      )}
      {groups.length > 0 && (
        <div className="filter-chips" role="group" aria-label="제안 거르기">
          <button
            type="button"
            className={`filter-chip${minAreaOn ? " on" : ""}`}
            aria-pressed={minAreaOn}
            onClick={() => setMinAreaOn((v) => !v)}
          >
            {minAreaOn && <Icon name="check" size={16} />}
            40㎡ 이상
          </button>
          <button
            type="button"
            className={`filter-chip${knownTypeOn ? " on" : ""}`}
            aria-pressed={knownTypeOn}
            onClick={() => setKnownTypeOn((v) => !v)}
          >
            {knownTypeOn && <Icon name="check" size={16} />}
            유형 확인된 곳만
          </button>
        </div>
      )}
      {groups.length === 0 && farGroups.length === 0 ? (
        <div className="card" role="status">
          <h3>조건에 맞는 최근 거래 단지가 없어요</h3>
          <p className="card-meta">
            찾기 예산·지역을 넓혀 다시 적용할 수 있습니다. 거래가 드문
            지역은 제안이 비어 있을 수 있습니다.
          </p>
        </div>
      ) : (
        <>
          {shownGroups.length > 0 && (
            <ListGroup>
              <div className="suggest-list">{shownGroups.map(renderGroup)}</div>
            </ListGroup>
          )}
          {hiddenCount > 0 && (
            <p className="hidden-note" role="status">
              작은 평형·유형 미확인 {hiddenCount}곳 숨김 ·{" "}
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  setMinAreaOn(false);
                  setKnownTypeOn(false);
                }}
              >
                보기
              </button>
            </p>
          )}
          {farGroups.length > 0 &&
            (groups.length > 0 ? (
              <p className="section-note" role="status">
                예산 밖 {farGroups.length}곳은 추천에서 제외. 부족액이 월 저축 {DISCOVER_SAVING_MONTHS}개월분을 넘습니다.
              </p>
            ) : (
              <>
                <h3 className="section-title">
                  예산 밖 {farGroups.length}곳 (추천 아님)
                </h3>
                <p className="section-note">
                  닿는 범위 단지 없음 · 가장 가까운 순으로만 표시. 부족액이 월 저축 {DISCOVER_SAVING_MONTHS}개월분을 넘어 지금 계획으로는 닿지 않습니다. 지역을 넓히거나 찾기 예산·저축 계획을 바꿀 수 있습니다.
                </p>
                <ListGroup>
                  <div className="suggest-list">
                    {farGroups.slice(0, 5).map(renderGroup)}
                  </div>
                </ListGroup>
                {farGroups.length > 5 && (
                  <p className="section-note" role="status">
                    나머지 예산 밖 {farGroups.length - 5}곳은 숨겼습니다.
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
            variants={openGroup?.variants ?? [openSuggestion]}
            months={result.months}
            conditions={conditions}
            prefs={prefs}
            alreadyAdded={existingKeys.has(suggestionKey(openSuggestion))}
            onShowOnMap={
              openGroup && coordStates?.[openGroup.key]?.status === "located"
                ? () => onShowOnMap?.(openGroup.key)
                : undefined
            }
            onAdd={(picked) => {
              setOpenKey(null);
              void addSuggestion(picked, openGroup?.key);
            }}
            onClose={() => setOpenKey(null)}
          />
        </Sheet>
      )}
    </section>
  );
}
