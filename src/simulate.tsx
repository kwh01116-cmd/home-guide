import { useState } from "react";
import { Fold } from "./ui";
import {
  assumptionText,
  cashBreakdown,
  DEFAULT_CONDITIONS,
  diagnose,
  evaluateCandidate,
  formatMan,
  resolveConditions,
  type Conditions,
} from "./calc";

// 조건 시뮬레이터: 현금·소득·기존대출·목표가격을 움직여 매수 상한·필요현금·
// 부족액·저축 도달 기간을 본다. 계산은 calc.ts 단일 원천(diagnose +
// evaluateCandidate: 기존대출 종류별 환산 차감, 세금·중개 추정 포함)을 쓴다.
// 기본값은 공개용 예시값이다.

interface SliderFieldProps {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}

function SliderField({ label, hint, value, min, max, step, onChange }: SliderFieldProps) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Number.isFinite(v) ? v : min));
  return (
    <div className="field">
      <label className="field-label">
        {label}
        {hint && <span className="field-hint">{hint}</span>}
      </label>
      <div className="field-input">
        <input
          type="number"
          inputMode="numeric"
          aria-label={`${label} (만원)`}
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(e) => onChange(clamp(Number(e.target.value)))}
          style={{ fontSize: 18 }}
        />
        <span className="field-eok">{formatMan(value)}</span>
      </div>
      <input
        type="range"
        aria-label={`${label} 슬라이더`}
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ width: "100%", minHeight: 44, accentColor: "var(--blue)" }}
      />
    </div>
  );
}

export interface SimulatorApplyPatch {
  cashMan: number;
  incomeMan: number;
  existingDebtMan: number;
  monthlySavingMan: number;
}

export function Simulator({
  conditions: initialConditions,
  onApply,
}: {
  /** 현재 내 정보에서 시작한다. 없으면 예시값. */
  conditions?: Conditions;
  onApply?: (patch: SimulatorApplyPatch) => void;
} = {}) {
  const start = initialConditions
    ? resolveConditions(initialConditions)
    : DEFAULT_CONDITIONS;
  const [cashMan, setCashMan] = useState(start.cashMan);
  const [incomeMan, setIncomeMan] = useState(start.incomeMan);
  const [debtMan, setDebtMan] = useState(start.existingDebtMan);
  const [targetMan, setTargetMan] = useState(50_000); // 예시 목표가격 5억
  const [monthlyMan, setMonthlyMan] = useState(start.monthlySavingMan);
  const [applied, setApplied] = useState(false);
  const markDirty = <T,>(setter: (v: T) => void) => (v: T) => {
    setApplied(false);
    setter(v);
  };

  const conditions: Conditions = {
    ...start,
    cashMan,
    incomeMan,
    existingDebtMan: debtMan,
    monthlySavingMan: monthlyMan,
  };
  const diagnosis = diagnose(conditions);
  const ceiling = diagnosis.ceilingMan;
  const ceilingNoDebt = diagnose({ ...conditions, existingDebtMan: 0 }).ceilingMan;
  const ev = evaluateCandidate(targetMan, conditions);
  const loan = ev.loanMan;
  const required = ev.requiredCashMan;
  const shortfall = ev.shortfallMan;
  const months =
    shortfall === 0 ? 0 : monthlyMan > 0 ? Math.ceil(shortfall / monthlyMan) : null;
  const bottleneck = `병목: ${diagnosis.bottleneckLabel} — ${diagnosis.explanation}`;

  return (
    <section aria-label="조건 시뮬레이터">
      <p className="section-note">{initialConditions ? "내 정보에서 시작" : "예시값으로 시작"}</p>

      {/* 결론 먼저: 상한 + 병목 1줄 + 숫자 3열. 입력은 아래. */}
      <div className="card" aria-label="시뮬레이션 결과">
        <p className="hero-label">매수 상한</p>
        <p className="hero-big small">{formatMan(ceiling)}</p>
        <p className="hero-bottleneck">{bottleneck}</p>
        {debtMan > 0 && (
          <p className="card-meta" style={{ marginTop: 8 }}>
            기존대출 없으면 상한 {formatMan(ceilingNoDebt)} — {diagnosis.debtDeduction.note}
          </p>
        )}

        <div className="stat-3col">
          <div>
            <p className="stat-label">필요현금</p>
            <p className="stat-num">{formatMan(required)}</p>
            <p className="stat-note">
              대출 {formatMan(loan)} · 세금·중개 포함
              {ev.requiredCashRangeMan.highMan > required
                ? ` · 구간 상단 ${formatMan(ev.requiredCashRangeMan.highMan)}`
                : ""}
            </p>
          </div>
          <div>
            <p className="stat-label">부족액</p>
            <p className={`stat-num${shortfall > 0 ? " warn" : ""}`}>
              {shortfall > 0 ? formatMan(shortfall) : "없음"}
            </p>
            {shortfall === 0 && (
              <p className="stat-note">
                {ev.affordable
                  ? "목표가 매수 가능"
                  : "경계 · 구간 상단 확인 필요"}
              </p>
            )}
          </div>
          <div>
            <p className="stat-label">저축도달</p>
            <p className="stat-num">
              {months === null ? "계산 불가" : months === 0 ? "지금" : `${months}개월`}
            </p>
            {months === null && <p className="stat-note">월저축 입력 필요</p>}
          </div>
        </div>

      </div>

      <div style={{ marginTop: 12 }}>
        <Fold title="계산 전제" summary="지역 · LTV · 방공제">
          <p className="card-meta">{assumptionText(conditions)}</p>
        </Fold>
      </div>

      <div className="card" style={{ marginTop: 12 }}>
        <SliderField
          label="보유 현금"
          hint={
            cashBreakdown(conditions).totalMan > cashMan
              ? `반환·매도 포함분까지 합산 ${cashBreakdown(conditions).totalMan.toLocaleString()}만원 기준`
              : undefined
          }
          value={cashMan}
          min={0}
          max={30_000}
          step={100}
          onChange={markDirty(setCashMan)}
        />
        <SliderField
          label="본인 연소득"
          value={incomeMan}
          min={0}
          max={15_000}
          step={100}
          onChange={markDirty(setIncomeMan)}
        />
        <SliderField
          label="기존대출"
          hint="종류는 내 정보에서 선택"
          value={debtMan}
          min={0}
          max={10_000}
          step={100}
          onChange={markDirty(setDebtMan)}
        />
        <SliderField
          label="목표가격"
          value={targetMan}
          min={10_000}
          max={150_000}
          step={1_000}
          onChange={setTargetMan}
        />
        <SliderField
          label="월저축"
          value={monthlyMan}
          min={0}
          max={500}
          step={10}
          onChange={markDirty(setMonthlyMan)}
        />
        {onApply && (
          <>
            <button
              type="button"
              className="btn primary"
              style={{ width: "100%", marginTop: 8 }}
              onClick={() => {
                onApply({
                  cashMan,
                  incomeMan,
                  existingDebtMan: debtMan,
                  monthlySavingMan: monthlyMan,
                });
                setApplied(true);
              }}
            >
              {applied ? "내 정보에 적용됨" : "이 값을 내 정보에 적용"}
            </button>
            {applied && (
              <p className="section-note" role="status">
                현금·본인 연소득·기존대출·월저축을 내 정보에 반영했습니다. 목표가격은
                시뮬레이션용이라 적용하지 않습니다.
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
