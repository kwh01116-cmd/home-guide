// 전세·청약 경로 실데이터 패널: 오늘 탭에서 경로를 고르면 가이드 카드 위에 뜬다.
// - 전세 먼저: 구 단위 전월세 실거래 집계(POST /api/rents 집계 모드)로
//   보증금 예산권 단지를 제안한다. 현재 전세 매물 존재는 보장하지 않는다.
// - 청약: 청약홈 분양정보(POST /api/applyhome) 선택 시도 공고 목록.
// 활용신청 전에는 신청 안내+링크를 보여주고, 가이드 카드는 그대로 쓸 수 있다.

import { useEffect, useState } from "react";
import { formatMan, JEONSE_SUPPORT, resolveConditions, type Conditions } from "./calc";
import { ReturnGuaranteeBadge } from "./jeonsePanel";
import { evaluateReturnGuarantee } from "./jeonse";
import { Fold } from "./ui";
import { districtLabel, parsePriceMan, type SearchPrefs } from "./find";
import { addressMatchesEntry, entriesForSido, entryByName, SIDO_LABEL } from "./regions";
import { groupByComplex } from "./grouping";
import { classifyHousingType, housingTypeChipText } from "./housingType";
import {
  fetchApplyhome,
  fetchRents,
  noticeReceiptLabel,
  noticeReceiptRange,
  SupplyError,
  type ApplyhomeResult,
  type RentsResult,
} from "./rents";

/**
 * 현금으로 감당 가능한 전세 보증금 상한.
 * 보증금−현금 ≤ min(보증금×비율, 대출상한) 이므로
 * 상한 = min(현금/(1−비율), 현금+대출상한, 보증금 상한).
 * 기본값은 서울시 이자지원(90%·최대 3억) 전제다.
 */
export function jeonseDepositCapMan(
  cashMan: number,
  loanRatio: number = JEONSE_SUPPORT.depositLoanRatio,
  loanCapMan: number = JEONSE_SUPPORT.loanCapMan,
  depositCapMan: number = Number.POSITIVE_INFINITY,
): number {
  if (cashMan <= 0) return 0;
  return Math.min(
    Math.floor(cashMan / (1 - loanRatio)),
    cashMan + loanCapMan,
    depositCapMan,
  );
}

type LoadState<T> =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; result: T }
  | { kind: "error"; message: string };

