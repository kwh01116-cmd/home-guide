// 첫 화면 A: 상황 → 지역 → 돈, 한 화면에 질문 하나.
// 답이 끝나면 App이 결론 한 장(B)으로 착지시킨다.

import { useState } from "react";
import { formatMan, type UserType } from "./calc";
import type { SearchPrefs } from "./find";
import { districtLabel } from "./find";
import { entriesForSido, SIDO_GROUPS, SIDO_LABEL } from "./regions";
import {
  FIRST_FLOW_STEP_LABELS,
  SITUATION_OPTIONS,
  type FirstFlowStep,
} from "./firstFlow";

export interface FirstFlowResult {
  situation: UserType | "undecided";
  prefs: SearchPrefs;
  cashMan: number;
  incomeMan: number;
  /** 돈 입력을 실제로 건드렸는지. 안 건드리면 예시/기존 숫자를 그대로 쓴다. */
  moneyTouched: boolean;
}

interface FirstFlowProps {
  initialStep: FirstFlowStep;
  initialSituation: UserType | undefined;
  initialPrefs: SearchPrefs;
  initialCashMan: number;
  initialIncomeMan: number;
  /** 지금 숫자가 예시인지. 돈 문항 안내 문구가 달라진다. */
  isExample: boolean;
  /** 다시 하기(재방문자)면 건너뛰기 대신 그만두기를 보여준다. */
  isRedo: boolean;
  onFinish: (result: FirstFlowResult) => void;
  onCancel: () => void;
}

