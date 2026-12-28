// 전세 경로 실데이터 패널 + 청약 채널 탭.
// - 전세 먼저: 구 단위 전월세 실거래 집계(POST /api/rents 집계 모드)로
//   보증금 예산권 단지를 제안한다. 현재 전세 매물 존재는 보장하지 않는다.
// - 청약 대시보드: 청약홈 분양정보(POST /api/applyhome, scope nationwide,
//   무순위 포함, 서버 30분 캐시) 전국 게시판/카드. 가이드 홈에는 목록을
//   중복하지 않고 이 패널로 연결만 한다. 청약 카운트는 결론·KPI·건수 병기 칩에 둔다.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { keepValue, useKeptState } from "./keptState";
import { naverComplexSearchUrl } from "./externalLinks";
import {
  effectiveCashMan,
  formatMan,
  formatManFull,
  isNewlywedHousehold,
  jeonseInputFromConditions,
  JEONSE_SUPPORT,
  resolveConditions,
  type Conditions,
} from "./calc";
import {
  evaluateYouthEligibility,
  liveYouthNotices,
  youthDDay,
  youthDDayLabel,
  youthDDayShort,
  youthDepositShortageMan,
  YOUTH_BOARD_URL,
  YOUTH_CLOSING_SOON_DAYS,
  YOUTH_NOTICES,
  type YouthNotice,
} from "./youthHousing";
import { ReturnGuaranteeBadge } from "./jeonsePanel";
import { RemndrCompareBadge, RemndrCompareDetail } from "./remndrComparePanel";
import { isEndedNoticeStatus, remndrReceiptSplit } from "./remndrCompare";
import { evaluateJeonseLoans, evaluateReturnGuarantee } from "./jeonse";
import type { JeonseRegion } from "./jeonseCalc";
import type { JeonseSeed } from "./jeonseCalcPanel";
import { JeonseDetailSheet, jeonseVariantKey } from "./jeonseDetail";
import { Fold, Sheet } from "./ui";
import { PriceTextField } from "./amountField";
import { judgePriceTextInput } from "./inputFx";
import { ComplexSpecRows } from "./specRows";
import { districtLabel, parsePriceMan, type SearchPrefs } from "./find";
import {
  addressMatchesEntry,
  districtSelectionCount,
  districtSelectionLabel,
  entriesForSido,
  entryByName,
  normalizeDistrictSelection,
  queryMonthsCap,
  SIDO_LABEL,
  type Sido,
} from "./regions";
import { groupByComplex } from "./grouping";
import { formatHouseType } from "./plainWords";
import {
  formatDateKo,
  formatDateKoYear,
  formatDateRangeShort,
  formatDateShort,
  formatDateTimeShort,
} from "./format";
import { classifyHousingType, housingTypeChipText } from "./housingType";
import {
  applyhomeNoticeKey,
  APPLYHOME_SORT_LABELS,
  fetchApplyhome,
  fetchPublicRental,
  fetchRents,
  isRenewalOnly,
  jeonseMedianLabel,
  mergeRentResults,
  formatWonShort,
  filterApplyhomeNotices,
  noticeReceiptRange,
  sortApplyhomeNotices,
  SupplyError,
  type ApplyhomeNotice,
  type ApplyhomeResult,
  type ApplyhomeSortMode,
  type ApplyhomeStatusFilter,
  type PublicRentalNotice,
  type PublicRentalResult,
  type RentsResult,
} from "./rents";
import {
  APPLYHOME_AREAS,
  APPLYHOME_HIDDEN_FIELD_LABELS,
  kstDateTimeLabel,
  areaHeat,
  CHEONGYAK_SAVED_KEY,
  CHEONGYAK_SAVED_NOTICES_KEY,
  closingThermometer,
  deriveNoticeStatus,
  groupNoticesBySection,
  nearestClosing,
  noticeDdayLabel,
  parseSavedKeys,
  parseSavedNotices,
  priceBarRatios,
  statusCounts,
  toggleSavedKey,
  typeCounts,
  weekStrip,
} from "./cheongyak";
import { safeSetItem } from "./storage";
import { fetchedAtLabel, freshnessLabel } from "./freshness";
import { useMediaQuery } from "./useMediaQuery";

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

/**
 * 전세 조회 시군구 선택 바텀시트 — 전체(전역) 또는 여러 개 동시 선택.
 * 빈 배열이 전역이라는 규칙은 normalizeDistrictSelection이 단일 원천이고,
 * 검색 조건 칩(searchPrefs)과 같은 방식이다: 전체를 켜면 개별 칩은
 * 꺼진 채 전부 포함되고, 개별 칩을 누르면 그 지역부터 골라진다.
 * 시트 안에서는 초안만 바꾸고, 하단 버튼을 눌러야 조회에 반영된다.
 */
