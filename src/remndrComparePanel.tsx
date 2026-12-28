// 무순위 분양가 비교 화면 — 목록 카드(알약+가로 막대) + 상세 맨 위 비교.
// 신청 가능한 무순위 카드는 목록에 오르는 즉시 조회를 시작한다(eager,
// 스크롤 없이 판정 시작 — C1). 접수 끝난 공고 카드는 화면에 보일 때
// 조회한다(IntersectionObserver). 동시 조회 상한은 remndrCompare.ts가
// 묶는다. 상세는 열릴 때 조회한다.
// 판정: 분양가 최저값 vs 같은 단지 시세, ±5% 이내 비슷해요. 인근 단지만
// 있으면 판정하지 않고 실거래 범위만 보여준다. 거래 3건 미만 아직 몰라요.
// 색만으로 구분하지 않는다: ▲▼와 글자를 함께 쓴다. --blue 토큰은
// 실제로 초록이라 쓰지 않는다(styles.css의 remndr 전용 색 사용).

import { useEffect, useRef, useState } from "react";
import { formatMan, type Conditions } from "./calc";
import { formatDateKo, formatDateKoYear } from "./format";
import type { ApplyhomeNotice } from "./rents";
import { Fold } from "./ui";
import {
  basisLine,
  canCompareRemndr,
  compareVerdict,
  conditionsForNoticeAddress,
  fetchRemndrCompare,
  nearbyNewPrices,
  nearbyRangeText,
  neededCashMan,
  unknownReasonText,
  verdictBar,
  verdictPillText,
  type CompareVerdict,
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
                : "실거래 비교를 불러오지 못했어요. 잠시 뒤 다시 조회하면 볼 수 있어요.",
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

function priceRangeLabel(compare: RemndrCompare): string {
  return compare.priceMinMan === compare.priceMaxMan
    ? formatMan(compare.priceMinMan)
    : `${formatMan(compare.priceMinMan)}~${formatMan(compare.priceMaxMan)}`;
}

/** 분양가 한 줄: 범위면 "17.75억~"처럼 낮은 값부터 적는다. */
function priceFromLabel(priceMinMan: number, priceMaxMan: number): string {
  return priceMaxMan > priceMinMan
    ? `${formatMan(priceMinMan)}~`
    : formatMan(priceMinMan);
}

function cashLine(
  priceMinMan: number,
  priceMaxMan: number,
  conditions: Conditions,
  areaSqm?: number,
): string {
  const cash = neededCashMan(priceMinMan, conditions, areaSqm);
  return `분양가 ${priceFromLabel(priceMinMan, priceMaxMan)} · 필요한 현금 약 ${formatMan(cash)}부터 (앱 계산 기준)`;
}

/**
 * 목록 카드 비교 블록: 오른쪽 위 알약 + 가운데가 시세인 가로 막대
 * (-50%~+50%) + 분양가·필요한 현금 한 줄. eager(신청 가능한 무순위)면
 * 스크롤 없이 바로 조회하고, 아니면 카드가 보일 때 조회한다.
 */
export function RemndrCompareBadge({
  notice,
  conditions,
  eager = false,
}: {
  notice: ApplyhomeNotice;
  conditions: Conditions;
  eager?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || visible || eager) return;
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
  }, [visible, eager]);
  const state = useRemndrCompare(notice, eager || visible);
  if (!canCompareRemndr(notice)) return null;

  const cashConditions = conditionsForNoticeAddress(notice.address, conditions);
  const fallbackPrice = notice.minPriceMan ?? 0;
  const fallbackLine =
    fallbackPrice > 0
      ? cashLine(fallbackPrice, notice.maxPriceMan ?? fallbackPrice, cashConditions)
      : "";

  if (state.kind === "idle" || state.kind === "loading") {
    return (
      <span ref={ref} className="remndr-card" aria-live="polite">
        <span className="remndr-pill-row">
          <span className="remndr-pill unknown">… 시세와 견주는 중이에요</span>
        </span>
        <span className="remndr-hbar" aria-hidden="true">
          <span className="remndr-hbar-center" />
        </span>
        {fallbackLine && <span className="remndr-card-line">{fallbackLine}</span>}
      </span>
    );
  }
  if (state.kind === "error") {
    return (
      <span ref={ref} className="remndr-card">
        <span className="remndr-pill-row">
          <span className="remndr-pill unknown">? 아직 몰라요</span>
        </span>
        <span className="remndr-hbar" aria-hidden="true">
          <span className="remndr-hbar-center" />
        </span>
        <span className="remndr-card-line">
          실거래를 불러오지 못했어요{fallbackLine ? ` · ${fallbackLine}` : ""}
        </span>
      </span>
    );
  }

  const compare = state.result.compare;
  const verdict = compareVerdict(compare);
  const line = compare
    ? cashLine(compare.priceMinMan, compare.priceMaxMan, cashConditions, compare.areaSqm)
    : fallbackLine;
  const bar = verdict.pct !== null ? verdictBar(verdict.pct) : null;
  return (
    <span ref={ref} className="remndr-card">
      <span className="remndr-pill-row">
        <span className={`remndr-pill ${verdict.kind}`}>
          {verdictPillText(verdict)}
        </span>
      </span>
      {bar && (
        <>
          <span className="remndr-hbar" aria-hidden="true">
            <span
              className={`remndr-hbar-fill ${verdict.kind}`}
              style={{ left: `${bar.leftPct}%`, width: `${bar.widthPct}%` }}
            />
            <span className="remndr-hbar-center" />
          </span>
          <span className="remndr-hbar-labels" aria-hidden="true">
            <span>싸요</span>
            <span>시세</span>
            <span>비싸요</span>
          </span>
        </>
      )}
      <span className="remndr-card-line">
        {verdict.kind === "unknown"
          ? `${unknownReasonText(verdict)}${line ? ` · ${line}` : ""}`
          : verdict.kind === "nearby"
            ? `인근 ${verdict.nearby.length}곳 실거래 ${nearbyRangeText(verdict.nearby)} · ${line}`
            : line}
      </span>
    </span>
  );
}

