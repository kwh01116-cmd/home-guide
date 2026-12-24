// 검색 조건 편집: 지역/예산/방/역도보/언덕 값을 직접 고친다.
// 집 찾기 필터와 후보 추가의 "조건으로 찾기"가 같은 상태를 공유한다.

import { useState } from "react";
import { formatMan } from "./calc";
import { AVOID_CHIPS, type SearchPrefs } from "./find";
import {
  entriesForSido,
  premiseForSelection,
  SIDO_GROUPS,
  SIDO_LABEL,
} from "./regions";
import { AmountField } from "./amountField";
import { budgetRangeDomain } from "./budgetRange";
import { BudgetRangeSlider } from "./budgetRangeSlider";
import { MAX_MONEY_MAN, MAX_MONEY_MESSAGE } from "./inputFx";
import {
  HOUSING_TYPE_LABELS,
  SELECTABLE_HOUSING_TYPES,
  type HousingType,
} from "./housingType";

export interface SearchPrefsEditorProps {
  prefs: SearchPrefs;
  onChange: (next: SearchPrefs) => void;
  /** 매수 상한(만원). 찾기 예산과 연동 표시·경고에 쓴다. */
  ceilingMan?: number;
  /** 첫 진입 게이트용: 지역만 고르게 하고 나머지 조건·출처 줄글은 숨긴다. */
  regionOnly?: boolean;
}

