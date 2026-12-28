// 상황적합 판정 표시 부품: 5축 목록, 직장·시기 입력, 지역 비교 표.
// 판정 계산은 fit.ts, 여기는 표시와 입력만 한다.

import { useEffect, useMemo, useState } from "react";
import {
  searchStations,
  type FitAxis,
  type FitInput,
  type RegionCompare,
  type WorkStation,
} from "./fit";
import { stationDisplayName, type StationTuple } from "./transport";
import { WhyCardChips } from "./reasonChips";
import { StatusChip } from "./listUi";

let stationsPromise: Promise<StationTuple[]> | null = null;

/** 역 데이터(약 61KB)는 필요할 때만 늦게 불러온다. */
export function useStations(enabled: boolean): StationTuple[] | undefined {
  const [stations, setStations] = useState<StationTuple[] | undefined>(undefined);
  useEffect(() => {
    if (!enabled || stations) return;
    let cancelled = false;
    if (!stationsPromise) {
      stationsPromise = import("./stations-data.json").then(
        (mod) => (mod.default as unknown as { stations: StationTuple[] }).stations,
      );
    }
    stationsPromise
      .then((data) => {
        if (!cancelled) setStations(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [enabled, stations]);
  return stations;
}

const MARK_CHIP = {
  ok: { tone: "ok", label: "통과" },
  no: { tone: "bad", label: "막힘" },
  q: { tone: "warn", label: "확인 필요" },
} as const;

export function AxesList({
  axes,
  onAction,
  backLabel = "홈으로",
}: {
  axes: FitAxis[];
  /** "?" 축 입력 유도 칩을 눌렀을 때 */
  onAction?: (axis: FitAxis) => void;
  /** 왜? 카드 시트 뒤로가기 문구 */
  backLabel?: string;
}) {
  return (
    <ul className="fit-axes">
      {axes.map((axis) => (
        <li key={axis.id}>
          <span className="fit-axis-name">{axis.name}</span>
          <span className="fit-axis-main">
            <span className="fit-axis-line">{axis.line}</span>
            {axis.actionLabel && onAction && (
              <button
                type="button"
                className="fit-action-chip"
                onClick={() => onAction(axis)}
              >
                {axis.actionLabel}
              </button>
            )}
            {axis.whyCard && (
              <WhyCardChips cards={[axis.whyCard]} backLabel={backLabel} path="all" />
            )}
          </span>
          <StatusChip tone={MARK_CHIP[axis.mark].tone}>
            {MARK_CHIP[axis.mark].label}
          </StatusChip>
        </li>
      ))}
    </ul>
  );
}

function WorkStationPicker({
  label,
  field,
  value,
  stations,
  onChange,
}: {
  label: string;
  /** 입력칸 주소 앵커 이름(ontology/inputs.ts 필드명) */
  field: string;
  value?: WorkStation;
  stations?: StationTuple[];
  onChange: (next: WorkStation | undefined) => void;
}) {
  const [query, setQuery] = useState("");
  const hits = useMemo(
    () => (stations && query.trim() ? searchStations(stations, query) : []),
    [stations, query],
  );
  return (
    <div className="field" data-input-field={field}>
      <span className="field-label">
        {label}
        <span className="field-hint">가장 가까운 역 이름으로 조회</span>
      </span>
      {value ? (
        <div className="chip-row" style={{ marginBottom: 0 }}>
          <span className="chip on">
            {stationDisplayName(value.name)}
            {value.lines.length ? ` · ${value.lines.join("·")}` : ""}
          </span>
          <button type="button" className="chip" onClick={() => onChange(undefined)}>
            지우기
          </button>
        </div>
      ) : (
        <>
          <span className="field-input">
            <input
              type="search"
              value={query}
              placeholder={stations ? "예: 강남" : "역 데이터를 불러오는 중…"}
              aria-label={`${label} 검색`}
              onChange={(e) => setQuery(e.target.value)}
            />
          </span>
          {query.trim() && (
            <div className="chip-row" role="group" aria-label={`${label} 검색 결과`}>
              {hits.length === 0 ? (
                <span className="field-hint">검색 결과 없음. 이름을 줄여 다시 조회할 수 있어요.</span>
              ) : (
                hits.map((hit) => (
                  <button
                    key={`${hit.name}-${hit.lat}-${hit.lng}`}
                    type="button"
                    className="chip"
                    onClick={() => {
                      onChange(hit);
                      setQuery("");
                    }}
                  >
                    {stationDisplayName(hit.name)} · {hit.lines.join("·")}
                  </button>
                ))
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** 내 조건 자격 카드 안에 들어가는 두 직장·시기 입력. 바로 저장된다. */
export function FitInputsEditor({
  value,
  stations,
  onChange,
}: {
  value: FitInput;
  stations?: StationTuple[];
  onChange: (next: FitInput) => void;
}) {
  const set = (patch: Partial<FitInput>) => onChange({ ...value, ...patch });
  return (
    <>
      <p className="field-label" style={{ marginTop: 0 }}>
        두 직장 · 시기
        <span className="field-hint">
          입력하면 가이드·후보·지도에서 두 출퇴근과 시기를 판정해요. 바로 저장돼요
        </span>
      </p>
      <WorkStationPicker
        label="내 직장역"
        field="workMine"
        value={value.workMine}
        stations={stations}
        onChange={(workMine) => set({ workMine })}
      />
      <WorkStationPicker
        label="배우자 직장역"
        field="workSpouse"
        value={value.workSpouse}
        stations={stations}
        onChange={(workSpouse) => set({ workSpouse })}
      />
      <p className="field-label" style={{ marginTop: 12 }}>
        혼인신고
        <span className="field-hint">신고 순서가 신혼 자격을 바꿔요</span>
      </p>
      <div className="chip-row" role="group" aria-label="혼인신고 여부" data-input-field="marriageRegistered">
        {(
          [
            { label: "미입력", value: undefined },
            { label: "신고 완료", value: true },
            { label: "아직 전", value: false },
          ] as const
        ).map((opt) => (
          <button
            key={opt.label}
            type="button"
            className={value.marriageRegistered === opt.value ? "chip on" : "chip"}
            aria-pressed={value.marriageRegistered === opt.value}
            onClick={() => set({ marriageRegistered: opt.value })}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <label className="field" data-input-field="jeonseExpiry">
        <span className="field-label">
          전세 만기
          <span className="field-hint">전세 거주 중이면 만기 달 입력</span>
        </span>
        <span className="field-input">
          <input
            type="month"
            lang="ko"
            value={value.jeonseExpiry ?? ""}
            aria-label="전세 만기 달"
            onChange={(e) =>
              set({ jeonseExpiry: e.target.value || undefined })
            }
          />
        </span>
      </label>
      <p className="field-label" style={{ marginTop: 12 }}>
        출산 계획
        <span className="field-hint">신생아 특례·특공 자격이 달라져요</span>
      </p>
      <div className="chip-row" role="group" aria-label="출산 계획" style={{ marginBottom: 0 }} data-input-field="childbirthPlan">
        {(
          [
            { label: "미입력", value: undefined },
            { label: "가까운 시일", value: "soon" },
            { label: "나중에", value: "later" },
            { label: "없음", value: "none" },
          ] as const
        ).map((opt) => (
          <button
            key={opt.label}
            type="button"
            className={value.childbirthPlan === opt.value ? "chip on" : "chip"}
            aria-pressed={value.childbirthPlan === opt.value}
            onClick={() => set({ childbirthPlan: opt.value })}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </>
  );
}

export function RegionCompareView({ compare }: { compare: RegionCompare }) {
  return (
    <div>
      <div className="fit-cmp-head">
        <span />
        {compare.columns.map((col) => (
          <p key={col.label} className="fit-cmp-opt">
            {col.label}
            <small>{col.sub}</small>
          </p>
        ))}
      </div>
      {compare.rows.map((row) => (
        <div key={row.label} className="fit-cmp-row">
          <span className="fit-cmp-label">{row.label}</span>
          <p className="fit-cmp-cell">{row.cells[0]}</p>
          <p className="fit-cmp-cell">{row.cells[1]}</p>
        </div>
      ))}
      <p className="section-note" style={{ margin: "12px 0 0" }}>
        직선거리 기준이에요. 실제 소요시간은 노선·환승·배차로 달라져 단정하지 않아요.
      </p>
      <p className="fit-cmp-conclusion">{compare.conclusion}</p>
    </div>
  );
}
