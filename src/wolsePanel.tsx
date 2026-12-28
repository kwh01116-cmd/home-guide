// 월세 화면 — 월 총비용·전세 비교·청년 월세 지원 간이 판정.
// 판정·숫자는 src/wolseCalc.ts 순수 함수가 단일 원천이다.
// 시군구별 월세 통계는 백엔드 집계 API(POST /api/wolse, src/wolse.ts)가
// 응답할 때만 덧붙이고, 없거나 실패해도 입력 기반 계산으로 완결된다.
import { useState, type CSSProperties } from "react";
import { combinedIncomeOf, formatMan, resolveConditions, type Conditions } from "./calc";
import {
  compareWolseJeonse,
  evaluateWolseSupport,
  LEGAL_CONVERSION_CAP_PCT,
  LEGAL_CONVERSION_NOTE,
  WOLSE_AS_OF,
} from "./wolseCalc";
import {
  fetchWolseStats,
  WolseError,
  type WolseStatsResult,
} from "./wolse";
import { entryByName, SIDO_LABEL, sidoFromRegionLabel } from "./regions";
import { Fold } from "./ui";
import { formatDateKoYear, formatManDecimal } from "./format";
import { AmountField } from "./amountField";
import { MAX_MONEY_MAN, MAX_MONEY_MESSAGE } from "./inputFx";
import { JEONSE_EXAMPLE_DEPOSIT_MAN } from "./jeonse";
import { JEONSE_BANK } from "./jeonseCalc";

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

type StatsState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; result: WolseStatsResult }
  | { kind: "error"; message: string };

