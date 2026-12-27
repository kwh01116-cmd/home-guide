// 집 찾기 지도 보기: Leaflet + OSM 타일. App에서 React.lazy로 분리해 초기 번들에서 뺀다.
import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { evaluateCandidate, formatMan, type Conditions } from "./calc";
import {
  hasKnownGap,
  isCandidateExpired,
  isDiscoverCandidateId,
  isExampleCandidateId,
  type Candidate,
} from "./data";
import { geocodeAddress } from "./find";
import { loadDongTable, type DongTable } from "./dongCenters";
import {
  canFindHome,
  homeQuery,
  isKeptHome,
  isRoughPin,
  lookUpHome,
  mapPinNote,
  placeRoughly,
  stackSteps,
} from "./savedHomePins";
import { SIDO_MAP_VIEW, type Sido } from "./regions";
import {
  canComputeStationDistance,
  formatDistanceM,
  resolveCoordPrecision,
  stationDisplayName,
  type CoordPrecision,
  type StationTuple,
} from "./transport";
import { nearestStationMarkers, schoolsInBounds } from "./mapLayers";
import type {
  DiscoverSuggestion,
  SuggestionCoordState,
  SuggestionMapItem,
} from "./discover";
import { loadSchools } from "./schoolSection";
import { CandidateCard } from "./candidateCard";
import { workLegs, type FitInput } from "./fit";
import { Fold } from "./ui";
import { ComplexSpecRows } from "./specRows";
import { useMediaQuery } from "./useMediaQuery";

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/* ---------- 지도 ---------- */

interface MapProps {
  candidates: Candidate[];
  conditions: Conditions;
  /** 후보 핀이 없을 때 지도 폴백 중심을 정하는 선택 시도 */
  sido?: Sido;
  onOpen: (id: string) => void;
  /** 위치 미확인 후보의 좌표를 찾았을 때 후보에 저장한다. */
  onLocate?: (id: string, lat: number, lng: number, precision: CoordPrecision) => void;
  /** 북마크를 눌러 담은 예시 후보 id. 담은 집으로 센다. */
  keptExampleIds?: ReadonlySet<string>;
  onToggleSaved: (candidate: Candidate) => void;
  /** 담았지만 지금 검색 조건·단계 필터에 걸려 지도에서 빠진 집 수 */
  hiddenSavedCount?: number;
  /** 핀이 0개일 때 다음 행동(실거래 단지 제안 받기 등) */
  onEmptyAction?: () => void;
  regionLabel?: string;
  /** 실거래 단지 제안 (집 찾기 제안 목록과 같은 그룹) */
  suggestions?: SuggestionMapItem[];
  /** 집 찾기에서 "지도에서 보기"로 고른 제안 그룹 키 */
  focusSuggestionKey?: string | null;
  onAddSuggestion?: (
    suggestion: DiscoverSuggestion,
    coord: SuggestionCoordState,
  ) => void;
  onShowSuggestions?: () => void;
  /** 두 직장역. 있으면 직장 핀과 선택 후보 직선거리를 보여준다. */
  fitInput?: FitInput;
  /** 비교표 열기 (지도 정보 접힘 안) */
  onCompare?: () => void;
  compareCount?: number;
}

type PinItem =
  | {
      kind: "candidate";
      key: string;
      lat: number;
      lng: number;
      priceMan: number;
      candidate: Located;
    }
  | {
      kind: "suggestion";
      key: string;
      lat: number;
      lng: number;
      priceMan: number;
      item: SuggestionMapItem;
      representative: DiscoverSuggestion;
    };

type Located = Candidate & { lat: number; lng: number };

type LayerKey = "transport" | "commerce" | "school";

interface CommerceResult {
  status: "ok" | "not_registered" | "key_not_set" | "error";
  radiusM?: number;
  counts?: { mart: number; hospital: number; academy: number; total: number };
  items?: { name: string; category: string; lat: number; lng: number }[];
  /** 점포가 조회 상한을 넘어 개수가 최소값인 경우 true */
  truncated?: boolean;
  note?: string;
  applyUrl?: string;
}

let stationsPromise: Promise<StationTuple[]> | null = null;
function loadStations(): Promise<StationTuple[]> {
  if (!stationsPromise) {
    stationsPromise = import("./stations-data.json").then(
      (mod) => (mod.default as unknown as { stations: StationTuple[] }).stations,
    );
  }
  return stationsPromise;
}

function formatEok(priceMan: number): string {
  const eok = priceMan / 10_000;
  return `${Number.isInteger(eok) ? eok.toFixed(0) : eok.toFixed(2).replace(/0$/, "")}억`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch,
  );
}

const NO_IDS: ReadonlySet<string> = new Set();

/** 같은 자리 핀을 벌리는 간격. 핀 높이(48px)보다 조금 넓게. */
const PIN_STEP_PX = 54;

/** 못 찾은 집과 그때 시각. 1분이 지난 뒤 지도를 다시 열면 한 번 더 묻는다. */
const missedHomes = new Map<string, number>();
function forgetOldMisses(): void {
  for (const [id, at] of missedHomes) if (Date.now() - at > 60_000) missedHomes.delete(id);
}

/** 호가를 모르는 집은 괴리 0%가 아니라 미확인이다(data.ts hasKnownGap). */
function gapText(c: Candidate): string {
  if (hasKnownGap(c)) return `괴리 ${c.gapPct >= 0 ? "+" : ""}${c.gapPct}%`;
  return isDiscoverCandidateId(c.id) ? "괴리 미확인" : "괴리 미입력";
}

