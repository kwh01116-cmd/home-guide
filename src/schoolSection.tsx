// 학교 레이어 표시: 학교급별 최근접 학교 직선거리.
// 최근접 학교는 배정 학교가 아니다. 그 문구를 항상 함께 보여준다.

import { useEffect, useState } from "react";
import {
  canComputeStationDistance,
  coordPrecisionLabel,
  formatDistanceM,
  type CoordPrecision,
} from "./transport";
import { nearestSchoolsByLevel, type NearestSchool, type SchoolTuple } from "./mapLayers";

const LEVEL_LABEL = ["초", "중", "고"] as const;

let schoolsPromise: Promise<SchoolTuple[]> | null = null;
export function loadSchools(): Promise<SchoolTuple[]> {
  if (!schoolsPromise) {
    // schools-data.json 행: [학교명, 학교급 코드(0초/1중/2고), 위도, 경도]
    schoolsPromise = import("./schools-data.json").then((mod) => {
      const raw = (
        mod.default as unknown as {
          schools: readonly (readonly [string, number, number, number])[];
        }
      ).schools;
      return raw.map(
        ([name, code, lat, lng]): SchoolTuple => [
          name,
          LEVEL_LABEL[code] ?? "초",
          lat,
          lng,
        ],
      );
    });
  }
  return schoolsPromise;
}

export function SchoolLine({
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
  const [nearest, setNearest] = useState<NearestSchool[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!computable || lat === undefined || lng === undefined) return;
    let cancelled = false;
    loadSchools()
      .then((schools) => {
        if (!cancelled) setNearest(nearestSchoolsByLevel(schools, lat, lng));
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [computable, lat, lng]);

  if (lat === undefined || lng === undefined) {
    return <p className="section-note">가장 가까운 학교: 좌표가 없어 계산할 수 없습니다.</p>;
  }
  if (!canComputeStationDistance(precision)) {
    return (
      <p className="section-note">
        가장 가까운 학교: 좌표가 {coordPrecisionLabel(precision)}이라 거리를
        계산하지 않습니다.
      </p>
    );
  }
  if (failed) {
    return <p className="section-note">가장 가까운 학교: 학교 데이터를 불러오지 못했습니다.</p>;
  }
  if (!nearest) {
    return <p className="section-note">가장 가까운 학교를 찾는 중…</p>;
  }
  if (nearest.length === 0) {
    return <p className="section-note">가장 가까운 학교: 데이터에서 찾지 못했습니다.</p>;
  }
  return (
    <div>
      <p style={{ margin: "0 0 4px" }}>
        가장 가까운 학교:{" "}
        {nearest
          .map((s) => `${s.level} ${s.name} 직선 ${formatDistanceM(s.distanceM)}`)
          .join(" · ")}
      </p>
      <p className="section-note" style={{ margin: 0 }}>
        <strong>배정 학교가 아니에요.</strong> 배정은 주소 기준{" "}
        <a
          href="https://schoolzone.emac.kr"
          target="_blank"
          rel="noreferrer"
        >
          학구도안내서비스
        </a>
        에서 따로 확인이 필요합니다. 직선거리라 실제 통학로와 다릅니다.
      </p>
    </div>
  );
}
