// 교통 레이어 순수 로직: 좌표 정밀도 판정 + 최근접 역 직선거리.
// 역 데이터(stations-data.json)는 여기서 import하지 않는다.
// Node 테스트가 JSON import attribute 없이 이 모듈을 읽을 수 있어야 하고,
// 번들에서는 화면 컴포넌트가 동적 import로 늦게 불러온다.

/**
 * 후보 좌표의 정밀도.
 * - exact: 단지 좌표로 확인된 값 (시드 검증 좌표 등)
 * - address: 주소 지오코딩이 주소·단지 단위로 잡힌 값
 * - manual: 사용자가 직접 입력한 좌표 (정확도는 사용자 입력에 달림)
 * - dong: 동 중심점 수준 — 거리 계산 금지
 * - district: 구·시군구 중심점 수준 — 거리 계산 금지
 * - unknown: 과거 저장분처럼 등급을 알 수 없는 근사 좌표 — 거리 계산 금지
 */
export type CoordPrecision =
  | "exact"
  | "address"
  | "manual"
  | "dong"
  | "district"
  | "unknown";

export const COORD_PRECISIONS: readonly CoordPrecision[] = [
  "exact",
  "address",
  "manual",
  "dong",
  "district",
  "unknown",
];

export function isCoordPrecision(value: unknown): value is CoordPrecision {
  return (
    typeof value === "string" &&
    (COORD_PRECISIONS as readonly string[]).includes(value)
  );
}

/** 동·구 중심점이나 등급 미상 좌표로는 역 거리를 계산하지 않는다. */
export function canComputeStationDistance(
  precision: CoordPrecision | null | undefined,
): boolean {
  return precision === "exact" || precision === "address" || precision === "manual";
}

export function coordPrecisionLabel(
  precision: CoordPrecision | null | undefined,
): string {
  switch (precision) {
    case "exact":
      return "단지 좌표";
    case "address":
      return "주소 좌표";
    case "manual":
      return "직접 입력 좌표";
    case "dong":
      return "동 중심점 수준";
    case "district":
      return "구 중심점 수준";
    case "unknown":
      return "좌표 근사 (등급 미상)";
    default:
      return "좌표 미확인";
  }
}

/**
 * 저장된 후보에서 정밀도를 복원한다.
 * 새 필드가 있으면 그대로 쓰고, 없으면 과거 규칙으로 해석한다:
 * 좌표 있고 근사 표시가 없으면 단지 좌표, 근사 표시가 있으면 등급 미상.
 */
export function resolveCoordPrecision(candidate: {
  lat?: number;
  lng?: number;
  coordApprox?: boolean;
  coordPrecision?: CoordPrecision;
}): CoordPrecision | null {
  if (candidate.lat === undefined || candidate.lng === undefined) return null;
  if (isCoordPrecision(candidate.coordPrecision)) return candidate.coordPrecision;
  return candidate.coordApprox ? "unknown" : "exact";
}

/** stations-data.json 행 형식: [역명, 노선, 위도, 경도] */
export type StationTuple = readonly [string, string, number, number];

export interface NearestStation {
  name: string;
  /** 같은 역명의 환승 노선까지 모은 노선 목록 */
  lines: string[];
  distanceM: number;
  /** 가장 가까운 역 행의 좌표 (지도 핀용) */
  lat: number;
  lng: number;
}

const EARTH_RADIUS_M = 6_371_000;

export function haversineM(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * 최근접 역을 찾는다. 환승역은 노선별 행으로 들어 있으므로
 * 같은 역명이 400m 안에 있으면 노선을 합쳐 보여준다.
 * 동명 이역(다른 도시의 같은 역명)은 거리로 걸러진다.
 */
export function nearestStation(
  stations: readonly StationTuple[],
  lat: number,
  lng: number,
): NearestStation | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  let best: { name: string; line: string; distanceM: number; lat: number; lng: number } | null =
    null;
  for (const [name, line, sLat, sLng] of stations) {
    const distanceM = haversineM(lat, lng, sLat, sLng);
    if (!best || distanceM < best.distanceM)
      best = { name, line, distanceM, lat: sLat, lng: sLng };
  }
  if (!best) return null;
  const lines: string[] = [];
  for (const [name, line, sLat, sLng] of stations) {
    if (name !== best.name) continue;
    if (haversineM(lat, lng, sLat, sLng) > best.distanceM + 400) continue;
    if (!lines.includes(line)) lines.push(line);
  }
  return { name: best.name, lines, distanceM: best.distanceM, lat: best.lat, lng: best.lng };
}

/** 직선거리 표시. 확정값처럼 보이지 않게 "약"과 반올림을 쓴다. */
export function formatDistanceM(distanceM: number): string {
  if (!Number.isFinite(distanceM) || distanceM < 0) return "거리 미확인";
  if (distanceM < 1000) return `약 ${Math.round(distanceM / 10) * 10}m`;
  return `약 ${(distanceM / 1000).toFixed(1)}km`;
}

/** 역명 표시: 원본에 "역" 접미사가 없는 행이 많아 붙여준다. */
export function stationDisplayName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return trimmed;
  if (trimmed.endsWith("역")) return trimmed;
  if (trimmed.includes("(")) return trimmed;
  return `${trimmed}역`;
}
