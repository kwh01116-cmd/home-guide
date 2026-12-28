// 전세 단지 상세 시트 (1단계: 기존 데이터 연결만).
// 카드(구 집계)에서 열면 단지 모드 전월세 계약·같은 단지 매매 실거래·
// 단지정보(건축물대장·K-apt)를 불러와 결론 → 가격 근거 → 집값 대비
// 안전도 → 단지 기본 → 내 돈 계획 → 체크리스트 순으로 보여준다.
// 매칭·표본이 모자란 블록은 숫자를 만들지 않고 비운다. 전세가율은 같은
// 단지·같은 면적형(±3㎡)·같은 조회 기간(최근 12개월) 중앙값끼리만 내고
// 표본 수를 병기한다. 반환보증·대출은 전부 "추정, 선순위 0 가정" 라벨을
// 단다 — 등기부·자격 심사 전에는 확정할 수 없기 때문이다.
// 생활(역·학교·상권)은 전세 제안에 연결된 데이터가 아직 없어 블록을
// 만들지 않는다(추측 숫자 금지). 체크리스트의 현장 확인 항목으로 남긴다.

import { fetchedDateLabel } from "./freshness";
import { formatDateKoYear, formatDateShortYear } from "./format";
import { naverComplexSearchUrl } from "./externalLinks";
import { useEffect, useState } from "react";
import {
  effectiveCashMan,
  formatMan,
  jeonseInputFromConditions,
  type Conditions,
} from "./calc";
import {
  complexInfoRows,
  complexPartialNote,
  fetchComplexInfo,
  lotInputFrom,
  type ComplexInfoResult,
} from "./complexInfo";
import { classifyHousingType, housingTypeChipText } from "./housingType";
import {
  evaluateJeonseLoans,
  evaluateReturnGuarantee,
  JEONSE_AS_OF,
  JEONSE_SOURCE,
} from "./jeonse";
import type { JeonseRegion } from "./jeonseCalc";
import type { JeonseSeed } from "./jeonseCalcPanel";
import { SheetHead } from "./listUi";
import {
  contractTermLabel,
  fetchRents,
  isRenewalOnly,
  jeonseMonthlyTrend,
  sameAreaRents,
  summarizeRents,
  type RentSuggestion,
  type RentsResult,
} from "./rents";
import {
  fetchTrades,
  medianMan,
  tradeMatchWarnings,
  type TradesResult,
} from "./trades";
import { Fold } from "./ui";

/** 카드와 상세가 공유하는 면적형 키. */
export function jeonseVariantKey(s: RentSuggestion): string {
  return `${s.district}|${s.dong}|${s.name}|${Math.round(s.areaSqm)}`;
}

type Load<T> =
  | { kind: "loading" }
  | { kind: "done"; result: T }
  | { kind: "error"; message: string };

const DETAIL_MONTHS = 12;
/** 전세가율을 낼 최소 표본(전세·매매 각각). 모자라면 숫자를 비운다. */
const RATIO_MIN_SAMPLE = 2;

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

const CHECKLIST = [
  "등기부등본에서 선순위 근저당·압류·가압류가 없는지 확인",
  "HUG 반환보증 가입 가능액 사전 확인 (보증금+선순위 ≤ 주택가격 90%)",
  "임대인 세금 체납 여부 확인 (미납국세 열람)",
  "전입신고 + 확정일자, 임대차 신고 일정 잡기",
  "관리비 포함 항목과 별도 항목 구분해서 확인",
  "역·학교·상권·언덕은 현장에서 직접 확인 (아직 데이터 연결 전)",
];

