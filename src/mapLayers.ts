// 지도 레이어 순수 로직: 후보·제안 단지 기준 최근접 역, 학교 최근접.
// 데이터 파일은 여기서 import하지 않는다 (Node 테스트 호환 + 동적 import 분리).

import {
  haversineM,
  nearestStation,
  type StationTuple,
} from "./transport.ts";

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
  /** 이 역이 가장 가까운 단지 이름 (첫 단지) */
  forName: string;
  /** forName 단지에서 역까지 직선거리(m) */
  distanceM: number;
  /** 같은 역을 최근접으로 공유하는 나머지 단지 수 */
  extraCount: number;
}

/**
 * 교통 레이어는 화면 안 역을 전부 찍지 않는다(Kim 피드백: 의미 없음).
 * 후보·제안 단지마다 가장 가까운 역 하나만, 같은 역은 하나로 합쳐 보여준다.
 * 좌표 정밀도가 낮은 단지(동·구 중심점)는 호출 쪽에서 points에서 빼야 한다.
 */
export function nearestStationMarkers(
  stations: readonly StationTuple[],
  points: readonly { name: string; lat: number; lng: number }[],
): StationMarker[] {
  const markers: StationMarker[] = [];
  for (const point of points) {
    const near = nearestStation(stations, point.lat, point.lng);
    if (!near) continue;
    const existing = markers.find(
      (m) => m.name === near.name && haversineM(m.lat, m.lng, near.lat, near.lng) <= 400,
    );
    if (existing) {
      existing.extraCount += 1;
      for (const line of near.lines) {
        if (!existing.lines.includes(line)) existing.lines.push(line);
      }
    } else {
      markers.push({
        name: near.name,
        lines: [...near.lines],
        lat: near.lat,
        lng: near.lng,
        forName: point.name,
        distanceM: near.distanceM,
        extraCount: 0,
      });
    }
  }
  return markers;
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