// ── 상세 맨 위 ────────────────────────────────────────────────────────────

const CHECKLIST: { title: string; note: string }[] = [
  {
    title: "무주택 세대만 신청할 수 있어요",
    note: "세대원 모두 집이 없어야 해요. 공고마다 기준이 달라 원문 확인이 필요해요.",
  },
  {
    title: "사는 지역에 제한이 있을 수 있어요",
    note: "그 지역이나 근처에 살아야 신청할 수 있는 공고가 많아요.",
  },
  {
    title: "되팔기 제한이 있을 수 있어요",
    note: "당첨 뒤 일정 기간은 팔 수 없는 전매제한이 붙을 수 있어요.",
  },
  {
    title: "실제로 살아야 할 수 있어요",
    note: "실거주 의무가 있으면 정해진 기간 안에 들어가 살아야 해요.",
  },
  {
    title: "확장·옵션비가 따로 들어요",
    note: "분양가에 발코니 확장과 옵션 비용이 빠져 있을 수 있어요.",
  },
];

function Checklist() {
  return (
    <Fold title="신청 전에 확인할 것 5가지">
      <ul className="remndr-check-list">
        {CHECKLIST.map((item) => (
          <li key={item.title}>
            <strong>{item.title}</strong>
            <span>{item.note}</span>
          </li>
        ))}
      </ul>
      <p className="remndr-check-note">
        공고마다 조건이 달라요. 신청 자격은 이 화면에서 판정하지 않으니 공고
        원문 확인이 꼭 필요해요.
      </p>
    </Fold>
  );
}

function CashCard({
  priceMinMan,
  priceMaxMan,
  conditions,
  areaSqm,
}: {
  priceMinMan: number;
  priceMaxMan: number;
  conditions: Conditions;
  areaSqm?: number;
}) {
  if (priceMinMan <= 0) return null;
  const cash = neededCashMan(priceMinMan, conditions, areaSqm);
  return (
    <div className="remndr-cash">
      <div className="remndr-cash-row">
        <span className="remndr-cash-label">필요한 현금</span>
        <strong className="remndr-cash-value">약 {formatMan(cash)}부터</strong>
      </div>
      <p className="remndr-cash-note">
        앱 계산 기준이에요. 은행 승인 한도가 아니에요. 분양이라 중개보수는
        뺐고 취득세 등은 넣었어요. 확장·옵션비와 등기 비용은 빠져 있어요.
        {priceMaxMan > priceMinMan
          ? ` 분양가 낮은 값 ${formatMan(priceMinMan)} 기준이에요.`
          : ""}
      </p>
    </div>
  );
}