export function WolsePanel({ conditions }: { conditions: Conditions }) {
  const c = resolveConditions(conditions);
  // 입력 기본값은 예시값이다. 전세 보증금만 내 정보 입력이 있으면 재사용한다.
  const [depositMan, setDepositMan] = useState(5_000);
  const [rentMan, setRentMan] = useState(60);
  const [jeonseDepositMan, setJeonseDepositMan] = useState(
    c.jeonseDepositMan !== undefined && c.jeonseDepositMan > 0
      ? c.jeonseDepositMan
      : JEONSE_EXAMPLE_DEPOSIT_MAN,
  );
  const [fundingRatePct, setFundingRatePct] = useState(JEONSE_BANK.exampleRatePct);
  const [stats, setStats] = useState<StatsState>({ kind: "idle" });

  const cmp = compareWolseJeonse({
    wolseDepositMan: depositMan,
    monthlyRentMan: rentMan,
    jeonseDepositMan,
    fundingRatePct,
  });
  const support = evaluateWolseSupport({
    region: c.region,
    ageYears: c.ageYears,
    incomeMan: c.incomeMan > 0 ? c.incomeMan : undefined,
    combinedIncomeMan: combinedIncomeOf(c),
    marriageStatus: c.marriageStatus,
    netAssetsMan: c.netAssetsMan,
    homeCount: c.homeCount,
    depositMan,
    monthlyRentMan: rentMan,
  });
  const anySupportPossible = support.some((r) => r.status !== "ineligible");
  const supportCheckCount = support.filter((r) => r.status === "check").length;
  const supportIneligibleCount = support.filter(
    (r) => r.status === "ineligible",
  ).length;
  const supportMonthly = Math.min(20, rentMan);

  const numField = (
    label: string,
    hint: string,
    value: number,
    set: (v: number) => void,
    unit: string,
    money = false,
  ) => (
    <AmountField
      label={label}
      hint={hint}
      unit={unit}
      value={value}
      emptyValue={0}
      decimal
      max={money ? MAX_MONEY_MAN : 100}
      maxMessage={
        money ? MAX_MONEY_MESSAGE : "100%/년을 넘게 입력할 수 없어요."
      }
      eokText={money && value >= 10_000 ? formatMan(value) : undefined}
      onChange={(v) => set(v ?? 0)}
      className="fx-row"
    />
  );

  // 선택 지역 라벨을 그대로 조회 범위로 바꾼다. "과천시"·"목포시"처럼
  // 구로 끝나지 않는 시군구와 "부산 전역"도 서울 전역으로 새지 않는다.
  const wholeSido = c.districtName
    ? sidoFromRegionLabel(c.districtName)
    : undefined;
  const selectedDistricts = (c.districtName ?? "")
    .split("·")
    .map((name) => entryByName(name.trim())?.name)
    .filter((name): name is string => Boolean(name));
  const statsScopeLabel = wholeSido
    ? `${SIDO_LABEL[wholeSido]} 전역`
    : selectedDistricts.length
      ? selectedDistricts.join("·")
      : "서울 전역";
  const loadStats = async () => {
    setStats({ kind: "loading" });
    try {
      const result = await fetchWolseStats({
        // 지역을 안 골랐으면 서울 전역이 화면 기본값이다. 서버의 조용한
        // 기본값에 기대지 않고 명시해서 보낸다(B3).
        sido: wholeSido ?? (selectedDistricts.length ? undefined : "seoul"),
        districts: selectedDistricts.length ? selectedDistricts : undefined,
        months: selectedDistricts.length ? 6 : 2,
      });
      setStats({ kind: "done", result });
    } catch (err) {
      setStats({
        kind: "error",
        message:
          err instanceof WolseError
            ? err.message
            : "월세 실거래 집계를 조회하지 못했어요. 위 입력으로 한 계산은 그대로 볼 수 있어요.",
      });
    }
  };

  return (
    <section aria-label="월세 계산·청년 월세 지원 판정" className="card" style={{ marginBottom: 12 }}>
      <p className="field-label" style={{ marginTop: 0 }}>
        월세 vs 전세 — 월 총비용
        <span className="field-hint">
          보증금·월세는 예시값 · 나이·소득·순자산·주택 수는 내 정보 입력 재사용
        </span>
      </p>

      {numField("월세 보증금", "보증부월세 보증금", depositMan, setDepositMan, "만원", true)}
      {numField("월세", "관리비 제외", rentMan, setRentMan, "만원/월", true)}
      {numField(
        "같은 집 전세 보증금",
        c.jeonseDepositMan ? "내 정보의 전세 보증금 재사용" : "방법 탭과 같은 전세 예시 보증금 — 같은 집 전세라면 얼마인지",
        jeonseDepositMan,
        setJeonseDepositMan,
        "만원",
        true,
      )}
      {numField(
        "자금비용률",
        `현금이면 기회비용, 대출이면 이자. 기본값은 은행 전세대출 예시 금리 ${JEONSE_BANK.exampleRatePct}%`,
        fundingRatePct,
        setFundingRatePct,
        "%/년",
      )}

      <p style={{ fontSize: 17, fontWeight: 800, lineHeight: 1.5, margin: "12px 0 0", wordBreak: "keep-all" }}>
        {cmp.verdictLabel}
      </p>
      <div className="stat-3col">
        <div>
          <p className="stat-label">월세 월 총비용</p>
          <p className="stat-num nowrap">{formatManDecimal(cmp.wolseMonthlyTotalMan)}</p>
          <p className="stat-note">
            월세 {rentMan}만 + 보증금 자금비용 {cmp.wolseDepositCostMan}만
          </p>
        </div>
        <div>
          <p className="stat-label">전세 월 총비용</p>
          <p className="stat-num nowrap">{formatManDecimal(cmp.jeonseMonthlyTotalMan)}</p>
          <p className="stat-note">
            대출 {formatMan(cmp.jeonseLoanMan)} 월이자 {cmp.jeonseLoanInterestMan}만 + 현금{" "}
            {formatMan(cmp.jeonseCashMan)} 기회비용 {cmp.jeonseCashCostMan}만
          </p>
        </div>
        <div>
          <p className="stat-label">전월세전환율</p>
          <p className="stat-num nowrap">
            {cmp.conversionRatePct !== null ? `${cmp.conversionRatePct}%` : "계산 불가"}
          </p>
          <p className="stat-note">
            {cmp.breakevenRentMan !== null
              ? `손익분기 월세 ${formatManDecimal(cmp.breakevenRentMan)} · 자금비용률 ${fundingRatePct}%보다 전환율이 낮으면 월세가 싸요`
              : "전세 보증금이 월세 보증금보다 커야 계산돼요"}
          </p>
        </div>
      </div>
      <p className="section-note" style={{ marginTop: 0 }}>
        2년 차이 {cmp.diff24Man > 0 ? `월세가 ${formatManDecimal(cmp.diff24Man)} 절약` : cmp.diff24Man < 0 ? `전세가 ${formatManDecimal(Math.abs(cmp.diff24Man))} 절약` : "없음"}.
      </p>
      <Fold
        title="전세대출 전제"
        summary={`은행 예시 80%·최대 4억 · 법정 상한 ${LEGAL_CONVERSION_CAP_PCT}%`}
      >
        <p className="section-note" style={{ margin: 0 }}>
          은행 예시 기준. 정책대출이 되면 자금비용률을 그 금리로 낮춰 비교할 수 있어요.{" "}
          {LEGAL_CONVERSION_NOTE}
        </p>
      </Fold>

      <p className="field-label" style={{ marginTop: 16 }}>
        청년 월세 지원 간이 판정
        <span className="field-hint">
          {new Date().getFullYear() <= 2026
            ? "둘 다 2026년 신청 마감 · 다음 공고 미확정 — 지금 신청할 수 있는 회차는 없어요"
            : "신청 회차는 공고마다 달라요 — 올해 공고 확인이 필요해요"}
        </span>
      </p>
      <div className="table-scroll"><p className="scroll-hint" style={{ position: "sticky", left: 0 }}>표는 옆으로 밀어 보기 →</p>
        <table
          style={{ borderCollapse: "collapse", width: "100%", minWidth: 520 }}
          aria-label="청년 월세 지원 판정"
        >
          <thead>
            <tr>
              <th style={th}>제도</th>
              <th style={th}>판정</th>
              <th style={th}>지원액</th>
              <th style={th}>신청 시기</th>
            </tr>
          </thead>
          <tbody>
            {support.map((r) => (
              <tr key={r.id}>
                <td style={{ ...td, whiteSpace: "normal", minWidth: 150 }}>
                  <strong>{r.name}</strong>
                  <div style={small}>{r.scopeLabel}</div>
                </td>
                <td style={td}>
                  <span className={statusClass(r.status)}>{r.statusLabel}</span>
                </td>
                <td style={td}>
                  월 {r.supportMonthlyMan}만 × {r.supportMonths}개월
                  <div style={small}>총 {formatMan(r.supportTotalMan)} · 생애 1회</div>
                  {r.expiredNotice && (
                    <div style={small}>{r.expiredNotice}</div>
                  )}
                </td>
                <td style={{ ...td, whiteSpace: "normal" }}>{r.windowLabel}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ marginTop: 12 }}>
        <Fold
          title="청년지원 판정 사유"
          summary={`확인 필요 ${supportCheckCount}개 · 불가 ${supportIneligibleCount}개`}
        >
          <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.65, fontSize: 14 }}>
            {support.map((r) => (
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
      {anySupportPossible && rentMan > 0 && (
        <>
          <p className="section-note">
            참고: 지원을 받으면 월 총비용은 {formatManDecimal(cmp.wolseMonthlyTotalMan)} → 약{" "}
            {formatManDecimal(cmp.wolseMonthlyTotalMan - supportMonthly)}(월{" "}
            {formatManDecimal(supportMonthly)} 차감).
          </p>
          <Fold title="지원 참고 전제" summary="다음 공고·선정 전제">
            <p className="section-note" style={{ margin: 0 }}>
              다음 공고·선정 전제 참고값이에요. 주거급여·월세 세액공제는 별도 제도라 미반영이에요.
            </p>
          </Fold>
        </>
      )}

      <p className="field-label" style={{ marginTop: 16 }}>
        시군구별 월세 실거래 통계
        <span className="field-hint">
          {selectedDistricts.length
            ? `${statsScopeLabel} 최근 6개월`
            : `${statsScopeLabel} 최근 2개월 이내`}{" "}
          · 국토교통부 전월세 신고자료 집계
        </span>
      </p>
      <div className="find-links">
        <button
          type="button"
          className="btn"
          disabled={stats.kind === "loading"}
          onClick={loadStats}
        >
          {stats.kind === "loading" ? "조회 중…" : "시군구별 월세 통계 조회"}
        </button>
        <span className="section-note" role="status">
          조회가 안 돼도 위 계산은 그대로 사용할 수 있어요
        </span>
      </div>
      {stats.kind === "error" && (
        <p className="section-note" role="alert">{stats.message}</p>
      )}
      {stats.kind === "done" && stats.result.status !== "ok" && (
        <p className="section-note" role="status">
          {stats.result.note ??
            "월세 실거래 집계는 공공데이터 활용신청이 끝나면 이 자리에 표시돼요."}{" "}
          <a href={stats.result.applyUrl} target="_blank" rel="noreferrer">
            아파트 전월세 실거래 활용신청
          </a>
        </p>
      )}
      {stats.kind === "done" && stats.result.status === "ok" && (
        <>
          <div className="table-scroll"><p className="scroll-hint" style={{ position: "sticky", left: 0 }}>표는 옆으로 밀어 보기 →</p>
            <table
              style={{ borderCollapse: "collapse", width: "100%", minWidth: 520 }}
              aria-label="구별 월세 실거래 통계"
            >
              <thead>
                <tr>
                  <th style={th}>구</th>
                  <th style={th}>월세 계약</th>
                  <th style={th}>보증금 중앙값</th>
                  <th style={th}>월세 중앙값</th>
                  <th style={th}>전환율 추정</th>
                </tr>
              </thead>
              <tbody>
                {stats.result.stats
                  .filter((s) => s.wolseCount > 0)
                  .slice(0, 10)
                  .map((s) => (
                    <tr key={s.district}>
                      <td style={td}>{s.district}</td>
                      <td style={td}>
                        {s.wolseCount}건
                        <div style={small}>신규 {s.wolseNewCount}건 · 갱신 포함</div>
                        {s.dataStatus === "partial" && (
                          <div style={small}>일부 달 조회 실패 · 최소값</div>
                        )}
                      </td>
                      <td style={td}>
                        {s.medianDepositMan !== null ? formatMan(s.medianDepositMan) : "-"}
                      </td>
                      <td style={td}>
                        {s.medianMonthlyRentMan !== null
                          ? formatManDecimal(s.medianMonthlyRentMan)
                          : "-"}
                      </td>
                      <td style={td}>
                        {s.conversion.ratePct !== null
                          ? `${s.conversion.ratePct}%`
                          : "표본 부족"}
                        <div style={small}>표본 {s.conversion.sampleCount}건</div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          {(() => {
            // 0건 구를 표에서 지우면 결측인지 실제 0인지 알 수 없다.
            const zero = stats.result.stats.filter((s) => s.wolseCount === 0);
            if (zero.length === 0) return null;
            const label = (s: (typeof zero)[number]) =>
              s.dataStatus === "missing"
                ? `${s.district} 조회 결측`
                : s.dataStatus === "partial"
                  ? `${s.district} 일부 결측·0건`
                  : `${s.district} 0건(신고 없음)`;
            return (
              <p className="section-note" role="status" style={{ marginTop: 12 }}>
                월세 0건인 구: {zero.map(label).join(" · ")}
              </p>
            );
          })()}
          <div style={{ marginTop: 12 }}>
            <Fold
              title="통계 기준"
              summary={`최근 ${stats.result.months}개월 · 신고 지연 가능`}
            >
              <p className="section-note" style={{ margin: 0 }}>
                최근 {stats.result.months}개월 신고자료예요. 최근 계약은 신고 지연으로 빠질 수 있어요.
              </p>
            </Fold>
          </div>
        </>
      )}

      <Fold title="간이 판정 한계" summary={`${formatDateKoYear(WOLSE_AS_OF)} 기준`}>
        <p className="section-note" style={{ margin: 0 }}>
          ※ {formatDateKoYear(WOLSE_AS_OF)} 기준 간이 판정이라 실제 심사와 다를 수 있습니다. 신청 전 공고 재확인이 필요합니다.
        </p>
      </Fold>
    </section>
  );
}