export function JeonseSupplyPanel({
  prefs,
  conditions,
}: {
  prefs: SearchPrefs;
  conditions: Conditions;
}) {
  const cond = resolveConditions(conditions);
  const capMan = jeonseDepositCapMan(cond.cashMan);
  const [district, setDistrict] = useState(prefs.districts[0] ?? "");
  const [budgetText, setBudgetText] = useState(capMan > 0 ? String(capMan) : "");
  const [state, setState] = useState<LoadState<RentsResult>>({ kind: "idle" });
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string>>({});

  const districts = prefs.districts.length > 0 ? prefs.districts.slice(0, 3) : district ? [district] : [];
  const budgetMan = parsePriceMan(budgetText);
  const newlywedCapMan = jeonseDepositCapMan(
    cond.cashMan, 0.8, cond.region === "other" ? 16_000 : 25_000, cond.region === "other" ? 30_000 : 40_000,
  );
  const bankCapMan = jeonseDepositCapMan(cond.cashMan, 0.8, 40_000);
  const maxCapMan = Math.max(cond.region === "seoul" ? capMan : 0, newlywedCapMan, bankCapMan);
  const topGuarantee = evaluateReturnGuarantee({
    depositMan: budgetMan > 0 ? budgetMan : cond.jeonseDepositMan,
    homePriceMan: cond.jeonseHomePriceMan,
    seniorDebtMan: cond.jeonseSeniorDebtMan,
  });

  const lookup = async () => {
    if (districts.length === 0) return;
    setState({ kind: "loading" });
    try {
      const result = await fetchRents({ districts, budgetMan, months: 3 });
      setState({ kind: "done", result });
    } catch (err) {
      setState({
        kind: "error",
        message:
          err instanceof SupplyError
            ? err.message
            : "전세 실거래를 조회하지 못했어요. 잠시 후 다시 시도해 주세요.",
      });
    }
  };

  const result = state.kind === "done" ? state.result : null;
  return (
    <section aria-label="전세 실거래 단지 제안" className="card" style={{ marginBottom: 12 }}>
      <h3 style={{ marginTop: 0 }}>전세 실거래로 단지 찾기</h3>
      <p className="section-note">
        최근 3개월 전세 계약 집계예요 — 지금 전세 매물이 있다는 뜻은 아니에요.
      </p>
      {topGuarantee.status === "ineligible" && (
        <ReturnGuaranteeBadge
          depositMan={budgetMan > 0 ? budgetMan : cond.jeonseDepositMan}
          homePriceMan={cond.jeonseHomePriceMan}
          seniorDebtMan={cond.jeonseSeniorDebtMan}
        />
      )}
      {prefs.districts.length > 0 ? (
        <p className="section-note">지역: {districtLabel(prefs.districts.slice(0, 3), prefs.sido ?? "seoul")} (검색 조건)</p>
      ) : (
        <label className="find-field">
          <span>시군구 선택</span>
          <span className="field-input">
            <select
              aria-label="전세 조회 시군구"
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
            >
              <option value="">시군구를 골라 주세요</option>
              {entriesForSido(prefs.sido ?? "seoul").map((e) => (
                <option key={e.name} value={e.name}>{e.name}</option>
              ))}
            </select>
          </span>
        </label>
      )}
      <div className="find-grid">
        <label className="find-field">
          <span>보증금 예산</span>
          <span className="field-input">
            <input
              type="text"
              inputMode="decimal"
              aria-label="전세 보증금 예산"
              placeholder="3억3천"
              value={budgetText}
              onChange={(e) => setBudgetText(e.target.value)}
            />
          </span>
        </label>
      </div>
      <div className="find-links">
        <button
          type="button"
          className="btn"
          disabled={districts.length === 0 || state.kind === "loading"}
          onClick={lookup}
        >
          {state.kind === "loading" ? "전세 실거래 조회 중…" : "전세 단지 제안 받기"}
        </button>
        <span className="section-note" role="status">
          {districts.length === 0
            ? "시군구를 먼저 골라 주세요 (전역 집계는 호출량이 커서 받지 않아요)"
            : budgetMan > 0
              ? `보증금 중앙값 ${formatMan(budgetMan)} 이하`
              : "예산 무관"}
        </span>
      </div>
      <Fold
        title="조회 기준·보증금 상한"
        summary={cond.cashMan > 0 ? `상한 최대 약 ${formatMan(maxCapMan)}` : "중앙값 기준"}
      >
        <p className="section-note">
          최근 3개월 전세 중앙값 기준이에요. 지금 매물이 있다는 뜻은 아니에요.
        </p>
        {cond.cashMan > 0 && (
          <p className="section-note">
            현금 {formatMan(cond.cashMan)} 기준 보증금 상한 추정 —{" "}
            {cond.region === "seoul"
              ? `서울시 약 ${formatMan(capMan)} · `
              : ""}
            신혼 버팀목 약 {formatMan(newlywedCapMan)} · 은행 약 {formatMan(bankCapMan)} (자격 확인 필요)
          </p>
        )}
        {topGuarantee.status !== "ineligible" && (
          <div style={{ margin: "10px 0" }} role="status">
            <span className={topGuarantee.status === "eligible" ? "verdict ok" : "verdict"}>
              반환보증 90% 규칙 · {topGuarantee.statusLabel}
              {topGuarantee.debtRatioPct !== null ? ` · ${topGuarantee.debtRatioPct}%` : ""}
            </span>
            <p className="section-note" style={{ margin: "6px 0 0" }}>
              {topGuarantee.message}
              {topGuarantee.maxDepositMan !== null && topGuarantee.status !== "check"
                ? ` 가입 가능 보증금 상한 약 ${formatMan(Math.max(0, topGuarantee.maxDepositMan))}.`
                : ""}
            </p>
          </div>
        )}
      </Fold>

      {state.kind === "error" && (
        <div className="dup-box" role="alert">
          <p className="section-note" style={{ margin: 0 }}>{state.message}</p>
        </div>
      )}
      {result && result.status !== "ok" && (
        <p className="section-note" role="status">
          {result.note ??
            "아파트 전월세 실거래는 공공데이터 활용신청이 필요해요. 신청이 끝나면 이 자리에 바로 표시돼요."}{" "}
          <a href={result.applyUrl} target="_blank" rel="noreferrer">
            아파트 전월세 실거래 활용신청
          </a>
        </p>
      )}
      {result && result.status === "ok" && (
        <>
          <p className="section-note" role="status">
            {result.districts.join("·")} · 최근 {result.months}개월 · 면적형 {result.suggestions.length}개
            {result.warnings ? ` · 일부 기간 조회 실패 ${result.warnings.failedMonths}건` : ""}
          </p>
          {result.note && <p className="section-note">{result.note}</p>}
          {result.suggestions.length === 0 ? (
            <p className="section-note">
              예산권 전세 계약 단지를 찾지 못했어요. 보증금 예산을 올리거나 다른 지역으로 조회해 보세요.
            </p>
          ) : (
            <>
              {(() => {
                const groups = groupByComplex(result.suggestions, {
                  name: (x) => x.name,
                  district: (x) => x.district,
                  dong: (x) => x.dong,
                  areaSqm: (x) => x.areaSqm,
                });
                const variantKey = (x: (typeof result.suggestions)[number]) =>
                  `${x.district}|${x.dong}|${x.name}|${Math.round(x.areaSqm)}`;
                const renderGroup = (group: (typeof groups)[number]) => {
                  const s =
                    group.variants.find((x) => variantKey(x) === selectedByGroup[group.key]) ??
                    group.variants[0]!;
                  const cls = classifyHousingType(s.name, s.areaSqm);
                  const guarantee = evaluateReturnGuarantee({ depositMan: s.medianDepositMan });
                  return (
                    <article className="card" key={group.key}>
                      <h3>{s.name}</h3>
                      <p className="card-meta">
                        {s.district} {s.dong}
                        {s.areaSqm > 0 ? ` · 전용 ${s.areaSqm}㎡` : ""}
                        {s.buildYear ? ` · ${s.buildYear}년` : ""}
                      </p>
                      <div className="chip-row" style={{ margin: "8px 0 0" }}>
                        <span className="signal-chip">{housingTypeChipText(cls)}</span>
                      </div>
                      {group.variants.length > 1 && (
                        <div className="variant-row" role="group" aria-label={`${s.name} 면적형 선택`}>
                          {group.variants.map((v) => (
                            <button
                              key={variantKey(v)}
                              type="button"
                              className={variantKey(v) === variantKey(s) ? "chip variant-chip on" : "chip variant-chip"}
                              aria-pressed={variantKey(v) === variantKey(s)}
                              onClick={() =>
                                setSelectedByGroup((prev) => ({ ...prev, [group.key]: variantKey(v) }))
                              }
                            >
                              전용 {v.areaSqm}㎡ · {formatMan(v.medianDepositMan)}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="stat-3col">
                        <div>
                          <p className="stat-label">전세 중앙값</p>
                          <p className="stat-num">{formatMan(s.medianDepositMan)}</p>
                          <p className="stat-note">{formatMan(s.minDepositMan)}~{formatMan(s.maxDepositMan)}</p>
                        </div>
                        <div>
                          <p className="stat-label">전세 계약</p>
                          <p className="stat-num">{s.jeonseCount}건</p>
                          <p className="stat-note">최근 {s.latestDate}</p>
                        </div>
                        <div>
                          <p className="stat-label">최근 전세</p>
                          <p className="stat-num">{formatMan(s.latestDepositMan)}</p>
                          <p className="stat-note">
                            {s.medianMonthlyRentMan !== null
                              ? `월세 중앙값 ${formatMan(s.medianMonthlyRentMan)}`
                              : "월세 표본 없음"}
                          </p>
                        </div>
                      </div>
                      {guarantee.status === "ineligible" ? (
                        <ReturnGuaranteeBadge depositMan={s.medianDepositMan} />
                      ) : (
                        <div className="chip-row">
                          <span className={guarantee.status === "eligible" ? "verdict ok" : "verdict"}>
                            반환보증 90% 규칙 · {guarantee.statusLabel}
                            {guarantee.debtRatioPct !== null ? ` · ${guarantee.debtRatioPct}%` : ""}
                          </span>
                        </div>
                      )}
                      <div className="chip-row">
                        <a
                          className="chip-btn link-btn"
                          target="_blank"
                          rel="noreferrer"
                          href={`https://m.land.naver.com/search/result/${encodeURIComponent(`${s.district} ${s.dong} ${s.name}`)}`}
                        >
                          네이버부동산에서 단지 검색
                        </a>
                      </div>
                    </article>
                  );
                };
                const unknown = groups.filter((g) =>
                  g.variants.every((x) => classifyHousingType(x.name, x.areaSqm).type === "unknown"),
                );
                const known = groups.filter((g) => !unknown.includes(g));
                return (
                  <>
                    {known.length > 0 && <div className="card-list">{known.map(renderGroup)}</div>}
                    {unknown.length > 0 && (
                      <>
                        <h4 className="section-title">유형 미확인 {unknown.length}곳</h4>
                        <p className="section-note">아파트인지 오피스텔인지 근거가 약한 단지예요.</p>
                        <div className="card-list">{unknown.map(renderGroup)}</div>
                      </>
                    )}
                  </>
                );
              })()}
            </>
          )}
          <p className="section-note">계약 전 반환보증 가입 가능액과 등기부를 확인하세요.</p>
        </>
      )}
    </section>
  );
}

type ApplyhomeStatusFilter = "all" | "closing" | "open" | "upcoming" | "remndr";

const APPLYHOME_STATUS_FILTERS: { id: ApplyhomeStatusFilter; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "closing", label: "마감 임박" },
  { id: "open", label: "접수 중" },
  { id: "upcoming", label: "접수 예정" },
  { id: "remndr", label: "무순위·잔여" },
];

const APPLYHOME_PRICE_CAPS: { label: string; capMan: number | null }[] = [
  { label: "분양가 전체", capMan: null },
  { label: "5억 이하", capMan: 50_000 },
  { label: "7억 이하", capMan: 70_000 },
  { label: "10억 이하", capMan: 100_000 },
  { label: "15억 이하", capMan: 150_000 },
];

function fetchedAtLabel(fetchedAt: string): string {
  const ms = Date.parse(fetchedAt);
  if (!Number.isFinite(ms)) return "조회 시각 미확인";
  const kst = new Date(ms + 9 * 60 * 60 * 1000);
  const mm = String(kst.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(kst.getUTCDate()).padStart(2, "0");
  const hh = String(kst.getUTCHours()).padStart(2, "0");
  const min = String(kst.getUTCMinutes()).padStart(2, "0");
  return `${mm}.${dd} ${hh}:${min} 조회`;
}

export function ApplyhomePanel({
  prefs,
  conditions,
}: {
  prefs: SearchPrefs;
  conditions: Conditions;
}) {
  const cond = resolveConditions(conditions);
  const mySido = prefs.sido ?? "seoul";
  // 기본은 전국 실시간. 내 지역으로 좁히는 건 명시적 선택이다.
  const [scope, setScope] = useState<string>("nationwide");
  const [state, setState] = useState<LoadState<ApplyhomeResult>>({ kind: "idle" });
  const [statusFilter, setStatusFilter] = useState<ApplyhomeStatusFilter>("all");
  const [areaFilter, setAreaFilter] = useState<string>("");
  const [priceCapMan, setPriceCapMan] = useState<number | null>(null);
  const [onlyMyDistricts, setOnlyMyDistricts] = useState(false);
  const [visibleCount, setVisibleCount] = useState(20);
  const today = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const lookup = async (targetScope: string) => {
    setState((prev) => (prev.kind === "done" ? prev : { kind: "loading" }));
    try {
      const result = await fetchApplyhome(targetScope);
      setState({ kind: "done", result });
    } catch (err) {
      setState({
        kind: "error",
        message:
          err instanceof SupplyError
            ? err.message
            : "분양정보를 조회하지 못했어요. 잠시 후 다시 시도해 주세요.",
      });
    }
  };

  // 패널을 열면 바로 조회하고, 서버 갱신 주기(30분)마다 다시 검색한다.
  useEffect(() => {
    void lookup(scope);
    const timer = window.setInterval(() => void lookup(scope), 30 * 60 * 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  const result = state.kind === "done" ? state.result : null;
  const allNotices = result?.notices ?? [];
  const counts = result?.counts ?? null;
  const areas = [...new Set(allNotices.map((n) => n.areaName).filter(Boolean))].sort();
  const priceKnownCount = allNotices.filter((n) => n.minPriceMan !== null).length;

  const notices = allNotices.filter((n) => {
    if (statusFilter === "remndr") {
      if (n.category !== "remndr") return false;
    } else if (statusFilter !== "all" && n.status !== statusFilter) {
      return false;
    }
    if (areaFilter && n.areaName !== areaFilter) return false;
    if (priceCapMan !== null) {
      // 분양가 미확인 공고는 가격 필터에서 제외하되, 아래 건수 문구로 알린다.
      if (n.minPriceMan === null || n.minPriceMan > priceCapMan) return false;
    }
    if (onlyMyDistricts && prefs.districts.length > 0) {
      const hit = prefs.districts.some((d) => {
        const entry = entryByName(d);
        return entry ? addressMatchesEntry(n.address, entry) : n.address.includes(d);
      });
      if (!hit) return false;
    }
    return true;
  });
  const visible = notices.slice(0, visibleCount);
  const filterActive =
    statusFilter !== "all" || areaFilter !== "" || priceCapMan !== null || onlyMyDistricts;

  const countFor = (id: ApplyhomeStatusFilter): number | null => {
    if (!counts) return null;
    if (id === "all") return counts.total;
    if (id === "remndr") return counts.remndr;
    return counts[id];
  };

  return (
    <section aria-label="청약홈 분양 공고" className="card" style={{ marginBottom: 12 }}>
      <div className="card-head">
        <h3 style={{ marginTop: 0 }}>
          청약 공고 {scope === "nationwide" ? "전국" : SIDO_LABEL[mySido]}
        </h3>
        {result && (
          <span className={result.stale ? "verdict" : "source-badge"}>
            {result.stale ? "이전 조회 결과 · " : ""}
            {fetchedAtLabel(result.fetchedAt)}
          </span>
        )}
      </div>
      {counts ? (
        <p className="conclusion" style={{ margin: "0 4px 10px" }}>
          마감 임박 {counts.closing} · 접수 중 {counts.open} · 예정 {counts.upcoming}
          {counts.remndr > 0 ? ` · 무순위 ${counts.remndr}` : ""}
        </p>
      ) : (
        <p className="section-note">
          전국 청약을 30분마다 다시 검색해요. 무순위·잔여세대 포함.
          {cond.cashMan > 0
            ? ` 현금 ${formatMan(cond.cashMan)}이면 계약금 10% 기준 분양가 약 ${formatMan(cond.cashMan * 10)}까지`
            : ""}
        </p>
      )}

      <div className="chip-row chip-scroll" role="group" aria-label="청약 조회 범위">
        <button
          type="button"
          className={scope === "nationwide" ? "chip on" : "chip"}
          aria-pressed={scope === "nationwide"}
          onClick={() => setScope("nationwide")}
        >
          전국
        </button>
        <button
          type="button"
          className={scope === mySido ? "chip on" : "chip"}
          aria-pressed={scope === mySido}
          onClick={() => setScope(mySido)}
        >
          {SIDO_LABEL[mySido]}만
        </button>
        <button
          type="button"
          className="chip"
          disabled={state.kind === "loading"}
          onClick={() => void lookup(scope)}
        >
          {state.kind === "loading" ? "조회 중…" : "다시 불러오기"}
        </button>
        {prefs.districts.length > 0 && (
          <button
            type="button"
            className={onlyMyDistricts ? "chip on" : "chip"}
            aria-pressed={onlyMyDistricts}
            onClick={() => setOnlyMyDistricts((v) => !v)}
          >
            {districtLabel(prefs.districts, mySido)}만
          </button>
        )}
      </div>

      {result && result.status === "ok" && (
        <>
          <div className="chip-row chip-scroll" role="group" aria-label="접수 상태 필터">
            {APPLYHOME_STATUS_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={statusFilter === f.id ? "chip on" : "chip"}
                aria-pressed={statusFilter === f.id}
                onClick={() => {
                  setStatusFilter(f.id);
                  setVisibleCount(20);
                }}
              >
                {f.label}
                {countFor(f.id) !== null ? ` ${countFor(f.id)}` : ""}
              </button>
            ))}
          </div>
          <Fold
            title="지역·분양가 필터"
            summary={
              [
                areaFilter || null,
                priceCapMan !== null ? `최저 분양가 ${formatMan(priceCapMan)} 이하` : null,
              ]
                .filter(Boolean)
                .join(" · ") || "전체"
            }
          >
            {areas.length > 1 && (
              <div className="chip-row chip-scroll" role="group" aria-label="지역 필터">
                <button
                  type="button"
                  className={areaFilter === "" ? "chip on" : "chip"}
                  aria-pressed={areaFilter === ""}
                  onClick={() => setAreaFilter("")}
                >
                  지역 전체
                </button>
                {areas.map((area) => (
                  <button
                    key={area}
                    type="button"
                    className={areaFilter === area ? "chip on" : "chip"}
                    aria-pressed={areaFilter === area}
                    onClick={() => setAreaFilter(area)}
                  >
                    {area}
                  </button>
                ))}
              </div>
            )}
            <div className="chip-row chip-scroll" role="group" aria-label="분양가 필터">
              {APPLYHOME_PRICE_CAPS.map((cap) => (
                <button
                  key={cap.label}
                  type="button"
                  className={priceCapMan === cap.capMan ? "chip on" : "chip"}
                  aria-pressed={priceCapMan === cap.capMan}
                  onClick={() => setPriceCapMan(cap.capMan)}
                >
                  {cap.label}
                </button>
              ))}
            </div>
            <p className="section-note">
              분양가는 최저 주택형 기준, 확인된 {priceKnownCount}건에만 붙어요.
              가격 필터를 켜면 미확인 공고는 빠져요.
            </p>
          </Fold>
        </>
      )}

      {state.kind === "loading" && (
        <p className="section-note" role="status">전국 청약 공고를 불러오는 중이에요…</p>
      )}
      {state.kind === "error" && (
        <div className="dup-box" role="alert">
          <p className="section-note" style={{ margin: 0 }}>{state.message}</p>
        </div>
      )}
      {result && result.status !== "ok" && (
        <p className="section-note" role="status">
          {result.note ??
            "청약홈 분양정보는 공공데이터 활용신청이 필요해요. 신청이 끝나면 이 자리에 바로 표시돼요."}{" "}
          <a href={result.applyUrl} target="_blank" rel="noreferrer">
            청약홈 분양정보 활용신청
          </a>
        </p>
      )}
      {result && result.status === "ok" && (
        <>
          {result.stale && (
            <div className="dup-box" role="alert">
              <p className="section-note" style={{ margin: 0 }}>
                새로 불러오지 못해 {fetchedAtLabel(result.fetchedAt)} 결과를 보여줘요.
              </p>
            </div>
          )}
          <p className="section-note" role="status">
            {notices.length}건
            {filterActive ? ` (전체 ${allNotices.length}건 중)` : ""}
            {` · ${result.refreshMinutes}분마다 다시 검색`}
          </p>
          {notices.length === 0 ? (
            <p className="section-note">
              {allNotices.length === 0
                ? "접수 중이거나 예정인 공고가 없어요. 잠시 후 다시 불러와 보세요."
                : "필터에 맞는 공고가 없어요. 필터를 풀어 보세요."}
            </p>
          ) : (
            <div className="card-list">
              {visible.map((n) => {
                const deposit10 =
                  n.minPriceMan !== null ? Math.round(n.minPriceMan * 0.1) : null;
                const shortReceipt = n.receiptDays !== null && n.receiptDays <= 2;
                return (
                  <article
                    className="card"
                    key={`${n.category}-${n.houseManageNo}-${n.pblancNo}-${n.name}`}
                  >
                    <div className="card-head">
                      <h3>{n.name}</h3>
                      <span
                        className={
                          n.status === "closing"
                            ? "verdict danger"
                            : n.status === "open"
                              ? "verdict ok"
                              : "verdict neutral"
                        }
                      >
                        {noticeReceiptLabel(n, today)}
                      </span>
                    </div>
                    <p className="card-meta">
                      {scope === "nationwide" && n.areaName ? `${n.areaName} · ` : ""}
                      {n.address || n.areaName}
                      {n.totalHouseholds ? ` · ${n.totalHouseholds.toLocaleString()}세대` : ""}
                    </p>
                    <div className="chip-row" style={{ margin: "0 0 10px" }}>
                      <span className="signal-chip">
                        {n.category === "remndr" && n.houseTypeName
                          ? n.houseTypeName
                          : n.categoryLabel}
                      </span>
                      {shortReceipt && (
                        <span className="signal-chip">
                          접수 {n.receiptDays}일뿐
                        </span>
                      )}
                      {n.houseTypeName && n.category !== "remndr" && (
                        <span className="signal-chip">{n.houseTypeName}</span>
                      )}
                    </div>
                    <div className="stat-3col">
                      <div>
                        <p className="stat-label">접수</p>
                        <p className="stat-num" style={{ fontSize: 15 }}>
                          {noticeReceiptRange(n)}
                        </p>
                        <p className="stat-note">
                          {n.recruitDate ? `공고 ${n.recruitDate}` : "공고일 미확인"}
                        </p>
                      </div>
                      <div>
                        <p className="stat-label">분양가(최고금액)</p>
                        <p className="stat-num" style={{ fontSize: 15 }}>
                          {n.minPriceMan !== null && n.maxPriceMan !== null
                            ? n.minPriceMan === n.maxPriceMan
                              ? formatMan(n.minPriceMan)
                              : `${formatMan(n.minPriceMan)}~${formatMan(n.maxPriceMan)}`
                            : "공고 확인"}
                        </p>
                        <p className="stat-note">
                          {n.houseTypes.length > 0
                            ? `주택형 ${n.houseTypes.slice(0, 3).join(", ")}`
                            : "주택형별 금액 미조회"}
                        </p>
                      </div>
                      <div>
                        <p className="stat-label">계약금 10% 추정</p>
                        <p className="stat-num" style={{ fontSize: 15 }}>
                          {deposit10 !== null ? formatMan(deposit10) : "-"}
                        </p>
                        <p className="stat-note">
                          {deposit10 !== null && cond.cashMan > 0
                            ? deposit10 <= cond.cashMan
                              ? "현금 범위 안"
                              : `현금보다 ${formatMan(deposit10 - cond.cashMan)} 부족`
                            : "최저 분양가 기준"}
                        </p>
                      </div>
                    </div>
                    <p className="section-note">
                      {n.winnerDate ? `당첨자 발표 ${n.winnerDate}` : "당첨자 발표 미확인"}
                      {n.contractBegin
                        ? ` · 계약 ${n.contractBegin}${n.contractEnd ? `~${n.contractEnd}` : ""}`
                        : ""}
                      {n.builder ? ` · ${n.builder}` : ""}
                    </p>
                    {n.url && (
                      <div className="chip-row">
                        <a className="chip-btn link-btn" target="_blank" rel="noreferrer" href={n.url}>
                          청약홈 공고 보기
                        </a>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
          {notices.length > visibleCount && (
            <button
              type="button"
              className="expand-btn"
              onClick={() => setVisibleCount((v) => v + 20)}
            >
              공고 {notices.length - visibleCount}건 더 보기
            </button>
          )}
          {result.note && (
            <Fold title="조회 안내">
              <p className="section-note">{result.note}</p>
              <p className="section-note">출처: {result.source}</p>
            </Fold>
          )}
        </>
      )}
    </section>
  );
}
