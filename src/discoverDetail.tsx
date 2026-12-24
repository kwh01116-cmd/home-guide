// 실거래 단지 제안 상세 시트: 공공데이터 실거래와 단지 정보(건축물대장·
// 공동주택 기본정보)로 보여준다. 단지 정보 API 활용신청 전에는 신청 안내를 낸다.
// 플랫폼 매물은 수집하지 않으며, 외부 링크는 단지명 검색(확인된 패턴) 또는
// 홈 열기+단지명 복사(검색 패턴 미확인)로 정직하게 연결한다.

import { useEffect, useState, type ReactNode } from "react";
import {
  cashBreakdown,
  evaluateCandidate,
  formatMan,
  type Conditions,
} from "./calc";
import {
  complexInfoRows,
  complexPartialNote,
  fetchComplexInfo,
  lotInputFrom,
  type ComplexInfoResult,
} from "./complexInfo";
import type { DiscoverSuggestion } from "./discover";
import type { SearchPrefs } from "./find";
import { geocodeAddress, type GeocodeResult } from "./find";
import {
  classifyHousingType,
  housingTypeChipText,
  needsNonApartmentCaution,
} from "./housingType";
import {
  areaGroupStats,
  fetchTrades,
  formatGapPct,
  medianMan,
  monthlyTrend,
  pricePerPyeongMan,
  sortTradesDesc,
  tradeMatchWarnings,
  trendComparison,
  TradesError,
  type TradesResult,
} from "./trades";
import { discoverBudgetMan, withinDiscoverRange } from "./discoverRange";
import { Fold } from "./ui";
import { ListGroup, ListRow, SheetHead, StatusChip } from "./listUi";
import { Icon } from "./brand/Icon";
import { RentLookup } from "./rentLookup";
import { coordPrecisionLabel } from "./transport";
import { TransportLine } from "./transportSection";
import { SchoolLine } from "./schoolSection";
import { ViewPanel } from "./viewPanel";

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
    document.body.removeChild(ta);
    return ok;
  }
}

type LoadState =
  | { kind: "loading" }
  | { kind: "done"; result: TradesResult }
  | { kind: "error"; message: string };