export function SearchPrefsEditor({ prefs, onChange, ceilingMan, regionOnly }: SearchPrefsEditorProps) {
  const toggleIn = (list: string[], v: string) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
  const [districtQuery, setDistrictQuery] = useState("");
  const sidoEntries = entriesForSido(prefs.sido ?? "seoul");
  const visibleEntries = districtQuery.trim()
    ? sidoEntries.filter(
        (e) =>
          e.name.includes(districtQuery.trim()) ||
          prefs.districts.includes(e.name),
      )
    : sidoEntries;
  const budgetOverCeiling =
    ceilingMan !== undefined && prefs.budgetMan > 0 && prefs.budgetMan > ceilingMan;
  const budgetDomain = budgetRangeDomain(ceilingMan);
  const budgetMinMan = prefs.budgetMinMan ?? 0;
  const budgetRangeText =
    budgetMinMan > 0 && prefs.budgetMan > 0
      ? `찾기 예산 ${formatMan(budgetMinMan)} ~ ${formatMan(prefs.budgetMan)}`
      : budgetMinMan > 0
        ? `찾기 예산 ${formatMan(budgetMinMan)} 이상`
        : prefs.budgetMan > 0
          ? `찾기 예산 ${formatMan(prefs.budgetMan)} 이하`
          : "찾기 예산 무관";

  return (
    <div>
      <p className="section-note" style={{ marginTop: 0 }}>
        지역 (시도 먼저 · 시군구 여러 개 가능 · 안 고르면 전역)
      </p>
      {SIDO_GROUPS.map((group) => (
        <div key={group.label}>
          <p className="section-note" style={{ margin: "0 0 8px" }}>{group.label}</p>
          <div className="chip-row" role="group" aria-label={`시도 ${group.label}`} style={{ marginBottom: 12 }}>
            {group.sidos.map((sido) => (
              <button
                key={sido}
                type="button"
                className={(prefs.sido ?? "seoul") === sido ? "chip on" : "chip"}
                aria-pressed={(prefs.sido ?? "seoul") === sido}
                onClick={() => {
                  if ((prefs.sido ?? "seoul") !== sido) {
                    setDistrictQuery("");
                    onChange({ ...prefs, sido, districts: [] });
                  }
                }}
              >
                {SIDO_LABEL[sido]}
              </button>
            ))}
          </div>
        </div>
      ))}
      {sidoEntries.length > 12 && (
        <div className="find-grid">
          <label className="find-field">
            <span>시군구 검색</span>
            <span className="field-input">
              <input
                type="search"
                value={districtQuery}
                placeholder="예: 해운대, 분당, 목포"
                aria-label="시군구 검색"
                onChange={(e) => setDistrictQuery(e.target.value)}
              />
            </span>
          </label>
        </div>
      )}
      <div className="chip-scroll-wrap">
      <div className="chip-row chip-scroll" aria-label="지역">
        <button
          type="button"
          className={prefs.districts.length === 0 ? "chip on" : "chip"}
          aria-pressed={prefs.districts.length === 0}
          onClick={() => onChange({ ...prefs, districts: [] })}
        >
          {SIDO_LABEL[prefs.sido ?? "seoul"]} 전역
        </button>
        {visibleEntries.map((entry) => {
          const d = entry.name;
          return (
          <button
            key={d}
            type="button"
            className={prefs.districts.includes(d) ? "chip on" : "chip"}
            aria-pressed={prefs.districts.includes(d)}
            onClick={() => onChange({ ...prefs, districts: toggleIn(prefs.districts, d) })}
          >
            {d}
            {entry.regulated ? " · 규제" : ""}
          </button>
          );
        })}
      </div>
      </div>
      <p className="chip-scroll-hint">옆으로 밀어 더 보기 →</p>
      <p className="section-note" role="status">
        {premiseForSelection(prefs.sido ?? "seoul", prefs.districts).label} 전제:{" "}
        {premiseForSelection(prefs.sido ?? "seoul", prefs.districts).note}
      </p>
      {regionOnly ? null : (
      <>
      <p className="section-note" style={{ marginTop: 0 }}>
        찾기 예산
        {budgetDomain
          ? " · 양쪽 손잡이를 끌어 범위를 정해요. 구간 밖 금액은 직접 입력해요."
          : " · 직접 입력해요. 비우면 무관이에요."}
      </p>
      {budgetDomain && (
        <BudgetRangeSlider
          domain={budgetDomain}
          values={{ budgetMinMan, budgetMan: prefs.budgetMan }}
          onCommit={(next) => onChange({ ...prefs, ...next })}
        />
      )}
      <div className="find-grid">
        <AmountField
          variant="fixed"
          label="하한 직접 입력"
          unit="만원"
          value={budgetMinMan > 0 ? budgetMinMan : undefined}
          emptyValue={0}
          max={MAX_MONEY_MAN}
          maxMessage={MAX_MONEY_MESSAGE}
          integerMessage="만원 단위 정수만 입력할 수 있어요."
          placeholder="비우면 하한 없음"
          ariaLabel="찾기 예산 하한 직접 입력 만원"
          onChange={(value) =>
            onChange({
              ...prefs,
              budgetMinMan:
                value && prefs.budgetMan > 0 && value > prefs.budgetMan
                  ? prefs.budgetMan
                  : (value ?? 0),
            })
          }
          className="find-field"
        />
        <AmountField
          variant="fixed"
          label="상한 직접 입력"
          unit="만원"
          value={prefs.budgetMan > 0 ? prefs.budgetMan : undefined}
          emptyValue={0}
          max={MAX_MONEY_MAN}
          maxMessage={MAX_MONEY_MESSAGE}
          integerMessage="만원 단위 정수만 입력할 수 있어요."
          placeholder="비우면 무관"
          ariaLabel="찾기 예산 상한 직접 입력 만원"
          onChange={(value) =>
            onChange({
              ...prefs,
              budgetMan: value ?? 0,
              budgetMinMan:
                value && budgetMinMan > value ? value : budgetMinMan,
            })
          }
          className="find-field"
        />
      </div>
      {(budgetMinMan > 0 || prefs.budgetMan > 0) && (
        <div className="chip-row" role="group" aria-label="찾기 예산 초기화">
          <button
            type="button"
            className="chip"
            onClick={() =>
              onChange({ ...prefs, budgetMinMan: 0, budgetMan: 0 })
            }
          >
            예산 무관으로
          </button>
        </div>
      )}
      {ceilingMan !== undefined && (
        <p className="section-note" role={budgetOverCeiling ? "alert" : undefined}>
          {`${budgetRangeText} · 앱 계산 기준 상한 ${formatMan(ceilingMan)}`}
          {budgetOverCeiling
            ? ` — 예산이 상한보다 ${formatMan(prefs.budgetMan - ceilingMan)} 높습니다. 조건을 충족해도 지금 현금으로는 못 살 수 있습니다.`
            : prefs.budgetMan > 0
              ? " — 예산 상한 안."
              : ""}
        </p>
      )}
      <div className="chip-row" aria-label="방 개수">
        {[0, 1, 2, 3, 4].map((r) => (
          <button
            key={r}
            type="button"
            className={prefs.rooms === r ? "chip on" : "chip"}
            aria-pressed={prefs.rooms === r}
            onClick={() => onChange({ ...prefs, rooms: r })}
          >
            {r === 0 ? "방 무관" : `방 ${r}${r === 4 ? "+" : ""}`}
          </button>
        ))}
      </div>
      <div className="chip-row" aria-label="역 도보">
        {[5, 10, 15, 0].map((w) => (
          <button
            key={w}
            type="button"
            className={prefs.walkMin === w ? "chip on" : "chip"}
            aria-pressed={prefs.walkMin === w}
            onClick={() => onChange({ ...prefs, walkMin: w })}
          >
            {w === 0 ? "도보 무관" : `역 ${w}분`}
          </button>
        ))}
      </div>
      <p className="section-note" style={{ marginTop: 0 }}>
        주거 유형 (비우면 전체 · 유형 미확인 단지는 숨기지 않음)
      </p>
      <div className="chip-row" aria-label="주거 유형">
        <button
          type="button"
          className={prefs.housingTypes.length === 0 ? "chip on" : "chip"}
          aria-pressed={prefs.housingTypes.length === 0}
          onClick={() => onChange({ ...prefs, housingTypes: [] })}
        >
          전체
        </button>
        {SELECTABLE_HOUSING_TYPES.map((t: HousingType) => (
          <button
            key={t}
            type="button"
            className={prefs.housingTypes.includes(t) ? "chip on" : "chip"}
            aria-pressed={prefs.housingTypes.includes(t)}
            onClick={() =>
              onChange({
                ...prefs,
                housingTypes: prefs.housingTypes.includes(t)
                  ? prefs.housingTypes.filter((x) => x !== t)
                  : [...prefs.housingTypes, t],
              })
            }
          >
            {HOUSING_TYPE_LABELS[t]}
          </button>
        ))}
      </div>
      <div className="chip-row" aria-label="피할 조건">
        {AVOID_CHIPS.map((a) => (
          <button
            key={a}
            type="button"
            className={prefs.avoids.includes(a) ? "chip on" : "chip"}
            aria-pressed={prefs.avoids.includes(a)}
            onClick={() => onChange({ ...prefs, avoids: toggleIn(prefs.avoids, a) })}
          >
            {a} 제외
          </button>
        ))}
      </div>
      </>
      )}
    </div>
  );
}
