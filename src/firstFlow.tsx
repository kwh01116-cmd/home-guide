// 첫 화면 A: 상황 → 지역 → 돈, 한 화면에 질문 하나.
// 답이 끝나면 App이 결론 한 장(B)으로 착지시킨다.

import { useState } from "react";
import { formatMan, type UserType } from "./calc";
import type { ExampleField } from "./qualSync";
import type { SearchPrefs } from "./find";
import { districtLabel } from "./find";
import { entriesForSido, SIDO_GROUPS, SIDO_LABEL } from "./regions";
import { SITUATION_OPTIONS, type FirstFlowStep } from "./firstFlow";
import { Fold, useBackLayer } from "./ui";
import { AmountField } from "./amountField";
import { MAX_MONEY_MAN, MAX_MONEY_MESSAGE } from "./inputFx";

export interface FirstFlowResult {
  situation: UserType | "undecided";
  prefs: SearchPrefs;
  cashMan: number;
  incomeMan: number;
  /** 직접 넣은 돈 칸. 안 건드린 칸은 예시/기존 숫자를 그대로 쓴다. */
  touched: ExampleField[];
}

interface FirstFlowProps {
  initialStep: FirstFlowStep;
  initialSituation: UserType | undefined;
  initialPrefs: SearchPrefs;
  initialCashMan: number;
  initialIncomeMan: number;
  /** 지금 예시인 칸. 돈 문항 안내 문구와 칸별 표시가 달라진다. */
  exampleFields: ExampleField[];
  /** 다시 하기(재방문자)면 건너뛰기 대신 그만두기를 보여준다. */
  isRedo: boolean;
  /** 마지막 버튼 문구. 공유받은 화면으로 돌아갈 때만 바꾼다. */
  finishLabel?: string;
  onFinish: (result: FirstFlowResult) => void;
  onCancel: () => void;
}