export function DiscoverDetail({
  suggestion: initial,
  variants,
  months: resultMonths,
  conditions,
  prefs,
  alreadyAdded,
  onAdd,
  onShowOnMap,
  onClose,
  afterHead,
}: {
  suggestion: DiscoverSuggestion;
  /** 같은 단지의 면적형들. 위쪽 선택칸으로 바꾼다. */
  variants: DiscoverSuggestion[];
  /** 제안 조회 기간(개월). 거래 줄 표시에 쓴다. */
  months: number;
  conditions: Conditions;
  prefs: SearchPrefs;
  alreadyAdded: boolean;
  onAdd: (picked: DiscoverSuggestion) => void;
  /** 좌표가 확인된 경우에만 지도에서 보기로 잇는다. */
  onShowOnMap?: () => void;
  onClose: () => void;
  /** 헤더(단지명+닫기) 바로 아래에 끼우는 블록. 덱 상세의 괴리·리스크 근거용. */
  afterHead?: ReactNode;
}) {
  const [pickedKey, setPickedKey] = useState(
    `${initial.name}|${initial.areaSqm}`,
  );
  const s =
    variants.find((v) => `${v.name}|${v.areaSqm}` === pickedKey) ?? initial;
  const [load, setLoad] = useState<LoadState>({ kind: "loading" });
  const [retryKey, setRetryKey] = useState(0);
  const [copied, setCopied] = useState<"idle" | "done" | "fail">("idle");
  const [complex, setComplex] = useState<
    | { kind: "idle" }
    | { kind: "loading" }
    | { kind: "done"; result: ComplexInfoResult }
    | { kind: "error" }
  >({ kind: "idle" });
  const [complexRetry, setComplexRetry] = useState(0);
  const [geo, setGeo] = useState<
    | { kind: "idle" }
    | { kind: "loading" }
    | { kind: "done"; result: GeocodeResult }
    | { kind: "fail" }
  >({ kind: "idle" });

  useEffect(() => {
    let cancelled = false;
    setLoad({ kind: "loading" });
    fetchTrades({
      name: s.name,
      district: s.district,
      address: `${s.district} ${s.dong}`.trim(),
      months: 12,
    })
      .then((result) => {
        if (!cancelled) setLoad({ kind: "done", result });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoad({
          kind: "error",
          message:
            err instanceof TradesError
              ? err.message
              : "실거래를 불러오지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [s.name, s.district, s.dong, retryKey]);

  const cls = classifyHousingType(s.name, s.areaSqm);
  const ev = evaluateCandidate(s.latestPriceMan, conditions);
  const trades = load.kind === "done" ? sortTradesDesc(load.result.trades) : [];
  // 추세·중앙값은 제안 면적형(±3㎡)만으로 본다. 다른 면적을 섞으면 가격이 왜곡된다.
  const sameType =
    s.areaSqm > 0
      ? trades.filter((t) => t.areaSqm > 0 && Math.abs(t.areaSqm - s.areaSqm) <= 3)
      : trades;
  const trend = trendComparison(sameType);
  const months = monthlyTrend(sameType);
  const maxMedian = Math.max(0, ...months.map((m) => m.medianPriceMan));
  const groups = areaGroupStats(trades);
  const sameMedian = medianMan(sameType.map((t) => t.priceMan));
  const perPyeong = pricePerPyeongMan(s.latestPriceMan, s.areaSqm);
  const jibun = trades.find((t) => t.jibun)?.jibun ?? "";
  const buildYear = s.buildYear ?? trades.find((t) => t.buildYear)?.buildYear ?? null;
  const warnings =
    load.kind === "done"
      ? tradeMatchWarnings({ result: load.result, name: s.name, areaSqm: s.areaSqm })
      : [];
  // 찾기 예산이 "무관"이어도 제안 조회는 닿는 범위 상한으로 좁혀진다
  // (discoverRange). 상세에서도 같은 기준을 보여준다.
  const effectiveBudgetMan = discoverBudgetMan(prefs.budgetMan, conditions);
  const budgetOk = s.medianPriceMan <= effectiveBudgetMan;
  const inRange = withinDiscoverRange(s.latestPriceMan, conditions);
  // 단지 정보 조회 입력: 실거래에 실린 지번 코드를 먼저 쓰고, 없으면 제안의 코드.
  const lotInput = lotInputFrom(s.name, [...trades, s]);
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
  }, [lotKey, complexRetry]);

  const runGeocode = async () => {
    setGeo({ kind: "loading" });
    const query = [s.district, s.dong, jibun].filter(Boolean).join(" ");
    const result = await geocodeAddress(query);
    setGeo(result ? { kind: "done", result } : { kind: "fail" });
  };

  const cashTotal = cashBreakdown(conditions).totalMan;
  const verdict = ev.affordable
    ? { tone: "ok" as const, label: "매수 가능" }
    : ev.verdict === "borderline"
      ? { tone: "warn" as const, label: "경계" }
      : { tone: "bad" as const, label: `${formatMan(ev.shortfallMan)} 부족` };
  const ageYears = buildYear ? new Date().getFullYear() - buildYear : null;

  return (
    <section aria-label={`${s.name} 단지 상세`}>
      <SheetHead title={s.name} onClose={onClose} closeLabel="상세 닫기" />
      {afterHead}
      <p className="detail-meta">
        {`${s.district} ${s.dong}`.trim()} · {housingTypeChipText(cls)} ·{" "}
        {buildYear
          ? `${buildYear}년${ageYears !== null && ageYears > 0 ? ` (${ageYears}년 차)` : ""}`
          : "준공 미확인"}
      </p>

      {variants.length > 1 && (
        <div
          className="segmented detail-areas"
          role="group"
          aria-label={`${s.name} 면적형 선택`}
        >
          {variants.map((v) => (
            <button
              key={`${v.name}|${v.areaSqm}`}
              type="button"
              className={
                `${v.name}|${v.areaSqm}` === pickedKey
                  ? "segmented-btn on"
                  : "segmented-btn"
              }
              aria-pressed={`${v.name}|${v.areaSqm}` === pickedKey}
              onClick={() => setPickedKey(`${v.name}|${v.areaSqm}`)}
            >
              {v.areaSqm}㎡
            </button>
          ))}
        </div>
      )}

      <p className="detail-price-label">최근 실거래 · {s.latestDate}</p>
      <p className="detail-price">{formatMan(s.latestPriceMan)}</p>

      <div className={`detail-verdict-box ${verdict.tone}`}>
        <StatusChip tone={verdict.tone}>{verdict.label}</StatusChip>
        <p className="detail-verdict-line">
          필요 현금 {formatMan(ev.requiredCashMan)} · 지금 현금{" "}
          {formatMan(cashTotal)}
          {ev.shortfallMan > 0
            ? ` — ${formatMan(ev.shortfallMan)} 모자랍니다. 호가가 실거래보다 높으면 더 커집니다.`
            : ` — 필요 현금보다 ${formatMan(cashTotal - ev.requiredCashMan)} 남습니다. 다만 현재 매물·호가는 미확인입니다.`}
        </p>
        <p className="detail-verdict-line">
          {ev.affordable
            ? "최근 실거래가 기준 방공제·등기비용 포함 가능."
            : ev.verdict === "borderline"
              ? "방공제 면제(MCI·MCG)·등기비용 확인 전에는 확정할 수 없습니다."
              : "최근 실거래가 기준 현금 부족."}{" "}
          기준가는 실거래라 호가와 다를 수 있습니다.
        </p>
      </div>
      {needsNonApartmentCaution(cls) && (
        <p
          className="section-note"
          style={{ color: "var(--warn)", fontWeight: 700 }}
          role="note"
        >
          주의: 비아파트({housingTypeChipText(cls)})라 아파트 전제 숫자와 다를
          수 있습니다
        </p>
      )}
      {cls.type === "unknown" && (
        <p
          className="section-note"
          style={{ color: "var(--warn)", fontWeight: 700 }}
          role="note"
        >
          ※ 유형 미확인입니다. 아파트 전제 계산을 그대로 적용하지 마시기 바랍니다.
        </p>
      )}

      <div className="detail-rows">
        <ListGroup>
          <ListRow
            name="대출"
            value={`${formatMan(ev.loanMan)} · 집값의 ${s.latestPriceMan > 0 ? Math.round((ev.loanMan / s.latestPriceMan) * 100) : 0}%`}
          />
          <ListRow
            name="위치"
            value={onShowOnMap ? "지도에서 보기" : "위치 미확인"}
            empty={!onShowOnMap}
            onClick={onShowOnMap}
          />
          <ListRow
            name="거래"
            value={`최근 ${resultMonths}개월 ${s.tradeCount}건 · 중앙값 ${formatMan(s.medianPriceMan)}`}
          />
        </ListGroup>
      </div>

      <div className="detail-actions">
        <button
          type="button"
          className="btn primary"
          disabled={alreadyAdded}
          onClick={() => onAdd(s)}
        >
          {alreadyAdded ? "이미 후보에 있음" : "후보로 담기"}
        </button>
        <a
          className="btn link-btn"
          target="_blank"
          rel="noreferrer"
          href={`https://m.land.naver.com/search/result/${encodeURIComponent(`${s.district} ${s.dong} ${s.name}`)}`}
        >
          네이버부동산에서 호가 보기
          <Icon name="external" size={18} />
        </a>
      </div>

      {load.kind === "loading" && (
        <p className="section-note" role="status">
          최근 12개월 실거래를 불러오는 중…
        </p>
      )}
      {load.kind === "error" && (
        <div className="dup-box" role="alert">
          <p className="section-note" style={{ margin: 0 }}>
            {load.message}
          </p>
          <button
            type="button"
            className="chip-btn"
            style={{ marginTop: 8 }}
            onClick={() => setRetryKey((k) => k + 1)}
          >
            다시 조회
          </button>
        </div>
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

      {load.kind === "done" && (
        <>
          <Fold
            title="가격 추세"
            summary={
              trend.changePct !== null
                ? `최근 6개월 중앙값 ${formatGapPct(trend.changePct)}`
                : "표본 부족"
            }
            defaultOpen
          >
            {sameType.length === 0 ? (
              <p className="section-note" role="status">
                제안 면적형(전용 {s.areaSqm}㎡ ±3㎡) 거래가 최근 12개월에 없어
                추세를 만들지 않습니다.
              </p>
            ) : (
              <>
                <p className="section-note" style={{ marginTop: 0 }}>
                  제안 면적형 {sameType.length}건 기준
                  {sameMedian !== null ? ` · 중앙값 ${formatMan(sameMedian)}` : ""}
                  {perPyeong !== null
                    ? ` · 최근가 전용 평당 ${formatMan(perPyeong)}/평`
                    : ""}
                </p>
                {months.length >= 2 ? (
                  <div className="trend-bars" role="img" aria-label="월별 중앙값 막대">
                    {months.map((m) => (
                      <div className="trend-bar-col" key={m.month}>
                        <span className="trend-bar-value">{formatMan(m.medianPriceMan)}</span>
                        <div
                          className="trend-bar"
                          style={{
                            height: `${maxMedian > 0 ? Math.max(8, (m.medianPriceMan / maxMedian) * 72) : 8}px`,
                          }}
                        />
                        <span className="trend-bar-label">
                          {m.month.slice(2).replace("-", ".")} · {m.count}건
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="section-note">거래가 있는 달이 1개뿐이라 막대를 그리지 않습니다.</p>
                )}
                <p className="section-note">
                  최근 6개월 {trend.recentCount}건
                  {trend.recentMedianMan !== null
                    ? ` 중앙값 ${formatMan(trend.recentMedianMan)}`
                    : ""}
                  {" · "}이전 6개월 {trend.previousCount}건
                  {trend.previousMedianMan !== null
                    ? ` 중앙값 ${formatMan(trend.previousMedianMan)}`
                    : ""}
                  {trend.changePct !== null
                    ? ` · 변화 ${formatGapPct(trend.changePct)}`
                    : " · 한쪽 구간이 2건 미만이라 변화율은 표시하지 않습니다"}
                </p>
              </>
            )}
          </Fold>

          <Fold title="면적형별 가격" summary={`${groups.length}개 타입`}>
            {groups.length === 0 ? (
              <p className="section-note">면적이 있는 거래가 없어요.</p>
            ) : (
              <div className="table-scroll"><p className="scroll-hint" style={{ position: "sticky", left: 0 }}>표는 옆으로 밀어 보기 →</p>
                <table className="detail-table">
                  <thead>
                    <tr>
                      <th>전용</th>
                      <th>건수</th>
                      <th>중앙값</th>
                      <th>최근가</th>
                      <th>평당(전용)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groups.map((g) => (
                      <tr key={g.areaSqm}>
                        <td>{g.areaSqm}㎡대</td>
                        <td>{g.count}건</td>
                        <td>
                          <strong>{formatMan(g.medianPriceMan)}</strong>
                        </td>
                        <td>
                          {formatMan(g.latestPriceMan)}
                          <span className="stat-note"> {g.latestDate}</span>
                        </td>
                        <td>
                          {g.medianPerPyeongMan !== null
                            ? `${formatMan(g.medianPerPyeongMan)}/평`
                            : "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Fold>

          <Fold title="실거래 이력" summary={`최근 12개월 ${trades.length}건`}>
            {trades.length === 0 ? (
              <p className="section-note" role="status">
                최근 12개월 신고된 거래를 찾지 못했습니다.
              </p>
            ) : (
              <div className="table-scroll"><p className="scroll-hint" style={{ position: "sticky", left: 0 }}>표는 옆으로 밀어 보기 →</p>
                <table className="detail-table">
                  <thead>
                    <tr>
                      <th>계약일</th>
                      <th>층</th>
                      <th>전용</th>
                      <th>금액</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trades.map((t, i) => (
                      <tr key={`${t.date}-${t.floor ?? ""}-${t.priceMan}-${t.areaSqm}-${i}`}>
                        <td>{t.date}</td>
                        <td>{t.floor !== null ? `${t.floor}층` : "-"}</td>
                        <td>{t.areaSqm > 0 ? `${t.areaSqm}㎡` : "-"}</td>
                        <td>
                          <strong>{formatMan(t.priceMan)}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="section-note">
              최근 계약은 신고 지연으로 빠질 수 있습니다 · 해제 거래 제외
              {trades.length >= 30 ? " · 최근 30건까지 표시" : ""}
            </p>
          </Fold>
        </>
      )}

      <Fold
        title="내 정보"
        summary={`부족 ${formatMan(ev.shortfallMan)}${inRange ? " · 닿는 범위" : " · 예산 밖"}`}
      >
        <ul className="check-list">
          <li>
            {prefs.budgetMan > 0 ? "찾기 예산" : "닿는 범위 상한"}: 중앙값{" "}
            {formatMan(s.medianPriceMan)} {budgetOk ? "≤" : ">"}{" "}
            {formatMan(effectiveBudgetMan)}
            {prefs.budgetMan > 0 ? "" : " (예산 무관 시에도 이 범위만 제안)"}
          </li>
          <li>
            대출 {formatMan(ev.loanMan)} · 필요현금 {formatMan(ev.requiredCashMan)}{" "}
            (세금·중개 포함)
          </li>
          <li>주거 유형: {housingTypeChipText(cls)} — {cls.basis}</li>
          <li>방 수·역 도보·언덕: 실거래로 알 수 없어 미확인</li>
        </ul>
      </Fold>

      <Fold title="전월세·전세가율" summary={`실거래 중앙값 ${formatMan(s.medianPriceMan)} 기준`}>
        <RentLookup
          name={s.name}
          district={s.district}
          address={`${s.district} ${s.dong}`.trim()}
          basePriceMan={s.medianPriceMan}
          areaSqm={s.areaSqm}
        />
        <p className="section-note">전세가율 = 실거래 중앙값 대비</p>
      </Fold>

      <Fold title="단지 정보·위치" summary={`${s.district} ${s.dong}${jibun ? ` ${jibun}` : ""}`}>
        <ul className="check-list">
          <li>
            주소: {s.district} {s.dong}
            {jibun ? ` ${jibun}` : " (지번 미확인)"}
          </li>
          <li>건축년도: {buildYear ? `${buildYear}년` : "미확인"}</li>
        </ul>
        {(complex.kind === "loading" ||
          (complex.kind === "idle" && load.kind === "loading")) && (
          <p className="section-note" role="status">
            세대수·주차·난방 등 단지 정보를 불러오는 중…
          </p>
        )}
        {complex.kind === "idle" && load.kind !== "loading" && (
          <p className="section-note" role="status">
            법정동·지번 정보가 없어 세대수·주차 정보를 조회할 수 없습니다. 아래
            외부 링크에서 확인하시기 바랍니다.
          </p>
        )}
        {complex.kind === "error" && (
          <div>
            <p className="section-note" role="status">
              세대수·주차 등 단지 정보를 불러오지 못했습니다. 잠시 후 다시
              시도해 주시기 바랍니다.
            </p>
            <button
              type="button"
              className="chip-btn"
              onClick={() => setComplexRetry((k) => k + 1)}
            >
              단지 정보 다시 조회
            </button>
          </div>
        )}
        {complex.kind === "done" && complex.result.status === "not_registered" && (
          <p className="section-note" role="status">
            세대수·주차·난방 등 단지 정보는 공공데이터 활용신청이 필요합니다.
            신청이 끝나면 이 자리에 바로 표시됩니다.{" "}
            <a
              href="https://www.data.go.kr/data/15134735/openapi.do"
              target="_blank"
              rel="noreferrer"
            >
              건축물대장 활용신청
            </a>{" "}
            ·{" "}
            <a
              href="https://www.data.go.kr/data/15058453/openapi.do"
              target="_blank"
              rel="noreferrer"
            >
              공동주택 기본정보 활용신청
            </a>
          </p>
        )}
        {complex.kind === "done" && complex.result.status === "not_found" && (
          <p className="section-note" role="status">
            공공데이터에서 이 단지의 세대수·주차 정보를 찾지 못했습니다. 아래
            외부 링크에서 확인하시기 바랍니다.
          </p>
        )}
        {complex.kind === "done" && complex.result.status === "error" && (
          <div>
            <p className="section-note" role="status">
              세대수·주차 등 단지 정보를 불러오지 못했습니다. 잠시 후 다시
              시도해 주시기 바랍니다.
            </p>
            <button
              type="button"
              className="chip-btn"
              onClick={() => setComplexRetry((k) => k + 1)}
            >
              단지 정보 다시 조회
            </button>
          </div>
        )}
        {complex.kind === "done" &&
          complex.result.status === "ok" &&
          complex.result.info &&
          (() => {
            const rows = complexInfoRows(complex.result.info);
            const partial = complexPartialNote(complex.result);
            if (rows.length === 0) {
              return (
                <p className="section-note" role="status">
                  공공데이터에서 이 단지의 세대수·주차 정보를 찾지 못했습니다.
                  아래 외부 링크에서 확인하시기 바랍니다.
                </p>
              );
            }
            return (
              <>
                <ul className="check-list">
                  {rows.map(([label, value]) => (
                    <li key={label}>
                      {label}: {value}
                    </li>
                  ))}
                </ul>
                {partial && (
                  <p className="section-note" role="status">
                    {partial}
                  </p>
                )}
              </>
            );
          })()}
        <div className="chip-row" style={{ marginTop: 12 }}>
          <a
            className="chip-btn link-btn"
            target="_blank"
            rel="noreferrer"
            href={`https://m.map.naver.com/search2/search.naver?query=${encodeURIComponent(`${s.district} ${s.dong} ${s.name}`)}`}
          >
            네이버지도에서 검색
          </a>
          <button
            type="button"
            className="chip-btn"
            disabled={geo.kind === "loading"}
            onClick={() => void runGeocode()}
          >
            {geo.kind === "loading" ? "위치 찾는 중…" : "좌표 찾기 (근사)"}
          </button>
        </div>
        {geo.kind === "done" && (
          <>
            <p className="section-note" role="status">
              위치: {geo.result.displayName} ({geo.result.lat.toFixed(5)},{" "}
              {geo.result.lng.toFixed(5)}) ·{" "}
              {coordPrecisionLabel(geo.result.precision)}.{" "}
              <a
                href={`https://www.openstreetmap.org/?mlat=${geo.result.lat}&mlon=${geo.result.lng}#map=16/${geo.result.lat}/${geo.result.lng}`}
                target="_blank"
                rel="noreferrer"
              >
                지도에서 핀 보기
              </a>
            </p>
            <TransportLine
              lat={geo.result.lat}
              lng={geo.result.lng}
              precision={geo.result.precision}
            />
            <SchoolLine
              lat={geo.result.lat}
              lng={geo.result.lng}
              precision={geo.result.precision}
            />
          </>
        )}
        {geo.kind === "fail" && (
          <p className="section-note" role="status">
            좌표를 찾지 못했습니다. 네이버지도 검색을 이용해 주시기 바랍니다.
          </p>
        )}
      </Fold>

      <ViewPanel
        key={`${s.name}|${s.areaSqm}`}
        totalFloor={
          complex.kind === "done" ? (complex.result.info?.maxFloor ?? null) : null
        }
        buildingCoverageRatio={
          complex.kind === "done"
            ? (complex.result.info?.buildingCoverageRatio ?? null)
            : null
        }
        households={
          complex.kind === "done" ? (complex.result.info?.households ?? null) : null
        }
        buildings={
          complex.kind === "done" ? (complex.result.info?.buildings ?? null) : null
        }
        dongs={
          complex.kind === "done" ? (complex.result.info?.dongs ?? []) : []
        }
        lat={geo.kind === "done" ? geo.result.lat : null}
        lng={geo.kind === "done" ? geo.result.lng : null}
        mapQuery={`${s.district} ${s.dong} ${s.name}`.trim()}
      />

      <Fold title="외부에서 매물 찾기" summary="플랫폼 3곳">
        <div className="chip-row" style={{ marginTop: 0 }}>
          <a
            className="chip-btn link-btn"
            target="_blank"
            rel="noreferrer"
            href={`https://m.land.naver.com/search/result/${encodeURIComponent(`${s.district} ${s.dong} ${s.name}`)}`}
          >
            네이버부동산 단지명 검색
          </a>
          <a
            className="chip-btn link-btn"
            target="_blank"
            rel="noreferrer"
            href="https://hogangnono.com/"
          >
            호갱노노 홈 열기
          </a>
          <a
            className="chip-btn link-btn"
            target="_blank"
            rel="noreferrer"
            href="https://asil.kr/"
          >
            아실 홈 열기
          </a>
          <button
            type="button"
            className="chip-btn"
            onClick={async () => setCopied((await copyText(s.name)) ? "done" : "fail")}
          >
            {copied === "done"
              ? "단지명 복사됨"
              : copied === "fail"
                ? "복사 실패"
                : "단지명 복사"}
          </button>
        </div>
        <p className="section-note">호갱노노·아실: 단지명 복사 후 붙여넣어 검색</p>
      </Fold>
    </section>
  );
}