export function MapTab({ candidates, conditions, sido = "seoul", onOpen, onLocate, keptExampleIds = NO_IDS, onToggleSaved, hiddenSavedCount = 0, onEmptyAction, regionLabel, suggestions = [], focusSuggestionKey, onAddSuggestion, onShowSuggestions, fitInput, onCompare, compareCount }: MapProps) {
  /** 담지 않은 예시 후보인가. 담은 예시는 담은 집으로 다룬다. */
  const isExample = (id: string) => !isKeptHome(id, keptExampleIds);
  /** 정확한 위치를 아직 모르는 집. 동네 위치를 알면 거기에 대략 찍는다. */
  const unsure = candidates.filter((c) => c.lat === undefined || c.lng === undefined);
  const [dongTable, setDongTable] = useState<DongTable | null>(null);
  const needsDongTable = unsure.length > 0 && !dongTable;
  useEffect(() => {
    if (!needsDongTable) return;
    let shown = true;
    void loadDongTable().then((table) => {
      if (shown && table) setDongTable(table);
    });
    return () => {
      shown = false;
    };
  }, [needsDongTable]);
  const placed = useMemo(() => placeRoughly(candidates, dongTable), [candidates, dongTable]);
  const located = useMemo(
    () =>
      placed.filter(
        (c): c is Located => typeof c.lat === "number" && typeof c.lng === "number",
      ),
    [placed],
  );
  // 동네도 몰라 핀을 못 찍는 집. 담은 집을 예시 후보보다 먼저 보여준다.
  const unlocated = placed
    .filter((c) => c.lat === undefined || c.lng === undefined)
    .sort((a, b) => Number(isExample(a.id)) - Number(isExample(b.id)));
  const locatedSuggestions = suggestions.filter(
    (item) => item.coord.status === "located",
  );
  const unlocatedSuggestions = suggestions.filter(
    (item) => item.coord.status !== "located",
  );
  // 예시 후보 핀은 내 후보 핀과 따로 세어 표시한다(내 후보로 오인 방지).
  const examplePinCount = located.filter((c) =>
    isExample(c.id),
  ).length;
  const myPinCount = located.length - examplePinCount;
  const exampleUnlocatedCount = unlocated.filter((c) =>
    isExample(c.id),
  ).length;
  const representativeOf = (item: SuggestionMapItem) =>
    [...item.variants].sort(
      (a, b) =>
        evaluateCandidate(a.latestPriceMan, conditions).shortfallMan -
        evaluateCandidate(b.latestPriceMan, conditions).shortfallMan,
    )[0]!;
  const pinItems: PinItem[] = [
    ...located.map((c) => ({
      kind: "candidate" as const,
      key: `candidate:${c.id}`,
      lat: c.lat,
      lng: c.lng,
      priceMan: c.priceMan,
      candidate: c,
    })),
    ...locatedSuggestions.map((item) => {
      const coord = item.coord as Extract<
        SuggestionCoordState,
        { status: "located" }
      >;
      const representative = representativeOf(item);
      return {
        kind: "suggestion" as const,
        key: `suggestion:${item.key}`,
        lat: coord.lat,
        lng: coord.lng,
        priceMan: representative.latestPriceMan,
        item,
        representative,
      };
    }),
  ];
  // 데스크톱(1024px+)은 오른쪽 열에 핀 목록을 펼치고 미니 카드를 쓰지 않는다.
  const isDesktop = useMediaQuery();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSuggestionKey, setSelectedSuggestionKey] = useState<
    string | null
  >(null);
  const selectCandidate = (id: string | null) => {
    setSelectedId(id);
    if (id) setSelectedSuggestionKey(null);
  };
  const selectSuggestion = (key: string | null) => {
    setSelectedSuggestionKey(key);
    if (key) setSelectedId(null);
  };
  const [locatingId, setLocatingId] = useState<string | null>(null);
  const [locateFailedId, setLocateFailedId] = useState<string | null>(null);
  // 담은 집 위치는 지도를 열면 한 곳씩 스스로 찾는다. 찾으면 후보에 저장돼
  // 다음부터는 묻지 않는다. 그동안은 동네 위치에 대략 찍어 둔다.
  const [, setMissedTick] = useState(() => {
    forgetOldMisses();
    return 0;
  });
  const findingHomes = onLocate
    ? unsure.filter(
        (c) => !isExample(c.id) && canFindHome(c) && !missedHomes.has(c.id),
      )
    : [];
  const findingIds = new Set(findingHomes.map((c) => c.id));
  const missingHomeCount = unlocated.filter(
    (c) => !isExample(c.id) && !findingIds.has(c.id),
  ).length;
  const roughHomeCount = located.filter((c) => !isExample(c.id) && isRoughPin(c)).length;
  const nextHome = findingHomes[0];
  useEffect(() => {
    if (!nextHome || !onLocate) return;
    let shown = true;
    const { id } = nextHome;
    void lookUpHome(nextHome).then((found) => {
      if (found) onLocate(id, found.lat, found.lng, found.precision);
      else missedHomes.set(id, Date.now());
      if (shown) setMissedTick((v) => v + 1);
    });
    return () => {
      shown = false;
    };
    // 다음 집으로 넘어갈 때만 다시 돈다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextHome?.id]);
  const [showRest, setShowRest] = useState(false);
  const [tileFailed, setTileFailed] = useState(false);
  const [tileRetry, setTileRetry] = useState(0);
  // 줌·이동 후 핀 겹침(클러스터)을 다시 계산하기 위한 틱
  const [viewTick, setViewTick] = useState(0);
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({
    transport: false,
    commerce: false,
    school: false,
  });
  const [commerce, setCommerce] = useState<CommerceResult | null>(null);
  const [commerceLoading, setCommerceLoading] = useState(false);
  // 후보 좌표별 상권 결과 캐시. 레이어를 껐다 켜거나 후보를 오가도
  // 다시 조회하지 않는다.
  const commerceCacheRef = useRef<Map<string, CommerceResult>>(new Map());
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());
  const rowRefs = useRef<Map<string, HTMLLIElement>>(new Map());
  const selectedRef = useRef<string | null>(selectedId);
  selectedRef.current = selectedId;

  const fitAll = () => {
    const map = mapRef.current;
    if (!map || pinItems.length === 0) return;
    const bounds = L.latLngBounds([
      ...pinItems.map((c) => [c.lat, c.lng] as [number, number]),
      ...workPins.map((w) => [w.station.lat, w.station.lng] as [number, number]),
    ]);
    // 이전 앱처럼 동네 전체가 보이는 축소 줌으로 시작 (선택 시에만 확대)
    map.fitBounds(bounds, { paddingTopLeft: [90, 110], paddingBottomRight: [90, 90], maxZoom: 13 });
  };

  // 지도 초기화 (탭 진입 시 1회)
  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    // 모바일 한 손가락은 페이지 스크롤, 두 손가락 핀치는 지도 줌.
    // 휠도 페이지 스크롤이 우선이다(줌은 +/- 버튼·핀치·핀 탭).
    const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
    const map = L.map(mapElRef.current, {
      scrollWheelZoom: false,
      dragging: !coarsePointer,
      zoomControl: false,
    });
    L.control.zoom({ position: "bottomright" }).addTo(map);
    mapRef.current = map;
    // 핀 클러스터 계산(latLngToContainerPoint) 전에 중심·줌이 있어야 한다.
    if (pinItems.length > 0) {
      map.fitBounds(
        L.latLngBounds(pinItems.map((c) => [c.lat, c.lng] as [number, number])),
        { paddingTopLeft: [90, 110], paddingBottomRight: [90, 90], maxZoom: 13 },
      );
    } else {
      map.setView(SIDO_MAP_VIEW[sido].center, SIDO_MAP_VIEW[sido].zoom);
    }
    const bump = () => setViewTick((v) => v + 1);
    map.on("zoomend moveend", bump);
    return () => {
      map.remove();
      mapRef.current = null;
      markersRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 지도 컨테이너 크기 변화(창 너비·브레이크포인트 전환)마다 Leaflet에
  // 새 크기를 알려 타일이 회색으로 깨지지 않게 한다. 핀 묶음도 다시 계산.
  useEffect(() => {
    const el = mapElRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let frame = 0;
    let lastW = el.clientWidth;
    let lastH = el.clientHeight;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === lastW && el.clientHeight === lastH) return;
      lastW = el.clientWidth;
      lastH = el.clientHeight;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        mapRef.current?.invalidateSize();
        setViewTick((v) => v + 1);
      });
    });
    observer.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  // 키 불필요 OSM 타일 + CSS 다크 필터(styles.css .leaflet-tile-pane, 라이트 모드는 필터 없음)
  // CARTO dark_all은 API 키 요구 워터마크가 떠서 사용 금지.
  // 타일이 연달아 실패하면 목록 폴백 안내를 띄운다(목록은 지도 아래 항상 있음).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let errors = 0;
    const layer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    });
    layer.on("tileerror", () => {
      errors += 1;
      if (errors >= 3) setTileFailed(true);
    });
    layer.on("tileload", () => {
      errors = 0;
      setTileFailed(false);
    });
    layer.addTo(map);
    return () => {
      layer.remove();
    };
  }, [tileRetry]);

  // 핀 동기화: 후보 핀과 제안 핀을 함께 찍고, 겹치는 핀은 클러스터로 묶는다.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    void viewTick; // 줌·이동 시 재계산
    const isSelected = (item: PinItem) =>
      item.kind === "candidate"
        ? item.candidate.id === selectedId
        : item.item.key === selectedSuggestionKey;
    // 화면 픽셀 거리로 묶기: 핀 폭(132px)보다 가까우면 한 클러스터.
    // 충분히 확대하면(16+) 묶지 않고 전부 보여준다.
    const clusters: PinItem[][] = [];
    const clusterEnabled = map.getZoom() < 16;
    for (const item of pinItems) {
      if (!clusterEnabled) {
        clusters.push([item]);
        continue;
      }
      const pt = map.latLngToContainerPoint([item.lat, item.lng]);
      const hit = clusters.find((group) =>
        group.some((g) => {
          const gp = map.latLngToContainerPoint([g.lat, g.lng]);
          return Math.abs(gp.x - pt.x) < 140 && Math.abs(gp.y - pt.y) < 62;
        }),
      );
      if (hit) hit.push(item);
      else clusters.push([item]);
    }
    // 중심점 이동으로 클러스터끼리 다시 겹치면 병합을 반복한다.
    if (clusterEnabled) {
      const centerOf = (group: PinItem[]) =>
        map.latLngToContainerPoint([
          group.reduce((a, c) => a + c.lat, 0) / group.length,
          group.reduce((a, c) => a + c.lng, 0) / group.length,
        ]);
      let merged = true;
      while (merged) {
        merged = false;
        outer: for (let i = 0; i < clusters.length; i++) {
          for (let j = i + 1; j < clusters.length; j++) {
            const a = centerOf(clusters[i]);
            const b = centerOf(clusters[j]);
            if (Math.abs(a.x - b.x) < 140 && Math.abs(a.y - b.y) < 62) {
              clusters[i].push(...clusters[j]);
              clusters.splice(j, 1);
              merged = true;
              break outer;
            }
          }
        }
      }
    }
    // 동네 위치로 찍은 집끼리는 좌표가 같다. 묶지 않을 때는 위아래로 벌린다.
    const steps = clusterEnabled ? null : stackSteps(pinItems);
    const seen = new Set<string>();
    for (const group of clusters) {
      const key = group.map((c) => c.key).sort().join("+");
      seen.add(key);
      const isCluster = group.length > 1;
      const item = group[0];
      const step = steps?.get(item.key) ?? 0;
      let center: L.LatLngExpression = [
        group.reduce((a, c) => a + c.lat, 0) / group.length,
        group.reduce((a, c) => a + c.lng, 0) / group.length,
      ];
      if (step !== 0) {
        const at = map.latLngToContainerPoint(center);
        center = map.containerPointToLatLng(at.add([0, step * PIN_STEP_PX]));
      }
      const selected = !isCluster && isSelected(item);
      const minPrice = Math.min(...group.map((g) => g.priceMan));
      const examplePin =
        item.kind === "candidate" && isExample(item.candidate.id);
      const singleHtml =
        item.kind === "candidate"
          ? `<div class="price-pin${examplePin ? " example" : ""}${selected ? " selected" : ""}" aria-label="${examplePin ? "예시 후보 " : ""}${escapeHtml(item.candidate.name)} ${formatEok(item.priceMan)}"><span class="price-pin-price">${formatEok(item.priceMan)}</span><span class="price-pin-meta">${examplePin ? `예시 · ${gapText(item.candidate)}` : `담음${isRoughPin(item.candidate) ? "(대략)" : ""} · ${escapeHtml(item.candidate.name)}`}</span></div>`
          : `<div class="price-pin suggestion${selected ? " selected" : ""}" aria-label="제안 단지 ${escapeHtml(item.item.name)} 최근 실거래 ${formatEok(item.priceMan)}${item.item.coord.status === "located" && item.item.coord.precision === "dong" ? ", 동 중심 대략 위치" : ""}"><span class="price-pin-price">${formatEok(item.priceMan)}</span><span class="price-pin-meta">제안${item.item.coord.status === "located" && item.item.coord.precision === "dong" ? "(대략)" : ""} · ${escapeHtml(item.item.name)}</span></div>`;
      const clusterExampleCount = group.filter(
        (g) => g.kind === "candidate" && isExample(g.candidate.id),
      ).length;
      const clusterAllExample = clusterExampleCount === group.length;
      const clusterAllKept = group.every(
        (g) => g.kind === "candidate" && !isExample(g.candidate.id),
      );
      const clusterName = clusterAllExample
        ? "예시 "
        : clusterAllKept
          ? "담은 집 "
          : "";
      const icon = L.divIcon({
        className: "price-pin-wrap",
        html: isCluster
          ? `<div class="price-pin cluster${clusterAllExample ? " example" : ""}${group.some(isSelected) ? " selected" : ""}" aria-label="${clusterAllExample ? "예시 후보 " : clusterAllKept ? "담은 집 " : clusterExampleCount > 0 ? `예시 후보 ${clusterExampleCount}곳 포함 ` : ""}${group.length}곳 묶음, 최저 ${formatEok(minPrice)}, 눌러서 펼치기"><span class="price-pin-price">${clusterName}${group.length}곳</span><span class="price-pin-meta">${!clusterAllExample && clusterExampleCount > 0 ? `예시 ${clusterExampleCount}곳 포함 · ` : ""}최저 ${formatEok(minPrice)}</span></div>`
          : singleHtml,
        iconSize: selected ? [144, 54] : [132, 48],
        iconAnchor: selected ? [72, 27] : [66, 24],
      });
      const existing = markersRef.current.get(key);
      if (existing) {
        existing.setLatLng(center);
        existing.setIcon(icon);
        existing.setZIndexOffset(selected ? 1000 : isCluster ? 500 : 0);
        existing.off("click");
      } else {
        markersRef.current.set(
          key,
          L.marker(center, {
            icon,
            title: isCluster
              ? `${clusterName}${group.length}곳`
              : item.kind === "candidate"
                ? `${examplePin ? "예시 후보 · " : ""}${item.candidate.name}`
                : `제안 · ${item.item.name}`,
            zIndexOffset: selected ? 1000 : isCluster ? 500 : 0,
          }).addTo(map),
        );
      }
      markersRef.current.get(key)?.on("click", () => {
        if (isCluster) {
          const bounds = L.latLngBounds(group.map((g) => [g.lat, g.lng] as [number, number]));
          // 가까운 단지끼리는 fitBounds 줌이 그대로라 다시 묶인다.
          // 그럴 땐 최소 두 단계 확대해 펼침이 진행되게 한다.
          const fitZoom = Math.min(
            17,
            map.getBoundsZoom(bounds, false, L.point(70, 70)),
          );
          if (fitZoom > map.getZoom()) {
            map.fitBounds(bounds, { padding: [70, 70], maxZoom: 17, animate: !prefersReducedMotion() });
          } else {
            map.setView(center, Math.min(17, map.getZoom() + 2), {
              animate: !prefersReducedMotion(),
            });
          }
        } else if (item.kind === "candidate") {
          selectCandidate(item.candidate.id);
          map.setView([item.lat, item.lng], Math.max(map.getZoom(), 15), { animate: !prefersReducedMotion() });
        } else {
          selectSuggestion(item.item.key);
          map.setView([item.lat, item.lng], Math.max(map.getZoom(), 15), { animate: !prefersReducedMotion() });
        }
      });
    }
    markersRef.current.forEach((marker, key) => {
      if (!seen.has(key)) {
        marker.remove();
        markersRef.current.delete(key);
      }
    });
    // pinItems는 매 렌더 새로 만들어지므로 키 문자열로 변화를 잡는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinItems.map((i) => `${i.key}:${i.lat},${i.lng}:${i.priceMan}`).join("|"), selectedId, selectedSuggestionKey, viewTick]);

  // 교통 레이어 대상: 좌표가 정확한 후보·제안 단지만. 동·구 중심점
  // 좌표로는 최근접 역 거리를 계산하지 않는다.
  const stationPoints = [
    ...located
      .filter((c) => canComputeStationDistance(resolveCoordPrecision(c)))
      .map((c) => ({ name: c.name, lat: c.lat, lng: c.lng })),
    ...locatedSuggestions
      .filter(
        (item) =>
          item.coord.status === "located" &&
          canComputeStationDistance(item.coord.precision),
      )
      .map((item) => {
        const coord = item.coord as Extract<
          SuggestionCoordState,
          { status: "located" }
        >;
        return { name: item.name, lat: coord.lat, lng: coord.lng };
      }),
  ];
  const stationPointsKey = stationPoints
    .map((point) => `${point.name}:${point.lat},${point.lng}`)
    .join("|");

  // 레이어 마커 동기화: 교통은 후보·제안 단지의 최근접 역만 찍고,
  // 학교는 화면 범위만, 상권은 선택 후보 반경 조회 결과만 찍는다.
  // 후보·제안 핀보다 아래에 둔다.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    void viewTick;
    let cancelled = false;
    if (!layerGroupRef.current) {
      layerGroupRef.current = L.layerGroup().addTo(map);
    }
    const group = layerGroupRef.current;
    group.clearLayers();
    const bounds = map.getBounds();
    const box = {
      south: bounds.getSouth(),
      west: bounds.getWest(),
      north: bounds.getNorth(),
      east: bounds.getEast(),
    };
    const dot = (
      lat: number,
      lng: number,
      label: string,
      className: string,
      text: string,
    ) => {
      L.marker([lat, lng], {
        icon: L.divIcon({
          className: "layer-pin-wrap",
          html: `<div class="layer-pin ${className}" aria-label="${escapeHtml(label)}">${escapeHtml(text)}</div>`,
          iconSize: [22, 22],
          iconAnchor: [11, 11],
        }),
        title: label,
        zIndexOffset: -100,
        keyboard: false,
      })
        .bindTooltip(label, { direction: "top", offset: [0, -14] })
        .addTo(group);
    };
    if (layers.transport) {
      loadStations()
        .then((stations) => {
          if (cancelled) return;
          for (const s of nearestStationMarkers(stations, stationPoints)) {
            dot(
              s.lat,
              s.lng,
              `${stationDisplayName(s.name)} (${s.lines.join("·")}) · ${s.forName}에서 직선 ${formatDistanceM(s.distanceM)}${s.extraCount ? ` · 외 ${s.extraCount}곳의 최근접 역` : ""}`,
              "station",
              "역",
            );
          }
        })
        .catch(() => undefined);
    }
    if (layers.school) {
      loadSchools()
        .then((schools) => {
          if (cancelled) return;
          for (const s of schoolsInBounds(schools, box, map.getZoom() >= 15 ? 60 : 24)) {
            dot(s.lat, s.lng, `${s.name} (${s.level}학교)`, "school", s.level);
          }
        })
        .catch(() => undefined);
    }
    if (layers.commerce && commerce?.status === "ok" && commerce.items) {
      for (const item of commerce.items.slice(0, 60)) {
        dot(item.lat, item.lng, `${item.name} (${item.category})`, "commerce", "상");
      }
    }
    return () => {
      cancelled = true;
    };
    // stationPoints는 stationPointsKey로 변화를 잡는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers, viewTick, commerce, stationPointsKey]);

  // 두 직장역 핀: 레이어 토글과 무관하게 항상 찍는다(상황 판정 기준점).
  const workPins = [
    ...(fitInput?.workMine
      ? [{ who: "나", station: fitInput.workMine }]
      : []),
    ...(fitInput?.workSpouse
      ? [{ who: "배우자", station: fitInput.workSpouse }]
      : []),
  ];
  const workPinsKey = workPins
    .map((w) => `${w.who}:${w.station.name}:${w.station.lat},${w.station.lng}`)
    .join("|");
  const [fitStations, setFitStations] = useState<StationTuple[] | undefined>(undefined);
  useEffect(() => {
    if (!workPinsKey || fitStations) return;
    let cancelled = false;
    loadStations()
      .then((data) => {
        if (!cancelled) setFitStations(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [workPinsKey, fitStations]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const group = L.layerGroup().addTo(map);
    for (const { who, station } of workPins) {
      const label = `${who} 직장 ${stationDisplayName(station.name)}${station.lines.length ? ` (${station.lines.join("·")})` : ""}`;
      L.marker([station.lat, station.lng], {
        icon: L.divIcon({
          className: "layer-pin-wrap",
          html: `<div class="layer-pin work" aria-label="${escapeHtml(label)}">${escapeHtml(who)}·${escapeHtml(stationDisplayName(station.name))}</div>`,
          iconSize: [0, 22],
          iconAnchor: [0, 11],
        }),
        title: label,
        zIndexOffset: 900,
        keyboard: false,
      })
        .bindTooltip(label, { direction: "top", offset: [0, -14] })
        .addTo(group);
    }
    return () => {
      group.remove();
    };
    // workPins는 workPinsKey로 변화를 잡는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workPinsKey]);

  // 상권: 선택 후보 좌표가 정확할 때만 반경 1km 조회. 동·구 중심점으로는
  // 반경 개수가 틀어지므로 조회하지 않는다. 지도 보기에 들어오면 레이어를
  // 켜기 전에 미리 받아 두고, 결과는 좌표별로 캐시한다.
  const selectedCandidate = located.find((c) => c.id === selectedId) ?? located[0];
  useEffect(() => {
    const c = selectedCandidate;
    if (!c || !canComputeStationDistance(resolveCoordPrecision(c))) {
      setCommerce(null);
      return;
    }
    // 레이어를 켜기 전에도 미리 받아 둔다. 켜는 순간 바로 보이게.
    const cacheKey = `${c.lat.toFixed(4)},${c.lng.toFixed(4)}`;
    const hit = commerceCacheRef.current.get(cacheKey);
    if (hit) {
      setCommerce(hit);
      setCommerceLoading(false);
      return;
    }
    let cancelled = false;
    setCommerceLoading(true);
    fetch("/api/commerce", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lat: c.lat, lng: c.lng, radiusM: 1000 }),
    })
      .then(async (res) => (await res.json()) as CommerceResult)
      .then((data) => {
        if (data.status === "ok") commerceCacheRef.current.set(cacheKey, data);
        if (!cancelled) setCommerce(data);
      })
      .catch(() => {
        if (!cancelled) setCommerce({ status: "error" });
      })
      .finally(() => {
        if (!cancelled) setCommerceLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCandidate?.id, selectedCandidate?.lat, selectedCandidate?.lng]);

  // 핀 집합이 바뀌면(조건 변경·새 후보·제안 좌표 확보) 선택과 화면 범위를
  // 다시 맞춘다. 제안 핀이 하나씩 도착할 때는 화면 밖 핀이 생길 때만
  // 전체 보기로 넓혀, 보고 있던 화면을 매번 빼앗지 않는다.
  // 동네에 찍었던 집이 정확한 자리로 옮겨 갈 때는 화면을 다시 맞추지 않는다.
  const locatedKey = located.map((c) => c.id).join("|");
  const pinKey = pinItems
    .map((i) => `${i.key}:${i.lat.toFixed(5)},${i.lng.toFixed(5)}`)
    .join("|");
  const fittedKeyRef = useRef<string | null>(null);
  const fittedCandidateKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (selectedSuggestionKey && !suggestions.some((item) => item.key === selectedSuggestionKey)) {
      setSelectedSuggestionKey(null);
    }
    if (selectedId && !located.some((c) => c.id === selectedId)) {
      setSelectedId(null);
    }
    if (pinItems.length === 0 || fittedKeyRef.current === pinKey) return;
    const candidateChanged = fittedCandidateKeyRef.current !== locatedKey;
    fittedKeyRef.current = pinKey;
    fittedCandidateKeyRef.current = locatedKey;
    const map = mapRef.current;
    const allInside =
      map !== null &&
      pinItems.every((item) => map.getBounds().contains([item.lat, item.lng]));
    if (candidateChanged || !allInside) fitAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinKey]);

  // 집 찾기에서 "지도에서 보기"를 누른 제안으로 이동해 선택한다.
  useEffect(() => {
    if (!focusSuggestionKey) return;
    const item = suggestions.find((entry) => entry.key === focusSuggestionKey);
    if (!item || item.coord.status !== "located") return;
    selectSuggestion(item.key);
    mapRef.current?.setView([item.coord.lat, item.coord.lng], 15, {
      animate: !prefersReducedMotion(),
    });
    // 지도 진입 시 한 번만. suggestions는 매 렌더 새로 만들어진다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusSuggestionKey]);

  // 선택 시 하단 목록으로 스크롤
  useEffect(() => {
    if (!selectedId) return;
    rowRefs.current.get(selectedId)?.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [selectedId]);

  const locateCandidate = async (c: Candidate) => {
    if (locatingId) return;
    setLocatingId(c.id);
    setLocateFailedId(null);
    const query = homeQuery(c);
    const result = canFindHome(c)
      ? await lookUpHome(c, {})
      : query
        ? await geocodeAddress(query).catch(() => null)
        : null;
    setLocatingId(null);
    if (result && onLocate) {
      onLocate(c.id, result.lat, result.lng, result.precision);
      selectCandidate(c.id);
    } else {
      setLocateFailedId(c.id);
    }
  };

  const selectAndPan = (c: Located) => {
    selectCandidate(c.id);
    const map = mapRef.current;
    if (map) map.setView([c.lat, c.lng], Math.max(map.getZoom(), 15), { animate: !prefersReducedMotion() });
  };

  const pinNote = mapPinNote({
    examples: examplePinCount,
    pinned: myPinCount,
    finding: findingHomes.length,
    missing: missingHomeCount,
    rough: roughHomeCount,
    hidden: hiddenSavedCount,
  });

  return (
    <section aria-label="후보 지도" className="map-section">
      <div className="map-box">
        <div ref={mapElRef} className="leaflet-map" role="application" aria-label="후보 위치 지도" />
        <button type="button" className="map-fit-btn" onClick={fitAll}>
          전체 보기
        </button>
        {pinNote && (
          <p className="map-example-note" role="status">
            {pinNote}
          </p>
        )}
        {tileFailed && (
          <div className="map-tile-error" role="status">
            <p>지도를 불러오지 못했습니다. 아래 목록에서 후보를 볼 수 있습니다.</p>
            <button
              type="button"
              className="chip-btn"
              onClick={() => {
                setTileFailed(false);
                setTileRetry((v) => v + 1);
              }}
            >
              다시 시도
            </button>
          </div>
        )}
      </div>
      <div className="map-side">
      <div
        className="map-info-wrap"
        style={isDesktop ? undefined : { margin: "12px 20px 0" }}
      >
      <Fold
        title="지도 정보"
        summary={`담은 집 핀 ${myPinCount}곳${examplePinCount > 0 ? ` · 예시 후보 핀 ${examplePinCount}곳` : ""} · 교통·상권·학교${layers.transport || layers.commerce || layers.school ? " 켜짐" : ""}`}
      >
        <div className="chip-row" role="group" aria-label="지도 레이어">
          {(
            [
              ["transport", "교통"],
              ["commerce", "상권"],
              ["school", "학교"],
            ] as [LayerKey, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`chip${layers[key] ? " on" : ""}`}
              aria-pressed={layers[key]}
              onClick={() => setLayers((prev) => ({ ...prev, [key]: !prev[key] }))}
            >
              {label}
            </button>
          ))}
          {onCompare && (compareCount ?? 0) > 0 && (
            <button type="button" className="chip" onClick={onCompare}>
              {compareCount}곳 비교표
            </button>
          )}
        </div>
      <p className="section-note" style={{ margin: 0 }} role="status">
        담은 집 핀 {myPinCount}곳
        {examplePinCount > 0 ? ` · 예시 후보 핀 ${examplePinCount}곳` : ""}
        {suggestions.length > 0
          ? ` · 제안 핀 ${locatedSuggestions.length}곳${locatedSuggestions.some((item) => item.coord.status === "located" && item.coord.precision === "dong") ? ` (동 중심 대략 ${locatedSuggestions.filter((item) => item.coord.status === "located" && item.coord.precision === "dong").length}곳 포함)` : ""}`
          : ""}
        {unlocated.length > 0
          ? ` · 위치 미확인 후보 ${unlocated.length}곳${exampleUnlocatedCount > 0 ? ` (예시 후보 ${exampleUnlocatedCount}곳 포함)` : ""}`
          : ""}
        {unlocatedSuggestions.some((item) => item.coord.status === "pending")
          ? ` · 제안 위치 확인 중 ${unlocatedSuggestions.filter((item) => item.coord.status === "pending").length}곳`
          : ""}
        {unlocatedSuggestions.some((item) => item.coord.status === "unlocated")
          ? ` · 위치 미확인 제안 ${unlocatedSuggestions.filter((item) => item.coord.status === "unlocated").length}곳`
          : ""}
        {candidates.length === 0 && suggestions.length === 0
          ? " · 표시할 후보가 없어요"
          : ""}
        {fitInput && selectedCandidate
          ? (() => {
              const legs = workLegs(selectedCandidate, fitInput, fitStations);
              if (legs.length === 0) return "";
              const text = legs
                .map((l) =>
                  l.distanceM === null
                    ? `${l.who} ${l.stationName} 거리 확인 필요`
                    : `${l.who} ${l.stationName} 직선 ${formatDistanceM(l.distanceM)} ${l.relation}`,
                )
                .join(" · ");
              return ` · ${selectedCandidate.name} 두 직장: ${text} (소요시간은 단정하지 않습니다)`;
            })()
          : ""}
      </p>
      <p className="section-note" style={{ margin: 0 }}>
        "대략"이라고 적힌 핀은 단지가 아니라 동네 위치입니다. 동네 위치 자료:
        통계청 SGIS, vuski/admdongkor(CC BY 4.0), 행정안전부.
      </p>
      {(layers.transport || layers.school || layers.commerce) && (
        <div role="status">
          {layers.transport && (
            <p className="card-meta">
              {stationPoints.length > 0
                ? `교통: 후보·제안 단지 ${stationPoints.length}곳의 가장 가까운 역만 표시합니다. 역 핀을 누르면 역명과 직선거리가 보입니다.`
                : "교통: 좌표가 정확한 후보·제안 단지가 없어 최근접 역을 표시할 수 없습니다. 동·구 중심점 좌표로는 거리를 계산하지 않습니다."}
            </p>
          )}
          {layers.school && (
            <p className="card-meta">
              학교: 화면 안 학교 위치. <strong>배정 학교 아님.</strong>{" "}
              배정은 주소 기준 학구도 확인이 필요합니다.
            </p>
          )}
          {layers.commerce && (
            // 전수 집계라 수십 초 걸릴 수 있다. 결과 3줄 높이를 미리 잡아
            // 로딩→결과 전환에서 아래 목록이 밀리지 않게 한다(emil_motion).
            <p
              className="card-meta"
              style={{ minHeight: 60 }}
              aria-busy={commerceLoading}
            >
              {!selectedCandidate ||
              !canComputeStationDistance(resolveCoordPrecision(selectedCandidate))
                ? "상권: 후보 좌표가 정확해야 반경 개수를 셀 수 있습니다."
                : commerce?.status === "ok" && commerce.counts
                  ? `상권: ${selectedCandidate.name} 반경 1km 마트 ${commerce.counts.mart}곳 · 병원 ${commerce.counts.hospital}곳 · 학원 ${commerce.counts.academy}곳 (상가정보 기준${commerce.truncated ? ", 점포가 많아 개수는 최소값" : ""})${commerceLoading ? " · 다시 조회 중…" : ""}`
                  : commerceLoading
                    ? "상권: 반경 1km 점포 전수 집계 중. 오래 걸릴 수 있습니다 — 지도와 아래 목록부터 확인할 수 있습니다."
                    : commerce?.status === "not_registered"
                      ? "상권: 상가정보 API 활용신청이 아직 안 돼 있습니다."
                      : "상권: 지금은 조회할 수 없습니다. 잠시 뒤 다시 켜 주시기 바랍니다."}
              {commerce?.status === "not_registered" && commerce.applyUrl && (
                <>
                  {" "}
                  <a href={commerce.applyUrl} target="_blank" rel="noreferrer">
                    활용신청하기
                  </a>
                </>
              )}
            </p>
          )}
        </div>
      )}
      </Fold>
      </div>
      {isDesktop && (
        <p className="map-sync-note">
          핀을 누르면 목록에서, 목록을 누르면 지도에서 같이 표시됩니다
        </p>
      )}
      {pinItems.length === 0 && (
        <div
          className="card"
          role="status"
          style={isDesktop ? undefined : { margin: "12px 20px" }}
        >
          <h3>
            {findingHomes.length > 0
              ? "담은 집의 위치를 찾고 있어요"
              : missingHomeCount > 0
                ? "담은 집의 위치를 못 찾았어요"
                : "지도에 찍을 집이 아직 없어요"}
          </h3>
          <p className="card-meta">
            {findingHomes.length > 0
              ? "찾는 대로 지도에 보여요."
              : missingHomeCount > 0
              ? "집은 그대로 담겨 있어요. 아래 목록에서 다시 찾을 수 있어요."
              : suggestions.length > 0
              ? "제안 단지는 있으나 위치 미확인으로 핀 미표시. 아래 위치 미확인 목록 확인 필요."
              : candidates.length === 0
                ? `${regionLabel ?? "이 지역"}에서 비교할 집을 먼저 모을 수 있습니다. 지금 살 수 있거나 저축으로 닿는 범위의 단지를 제안합니다.`
                : "위치를 못 찾았어요. 아래 목록에서 다시 찾을 수 있어요."}
          </p>
          {candidates.length === 0 && suggestions.length === 0 && onEmptyAction && (
            <div className="card-actions">
              <button type="button" className="btn primary" onClick={onEmptyAction}>
                {regionLabel ?? "이 지역"} 실거래 단지 제안 받기
              </button>
            </div>
          )}
        </div>
      )}
      {(() => {
        const item = suggestions.find(
          (entry) => entry.key === selectedSuggestionKey,
        );
        if (!item) return null;
        const rep = representativeOf(item);
        const ev = evaluateCandidate(rep.latestPriceMan, conditions);
        return (
          <article
            className="card"
            style={isDesktop ? undefined : { margin: "12px 20px" }}
            aria-label={`제안 단지 ${item.name} 정보`}
          >
            <div className="card-head">
              <div className="card-title-row">
                <h3>{item.name}</h3>
                <span className="spec-type-chip">실거래 단지 제안</span>
              </div>
              <span className={ev.affordable ? "verdict ok" : "verdict"}>
                {ev.affordable
                  ? "실거래가면 가능"
                  : ev.verdict === "borderline"
                    ? "경계 · 확인 필요"
                    : "현금 부족"}
              </span>
            </div>
            <ComplexSpecRows
              location={`${item.district} ${item.dong}`.trim()}
              areaSqm={rep.areaSqm}
              buildYear={rep.buildYear}
              pinNote={
                item.coord.status === "located"
                  ? item.coord.precision === "dong"
                    ? "동 중심 대략 핀"
                    : "지도 핀 표시됨"
                  : null
              }
              locationStatus={
                item.coord.status !== "located"
                  ? item.coord.status === "pending"
                    ? "위치 확인 중…"
                    : "위치 미확인"
                  : null
              }
            />
            <div className="stat-3col">
              <div>
                <p className="stat-label">최근 실거래</p>
                <p className="stat-num">{formatMan(rep.latestPriceMan)}</p>
                <p className="stat-note">{rep.latestDate}</p>
              </div>
              <div>
                <p className="stat-label">부족액</p>
                <p className={`stat-num${ev.shortfallMan > 0 ? " warn" : ""}`}>{formatMan(ev.shortfallMan)}</p>
                <p className="stat-note">필요현금 {formatMan(ev.requiredCashMan)}</p>
              </div>
              <div>
                <p className="stat-label">거래 건수</p>
                <p className="stat-num">{rep.tradeCount}건</p>
                <p className="stat-note">중앙값 {formatMan(rep.medianPriceMan)}</p>
              </div>
            </div>
            {item.variants.length > 1 && (
              <p className="card-meta">
                면적형{" "}
                {item.variants
                  .map(
                    (v) =>
                      `전용 ${v.areaSqm}㎡ ${formatMan(v.latestPriceMan)} (${v.latestDate})`,
                  )
                  .join(" · ")}
              </p>
            )}
            <p className="card-meta">
              ※ 최근 실거래 기준입니다. 현재 매물이 있다는 뜻이 아닙니다.
              {item.coord.status === "located" &&
              item.coord.precision === "dong"
                ? " 핀은 동 중심점이라 실제 단지 위치와 다를 수 있습니다."
                : ""}
              {item.coord.status === "unlocated"
                ? ` ${item.coord.reason}.`
                : ""}
            </p>
            <div className="card-actions">
              {onShowSuggestions && (
                <button
                  type="button"
                  className="btn card-open"
                  onClick={onShowSuggestions}
                >
                  제안 목록에서 보기
                </button>
              )}
              {onAddSuggestion && (
                <button
                  type="button"
                  className="btn primary card-open"
                  onClick={() => onAddSuggestion(rep, item.coord)}
                >
                  내 후보로 추가
                </button>
              )}
            </div>
          </article>
        );
      })()}
      {(() => {
        const selected = located.find((c) => c.id === selectedId);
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
                    {/* 데스크톱에서 배지+보조 정보를 한 줄로 묶기 위한 래퍼.
                        모바일에서는 인라인이라 기존 렌더와 같다. */}
                    <span className="pin-meta">
                      {isExampleCandidateId(c.id) && (
                        <span className="example-tag">예시 후보</span>
                      )}
                      <span className="pin-approx"> 역 {c.stationWalkMin > 0 ? `${c.stationWalkMin}분` : "도보 미입력"}{c.coordApprox ? " · 좌표 근사" : ""}</span>
                    </span>
                  </span>
                  <span className="pin-price">{formatMan(c.priceMan)}</span>
                </button>
                <button type="button" className="pin-detail" onClick={() => onOpen(c.id)}>
                  상세
                </button>
              </div>
              {isSel && (
                <p className="pin-selected-note">
                  {isCandidateExpired(c) ? "매물 만료 · " : ""}
                  {gapText(c)} · 부족 {formatMan(ev.shortfallMan)}
                </p>
              )}
            </li>
          );
        };
        const listRows = isDesktop ? located : showRest ? rest : [];
        return (
          <>
            {selected && !isDesktop && (
              <div className="map-mini-card">
                <CandidateCard
                  candidate={selected}
                  requiredCashMan={evaluateCandidate(selected.priceMan, conditions, { exclusiveAreaSqm: selected.areaSqm }).requiredCashMan}
                  shortfallMan={evaluateCandidate(selected.priceMan, conditions, { exclusiveAreaSqm: selected.areaSqm }).shortfallMan}
                  verdict={evaluateCandidate(selected.priceMan, conditions, { exclusiveAreaSqm: selected.areaSqm }).verdict}
                  onOpen={() => onOpen(selected.id)}
                  saved={isKeptHome(selected.id, keptExampleIds)}
                  onToggleSaved={() => onToggleSaved(selected)}
                />
              </div>
            )}
            {rest.length > 0 && !isDesktop && (
              <button
                type="button"
                className="expand-btn map-rest-btn"
                aria-expanded={showRest}
                onClick={() => setShowRest((v) => !v)}
              >
                {showRest ? "접기" : selected ? `나머지 핀 ${rest.length}곳 보기` : `핀 목록 ${rest.length}곳 보기`}
              </button>
            )}
            {listRows.length > 0 && (
              <ol className="pin-list">
                {listRows.map((c) => renderRow(c, located.indexOf(c)))}
              </ol>
            )}
            {unlocated.length > 0 && (
              <>
                <p className="unlocated-note">
                  <span className="unverified-badge">위치 미확인</span>{" "}
                  위치를 몰라 핀을 못 찍은{" "}
                  {exampleUnlocatedCount === unlocated.length
                    ? `예시 후보 ${unlocated.length}곳`
                    : `후보 ${unlocated.length}곳${exampleUnlocatedCount > 0 ? ` (예시 후보 ${exampleUnlocatedCount}곳 포함)` : ""}`}
                </p>
                <ul className="pin-list">
                  {unlocated.map((c) => (
                    <li key={c.id}>
                      <div className="pin-row unlocated-row">
                        <button type="button" className="pin-main" onClick={() => onOpen(c.id)}>
                          <span className="pin-badge muted">?</span>
                          <span className="pin-name">
                            {c.name}
                            {isExampleCandidateId(c.id) && (
                              <span className="example-tag">예시 후보</span>
                            )}
                            <span className="pin-approx">
                              {" "}
                              {c.address || "주소 미입력"}
                              {locateFailedId === c.id || missedHomes.has(c.id)
                                ? " · 위치를 못 찾았어요"
                                : ""}
                            </span>
                          </span>
                          <span className="pin-price">{formatMan(c.priceMan)}</span>
                        </button>
                        <button
                          type="button"
                          className="pin-detail"
                          disabled={locatingId !== null || findingIds.has(c.id)}
                          onClick={() => void locateCandidate(c)}
                        >
                          {locatingId === c.id || findingIds.has(c.id)
                            ? "찾는 중…"
                            : missedHomes.has(c.id)
                              ? "다시 찾기"
                              : "위치 찾기"}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {unlocatedSuggestions.length > 0 && (
              <>
                <p className="unlocated-note">
                  <span className="unverified-badge">위치 미확인 제안</span>{" "}
                  좌표가 없어 핀을 못 찍은 제안 단지 {unlocatedSuggestions.length}곳
                </p>
                <ul className="pin-list">
                  {unlocatedSuggestions.map((item) => {
                    const rep = representativeOf(item);
                    const isSel = item.key === selectedSuggestionKey;
                    return (
                      <li key={item.key}>
                        <div className={`pin-row unlocated-row${isSel ? " selected" : ""}`}>
                          <button
                            type="button"
                            className="pin-main"
                            aria-pressed={isSel}
                            onClick={() => selectSuggestion(item.key)}
                          >
                            <span className="pin-badge muted">?</span>
                            <span className="pin-name">
                              {item.name}
                              <span className="pin-approx">
                                {" "}
                                {item.district} {item.dong} ·{" "}
                                {item.coord.status === "pending"
                                  ? "위치 확인 중…"
                                  : item.coord.status === "unlocated"
                                    ? item.coord.reason
                                    : ""}
                              </span>
                            </span>
                            <span className="pin-price">
                              {formatMan(rep.latestPriceMan)}
                            </span>
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </>
        );
      })()}
      </div>
    </section>
  );
}

