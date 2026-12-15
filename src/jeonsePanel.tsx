// 전세대출 개인별 판정 UI — 내 조건 탭 접힘 섹션 + 반환보증 90% 배지.
// 판정·숫자는 src/jeonse.ts 순수 함수가 단일 원천이다.
import type { CSSProperties } from "react";
import {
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
  JEONSE_SOURCE,
  type MarriageStatus,
} from "./jeonse";
import { Fold } from "./ui";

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
  padding: "10px 8px 10px 0",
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
        <p className="section-note" style={{ margin: "6px 0 0" }}>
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

type NumKey =
  | "marriageYears"
  | "ageYears"
  | "combinedIncomeMan"
  | "netAssetsMan"
  | "homeCount"
  | "jeonseDepositMan"
  | "jeonseHomePriceMan"
  | "jeonseSeniorDebtMan";

export function JeonseLoanSection({
  conditions,
  onChange,
}: {
  conditions: Conditions;
  onChange: (next: Conditions) => void;
}) {
  const c = resolveConditions(conditions);
  const rows = evaluateJeonseLoans(jeonseInputFromConditions(c));
  const checkCount = rows.filter((r) => r.status === "check").length;
  const ineligibleCount = rows.filter((r) => r.status === "ineligible").length;
  const example = jeonseDepositExample(33_000);
  const regionLabel =
    c.region === "seoul" ? "서울(수도권)" : c.region === "capital" ? "수도권" : "비수도권";

  const setNum = (key: NumKey) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(/[^0-9.]/g, "");
    const value = raw === "" ? undefined : Number(raw);
    onChange({
      ...c,
      [key]: value !== undefined && Number.isFinite(value) ? value : undefined,
    });
  };

  const numField = (
    key: NumKey,
    label: string,
    hint: string,
    unit: string,
    money = false,
  ) => (
    <label key={key} className="field">
      <span className="field-label">
        {label}
        <span className="field-hint">{hint}</span>
      </span>
      <span className="field-input">
        <input
          type="number"
          inputMode="decimal"
          min={0}
          value={c[key] ?? ""}
          placeholder="미입력"
          onChange={setNum(key)}
          aria-label={`${label} (${unit})`}
        />
        <span className="field-unit">{unit}</span>
        {money && (
          <span className="field-eok">
            {c[key] !== undefined ? formatMan(c[key]) : "-"}
          </span>
        )}
      </span>
    </label>
  );

  const marriageChips: { label: string; value: MarriageStatus | undefined }[] = [
    { label: "미입력", value: undefined },
    { label: "결혼 예정", value: "planned" },
    { label: "기혼", value: "married" },
    { label: "미혼", value: "unmarried" },
  ];

  return (
    <div>
      <p className="section-note" style={{ marginTop: 0 }}>
        상품마다 자격·한도가 달라 섞지 않고 따로 판정해요. 지역 기준: {regionLabel}
        {c.region === "other"
          ? " — 버팀목 한도는 비수도권 값이에요."
          : " — 버팀목 한도는 수도권 값이에요."}
      </p>
      <Fold
        title="상품별 비율·한도·소득 재사용"
        summary="서울 90%·3억 · 신혼 80%·2.5억 · 은행 80%·4억"
      >
        <p className="section-note" style={{ margin: 0 }}>
          서울시 이자지원(서울 전용·보증금 90%·최대 3억), 신혼 버팀목(80%·수도권 최대
          2.5억), 은행(80%·최대 4억)을 섞지 않고 따로 판정해요. 신청인 소득은 위 연 소득(
          {formatMan(c.incomeMan)})을 재사용해요. 지역 기준: {regionLabel}
          {c.region === "other"
            ? " — 버팀목 한도는 비수도권 값이에요."
            : " — 버팀목 한도는 수도권 값이에요."}
        </p>
      </Fold>

      <div className="card" style={{ marginBottom: 12 }}>
        <p className="field-label" style={{ marginTop: 0 }}>
          보증금 3.3억 예시 — 상품별 분리
          <span className="field-hint">같은 보증금이어도 상품이 다르면 현금·월이자가 달라요</span>
        </p>
        <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7, fontSize: 15 }}>
          <li>
            서울시 신혼 이자지원(서울 전용, 자격 확인 필요): 현금{" "}
            {formatMan(example.seoul.requiredCashMan ?? 0)} · 월 약{" "}
            {example.seoul.monthlyInterestExampleMan}만원
          </li>
          <li>
            신혼부부전용 버팀목(자격 가능 시, 예시 금리 2.9%): 현금{" "}
            {formatMan(example.newlywed.requiredCashMan ?? 0)} · 월{" "}
            {example.newlywed.monthlyInterestExampleMan}만원
          </li>
          <li>
            은행 전세대출(예시 금리 4.6%): 현금{" "}
            {formatMan(example.bank.requiredCashMan ?? 0)} · 월{" "}
            {example.bank.monthlyInterestExampleMan}만원
          </li>
        </ul>
      </div>

      <p className="field-label">
        혼인 상태
        <span className="field-hint">신혼 버팀목·서울시 이자지원 판정용</span>
      </p>
      <div className="chip-row" role="group" aria-label="혼인 상태">
        {marriageChips.map((chip) => (
          <button
            key={chip.label}
            type="button"
            className={c.marriageStatus === chip.value ? "chip on" : "chip"}
            aria-pressed={c.marriageStatus === chip.value}
            onClick={() => onChange({ ...c, marriageStatus: chip.value })}
          >
            {chip.label}
          </button>
        ))}
      </div>
      {c.marriageStatus === "married" &&
        numField("marriageYears", "혼인기간", "신혼 버팀목은 혼인 7년 이내", "년")}
      {numField("ageYears", "나이", "청년전용은 만 19~34세", "세")}
      {numField(
        "combinedIncomeMan",
        "부부합산 소득",
        "일반·청년 5,000만 / 신혼 7,500만(신청인 5,000만 이하 예외) / 서울시 1.3억 상한",
        "만원",
        true,
      )}
      {numField("netAssetsMan", "순자산", "버팀목 상한 3.45억", "만원", true)}
      {numField("homeCount", "주택 수", "1채 이상이면 정책 전세대출 불가 쪽", "채")}
      {numField("jeonseDepositMan", "전세 보증금", "상품별 보증금 상한·대출액 계산", "만원", true)}
      {numField(
        "jeonseHomePriceMan",
        "주택가격",
        "전세가율·반환보증 90% 규칙용. 빌라는 공시가격 140%가 기준이 될 수 있어요",
        "만원",
        true,
      )}
      {numField(
        "jeonseSeniorDebtMan",
        "선순위채권",
        "근저당 등. 없으면 0을 입력해야 90% 규칙이 확정돼요",
        "만원",
        true,
      )}

      <ReturnGuaranteeBadge
        depositMan={c.jeonseDepositMan}
        homePriceMan={c.jeonseHomePriceMan}
        seniorDebtMan={c.jeonseSeniorDebtMan}
      />

      <p className="scroll-hint">표는 옆으로 밀어 볼 수 있어요 →</p>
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
                    금리 연 {r.rateLowPct}~{r.rateHighPct}%
                    {r.exampleRatePct !== null ? ` (예시 ${r.exampleRatePct}%)` : ""}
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
                        {r.requiredCashMan <= c.cashMan
                          ? `보유현금 ${formatMan(c.cashMan)} 안`
                          : `보유현금보다 ${formatMan(r.requiredCashMan - c.cashMan)} 부족`}
                      </div>
                    </>
                  ) : (
                    "-"
                  )}
                </td>
                <td style={td}>
                  {r.monthlyInterestLowMan !== null ? (
                    <>
                      {r.monthlyInterestLowMan}~{r.monthlyInterestHighMan}만원
                      {r.monthlyInterestExampleMan !== null && (
                        <div style={small}>예시 {r.monthlyInterestExampleMan}만원</div>
                      )}
                    </>
                  ) : (
                    "-"
                  )}
                </td>
                <td style={td}>
                  {r.guaranteeFee2yLowMan !== null
                    ? `${r.guaranteeFee2yLowMan}~${r.guaranteeFee2yHighMan}만원`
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
          <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.65, fontSize: 14 }}>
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
        승인 보장이 아니니 신청 전 주택도시기금·취급은행에서 재확인하세요.
      </p>
      <Fold
        title="금리 기준일·출처·공식·제외 항목"
        summary={`${JEONSE_AS_OF} 기준 · 필요현금 제외 항목`}
      >
        <p className="section-note" style={{ margin: 0 }}>
          금리 기준일 {JEONSE_AS_OF} · 출처: {JEONSE_SOURCE}. 은행 금리는 고정값이 아니라
          예시 구간(연 4.4~4.9%, 예시 4.6%)이에요. 필요현금은 보증금−대출액으로
          중개보수·이사비·보증료를 뺐어요. 반환보증료는 HUG 연 0.097~0.211%×보증금×2년
          추정이고, 대출 보증과 반환보증은 별개예요. 승인 보장이 아니니 신청 전
          주택도시기금·취급은행에서 재확인하세요.
        </p>
      </Fold>
    </div>
  );
}
