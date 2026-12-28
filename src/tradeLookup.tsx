// 실거래 자동 조회 UI: 후보 추가 미리보기와 후보 상세에서 함께 쓴다.
// 조회는 POST /api/trades (게스트 허용). 키가 없으면 서버 안내를 그대로 보여주고
// 수동 입력은 그대로 쓸 수 있게 둔다.

import { useState, type CSSProperties } from "react";
import { formatMan } from "./calc";
import { formatDateShortYear } from "./format";
import {
  fetchTrades,
  formatGapPct,
  formatTradeFailure,
  isNonApartmentName,
  pickReferenceTrade,
  tradeGapPct,
  tradeMatchWarnings,
  TradesError,
  type Trade,
  type TradeMatchInfo,
  type TradesResult,
} from "./trades";
import { fetchedDateLabel } from "./freshness";

const thStyle: CSSProperties = {
  textAlign: "left",
  fontSize: 12,
  color: "var(--muted)",
  fontWeight: 600,
  padding: "8px 8px 8px 0",
  borderBottom: "1px solid var(--line)",
  whiteSpace: "nowrap",
};
const tdStyle: CSSProperties = {
  fontSize: 14,
  padding: "12px 8px 12px 0",
  borderBottom: "1px solid var(--line)",
  verticalAlign: "top",
  whiteSpace: "nowrap",
};