export function FirstFlow(p: FirstFlowProps) {
  const [step, setStep] = useState<FirstFlowStep>(p.initialStep);
  // 뒤로가기는 앱을 나가지 않고 앞 문항으로 돌아간다(다시 하기면 그만두기).
  useBackLayer(p.isRedo, p.onCancel);
  useBackLayer(step >= 2, () => setStep(1));
  useBackLayer(step >= 3, () => setStep(2));
  // 기본 선택을 두지 않는다. 무심코 다음을 눌러 엉뚱한 전제로
  // 시작하지 않게, 상황을 골라야 다음으로 넘어간다.
  const [situation, setSituation] = useState<UserType | "undecided" | null>(
    p.initialSituation ?? null,
  );
  const [prefs, setPrefs] = useState<SearchPrefs>(p.initialPrefs);
  // 빈 값(미입력)과 0을 구분한다. 비우면 결론 보기 버튼이 비활성이 된다.
  const [cashMan, setCashMan] = useState<number | undefined>(p.initialCashMan);
  const [incomeMan, setIncomeMan] = useState<number | undefined>(
    p.initialIncomeMan,
  );
  const [moneyValid, setMoneyValid] = useState({ cash: true, income: true });
  const [touched, setTouched] = useState<ExampleField[]>([]);
  const [districtQuery, setDistrictQuery] = useState("");

  const moneyReady =
    cashMan !== undefined &&
    incomeMan !== undefined &&
    moneyValid.cash &&
    moneyValid.income;
  const result = (fields: ExampleField[]): FirstFlowResult => ({
    situation: situation ?? "undecided",
    prefs,
    // 오류·빈 값인 채로 예시 보기를 눌러도 그 값이 적용되지 않게
    // 처음 숫자로 되돌린다.
    cashMan:
      fields.includes("cashMan") && cashMan !== undefined ? cashMan : p.initialCashMan,
    incomeMan:
      fields.includes("incomeMan") && incomeMan !== undefined
        ? incomeMan
        : p.initialIncomeMan,
    touched: fields,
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
    fieldId: "cash" | "income",
    label: string,
    hint: string,
    value: number | undefined,
    setValue: (v: number | undefined) => void,
    key: ExampleField = fieldId === "cash" ? "cashMan" : "incomeMan",
  ) => (
    <AmountField
      fieldId={fieldId}
      label={label}
      hint={hint}
      unit="만원"
      value={value}
      decimal
      max={MAX_MONEY_MAN}
      maxMessage={MAX_MONEY_MESSAGE}
      ariaLabel={`${label} 만원`}
      labelExtra={
        p.exampleFields.includes(key) && !touched.includes(key) ? (
          <span className="flow-example-tag">예시</span>
        ) : undefined
      }
      eokText={
        value !== undefined && value >= 10_000 ? formatMan(value) : undefined
      }
      onChange={(v) => {
        setValue(v);
        setTouched((prev) => (prev.includes(key) ? prev : [...prev, key]));
      }}
      onValidityChange={(id, valid) =>
        setMoneyValid((prev) =>
          prev[id as "cash" | "income"] === valid
            ? prev
            : { ...prev, [id]: valid },
        )
      }
      className="flow-money-field"
    />
  );

  return (
    <section className="first-flow" aria-label="집 구하기 시작">
      <div className="flow-head">
        <span className="flow-brand">우리살집</span>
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

      {step === 1 && (
        <>
          <h2 className="flow-question">지금 상황이 어떻게 되세요?</h2>
          <p className="flow-sub">
            가장 가까운 걸 골라 주시기 바랍니다. 신혼이면 지금 전세·월세 중이어도
            &lsquo;신혼&rsquo;을 고르면 됩니다. 나중에 바꿀 수 있습니다.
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
        </>
      )}

      {step === 2 && (
        <>
          <h2 className="flow-question">어디에서 집을 찾으세요?</h2>
          <p className="flow-sub" role="status">
            지금 선택: {districtLabel(prefs.districts, sido)} 기준으로 후보와
            대출 전제를 맞춰요.
          </p>
          <Fold
            title="다른 지역 고르기"
            summary={`${districtLabel(prefs.districts, sido)} · 시도와 구·군`}
          >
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
            <span>· 미선택 시 {SIDO_LABEL[sido]} 전역</span>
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
          </Fold>
        </>
      )}

      {step === 3 && (
        <>
          <h2 className="flow-question">모아둔 돈이 얼마예요?</h2>
          <p className="flow-sub">
            현금과 연소득으로 살 수 있는 집 값을 계산합니다.{" "}
            {p.exampleFields.length > 0
              ? `미입력 시 예시 숫자(현금 ${formatMan(p.initialCashMan)} · 연소득 ${formatMan(p.initialIncomeMan)})로 계산합니다.`
              : "미변경 시 지금 숫자로 계산합니다."}
          </p>
          <div className="flow-summary-rows">
            <button
              type="button"
              className="flow-summary-row"
              aria-label={`상황 ${
                SITUATION_OPTIONS.find((o) => o.id === situation)?.label ??
                "비어 있음"
              }, 눌러서 수정`}
              onClick={() => setStep(1)}
            >
              <span className="flow-summary-label">상황</span>
              <span className="flow-summary-value">
                {SITUATION_OPTIONS.find((o) => o.id === situation)?.label ??
                  "비어 있음"}
              </span>
              <span className="flow-summary-edit">수정</span>
            </button>
            <button
              type="button"
              className="flow-summary-row"
              aria-label={`지역 ${districtLabel(prefs.districts, sido)}, 눌러서 수정`}
              onClick={() => setStep(2)}
            >
              <span className="flow-summary-label">지역</span>
              <span className="flow-summary-value">
                {districtLabel(prefs.districts, sido)}
              </span>
              <span className="flow-summary-edit">수정</span>
            </button>
          </div>
          {moneyField(
            "cash",
            "모아둔 현금",
            "계약금·세금까지 이 돈에서 나가요",
            cashMan,
            setCashMan,
          )}
          {moneyField(
            "income",
            "본인 한 해 소득",
            "매수 상한은 본인 소득 기준. 정책·전세대출 부부합산 소득은 뒤에서 따로 입력",
            incomeMan,
            setIncomeMan,
          )}
        </>
      )}

      <div className="flow-bottom">
        <button
          type="button"
          className="btn primary flow-next"
          disabled={
            (step === 1 && situation === null) || (step === 3 && !moneyReady)
          }
          onClick={() => {
            if (step < 3) {
              setStep((step + 1) as FirstFlowStep);
              window.scrollTo({ top: 0 });
            } else {
              p.onFinish(result(touched));
            }
          }}
        >
          {step === 1 && situation === null
            ? "상황 선택 필요"
            : step === 3
              ? moneyReady
                ? (p.finishLabel ?? "결론 보기")
                : "현금·소득 입력 필요"
              : "다음으로"}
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
              onClick={() => p.onFinish(result([]))}
            >
              예시 숫자로 먼저 보기
            </button>
          )}
        </div>
        {step === 1 && !p.isRedo && (
          <p className="flow-login-note">로그인 없이 시작할 수 있습니다</p>
        )}
      </div>
    </section>
  );
}
