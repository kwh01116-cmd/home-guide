// 교통 레이어 표시: 최근접 역 직선거리.
// 역 데이터(약 61KB)는 동적 import로 늦게 불러와 초기 번들에 넣지 않는다.
// 동·구 중심점 좌표와 등급 미상 좌표로는 거리를 계산하지 않는다.

import { useEffect, useState } from "react";
import {
  canComputeStationDistance,
  coordPrecisionLabel,
  formatDistanceM,
  nearestStation,
  stationDisplayName,
  type CoordPrecision,
  type NearestStation,
  type StationTuple,
} from "./transport";

interface StationsData {
  meta: { source: string; asOf: string };
  stations: StationTuple[];
}

let stationsPromise: Promise<StationsData> | null = null;

function loadStations(): Promise<StationsData> {
  if (!stationsPromise) {
    stationsPromise = import("./stations-data.json").then(
      (mod) => mod.default as unknown as StationsData,
    );
  }
  return stationsPromise;
}

export function TransportLine({
  lat,
  lng,
  precision,
}: {
  lat?: number;
  lng?: number;
  precision: CoordPrecision | null;
}) {
  const computable =
    lat !== undefined && lng !== undefined && canComputeStationDistance(precision);
  const [nearest, setNearest] = useState<NearestStation | null>(null);
  const [meta, setMeta] = useState<StationsData["meta"] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!computable || lat === undefined || lng === undefined) return;
    let cancelled = false;
    loadStations()
      .then((data) => {
        if (cancelled) return;
        setMeta(data.meta);
        setNearest(nearestStation(data.stations, lat, lng));
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [computable, lat, lng]);

  if (lat === undefined || lng === undefined) {
    return (
      <p className="section-note">
        가장 가까운 역: 좌표가 없어 계산할 수 없어요.
      </p>
    );
  }
  if (!canComputeStationDistance(precision)) {
    return (
      <p className="section-note">
        가장 가까운 역: 좌표가 {coordPrecisionLabel(precision)}이라 거리를
        계산하지 않아요. 단지 좌표가 확인되면 표시돼요.
      </p>
    );
  }
  if (failed) {
    return (
      <p className="section-note">
        가장 가까운 역: 역 데이터를 불러오지 못했어요.
      </p>
    );
  }
  if (!nearest) {
    return <p className="section-note">가장 가까운 역을 찾는 중…</p>;
  }
  return (
    <div>
      <p style={{ margin: "0 0 4px" }}>
        가장 가까운 역: <strong>{stationDisplayName(nearest.name)}</strong>
        {nearest.lines.length > 0 ? ` (${nearest.lines.join("·")})` : ""} ·
        직선 {formatDistanceM(nearest.distanceM)}
      </p>
      <p className="section-note" style={{ margin: 0 }}>
        직선거리예요. 도보 시간·실제 경로는 달라요.
        {precision === "manual" ? " 직접 입력한 좌표 기준이에요." : ""}
        {meta ? ` 역 위치: ${meta.source}, ${meta.asOf} 기준.` : ""}
      </p>
    </div>
  );
}