function OriginalLink({ notice }: { notice: ApplyhomeNotice }) {
  return notice.url ? (
    <a
      className="remndr-cta"
      target="_blank"
      rel="noreferrer"
      href={notice.url}
    >
      공고 원문 보기
    </a>
  ) : (
    <p className="section-note" style={{ marginTop: 12 }}>
      원문 링크 없음. 청약홈에서 단지명으로 검색하면 원문을 볼 수 있어요.
    </p>
  );
}

/** 세로 막대 2개: 시세와 분양가, 0부터, 시세 높이에 점선. */
function VerticalBars({
  verdict,
  compare,
}: {
  verdict: CompareVerdict;
  compare: RemndrCompare;
}) {
  const basis = verdict.basis;
  if (!basis) return null;
  const price = compare.priceMinMan;
  const max = Math.max(price, basis.medianMan);
  const basisH = (basis.medianMan / max) * 100;
  const priceH = (price / max) * 100;
  const diff = verdict.diffMan ?? 0;
  return (
    <div className="remndr-vbars" aria-hidden="true">
      <div className="remndr-vcol">
        <span className="remndr-vvalue">{formatMan(basis.medianMan)}</span>
        <div className="remndr-vtrack">
          <span className="remndr-vdash" style={{ bottom: `${basisH}%` }} />
          <span
            className="remndr-vbar basis"
            style={{ height: `${basisH}%` }}
          />
        </div>
        <span className="remndr-vlabel">시세</span>
      </div>
      <div className="remndr-vcol">
        <span className="remndr-vvalue">{formatMan(price)}</span>
        <div className="remndr-vtrack">
          <span className="remndr-vdash" style={{ bottom: `${basisH}%` }} />
          {verdict.kind === "expensive" ? (
            <>
              <span
                className="remndr-vbar price-base"
                style={{ height: `${basisH}%` }}
              />
              <span
                className="remndr-vbar over"
                style={{
                  bottom: `${basisH}%`,
                  height: `${Math.max(0, priceH - basisH)}%`,
                }}
              >
                +{formatMan(diff)}
              </span>
            </>
          ) : verdict.kind === "cheap" ? (
            <>
              <span
                className="remndr-vbar cheap"
                style={{ height: `${priceH}%` }}
              />
              <span
                className="remndr-vbar empty"
                style={{
                  bottom: `${priceH}%`,
                  height: `${Math.max(0, basisH - priceH)}%`,
                }}
              >
                -{formatMan(Math.abs(diff))}
              </span>
            </>
          ) : (
            <span
              className="remndr-vbar similar"
              style={{ height: `${priceH}%` }}
            />
          )}
        </div>
        <span className="remndr-vlabel">분양가</span>
      </div>
    </div>
  );
}