function JeonseDistrictPicker({
  sido,
  selected,
  onApply,
  onClose,
}: {
  sido: Sido;
  selected: string[];
  onApply: (next: string[]) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<string[]>(() =>
    normalizeDistrictSelection(sido, selected),
  );
  const [query, setQuery] = useState("");
  const entries = entriesForSido(sido);
  const visibleEntries = query.trim()
    ? entries.filter(
        (e) => e.name.includes(query.trim()) || draft.includes(e.name),
      )
    : entries;
  const count = districtSelectionCount(sido, draft);
  const months = queryMonthsCap(count, 3);
  const label = districtSelectionLabel(sido, draft);

  const toggle = (name: string) =>
    setDraft((prev) =>
      normalizeDistrictSelection(
        sido,
        prev.includes(name)
          ? prev.filter((d) => d !== name)
          : [...prev, name],
      ),
    );

  return (
    <Sheet label={`${SIDO_LABEL[sido]} 시군구 고르기`} onClose={onClose}>
      <div className="sheet-head">
        <h2 className="sheet-title">{SIDO_LABEL[sido]} 시군구 고르기</h2>
        <button
          type="button"
          className="sheet-close"
          aria-label="닫기"
          onClick={onClose}
        >
          ✕
        </button>
      </div>
      <p className="section-note" style={{ marginTop: 0 }}>
        전체를 고르거나 여러 개를 함께 골라도 한 번에 합쳐 조회. 이
        조회에만 사용해요 — 검색 조건은 바뀌지 않아요.
      </p>
      {entries.length > 12 && (
        <label className="find-field region-picker-search">
          <span>시군구 검색</span>
          <span className="field-input">
            <input
              type="search"
              value={query}
              placeholder="예: 관악, 해운대, 분당"
              aria-label="시군구 검색"
              onChange={(e) => setQuery(e.target.value)}
            />
          </span>
        </label>
      )}
      <div
        className="chip-row region-picker-chips"
        role="group"
        aria-label="전세 조회 시군구 선택"
      >
        <button
          type="button"
          className={draft.length === 0 ? "chip region-all-chip on" : "chip region-all-chip"}
          aria-pressed={draft.length === 0}
          onClick={() => setDraft([])}
        >
          {SIDO_LABEL[sido]} 전체 · {entries.length}개
        </button>
        {visibleEntries.map((entry) => (
          <button
            key={entry.name}
            type="button"
            className={draft.includes(entry.name) ? "chip on" : "chip"}
            aria-pressed={draft.includes(entry.name)}
            onClick={() => toggle(entry.name)}
          >
            {entry.name}
            {entry.regulated ? " · 규제" : ""}
          </button>
        ))}
        {visibleEntries.length === 0 && (
          <p className="section-note" role="status">
            검색에 맞는 시군구가 없어요.
          </p>
        )}
      </div>
      <div className="sheet-footer region-picker-footer">
        <p className="section-note region-picker-summary" role="status">
          {label} · 시군구 {count}개 · 최근 {months}개월로 조회
          {months < 3 ? " (넓어서 기간을 줄여요)" : ""}
        </p>
        <button
          type="button"
          className="btn primary"
          onClick={() => onApply(normalizeDistrictSelection(sido, draft))}
        >
          {label}로 조회하기
        </button>
      </div>
    </Sheet>
  );
}

export function JeonseSupplyPanel({
  prefs,
  conditions,
  onOpenCalc,
  calcOpen,
}: {
  prefs: SearchPrefs;
  conditions: Conditions;
  onOpenCalc: (seed?: JeonseSeed) => void;
  /** 계산기가 위에 떠 있으면 단지 상세는 쉰다 */
  calcOpen: boolean;
}) {
  const cond = resolveConditions(conditions);
  const cashMan = effectiveCashMan(conditions);
  const sido = prefs.sido ?? "seoul";
  // 대출 규칙은 찾는 지역을 따른다
  const region: JeonseRegion =
    sido === "seoul"
      ? "seoul"
      : sido === "gyeonggi" || sido === "incheon"
        ? "capital"
        : "local";
  // 상품별로 가진 현금에서 볼 수 있는 보증금. 자격이 안 되는 상품은 뺀다.
  const caps = evaluateJeonseLoans({
    ...jeonseInputFromConditions(conditions),
    depositMan: undefined,
    region: region === "local" ? "other" : region,
  })
    .filter((r) => r.status !== "ineligible" && ["seoul", "newlywed", "bank"].includes(r.id))
    .map((r) => ({
      name: r.name,
      capMan: jeonseDepositCapMan(
        cashMan,
        r.loanRatio,
        r.loanCapMan,
        r.depositCapMan ?? undefined,
      ),
    }))
    .sort((a, b) => b.capMan - a.capMan);
  const top = caps[0];
  const capMan = top?.capMan ?? 0;
  // 빈 배열 = 시도 전역(전체). 검색 조건 지역을 처음값으로만 가져오고,
  // 여기서 바꾼 선택은 이 조회에만 쓴다(검색 조건은 그대로).
  // 다른 탭에 다녀와도 찾아 둔 결과·예산이 남는다. 지역이나 내 숫자가
  // 바뀌면 key가 달라져 새로 시작한다.
  const prefsDistrictsKey = prefs.districts.join("|");
  const keepKey = `jeonse|${sido}|${prefsDistrictsKey}|${capMan}`;
  const [selected, setSelected] = useKeptState<string[]>(
    `${keepKey}|districts`,
    () => normalizeDistrictSelection(sido, prefs.districts),
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [budgetText, setBudgetText] = useKeptState(
    `${keepKey}|budget`,
    capMan > 0 ? (capMan % 100 === 0 ? formatMan(capMan) : formatManFull(capMan)) : "",
  );
  // 오류인 입력(음수·100억원 초과·해석 불가)은 조회 예산에 반영하지 않고
  // 마지막 유효값을 유지한다.
  const [lastValidBudgetMan, setLastValidBudgetMan] = useKeptState(`${keepKey}|valid`, () =>
    parsePriceMan(capMan > 0 ? (capMan % 100 === 0 ? formatMan(capMan) : formatManFull(capMan)) : ""),
  );
  const handleBudgetText = (text: string) => {
    setBudgetText(text);
    const judged = judgePriceTextInput(text, parsePriceMan(text));
    if (judged.state === "valid") setLastValidBudgetMan(judged.value);
    else if (judged.state === "empty") setLastValidBudgetMan(0);
  };
  const [state, setState] = useKeptState<LoadState<RentsResult>>(
    `${keepKey}|result`,
    { kind: "idle" },
    (value) => value.kind === "done",
  );
  // 나눠 조회 진행 상태: 완료한 구 수/전체 구 수 + 경과 초 + 부분 결과.
  const [progress, setProgress] = useState<{
    doneDistricts: number;
    totalDistricts: number;
    elapsedSec: number;
    partial: RentsResult | null;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const resultRef = useRef<HTMLDivElement | null>(null);
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string>>({});
  // 전세 단지 상세: 열린 그룹 키와, 상세에서 계산해 카드에 되돌린 전세가율.
  // 카드 첫 화면에서는 매매 표본이 없어 전세가율을 만들지 않는다.
  const [detailGroupKey, setDetailGroupKey] = useState<string | null>(null);
  const [ratioByVariant, setRatioByVariant] = useState<Record<string, number>>({});

  // 검색 조건의 시도·지역이 바뀌면 처음값으로 다시 맞춘다. 처음 그릴
  // 때는 남겨 둔 선택을 그대로 쓴다.
  const regionKeyRef = useRef(`${sido}|${prefsDistrictsKey}`);
  useEffect(() => {
    const regionKey = `${sido}|${prefsDistrictsKey}`;
    if (regionKeyRef.current === regionKey) return;
    regionKeyRef.current = regionKey;
    setSelected(normalizeDistrictSelection(sido, prefsDistrictsKey ? prefsDistrictsKey.split("|") : []));
  }, [sido, prefsDistrictsKey]);

  const districts = selected;
  const districtCount = districtSelectionCount(sido, districts);
  const expectedMonths = queryMonthsCap(districtCount, 3);
  const selectionLabel = districtSelectionLabel(sido, districts);
  const parsedBudgetMan = parsePriceMan(budgetText);
  const budgetMan =
    judgePriceTextInput(budgetText, parsedBudgetMan).state === "error"
      ? lastValidBudgetMan
      : parsedBudgetMan;
  const topGuarantee = evaluateReturnGuarantee({
    depositMan: budgetMan > 0 ? budgetMan : cond.jeonseDepositMan,
    homePriceMan: cond.jeonseHomePriceMan,
    seniorDebtMan: cond.jeonseSeniorDebtMan,
  });

  /**
   * 구를 5개씩 나눠 조회한다. 한 번에 25개 구를 부르면 20초 넘게
   * 아무것도 안 보이고, 일부 구가 실패하면 전체 순위가 흔들린다.
   * 나눠 부르면 도착한 구부터 부분 결과를 보여주고 진행 상태를
   * 알릴 수 있다. 단지는 한 구에만 속해 합치기는 정확하다.
   * baseResult가 있으면 실패 구 재조회로 보고 기존 결과에 합친다.
   */
  const lookup = async (
    nextDistricts: string[] = districts,
    baseResult: RentsResult | null = null,
  ) => {
    const all =
      nextDistricts.length > 0
        ? nextDistricts
        : entriesForSido(sido).map((e) => e.name);
    const months = queryMonthsCap(
      baseResult?.districtCount ?? all.length,
      3,
    );
    const chunks: string[][] = [];
    for (let i = 0; i < all.length; i += 5) chunks.push(all.slice(i, i + 5));
    const controller = new AbortController();
    abortRef.current = controller;
    const startedAt = Date.now();
    setState({ kind: "loading" });
    setProgress({
      doneDistricts: 0,
      totalDistricts: all.length,
      elapsedSec: 0,
      partial: baseResult,
    });
    const timer = window.setInterval(() => {
      setProgress((prev) =>
        prev
          ? { ...prev, elapsedSec: Math.floor((Date.now() - startedAt) / 1000) }
          : prev,
      );
    }, 1000);
    const results: RentsResult[] = [];
    let doneDistricts = 0;
    let cursor = 0;
    try {
      const worker = async () => {
        while (cursor < chunks.length) {
          const chunk = chunks[cursor]!;
          cursor += 1;
          const r = await fetchRents(
            { sido, districts: chunk, budgetMan, months },
            fetch,
            controller.signal,
          );
          results.push(r);
          doneDistricts += chunk.length;
          const merged = mergeRentResults(
            baseResult
              ? [{ ...baseResult, warnings: undefined }, ...results]
              : results,
            baseResult?.districtCount ?? all.length,
          );
          setProgress((prev) =>
            prev
              ? { ...prev, doneDistricts, partial: merged }
              : prev,
          );
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(3, chunks.length) }, worker),
      );
      const merged = mergeRentResults(
        baseResult
          ? [{ ...baseResult, warnings: undefined }, ...results]
          : results,
        baseResult?.districtCount ?? all.length,
      );
      if (!merged) throw new Error("empty");
      setState({ kind: "done", result: merged });
      // 조회 중에 다른 탭으로 옮겨도 돌아오면 결과가 보이게 남겨 둔다.
      keepValue(`${keepKey}|result`, { kind: "done", result: merged });
      // 완료하면 결과로 이동한다. 폼 맨 위에 머물러 결과가 생긴 줄
      // 모르는 문제를 막는다.
      requestAnimationFrame(() => {
        resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        const partial = mergeRentResults(results, all.length);
        if (partial && partial.status === "ok") {
          setState({ kind: "done", result: partial });
        } else {
          setState({ kind: "idle" });
        }
      } else {
        setState({
          kind: "error",
          message:
            err instanceof SupplyError
              ? err.message
              : "전세 실거래를 조회하지 못했어요. 잠시 뒤 다시 조회하면 볼 수 있어요.",
        });
      }
    } finally {
      window.clearInterval(timer);
      setProgress(null);
      abortRef.current = null;
    }
  };

  const result =
    state.kind === "done"
      ? state.result
      : state.kind === "loading"
        ? (progress?.partial ?? null)
        : null;
  return (
    <section aria-label="전세 실거래 단지 제안" className="card" style={{ marginBottom: 12 }}>
      <h3 style={{ marginTop: 0 }}>전세 실거래로 단지 찾기</h3>
      <p className="section-note">
        최근 전세 계약 집계 — 지역이 넓으면 최근 1~2개월만 조회. 지금
        전세 매물이 있다는 뜻은 아니에요.
      </p>
      {topGuarantee.status === "ineligible" && (
        <ReturnGuaranteeBadge
          depositMan={budgetMan > 0 ? budgetMan : cond.jeonseDepositMan}
          homePriceMan={cond.jeonseHomePriceMan}
          seniorDebtMan={cond.jeonseSeniorDebtMan}
        />
      )}
      <div className="find-field">
        <span>시군구</span>
        <button
          type="button"
          className="region-picker-btn"
          aria-haspopup="dialog"
          aria-label={`전세 조회 시군구 고르기, 지금 ${selectionLabel}`}
          onClick={() => setPickerOpen(true)}
        >
          <span className="region-picker-value">
            {selectionLabel}
            <span className="region-picker-count">
              시군구 {districtCount}개 · 최근 {expectedMonths}개월
            </span>
          </span>
          <span className="region-picker-action" aria-hidden="true">
            고르기 ▾
          </span>
        </button>
      </div>
      {pickerOpen && (
        <JeonseDistrictPicker
          sido={sido}
          selected={districts}
          onClose={() => setPickerOpen(false)}
          onApply={(next) => {
            setSelected(next);
            setPickerOpen(false);
            void lookup(next);
          }}
        />
      )}
      <div className="find-grid">
        <PriceTextField
          label="보증금 예산"
          value={budgetText}
          parsedMan={parsedBudgetMan}
          placeholder="3억3천"
          ariaLabel="전세 보증금 예산"
          onChange={handleBudgetText}
          className="find-field"
        />
      </div>
      {top && capMan > 0 && (
        <p className="section-note" role="note">
          첫 예산은 현금 {formatMan(cashMan)}과 {top.name} 한도로 닿는 최대
          보증금이에요 (자격 확인 필요)
        </p>
      )}
      <div className="find-links">
        {state.kind === "loading" ? (
          <button
            type="button"
            className="btn"
            onClick={() => abortRef.current?.abort()}
          >
            조회 취소
          </button>
        ) : (
          <button
            type="button"
            className="btn primary"
            onClick={() => void lookup()}
          >
            전세 단지 제안 받기
          </button>
        )}
        {budgetMan > 0 && (
          <button
            type="button"
            className="btn"
            onClick={() => onOpenCalc({ depositMan: budgetMan, region })}
          >
            이 예산으로 대출 한도 보기
          </button>
        )}
        <span className="section-note" role="status">
          {state.kind === "loading" && progress
            ? `전세 실거래 조회 중… ${progress.totalDistricts}개 시군구 중 ${progress.doneDistricts}개 완료 · ${progress.elapsedSec}초 지남. 도착한 구부터 아래에 표시해요. 공공데이터 응답이 느리면 20초 넘게 걸릴 수 있어요.`
            : `${selectionLabel} · 최근 ${expectedMonths}개월${budgetMan > 0 ? ` · 보증금 중앙값 ${formatMan(budgetMan)} 이하` : " · 예산 무관"}`}
        </span>
      </div>
      {state.kind === "loading" && progress && (
        <div
          className="jeonse-progress"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={progress.totalDistricts}
          aria-valuenow={progress.doneDistricts}
          aria-label="전세 조회 진행"
        >
          <span
            style={{
              width: `${progress.totalDistricts > 0 ? (progress.doneDistricts / progress.totalDistricts) * 100 : 0}%`,
            }}
          />
        </div>
      )}
      <Fold
        title="조회 기준·보증금 상한"
        summary={capMan > 0 ? `상한 최대 약 ${formatMan(capMan)}` : "중앙값 기준"}
      >
        <p className="section-note">
          전세 중앙값 기준. 시군구 3개까지는 최근 3개월, 그보다
          넓으면 호출량을 줄이려 최근 1~2개월만 조회. 지금 매물이
          있다는 뜻은 아니에요.
        </p>
        {capMan > 0 && (
          <p className="section-note">
            현금 {formatMan(cashMan)} 기준 보증금 상한 추정 —{" "}
            {caps.map((x) => `${x.name} 약 ${formatMan(x.capMan)}`).join(" · ")} (자격 확인 필요)
          </p>
        )}
        {topGuarantee.status !== "ineligible" && (
          <div style={{ margin: "12px 0" }} role="status">
            <span className={topGuarantee.status === "eligible" ? "verdict ok" : "verdict"}>
              반환보증 90% 규칙 · {topGuarantee.statusLabel}
              {topGuarantee.debtRatioPct !== null ? ` · ${topGuarantee.debtRatioPct}%` : ""}
            </span>
            <p className="section-note" style={{ margin: "8px 0 0" }}>
              {topGuarantee.message}
              {topGuarantee.maxDepositMan !== null && topGuarantee.status !== "check"
                ? ` 가입 가능 보증금 상한 약 ${formatMan(Math.max(0, topGuarantee.maxDepositMan))}.`
                : ""}
            </p>
          </div>
        )}
      </Fold>

      {state.kind === "error" && (
        <div className="dup-box" role="alert" style={{ marginTop: 12 }}>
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
        <div ref={resultRef} className="jeonse-results-anchor">
          {state.kind === "loading" && (
            <p className="section-note" role="status">
              조회 중 부분 결과 · 남은 구 도착 시 순위 변경 가능
            </p>
          )}
          <p className="section-note" role="status">
            {result.districts.length <= 2
              ? result.districts.join("·")
              : `${result.districts[0]} 외 ${result.districts.length - 1}개`}
            {result.districtCount !== undefined && result.districtCount > 2
              ? ` (시군구 ${result.districtCount}개)`
              : ""}{" "}
            · 최근 {result.months}개월 · 면적형 {result.suggestions.length}개 ·{" "}
            {freshnessLabel(result.fetchedAt, result.stale)}
            {result.warnings
              ? result.warnings.failedDistricts?.length
                ? ` · ${result.districtCount ?? result.districts.length}개 시군구 중 ${result.warnings.failedDistricts.length}개 조회 실패 (${result.warnings.failedDistricts.join("·")} 빠짐 — 순위가 바뀔 수 있어요)`
                : ` · 일부 기간 조회 실패 ${result.warnings.failedMonths}건`
              : ""}
          </p>
          {result.note && <p className="section-note">{result.note}</p>}
          {result.suggestions.length === 0 ? (
            <p className="section-note">
              예산권 전세 계약 단지 없음. 보증금 예산을 올리거나 다른 지역으로 조회할 수 있어요.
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
                const variantKey = jeonseVariantKey;
                const renderGroup = (group: (typeof groups)[number]) => {
                  const s =
                    group.variants.find((x) => variantKey(x) === selectedByGroup[group.key]) ??
                    group.variants[0]!;
                  const cls = classifyHousingType(s.name, s.areaSqm);
                  const guarantee = evaluateReturnGuarantee({ depositMan: s.medianDepositMan });
                  const ratioPct = ratioByVariant[variantKey(s)];
                  const renewalOnly = isRenewalOnly(s);
                  const conclusion = s.rentalLikely
                    ? `공공임대 단지로 보여요. 갱신 보증금 중앙값 ${formatMan(s.medianDepositMan)}은 일반 전세 시세가 아니에요.`
                    : renewalOnly
                      ? `갱신 계약 ${s.jeonseCount}건만 있어요. 보증금 중앙값 ${formatMan(s.medianDepositMan)}은 현재 시세보다 낮을 수 있어요.`
                      : s.jeonseCount < 3
                        ? `최근 ${result.months}개월 전세 계약이 ${s.jeonseCount}건뿐이라 ${s.jeonseCount === 1 ? "그 계약 보증금" : `중앙값 ${formatMan(s.medianDepositMan)}`}이 흔들릴 수 있어요. 계약 범위 ${formatMan(s.minDepositMan)}~${formatMan(s.maxDepositMan)} 병기.`
                      : ratioPct !== undefined && ratioPct >= 80
                      ? `※ 전세가율 ${ratioPct}%. 집값 하락 시 보증금 회수가 어려울 수 있습니다. 반환보증 가입 가능 여부 확인이 먼저 필요합니다.`
                      : budgetMan > 0 && s.medianDepositMan <= budgetMan
                        ? `예산 ${formatMan(budgetMan)} 안 · 최근 ${result.months}개월 계약 ${s.jeonseCount}건\u00a0· 거래 ${s.jeonseCount >= 5 ? "활발" : "있음"}.`
                        : `최근 ${result.months}개월 전세 계약 ${s.jeonseCount}건 · 중앙값 ${formatMan(s.medianDepositMan)}.`;
                  return (
                    <article className="card" key={group.key}>
                      <div className="card-title-row">
                        <h3 className="jeonse-card-title">{s.name}</h3>
                        <span className="spec-type-chip">{housingTypeChipText(cls)}</span>
                        {s.rentalLikely ? (
                          <span className="spec-type-chip">공공임대 추정</span>
                        ) : renewalOnly ? (
                          <span className="spec-type-chip">갱신 계약만</span>
                        ) : null}
                      </div>
                      <ComplexSpecRows
                        location={`${s.district} ${s.dong}`.trim()}
                        areaSqm={s.areaSqm}
                        buildYear={s.buildYear}
                      />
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
                              전용 {v.areaSqm}㎡
                            </button>
                          ))}
                        </div>
                      )}
                      <p
                        className={`jeonse-card-conclusion${s.rentalLikely || renewalOnly || (ratioPct !== undefined && ratioPct >= 80) ? " warn" : ""}`}
                      >
                        {conclusion}
                      </p>
                      <div className="stat-3col">
                        <div>
                          <p className="stat-label">{jeonseMedianLabel(s)}</p>
                          <p className="stat-num">{formatMan(s.medianDepositMan)}</p>
                          <p className="stat-note">
                            계약 {s.jeonseCount}건
                            {s.jeonseNewCount !== undefined
                              ? ` · 신규 ${s.jeonseNewCount}건`
                              : ""}
                            {" · "}
                            {formatMan(s.minDepositMan)}~{formatMan(s.maxDepositMan)}
                          </p>
                        </div>
                        <div>
                          <p className="stat-label">전세가율(보증금÷집값)</p>
                          <p className={`stat-num${ratioPct !== undefined && ratioPct >= 80 ? " warn" : ""}`}>
                            {ratioPct !== undefined ? `${ratioPct}%` : "상세 확인"}
                          </p>
                          <p className="stat-note">
                            {ratioPct !== undefined
                              ? "같은 면적 매매 중앙값 대비"
                              : "매매 실거래와 맞춰 계산"}
                          </p>
                        </div>
                        <div>
                          <p className="stat-label">최근 계약</p>
                          <p className="stat-num">
                            {formatDateShort(s.latestDate)}
                          </p>
                          <p className="stat-note">
                            {formatMan(s.latestDepositMan)} · {s.jeonseCount}건
                            {s.medianMonthlyRentMan !== null
                              ? ` · 월세 중앙값 ${formatMan(s.medianMonthlyRentMan)}`
                              : ""}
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
                      <div className="jeonse-card-actions">
                        <button
                          type="button"
                          className="btn primary"
                          aria-haspopup="dialog"
                          onClick={() => setDetailGroupKey(group.key)}
                        >
                          단지 상세 보기
                        </button>
                        <a
                          className="btn link-btn"
                          target="_blank"
                          rel="noreferrer"
                          href={naverComplexSearchUrl(s.district, s.dong, s.name)}
                        >
                          네이버에서 매물 검색
                        </a>
                      </div>
                    </article>
                  );
                };
                const unknown = groups.filter((g) =>
                  g.variants.every((x) => classifyHousingType(x.name, x.areaSqm).type === "unknown"),
                );
                const known = groups.filter((g) => !unknown.includes(g));
                const detailGroup =
                  groups.find((g) => g.key === detailGroupKey) ?? null;
                const detailInitial = detailGroup
                  ? (detailGroup.variants.find(
                      (x) => variantKey(x) === selectedByGroup[detailGroup.key],
                    ) ?? detailGroup.variants[0]!)
                  : null;
                return (
                  <>
                    {known.length > 0 && <div className="card-list jeonse-card-list">{known.map(renderGroup)}</div>}
                    {unknown.length > 0 && (
                      <>
                        <h4 className="section-title">유형 미확인 {unknown.length}곳</h4>
                        <p className="section-note">아파트·오피스텔 구분 근거 약함</p>
                        <div className="card-list jeonse-card-list">{unknown.map(renderGroup)}</div>
                      </>
                    )}
                    {detailGroup && detailInitial && (
                      <Sheet
                        label={`${detailInitial.name} 전세 단지 상세`}
                        inactive={calcOpen}
                        onClose={() => setDetailGroupKey(null)}
                      >
                        <JeonseDetailSheet
                          variants={detailGroup.variants}
                          initial={detailInitial}
                          conditions={conditions}
                          budgetMan={budgetMan}
                          aggregateMonths={result.months}
                          onClose={() => setDetailGroupKey(null)}
                          onOpenCalc={onOpenCalc}
                          region={region}
                          onRatio={(key, ratioPct) =>
                            setRatioByVariant((prev) =>
                              prev[key] === ratioPct
                                ? prev
                                : { ...prev, [key]: ratioPct },
                            )
                          }
                        />
                      </Sheet>
                    )}
                  </>
                );
              })()}
            </>
          )}
          <p className="section-note">※ 계약 전 반환보증 가입 가능액과 등기부 확인이 필요합니다.</p>
          {state.kind === "done" &&
            result.warnings?.failedDistricts &&
            result.warnings.failedDistricts.length > 0 && (
              <button
                type="button"
                className="btn"
                onClick={() =>
                  void lookup(result.warnings!.failedDistricts!, result)
                }
              >
                빠진 {result.warnings.failedDistricts.length}개 구만 다시 조회
              </button>
            )}
        </div>
      )}
    </section>
  );
}