export function JeonseDetailSheet({
  variants,
  initial,
  conditions,
  budgetMan,
  aggregateMonths,
  onClose,
  onRatio,
  onOpenCalc,
  region,
}: {
  variants: RentSuggestion[];
  initial: RentSuggestion;
  conditions: Conditions;
  budgetMan: number;
  aggregateMonths: number;
  onClose: () => void;
  /** 상세에서 계산한 전세가율을 카드에 되돌려준다(카드 첫 화면은 미계산). */
  onRatio?: (variantKey: string, ratioPct: number) => void;
  /** 이 단지 보증금을 넣은 채로 전세대출 계산기를 연다 */
  onOpenCalc: (seed: JeonseSeed) => void;
  /** 단지가 있는 곳 (내 정보의 지역과 다를 수 있다) */
  region: JeonseRegion;
}) {
  const [pickedKey, setPickedKey] = useState(() => jeonseVariantKey(initial));
  const s =
    variants.find((v) => jeonseVariantKey(v) === pickedKey) ?? initial;
  const [rentsLoad, setRentsLoad] = useState<Load<RentsResult>>({
    kind: "loading",
  });
  const [tradesLoad, setTradesLoad] = useState<Load<TradesResult>>({
    kind: "loading",
  });
  const [complex, setComplex] = useState<
    | { kind: "idle" }
    | { kind: "loading" }
    | { kind: "done"; result: ComplexInfoResult }
    | { kind: "error" }
  >({ kind: "idle" });
  const [retryKey, setRetryKey] = useState(0);
  const [copied, setCopied] = useState<"idle" | "done" | "fail">("idle");

  // 계약·매매는 단지 단위 조회라 면적형만 바꿀 때는 다시 부르지 않는다.
  useEffect(() => {
    let cancelled = false;
    setRentsLoad({ kind: "loading" });
    setTradesLoad({ kind: "loading" });
    fetchRents({
      name: s.name,
      district: s.district,
      dong: s.dong || undefined,
      address: `${s.district} ${s.dong}`.trim(),
      months: DETAIL_MONTHS,
    })
      .then((result) => {
        if (!cancelled) setRentsLoad({ kind: "done", result });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setRentsLoad({
            kind: "error",
            message:
              err instanceof Error
                ? err.message
                : "전월세 계약을 불러오지 못했어요. 잠시 뒤 다시 조회하면 볼 수 있어요.",
          });
        }
      });
    fetchTrades({
      name: s.name,
      district: s.district,
      address: `${s.district} ${s.dong}`.trim(),
      months: DETAIL_MONTHS,
    })
      .then((result) => {
        if (!cancelled) setTradesLoad({ kind: "done", result });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setTradesLoad({
            kind: "error",
            message:
              err instanceof Error
                ? err.message
                : "매매 실거래를 불러오지 못했어요. 잠시 뒤 다시 조회하면 볼 수 있어요.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.name, s.district, s.dong, retryKey]);

  const trades = tradesLoad.kind === "done" ? tradesLoad.result.trades : [];
  // 단지정보 입력: 매매 실거래에 실린 지번 코드가 있어야 조회할 수 있다.
  // 전세 집계의 지번만으로는 법정동코드를 만들 수 없어 추측하지 않는다.
  const lotInput = lotInputFrom(s.name, trades);
  const lotKey = lotInput ? JSON.stringify(lotInput) : "";

  useEffect(() => {
    if (!lotKey) {
      setComplex({ kind: "idle" });
      return;
    }
    let cancelled = false;
    setComplex({ kind: "loading" });
    fetchComplexInfo(JSON.parse(lotKey) as NonNullable<typeof lotInput>)
      .then((result) => {
        if (!cancelled) setComplex({ kind: "done", result });
      })
      .catch(() => {
        if (!cancelled) setComplex({ kind: "error" });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lotKey, retryKey]);

  const rents = rentsLoad.kind === "done" ? rentsLoad.result.rents : [];
  const sameArea = sameAreaRents(rents, s.areaSqm);
  const tradeSame = sameAreaRents(trades, s.areaSqm);
  const tradeMedianMan = medianMan(tradeSame.map((t) => t.priceMan));
  const summary = summarizeRents(sameArea, {
    areaSqm: s.areaSqm,
    basePriceMan: tradeMedianMan,
  });
  const jeonseBasisCount =
    summary.jeonseNewCount > 0 ? summary.jeonseNewCount : summary.jeonseCount;
  const ratioPct =
    summary.jeonseRatioPct !== null &&
    jeonseBasisCount >= RATIO_MIN_SAMPLE &&
    tradeSame.length >= RATIO_MIN_SAMPLE
      ? summary.jeonseRatioPct
      : null;

  useEffect(() => {
    if (ratioPct !== null) onRatio?.(jeonseVariantKey(s), ratioPct);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ratioPct, pickedKey]);

  const depositMan = summary.medianJeonseMan ?? s.medianDepositMan;
  const cashMan = effectiveCashMan(conditions);
  const capital = region !== "local";
  const hugCapMan = capital ? 70_000 : 50_000;
  const hug =
    tradeMedianMan !== null
      ? evaluateReturnGuarantee({
          depositMan,
          homePriceMan: tradeMedianMan,
          seniorDebtMan: 0,
        })
      : null;
  const trend = jeonseMonthlyTrend(rents, s.areaSqm, 6);
  const trendMax = Math.max(0, ...trend.map((p) => p.medianDepositMan));
  const contractPool = (sameArea.length > 0 ? sameArea : rents)
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date) || b.depositMan - a.depositMan);
  const loading = rentsLoad.kind === "loading" || tradesLoad.kind === "loading";
  const budgetOk = budgetMan > 0 && s.medianDepositMan <= budgetMan;

  const renewalOnly = isRenewalOnly(s);
  const conclusion = loading
    ? "계약 근거 조회 중."
    : s.rentalLikely
      ? `공공임대 단지로 보여요. 갱신 보증금 중앙값 ${formatMan(s.medianDepositMan)}은 일반 전세 시세가 아니에요.`
      : renewalOnly
        ? `갱신 계약 ${s.jeonseCount}건만 있어요. 보증금 중앙값 ${formatMan(s.medianDepositMan)}은 현재 시세보다 낮을 수 있어요.`
    : ratioPct !== null && ratioPct >= 80
      ? `※ 전세가율 ${ratioPct}%. 집값 하락 시 보증금 회수가 어려울 수 있습니다. 반환보증 가입 가능 여부 확인이 먼저 필요합니다.`
      : ratioPct !== null
        ? `${budgetOk ? `예산 ${formatMan(budgetMan)} 안에서 ` : ""}전세가율 ${ratioPct}%로 ${ratioPct >= 70 ? "높은 편" : "무난한 편"}. ※ 반환보증 가입 가능액은 계약 전 확인이 필요합니다.`
        : `${s.jeonseCount <= 1 ? "전세 계약 1건" : `전세 중앙값 · 계약 ${s.jeonseCount}건`} ${formatMan(s.medianDepositMan)} · 최근 ${aggregateMonths}개월. 같은 면적 매매 표본 부족으로 전세가율 미산출.`;
  const conclusionTone =
    s.rentalLikely || renewalOnly || (ratioPct !== null && ratioPct >= 80)
      ? "warn"
      : ratioPct !== null && ratioPct < 70
        ? "ok"
        : "neutral";

  // 대출 규칙은 사는 곳이 아니라 이 단지가 있는 곳을 따른다
  const loanRows = evaluateJeonseLoans({
    ...jeonseInputFromConditions(conditions, depositMan),
    region: region === "local" ? "other" : region,
  }).filter(
    (r) =>
      r.id === "newlywed" || r.id === "bank" || (r.id === "seoul" && region === "seoul"),
  );
  const neededLoanMan =
    cashMan > 0 ? Math.max(0, depositMan - cashMan) : null;

  const questions = [
    `${s.name} 전세 실제 매물 보증금과 입주 가능일은 언제인가요?`,
    "등기부 선순위 근저당이 있나요? 있다면 얼마인가요?",
    "HUG 반환보증 가입과 전세자금대출 협조가 가능한가요?",
    "관리비는 얼마이고 어떤 항목이 포함되나요?",
    "임대인 세금 체납 확인(미납국세 열람)에 협조해 주시나요?",
  ].join("\n");

  const cls = classifyHousingType(s.name, s.areaSqm);
  const ageYears = s.buildYear
    ? new Date().getFullYear() - s.buildYear
    : null;

  return (
    <section aria-label={`${s.name} 전세 단지 상세`}>
      <SheetHead title={s.name} onClose={onClose} closeLabel="상세 닫기" />
      <p className="detail-meta">
        {`${s.district} ${s.dong}`.trim()} · {housingTypeChipText(cls)} ·
        전용 {s.areaSqm}㎡
        {s.buildYear
          ? ` · ${s.buildYear}년 준공${ageYears !== null && ageYears > 0 ? ` (${ageYears}년 경과)` : ""}`
          : ""}
        {s.jibun ? ` · 지번 ${s.jibun}` : ""}
      </p>

      {variants.length > 1 && (
        <div
          className="variant-row"
          role="group"
          aria-label={`${s.name} 면적형 선택`}
        >
          {variants.map((v) => (
            <button
              key={jeonseVariantKey(v)}
              type="button"
              className={
                jeonseVariantKey(v) === jeonseVariantKey(s)
                  ? "chip variant-chip on"
                  : "chip variant-chip"
              }
              aria-pressed={jeonseVariantKey(v) === jeonseVariantKey(s)}
              onClick={() => setPickedKey(jeonseVariantKey(v))}
            >
              전용 {v.areaSqm}㎡
            </button>
          ))}
        </div>
      )}

      <p className={`jeonse-conclusion ${conclusionTone}`} role="status">
        결론: {conclusion}
      </p>

      {/* 가격 근거 */}
      <section className="jeonse-block" aria-label="가격 근거">
        <h3 className="jeonse-block-title">가격 근거</h3>
        {rentsLoad.kind === "loading" && (
          <p className="section-note" role="status">
            전월세 계약 조회 중…
          </p>
        )}
        {rentsLoad.kind === "error" && (
          <p className="section-note" role="alert">
            {rentsLoad.message}{" "}
            <button
              type="button"
              className="text-btn"
              onClick={() => setRetryKey((k) => k + 1)}
            >
              다시 시도
            </button>
          </p>
        )}
        {rentsLoad.kind === "done" && rentsLoad.result.status !== "ok" && (
          <p className="section-note" role="status">
            {rentsLoad.result.note ??
              "아파트 전월세 실거래는 공공데이터 활용신청이 필요해요."}{" "}
            <a href={rentsLoad.result.applyUrl} target="_blank" rel="noreferrer">
              활용신청
            </a>
          </p>
        )}
        {rentsLoad.kind === "done" && rentsLoad.result.status === "ok" && (
          <>
            {rentsLoad.result.match?.kind === "partial" && (
              <p className="section-note">
                단지명이 정확히 같은 계약을 못 찾아 이름이 비슷한 단지(
                {rentsLoad.result.match.matchedNames.join(", ")}) 계약을
                표시해요. 같은 단지인지 확인이 필요해요.
              </p>
            )}
            {rentsLoad.result.match?.dongStatus === "mismatch" && (
              <p className="section-note">
                {s.dong} 계약이 없어 다른 동(
                {rentsLoad.result.match.tradeDongs.join(", ")}) 계약을
                표시해요. 같은 단지인지 확인이 필요해요.
              </p>
            )}
            {trend.length > 0 ? (
              <>
                <div className="trend-bars" aria-hidden="true">
                  {trend.map((p) => (
                    <div className="trend-bar-col" key={p.month}>
                      <span className="trend-bar-value">
                        {formatMan(p.medianDepositMan)}
                      </span>
                      <span
                        className="trend-bar jeonse-trend-bar"
                        style={{
                          height: `${Math.max(10, Math.round((p.medianDepositMan / trendMax) * 72))}px`,
                          opacity: p.renewalOnly || p.count < 2 ? 0.45 : 1,
                        }}
                      />
                      <span className="trend-bar-label">
                        {Number(p.month.slice(5, 7))}월 · {p.count}건
                      </span>
                    </div>
                  ))}
                </div>
                <p className="section-note">
                  월별 전세 중앙값(신규 계약 우선) · 최근 6개월 · 같은 면적형
                  ±3㎡. 표본이 적거나 갱신만 있는 달은 흐리게 표시.
                </p>
              </>
            ) : (
              <p className="section-note">
                같은 면적형 전세 계약이 없어 추이를 그리지 않았어요.
              </p>
            )}
            {contractPool.length > 0 ? (
              <div className="table-scroll">
                <table className="detail-table jeonse-contract-table">
                  <thead>
                    <tr>
                      <th>계약일</th>
                      <th>구분</th>
                      <th>보증금</th>
                      <th>계약기간</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contractPool.slice(0, 10).map((r, i) => (
                      <tr
                        key={`${r.date}-${r.floor ?? ""}-${r.depositMan}-${r.monthlyRentMan}-${r.contractType}-${i}`}
                      >
                        <td className="jeonse-contract-date">
                          {formatDateShortYear(r.date)}
                        </td>
                        <td>
                          {r.monthlyRentMan > 0 ? "월세" : "전세"}
                          {r.contractType ? ` · ${r.contractType}` : ""}
                          {r.floor !== null ? ` · ${r.floor}층` : ""}
                          {r.useRRRight === "사용"
                            ? " · 갱신요구권 사용"
                            : ""}
                        </td>
                        <td>
                          <strong>{formatMan(r.depositMan)}</strong>
                          {r.monthlyRentMan > 0
                            ? ` + 월 ${formatMan(r.monthlyRentMan)}`
                            : ""}
                          {r.preDepositMan ? (
                            <span className="jeonse-sub">
                              종전 {formatMan(r.preDepositMan)}
                              {r.preMonthlyRentMan
                                ? ` + 월 ${formatMan(r.preMonthlyRentMan)}`
                                : ""}
                            </span>
                          ) : null}
                        </td>
                        <td className="jeonse-contract-term">
                          {contractTermLabel(r.contractTerm).replace(
                            /^20(\d\d\.\d\d)~20(\d\d\.\d\d)$/,
                            "$1~$2",
                          ) || "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="section-note">
                최근 {DETAIL_MONTHS}개월 이 단지 전월세 계약을 찾지 못했어요.
              </p>
            )}
            <p className="section-note">
              갱신 계약은 시세보다 낮을 수 있어 따로 표시. 카드 중앙값은
              최근 {aggregateMonths}개월, 상세는 최근 {DETAIL_MONTHS}개월
              조회 기준이라 다를 수 있어요. 최근 계약은 신고 지연으로 빠질 수
              있어요.
            </p>
          </>
        )}
      </section>

      {/* 집값 대비 안전도 */}
      <section className="jeonse-block" aria-label="집값 대비 안전도">
        <h3 className="jeonse-block-title">집값 대비 안전도</h3>
        {tradesLoad.kind === "loading" && (
          <p className="section-note" role="status">
            같은 단지 매매 실거래 조회 중…
          </p>
        )}
        {tradesLoad.kind === "error" && (
          <p className="section-note" role="alert">
            {tradesLoad.message}{" "}
            <button
              type="button"
              className="text-btn"
              onClick={() => setRetryKey((k) => k + 1)}
            >
              다시 시도
            </button>
          </p>
        )}
        {tradesLoad.kind === "done" &&
          tradeMatchWarnings({
            result: tradesLoad.result,
            name: s.name,
            areaSqm: s.areaSqm,
          }).map((w) => (
            <p className="section-note" key={w}>
              {w}
            </p>
          ))}
        {ratioPct !== null && tradeMedianMan !== null ? (
          <>
            <div className="stat-3col sheet-stats">
              <div>
                <p className="stat-label">매매 중앙값 (같은 면적)</p>
                <p className="stat-num">{formatMan(tradeMedianMan)}</p>
                <p className="stat-note">
                  최근 {DETAIL_MONTHS}개월 {tradeSame.length}건
                </p>
              </div>
              <div>
                <p className="stat-label">전세가율</p>
                <p className={`stat-num${ratioPct >= 80 ? " warn" : ""}`}>
                  {ratioPct}%
                </p>
                <p className="stat-note">
                  전세 {jeonseBasisCount}건 중앙값 대비
                </p>
              </div>
              <div>
                <p className="stat-label">갭 (매매−전세)</p>
                <p className="stat-num">
                  {formatMan(tradeMedianMan - depositMan)}
                </p>
                <p className="stat-note">중앙값끼리 뺀 값</p>
              </div>
            </div>
            <div
              className="jeonse-gauge"
              role="img"
              aria-label={`전세가율 ${ratioPct}%, 80% 넘으면 주의 구간`}
            >
              <span
                className="jeonse-gauge-marker"
                style={{ left: `${Math.min(100, ratioPct)}%` }}
              />
            </div>
            <p className="jeonse-gauge-labels" aria-hidden="true">
              <span>낮을수록 안전</span>
              <span>80% 넘으면 주의</span>
            </p>
            <p className="section-note">
              전세가율은 같은 단지·같은 면적형 중앙값끼리 나눈 앱 계산 기준입니다.
              개별 집의 실제 가치는 등기부·시세 확인이 필요합니다.
            </p>
          </>
        ) : (
          tradesLoad.kind === "done" && (
            <p className="section-note">
              같은 면적형 표본이 모자라 전세가율을 내지 않았어요 (전세{" "}
              {jeonseBasisCount}건 · 매매 {tradeSame.length}건, 각{" "}
              {RATIO_MIN_SAMPLE}건 이상 필요).
            </p>
          )
        )}
        <div className="jeonse-hug">
          <p className="jeonse-hug-title">
            반환보증 추정 · 선순위 0원 가정
          </p>
          {depositMan > hugCapMan ? (
            <p>
              보증금 중앙값 {formatMan(depositMan)}이{" "}
              {capital ? "수도권" : "비수도권"} 보증금 상한{" "}
              {formatMan(hugCapMan)}을 넘어 반환보증 가입이 어려워요.
            </p>
          ) : hug && tradeMedianMan !== null ? (
            <p>
              보증한도 = 주택가격×90%−선순위. 매매 중앙값{" "}
              {formatMan(tradeMedianMan)}을 주택가격으로 대신하면 한도 약{" "}
              {formatMan(Math.floor(tradeMedianMan * 0.9))}, 보증금{" "}
              {formatMan(depositMan)} 기준{" "}
              {hug.status === "ineligible"
                ? "90%를 넘어 가입이 어려워 보여요."
                : `여유 약 ${formatMan(Math.max(0, (hug.maxDepositMan ?? 0) - depositMan))}.`}{" "}
              보증금 상한 {capital ? "수도권" : "비수도권"}{" "}
              {formatMan(hugCapMan)} 안.
            </p>
          ) : (
            <p>
              보증금 상한 {capital ? "수도권" : "비수도권"}{" "}
              {formatMan(hugCapMan)} 안이지만, 주택가격 표본이 없어 90%
              규칙은 계산하지 않았어요.
            </p>
          )}
          <p className="section-note" style={{ margin: 0 }}>
            추정입니다 — 실제 주택가격 산정(KB시세·공시가격 140% 등)과
            등기부 선순위에 따라 달라집니다. 계약 전 HUG 사전심사 확인이 필요합니다.
          </p>
        </div>
      </section>

      {/* 단지 기본 */}
      <section className="jeonse-block" aria-label="단지 기본">
        <h3 className="jeonse-block-title">단지 기본</h3>
        {complex.kind === "idle" && tradesLoad.kind === "done" && (
          <p className="section-note">
            단지 정보를 연결할 지번 코드가 없어 이 블록은 비워뒀어요. 없는
            숫자는 만들지 않아요.
          </p>
        )}
        {(complex.kind === "loading" || tradesLoad.kind === "loading") && (
          <p className="section-note" role="status">
            단지 정보 조회 중…
          </p>
        )}
        {complex.kind === "error" && (
          <p className="section-note" role="alert">
            단지 정보를 불러오지 못했어요.{" "}
            <button
              type="button"
              className="text-btn"
              onClick={() => setRetryKey((k) => k + 1)}
            >
              다시 시도
            </button>
          </p>
        )}
        {complex.kind === "done" && complex.result.status !== "ok" && (
          <p className="section-note">
            {complex.result.status === "not_registered"
              ? "건축물대장·공동주택 기본정보는 공공데이터 활용신청이 필요해요."
              : "이 단지의 건축물대장·공동주택 정보를 찾지 못했어요."}
          </p>
        )}
        {complex.kind === "done" &&
          complex.result.status === "ok" &&
          complex.result.info &&
          (() => {
            const keep = new Set([
              "세대수",
              "동수",
              "주차",
              "용적률",
              "건폐율",
              "난방",
              "복도 유형",
              "시공사",
              "사용승인일",
              "최고층",
              "승강기",
            ]);
            const rows = complexInfoRows(complex.result.info).filter(([k]) =>
              keep.has(k),
            );
            return rows.length > 0 ? (
              <>
                <dl className="jeonse-rows">
                  {rows.map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
                {complexPartialNote(complex.result) && (
                  <p className="section-note">
                    {complexPartialNote(complex.result)}
                  </p>
                )}
              </>
            ) : (
              <p className="section-note">
                보여줄 단지 정보 항목이 없어 비워뒀어요.
              </p>
            );
          })()}
        <p className="section-note">
          관리비 미연결 — 매물·관리사무소에서 확인하면 알 수 있어요.
        </p>
      </section>

      {/* 내 돈 계획 */}
      <section className="jeonse-block" aria-label="내 돈 계획">
        <h3 className="jeonse-block-title">내 돈 계획</h3>
        <dl className="jeonse-rows">
          <div>
            <dt>
              {summary.jeonseCount > 0 && summary.jeonseNewCount === 0
                ? "보증금 (갱신 계약 중앙값)"
                : jeonseBasisCount <= 1
                  ? "보증금 (계약 1건 기준)"
                  : `보증금 (중앙값 · 계약 ${jeonseBasisCount}건)`}
            </dt>
            <dd>{formatMan(depositMan)}</dd>
          </div>
          <div>
            <dt>내 현금 (내 정보 기준)</dt>
            <dd>
              {cashMan > 0 ? formatMan(cashMan) : "입력 필요"}
            </dd>
          </div>
          {neededLoanMan !== null && (
            <div>
              <dt>필요한 전세자금대출</dt>
              <dd>
                {neededLoanMan > 0
                  ? `약 ${formatMan(neededLoanMan)}`
                  : "현금으로 가능"}
              </dd>
            </div>
          )}
          {loanRows.map((r) => (
            <div key={r.id}>
              <dt>{r.name}</dt>
              <dd>
                {r.status === "ineligible"
                  ? "불가"
                  : r.loanMan !== null
                    ? `최대 ${formatMan(r.loanMan)}`
                    : "대출액 미계산"}
                <small>
                  {r.status === "ineligible" ? (
                    (r.reasons[0] ?? "자격 요건 밖")
                  ) : (
                    <>
                      {r.statusLabel}
                      {r.monthlyInterestLowMan !== null && r.monthlyInterestHighMan !== null && (
                        <>
                          {"\u00a0· "}
                          <span className="nowrap">
                            매달 약{" "}
                            {[
                              ...new Set([
                                Math.round(r.monthlyInterestLowMan),
                                Math.round(r.monthlyInterestHighMan),
                              ]),
                            ].join("~")}
                            만원
                          </span>
                        </>
                      )}
                    </>
                  )}
                </small>
              </dd>
            </div>
          ))}
        </dl>
        <button
          type="button"
          className="btn jeonse-calc-open"
          onClick={() =>
            onOpenCalc({ name: s.name, depositMan, areaM2: s.areaSqm, region })
          }
        >
          이 보증금으로 대출 한도 보기
        </button>
        <p className="section-note">
          앱 계산 기준입니다. 심사 전이라 은행 승인 금액이 아닙니다.
          <br />
          {`${formatDateKoYear(JEONSE_AS_OF)} 확인 · ${JEONSE_SOURCE}`.replace(/ · /g, "\u00a0· ")}
        </p>
      </section>

      <Fold
        title="계약 전 체크리스트"
        summary="등기부·선순위·반환보증·세금 체납"
      >
        <ul className="check-list">
          {CHECKLIST.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </Fold>
      <Fold
        title="중개사에게 물어볼 것"
        summary="실제 매물 보증금·입주일·대출·보증 협조"
      >
        <ul className="check-list">
          {questions.split("\n").map((q) => (
            <li key={q}>{q}</li>
          ))}
        </ul>
        <button
          type="button"
          className="btn"
          onClick={() => {
            void copyText(questions).then((ok) =>
              setCopied(ok ? "done" : "fail"),
            );
          }}
        >
          {copied === "done"
            ? "복사했어요"
            : copied === "fail"
              ? "복사 실패 — 길게 눌러 복사"
              : "질문 복사하기"}
        </button>
      </Fold>

      <p className="section-note">
        출처: 국토교통부 아파트 전월세·매매 실거래가 자료, 건축물대장·공동주택
        기본정보 (공공데이터포털)
        {rentsLoad.kind === "done" && rentsLoad.result.fetchedAt
          ? ` · ${fetchedDateLabel(rentsLoad.result.fetchedAt, rentsLoad.result.stale)}`
          : ""}
        . 표본 수와 조회 기간을 숫자 옆에 함께 표시해요.
      </p>

      <div className="sheet-footer jeonse-detail-footer">
        <a
          className="btn primary link-btn"
          target="_blank"
          rel="noreferrer"
          href={naverComplexSearchUrl(s.district, s.dong, s.name)}
        >
          네이버에서 매물 검색
        </a>
        <button type="button" className="btn" onClick={onClose}>
          닫기
        </button>
      </div>
    </section>
  );
}