/** 실거래 표. 기준 거래(면적 ±3㎡ 내 최신)에는 "기준" 표시를 단다. */
export function TradesTable({
  trades,
  priceMan,
  areaSqm,
}: {
  trades: Trade[];
  priceMan: number;
  areaSqm: number;
}) {
  const reference = pickReferenceTrade(trades, areaSqm);
  return (
    <div className="table-scroll"><p className="scroll-hint" style={{ position: "sticky", left: 0 }}>표는 옆으로 밀어 보기 →</p>
      <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 430 }}>
        <thead>
          <tr>
            <th style={thStyle}>계약일</th>
            <th style={thStyle}>층</th>
            <th style={thStyle}>가격</th>
            <th style={thStyle}>전용</th>
            <th style={thStyle}>호가·실거래 차이</th>
            <th style={thStyle}>단지</th>
          </tr>
        </thead>
        <tbody>
          {trades.map((t, i) => {
            const gap = tradeGapPct(priceMan, t.priceMan);
            const isReference = reference === t;
            return (
              <tr key={`${t.date}-${t.floor ?? ""}-${t.priceMan}-${t.areaSqm}-${i}`}>
                <td style={tdStyle}>{formatDateShortYear(t.date)}</td>
                <td style={tdStyle}>{t.floor !== null ? `${t.floor}층` : "-"}</td>
                <td style={{ ...tdStyle, fontWeight: 700 }}>{formatMan(t.priceMan)}</td>
                <td style={tdStyle}>{t.areaSqm > 0 ? `${t.areaSqm}㎡` : "-"}</td>
                <td
                  style={{
                    ...tdStyle,
                    color: gap !== null && gap > 0 ? "var(--red)" : "var(--muted)",
                    fontWeight: gap !== null ? 700 : 400,
                  }}
                >
                  {gap !== null ? formatGapPct(gap) : "-"}
                </td>
                <td
                  style={{
                    ...tdStyle,
                    whiteSpace: "normal",
                    color: "var(--muted)",
                    fontSize: 13,
                  }}
                >
                  {t.aptNm}
                  {t.dong ? ` · ${t.dong}` : ""}
                  {t.buildYear ? ` · ${t.buildYear}년` : ""}
                  {isReference
                    ? areaSqm > 0 &&
                      (t.areaSqm <= 0 || Math.abs(t.areaSqm - areaSqm) > 3)
                      ? " · 기준(면적 다름)"
                      : " · 기준"
                    : ""}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export interface TradeLookupProps {
  name: string;
  district?: string;
  address?: string;
  priceMan: number;
  areaSqm: number;
  /** 이미 저장된 조회 결과가 있으면 처음부터 표로 보여준다. */
  initialTrades?: Trade[];
  initialFetchedAt?: string;
  initialMatch?: TradeMatchInfo;
  /** 조회 성공 시 호출. 후보 추가는 저장용, 상세는 후보 갱신용. */
  onResult?: (result: TradesResult, reference: Trade | null) => void;
  /** 결과를 저장하지 않는 화면(시드 후보 상세 등)에서 임시 표시 안내를 단다. */
  temporaryNote?: boolean;
}

type LookupState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; result: TradesResult }
  | { kind: "error"; message: string; code: string; detail: string };

export function TradeLookup({
  name,
  district,
  address,
  priceMan,
  areaSqm,
  initialTrades,
  initialFetchedAt,
  initialMatch,
  onResult,
  temporaryNote,
}: TradeLookupProps) {
  const [state, setState] = useState<LookupState>(() =>
    initialTrades && initialTrades.length > 0
      ? {
          kind: "done",
          result: {
            trades: initialTrades,
            source: "국토교통부 아파트 매매 실거래가 상세 자료 (공공데이터포털)",
            fetchedAt: initialFetchedAt ?? "",
            lawdCd: "",
            months: 12,
            ...(initialMatch ? { match: initialMatch } : {}),
          },
        }
      : { kind: "idle" },
  );

  const [months, setMonths] = useState(12);
  const lookup = async () => {
    setState({ kind: "loading" });
    try {
      const result = await fetchTrades({
        name: name.trim(),
        district: district || undefined,
        address: address || undefined,
        months,
      });
      setState({ kind: "done", result });
      onResult?.(result, pickReferenceTrade(result.trades, areaSqm));
    } catch (err) {
      setState({
        kind: "error",
        message:
          err instanceof TradesError
            ? err.message
            : "실거래를 조회하지 못했어요. 실거래를 직접 입력하면 계산은 그대로 돼요.",
        code: err instanceof TradesError ? err.code : "TRADE_FETCH_FAILED",
        detail:
          err instanceof TradesError ? formatTradeFailure(err.reason) : "",
      });
    }
  };

  const canLookup = name.trim().length >= 2 && state.kind !== "loading";

  const warnings =
    state.kind === "done"
      ? tradeMatchWarnings({ result: state.result, name, areaSqm })
      : isNonApartmentName(name)
        ? [
            "아파트 실거래만 조회돼요. 연립·빌라·다세대는 이 조회에 나오지 않을 수 있어 실거래 직접 입력이 필요해요.",
          ]
        : [];
  return (
    <div>
      <div className="chip-row" role="group" aria-label="조회 기간">
        {[6, 12, 24].map((m) => (
          <button
            key={m}
            type="button"
            className={months === m ? "chip on" : "chip"}
            aria-pressed={months === m}
            onClick={() => setMonths(m)}
          >
            최근 {m}개월
          </button>
        ))}
      </div>
      <div className="find-links">
        <button
          type="button"
          className="btn"
          disabled={!canLookup}
          onClick={lookup}
          aria-label="실거래 자동 조회"
        >
          {state.kind === "loading" ? "실거래 조회 중…" : "실거래 자동 조회"}
        </button>
        <span className="section-note" role="status">
          {name.trim().length < 2
            ? "단지명 입력 필요"
            : state.kind === "done"
              ? `최근 ${state.result.months}개월 ${state.result.trades.length}건`
              : `최근 ${months}개월 국토교통부 신고자료`}
        </span>
      </div>

      {state.kind === "error" && (
        <div className="dup-box" role="alert">
          <p className="section-note" style={{ margin: 0 }}>
            {state.message}
            {state.code === "TRADE_KEY_NOT_SET"
              ? " 자동 조회가 켜지기 전까지는 수동 입력이 그대로 동작해요."
              : ""}
          </p>
          {state.detail && state.detail !== state.message && (
            <p className="section-note" style={{ margin: "8px 0 0" }}>
              {state.detail}
            </p>
          )}
        </div>
      )}

      {state.kind === "done" && state.result.warnings && (
        <p className="section-note" role="status">
          일부 기간 조회가 안 돼 부분 결과만 보여요. 기간을 넓히거나 잠시 뒤
          다시 조회하면 전체를 볼 수 있어요.
        </p>
      )}

      {warnings.length > 0 && (
        <div className="dup-box" role="alert">
          {warnings.map((w) => (
            <p key={w} className="section-note" style={{ margin: 0 }}>
              {w}
            </p>
          ))}
        </div>
      )}

      {state.kind === "done" && state.result.trades.length === 0 && (
        <p className="section-note" role="status">
          최근 {state.result.months}개월 신고된 거래를 찾지 못했어요. 단지명과
          주소(구·동) 확인 또는 조회 기간 확대 필요.
        </p>
      )}

      {state.kind === "done" && state.result.trades.length > 0 && (
        <>
          <TradesTable trades={state.result.trades} priceMan={priceMan} areaSqm={areaSqm} />
          <p className="section-note" style={{ marginTop: 8 }}>
            출처: {state.result.source}
            {state.result.fetchedAt
              ? ` · ${fetchedDateLabel(state.result.fetchedAt, state.result.stale)}`
              : ""}
            {temporaryNote ? " · 이 결과는 이 화면에서만 보여요(저장 안 됨)" : ""}
          </p>
        </>
      )}

      <p className="section-note">최근 거래는 신고 지연으로 빠질 수 있어요 · 해제 거래 제외</p>
    </div>
  );
}