const APPLYHOME_STATUS_FILTERS: { id: ApplyhomeStatusFilter; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "closing", label: "마감 임박" },
  // 접수 중 건수·필터는 마감 임박을 포함한다.
  { id: "open", label: "접수 중" },
  { id: "upcoming", label: "접수 예정" },
  { id: "waiting", label: "발표·계약 대기" },
  { id: "unknown", label: "일정 미확인" },
  { id: "remndr", label: "무순위·잔여" },
];

const APPLYHOME_PRICE_CAPS: { label: string; capMan: number | null }[] = [
  { label: "분양가 전체", capMan: null },
  { label: "5억 이하", capMan: 50_000 },
  { label: "7억 이하", capMan: 70_000 },
  { label: "10억 이하", capMan: 100_000 },
  { label: "15억 이하", capMan: 150_000 },
];


function noticePriceLabel(n: ApplyhomeNotice): string {
  if (n.minPriceMan === null || n.maxPriceMan === null) return "공고문 원문 보기";
  return n.minPriceMan === n.maxPriceMan
    ? formatMan(n.minPriceMan)
    : `${formatMan(n.minPriceMan)}~${formatMan(n.maxPriceMan)}`;
}

function noticeDeposit10Man(n: ApplyhomeNotice): number | null {
  return n.minPriceMan !== null ? Math.round(n.minPriceMan * 0.1) : null;
}


/**
 * 청약 공고 상세 본문. 모바일은 Sheet(드로어) 안에, 데스크톱(1024px+)은
 * 오른쪽 고정 패널 안에 같은 컴포넌트를 넣는다. 숫자·문구는 기존 그대로.
 * onClose가 없으면(데스크톱 패널) 닫기 버튼을 그리지 않는다.
 */
