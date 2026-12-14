import { useState } from "react";
import {
  ceilingMan,
  DEFAULT_CONDITIONS,
  dsrCapMan,
  formatMan,
  loanFor,
  LTV,
  requiredCashMan,
  shortfallMan,
} from "./calc";

// 조건 시뮬레이터: 현금·소득·기존대출·목표가격을 움직여 매수 상한·필요현금·
// 부족액·저축 도달 기간을 본다. 계산은 calc.ts(LTV 70%, DSR 상한 소득 비례).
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

export function Simulator() {
  const [cashMan, setCashMan] = useState(DEFAULT_CONDITIONS.cashMan);
  const [incomeMan, setIncomeMan] = useState(DEFAULT_CONDITIONS.incomeMan);
  const [debtMan, setDebtMan] = useState(DEFAULT_CONDITIONS.existingDebtMan);
  const [targetMan, setTargetMan] = useState(50_000); // 예시 목표가격 5억
  const [monthlyMan, setMonthlyMan] = useState(200); // 예시 월 저축 200만원

  const cap = dsrCapMan(incomeMan);
  // 보수적 가정: 기존대출 전액이 DSR 대출상한을 잠식한다고 본다.
  // 실제 잠식 폭은 기존대출 금리·만기에 따라 달라지므로 결과는 하한 쪽 추정치다.
  const effectiveCap = Math.max(0, cap - debtMan);
  const ceiling = ceilingMan(cashMan, effectiveCap);
  const ceilingNoDebt = ceilingMan(cashMan, cap);
  const loan = loanFor(targetMan, effectiveCap);
  const required = requiredCashMan(targetMan, effectiveCap);
  const shortfall = shortfallMan(targetMan, cashMan, effectiveCap);
  const months =
    shortfall === 0 ? 0 : monthlyMan > 0 ? Math.ceil(shortfall / monthlyMan) : null;

  const ltvLoanRoom = Math.round((cashMan / (1 - LTV)) * LTV);
  const bottleneck =
    cashMan === 0
      ? "병목: 현금 0 — 대출만으로 상한 없음"
      : ltvLoanRoom <= effectiveCap
        ? "병목: 자기자본(LTV) — 현금 늘면 상한도 증가"
        : "병목: 소득 대출상한(DSR) — 현금 늘어도 대출 상한 고정";

  return (
    <section aria-label="조건 시뮬레이터">
      <p className="section-note">예시값 · LTV 70%·DSR 상한 · 세금·수수료 제외</p>

      {/* 결론 먼저: 상한 + 병목 1줄 + 숫자 3열. 입력은 아래. */}
      <div className="card" aria-label="시뮬레이션 결과">
        <p className="hero-label">매수 상한</p>
        <p className="hero-big small">{formatMan(ceiling)}</p>
        <p className="hero-bottleneck">{bottleneck}</p>
        {debtMan > 0 && (
          <p className="card-meta" style={{ marginTop: 8 }}>
            기존대출 없으면 상한 {formatMan(ceilingNoDebt)} — 실제 잠식은 금리·만기 따라 다름
          </p>
        )}

        <div className="stat-3col">
          <div>
            <p className="stat-label">필요현금</p>
            <p className="stat-num">{formatMan(required)}</p>
            <p className="stat-note">대출 {formatMan(loan)} 가정</p>
          </div>
          <div>
            <p className="stat-label">부족액</p>
            <p className={`stat-num${shortfall > 0 ? " warn" : ""}`}>
              {shortfall > 0 ? formatMan(shortfall) : "없음"}
            </p>
            {shortfall === 0 && <p className="stat-note">목표가 매수 가능</p>}
          </div>
          <div>
            <p className="stat-label">저축도달</p>
            <p className="stat-num">
              {months === null ? "계산 불가" : months === 0 ? "지금" : `${months}개월`}
            </p>
            {months === null && <p className="stat-note">월저축 입력 필요</p>}
          </div>
        </div>

        <p className="card-meta">
          {effectiveCap !== loan && <>DSR 상한 {formatMan(effectiveCap)} · </>}
          부대비용(취득세·중개보수·이사비) 별도
        </p>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <p className="stat-label" style={{ marginBottom: 4 }}>
          값 바꾸기
        </p>
        <SliderField
          label="현금"
          value={cashMan}
          min={0}
          max={30_000}
          step={100}
          onChange={setCashMan}
        />
        <SliderField
          label="연소득"
          value={incomeMan}
          min={0}
          max={15_000}
          step={100}
          onChange={setIncomeMan}
        />
        <SliderField
          label="기존대출"
          hint="상한 전액 잠식 가정 (보수적)"
          value={debtMan}
          min={0}
          max={10_000}
          step={100}
          onChange={setDebtMan}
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
          onChange={setMonthlyMan}
        />
      </div>
    </section>
  );
}
