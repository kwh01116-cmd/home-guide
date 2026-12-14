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
  hint: string;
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
        <span className="field-hint">{hint}</span>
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
        <span className="field-unit">만원</span>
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
      ? "현금이 0이라 대출만으로는 매수 상한이 잡히지 않아요."
      : ltvLoanRoom <= effectiveCap
        ? "병목은 자기자본(LTV)이에요. 현금이 늘면 상한이 같이 늘어요."
        : "병목은 소득 기준 대출상한(DSR)이에요. 현금을 더 모아도 대출이 상한에 걸려요.";

  return (
    <section aria-label="조건 시뮬레이터">
      <h2 className="section-title">조건 시뮬레이터</h2>
      <p className="section-note">
        아래 값은 예시값이에요. 본인 값으로 바꿔보세요. LTV 70%·DSR 상한(소득
        비례) 기준이며 세금·수수료는 빠져 있어요.
      </p>

      <div className="card">
        <SliderField
          label="보유 현금"
          hint="계약금·중도금·잔금에 쓸 수 있는 돈"
          value={cashMan}
          min={0}
          max={30_000}
          step={100}
          onChange={setCashMan}
        />
        <SliderField
          label="연소득"
          hint="DSR 대출상한 산정 기준"
          value={incomeMan}
          min={0}
          max={15_000}
          step={100}
          onChange={setIncomeMan}
        />
        <SliderField
          label="기존 대출"
          hint="전액이 대출상한을 잠식한다고 가정한 보수적 계산"
          value={debtMan}
          min={0}
          max={10_000}
          step={100}
          onChange={setDebtMan}
        />
        <SliderField
          label="목표 가격"
          hint="사고 싶은 집 가격 (예시)"
          value={targetMan}
          min={10_000}
          max={150_000}
          step={1_000}
          onChange={setTargetMan}
        />
        <SliderField
          label="월 저축"
          hint="부족액을 모으는 속도"
          value={monthlyMan}
          min={0}
          max={500}
          step={10}
          onChange={setMonthlyMan}
        />
      </div>

      <div className="card" style={{ marginTop: 14 }} aria-label="시뮬레이션 결과">
        <p className="hero-label">매수 상한</p>
        <p className="hero-big small">{formatMan(ceiling)}</p>
        <p className="hero-bottleneck">{bottleneck}</p>
        {debtMan > 0 && (
          <p className="card-meta" style={{ marginTop: 8 }}>
            기존대출이 없다고 보면 상한은 {formatMan(ceilingNoDebt)}이에요. 실제
            잠식 폭은 기존대출 금리·만기에 따라 달라져요.
          </p>
        )}

        <div className="stat-3col">
          <div>
            <p className="stat-label">목표가 필요현금</p>
            <p className="stat-num">{formatMan(required)}</p>
            <p className="stat-note">대출 {formatMan(loan)} 가정</p>
          </div>
          <div>
            <p className="stat-label">부족액</p>
            <p className={`stat-num${shortfall > 0 ? " warn" : ""}`}>
              {shortfall > 0 ? formatMan(shortfall) : "없음"}
            </p>
            <p className="stat-note">
              {shortfall > 0 ? "현금 기준" : "목표가 매수 가능 구간"}
            </p>
          </div>
          <div>
            <p className="stat-label">저축 도달</p>
            <p className="stat-num">
              {months === null ? "계산 불가" : months === 0 ? "지금" : `${months}개월`}
            </p>
            <p className="stat-note">
              {months === null
                ? "월 저축을 입력하세요"
                : months === 0
                  ? "부족액 없음"
                  : `월 ${formatMan(monthlyMan)} 저축 시`}
            </p>
          </div>
        </div>

        <p className="card-meta">
          소득 기준 DSR 대출상한 {formatMan(cap)}
          {debtMan > 0 ? ` · 기존대출 반영 후 ${formatMan(effectiveCap)}` : ""} ·
          취득세·중개보수·이사비 등 부대비용은 별도로 필요해요.
        </p>
      </div>
    </section>
  );
}