function ApplyhomeNoticeDetail({
  notice,
  today,
  cashMan,
  conditions,
  sourceLabel,
  star,
  onClose,
  allNotices,
}: {
  notice: ApplyhomeNotice;
  today: string;
  cashMan: number;
  conditions: Conditions;
  sourceLabel: string;
  star: ReactNode;
  onClose?: () => void;
  allNotices: ApplyhomeNotice[];
}) {
  const isRemndr = notice.category === "remndr";
  return (
    <>
      <div className="sheet-head">
        <h2 className="sheet-title">{notice.name}</h2>
        {star}
        {onClose && (
          <button
            type="button"
            className="sheet-close"
            aria-label="닫기"
            onClick={onClose}
          >
            ✕
          </button>
        )}
      </div>
      <p className="card-meta">
        {notice.areaName ? `${notice.areaName} · ` : ""}
        {notice.address || "주소 미확인"}
        {notice.totalHouseholds
          ? ` · 공급 ${notice.totalHouseholds.toLocaleString()}세대`
          : ""}
        {notice.builder ? ` · ${notice.builder}` : ""}
      </p>
      <div className="chip-row" style={{ margin: "12px 0 0" }}>
        <span className="signal-chip">{notice.categoryLabel}</span>
        {notice.houseTypeName && (
          <span className="signal-chip">{formatHouseType(notice.houseTypeName)}</span>
        )}
        <span className="signal-chip">{noticeDdayLabel(notice, today)}</span>
        {(notice.hiddenFields ?? []).length > 0 && (
          <span className="signal-chip">
            {[
              ...new Set(
                (notice.hiddenFields ?? []).map(
                  (f) => APPLYHOME_HIDDEN_FIELD_LABELS[f] ?? f,
                ),
              ),
            ].join("·")}{" "}
            변경 확인 중
          </span>
        )}
        {notice.missingSince && (
          <span className="signal-chip">청약홈 목록에서 사라진 공고</span>
        )}
      </div>
      {(notice.hiddenFields ?? []).length > 0 && (
        <p className="section-note" role="status">
          바뀐 내용이 있어 원문 확인 전까지 해당 항목을 비워 둡니다.
          청약홈 공고 원문이 기준입니다.
        </p>
      )}

      {isRemndr && (
        <RemndrCompareDetail
          notice={notice}
          allNotices={allNotices}
          conditions={conditions}
        />
      )}

      <h3 className="cheongyak-widget-title" style={{ marginTop: 16 }}>
        일정
      </h3>
      <ol className="cheongyak-timeline">
        {[
          {
            label: "모집공고",
            date: notice.recruitDate ? formatDateKoYear(notice.recruitDate) : null,
            note: notice.recruitDate ? "" : "미확인",
          },
          {
            label: "청약 접수",
            date:
              notice.receiptBegin || notice.receiptEnd
                ? `${formatDateKoYear(notice.receiptBegin) || "미확인"} ~ ${formatDateKoYear(notice.receiptEnd) || "미확인"}`
                : null,
            note:
              notice.receiptDays !== null
                ? `${notice.receiptDays}일 · 특별공급·순위 합친 기간`
                : "미확인",
          },
          {
            label: "당첨자 발표",
            date: notice.winnerDate ? formatDateKoYear(notice.winnerDate) : null,
            note: notice.winnerDate ? "" : "미확인",
          },
          {
            label: "계약",
            date: notice.contractBegin
              ? `${formatDateKoYear(notice.contractBegin)}${notice.contractEnd ? ` ~ ${formatDateKoYear(notice.contractEnd)}` : ""}`
              : null,
            note: notice.contractBegin ? "" : "미확인",
          },
        ].map((step) => (
          <li key={step.label} className={step.date ? "" : "unknown"}>
            <span className="cheongyak-timeline-dot" aria-hidden="true" />
            <span className="cheongyak-timeline-label">{step.label}</span>
            <span className="cheongyak-timeline-date">
              {step.date ?? "미확인"}
              {step.note ? ` · ${step.note}` : ""}
            </span>
          </li>
        ))}
      </ol>
      {(notice.receiptPhases ?? []).length > 0 && (
        <>
          <h3 className="cheongyak-widget-title" style={{ marginTop: 16 }}>
            구분별 접수 일정
          </h3>
          <ul className="cheongyak-phase-list">
            {(notice.receiptPhases ?? []).map((phase) => (
              <li key={`${phase.label}-${phase.begin ?? ""}`}>
                <span>{phase.label}</span>
                <span>
                  {phase.begin ?? "미확인"} ~ {phase.end ?? "미확인"}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {(notice.changeHistory ?? []).length > 0 && (
        <p className="section-note" role="status">
          변경 확인 완료:{" "}
          {(notice.changeHistory ?? [])
            .map(
              (c) =>
                `${APPLYHOME_HIDDEN_FIELD_LABELS[c.field] ?? c.field} (${kstDateTimeLabel(c.confirmedAt) ?? c.confirmedAt} 확인)`,
            )
            .join(" · ")}
        </p>
      )}

      <dl className="detail">
        <div>
          <dt>세대·주택형</dt>
          <dd>
            {notice.totalHouseholds
              ? `공급 ${notice.totalHouseholds.toLocaleString()}세대`
              : "공급세대 미확인"}
            {(notice.houseTypeDetails ?? []).length > 0 ? (
              <span className="cheongyak-type-table">
                {(notice.houseTypeDetails ?? []).map((d) => (
                  <span key={d.type} className="cheongyak-type-row">
                    <span>
                      {formatHouseType(d.type)} ({d.type})
                    </span>
                    <span>
                      {d.households !== null
                        ? `${d.households.toLocaleString()}세대`
                        : "세대 미확인"}
                      {" · "}
                      {d.topAmountMan !== null
                        ? formatMan(d.topAmountMan)
                        : "금액 미확인"}
                    </span>
                  </span>
                ))}
              </span>
            ) : notice.houseTypes.length > 0 ? (
              ` · 주택형 ${notice.houseTypes.map(formatHouseType).join(", ")} (세대·금액은 원문 확인)`
            ) : (
              " · 주택형별 세대·금액은 원문 확인"
            )}
          </dd>
        </div>
        <div>
          <dt>분양가</dt>
          <dd>
            {noticePriceLabel(notice)}
            {" · 주택형별 분양최고금액 범위"}
          </dd>
        </div>
        <div>
          <dt>계약금</dt>
          <dd>
            {noticeDeposit10Man(notice) !== null
              ? `계약금 10% 가정으로 ${formatMan(noticeDeposit10Man(notice) ?? 0)} (최저 분양가 기준 추정)`
              : "분양가 미확인이라 추정할 수 없습니다"}
            {noticeDeposit10Man(notice) !== null && cashMan > 0
              ? (noticeDeposit10Man(notice) ?? 0) <= cashMan
                ? " · 현금 범위 안"
                : ` · 현금보다 ${formatMan((noticeDeposit10Man(notice) ?? 0) - cashMan)} 부족`
              : ""}
            <br />
            ※ 실제 계약금 비율·금액은 공고문 확인이 필요합니다.
          </dd>
        </div>
        <div>
          <dt>자격</dt>
          <dd>
            ※ 신청 자격은 공고문 확인이 필요합니다. 자격 미숙지로 인한 불이익은 신청자 본인에게 있습니다. 공고마다 다르고 세대 합산
            소득·자산·무주택 기간을 입력만으로 확정할 수 없어 이 화면에서
            판정하지 않습니다. 모집공고 원문이 기준입니다.
          </dd>
        </div>
        <div>
          <dt>출처</dt>
          <dd>
            {sourceLabel}
          </dd>
        </div>
      </dl>
      {!isRemndr && notice.url ? (
        <a
          className="btn primary link-btn"
          style={{ marginTop: 16 }}
          target="_blank"
          rel="noreferrer"
          href={notice.url}
        >
          청약홈 공고 원문 보기
        </a>
      ) : !isRemndr ? (
        <p className="section-note" style={{ marginTop: 16 }}>
          원문 링크 없음. 청약홈에서 단지명으로 검색하면 원문을 볼 수 있어요.
        </p>
      ) : null}
    </>
  );
}

/**
 * 청약 대시보드: 청약 탭의 첫 패널(공공임대·청년안심이 아래 이어짐).
 * Space 청약 대시보드(ceongyag-daesibodeu) 이식: 검색·게시판/카드·★ 헤더
 * → 오늘 결론 히어로(KPI 3개·마감 온도계·가장 가까운 마감) → 앞으로 7일
 * → 지역 히트 → 유형·상태 칩(건수 병기) → 상태 섹션 목록(정렬 5종)
 * → 상세 시트/패널 → 운영 안내 카드. 기본 범위는 전국이고 서울 건수를
 * 지역 히트와 히어로에 병기한다. 접수 종료 후 발표·계약이 남은 공고는
 * 발표·계약 대기 섹션으로 남기고, 모두 끝난 담은 공고는 스냅샷으로
 * 담은 것만 보기에서 유지한다.
 * 수집 저장소(D1)를 읽고, 실패·stale이면 요청 시 조회로 폴백한다. 화면에는 수집 시각만 짧게
 * 적고, 분모·구간 정의·포함 기준 같은 내부 집계 설명은 병기하지
 * 않는다(Kim 지시 2026-12-22).
 */
export function ApplyhomePanel({
  prefs,
  conditions,
}: {
  prefs: SearchPrefs;
  conditions: Conditions;
}) {
  const cond = resolveConditions(conditions);
  const mySido = prefs.sido ?? "seoul";
  // 기본은 전국(Space 대시보드 이식). 서울 건수는 히어로·지역 히트에
  // 병기하고, 내 시도만 보기는 범위 칩으로 전환한다.
  // 고른 거르기는 다른 탭에 다녀와도 남긴다(새로고침하면 처음으로).
  const [scope, setScope] = useKeptState<string>("applyhome|scope", "nationwide");
  const [state, setState] = useState<LoadState<ApplyhomeResult>>({ kind: "idle" });
  const [statusFilter, setStatusFilter] = useKeptState<ApplyhomeStatusFilter>("applyhome|status", "all");
  const [areaFilter, setAreaFilter] = useKeptState<string>("applyhome|area", "");
  const [typeFilter, setTypeFilter] = useKeptState<string>("applyhome|type", "");
  const [priceCapMan, setPriceCapMan] = useKeptState<number | null>("applyhome|priceCap", null);
  const [onlyMyDistricts, setOnlyMyDistricts] = useKeptState("applyhome|mine", false);
  const [query, setQuery] = useKeptState("applyhome|query", "");
  const [sortMode, setSortMode] = useKeptState<ApplyhomeSortMode>("applyhome|sort", "recommended");
  const [view, setView] = useKeptState<"board" | "card">("applyhome|view", "board");
  const [savedOnly, setSavedOnly] = useKeptState("applyhome|saved", false);
  const [dayFilter, setDayFilter] = useKeptState<string>("applyhome|day", "");
  const [savedKeys, setSavedKeys] = useState<string[]>(() => {
    try {
      return parseSavedKeys(localStorage.getItem(CHEONGYAK_SAVED_KEY));
    } catch {
      return [];
    }
  });
  const [savedNotices, setSavedNotices] = useState<ApplyhomeNotice[]>(() => {
    try {
      return parseSavedNotices(localStorage.getItem(CHEONGYAK_SAVED_NOTICES_KEY));
    } catch {
      return [];
    }
  });
  const [visibleCount, setVisibleCount] = useKeptState("applyhome|count", 20);
  const [selected, setSelected] = useState<ApplyhomeNotice | null>(null);
  // 상세 패널은 1280px 이상에서만 오른쪽 열로 열고, 1024~1279px는
  // 2열(위젯+목록)이라 상세를 시트로 연다. 가운데 열이 좁아져
  // 컨트롤이 여러 줄로 쌓이던 문제를 피하기 위해서다.
  const isDesktop = useMediaQuery(1280);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [today, setToday] = useState(
    () => new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10),
  );
  const listRef = useRef<HTMLDivElement | null>(null);

  // 자정을 넘기면 D-day를 다시 계산한다(프로토콜 §3.3).
  useEffect(() => {
    const timer = window.setInterval(() => {
      setToday(new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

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
            : "분양정보를 조회하지 못했어요. 잠시 뒤 다시 조회하면 볼 수 있어요.",
      });
    }
  };

  // 탭을 열면 바로 조회하고, 서버 캐시 주기(30분)마다 다시 검색한다.
  useEffect(() => {
    void lookup(scope);
    const timer = window.setInterval(() => void lookup(scope), 30 * 60 * 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  const result = state.kind === "done" ? state.result : null;
  const allNotices = useMemo(() => result?.notices ?? [], [result]);
  const counts = result?.counts ?? null;
  const types = useMemo(() => typeCounts(allNotices), [allNotices]);
  const chipCounts = useMemo(() => statusCounts(allNotices), [allNotices]);
  const savedSet = useMemo(() => new Set(savedKeys), [savedKeys]);

  // 담은 공고가 목록에 있을 때 스냅샷을 최신으로 맞춰 둔다. 일정이
  // 모두 끝나 서버 목록에서 빠져도 담은 것만 보기에서 유지된다.
  useEffect(() => {
    if (allNotices.length === 0 || savedKeys.length === 0) return;
    const byKey = new Map(
      savedNotices.map((n) => [applyhomeNoticeKey(n), n] as const),
    );
    let changed = false;
    for (const n of allNotices) {
      const key = applyhomeNoticeKey(n);
      if (!savedSet.has(key)) continue;
      const prev = byKey.get(key);
      if (!prev || JSON.stringify(prev) !== JSON.stringify(n)) {
        byKey.set(key, n);
        changed = true;
      }
    }
    if (!changed) return;
    const next = [...byKey.values()].filter((n) =>
      savedSet.has(applyhomeNoticeKey(n)),
    );
    setSavedNotices(next);
    safeSetItem(CHEONGYAK_SAVED_NOTICES_KEY, JSON.stringify(next));
  }, [allNotices, savedKeys, savedSet, savedNotices]);

  // 서버 목록에 없는 담은 공고(일정 종료·범위 밖). 담은 것만 볼 때만
  // 목록에 합치고, 집계·온도계·지역 히트 분모에는 넣지 않는다.
  const extraSaved = useMemo(() => {
    const present = new Set(allNotices.map((n) => applyhomeNoticeKey(n)));
    return savedNotices
      .filter(
        (n) =>
          savedSet.has(applyhomeNoticeKey(n)) &&
          !present.has(applyhomeNoticeKey(n)),
      )
      .map((n) => ({ ...n, status: deriveNoticeStatus(n, today) }));
  }, [allNotices, savedNotices, savedSet, today]);

  const filtered = useMemo(
    () =>
      filterApplyhomeNotices(savedOnly ? [...allNotices, ...extraSaved] : allNotices, {
        status: statusFilter,
        area: areaFilter,
        type: typeFilter,
        priceCapMan,
        query,
        savedOnly,
        savedKeys: savedSet,
      })
        .filter((n) => {
          if (!onlyMyDistricts || prefs.districts.length === 0) return true;
          return prefs.districts.some((d) => {
            const entry = entryByName(d);
            return entry ? addressMatchesEntry(n.address, entry) : n.address.includes(d);
          });
        })
        .filter(
          (n) =>
            !dayFilter || n.receiptBegin === dayFilter || n.receiptEnd === dayFilter,
        ),
    [
      allNotices,
      statusFilter,
      areaFilter,
      typeFilter,
      priceCapMan,
      query,
      savedOnly,
      savedSet,
      onlyMyDistricts,
      prefs.districts,
      dayFilter,
      extraSaved,
    ],
  );
  const notices = useMemo(
    () => sortApplyhomeNotices(filtered, sortMode),
    [filtered, sortMode],
  );
  const visible = notices.slice(0, visibleCount);
  const desktopNotice =
    notices.find(
      (n) => selected && applyhomeNoticeKey(n) === applyhomeNoticeKey(selected),
    ) ??
    notices[0] ??
    null;
  const openNotice = (n: ApplyhomeNotice) => {
    setSelected(n);
    if (!isDesktop) setSheetOpen(true);
  };
  const thermometer = useMemo(
    () => closingThermometer(allNotices, today),
    [allNotices, today],
  );
  const week = useMemo(() => weekStrip(allNotices, today), [allNotices, today]);
  const heat = useMemo(() => areaHeat(allNotices), [allNotices]);
  const seoulCount = heat.find((h) => h.area === "서울")?.count ?? 0;
  const nearest = useMemo(
    () => nearestClosing(allNotices, today),
    [allNotices, today],
  );
  // 상태 섹션 분리는 기본 정렬에서만 한다. 가격·세대 정렬을 섹션으로
  // 나누면 정렬 순서가 섹션 안에서만 성립해 기준 문구와 어긋난다.
  const sectioned = sortMode === "recommended";
  const sectionTotals = useMemo(
    () => groupNoticesBySection(notices),
    [notices],
  );
  const visibleSections = useMemo(
    () => groupNoticesBySection(visible),
    [visible],
  );
  // 무순위 칩 건수는 전체를 센다. 신청 가능한 건수와 접수 끝난 건수는
  // 목록 위 안내에서 나눠 말한다(C1 — 접수 끝난 공고가 신청 가능한
  // 것처럼 보이지 않게, 그렇다고 목록에서 빼지도 않는다).
  const remndrSplit = useMemo(() => remndrReceiptSplit(notices), [notices]);
  const filterActive =
    statusFilter !== "all" ||
    areaFilter !== "" ||
    typeFilter !== "" ||
    priceCapMan !== null ||
    onlyMyDistricts ||
    query.trim() !== "" ||
    savedOnly ||
    dayFilter !== "";

  const resetVisible = () => setVisibleCount(20);
  const resetFilters = () => {
    setStatusFilter("all");
    setAreaFilter("");
    setTypeFilter("");
    setPriceCapMan(null);
    setOnlyMyDistricts(false);
    setQuery("");
    setSavedOnly(false);
    setDayFilter("");
    resetVisible();
  };

  const toggleSaved = (notice: ApplyhomeNotice) => {
    const key = applyhomeNoticeKey(notice);
    const next = toggleSavedKey(savedKeys, key);
    setSavedKeys(next);
    safeSetItem(CHEONGYAK_SAVED_KEY, JSON.stringify(next));
    const nextNotices = next.includes(key)
      ? [
          ...savedNotices.filter((n) => applyhomeNoticeKey(n) !== key),
          notice,
        ]
      : savedNotices.filter((n) => applyhomeNoticeKey(n) !== key);
    setSavedNotices(nextNotices);
    safeSetItem(CHEONGYAK_SAVED_NOTICES_KEY, JSON.stringify(nextNotices));
  };

  // 보기 전환 시 목록으로 바로 이동한다(목록이 한참 아래라 안 보이던 문제 방지).
  const changeView = (next: "board" | "card") => {
    setView(next);
    requestAnimationFrame(() => {
      listRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  };

  const pickArea = (area: string) => {
    if (scope !== "nationwide") setScope("nationwide");
    setAreaFilter((prev) => (prev === area ? "" : area));
    resetVisible();
  };

  const scopeLabel =
    scope === "nationwide"
      ? "전국"
      : (SIDO_LABEL[scope as keyof typeof SIDO_LABEL] ?? scope);
  const cashCapMan = cond.cashMan > 0 ? cond.cashMan * 10 : null;

  const railClass = (n: ApplyhomeNotice) =>
    n.status === "closing"
      ? "rail-coral"
      : n.status === "open"
        ? "rail-ok"
        : n.status === "upcoming"
          ? "rail-borderline"
          : "rail-short";

  const starButton = (n: ApplyhomeNotice) => {
    const saved = savedSet.has(applyhomeNoticeKey(n));
    return (
      <button
        type="button"
        className={saved ? "cheongyak-star on" : "cheongyak-star"}
        aria-pressed={saved}
        aria-label={saved ? `${n.name} 담기 취소` : `${n.name} 담기`}
        onClick={(e) => {
          e.stopPropagation();
          toggleSaved(n);
        }}
      >
        {saved ? "★" : "☆"}
      </button>
    );
  };

  const verdictClass = (n: ApplyhomeNotice) =>
    n.status === "closing"
      ? "verdict danger"
      : n.status === "open"
        ? "verdict ok"
        : "verdict neutral";

  const renderNotice = (n: ApplyhomeNotice) => {
    const isSel = Boolean(
      desktopNotice &&
        applyhomeNoticeKey(n) === applyhomeNoticeKey(desktopNotice),
    );
    if (view === "board") {
      return (
        <div
          key={applyhomeNoticeKey(n)}
          className={`cheongyak-row cand-card ${railClass(n)}${isSel ? " selected" : ""}`}
          role="listitem"
        >
          <button
            type="button"
            className="cheongyak-row-main"
            aria-pressed={isDesktop ? isSel : undefined}
            onClick={() => openNotice(n)}
          >
            <span className="cheongyak-row-top">
              <span className={verdictClass(n)}>{noticeDdayLabel(n, today)}</span>
              <span className="cheongyak-row-meta">
                {n.areaName} · {n.categoryLabel}
                {n.houseTypeName ? ` · ${formatHouseType(n.houseTypeName)}` : ""}
                {n.receiptDays !== null &&
                n.receiptDays <= 2 &&
                n.status !== "waiting" &&
                n.status !== "closed"
                  ? ` · 접수 ${n.receiptDays}일뿐`
                  : ""}
              </span>
            </span>
            <span className="cheongyak-row-name">{n.name}</span>
            <span className="cheongyak-row-meta">
              접수 {noticeReceiptRange(n)}
              {n.totalHouseholds
                ? ` · ${n.totalHouseholds.toLocaleString()}세대`
                : ""}
              {" · 분양가 "}
              {noticePriceLabel(n)}
            </span>
            {/* 신청 가능한 무순위는 스크롤 없이 판정 조회 시작(C1) */}
            <RemndrCompareBadge
              notice={n}
              conditions={conditions}
              eager={n.category === "remndr" && !isEndedNoticeStatus(n.status)}
            />
          </button>
          {starButton(n)}
        </div>
      );
    }
    const deposit10 = noticeDeposit10Man(n);
    const shortReceipt =
      n.receiptDays !== null &&
      n.receiptDays <= 2 &&
      n.status !== "waiting" &&
      n.status !== "closed";
    const bar = priceBarRatios(n, cashCapMan);
    return (
      <article
        className={`card cand-card ${railClass(n)}${isSel ? " selected" : ""}`}
        key={applyhomeNoticeKey(n)}
      >
        <div className="card-head">
          <h3>{n.name}</h3>
          <span className={verdictClass(n)}>{noticeDdayLabel(n, today)}</span>
          {starButton(n)}
        </div>
        <p className="card-meta">
          {n.areaName ? `${n.areaName} · ` : ""}
          {n.address || n.areaName}
          {n.totalHouseholds
            ? ` · ${n.totalHouseholds.toLocaleString()}세대`
            : ""}
        </p>
        <div className="chip-row" style={{ margin: "8px 0 0" }}>
          <span className="signal-chip">
            {n.category === "remndr" && n.houseTypeName
              ? formatHouseType(n.houseTypeName)
              : n.categoryLabel}
          </span>
          {shortReceipt && (
            <span className="signal-chip">접수 {n.receiptDays}일뿐</span>
          )}
          {n.houseTypeName && n.category !== "remndr" && (
            <span className="signal-chip">{formatHouseType(n.houseTypeName)}</span>
          )}
        </div>
        <div className="stat-3col">
          <div>
            <p className="stat-label">접수</p>
            <p className="stat-num compact">{noticeReceiptRange(n)}</p>
            <p className="stat-note">
              {n.recruitDate ? `공고 ${formatDateKo(n.recruitDate)}` : "공고일 미확인"}
            </p>
          </div>
          <div>
            <p className="stat-label">분양가(최고금액)</p>
            <p className="stat-num compact">{noticePriceLabel(n)}</p>
            <p className="stat-note">
              {n.houseTypes.length > 0
                ? `주택형 ${n.houseTypes.slice(0, 3).map(formatHouseType).join(", ")}`
                : "주택형별 금액 미확인"}
            </p>
          </div>
          <div>
            <p className="stat-label">계약금 10% 가정</p>
            <p className="stat-num compact">
              {deposit10 !== null ? formatMan(deposit10) : "-"}
            </p>
            <p className="stat-note">
              {deposit10 !== null && cond.cashMan > 0
                ? deposit10 <= cond.cashMan
                  ? "현금 범위 안"
                  : `현금보다 ${formatMan(deposit10 - cond.cashMan)} 부족`
                : "최저 분양가 기준 추정"}
            </p>
          </div>
        </div>
        {bar && (
          <span className="price-bar" aria-hidden="true">
            <span className="price-bar-track">
              <span
                className="price-bar-fill"
                style={{ width: `${bar.fillRatio * 100}%` }}
              />
              {bar.overRatio > 0 && bar.capRatio !== null && (
                <span
                  className="price-bar-over"
                  style={{
                    left: `${bar.capRatio * 100}%`,
                    width: `${bar.overRatio * 100}%`,
                  }}
                />
              )}
              {bar.capRatio !== null && (
                <span
                  className="price-bar-tick"
                  style={{ left: `${bar.capRatio * 100}%` }}
                />
              )}
            </span>
            <span className="price-bar-labels">
              <span>분양가 {noticePriceLabel(n)}</span>
              {cashCapMan !== null && (
                <span>
                  눈금: 현금×10 {formatMan(cashCapMan)} (계약금 10% 가정)
                </span>
              )}
            </span>
          </span>
        )}
        {/* 신청 가능한 무순위는 스크롤 없이 판정 조회 시작(C1) */}
        <RemndrCompareBadge
          notice={n}
          conditions={conditions}
          eager={n.category === "remndr" && !isEndedNoticeStatus(n.status)}
        />
        <div className="card-actions">
          <button
            type="button"
            className="btn primary card-open"
            aria-pressed={isDesktop ? isSel : undefined}
            onClick={() => openNotice(n)}
          >
            공고 상세
          </button>
          {n.url && (
            <a
              className="btn link-btn"
              target="_blank"
              rel="noreferrer"
              href={n.url}
            >
              청약홈 원문
            </a>
          )}
        </div>
      </article>
    );
  };

  const openTotal = counts ? counts.closing + counts.open : chipCounts.open;

  return (
    <section aria-label="청약 대시보드" className="cheongyak-dashboard">
      {/* 검색·게시판/카드·★ 헤더 */}
      <div className="cheongyak-toolbar cheongyak-headbar">
        <label className="cheongyak-search">
          <span className="sr-only">공고 검색</span>
          <input
            type="search"
            value={query}
            placeholder="단지명·주소·시공사 검색"
            aria-label="공고 검색"
            onChange={(e) => {
              setQuery(e.target.value);
              resetVisible();
            }}
          />
        </label>
        <div
          className="segmented cheongyak-view-toggle"
          role="group"
          aria-label="보기 방식"
        >
          <button
            type="button"
            className={view === "board" ? "segmented-btn on" : "segmented-btn"}
            aria-pressed={view === "board"}
            onClick={() => changeView("board")}
          >
            게시판
          </button>
          <button
            type="button"
            className={view === "card" ? "segmented-btn on" : "segmented-btn"}
            aria-pressed={view === "card"}
            onClick={() => changeView("card")}
          >
            카드
          </button>
        </div>
        <button
          type="button"
          className={savedOnly ? "chip on" : "chip"}
          aria-pressed={savedOnly}
          onClick={() => {
            setSavedOnly((v) => !v);
            resetVisible();
          }}
        >
          ★ 담은 것만{savedKeys.length > 0 ? ` ${savedKeys.length}` : ""}
        </button>
      </div>

      {/* 오늘 결론 히어로: KPI 3개·마감 온도계·가장 가까운 마감 */}
      <div className="cheongyak-hero">
        <div className="card-head">
          <h3 style={{ marginTop: 0 }}>청약 대시보드 · {scopeLabel}</h3>
          {result && (
            <span className="cheongyak-hero-badge">
              {result.collectedAt && !result.stale
                ? `${kstDateTimeLabel(result.collectedAt) ?? ""} 수집`
                : freshnessLabel(result.fetchedAt, result.stale)}
            </span>
          )}
        </div>
        {counts ? (
          <p className="conclusion">
            {counts.closing > 0
              ? `곧 마감하는 공고가 ${counts.closing}곳 있어요.`
              : openTotal > 0
                ? `지금 접수 중인 공고가 ${openTotal}곳 있어요.`
                : counts.upcoming > 0
                  ? `접수 예정인 공고가 ${counts.upcoming}곳 있어요.`
                  : `${scopeLabel}에 접수 중이거나 예정인 공고가 없어요.`}
          </p>
        ) : (
          <p className="cheongyak-hero-note">청약홈 공고를 불러오는 중이에요.</p>
        )}
        {counts && result && result.status === "ok" && (
          <>
            <div className="cheongyak-kpis" role="group" aria-label="청약 현황">
              <div className="cheongyak-kpi">
                <span className="cheongyak-kpi-label">전체 공고</span>
                <strong className="cheongyak-kpi-num">{counts.total}곳</strong>
              </div>
              <div className="cheongyak-kpi">
                <span className="cheongyak-kpi-label">마감 임박</span>
                <strong className="cheongyak-kpi-num">{counts.closing}곳</strong>
              </div>
              <div className="cheongyak-kpi">
                <span className="cheongyak-kpi-label">접수 중</span>
                <strong className="cheongyak-kpi-num">{openTotal}곳</strong>
              </div>
            </div>

            <div className="cheongyak-hero-thermo">
              <h4 className="cheongyak-widget-title">마감 온도계</h4>
              <div className="cheongyak-thermo" aria-hidden="true">
                {thermometer.buckets
                  .filter((b) => b.count > 0)
                  .map((b) => (
                    <span
                      key={b.id}
                      className={`cheongyak-thermo-seg seg-${b.id}`}
                      style={{ flexGrow: b.count }}
                    />
                  ))}
              </div>
              <div className="chip-row" role="group" aria-label="마감 상태 필터">
                {thermometer.buckets.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className="chip"
                    onClick={() => {
                      setStatusFilter(
                        b.id === "upcoming"
                          ? "upcoming"
                          : b.id === "open"
                            ? "open"
                            : b.id === "waiting"
                              ? "waiting"
                              : b.id === "unknown"
                                ? "unknown"
                                : "closing",
                      );
                      resetVisible();
                    }}
                  >
                    {b.label} {b.count}곳
                  </button>
                ))}
              </div>
            </div>

            {nearest ? (
              <button
                type="button"
                className="cheongyak-ticket"
                onClick={() => openNotice(nearest)}
              >
                <span className="cheongyak-ticket-label">가장 가까운 마감</span>
                <span className="cheongyak-ticket-main">
                  <strong>{noticeDdayLabel(nearest, today)}</strong>
                  <span className="cheongyak-ticket-name">{nearest.name}</span>
                </span>
                <span className="cheongyak-ticket-meta">
                  {nearest.areaName} · {nearest.categoryLabel} · 접수{" "}
                  {noticeReceiptRange(nearest)}
                </span>
              </button>
            ) : (
              <p className="cheongyak-hero-note">가까운 접수 마감 없음</p>
            )}
          </>
        )}
        <div className="chip-row chip-scroll" role="group" aria-label="지역 범위">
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
          {mySido === "seoul" && (
            <button
              type="button"
              className={scope === "gyeonggi" ? "chip on" : "chip"}
              aria-pressed={scope === "gyeonggi"}
              onClick={() => setScope("gyeonggi")}
            >
              경기(인근)
            </button>
          )}
          <button
            type="button"
            className="chip"
            disabled={state.kind === "loading"}
            onClick={() => void lookup(scope)}
          >
            {state.kind === "loading" ? "조회 중…" : "다시 조회하기"}
          </button>
          {prefs.districts.length > 0 && (
            <button
              type="button"
              className={onlyMyDistricts ? "chip on" : "chip"}
              aria-pressed={onlyMyDistricts}
              onClick={() => {
                setOnlyMyDistricts((v) => !v);
                resetVisible();
              }}
            >
              {districtLabel(prefs.districts, mySido)}만
            </button>
          )}
        </div>
      </div>

      {result &&
        result.status === "ok" &&
        scope !== "nationwide" &&
        allNotices.length === 0 && (
          <div className="card" role="status" style={{ marginBottom: 12 }}>
            <h3 style={{ marginTop: 0 }}>
              지금 {scopeLabel}에서 접수 중이거나 예정인 청약 공고가 없어요
            </h3>
            <p className="card-meta">
              공고 없음. 인근 지역·전국 또는 아래
              공공임대·청년안심주택 확인 가능.
            </p>
            <div className="card-actions">
              {scope === "seoul" && (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => setScope("gyeonggi")}
                >
                  경기 공고 보기
                </button>
              )}
              <button
                type="button"
                className="btn"
                onClick={() => setScope("nationwide")}
              >
                전국 공고 보기
              </button>
            </div>
          </div>
        )}
      {state.kind === "loading" && (
        /* 분양 공고 자리 예약: 얇은 문구 한 줄만 있으면 아래 공공임대
           패널이 먼저 그려져 순서가 어색하고, 데이터가 도착하면 크게
           밀린다. 목록이 들어올 높이를 스켈레톤으로 잡아 둔다. */
        <div className="cheongyak-loading" role="status">
          <p className="section-note">청약 공고 조회 중…</p>
          <div className="cheongyak-loading-bars" aria-hidden="true">
            <span className="cheongyak-loading-bar wide" />
            <span className="cheongyak-loading-bar" />
            <span className="cheongyak-loading-bar" />
            <span className="cheongyak-loading-bar narrow" />
          </div>
        </div>
      )}
      {state.kind === "error" && (
        <div className="dup-box" role="alert">
          <p className="section-note" style={{ margin: 0 }}>{state.message}</p>
          <button
            type="button"
            className="btn primary"
            style={{ marginTop: 12 }}
            onClick={() => void lookup(scope)}
          >
            다시 시도
          </button>
        </div>
      )}
      {result && result.status !== "ok" && (
        <div className="dup-box" role="alert">
          <p className="section-note" style={{ margin: 0 }}>
            {result.note ??
              "청약홈 분양정보는 공공데이터 활용신청이 필요해요. 신청이 끝나면 이 자리에 바로 표시돼요."}{" "}
            <a href={result.applyUrl} target="_blank" rel="noreferrer">
              청약홈 분양정보 활용신청
            </a>
          </p>
          <button
            type="button"
            className="btn primary"
            style={{ marginTop: 12 }}
            onClick={() => void lookup(scope)}
          >
            다시 시도
          </button>
        </div>
      )}

      {result && result.status === "ok" && (
        <>
          {result.stale && (
            <div className="dup-box cheongyak-refresh-alert" role="alert">
              <p className="section-note" style={{ margin: 0 }}>
                새로 불러오지 못해 {fetchedAtLabel(result.fetchedAt)} 결과를
                보여줘요. ※ 접수 일정은 공고 원문 확인이 필요합니다.
              </p>
              <button
                type="button"
                className="btn"
                style={{ marginTop: 12 }}
                onClick={() => void lookup(scope)}
              >
                다시 시도
              </button>
            </div>
          )}
          {result.collectDelayed && !result.stale && (
            <div className="dup-box cheongyak-refresh-alert" role="alert">
              <p className="section-note" style={{ margin: 0 }}>
                공고 수집이 늦어지고 있습니다. 마지막 수집은{" "}
                {kstDateTimeLabel(result.collectedAt) ?? "미확인"}이며, 최신
                공고가 빠져 있을 수 있습니다. ※ 접수 일정은 공고 원문
                확인이 필요합니다.
              </p>
              <button
                type="button"
                className="btn"
                style={{ marginTop: 12 }}
                onClick={() => void lookup(scope)}
              >
                다시 시도
              </button>
            </div>
          )}
          {result.partial && !result.stale && !result.collectDelayed && (
            <div className="dup-box cheongyak-refresh-alert" role="alert">
              <p className="section-note" style={{ margin: 0 }}>
                일부 조회가 실패해 빠진 공고가 있을 수 있어요.
              </p>
              <button
                type="button"
                className="btn"
                style={{ marginTop: 12 }}
                onClick={() => void lookup(scope)}
              >
                다시 시도
              </button>
            </div>
          )}

          {/* 앞으로 7일 + 지역 히트 (접지 않고 첫 화면에 펼침) */}
          <div className="card cheongyak-widget">
            <h4 className="cheongyak-widget-title">앞으로 7일 일정</h4>
            <div className="cheongyak-week" role="group" aria-label="날짜별 접수 시작·마감">
              {week.map((d) => (
                <button
                  key={d.date}
                  type="button"
                  className={dayFilter === d.date ? "cheongyak-day on" : "cheongyak-day"}
                  aria-pressed={dayFilter === d.date}
                  aria-label={`${d.short} ${d.label}, 접수 시작 ${d.starts}곳, 접수 마감 ${d.ends}곳${d.endsSameDay > 0 ? `, 그날 시작해 그날 마감하는 공고 ${d.endsSameDay}곳` : ""}`}
                  onClick={() => {
                    setDayFilter((prev) => (prev === d.date ? "" : d.date));
                    resetVisible();
                  }}
                >
                  <span className="cheongyak-day-label">{d.label}</span>
                  <span className="cheongyak-day-date">{d.short}</span>
                  <span className="cheongyak-day-counts">
                    <span>시작 {d.starts}</span><span>마감 {d.ends}</span>
                  </span>
                </button>
              ))}
            </div>
            {dayFilter && (
              <p className="section-note" role="status">
                {dayFilter}에 접수 시작하거나 마감하는 공고만 표시해요.{" "}
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => setDayFilter("")}
                >
                  날짜 필터 풀기
                </button>
              </p>
            )}

            <h4 className="cheongyak-widget-title" style={{ marginTop: 16 }}>
              지역별 공고 · 서울 {seoulCount}곳
            </h4>
            <div className="cheongyak-heat" role="group" aria-label="지역 필터">
              {heat.map((h) => (
                <button
                  key={h.area}
                  type="button"
                  className={areaFilter === h.area ? "cheongyak-tile on" : "cheongyak-tile"}
                  aria-pressed={areaFilter === h.area}
                  style={{
                    background:
                      h.count === 0
                        ? undefined
                        : `color-mix(in srgb, var(--sage) ${Math.round(18 + h.ratio * 42)}%, var(--surface-2))`,
                  }}
                  onClick={() => pickArea(h.area)}
                >
                  <span>{h.area}</span>
                  <strong>{h.count}</strong>
                </button>
              ))}
            </div>
            <p className="section-note">
              {scope === "nationwide"
                ? "지역을 누르면 그 지역만 보여요."
                : "지역을 누르면 전국에서 그 지역만 보여요."}
            </p>
          </div>

          <div className="cheongyak-center">
            {/* 유형·상태 칩 (표시 기준 건수 병기) */}
            <div className="cheongyak-chip-group">
              <span className="cheongyak-chip-label">유형</span>
              <div className="chip-row chip-scroll" role="group" aria-label="유형 필터">
                <button
                  type="button"
                  className={typeFilter === "" ? "chip on" : "chip"}
                  aria-pressed={typeFilter === ""}
                  onClick={() => {
                    setTypeFilter("");
                    resetVisible();
                  }}
                >
                  전체 {allNotices.length}
                </button>
                {types.map(({ type, count }) => (
                  <button
                    key={type}
                    type="button"
                    className={typeFilter === type ? "chip on" : "chip"}
                    aria-pressed={typeFilter === type}
                    onClick={() => {
                      setTypeFilter(typeFilter === type ? "" : type);
                      resetVisible();
                    }}
                  >
                    {formatHouseType(type)} {count}
                  </button>
                ))}
              </div>
            </div>
            <div className="cheongyak-chip-group">
              <span className="cheongyak-chip-label">상태</span>
              <div
                className="chip-row chip-scroll cheongyak-status-row"
                role="group"
                aria-label="접수 상태 필터"
              >
                {APPLYHOME_STATUS_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={statusFilter === f.id ? "chip on" : "chip"}
                    aria-pressed={statusFilter === f.id}
                    onClick={() => {
                      setStatusFilter(f.id);
                      resetVisible();
                    }}
                  >
                    {f.label} {chipCounts[f.id] ?? 0}
                  </button>
                ))}
              </div>
            </div>
            <div className="cheongyak-list-controls">
              <label className="cheongyak-sort">
                <span className="sr-only">정렬 기준</span>
                <select
                  value={sortMode}
                  aria-label="정렬 기준"
                  onChange={(e) => {
                    setSortMode(e.target.value as ApplyhomeSortMode);
                    resetVisible();
                  }}
                >
                  {(Object.keys(APPLYHOME_SORT_LABELS) as ApplyhomeSortMode[]).map(
                    (mode) => (
                      <option key={mode} value={mode}>
                        {APPLYHOME_SORT_LABELS[mode]}
                      </option>
                    ),
                  )}
                </select>
              </label>
              <p className="section-note" role="status" style={{ margin: 0 }}>
                {notices.length}곳{filterActive ? " · 필터 적용 중" : ""}
              </p>
            </div>

            <Fold
              title="지역·분양가 필터"
              summary={
                [
                  areaFilter || null,
                  priceCapMan !== null
                    ? `최저 분양가 ${formatMan(priceCapMan)} 이하`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || "전체"
              }
            >
              <div className="chip-row chip-scroll" role="group" aria-label="지역 필터">
                <button
                  type="button"
                  className={areaFilter === "" ? "chip on" : "chip"}
                  aria-pressed={areaFilter === ""}
                  onClick={() => {
                    setAreaFilter("");
                    resetVisible();
                  }}
                >
                  지역 전체
                </button>
                {APPLYHOME_AREAS.map((area) => (
                  <button
                    key={area}
                    type="button"
                    className={areaFilter === area ? "chip on" : "chip"}
                    aria-pressed={areaFilter === area}
                    onClick={() => pickArea(area)}
                  >
                    {area}
                  </button>
                ))}
              </div>
              <div className="chip-row chip-scroll" role="group" aria-label="분양가 필터">
                {APPLYHOME_PRICE_CAPS.map((cap) => (
                  <button
                    key={cap.label}
                    type="button"
                    className={priceCapMan === cap.capMan ? "chip on" : "chip"}
                    aria-pressed={priceCapMan === cap.capMan}
                    onClick={() => {
                      setPriceCapMan(cap.capMan);
                      resetVisible();
                    }}
                  >
                    {cap.label}
                  </button>
                ))}
              </div>
              <p className="section-note">
                가격 필터를 켜면 분양가를 확인하지 못한 공고는 빠져요.
              </p>
            </Fold>

            <div ref={listRef} className="cheongyak-list-anchor">
              {statusFilter === "remndr" && notices.length > 0 && (
                <p className="section-note" role="status">
                  접수 중이거나 예정인 무순위 {remndrSplit.actionable}곳
                  {remndrSplit.unknown > 0
                    ? ` · 일정 미확인 ${remndrSplit.unknown}곳`
                    : ""}
                  {remndrSplit.ended > 0
                    ? sectioned
                      ? ` · 접수 끝난 공고 ${remndrSplit.ended}곳은 아래 발표·계약 대기에 있어요`
                      : ` · 접수 끝난 공고 ${remndrSplit.ended}곳도 함께 보여요`
                    : ""}
                </p>
              )}
              {notices.length === 0 ? (
                <div className="card cheongyak-empty">
                  <svg
                    className="cheongyak-empty-art"
                    viewBox="0 0 120 80"
                    role="img"
                    aria-label="빈 공고 목록 일러스트"
                  >
                    <rect x="18" y="18" width="84" height="52" rx="8" fill="none" stroke="currentColor" strokeWidth="3" />
                    <path d="M18 34h84" stroke="currentColor" strokeWidth="3" />
                    <circle cx="34" cy="26" r="3" fill="currentColor" />
                    <circle cx="48" cy="26" r="3" fill="currentColor" />
                    <path d="M34 52l14-14 10 10 12-12 16 16" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <p className="conclusion" style={{ margin: "8px 0" }}>
                    {savedOnly && savedKeys.length === 0
                      ? "아직 담은 공고가 없어요."
                      : allNotices.length === 0
                        ? "접수 중이거나 예정인 공고가 없어요."
                        : "조건에 맞는 공고가 없어요."}
                  </p>
                  <p className="section-note">
                    {savedOnly && savedKeys.length === 0
                      ? "공고 옆 ☆를 누르면 여기에 모아 볼 수 있어요. 담은 목록은 이 기기에 저장되고, 로그인하면 계정 동기화에 함께 실려요."
                      : "필터를 풀거나 잠시 뒤 다시 조회하면 볼 수 있어요."}
                  </p>
                  {filterActive && (
                    <button type="button" className="btn primary" onClick={resetFilters}>
                      필터 모두 풀기
                    </button>
                  )}
                </div>
              ) : sectioned ? (
                visibleSections.map((section) => {
                  const total =
                    sectionTotals.find((s) => s.id === section.id)?.notices
                      .length ?? section.notices.length;
                  return (
                    <section
                      key={section.id}
                      className="cheongyak-section"
                      aria-label={`${section.label} 공고`}
                    >
                      <div className="cheongyak-section-head">
                        <h4 className="cheongyak-widget-title">
                          {section.label} {total}곳
                        </h4>
                      </div>
                      {view === "board" ? (
                        <div
                          className="cheongyak-board"
                          role="list"
                          aria-label={`${section.label} 청약 공고 게시판`}
                        >
                          {section.notices.map(renderNotice)}
                        </div>
                      ) : (
                        <div className="card-list">
                          {section.notices.map(renderNotice)}
                        </div>
                      )}
                    </section>
                  );
                })
              ) : view === "board" ? (
                <div className="cheongyak-board" role="list" aria-label="청약 공고 게시판">
                  {visible.map(renderNotice)}
                </div>
              ) : (
                <div className="card-list">{visible.map(renderNotice)}</div>
              )}
            </div>
            {notices.length > visibleCount && (
              <button
                type="button"
                className="expand-btn"
                onClick={() => setVisibleCount((v) => v + 20)}
              >
                공고 더 보기 ({visibleCount}/{notices.length}곳)
              </button>
            )}

            {/* 출처·안내 (접지 않음) */}
            <div className="card cheongyak-protocol">
              <h4 className="cheongyak-widget-title">출처·안내</h4>
              <p className="section-note">
                청약홈 분양·무순위·오피스텔 공고예요. 공공임대와
                청년안심주택은 아래에 따로 있어요.
              </p>
              <p className="section-note">
                접수기간은 특별공급·순위를 합친 기간이라 구분별 일정은 원문
                확인이 필요합니다.
              </p>
              <p className="section-note">
                ※ 신청 자격은 공고문 확인이 필요합니다. 이 화면에서 자격을
                판정하지 않습니다.
              </p>
              {result.note && <p className="section-note">{result.note}</p>}
              <p className="section-note">출처: {result.source}</p>
            </div>
          </div>
        </>
      )}

      {isDesktop && desktopNotice && (
        <aside
          className="cheongyak-detail-panel"
          aria-label={`${desktopNotice.name} 공고 상세`}
        >
          <ApplyhomeNoticeDetail
            notice={desktopNotice}
            today={today}
            cashMan={cond.cashMan}
            conditions={conditions}
            sourceLabel={
              result
                ? `${result.source} · ${fetchedAtLabel(result.fetchedAt)}`
                : "청약홈"
            }
            star={starButton(desktopNotice)}
            allNotices={allNotices}
          />
        </aside>
      )}
      {sheetOpen && selected && !isDesktop && (
        <Sheet
          label={`${selected.name} 공고 상세`}
          onClose={() => setSheetOpen(false)}
        >
          <ApplyhomeNoticeDetail
            notice={selected}
            today={today}
            cashMan={cond.cashMan}
            conditions={conditions}
            sourceLabel={
              result
                ? `${result.source} · ${fetchedAtLabel(result.fetchedAt)}`
                : "청약홈"
            }
            star={starButton(selected)}
            allNotices={allNotices}
            onClose={() => setSheetOpen(false)}
          />
        </Sheet>
      )}
    </section>
  );
}

/**
 * 공공임대 공고 패널: 청약 탭에서 대시보드 아래에 둔다.
 * 결론(모집 중·예정 건수) → 핵심 숫자(최소 보증금·월세) → 다음 행동
 * (공고 원문에서 자격 확인) 3블록, 나머지 공고·출처는 접힘.
 * 자격은 판정하지 않는다 — 소득·자산·무주택 구조화 필드가 API에 없다.
 */
/** 공공임대 자격 유형 순위: 신혼·청년 먼저, 고령자는 뒤로. */
export function publicRentalRank(n: PublicRentalNotice): number {
  const text = `${n.title} ${n.supplyType}`;
  if (/신혼|청년|신생아/.test(text)) return 0;
  if (/고령자|어르신/.test(text)) return 2;
  return 1;
}

export function PublicRentalPanel({ prefs }: { prefs: SearchPrefs }) {
  const mySido = prefs.sido ?? "seoul";
  const [state, setState] = useState<LoadState<PublicRentalResult>>({
    kind: "idle",
  });
  const [audience, setAudience] = useState<"all" | "young" | "other">("all");

  const lookup = async () => {
    setState((prev) => (prev.kind === "done" ? prev : { kind: "loading" }));
    try {
      const result = await fetchPublicRental(mySido);
      setState({ kind: "done", result });
    } catch (err) {
      setState({
        kind: "error",
        message:
          err instanceof SupplyError
            ? err.message
            : "공공임대 공고를 조회하지 못했어요. 잠시 뒤 다시 조회하면 볼 수 있어요.",
      });
    }
  };

  useEffect(() => {
    void lookup();
    const timer = window.setInterval(() => void lookup(), 30 * 60 * 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mySido]);

  const result = state.kind === "done" ? state.result : null;
  const notices = result?.notices ?? [];
  const rentalCounts = result?.counts ?? null;
  const deposits = notices
    .map((n) => n.minDepositWon)
    .filter((v): v is number => v !== null);
  const monthlies = notices
    .map((n) => n.minMonthlyWon)
    .filter((v): v is number => v !== null);
  const sortedNotices = [...notices].sort(
    (a, b) => publicRentalRank(a) - publicRentalRank(b),
  );
  const filteredNotices = sortedNotices.filter((n) =>
    audience === "all"
      ? true
      : audience === "young"
        ? publicRentalRank(n) === 0
        : publicRentalRank(n) !== 0,
  );
  const visible = filteredNotices.slice(0, 5);
  const rest = filteredNotices.slice(5);

  const noticeRow = (n: PublicRentalNotice) => (
    <article className="card" key={n.id}>
      <div className="card-head">
        <h3>{n.title}</h3>
        <span className={n.status === "open" ? "verdict ok" : "verdict neutral"}>
          {n.statusLabel}
        </span>
      </div>
      <p className="card-meta">
        {[
          n.supplyType || null,
          n.regionLabel || null,
          n.complexName && n.complexName !== n.title ? n.complexName : null,
          n.supplyCount ? `${n.supplyCount.toLocaleString()}호 공급` : null,
          n.beginDate && n.endDate
            ? `모집 ${formatDateRangeShort(n.beginDate, n.endDate)}`
            : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      <div className="stat-3col rental-stats">
        <div>
          <p className="stat-label">임대보증금</p>
          <p className="stat-num compact">{formatWonShort(n.minDepositWon)}</p>
          <p className="stat-note">{n.amountNote || "금액은 공고문 확인"}</p>
        </div>
        <div>
          <p className="stat-label">월임대료</p>
          <p className="stat-num compact">{formatWonShort(n.minMonthlyWon)}</p>
          <p className="stat-note">
            {n.institution ? `${n.institution} · ` : ""}
            {n.sourceLabel}
          </p>
        </div>
        <div>
          <p className="stat-label">자격</p>
          <p className="stat-num compact">공고문 확인</p>
          <p className="stat-note">소득·자산·무주택은 공고마다 달라요</p>
        </div>
      </div>
      {n.url ? (
        <div className="card-actions">
          <a
            className="btn primary link-btn"
            target="_blank"
            rel="noreferrer"
            href={n.url}
          >
            공고 원문에서 자격 확인
          </a>
        </div>
      ) : (
        <p className="section-note">
          원문 링크 없음. 마이홈·LH청약플러스에서 공고명으로 검색하면 원문을 볼 수 있어요.
        </p>
      )}
    </article>
  );

  return (
    <section aria-label="공공임대 공고" style={{ marginTop: 12 }}>
      <div className="card" style={{ marginBottom: 12 }}>
        <div className="card-head">
          <h3 style={{ marginTop: 0 }}>공공임대 공고 {SIDO_LABEL[mySido]}</h3>
          {result && (
            <span className="source-badge">
              {freshnessLabel(result.fetchedAt, result.stale)}
            </span>
          )}
        </div>
        {rentalCounts ? (
          <p className="conclusion" style={{ margin: "0 4px 12px" }}>
            모집 중 {rentalCounts.open} · 예정 {rentalCounts.upcoming}
            {deposits.length > 0
              ? ` · 보증금 ${formatWonShort(Math.min(...deposits))}부터`
              : ""}
            {monthlies.length > 0
              ? ` · 월세 ${formatWonShort(Math.min(...monthlies))}부터`
              : ""}
          </p>
        ) : (
          <p className="section-note">
            LH·마이홈 공공임대(행복주택·국민임대·통합공공임대 등) 공고예요.
          </p>
        )}
        <p className="section-note" style={{ marginTop: 0 }}>
          다음 행동: 마음에 드는 공고 원문에서 자격(소득·자산·무주택)을
          확인하면 돼요. 여기서 가능·불가는 판정하지 않아요.
        </p>
        <div className="chip-row chip-scroll" role="group" aria-label="공공임대 자격 유형">
          {(
            [
              ["all", "전체"],
              ["young", "신혼·청년"],
              ["other", "그 외 자격"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={audience === id ? "chip on" : "chip"}
              aria-pressed={audience === id}
              onClick={() => setAudience(id)}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            className="chip"
            disabled={state.kind === "loading"}
            onClick={() => void lookup()}
          >
            {state.kind === "loading" ? "조회 중…" : "다시 조회하기"}
          </button>
        </div>
        {state.kind === "loading" && (
          <p className="section-note" role="status">
            공공임대 공고 조회 중…
          </p>
        )}
        {state.kind === "error" && (
          <div className="dup-box" role="alert">
            <p className="section-note" style={{ margin: 0 }}>
              {state.message}
            </p>
          </div>
        )}
        {result && result.status !== "ok" && (
          <p className="section-note" role="status">
            {result.note ??
              "공공임대 공고는 공공데이터 활용신청이 필요해요. 신청이 끝나면 이 자리에 바로 표시돼요."}{" "}
            <a href={result.applyUrl} target="_blank" rel="noreferrer">
              마이홈 공공주택 모집공고 활용신청
            </a>
          </p>
        )}
        {result && result.status === "ok" && result.stale && (
          <div className="dup-box cheongyak-refresh-alert" role="alert">
            <p className="section-note" style={{ margin: 0 }}>
              새로 불러오지 못해 {fetchedAtLabel(result.fetchedAt)} 결과를
              보여줘요. ※ 일정·자격은 공고 원문 확인이 필요합니다.
            </p>
            <button
              type="button"
              className="btn"
              style={{ marginTop: 12 }}
              onClick={() => void lookup()}
            >
              다시 시도
            </button>
          </div>
        )}
        {result && result.status === "ok" && (
          <Fold
            title="출처·주의"
            summary={`${result.source} · ${fetchedAtLabel(result.fetchedAt)}`}
          >
            <p className="section-note">
              {result.note} 금액은 공고 최소 금액 또는 단지 기본금액이라 실제
              임대조건과 다를 수 있습니다. 일정·자격은 공고 원문이
              기준입니다.
            </p>
          </Fold>
        )}
      </div>

      {result && result.status === "ok" && (
        notices.length === 0 ? (
          <p className="section-note">
            {SIDO_LABEL[mySido]}에 모집 중이거나 예정인 공공임대 공고가
            없어요. 잠시 뒤 다시 조회하면 새 공고를 볼 수 있어요.
          </p>
        ) : (
          <>
            <div className="card-list">{visible.map(noticeRow)}</div>
            {rest.length > 0 && (
              <Fold
                title={`공공임대 공고 ${rest.length}건 더 보기`}
                summary={`전체 ${notices.length}건`}
              >
                <div className="card-list">{rest.map(noticeRow)}</div>
              </Fold>
            )}
          </>
        )
      )}
    </section>
  );
}

function youthApplyLabel(isoDateTime: string): string {
  // "2026-12-20T23:00" → "12.20 23:00" (format.ts 좁은 자리형)
  return formatDateTimeShort(isoDateTime);
}

/**
 * 청년안심주택 패널: 청약 탭 안에 공공임대 패널의 형제로 둔다
 * (별도 탭 없음). 서울 전용 제도라 다른 지역을 골랐으면 제목·본문에
 * "서울"을 명시하고 숨기지 않는다.
 * 결론(자격 3분 판정 1줄) → 핵심 숫자(마감 임박 건수·가장 빠른 마감)
 * → 다음 행동 1개(원문에서 자격 확인) → 공고 카드 → 출처·주의 접힘.
 * 공식 API가 없어 검수된 정적 공고만 보여주고, 모집 종료일이 지나면
 * 자동 숨김한다. 자격은 확정하지 않는다("확인 필요" 유지).
 */
export function YouthHousingPanel({
  prefs,
  conditions,
}: {
  prefs: SearchPrefs;
  conditions: Conditions;
}) {
  const cond = resolveConditions(conditions);
  const mySido = prefs.sido ?? "seoul";
  const isSeoul = mySido === "seoul";
  const today = new Date(Date.now() + 9 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const live = liveYouthNotices(YOUTH_NOTICES, today);
  const closingSoon = live.filter(
    (n) => youthDDay(n.applyEnd, today) <= YOUTH_CLOSING_SOON_DAYS,
  );
  const earliest = live[0] ?? null;
  const verdict = evaluateYouthEligibility({
    ageYears: cond.ageYears,
    homeCount: cond.homeCount,
    netAssetsMan: cond.netAssetsMan,
    newlywed: isNewlywedHousehold(conditions),
  });
  const verifiedAt = YOUTH_NOTICES.reduce(
    (latest, n) => (n.verifiedAt > latest ? n.verifiedAt : latest),
    "",
  );

  const summary =
    live.length === 0
      ? "지금 신청할 수 있는 공고 없음"
      : `${closingSoon.length > 0 ? `마감 임박 ${closingSoon.length}건` : `신청 가능 ${live.length}건`} · 가장 빠른 마감 ${earliest ? youthDDayShort(earliest.applyEnd, today) : ""}`;

  const noticeCard = (n: YouthNotice) => {
    const shortage = youthDepositShortageMan(n.depositMan, cond.cashMan);
    return (
      <article className="card" key={n.id}>
        <div className="card-head">
          <h3>{n.name}</h3>
          <span
            className={
              youthDDay(n.applyEnd, today) <= 3
                ? "verdict danger"
                : "verdict neutral"
            }
          >
            {youthDDayLabel(n.applyEnd, today)}
          </span>
        </div>
        <div className="chip-row" style={{ margin: "4px 0 0" }}>
          <span className="signal-chip">{n.kind}</span>
          <span className="signal-chip">{n.supplyLabel}</span>
        </div>
        <p className="card-meta">
          {n.address} · {n.station}
          {n.operator ? ` · 사업주체 ${n.operator}` : ""}
        </p>
        <div className="stat-3col">
          <div>
            <p className="stat-label">모집 세대</p>
            <p className="stat-num compact">{n.totalUnits}세대</p>
            <p className="stat-note">
              특별 {n.specialUnits} · 일반 {n.generalUnits}
            </p>
          </div>
          <div>
            <p className="stat-label">청약신청 마감</p>
            <p className="stat-num compact">{youthApplyLabel(n.applyEnd)}</p>
            <p className="stat-note">
              {youthApplyLabel(n.applyBegin)}부터 접수
            </p>
          </div>
          <div>
            <p className="stat-label">보증금·월세</p>
            <p className="stat-num compact">
              {n.depositMan !== null ? formatMan(n.depositMan) : "공고문 확인"}
            </p>
            <p className="stat-note">
              {n.depositMan !== null
                ? [
                    n.monthlyMan !== null
                      ? `월세 ${formatMan(n.monthlyMan)}`
                      : null,
                    shortage !== null && cond.cashMan > 0
                      ? shortage > 0
                        ? `현금보다 ${formatMan(shortage)} 부족`
                        : "현금 범위 안"
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "금액은 공고문 확인"
                : "금액은 공고문 확인"}
            </p>
          </div>
        </div>
        <div className="card-actions">
          <a
            className="btn primary link-btn"
            target="_blank"
            rel="noreferrer"
            href={n.sourceUrl}
          >
            원문에서 자격 확인
          </a>
          <a
            className="btn link-btn"
            target="_blank"
            rel="noreferrer"
            href={n.applyUrl}
          >
            접수처 이동
          </a>
        </div>
        <p className="section-note" style={{ margin: "12px 4px 0" }}>
          자격·금액·일정은 공고 원문이 기준입니다.
        </p>
      </article>
    );
  };

  return (
    <section aria-label="청년안심주택 공고" style={{ marginTop: 12 }}>
      <Fold
        title={isSeoul ? "청년안심주택" : "서울 청년안심주택"}
        summary={summary}
      >
        {!isSeoul && (
          <p className="section-note">
            서울 전용 제도예요. 지금 고른 지역은 {SIDO_LABEL[mySido]}이라
            서울로 옮길 계획이 있을 때만 참고하면 돼요.
          </p>
        )}
        <p className="conclusion" style={{ margin: "0 4px 8px" }}>
          {verdict.headline}
        </p>
        <p className="section-note">
          {verdict.detail}
          {verdict.assetCapMan !== null && verdict.assetBasis
            ? ` ${verdict.assetBasis} 순자산 기준 ${formatMan(verdict.assetCapMan)}.`
            : ""}{" "}
          ※ 최종 자격은 공고문 확인이 필요합니다.
        </p>

        {live.length === 0 ? (
          <>
            <p className="section-note" role="status">
              지금 신청할 수 있는 공고가 없어요. 새 공고는 게시판에서
              확인할 수 있어요.
            </p>
            <div className="card-actions" style={{ marginTop: 0 }}>
              <a
                className="btn primary link-btn"
                target="_blank"
                rel="noreferrer"
                href={YOUTH_BOARD_URL}
              >
                청년안심주택 모집공고 게시판 보기
              </a>
            </div>
          </>
        ) : (
          <>
            <div className="stat-3col" style={{ marginTop: 4 }}>
              <div>
                <p className="stat-label">마감 임박</p>
                <p className="stat-num compact">{closingSoon.length}건</p>
              </div>
              <div>
                <p className="stat-label">가장 빠른 마감</p>
                <p className="stat-num compact">
                  {earliest ? youthDDayShort(earliest.applyEnd, today) : "-"}
                </p>
                <p className="stat-note">
                  {earliest ? youthApplyLabel(earliest.applyEnd) : ""}
                </p>
              </div>
              <div>
                <p className="stat-label">공고 확인</p>
                <p className="stat-num compact">{formatDateShort(verifiedAt)}</p>
              </div>
            </div>
            {earliest && (
              <div className="card-actions" style={{ marginTop: 0, marginBottom: 12 }}>
                <a
                  className="btn primary link-btn"
                  target="_blank"
                  rel="noreferrer"
                  href={earliest.sourceUrl}
                >
                  {closingSoon.length > 0
                    ? `마감 임박 ${closingSoon.length}건, 원문에서 자격 확인하기`
                    : "원문에서 자격 확인하기"}
                </a>
              </div>
            )}
            <div className="card-list">{live.map(noticeCard)}</div>
          </>
        )}

        <Fold title="출처·주의" summary="서울주거포털 모집공고">
          <p className="section-note">
            출처: 서울주거포털 청년안심주택 플랫폼 모집공고 게시판(
            soco.seoul.go.kr). 확인한 공고만 실어요. 모집이 끝난 공고는
            숨겨요. 자격 판정은 입력값 기준 참고용이며 확정 선언이
            아니에요. 특별공급 소득 기준과 세부 자격은 공고마다 달라 원문이
            기준이에요.{" "}
            <a href={YOUTH_BOARD_URL} target="_blank" rel="noreferrer">
              모집공고 게시판
            </a>
          </p>
        </Fold>
      </Fold>
    </section>
  );
}
