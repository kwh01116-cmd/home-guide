// 전세대출 개인별 판정 UI — 내 정보 접힘 섹션 + 반환보증 90% 배지.
// 판정·숫자는 src/jeonse.ts 순수 함수가 단일 원천이다.
import type { CSSProperties } from "react";
import {
  combinedIncomeOf,
  effectiveCashMan,
  formatMan,
  jeonseInputFromConditions,
  resolveConditions,
  type Conditions,
} from "./calc";
import {
  evaluateJeonseLoans,
  evaluateReturnGuarantee,
  jeonseDepositExample,
  JEONSE_AS_OF,
  JEONSE_EXAMPLE_DEPOSIT_MAN,
} from "./jeonse";
import { Fold } from "./ui";
import { formatDateKoYear, formatManDecimal, formatManDecimalCompact } from "./format";
import { AmountField } from "./amountField";
import { MAX_MONEY_MAN, MAX_MONEY_MESSAGE } from "./inputFx";

const th: CSSProperties = {
  textAlign: "left",
  fontSize: 12,
  color: "var(--muted)",
  fontWeight: 700,
  padding: "8px 8px 8px 0",
  borderBottom: "1px solid var(--line)",
  whiteSpace: "nowrap",
};
const td: CSSProperties = {
  fontSize: 14,
  padding: "12px 8px 12px 0",
  borderBottom: "1px solid var(--line)",
  verticalAlign: "top",
  whiteSpace: "nowrap",
  fontVariantNumeric: "tabular-nums",
};
const small: CSSProperties = {
  fontSize: 12,
  color: "var(--muted)",
  lineHeight: 1.5,
  wordBreak: "keep-all",
};

function statusClass(status: string): string {
  return status === "eligible"
    ? "verdict ok"
    : status === "ineligible"
      ? "verdict danger"
      : "verdict";
}

/** 반환보증 90% 규칙 배지 — 전세 후보·전월세 화면 공용. */
export function ReturnGuaranteeBadge({
  depositMan,
  homePriceMan,
  seniorDebtMan,
}: {
  depositMan?: number;
  homePriceMan?: number;
  seniorDebtMan?: number;
}) {
  const v = evaluateReturnGuarantee({ depositMan, homePriceMan, seniorDebtMan });
  const detail = (
    <>
      {v.message}
      {v.maxDepositMan !== null && v.status !== "check"
        ? ` 가입 가능 보증금 상한 약 ${formatMan(Math.max(0, v.maxDepositMan))}.`
        : ""}
    </>
  );
  return (
    <div
      style={{ margin: v.status === "ineligible" ? "10px 0" : "10px 0 0" }}
      role={v.status === "ineligible" ? "alert" : "status"}
    >
      <span className={statusClass(v.status)}>
        반환보증 90% 규칙 · {v.statusLabel}
        {v.debtRatioPct !== null ? ` · ${v.debtRatioPct}%` : ""}
      </span>
      {v.status === "ineligible" ? (
        // 실제 초과 경고는 접지 않고 그대로 보여준다.
        <p className="section-note" style={{ margin: "8px 0 0" }}>
          {detail}
        </p>
      ) : (
        // 확인 필요·이내 설명은 반복 화면에서 길어지지 않게 접는다(삭제 아님).
        <div style={{ marginTop: 8 }}>
          <Fold
            title="90% 규칙 설명"
            summary={
              v.status === "check"
                ? "입력하면 90% 이내인지 확정"
                : v.maxDepositMan !== null
                  ? `가입 가능 상한 약 ${formatMan(Math.max(0, v.maxDepositMan))}`
                  : "90% 규칙 안"
            }
          >
            <p className="section-note" style={{ margin: 0 }}>
              {detail}
            </p>
          </Fold>
        </div>
      )}
    </div>
  );
}

type NumKey = "jeonseDepositMan" | "jeonseHomePriceMan" | "jeonseSeniorDebtMan";

