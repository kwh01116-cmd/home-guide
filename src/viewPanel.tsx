// 단지 조망·일조·소음 판정 카드.
// 결론 한 줄(해요체) + 조망/일조/소음 근거(명사형) + 고지(합니다체).
// 동 배치·해 방향 그림은 직접 그린 SVG 개념도이며, 실제 단지 조감도·
// 평면도를 복사하지 않는다. 로드뷰는 외부 지도 검색 링크로만 잇는다.

import { useMemo, useState } from "react";
import { Fold } from "./ui";
import {
  floorBand,
  judgeViewSunNoise,
  ORIENTATION_AZIMUTH,
  ORIENTATION_KEYS,
  parseFloor,
  parseOrientation,
  sunPosition,
  type FloorBand,
  type OrientationKey,
} from "./viewJudge";

export interface DongInfo {
  name: string;
  floors: number | null;
  heightM: number | null;
}

export interface ViewPanelProps {
  /** 매물·단지 향 표기. 없으면 향 미확인 상태로 시작한다. */
  orientationText?: string | null;
  /** 층 표기 ("3층/7층", "저층/14층"). */
  floorText?: string | null;
  totalFloor?: number | null;
  buildingCoverageRatio?: number | null;
  households?: number | null;
  buildings?: number | null;
  stationWalkMin?: number | null;
  lat?: number | null;
  lng?: number | null;
  /** 건축물대장 표제부 동별 행. 없으면 개념도 막대를 그리지 않는다. */
  dongs?: DongInfo[];
  /**
   * 네이버지도 검색어. 예시 후보처럼 실제 단지가 아니면 null로 두어
   * 외부 쿼리를 만들지 않는다.
   */
  mapQuery?: string | null;
}

const BAND_LABEL: Record<FloorBand, string> = {
  low: "저층",
  mid: "중층",
  high: "고층",
};

/** 밴드 선택을 대표 층수로 바꾼다. 전체 층수를 모르면 밴드 기준 층을 쓴다. */
function representativeFloor(band: FloorBand, total: number | null): number {
  if (total !== null && total >= 6) {
    if (band === "low") return Math.max(1, Math.round(total / 6));
    if (band === "high") return Math.max(1, Math.round((total * 5) / 6));
    return Math.max(1, Math.round(total / 2));
  }
  return band === "low" ? 2 : band === "high" ? 12 : 6;
}

