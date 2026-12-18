// 후보 카드 메타 스펙 행 (목업 B안, Kim 선택 2026-12-18).
// "노원구 중계동 · 전용 49.89㎡ · 1991년" 나열이 줄바꿈으로 깨지던 것을
// 라벨 고정 + 값 정렬 행으로 바꾼다. 폰트는 목업(값 14.5px)보다 한 단계
// 작게(styles.css .spec-*) — 숫자 3열(19px)과 위계가 겹치지 않게.
// 칩은 분류(주거 유형)에만, 지도 링크는 위치 행 끝에 둔다.
import type { ReactNode } from "react";

import { buildElapsedText, pyeongText } from "./specMeta";

export interface SpecRow {
  label: string;
  value: ReactNode;
  /** 값 옆 보조 표기(평 환산 등) */
  sub?: ReactNode;
  /** 행 오른쪽 끝 표기(경과 연수·핀 정확도·지도 링크 등) */
  tail?: ReactNode;
  /** 값 앵커 속성(상세 전용면적 착지 data-input-field 등) */
  valueAnchor?: { "data-input-field": string; tabIndex: -1 };
}

/**
 * 라벨-값 스펙 행 목록. 버튼 안(후보 카드)에서도 쓸 수 있게 span만 쓴다.
 * 행마다 점선 구분, 마지막 행은 선 없음.
 */
export function SpecRows({
  rows,
  className,
}: {
  rows: SpecRow[];
  className?: string;
}) {
  return (
    <span className={`spec-rows${className ? ` ${className}` : ""}`}>
      {rows.map((row) => (
        <span className="spec-row" key={row.label}>
          <span className="spec-label">{row.label}</span>
          <span className="spec-value" {...row.valueAnchor}>
            {row.value}
            {row.sub ? <small className="spec-sub"> {row.sub}</small> : null}
          </span>
          {row.tail ? <span className="spec-tail">{row.tail}</span> : null}
        </span>
      ))}
    </span>
  );
}

/**
 * 단지 메타 3행: 위치 / 전용(㎡+평) / 준공(연도+경과 연수).
 * 값이 없어도 행은 유지해 카드끼리 라벨 위치가 어긋나지 않게 한다.
 * pinNote(동 중심 대략 핀 등)는 준공 행 끝에, 지도 링크는 위치 행 끝에 둔다.
 */
export function ComplexSpecRows({
  location,
  areaSqm,
  buildYear,
  pinNote,
  mapAction,
  locationStatus,
  areaAnchor,
  className,
}: {
  location: string;
  areaSqm: number;
  buildYear: number | null | undefined;
  /** 핀 정확도 표기. 없으면 생략 */
  pinNote?: string | null;
  /** 위치 행 끝 지도 링크. 없으면 locationStatus를 대신 보여준다 */
  mapAction?: { label: string; onClick: () => void } | null;
  locationStatus?: string | null;
  areaAnchor?: SpecRow["valueAnchor"];
  className?: string;
}) {
  const elapsed = buildElapsedText(buildYear);
  const buildTail = [elapsed, pinNote].filter(Boolean).join(" · ");
  return (
    <SpecRows
      className={className}
      rows={[
        {
          label: "위치",
          value: location || <span className="spec-missing">미입력</span>,
          tail: mapAction ? (
            <button
              type="button"
              className="spec-map-link"
              onClick={(e) => {
                e.stopPropagation();
                mapAction.onClick();
              }}
            >
              {mapAction.label}
            </button>
          ) : locationStatus ? (
            locationStatus
          ) : undefined,
        },
        {
          label: "전용",
          value:
            areaSqm > 0 ? (
              `${areaSqm}㎡`
            ) : (
              <span className="spec-missing">미입력</span>
            ),
          sub: pyeongText(areaSqm) ?? undefined,
          valueAnchor: areaAnchor,
        },
        {
          label: "준공",
          value: buildYear ? (
            `${buildYear}년`
          ) : (
            <span className="spec-missing">미입력</span>
          ),
          tail: buildTail || undefined,
        },
      ]}
    />
  );
}