export function JeonseLoanSection({
  conditions,
  onChange,
  onValidityChange,
  fieldResetKey = 0,
}: {
  conditions: Conditions;
  onChange: (next: Conditions) => void;
  /** 입력 오류 보고 — 내 정보 적용 바 비활성 판단용 */
  onValidityChange?: (fieldId: string, valid: boolean) => void;
  fieldResetKey?: number;
}) {
  const c = resolveConditions(conditions);
  const cashMan = effectiveCashMan(conditions);
  const rows = evaluateJeonseLoans(jeonseInputFromConditions(c));
  const checkCount = rows.filter((r) => r.status === "check").length;
  const ineligibleCount = rows.filter((r) => r.status === "ineligible").length;
  const example = jeonseDepositExample(JEONSE_EXAMPLE_DEPOSIT_MAN);
  const regionLabel =
    c.region === "seoul" ? "서울(수도권)" : c.region === "capital" ? "수도권" : "비수도권";

  const numField = (key: NumKey, label: string, hint: string) => (
    <AmountField
      key={`${key}-${fieldResetKey}`}
      fieldId={key}
      label={label}
      hint={hint}
      unit="만원"
      value={c[key]}
      decimal
      max={MAX_MONEY_MAN}
      maxMessage={MAX_MONEY_MESSAGE}
      eokText={
        c[key] !== undefined && c[key] >= 10_000
          ? formatMan(c[key])
          : undefined
      }
      onChange={(value) => onChange({ ...c, [key]: value })}
      onValidityChange={onValidityChange}
      className="fx-row"
    />
  );

  const combined = combinedIncomeOf(c);
  const sharedChips = [
    c.marriageStatus === "married"
      ? `기혼${c.marriageYears !== undefined ? ` ${c.marriageYears}년` : ""}`
      : c.marriageStatus === "planned"
        ? "결혼 예정"
        : c.marriageStatus === "unmarried"
          ? "미혼"
          : "혼인 미입력",
    c.ageYears !== undefined ? `만 ${c.ageYears}세` : "나이 미입력",
    combined !== undefined ? `합산 ${formatMan(combined)}` : "합산소득 미입력",
    c.netAssetsMan !== undefined ? `순자산 ${formatMan(c.netAssetsMan)}` : "순자산 미입력",
    c.homeCount !== undefined ? `주택 ${c.homeCount}채` : "주택 수 미입력",
  ];

  return (
    <div>
      <p className="section-note" style={{ marginTop: 0 }}>
        상품별 판정 · {regionLabel} 기준 · 자격 정보는 내 정보
        상단에서 입력 (전세대출·정책대출·청년월세 공유)
      </p>
      <div className="chip-row" aria-label="공유 자격 정보">
        {sharedChips.map((chip) => (
          <span key={chip} className="signal-chip">
            {chip}
          </span>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <p className="field-label" style={{ marginTop: 0 }}>
          보증금 {formatMan(JEONSE_EXAMPLE_DEPOSIT_MAN)} 예시 — 상품별 분리
          <span className="field-hint">같은 보증금이어도 상품이 다르면 현금·월이자가 달라요</span>
        </p>
        <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7, fontSize: 15 }}>
          <li>
            서울시 신혼 이자지원(서울 전용, 예시 금리 {example.seoul.exampleRatePct}%): 현금{" "}
            {formatMan(example.seoul.requiredCashMan ?? 0)} · 월 약{" "}
            {formatManDecimal(example.seoul.monthlyInterestExampleMan)}
          </li>
          <li>
            신혼부부전용 버팀목(자격 가능 시, 예시 금리 2.9%): 현금{" "}
            {formatMan(example.newlywed.requiredCashMan ?? 0)} · 월{" "}
            {formatManDecimal(example.newlywed.monthlyInterestExampleMan)}
          </li>
          <li>
            은행 전세대출(예시 금리 {example.bank.exampleRatePct}%): 현금{" "}
            {formatMan(example.bank.requiredCashMan ?? 0)} · 월{" "}
            {formatManDecimal(example.bank.monthlyInterestExampleMan)}
          </li>
        </ul>
      </div>

      {numField("jeonseDepositMan", "이사 갈 집 보증금", "상품별 보증금 상한·대출액 계산")}
      {numField(
        "jeonseHomePriceMan",
        "주택가격",
        "전세가율·반환보증 90% 규칙용. 빌라는 공시가격 140%가 기준이 될 수 있어요",
      )}
      {numField(
        "jeonseSeniorDebtMan",
        "선순위채권",
        "근저당 등. 없으면 0을 입력해야 90% 규칙이 확정돼요",
      )}

      <ReturnGuaranteeBadge
        depositMan={c.jeonseDepositMan}
        homePriceMan={c.jeonseHomePriceMan}
        seniorDebtMan={c.jeonseSeniorDebtMan}
      />

      <p className="scroll-hint">표는 옆으로 밀어 보기 →</p>
      <div className="table-scroll">
        <table
          className="jeonse-table"
          style={{ borderCollapse: "collapse", width: "100%", minWidth: 620 }}
          aria-label="전세대출 상품별 판정"
        >
          <thead>
            <tr>
              <th style={th}>상품</th>
              <th style={th}>판정</th>
              <th style={th}>대출액</th>
              <th style={th}>필요현금</th>
              <th style={th}>월 이자</th>
              <th style={th}>반환보증료 추정(2년)</th>
              <th style={th}>전세가율</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td style={{ ...td, whiteSpace: "normal", minWidth: 130 }}>
                  <strong>{r.name}</strong>
                  <div style={small}>
                    {r.scopeLabel} · 보증금 {Math.round(r.loanRatio * 100)}%·최대{" "}
                    {formatMan(r.loanCapMan)}
                    {r.depositCapMan !== null
                      ? ` · 보증금 상한 ${formatMan(r.depositCapMan)}`
                      : ""}
                    <br />
                    금리 연{" "}
                    {r.rateLowPct === r.rateHighPct
                      ? r.rateLowPct
                      : `${r.rateLowPct}~${r.rateHighPct}`}
                    %
                    {r.exampleRatePct !== null
                      ? ` (${r.rateFromIncome ? "내 소득 기준" : "예시"} ${r.exampleRatePct}%)`
                      : ""}
                  </div>
                </td>
                <td style={td}>
                  <span className={statusClass(r.status)}>{r.statusLabel}</span>
                </td>
                <td style={td}>{r.loanMan !== null ? formatMan(r.loanMan) : "보증금 입력"}</td>
                <td style={td}>
                  {r.requiredCashMan !== null ? (
                    <>
                      {formatMan(r.requiredCashMan)}
                      <div style={small}>
                        {r.requiredCashMan <= cashMan
                          ? `보유현금 ${formatMan(cashMan)} 안`
                          : `보유현금보다 ${formatMan(r.requiredCashMan - cashMan)} 부족`}
                      </div>
                    </>
                  ) : (
                    "-"
                  )}
                </td>
                <td style={td}>
                  {r.monthlyInterestLowMan !== null ? (
                    <>
                      {formatManDecimalCompact(r.monthlyInterestLowMan)}~{formatManDecimal(r.monthlyInterestHighMan)}
                      {r.monthlyInterestExampleMan !== null && (
                        <div style={small}>
                          {r.rateFromIncome ? "내 소득 기준" : "예시"} {formatManDecimal(r.monthlyInterestExampleMan)}
                        </div>
                      )}
                    </>
                  ) : (
                    "-"
                  )}
                </td>
                <td style={td}>
                  {r.guaranteeFee2yLowMan !== null
                    ? `${formatManDecimalCompact(r.guaranteeFee2yLowMan)}~${formatManDecimal(r.guaranteeFee2yHighMan)}`
                    : "-"}
                </td>
                <td style={td}>
                  {r.jeonseRatioPct !== null ? `${r.jeonseRatioPct}%` : "주택가격 입력"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div style={{ marginTop: 12 }}>
        <Fold
          title="상품 판정 사유"
          summary={`확인 필요 ${checkCount}개 · 불가 ${ineligibleCount}개`}
        >
          <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.65, fontSize: 14 }}>
            {rows.map((r) => (
              <li key={r.id}>
                <strong>
                  {r.name} {r.statusLabel}
                </strong>{" "}
                — {r.reasons.join(" · ")}
              </li>
            ))}
          </ul>
        </Fold>
      </div>

      <p className="section-note">
        승인 보장이 아니므로 신청 전 주택도시기금·취급은행 재확인이 필요합니다.
      </p>
      <Fold title="기준일·제외 항목" summary={`${formatDateKoYear(JEONSE_AS_OF)} 기준`}>
        <p className="section-note" style={{ margin: 0 }}>
          {formatDateKoYear(JEONSE_AS_OF)} 기준 · 필요현금은 중개·이사·보증료 제외 · 은행 금리는 예시 구간
        </p>
      </Fold>
    </div>
  );
}
