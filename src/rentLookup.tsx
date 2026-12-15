// 전월세 실거래 조회 UI: 후보 추가·후보 상세·단지 제안 상세에서 함께 쓴다.
// 조회는 POST /api/rents (게스트 허용). 활용신청 전이면 서버가
// status="not_registered"로 신청 안내를 주므로 그대로 보여준다.

import { useState, type CSSProperties } from "react";
import { formatMan } from "./calc";
import {
  fetchRents,
  summarizeRents,
  SupplyError,
  type RentsResult,
} from "./rents";
import { isNonApartmentName } from "./trades";
import { ReturnGuaranteeBadge } from "./jeonsePanel";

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
  padding: "10px 8px 10px 0",
  borderBottom: "1px solid var(--line)",
  verticalAlign: "top",
  whiteSpace: "nowrap",
};

type LookupState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; result: RentsResult }
  | { kind: "error"; message: string };

export interface RentLookupProps {
  name: string;
  district?: string;
  address?: string;
  /** 전세가율 기준가(호가 또는 실거래, 만원). 없으면 비율 없이 보증금만 보여준다. */
  basePriceMan?: number;
  areaSqm?: number;
}

export function RentLookup({
  name,
  district,
  address,
  basePriceMan,
  areaSqm,
}: RentLookupProps) {
  const [state, setState] = useState<LookupState>({ kind: "idle" });
  const [months, setMonths] = useState(12);

  const lookup = async () => {
    setState({ kind: "loading" });
    try {
      const result = await fetchRents({
        name: name.trim(),
        district: district || undefined,
        address: address || undefined,
        months,
      });
      setState({ kind: "done", result });
    } catch (err) {
      setState({
        kind: "error",
        message:
          err instanceof SupplyError
            ? err.message
            : "전월세 실거래를 조회하지 못했어요. 잠시 후 다시 시도해 주세요.",
      });
    }
  };

  const canLookup = name.trim().length >= 2 && state.kind !== "loading";
  const result = state.kind === "done" ? state.result : null;
  const summary = result
    ? summarizeRents(result.rents, { areaSqm, basePriceMan })
    : null;
  const matchWarnings: string[] = [];
  if (result && result.status === "ok" && result.rents.length > 0) {
    if (result.match?.kind === "partial") {
      matchWarnings.push(
        `단지명이 정확히 같은 계약을 못 찾아 이름이 비슷한 단지(${result.match.matchedNames.join(", ")}) 계약을 보여줘요. 같은 단지인지 확인하세요.`,
      );
    }
    if (result.match?.dongStatus === "mismatch") {
      matchWarnings.push(
        `주소 법정동(${result.match.requestedDong}) 계약이 없어 다른 동(${result.match.tradeDongs.join(", ")}) 계약을 보여줘요. 같은 단지인지 확인하세요.`,
      );
    }
  }

  return (
    <div>
      <div className="chip-row" role="group" aria-label="전월세 조회 기간">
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
          aria-label="전월세 실거래 조회"
        >
          {state.kind === "loading" ? "전월세 조회 중…" : "전월세 실거래 조회"}
        </button>
        <span className="section-note" role="status">
          {name.trim().length < 2
            ? "단지명을 먼저 입력하세요"
            : result && result.status === "ok"
              ? `최근 ${result.months}개월 ${result.rents.length}건`
              : `최근 ${months}개월 국토교통부 전월세 신고자료`}
        </span>
      </div>

      {isNonApartmentName(name) && (
        <p className="section-note">
          아파트 전월세만 조회돼요. 연립·빌라·다세대는 이 조회에 나오지 않을 수 있어요.
        </p>
      )}

      {state.kind === "error" && (
        <div className="dup-box" role="alert">
          <p className="section-note" style={{ margin: 0 }}>{state.message}</p>
        </div>
      )}

      {result && result.status !== "ok" && (
        <p className="section-note" role="status">
          {result.note ??
            "전월세 실거래는 공공데이터 활용신청이 필요해요. 신청이 끝나면 이 자리에 바로 표시돼요."}{" "}
          <a href={result.applyUrl} target="_blank" rel="noreferrer">
            아파트 전월세 실거래 활용신청
          </a>
        </p>
      )}

      {result && result.status === "ok" && result.warnings && (
        <p className="section-note" role="status">
          일부 기간 조회가 안 돼 부분 결과만 보여요. 기간을 넓히거나 잠시 후 다시 조회해 보세요.
        </p>
      )}

      {matchWarnings.length > 0 && (
        <div className="dup-box" role="alert">
          {matchWarnings.map((w) => (
            <p key={w} className="section-note" style={{ margin: 0 }}>{w}</p>
          ))}
        </div>
      )}

      {result && result.status === "ok" && result.rents.length === 0 && (
        <p className="section-note" role="status">
          최근 {result.months}개월 신고된 전월세 계약을 찾지 못했어요. 단지명과
          주소(구·동)가 맞는지 확인하거나 조회 기간을 넓혀 보세요.
        </p>
      )}

      {result && summary && result.rents.length > 0 && (
        <>
          <div className="stat-3col sheet-stats">
            <div>
              <p className="stat-label">전세 중앙값</p>
              <p className="stat-num nowrap">
                {summary.medianJeonseMan !== null
                  ? formatMan(summary.medianJeonseMan)
                  : "표본 없음"}
              </p>
              <p className="stat-note">
                전세 {summary.jeonseCount}건
                {summary.jeonseNewCount > 0 && summary.jeonseNewCount < summary.jeonseCount
                  ? ` (신규 ${summary.jeonseNewCount}건 기준)`
                  : ""}
              </p>
            </div>
            <div>
              <p className="stat-label">전세가율</p>
              <p className="stat-num nowrap">
                {summary.jeonseRatioPct !== null ? `${summary.jeonseRatioPct}%` : "기준가 없음"}
              </p>
              <p className="stat-note">
                {basePriceMan && basePriceMan > 0
                  ? `기준가 ${formatMan(basePriceMan)} 대비`
                  : "호가·실거래 입력 시 계산"}
              </p>
            </div>
            <div>
              <p className="stat-label">갭(기준가−전세)</p>
              <p className="stat-num nowrap">
                {summary.gapMan !== null ? formatMan(summary.gapMan) : "-"}
              </p>
              <p className="stat-note">
                {summary.latestJeonse
                  ? `최근 전세 ${summary.latestJeonse.date} ${formatMan(summary.latestJeonse.depositMan)}`
                  : "최근 전세 없음"}
              </p>
            </div>
          </div>
          {summary.medianJeonseMan !== null && (
            <ReturnGuaranteeBadge
              depositMan={summary.medianJeonseMan}
              homePriceMan={basePriceMan}
            />
          )}
          {summary.medianMonthlyRentMan !== null && (
            <p className="section-note">
              월세 {summary.wolseCount}건 · 보증금 중앙값{" "}
              {summary.medianWolseDepositMan !== null
                ? formatMan(summary.medianWolseDepositMan)
                : "-"}{" "}
              · 월세 중앙값 {formatMan(summary.medianMonthlyRentMan)}
            </p>
          )}
          {summary.signals.length > 0 && (
            <div className="chip-row">
              {summary.signals.map((s) => (
                <span key={s} className="signal-chip">{s}</span>
              ))}
            </div>
          )}
          <div className="table-scroll"><p className="scroll-hint" style={{ position: "sticky", left: 0 }}>표는 옆으로 밀어 볼 수 있어요 →</p>
            <table style={{ borderCollapse: "collapse", width: "100%", minWidth: 430 }}>
              <thead>
                <tr>
                  <th style={thStyle}>계약일</th>
                  <th style={thStyle}>구분</th>
                  <th style={thStyle}>보증금</th>
                  <th style={thStyle}>월세</th>
                  <th style={thStyle}>전용</th>
                  <th style={thStyle}>단지</th>
                </tr>
              </thead>
              <tbody>
                {result.rents.slice(0, 10).map((r, i) => (
                  <tr key={`${r.date}-${r.floor ?? ""}-${r.depositMan}-${r.monthlyRentMan}-${i}`}>
                    <td style={tdStyle}>{r.date}</td>
                    <td style={tdStyle}>
                      {r.monthlyRentMan > 0 ? "월세" : "전세"}
                      {r.contractType ? ` · ${r.contractType}` : ""}
                      {r.floor !== null ? ` · ${r.floor}층` : ""}
                    </td>
                    <td style={{ ...tdStyle, fontWeight: 700 }}>{formatMan(r.depositMan)}</td>
                    <td style={tdStyle}>
                      {r.monthlyRentMan > 0 ? formatMan(r.monthlyRentMan) : "-"}
                    </td>
                    <td style={tdStyle}>{r.areaSqm > 0 ? `${r.areaSqm}㎡` : "-"}</td>
                    <td
                      style={{
                        ...tdStyle,
                        whiteSpace: "normal",
                        color: "var(--muted)",
                        fontSize: 13,
                      }}
                    >
                      {r.aptNm}
                      {r.dong ? ` · ${r.dong}` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.rents.length > 10 && (
            <p className="section-note">최근 10건만 표로 보여줘요. 요약은 전체 {result.rents.length}건 기준이에요.</p>
          )}
          <p className="section-note" style={{ marginTop: 8 }}>
            출처: {result.source}
            {result.fetchedAt ? ` · 조회 ${result.fetchedAt.slice(0, 10)}` : ""}
          </p>
        </>
      )}

      <p className="section-note">
        신고 지연 고지: 최근 1~2개월 계약은 아직 신고되지 않아 보이지 않을 수 있어요.
        갱신 계약은 보증금이 과거 수준일 수 있어 중앙값은 신규 계약을 우선해요.
      </p>
    </div>
  );
}
