// 전세·청약 경로 실데이터 패널: 오늘 탭에서 경로를 고르면 가이드 카드 위에 뜬다.
// - 전세 먼저: 구 단위 전월세 실거래 집계(POST /api/rents 집계 모드)로
//   보증금 예산권 단지를 제안한다. 현재 전세 매물 존재는 보장하지 않는다.
// - 청약: 청약홈 분양정보(POST /api/applyhome) 선택 시도 공고 목록.
// 활용신청 전에는 신청 안내+링크를 보여주고, 가이드 카드는 그대로 쓸 수 있다.

import { useState } from "react";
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
          최근 3개월 아파트 전세 계약을 단지·면적형별로 묶어 보증금 중앙값이
          예산권인 단지를 보여줘요. 지금 전세 매물이 있다는 뜻은 아니에요.
        </p>
        {cond.cashMan > 0 && (
          <p className="section-note">
            현금 {formatMan(cond.cashMan)} 기준 보증금 상한(자격 충족 전제 추정) —{" "}
            {cond.region === "seoul"
              ? `서울시 이자지원(서울 전용) 약 ${formatMan(capMan)} · `
              : "서울시 이자지원은 서울 전용이라 제외 · "}
            신혼 버팀목 약 {formatMan(newlywedCapMan)}{" "}
            · 은행 약 {formatMan(bankCapMan)}.
            상품별 자격은 내 조건 탭 전세대출 섹션에서 확인하세요.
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
        <p className="section-note">
          단지 카드의 반환보증 표시는 보증금 중앙값만으로 본 상태예요.
          반환보증 90% 규칙(보증금+선순위채권 ≤ 주택가격 90%)은 주택가격과
          선순위채권을 입력해야 확정할 수 있어요.
        </p>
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
          <p className="section-note">
            출처: {result.source}
            {result.fetchedAt ? ` · 조회 ${result.fetchedAt.slice(0, 10)}` : ""} ·
            계약 전 HUG 반환보증 가입 가능액과 등기부를 확인하세요.
          </p>
        </>
      )}
    </section>
  );
}

export function ApplyhomePanel({
  prefs,
  conditions,
}: {
  prefs: SearchPrefs;
  conditions: Conditions;
}) {
  const cond = resolveConditions(conditions);
  const [state, setState] = useState<LoadState<ApplyhomeResult>>({ kind: "idle" });
  const [onlyMyDistricts, setOnlyMyDistricts] = useState(prefs.districts.length > 0);
  const today = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const lookup = async () => {
    setState({ kind: "loading" });
    try {
      const result = await fetchApplyhome(prefs.sido ?? "seoul");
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

  const result = state.kind === "done" ? state.result : null;
  const notices = result
    ? onlyMyDistricts && prefs.districts.length > 0
      ? result.notices.filter((n) =>
          prefs.districts.some((d) => {
            const entry = entryByName(d);
            return entry ? addressMatchesEntry(n.address, entry) : n.address.includes(d);
          }),
        )
      : result.notices
    : [];

  return (
    <section aria-label="청약홈 분양 공고" className="card" style={{ marginBottom: 12 }}>
      <h3 style={{ marginTop: 0 }}>청약홈 분양 공고 ({SIDO_LABEL[prefs.sido ?? "seoul"]})</h3>
      <p className="section-note">
        자격·일정은 청약홈 공고 원문이 기준이에요.
      </p>
      <div className="find-links">
        <button
          type="button"
          className="btn"
          disabled={state.kind === "loading"}
          onClick={lookup}
        >
          {state.kind === "loading" ? "분양 공고 조회 중…" : "분양 공고 불러오기"}
        </button>
        {prefs.districts.length > 0 && (
          <button
            type="button"
            className={onlyMyDistricts ? "chip on" : "chip"}
            aria-pressed={onlyMyDistricts}
            onClick={() => setOnlyMyDistricts((v) => !v)}
          >
            {districtLabel(prefs.districts, prefs.sido ?? "seoul")}만
          </button>
        )}
      </div>
      <Fold
        title="조회 기준"
        summary={
          cond.cashMan > 0
            ? `계약금 10% 기준 분양가 약 ${formatMan(cond.cashMan * 10)}까지`
            : "접수 예정·진행 공고"
        }
      >
        <p className="section-note">
          최근 공고 중 접수 예정·진행 중인 APT 분양을 보여줘요. 자격·일정은
          청약홈 공고 원문이 기준이에요.
          {cond.cashMan > 0
            ? ` 현금 ${formatMan(cond.cashMan)}이면 계약금 10% 기준 분양가 약 ${formatMan(cond.cashMan * 10)}까지가 1차 관문이에요.`
            : ""}
        </p>
      </Fold>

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
          <p className="section-note" role="status">
            {result.areaName} · {notices.length}건
            {onlyMyDistricts && prefs.districts.length > 0
              ? ` (${districtLabel(prefs.districts, prefs.sido ?? "seoul")} 주소 기준, 전체 ${result.notices.length}건)`
              : ""}
          </p>
          {notices.length === 0 ? (
            <p className="section-note">
              조건에 맞는 접수 예정·진행 공고가 없어요. 지역 필터를 끄거나 잠시 후 다시 조회해 보세요.
            </p>
          ) : (
            <div className="card-list">
              {notices.map((n) => {
                const deposit10 =
                  n.minPriceMan !== null ? Math.round(n.minPriceMan * 0.1) : null;
                return (
                  <article className="card" key={`${n.houseManageNo}-${n.pblancNo}-${n.name}`}>
                    <h3>{n.name}</h3>
                    <p className="card-meta">
                      {n.address || n.areaName}
                      {n.houseTypeName ? ` · ${n.houseTypeName}` : ""}
                      {n.totalHouseholds ? ` · ${n.totalHouseholds.toLocaleString()}세대` : ""}
                      {n.builder ? ` · ${n.builder}` : ""}
                    </p>
                    <div className="stat-3col">
                      <div>
                        <p className="stat-label">접수</p>
                        <p className="stat-num" style={{ fontSize: 15 }}>
                          {noticeReceiptLabel(n, today)}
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
          <p className="section-note">
            출처: {result.source}
            {result.fetchedAt ? ` · 조회 ${result.fetchedAt.slice(0, 10)}` : ""}
          </p>
          {result.note && (
            <Fold title="조회 안내">
              <p className="section-note">{result.note}</p>
            </Fold>
          )}
        </>
      )}
    </section>
  );
}