function Hero({
  verdict,
  compare,
  failedMonths,
  source,
}: {
  verdict: CompareVerdict;
  compare: RemndrCompare;
  failedMonths: number;
  source: string;
}) {
  const basis = verdict.basis;
  const failedNote =
    failedMonths > 0
      ? " 일부 달 자료를 불러오지 못해 거래 건수가 실제보다 적을 수 있어요."
      : "";
  if (verdict.kind === "nearby") {
    return (
      <div className="remndr-hero nearby">
        <p className="remndr-hero-eyebrow">인근 단지 실거래</p>
        <p className="remndr-hero-big">{nearbyRangeText(verdict.nearby)}</p>
        <p className="remndr-hero-sub">
          이 공고 분양가는 {priceRangeLabel(compare)}예요.
        </p>
        <ul className="remndr-check-list remndr-nearby-list">
          {verdict.nearby.map((b) => (
            <li key={`${b.name}-${b.dong}`}>
              <strong>
                {b.name} {formatMan(b.medianMan)}
              </strong>
              <span>
                {b.dong ? `${b.dong} · ` : ""}
                {b.buildYear ? `${b.buildYear}년 준공` : "준공연도 미확인"} ·
                최근 {b.months}개월 {b.count}건의 가운데값
              </span>
            </li>
          ))}
        </ul>
        <p className="remndr-hero-note">
          같은 단지 거래가 3건이 안 돼 싸요·비싸요를 말하지 않아요. 인근
          단지는 연식과 입지가 달라 참고용이에요. 전용{" "}
          {Math.round(compare.areaSqm)}㎡ 안팎, 최근에 지은 순으로 최대 3곳을
          골랐어요.{failedNote}
        </p>
        <p className="remndr-hero-source">
          실거래는 신고 기준이라 지금 시세와 다를 수 있어요.
          {source ? ` 출처: ${source}.` : ""}
        </p>
      </div>
    );
  }
  if (!basis) {
    return (
      <div className="remndr-hero unknown">
        <p className="remndr-hero-eyebrow">시세와 견주면</p>
        <p className="remndr-hero-big">? 아직 몰라요</p>
        <p className="remndr-hero-note">
          {unknownReasonText(verdict)}. 분양가는 {priceRangeLabel(compare)}예요.
          {failedNote}
        </p>
        {source && <p className="remndr-hero-source">출처: {source}</p>}
      </div>
    );
  }
  const diff = verdict.diffMan ?? 0;
  return (
    <div className={`remndr-hero ${verdict.kind}`}>
      <p className="remndr-hero-eyebrow">같은 단지 시세보다</p>
      <p className="remndr-hero-big">
        {verdict.kind === "expensive"
          ? `▲ ${formatMan(diff)} 비싸요`
          : verdict.kind === "cheap"
            ? `▼ ${formatMan(Math.abs(diff))} 싸요`
            : "시세와 비슷해요"}
      </p>
      {verdict.kind === "similar" && (
        <p className="remndr-hero-sub">
          {diff === 0
            ? "분양가와 시세가 같아요."
            : `차이는 ${formatMan(Math.abs(diff))} (${verdict.pct !== null && verdict.pct > 0 ? "+" : ""}${verdict.pct}%)예요.`}
        </p>
      )}
      <VerticalBars verdict={verdict} compare={compare} />
      <p className="remndr-hero-note">
        같은 단지 최근 {basis.months}개월 실거래 {basis.count}건의
        가운데값이에요. {basis.name}
        {basis.dong ? `(${basis.dong})` : ""} · 전용{" "}
        {Math.round(compare.areaSqm)}㎡ 안팎 · 가장 최근 거래 {formatDateKoYear(basis.latestDate)}.
        {compare.priceMaxMan > compare.priceMinMan
          ? ` 분양가는 ${priceRangeLabel(compare)}이고, 낮은 값으로 견줬어요.`
          : ""}{" "}
        확장·옵션비는 분양가에 빠져 있을 수 있어요.{failedNote}
      </p>
      <p className="remndr-hero-source">
        실거래는 신고 기준이라 지금 시세와 다를 수 있어요.
        {source ? ` 출처: ${source}.` : ""}
      </p>
    </div>
  );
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
  return (
    <div className="remndr-basis">
      <p className="remndr-basis-title">
        {title} · 가운데값 {formatMan(basis.medianMan)}
      </p>
      <p className="remndr-basis-meta">{basisLine(basis, compare.areaSqm)}</p>
      <p className="remndr-basis-meta">
        거래 범위 {formatMan(basis.minMan)}~{formatMan(basis.maxMan)} · 가장 최근
        거래 {formatDateKoYear(basis.latestDate)}
      </p>
      {note && <p className="remndr-basis-meta">{note}</p>}
    </div>
  );
}

