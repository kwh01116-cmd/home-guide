// 전세대출 계산기 — 방법 탭 전세 경로. 정책상품과 은행을 한 번에 비교한다.
// 규칙·숫자는 src/jeonseCalc.ts 순수 함수가 단일 원천이고 여기서는
// 입력을 받고 결과를 보여주기만 한다. 첫 값은 내 정보에서 가져오고,
// 여기서 바꾼 값은 저장하지 않는다.
import { useId, useState, type ReactNode } from "react";
import { jeonseCalcInputFromConditions, type Conditions } from "./calc";
import {
  evaluateJeonseCalc,
  formatManWon,
  todayInKorea,
  type JeonseCalcInput,
  type JeonseCalcResult,
  type JeonsePreferentialInput,
  type JeonseProductResult,
} from "./jeonseCalc";
import { AmountField } from "./amountField";
import { MAX_MONEY_MAN, MAX_MONEY_MESSAGE } from "./inputFx";
import { Fold } from "./ui";

const won = (value: number) => `${value.toLocaleString("ko-KR")}원`;

function Range({
  value,
  format,
}: {
  value: [number, number];
  format: (n: number) => string;
}) {
  if (value[0] === value[1]) return <span className="nowrap">{format(value[0])}</span>;
  return (
    <>
      <span className="nowrap">{format(value[0])}</span>~<wbr />
      <span className="nowrap">{format(value[1])}</span>
    </>
  );
}

