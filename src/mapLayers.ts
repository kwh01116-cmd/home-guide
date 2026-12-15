// 지도 레이어 순수 로직: 화면 범위 안 역 추리기, 학교 최근접.
// 데이터 파일은 여기서 import하지 않는다 (Node 테스트 호환 + 동적 import 분리).

import { haversineM, type StationTuple } from "./transport.ts";

export interface MapBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface StationMarker {
  name: string;
  lines: string[];
  lat: number;
  lng: number;
}

/**
 * 화면 범위 안의 역을 마커로 추린다.
 * 환승역(노선별 행)은 같은 역명·400m 이내면 하나로 합치고,
 * 너무 많으면 지도 중심에 가까운 순으로 cap개만 남긴다.
 */
export function stationsInBounds(
  stations: readonly StationTuple[],
  bounds: MapBounds,
  cap = 80,
): StationMarker[] {
  const centerLat = (bounds.south + bounds.north) / 2;
  const centerLng = (bounds.west + bounds.east) / 2;
  const markers: StationMarker[] = [];
  for (const [name, line, lat, lng] of stations) {
    if (lat < bounds.south || lat > bounds.north) continue;
    if (lng < bounds.west || lng > bounds.east) continue;
    const existing = markers.find(
      (m) => m.name === name && haversineM(m.lat, m.lng, lat, lng) <= 400,
    );
    if (existing) {
      if (!existing.lines.includes(line)) existing.lines.push(line);
    } else {
      markers.push({ name, lines: [line], lat, lng });
    }
  }
  markers.sort(
    (a, b) =>
      haversineM(centerLat, centerLng, a.lat, a.lng) -
      haversineM(centerLat, centerLng, b.lat, b.lng),
  );
  return markers.slice(0, Math.max(0, cap));
}

/** schools-data.json 행 형식: [학교명, 학교급(초/중/고/특수 등), 위도, 경도] */
export type SchoolTuple = readonly [string, string, number, number];

export interface NearestSchool {
  name: string;
  level: string;
  distanceM: number;
}

/**
 * 최근접 학교를 학교급별로 찾는다.
 * 주의: 최근접 학교는 배정 학교가 아니다. 표시는 호출 쪽에서
 * "배정 학교 아님"을 반드시 함께 적어야 한다.
 */
export function nearestSchoolsByLevel(
  schools: readonly SchoolTuple[],
  lat: number,
  lng: number,
  levels: readonly string[] = ["초", "중", "고"],
): NearestSchool[] {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return [];
  const best = new Map<string, NearestSchool>();
  for (const [name, level, sLat, sLng] of schools) {
    if (!levels.includes(level)) continue;
    const distanceM = haversineM(lat, lng, sLat, sLng);
    const prev = best.get(level);
    if (!prev || distanceM < prev.distanceM) {
      best.set(level, { name, level, distanceM });
    }
  }
  return levels
    .map((level) => best.get(level))
    .filter((s): s is NearestSchool => s !== undefined);
}

/** 화면 범위 안 학교 마커 (중심 가까운 순 cap개). */
export function schoolsInBounds(
  schools: readonly SchoolTuple[],
  bounds: MapBounds,
  cap = 60,
): { name: string; level: string; lat: number; lng: number }[] {
  const centerLat = (bounds.south + bounds.north) / 2;
  const centerLng = (bounds.west + bounds.east) / 2;
  return schools
    .filter(
      ([, , lat, lng]) =>
        lat >= bounds.south && lat <= bounds.north && lng >= bounds.west && lng <= bounds.east,
    )
    .map(([name, level, lat, lng]) => ({ name, level, lat, lng }))
    .sort(
      (a, b) =>
        haversineM(centerLat, centerLng, a.lat, a.lng) -
        haversineM(centerLat, centerLng, b.lat, b.lng),
    )
    .slice(0, Math.max(0, cap));
}