export function FirstFlow(p: FirstFlowProps) {
  const [step, setStep] = useState<FirstFlowStep>(p.initialStep);
  const [situation, setSituation] = useState<UserType | "undecided">(
    p.initialSituation ?? "undecided",
  );
  const [prefs, setPrefs] = useState<SearchPrefs>(p.initialPrefs);
  const [cashText, setCashText] = useState(String(p.initialCashMan));
  const [incomeText, setIncomeText] = useState(String(p.initialIncomeMan));
  const [moneyTouched, setMoneyTouched] = useState(false);
  const [districtQuery, setDistrictQuery] = useState("");

  const result = (touched: boolean): FirstFlowResult => ({
    situation,
    prefs,
    cashMan: Math.max(0, Number(cashText) || 0),
    incomeMan: Math.max(0, Number(incomeText) || 0),
    moneyTouched: touched,
  });

  const sido = prefs.sido ?? "seoul";
  const sidoEntries = entriesForSido(sido);
  const visibleEntries = districtQuery.trim()
    ? sidoEntries.filter(
        (e) =>
          e.name.includes(districtQuery.trim()) ||
          prefs.districts.includes(e.name),
      )
    : sidoEntries;
  const toggleDistrict = (name: string) =>
    setPrefs((prev) => ({
      ...prev,
      districts: prev.districts.includes(name)
        ? prev.districts.filter((d) => d !== name)
        : [...prev.districts, name],
    }));

  const moneyField = (
    label: string,
    hint: string,
    value: string,
    setValue: (v: string) => void,
  ) => (
    <label className="flow-money-field">
      <span className="flow-money-label">
        {label}
        {p.isExample && !moneyTouched && (
          <span className="flow-example-tag">예시</span>
        )}
      </span>
      <span className="field-input">
        <input
          type="number"
          inputMode="numeric"
          min={0}
          value={value}
          aria-label={`${label} 만원`}
          onChange={(e) => {
            setValue(e.target.value);
            setMoneyTouched(true);
          }}
        />
        <span className="field-unit">만원</span>
        <span className="field-eok">{formatMan(Number(value) || 0)}</span>
      </span>
      <span className="flow-money-hint">{hint}</span>
    </label>
  );

  return (
    <section className="first-flow" aria-label="집 구하기 시작">
      <div className="flow-head">
        <span className="flow-brand">집 구하기 가이드</span>
        <span className="flow-count" aria-label={`3단계 중 ${step}단계`}>
          {step} / 3
        </span>
      </div>
      <div
        className="flow-progress"
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={3}
        aria-valuenow={step}
        aria-label="진행 단계"
      >
        <span style={{ width: `${(step / 3) * 100}%` }} />
      </div>
      <ol className="flow-step-labels" aria-hidden="true">
        {([1, 2, 3] as FirstFlowStep[]).map((s) => (
          <li key={s} className={s === step ? "on" : undefined}>
            {s}. {FIRST_FLOW_STEP_LABELS[s]}
          </li>
        ))}
      </ol>

      {step === 1 && (
        <>
          <p className="flow-intro">
            내 돈으로 어디까지 살 수 있는지, 순서대로 알려드려요.
          </p>
          <h2 className="flow-question">지금 상황이 어떻게 되세요?</h2>
          <p className="flow-sub">
            가장 가까운 걸 골라주세요. 고르면 맞는 순서로 보여드려요. 나중에
            바꿀 수 있어요.
          </p>
          <div className="flow-options" role="group" aria-label="지금 상황">
            {SITUATION_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={
                  situation === opt.id ? "flow-option on" : "flow-option"
                }
                aria-pressed={situation === opt.id}
                onClick={() => setSituation(opt.id)}
              >
                <span className="flow-radio" aria-hidden="true" />
                <span>
                  <span className="flow-option-label">{opt.label}</span>
                  <span className="flow-option-hint">{opt.hint}</span>
                </span>
              </button>
            ))}
          </div>
          <p className="flow-note">
            지역이랑 돈은 다음 단계에서 물어봐요. 지금은 이것만 고르면 돼요.
          </p>
        </>
      )}

      {step === 2 && (
        <>
          <h2 className="flow-question">어디에서 집을 찾으세요?</h2>
          <p className="flow-sub">
            고른 지역 기준으로 후보와 대출 전제를 맞춰요. 구·군은 안 골라도
            돼요.
          </p>
          <div className="flow-sido-grid" role="group" aria-label="시도">
            {SIDO_GROUPS.flatMap((g) => g.sidos).map((s) => (
              <button
                key={s}
                type="button"
                className={sido === s ? "flow-sido on" : "flow-sido"}
                aria-pressed={sido === s}
                onClick={() => {
                  if (sido !== s) {
                    setDistrictQuery("");
                    setPrefs((prev) => ({ ...prev, sido: s, districts: [] }));
                  }
                }}
              >
                {SIDO_LABEL[s]}
              </button>
            ))}
          </div>
          <p className="flow-district-label">
            {SIDO_LABEL[sido]} 안에서 좁히기{" "}
            <span>· 안 고르면 {SIDO_LABEL[sido]} 전역이에요</span>
          </p>
          {sidoEntries.length > 12 && (
            <div className="find-field">
              <span className="field-input">
                <input
                  type="search"
                  value={districtQuery}
                  placeholder="구·군 검색"
                  aria-label="구·군 검색"
                  onChange={(e) => setDistrictQuery(e.target.value)}
                />
              </span>
            </div>
          )}
          <div className="chip-scroll-wrap">
            <div className="chip-row chip-scroll" aria-label="구·군">
              <button
                type="button"
                className={prefs.districts.length === 0 ? "chip on" : "chip"}
                aria-pressed={prefs.districts.length === 0}
                onClick={() => setPrefs((prev) => ({ ...prev, districts: [] }))}
              >
                {SIDO_LABEL[sido]} 전역
              </button>
              {visibleEntries.map((entry) => (
                <button
                  key={entry.name}
                  type="button"
                  className={
                    prefs.districts.includes(entry.name) ? "chip on" : "chip"
                  }
                  aria-pressed={prefs.districts.includes(entry.name)}
                  onClick={() => toggleDistrict(entry.name)}
                >
                  {entry.name}
                  {entry.regulated ? " · 규제" : ""}
                </button>
              ))}
            </div>
          </div>
          <p className="chip-scroll-hint">옆으로 밀어 더 보기 →</p>
          <p className="flow-note" role="status">
            지금 선택: {districtLabel(prefs.districts, sido)}
          </p>
        </>
      )}

      {step === 3 && (
        <>
          <h2 className="flow-question">모아둔 돈이 얼마예요?</h2>
          <p className="flow-sub">
            현금과 연소득으로 살 수 있는 집 값을 계산해요.{" "}
            {p.isExample
              ? `입력 안 하면 예시 숫자(현금 ${formatMan(p.initialCashMan)} · 연소득 ${formatMan(p.initialIncomeMan)})로 계산해요.`
              : "안 바꾸면 지금 숫자로 계산해요."}
          </p>
          {moneyField(
            "모아둔 현금",
            "계약금·세금까지 이 돈에서 나가요",
            cashText,
            setCashText,
          )}
          {moneyField(
            "한 해 소득",
            "빌릴 수 있는 돈을 정하는 기준이에요",
            incomeText,
            setIncomeText,
          )}
          <p className="flow-note">
            {moneyTouched
              ? "내 숫자로 계산해요. 자세한 조건은 내 조건 탭에서 바꿀 수 있어요."
              : p.isExample
                ? "예시 숫자로 먼저 보고, 나중에 내 숫자로 바꿔도 돼요."
                : "지금 숫자를 그대로 써요."}
          </p>
        </>
      )}

      <div className="flow-bottom">
        <button
          type="button"
          className="btn primary flow-next"
          onClick={() => {
            if (step < 3) {
              setStep((step + 1) as FirstFlowStep);
              window.scrollTo({ top: 0 });
            } else {
              p.onFinish(result(moneyTouched));
            }
          }}
        >
          {step === 3 ? "결론 보기" : "다음으로"}
        </button>
        <div className="flow-bottom-row">
          {step > 1 ? (
            <button
              type="button"
              className="flow-text-btn"
              onClick={() => setStep((step - 1) as FirstFlowStep)}
            >
              이전으로
            </button>
          ) : (
            <span />
          )}
          {p.isRedo ? (
            <button
              type="button"
              className="flow-text-btn"
              onClick={p.onCancel}
            >
              그만두기
            </button>
          ) : (
            <button
              type="button"
              className="flow-text-btn"
              onClick={() => p.onFinish(result(false))}
            >
              예시 숫자로 먼저 보기
            </button>
          )}
        </div>
        {step === 1 && !p.isRedo && (
          <p className="flow-login-note">로그인 없이 시작할 수 있어요</p>
        )}
      </div>
    </section>
  );
}
