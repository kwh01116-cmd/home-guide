// 지도 탭: Leaflet + OSM 타일. App에서 React.lazy로 분리해 초기 번들에서 뺀다.
import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { evaluateCandidate, formatMan, type Conditions } from "./calc";
import { isCandidateExpired, type Candidate } from "./data";
import { geocodeAddress } from "./find";
import { SIDO_MAP_VIEW, type Sido } from "./regions";
import {
  canComputeStationDistance,
  resolveCoordPrecision,
  stationDisplayName,
  type CoordPrecision,
  type StationTuple,
} from "./transport";
import { schoolsInBounds, stationsInBounds } from "./mapLayers";
import { loadSchools } from "./schoolSection";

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
  /** 핀이 0개일 때 다음 행동(실거래 단지 제안 받기 등) */
  onEmptyAction?: () => void;
  regionLabel?: string;
}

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

export function MapTab({ candidates, conditions, sido = "seoul", onOpen, onLocate, onEmptyAction, regionLabel }: MapProps) {
  const located = useMemo(
    () =>
      candidates.filter(
        (c): c is Located => typeof c.lat === "number" && typeof c.lng === "number",
      ),
    [candidates],
  );
  const unlocated = candidates.filter((c) => c.lat === undefined || c.lng === undefined);
  const [selectedId, setSelectedId] = useState<string | null>(located[0]?.id ?? null);
  const [locatingId, setLocatingId] = useState<string | null>(null);
  const [locateFailedId, setLocateFailedId] = useState<string | null>(null);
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
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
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
    if (located.length > 0) {
      map.fitBounds(
        L.latLngBounds(located.map((c) => [c.lat, c.lng] as [number, number])),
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

  // 핀 동기화 (겹치는 핀은 클러스터로 묶는다)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    void viewTick; // 줌·이동 시 재계산
    // 화면 픽셀 거리로 묶기: 핀 폭(132px)보다 가까우면 한 클러스터.
    // 선택된 후보는 항상 단독 핀으로 보여준다.
    // 핀 실제 크기(132×48, 선택 144×54)보다 가까우면 선택 핀까지 포함해
    // 하나로 묶는다. 선택 핀만 따로 두면 묶음 핀 글자를 가린다.
    // 충분히 확대하면(16+) 묶지 않고 전부 보여준다.
    const clusters: Located[][] = [];
    const clusterEnabled = map.getZoom() < 16;
    for (const c of located) {
      if (!clusterEnabled) {
        clusters.push([c]);
        continue;
      }
      const pt = map.latLngToContainerPoint([c.lat, c.lng]);
      const hit = clusters.find((group) =>
        group.some((g) => {
          const gp = map.latLngToContainerPoint([g.lat, g.lng]);
          return Math.abs(gp.x - pt.x) < 140 && Math.abs(gp.y - pt.y) < 62;
        }),
      );
      if (hit) hit.push(c);
      else clusters.push([c]);
    }
    // 중심점 이동으로 클러스터끼리 다시 겹치면 병합을 반복한다.
    if (clusterEnabled) {
      const centerOf = (group: Located[]) =>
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
    const seen = new Set<string>();
    for (const group of clusters) {
      const key = group.map((c) => c.id).sort().join("+");
      seen.add(key);
      const center: [number, number] = [
        group.reduce((a, c) => a + c.lat, 0) / group.length,
        group.reduce((a, c) => a + c.lng, 0) / group.length,
      ];
      const isCluster = group.length > 1;
      const c = group[0];
      const selected = !isCluster && c.id === selectedId;
      const minPrice = Math.min(...group.map((g) => g.priceMan));
      const icon = L.divIcon({
        className: "price-pin-wrap",
        html: isCluster
          ? `<div class="price-pin cluster${group.some((g) => g.id === selectedId) ? " selected" : ""}" aria-label="후보 ${group.length}곳 묶음, 최저 ${formatEok(minPrice)}, 눌러서 펼치기"><span class="price-pin-price">${group.length}곳</span><span class="price-pin-meta">최저 ${formatEok(minPrice)}</span></div>`
          : `<div class="price-pin${selected ? " selected" : ""}" aria-label="${escapeHtml(c.name)} ${formatEok(c.priceMan)}"><span class="price-pin-price">${formatEok(c.priceMan)}</span><span class="price-pin-meta">${c.lastTradeMan > 0 ? `괴리 ${c.gapPct >= 0 ? "+" : ""}${c.gapPct}%` : "괴리 미입력"} · 역 ${c.stationWalkMin > 0 ? `${c.stationWalkMin}분` : "도보 미입력"}${c.coordApprox ? " (대략)" : ""}</span></div>`,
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
            title: isCluster ? `후보 ${group.length}곳` : c.name,
            zIndexOffset: selected ? 1000 : isCluster ? 500 : 0,
          }).addTo(map),
        );
      }
      markersRef.current.get(key)?.on("click", () => {
        if (isCluster) {
          const bounds = L.latLngBounds(group.map((g) => [g.lat, g.lng] as [number, number]));
          map.fitBounds(bounds, { padding: [70, 70], maxZoom: 17, animate: !prefersReducedMotion() });
        } else {
          setSelectedId(c.id);
          map.setView([c.lat, c.lng], Math.max(map.getZoom(), 15), { animate: !prefersReducedMotion() });
        }
      });
    }
    markersRef.current.forEach((marker, key) => {
      if (!seen.has(key)) {
        marker.remove();
        markersRef.current.delete(key);
      }
    });
  }, [located, selectedId, viewTick]);

  // 레이어 마커 동기화: 교통(역)·학교는 파일데이터를 화면 범위만 찍고,
  // 상권은 선택 후보 반경 조회 결과만 찍는다. 후보 핀보다 아래에 둔다.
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
          for (const s of stationsInBounds(stations, box, map.getZoom() >= 15 ? 80 : 40)) {
            dot(
              s.lat,
              s.lng,
              `${stationDisplayName(s.name)} (${s.lines.join("·")})`,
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
  }, [layers, viewTick, commerce]);

  // 상권: 선택 후보 좌표가 정확할 때만 반경 1km 조회. 동·구 중심점으로는
  // 반경 개수가 틀어지므로 조회하지 않는다.
  const selectedCandidate = located.find((c) => c.id === selectedId) ?? located[0];
  useEffect(() => {
    if (!layers.commerce) return;
    const c = selectedCandidate;
    if (!c || !canComputeStationDistance(resolveCoordPrecision(c))) {
      setCommerce(null);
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
  }, [layers.commerce, selectedCandidate?.id, selectedCandidate?.lat, selectedCandidate?.lng]);

  // 후보 집합이 바뀌면(조건 변경·새 후보·좌표 확보) 선택과 화면 범위를 다시 맞춘다.
  // 핀만 추가되고 화면 밖에 있으면 "지도에 안 나온다"로 보이므로 전체 보기로 동기화한다.
  const locatedKey = located
    .map((c) => `${c.id}:${c.lat.toFixed(5)},${c.lng.toFixed(5)}`)
    .join("|");
  const fittedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (selectedId && !located.some((c) => c.id === selectedId)) {
      setSelectedId(located[0]?.id ?? null);
    } else if (!selectedId && located.length > 0) {
      setSelectedId(located[0].id);
    }
    if (located.length === 0 || fittedKeyRef.current === locatedKey) return;
    fittedKeyRef.current = locatedKey;
    fitAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locatedKey]);

  // 선택 시 하단 목록으로 스크롤
  useEffect(() => {
    if (!selectedId) return;
    rowRefs.current.get(selectedId)?.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [selectedId]);

  const locateCandidate = async (c: Candidate) => {
    if (locatingId) return;
    setLocatingId(c.id);
    setLocateFailedId(null);
    const query = [c.address, c.name].filter(Boolean).join(" ").trim();
    const result = query ? await geocodeAddress(query).catch(() => null) : null;
    setLocatingId(null);
    if (result && onLocate) {
      onLocate(c.id, result.lat, result.lng, result.precision);
      setSelectedId(c.id);
    } else {
      setLocateFailedId(c.id);
    }
  };

  const selectAndPan = (c: Located) => {
    setSelectedId(c.id);
    const map = mapRef.current;
    if (map) map.setView([c.lat, c.lng], Math.max(map.getZoom(), 15), { animate: !prefersReducedMotion() });
  };

  return (
    <section aria-label="후보 지도" className="map-section">
      <div className="map-box">
        <div ref={mapElRef} className="leaflet-map" role="application" aria-label="후보 위치 지도" />
        <div className="map-layers" role="group" aria-label="지도 레이어">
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
              className={`map-layer${layers[key] ? " on" : ""}`}
              aria-pressed={layers[key]}
              onClick={() => setLayers((prev) => ({ ...prev, [key]: !prev[key] }))}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="map-fit-btn" onClick={fitAll}>
          전체 보기
        </button>
        {tileFailed && (
          <div className="map-tile-error" role="status">
            <p>지도를 불러오지 못했어요. 아래 목록에서 후보를 볼 수 있어요.</p>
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
      <p className="section-note" style={{ margin: "8px 16px 0" }} role="status">
        지도 핀 {located.length}곳
        {unlocated.length > 0 ? ` · 위치 미확인 ${unlocated.length}곳` : ""}
        {candidates.length === 0 ? " · 표시할 후보가 없어요" : ""}
      </p>
      {(layers.transport || layers.school || layers.commerce) && (
        <div className="card" style={{ margin: "12px 16px" }} role="status">
          {layers.transport && (
            <p className="card-meta">교통: 화면 안 도시철도역이에요. 핀을 누르면 역명이 보여요.</p>
          )}
          {layers.school && (
            <p className="card-meta">
              학교: 화면 안 학교 위치예요. <strong>배정 학교가 아니에요.</strong>{" "}
              배정은 주소 기준 학구도를 따로 확인해야 해요.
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
                ? "상권: 후보 좌표가 정확해야 반경 개수를 셀 수 있어요."
                : commerce?.status === "ok" && commerce.counts
                  ? `상권: ${selectedCandidate.name} 반경 1km 마트 ${commerce.counts.mart}곳 · 병원 ${commerce.counts.hospital}곳 · 학원 ${commerce.counts.academy}곳 (상가정보 기준${commerce.truncated ? ", 점포가 많아 개수는 최소값이에요" : ""})${commerceLoading ? " · 다시 조회 중…" : ""}`
                  : commerceLoading
                    ? "상권: 반경 1km 점포를 전수 집계 중이에요. 오래 걸릴 수 있어요 — 지도와 아래 목록부터 보세요."
                    : commerce?.status === "not_registered"
                      ? "상권: 상가정보 API 활용신청이 아직 안 돼 있어요."
                      : "상권: 지금은 조회할 수 없어요. 잠시 뒤 다시 켜 보세요."}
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
      {located.length === 0 && (
        <div className="card" role="status" style={{ margin: "12px 16px" }}>
          <h3>지도에 찍을 집이 아직 없어요</h3>
          <p className="card-meta">
            {candidates.length === 0
              ? `${regionLabel ?? "이 지역"}에서 비교할 집을 먼저 모아 보세요. 최근 실거래가 예산권인 단지를 제안해 드려요.`
              : "후보에 좌표가 없어 핀을 못 찍었어요. 아래 위치 미확인 목록에서 좌표를 찾아 보세요."}
          </p>
          {candidates.length === 0 && onEmptyAction && (
            <div className="card-actions">
              <button type="button" className="btn primary" onClick={onEmptyAction}>
                {regionLabel ?? "이 지역"} 실거래 단지 제안 받기
              </button>
            </div>
          )}
        </div>
      )}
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
                  {isCandidateExpired(c) ? "매물 만료 · " : ""}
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
            {rest.length > 0 && (
              <button
                type="button"
                className="expand-btn map-rest-btn"
                aria-expanded={showRest}
                onClick={() => setShowRest((v) => !v)}
              >
                {showRest ? "접기" : `나머지 핀 ${rest.length}곳 보기`}
              </button>
            )}
            {showRest && rest.length > 0 && (
              <ol className="pin-list">
                {rest.map((c) => renderRow(c, located.indexOf(c)))}
              </ol>
            )}
            {unlocated.length > 0 && (
              <>
                <p className="unlocated-note">
                  <span className="unverified-badge">위치 미확인</span>{" "}
                  좌표가 없어 핀을 못 찍은 후보 {unlocated.length}곳
                </p>
                <ul className="pin-list">
                  {unlocated.map((c) => (
                    <li key={c.id}>
                      <div className="pin-row unlocated-row">
                        <button type="button" className="pin-main" onClick={() => onOpen(c.id)}>
                          <span className="pin-badge muted">?</span>
                          <span className="pin-name">
                            {c.name}
                            <span className="pin-approx">
                              {" "}
                              {c.address || "주소 미입력"}
                              {locateFailedId === c.id ? " · 좌표를 못 찾았어요" : ""}
                            </span>
                          </span>
                          <span className="pin-price">{formatMan(c.priceMan)}</span>
                        </button>
                        <button
                          type="button"
                          className="pin-detail"
                          disabled={locatingId !== null}
                          onClick={() => void locateCandidate(c)}
                        >
                          {locatingId === c.id ? "찾는 중…" : "좌표 찾기"}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        );
      })()}
    </section>
  );
}