/** 대표 기준 말고 다른 기준은 접어 둔다(인근 다른 단지·전세·인근 분양). */
function MoreBases({
  notice,
  allNotices,
  compare,
  verdict,
}: {
  notice: ApplyhomeNotice;
  allNotices: ApplyhomeNotice[];
  compare: RemndrCompare;
  verdict: CompareVerdict;
}) {
  const newPrices = nearbyNewPrices(notice, allNotices, compare.areaSqm);
  // 인근만 있을 때는 위 판정 자리에서 이미 다 보여줬다.
  const extraNearby = verdict.kind === "nearby" ? [] : compare.nearby;
  const hasMore =
    extraNearby.length > 0 || newPrices.length > 0 || Boolean(compare.jeonse);
  if (!hasMore) return null;
  return (
    <Fold title="다른 기준으로도 견줘보기">
      {extraNearby.map((basis) => (
        <BasisBlock
          key={`${basis.name}-${basis.dong}`}
          title="인근 단지 실거래 (다른 단지)"
          basis={basis}
          compare={compare}
          note={
            basis.buildYear
              ? `이 단지는 ${basis.buildYear}년에 지어졌어요. 신축 분양가와 연식·입지가 달라 그대로 견주기 어려워요.`
              : "연식·입지가 달라 신축 분양가와 그대로 견주기 어려워요."
          }
        />
      ))}
      {newPrices.length > 0 && (
        <div className="remndr-basis">
          <p className="remndr-basis-title">같은 지역 최근 분양 공고</p>
          {newPrices.map((item) => (
            <p key={`${item.name}-${item.priceMan}`} className="remndr-basis-meta">
              {item.name} · 전용 {Math.round(item.areaSqm)}㎡ 안팎 분양가{" "}
              {formatMan(item.priceMan)}
              {item.recruitDate ? ` · 공고 ${formatDateKo(item.recruitDate)}` : ""}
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
            </strong>{" "}
            수준이에요.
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
        수 있습니다.
      </p>
    </Fold>
  );
}

/**
 * 상세 맨 위 비교 블록: 시세 판정 → 필요한 현금 → 확인할 것 5가지 →
 * 공고 원문 보기. allNotices는 인근 신축 분양가 계산에만 쓴다.
 */
export function RemndrCompareDetail({
  notice,
  allNotices,
  conditions,
}: {
  notice: ApplyhomeNotice;
  allNotices: ApplyhomeNotice[];
  conditions: Conditions;
}) {
  const state = useRemndrCompare(notice, true);
  if (!canCompareRemndr(notice)) return null;
  const cashConditions = conditionsForNoticeAddress(notice.address, conditions);
  const compare = state.kind === "done" ? state.result.compare : null;
  const priceMinMan = compare?.priceMinMan ?? notice.minPriceMan ?? 0;
  const priceMaxMan = compare?.priceMaxMan ?? notice.maxPriceMan ?? priceMinMan;
  return (
    <section className="remndr-compare" aria-label="분양가와 시세 비교">
      {state.kind === "loading" || state.kind === "idle" ? (
        <div className="remndr-hero unknown">
          <p className="remndr-hero-eyebrow">시세와 견주면</p>
          <p className="remndr-hero-big">견주는 중이에요</p>
          <p className="remndr-hero-note">최근 실거래를 불러오고 있어요.</p>
        </div>
      ) : state.kind === "error" ? (
        <div className="remndr-hero unknown">
          <p className="remndr-hero-eyebrow">시세와 견주면</p>
          <p className="remndr-hero-big">? 아직 몰라요</p>
          <p className="remndr-hero-note">
            실거래를 불러오지 못했어요. 잠시 뒤 다시 조회하면 볼 수 있어요.
          </p>
        </div>
      ) : !compare ? (
        <div className="remndr-hero unknown">
          <p className="remndr-hero-eyebrow">시세와 견주면</p>
          <p className="remndr-hero-big">? 아직 몰라요</p>
          <p className="remndr-hero-note">
            주택형별 분양가가 확인되지 않아 견줄 수 없어요.
          </p>
        </div>
      ) : (
        <Hero
          verdict={compareVerdict(compare)}
          compare={compare}
          failedMonths={state.result.failedMonths}
          source={state.result.source}
        />
      )}
      <CashCard
        priceMinMan={priceMinMan}
        priceMaxMan={priceMaxMan}
        conditions={cashConditions}
        areaSqm={compare?.areaSqm}
      />
      <Checklist />
      <OriginalLink notice={notice} />
      {compare && (
        <MoreBases
          notice={notice}
          allNotices={allNotices}
          compare={compare}
          verdict={compareVerdict(compare)}
        />
      )}
    </section>
  );
}