function Choice<T extends string>({
  label,
  hint,
  options,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  options: { label: string; value: T }[];
  value: T | undefined;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="jcalc-field" role="group" aria-labelledby={id}>
      <p className="fx-fixed-label" id={id}>
        {label}
        {hint && <span className="field-hint">{hint}</span>}
      </p>
      <div className="chip-row">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            className={`chip ${value === o.value ? "on" : ""}`}
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function DateField({
  label,
  hint,
  value,
  min,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  min?: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="jcalc-field">
      <label className="fx-fixed-label" htmlFor={id}>
        {label}
        {hint && <span className="field-hint">{hint}</span>}
      </label>
      <input
        id={id}
        type="date"
        className="jcalc-date"
        value={value}
        min={min}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

type PrefFlag =
  | "electronicContract"
  | "basicLivingOrNearPoor"
  | "singleParent"
  | "vulnerableHousehold"
  | "wolseStablePayer"
  | "applyAtMost30Percent"
  | "youthSmeWorker";

const PREFERENTIAL: { key: PrefFlag; label: string; hint: string }[] = [
  { key: "electronicContract", label: "부동산 전자계약", hint: "0.1%p 할인 · 2026년 12월 31일 접수까지" },
  { key: "basicLivingOrNearPoor", label: "기초·차상위계층", hint: "1.0%p 할인 · 소득 4,000만원 이하" },
  { key: "singleParent", label: "한부모가구", hint: "1.0%p 할인 · 소득 5,000만원 이하" },
  { key: "vulnerableHousehold", label: "장애인·노인부양·다문화·고령자", hint: "0.2%p 할인" },
  { key: "wolseStablePayer", label: "월세대출 성실납부자", hint: "0.2%p 할인 · 일반·청년" },
  { key: "applyAtMost30Percent", label: "대출을 가능 금액의 30% 이하로", hint: "0.2%p 할인 · 대출액도 30%로 줄어요" },
  { key: "youthSmeWorker", label: "중소기업 취업·창업 청년", hint: "0.3%p 할인 · 만 35~39세는 병역기간만큼 연장" },
];

const PENDING_LABELS: [string, string][] = [
  ["순자산", "순자산"],
  ["혼인신고일", "혼인신고일"],
  ["배우자가 신청", "배우자 신청"],
  ["읍·면", "읍·면 여부"],
  ["생년월일", "생년월일"],
  ["복무기간", "병역 복무기간"],
  ["단독세대주", "단독세대주 여부"],
  ["맞벌이", "맞벌이 소득 기준"],
  ["2028-01-01", "접수일 기준"],
];

function pendingTitle(result: JeonseCalcResult): string {
  const name = result.pendingConclusion?.name;
  const checks = result.pendingCheckReasons;
  if (checks.length !== 1) return `${checks.length}가지만 확인되면 ${name}이 가능해요`;
  const label = PENDING_LABELS.find(([key]) => checks[0].includes(key))?.[1] ?? "조건";
  return `${label}만 확인되면 ${name}이 가능해요`;
}

function Amounts({ p, expected }: { p: JeonseProductResult; expected: boolean }) {
  const prefix = expected ? "예상 " : "";
  return (
    <div className="jcalc-amounts">
      <div>
        <p className="stat-label">{prefix}금리</p>
        <p className="stat-num compact">연 {p.finalRatePct.toFixed(2)}%</p>
      </div>
      <div>
        <p className="stat-label">{prefix}매달 이자</p>
        <p className="stat-num compact">
          <Range value={p.monthlyInterestRangeWon} format={won} />
        </p>
      </div>
      <div>
        <p className="stat-label">{prefix}필요한 현금</p>
        <p className="stat-num compact">
          <Range value={p.requiredCashRangeMan} format={formatManWon} />
        </p>
      </div>
      <div>
        <p className="stat-label">내 현금</p>
        <p className={`stat-num compact ${p.cashShortfallMan > 0 ? "warn" : ""}`}>
          {p.cashShortfallMan > 0 ? (
            <>
              {p.requiredCashRangeMan[0] < p.requiredCashRangeMan[1] ? "최대 " : ""}
              <span className="nowrap">{formatManWon(p.cashShortfallMan)}</span> 부족
            </>
          ) : (
            "충분해요"
          )}
        </p>
      </div>
    </div>
  );
}

function Conclusion({ result }: { result: JeonseCalcResult }) {
  const picked = result.conclusion ?? result.pendingConclusion;
  let title: ReactNode;
  let reasons: string[] = [];
  if (result.status === "inputError") {
    title =
      result.inputIssues.length > 1
        ? `${result.inputIssues.length}가지를 넣으면 계산돼요`
        : "한 가지만 넣으면 계산돼요";
    reasons = result.inputIssues.map((issue) => issue.replace(/^입력이 필요해요: /, ""));
  } else if (result.conclusion) {
    title = (
      <>
        {result.conclusion.name}으로{" "}
        <Range value={result.conclusion.loanRangeMan} format={formatManWon} />까지
      </>
    );
    reasons = [result.conclusionReason ?? ""];
  } else if (result.pendingConclusion) {
    title = pendingTitle(result);
    reasons = result.pendingCheckReasons;
  } else {
    title = "맞는 정책대출이 없어요";
    reasons = [result.conclusionReason ?? "", "아래 상품마다 걸린 조건이 있어요"];
  }
  const cheaper = result.cheaperAlternative;
  const pendingCheaper = result.pendingCheaperAlternative;
  return (
    <div className="jcalc-result" role="status">
      <h4 className="jcalc-title">{title}</h4>
      {result.status === "inputError" && reasons.length > 1 ? (
        <p className="jcalc-text">{reasons.join(" · ")}</p>
      ) : (
        reasons.filter(Boolean).map((r) => (
          <p className="jcalc-text" key={r}>{r}</p>
        ))
      )}
      {picked && (
        <>
          {!result.conclusion && (
            <p className="jcalc-text">
              예상 대출액은 <Range value={picked.loanRangeMan} format={formatManWon} />까지예요
            </p>
          )}
          <Amounts p={picked} expected={!result.conclusion} />
        </>
      )}
      {cheaper && (
        <p className="jcalc-alt">
          현금이 {formatManWon(cheaper.extraCashMan)} 더 있으면 {cheaper.product.name} 연{" "}
          {cheaper.product.finalRatePct.toFixed(2)}%, 매달{" "}
          {won(cheaper.product.monthlyInterestWon)}으로 더 싸요
        </p>
      )}
      {pendingCheaper && (
        <p className="jcalc-alt">
          {pendingCheaper.name}은 연 {pendingCheaper.finalRatePct.toFixed(2)}%로 더 낮아요.{" "}
          {pendingCheaper.checkReasons.join(" ")}
        </p>
      )}
    </div>
  );
}

function ProductRow({ p }: { p: JeonseProductResult }) {
  const failed = !p.eligible && !p.needsCheck;
  const isBank = p.id === "bank";
  const rate = isBank
    ? "한국은행 2026년 10월 평균금리"
    : [
        `기본 ${p.baseRatePct.toFixed(2)}%`,
        p.localDiscountPct ? `지방 -${p.localDiscountPct.toFixed(1)}%p` : "",
        p.preferentialDiscountPct ? `우대 -${p.preferentialDiscountPct.toFixed(1)}%p` : "",
      ]
        .filter(Boolean)
        .join(" · ");
  return (
    <li className="jcalc-product">
      <div className="card-head">
        <strong>{p.name}</strong>
        <span className={`verdict ${p.eligible ? "ok" : failed ? "danger" : ""}`}>
          {p.eligible ? "가능" : failed ? "불가" : "확인 필요"}
        </span>
      </div>
      {!failed && (
        <p className="jcalc-line">
          대출 <Range value={p.loanRangeMan} format={formatManWon} /> · 연{" "}
          {p.finalRatePct.toFixed(2)}% · 월{" "}
          <Range value={p.monthlyInterestRangeWon} format={won} />
        </p>
      )}
      {(failed ? p.failReasons : p.checkReasons).map((r) => (
        <p className="jcalc-text" key={r}>{r}</p>
      ))}
      {!failed && (
        <details className="jcalc-basis">
          <summary>계산 근거</summary>
          <p>{rate}</p>
          <p>
            한도 <Range value={p.loanCapRangeMan} format={formatManWon} />과 보증금{" "}
            {Math.round(p.loanRatio * 100)}% 중 작은 금액
          </p>
          <p>
            필요한 현금 <Range value={p.requiredCashRangeMan} format={formatManWon} />
          </p>
          {[...p.preferentialLines, ...p.warnings].map((line) => (
            <p key={line}>{line}</p>
          ))}
          <p>
            {p.sourceInfo.source} · {p.sourceInfo.basisDate} 확인
          </p>
        </details>
      )}
    </li>
  );
}

export function JeonseCalcPanel({
  conditions,
  isExample,
}: {
  conditions: Conditions;
  isExample: boolean;
}) {
  const today = todayInKorea();
  const [input, setInput] = useState<JeonseCalcInput>(() =>
    jeonseCalcInputFromConditions(conditions, today),
  );
  const patch = (next: Partial<JeonseCalcInput>) =>
    setInput((prev) => ({ ...prev, ...next }));
  const pref = input.preferential ?? {};
  const patchPref = (next: Partial<JeonsePreferentialInput>) =>
    patch({ preferential: { ...pref, ...next } });

  const planned = input.marriagePlannedWithin3Months === true;
  const single = input.marriageDate === null && !planned;
  // 기혼·미혼을 아직 안 골랐을 때와 "기혼인데 신고일 모름"은 둘 다
  // marriageDate undefined라 선택 여부를 따로 기억한다.
  const [marriedPicked, setMarriedPicked] = useState(input.marriageYears !== undefined);
  const marital = single ? "single" : planned ? "planned" : marriedPicked ? "married" : undefined;
  const pickMarital = (value: "single" | "planned" | "married") => {
    setMarriedPicked(value === "married");
    patch({
      marriagePlannedWithin3Months: value === "planned",
      marriageDate: value === "married" ? undefined : null,
      marriageYears: undefined,
      spouseIncomeMan:
        value === "single" ? 0 : single ? null : input.spouseIncomeMan,
      youthSingleHousehold: null,
    });
  };

  const hasChild = (input.childrenCount ?? 0) > 0;
  const askSingleHousehold =
    single && !hasChild && input.ageYears !== null && input.ageYears < 25;
  const askMilitary =
    pref.youthSmeWorker === true &&
    input.ageYears !== null &&
    input.ageYears >= 35 &&
    input.ageYears <= 39;

  const evaluated = evaluateJeonseCalc(input, today);
  // 결혼 여부를 고르기 전에는 혼인신고일 대신 결혼 여부를 묻는다.
  const result: JeonseCalcResult =
    marital === undefined
      ? {
          ...evaluated,
          inputIssues: evaluated.inputIssues.map((i) => i.replace("혼인신고일", "결혼 여부")),
        }
      : evaluated;

  const money = (
    label: string,
    key: "depositMan" | "cashMan" | "applicantIncomeMan" | "spouseIncomeMan" | "netAssetsMan",
    hint?: string,
  ) => (
    <AmountField
      variant="fixed"
      label={label}
      hint={hint}
      unit="만원"
      value={input[key] ?? undefined}
      max={MAX_MONEY_MAN}
      maxMessage={MAX_MONEY_MESSAGE}
      eokText={(input[key] ?? 0) >= 10_000 ? formatManWon(input[key] as number) : undefined}
      onChange={(v) => patch({ [key]: v ?? null })}
      className="fx-row"
    />
  );
  const count = (
    label: string,
    unit: string,
    max: number,
    value: number | null | undefined,
    onChange: (v: number | null) => void,
    hint?: string,
  ) => (
    <AmountField
      variant="fixed"
      label={label}
      hint={hint}
      unit={unit}
      value={value ?? undefined}
      max={max}
      maxMessage={`${max}${unit}까지 넣을 수 있어요`}
      onChange={(v) => onChange(v ?? null)}
      className="fx-row"
    />
  );

  return (
    <section className="card jcalc" aria-label="전세대출 계산기" style={{ marginBottom: 12 }}>
      <p className="field-label" style={{ marginTop: 0 }}>
        전세대출, 얼마까지 나올까
        <span className="field-hint">
          {isExample ? "현금·소득은 예시 숫자예요" : "첫 값은 내 정보에서 가져와요"}. 여기서 바꾼 값은
          저장되지 않아요
        </span>
      </p>

      <Conclusion result={result} />
      <p className="section-note jcalc-note">
        앱 계산 기준이고 은행 승인 한도가 아니에요. 실제 한도와 금리는 보증기관과 은행 심사에서 정해져요
      </p>

      <Fold
        title="조건 바꾸기"
        summary={
          result.status === "inputError"
            ? "빈칸을 채우면 바로 계산돼요"
            : `보증금 ${formatManWon(input.depositMan ?? 0)} · 현금 ${formatManWon(input.cashMan ?? 0)}`
        }
        defaultOpen={result.status === "inputError"}
      >
        {money("전세 보증금", "depositMan")}
        {money("내 현금", "cashMan")}
        {money("내 연소득", "applicantIncomeMan", "세전")}
        <Choice
          label="결혼"
          options={[
            { label: "미혼", value: "single" },
            { label: "3개월 안에 결혼", value: "planned" },
            { label: "결혼했어요", value: "married" },
          ]}
          value={marital}
          onChange={pickMarital}
        />
        {marital === "married" && (
          <DateField
            label="혼인신고일"
            hint={
              input.marriageYears !== undefined && !input.marriageDate
                ? `지금은 내 정보의 혼인 ${input.marriageYears}년으로 계산해요`
                : "7년 이내면 신혼 기준이 돼요"
            }
            value={input.marriageDate ?? ""}
            onChange={(v) => patch({ marriageDate: v || undefined })}
          />
        )}
        {!single && money("배우자 연소득", "spouseIncomeMan", "소득이 없으면 0")}
        {count("내 나이", "세", 120, input.ageYears, (v) => patch({ ageYears: v }), "만 나이")}
        <Choice
          label="집이 있나요"
          hint="같이 사는 가족 모두 기준"
          options={[
            { label: "모두 무주택", value: "none" },
            { label: "집이 있어요", value: "own" },
          ]}
          value={input.homeless === null ? undefined : input.homeless ? "none" : "own"}
          onChange={(v) => patch({ homeless: v === "none" })}
        />
        {count("자녀", "명", 10, input.childrenCount, (v) =>
          patch({ childrenCount: v, ...(v ? {} : { newbornBirthDate: null }) }),
          "없으면 0",
        )}
        {hasChild && (
          <DateField
            label="막내 생년월일"
            hint="2년 안에 태어났으면 신생아 특례를 볼 수 있어요"
            value={input.newbornBirthDate ?? ""}
            onChange={(v) => patch({ newbornBirthDate: v || null })}
          />
        )}
        {money("순자산", "netAssetsMan", "부부 합산. 모르면 비워도 돼요")}
        <Choice
          label="지역"
          options={[
            { label: "수도권", value: "capital" },
            { label: "그 외 지역", value: "local" },
          ]}
          value={input.region}
          onChange={(region) => patch({ region })}
        />
        {count("전용면적", "㎡", 300, input.exclusiveAreaM2, (v) => patch({ exclusiveAreaM2: v }), "정책대출은 85㎡까지")}
        <Choice
          label="보증기관"
          hint="신혼 한도가 HUG 2억 5,000만원, HF 2억 2,200만원으로 달라요"
          options={[
            { label: "몰라요", value: "unknown" },
            { label: "HUG", value: "HUG" },
            { label: "HF", value: "HF" },
          ]}
          value={input.guaranteeType}
          onChange={(guaranteeType) => patch({ guaranteeType })}
        />
        <DateField
          label="대출 신청할 날"
          hint="2027년부터 순자산 기준과 전자계약 할인이 달라져요"
          value={input.applicationDate ?? ""}
          min={today}
          onChange={(v) => patch({ applicationDate: v || null })}
        />
        {askSingleHousehold && (
          <Choice
            label="혼자 사는 세대주인가요"
            hint="만 25세 미만이면 청년 한도가 1억 2,000만원으로 줄어요"
            options={[
              { label: "네", value: "yes" },
              { label: "아니요", value: "no" },
              { label: "몰라요", value: "unknown" },
            ]}
            value={
              input.youthSingleHousehold === true
                ? "yes"
                : input.youthSingleHousehold === false
                  ? "no"
                  : "unknown"
            }
            onChange={(v) =>
              patch({ youthSingleHousehold: v === "unknown" ? null : v === "yes" })
            }
          />
        )}
      </Fold>

      <Fold title="금리 할인 조건" summary="해당하는 것만 골라요">
        {PREFERENTIAL.map(({ key, label, hint }) => (
          <label className="jcalc-check" key={key}>
            <input
              type="checkbox"
              checked={pref[key] === true}
              onChange={(e) => patchPref({ [key]: e.target.checked })}
            />
            <span>
              {label}
              <span className="field-hint">{hint}</span>
            </span>
          </label>
        ))}
        {askMilitary &&
          count("병역 복무기간", "개월", 60, input.militaryServiceMonths, (v) =>
            patch({ militaryServiceMonths: v }),
          )}
        {input.newbornBirthDate && (
          <>
            {count("신생아 말고 2년 안에 태어난 아이", "명", 5, pref.newbornAdditionalChildren ?? 0, (v) =>
              patchPref({ newbornAdditionalChildren: v ?? 0 }),
              "1명당 0.2%p 할인",
            )}
            {count("2년 넘은 미성년 자녀", "명", 9, pref.newbornOlderMinorChildren ?? 0, (v) =>
              patchPref({ newbornOlderMinorChildren: v ?? 0 }),
              "1명당 0.1%p, 셋째부터 0.2%p 할인",
            )}
          </>
        )}
      </Fold>

      {result.products.length > 0 && (
        <Fold title="상품별로 보기" summary={productSummary(result.products)}>
          <ul className="jcalc-products">
            {result.products.map((p) => (
              <ProductRow p={p} key={p.id} />
            ))}
          </ul>
        </Fold>
      )}

      <Fold title="신청 전에 확인할 것" summary="계약금·신청 기한·기존 대출">
        <ul className="jcalc-checks">
          {result.commonChecks.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </Fold>
    </section>
  );
}

function productSummary(products: JeonseProductResult[]): string {
  const ok = products.filter((p) => p.eligible).length;
  const check = products.filter((p) => !p.eligible && p.needsCheck).length;
  return `가능 ${ok} · 확인 필요 ${check} · 불가 ${products.length - ok - check}`;
}