export function ViewPanel(props: ViewPanelProps) {
  const parsedFloor = useMemo(
    () => parseFloor(props.floorText),
    [props.floorText],
  );
  const totalFloor = props.totalFloor ?? parsedFloor.total;
  const initialOrientation = parseOrientation(props.orientationText);
  const [orientation, setOrientation] = useState<OrientationKey | null>(
    initialOrientation,
  );
  const [band, setBand] = useState<FloorBand | null>(
    parsedFloor.band ??
      (parsedFloor.floor !== null
        ? floorBand(parsedFloor.floor, totalFloor)
        : null),
  );
  // 처음 값 그대로면 실제 층수를, 밴드를 바꾸면 대표 층수로 판정한다.
  const [touchedBand, setTouchedBand] = useState(false);
  const floor =
    !touchedBand && parsedFloor.floor !== null
      ? parsedFloor.floor
      : band !== null
        ? representativeFloor(band, totalFloor)
        : null;

  const result = judgeViewSunNoise({
    orientation,
    floor,
    totalFloor,
    buildingCoverageRatio: props.buildingCoverageRatio ?? null,
    households: props.households ?? null,
    buildings: props.buildings ?? null,
    stationWalkMin: props.stationWalkMin ?? null,
    lat: props.lat ?? null,
    lng: props.lng ?? null,
  });

  return (
    <Fold
      title="조망·일조·소음"
      summary={result.rows.map((r) => `${r.label} ${r.chip}`).join(" · ")}
      defaultOpen
    >
      <p className="view-conclusion">{result.conclusion}</p>

      <div className="view-controls">
        <div>
          <p className="view-control-label" id="view-orientation-label">
            향{initialOrientation ? ` · 매물 표기 ${initialOrientation}` : " · 미확인"}
          </p>
          <div
            className="chip-row view-orientation-chips"
            role="group"
            aria-labelledby="view-orientation-label"
          >
            {ORIENTATION_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                className={orientation === key ? "chip on" : "chip"}
                aria-pressed={orientation === key}
                onClick={() => setOrientation(key)}
              >
                {key}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="view-control-label" id="view-floor-label">
            층
            {props.floorText
              ? ` · 매물 표기 ${props.floorText}`
              : totalFloor
                ? ` · 최고 ${totalFloor}층`
                : " · 미확인"}
          </p>
          <div
            className="segmented view-band"
            role="group"
            aria-labelledby="view-floor-label"
          >
            {(Object.keys(BAND_LABEL) as FloorBand[]).map((key) => (
              <button
                key={key}
                type="button"
                className={band === key ? "segmented-btn on" : "segmented-btn"}
                aria-pressed={band === key}
                onClick={() => {
                  setBand(key);
                  setTouchedBand(true);
                }}
              >
                {BAND_LABEL[key]}
              </button>
            ))}
          </div>
        </div>
      </div>

      <ViewDiagram
        orientation={orientation}
        band={band}
        dongs={props.dongs ?? []}
        buildings={props.buildings ?? null}
        lat={props.lat ?? null}
        lng={props.lng ?? null}
      />

      <ul className="view-rows">
        {result.rows.map((row) => (
          <li key={row.key} className="view-row">
            <span className="view-row-label">{row.label}</span>
            <span className={`view-chip tone-${row.tone}`}>{row.chip}</span>
            <span className="view-row-basis">{row.basis}</span>
          </li>
        ))}
      </ul>

      {props.mapQuery ? (
        <div className="chip-row" style={{ marginTop: 12 }}>
          <a
            className="chip-btn link-btn"
            target="_blank"
            rel="noreferrer"
            href={`https://m.map.naver.com/search2/search.naver?query=${encodeURIComponent(props.mapQuery)}`}
          >
            네이버지도에서 로드뷰·주변 건물 보기
          </a>
        </div>
      ) : null}
      <p className="section-note" style={{ marginTop: 12 }}>
        조망·소음은 층·역 거리 등 간접 근거로 본 판정이며, 앞동 간격과 주변
        건물 높이는 반영하지 못했습니다. 일조 시간은 태양 위치 계산 근사로,
        앞동 차폐를 반영하지 않습니다. 그림은 실제 배치가 아닌 개념도입니다.
        계약 전 현장에서 창 앞 간격과 소음을 확인하시기 바랍니다.
      </p>
    </Fold>
  );
}

/**
 * 동 배치·해 방향 개념도 (직접 그린 SVG).
 * - 왼쪽: 동별 층수 막대 (건축물대장 표제부 값이 있을 때만 실측 막대,
 *   없으면 막대 없이 안내만)
 * - 오른쪽: 방위 원 + 향 화살표 + 동지 해 경로(좌표 있을 때 계산,
 *   없으면 남쪽 호 개념 표시)
 */
function ViewDiagram({
  orientation,
  band,
  dongs,
  buildings,
  lat,
  lng,
}: {
  orientation: OrientationKey | null;
  band: FloorBand | null;
  dongs: DongInfo[];
  buildings: number | null;
  lat: number | null;
  lng: number | null;
}) {
  const shownDongs = dongs.filter((d) => d.floors !== null).slice(0, 12);
  const maxFloors = Math.max(1, ...shownDongs.map((d) => d.floors ?? 0));
  const facing = orientation ? ORIENTATION_AZIMUTH[orientation] : null;

  // 동지 해 경로 점 (9시·12시·15시). 좌표가 없으면 서울 위도 개념값 대신
  // 점을 찍지 않고 호만 그린다 — 없는 좌표로 계산한 척하지 않는다.
  const sunDots =
    lat !== null && lng !== null
      ? [9, 12, 15].map((hour) => {
          const sun = sunPosition(lat, lng, 355, hour);
          const r = 37 - Math.min(24, Math.max(0, sun.altitudeDeg) * 0.75);
          const rad = (sun.azimuthDeg * Math.PI) / 180;
          return {
            hour,
            x: 50 + r * Math.sin(rad),
            y: 50 - r * Math.cos(rad),
          };
        })
      : [];

  const arrow =
    facing !== null
      ? (() => {
          const rad = (facing * Math.PI) / 180;
          return {
            x: 50 + 40 * Math.sin(rad),
            y: 50 - 40 * Math.cos(rad),
          };
        })()
      : null;

  return (
    <div className="view-diagram">
      <figure className="view-figure">
        {shownDongs.length > 0 ? (
          <svg
            viewBox="0 0 100 72"
            role="img"
            aria-label={`동별 층수 막대 ${shownDongs.length}개동, 최고 ${maxFloors}층`}
            className="view-svg"
          >
            {shownDongs.map((dong, i) => {
              const w = 88 / shownDongs.length;
              const h = ((dong.floors ?? 0) / maxFloors) * 52;
              return (
                <g key={`${dong.name}-${i}`}>
                  <rect
                    x={6 + i * w + 1}
                    y={60 - h}
                    width={Math.max(3, w - 2)}
                    height={h}
                    rx="1.5"
                    className="view-dong-bar"
                  />
                  <text
                    x={6 + i * w + w / 2}
                    y={56 - h}
                    textAnchor="middle"
                    className="view-svg-text"
                  >
                    {dong.floors}
                  </text>
                </g>
              );
            })}
            <line x1="4" y1="60" x2="96" y2="60" className="view-ground" />
            <text x="50" y="70" textAnchor="middle" className="view-svg-caption">
              동별 층수 · 건축물대장 표제부
            </text>
          </svg>
        ) : (
          <p className="view-figure-empty">
            동별 층수 미확인
            {buildings ? ` · ${buildings}개동` : ""}
          </p>
        )}
      </figure>
      <figure className="view-figure">
        <svg
          viewBox="0 0 100 100"
          role="img"
          aria-label={
            orientation
              ? `${orientation} 창 방향과 동지 해 경로 개념도`
              : "방위 개념도, 향 미확인"
          }
          className="view-svg"
        >
          <circle cx="50" cy="50" r="42" className="view-compass" />
          {/* 남쪽 해 경로 호 (개념) */}
          <path
            d="M 16 68 A 42 42 0 0 0 84 68"
            className="view-sun-arc"
            fill="none"
          />
          {sunDots.map((dot) => (
            <g key={dot.hour}>
              <circle cx={dot.x} cy={dot.y} r="3.2" className="view-sun-dot" />
              <text
                x={dot.hour === 12 ? dot.x + 9 : dot.x}
                y={dot.hour === 12 ? dot.y + 2 : dot.y + 9}
                textAnchor="middle"
                className="view-svg-text"
              >
                {dot.hour}시
              </text>
            </g>
          ))}
          {arrow && (
            <g>
              <line
                x1="50"
                y1="50"
                x2={arrow.x}
                y2={arrow.y}
                className="view-facing-arrow"
              />
              <circle cx={arrow.x} cy={arrow.y} r="2.6" className="view-facing-dot" />
            </g>
          )}
          <rect x="44" y="44" width="12" height="12" rx="2" className="view-home" />
          <text x="50" y="14" textAnchor="middle" className="view-svg-text">북</text>
          <text x="50" y="94" textAnchor="middle" className="view-svg-text">남</text>
          <text x="86" y="53" textAnchor="middle" className="view-svg-text">동</text>
          <text x="14" y="53" textAnchor="middle" className="view-svg-text">서</text>
        </svg>
        <figcaption className="view-figure-caption">
          {orientation ? `${orientation} 창 방향` : "향 미확인"}
          {band ? ` · ${BAND_LABEL[band]}` : ""}
          {sunDots.length > 0 ? " · 점은 동지 해 위치 근사" : " · 호는 해 경로 개념"}
        </figcaption>
      </figure>
    </div>
  );
}
