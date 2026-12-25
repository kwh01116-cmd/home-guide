// 무순위 분양가 비교 화면 — 목록 카드 한 줄 배지 + 상세 비교 블록.
// 배지는 카드가 화면에 보일 때만 조회한다(IntersectionObserver).
// 목록 전체를 한꺼번에 부르지 않는다. 상세는 열릴 때 조회한다.
// 말투: 숫자·라벨은 명사형, 설명은 해요체, 고지는 합니다체.

import { useEffect, useRef, useState } from "react";
import { formatMan } from "./calc";
import type { ApplyhomeNotice } from "./rents";
import {
  basisLine,
  canCompareRemndr,
  compareBadge,
  fetchRemndrCompare,
  formatDiffPct,
  formatDiffWords,
  nearbyNewPrices,
  priceDiff,
  type RemndrCompare,
  type RemndrCompareBasis,
  type RemndrCompareResult,
} from "./remndrCompare";

type LoadState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; result: RemndrCompareResult }
  | { kind: "error"; message: string };

function useRemndrCompare(notice: ApplyhomeNotice, active: boolean): LoadState {
  const [state, setState] = useState<LoadState>({ kind: "idle" });
  const key = `${notice.houseManageNo}:${notice.pblancNo}`;
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setState({ kind: "loading" });
    fetchRemndrCompare(notice)
      .then((result) => {
        if (!cancelled) setState({ kind: "done", result });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setState({
            kind: "error",
            message:
              err instanceof Error
                ? err.message
                : "실거래 비교를 불러오지 못했습니다.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
    // notice 객체가 목록 갱신으로 바뀌어도 같은 공고면 다시 부르지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key]);
  return state;
}

/** 목록 카드 한 줄 배지. 보이는 카드만 조회한다. */
export function RemndrCompareBadge({ notice }: { notice: ApplyhomeNotice }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);
  const state = useRemndrCompare(notice, visible);
  if (!canCompareRemndr(notice)) return null;
  if (state.kind === "idle" || state.kind === "loading") {
    return (
      <span ref={ref} className="remndr-badge none" aria-live="polite">
        최근 실거래와 견주는 중이에요
      </span>
    );
  }
  if (state.kind === "error") {
    return (
      <span ref={ref} className="remndr-badge none">
        실거래 비교 조회 실패
      </span>
    );
  }
  const badge = compareBadge(state.result.compare);
  return (
    <span ref={ref} className={`remndr-badge ${badge.tone}`}>
      {badge.text}
    </span>
  );
}

function priceRangeLabel(compare: RemndrCompare): string {
  return compare.priceMinMan === compare.priceMaxMan
    ? formatMan(compare.priceMinMan)
    : `${formatMan(compare.priceMinMan)}~${formatMan(compare.priceMaxMan)}`;
}

function BasisBlock({
  title,
  basis,
  compare,
  note,
}: {
  title: string;
  basis: RemndrCompareBasis;
  compare: RemndrCompare;
  note?: string;
}) {
  const diff = priceDiff(compare.priceMinMan, compare.priceMaxMan, basis.medianMan);
  const tone = diff.pctMax < 0 ? "down" : diff.pctMin > 0 ? "up" : "flat";
  const barMax = Math.max(compare.priceMaxMan, basis.medianMan);
  return (
    <div className="remndr-basis">
      <p className="remndr-basis-title">
        {title} · 가운데값 {formatMan(basis.medianMan)}
      </p>
      <p className="remndr-basis-line">
        분양가가 이 기준보다{" "}
        <strong className={`remndr-diff ${tone}`}>
          {formatDiffWords(diff)} ({formatDiffPct(diff)})
        </strong>
      </p>
      <div className="remndr-bars" aria-hidden="true">
        <span className="remndr-bar-row">
          <span className="remndr-bar-label">분양가</span>
          <span className="remndr-bar-track">
            <span
              className="remndr-bar-fill price"
              style={{ width: `${Math.round((compare.priceMaxMan / barMax) * 100)}%` }}
            />
          </span>
          <span className="remndr-bar-value">{priceRangeLabel(compare)}</span>
        </span>
        <span className="remndr-bar-row">
          <span className="remndr-bar-label">실거래 가운데값</span>
          <span className="remndr-bar-track">
            <span
              className="remndr-bar-fill trade"
              style={{ width: `${Math.round((basis.medianMan / barMax) * 100)}%` }}
            />
          </span>
          <span className="remndr-bar-value">{formatMan(basis.medianMan)}</span>
        </span>
      </div>
      <p className="remndr-basis-meta">{basisLine(basis, compare.areaSqm)}</p>
      <p className="remndr-basis-meta">
        거래 범위 {formatMan(basis.minMan)}~{formatMan(basis.maxMan)} · 가장 최근
        거래 {basis.latestDate}
      </p>
      {note && <p className="remndr-basis-meta">{note}</p>}
    </div>
  );
}

/** 상세 비교 블록. allNotices는 인근 신축 분양가 계산에만 쓴다. */
export function RemndrCompareDetail({
  notice,
  allNotices,
}: {
  notice: ApplyhomeNotice;
  allNotices: ApplyhomeNotice[];
}) {
  const state = useRemndrCompare(notice, true);
  if (!canCompareRemndr(notice)) return null;
  return (
    <section className="remndr-compare" aria-label="분양가와 최근 실거래 비교">
      <h3 className="cheongyak-widget-title" style={{ marginTop: 16 }}>
        분양가, 최근 실거래와 견주면
      </h3>
      {state.kind === "loading" || state.kind === "idle" ? (
        <p className="section-note">최근 실거래를 불러오는 중이에요.</p>
      ) : state.kind === "error" ? (
        <p className="section-note">
          실거래 비교를 불러오지 못했습니다. 잠시 후 다시 시도해 주시기 바랍니다.
        </p>
      ) : (
        <CompareBody
          notice={notice}
          allNotices={allNotices}
          result={state.result}
        />
      )}
    </section>
  );
}

function CompareBody({
  notice,
  allNotices,
  result,
}: {
  notice: ApplyhomeNotice;
  allNotices: ApplyhomeNotice[];
  result: RemndrCompareResult;
}) {
  const compare = result.compare;
  if (!compare) {
    return (
      <p className="section-note">
        주택형별 분양가가 확인되지 않아 비교할 수 없어요.
      </p>
    );
  }
  const newPrices = nearbyNewPrices(notice, allNotices, compare.areaSqm);
  const hasBasis = Boolean(compare.same) || compare.nearby.length > 0;
  return (
    <>
      <p className="remndr-headline">
        전용 {Math.round(compare.areaSqm)}㎡ 안팎 분양가 {priceRangeLabel(compare)}
        {compare.same
          ? `. 같은 단지 최근 실거래 가운데값은 ${formatMan(compare.same.medianMan)}이에요.`
          : compare.nearby[0]
            ? ", 같은 단지 거래가 없어 인근 단지와 견줘요."
            : "예요."}
      </p>
      {compare.same && (
        <BasisBlock title="같은 단지 실거래" basis={compare.same} compare={compare} />
      )}
      {compare.nearby.map((basis, index) => (
        <BasisBlock
          key={`${basis.name}-${basis.dong}`}
          title={index === 0 ? "인근 단지 실거래" : "인근 단지 실거래 (다른 단지)"}
          basis={basis}
          compare={compare}
          note={
            basis.buildYear
              ? `이 단지는 ${basis.buildYear}년에 지어졌어요. 신축 분양가와 연식·입지가 달라 그대로 견주기 어려워요.`
              : "연식·입지가 달라 신축 분양가와 그대로 견주기 어려워요."
          }
        />
      ))}
      {!hasBasis && (
        <p className="section-note">
          {compare.dong
            ? `같은 단지와 ${compare.dong} 인근 단지에 전용 ${Math.round(compare.areaSqm)}㎡ 안팎의 최근 거래가 없어 비교할 수 없어요.`
            : "주소만으로는 동네를 특정하기 어려워 인근 비교를 하지 않았어요. 같은 단지 거래도 확인되지 않았어요."}
        </p>
      )}
      {newPrices.length > 0 && (
        <div className="remndr-basis">
          <p className="remndr-basis-title">같은 지역 최근 분양 공고</p>
          {newPrices.map((item) => (
            <p key={`${item.name}-${item.priceMan}`} className="remndr-basis-meta">
              {item.name} · 전용 {Math.round(item.areaSqm)}㎡ 안팎 분양가{" "}
              {formatMan(item.priceMan)}
              {item.recruitDate ? ` · 공고 ${item.recruitDate}` : ""}
            </p>
          ))}
          <p className="remndr-basis-meta">
            지금 청약 목록에 있는 공고만 견준 거예요. 입지·조건이 달라요.
          </p>
        </div>
      )}
      {compare.jeonse && (
        <div className="remndr-basis">
          <p className="remndr-basis-title">
            전세 보증금 · 가운데값 {formatMan(compare.jeonse.medianMan)}
          </p>
          <p className="remndr-basis-line">
            분양가의 약{" "}
            <strong>
              {Math.round((compare.jeonse.medianMan / compare.priceMinMan) * 100)}%
            </strong>
            {" "}수준이에요.
          </p>
          <p className="remndr-basis-meta">
            {compare.jeonse.kind === "same"
              ? `같은 단지 · 최근 ${compare.jeonse.months}개월 전세 계약 ${compare.jeonse.count}건의 가운데값`
              : `${basisLine(compare.jeonse, compare.areaSqm)} (전세 계약 기준)`}
          </p>
        </div>
      )}
      <p className="remndr-notice">
        분양가는 주택형별 분양최고금액이며 옵션·발코니 확장 비용은 포함되지 않을
        수 있습니다. 실거래는 신고 기준이라 현재 시세와 다를 수 있으며, 거래
        건수가 적으면 가운데값이 크게 흔들릴 수 있습니다.
        {result.failedMonths > 0
          ? " 일부 달 자료를 불러오지 못해 거래 건수가 실제보다 적을 수 있습니다."
          : ""}
        {result.source ? ` 출처: ${result.source}.` : ""}
      </p>
    </>
  );
}
