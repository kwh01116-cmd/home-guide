// '한 장씩' 모드: 후보를 카드 한 장씩 보고 남기기/빼기로 거른다.
// 목록·지도·전세를 대체하지 않는 1차 선별 화면이다(벤치마크 결론).
// 재료는 App이 정한다: 담은 후보가 있으면 그 후보, 없으면 조건에 맞는
// 실거래 단지 제안(Discover)을 자동 조회해 채우고, 제안도 없을 때만
// 예시 후보로 폴백한다. 새 API·스크래핑·계산 변경 없이 기존
// /api/discover 제안과 App이 이미 계산한 판정을 재사용하고, 비교는
// 기존 CompareTable을 그대로 쓴다. 실거래 제안 카드는 기준가가 최근
// 실거래가라 "실거래 기준 · 호가 미확인"으로 표시하고 괴리 숫자를
// 만들지 않는다. 배우자 공유는 범위 밖이라 자리만 명시한다.

import { useEffect, useMemo, useRef, useState } from "react";
import { formatMan, type Conditions } from "./calc";
import {
  candidateSourceLine,
  hasKnownGap,
  isDiscoverCandidateId,
  isExampleCandidateId,
  type Candidate,
} from "./data";
import { CompareTable } from "./compare";
import { safeSetItem } from "./storage";
import {
  cancel as cancelGesture,
  dragOffset,
  move as moveGesture,
  progress as gestureProgress,
  release as releaseGesture,
  start as startGesture,
  type GestureState,
} from "./deckGesture";
import {
  deckIndex,
  deckRisks,
  gapMarkerPct,
  gapText,
  gapTone,
  visitOrder,
  type DeckDecision,
  type DeckEntry,
} from "./swipeDeck";

const DECK_KEY = "home-guide:swipe-deck:v1";

interface DeckState {
  decisions: Record<string, DeckDecision>;
  history: string[];
}

function loadDeckState(): DeckState {
  try {
    const raw = localStorage.getItem(DECK_KEY);
    if (!raw) return { decisions: {}, history: [] };
    const parsed = JSON.parse(raw) as Partial<DeckState>;
    const decisions: Record<string, DeckDecision> = {};
    for (const [id, value] of Object.entries(parsed.decisions ?? {})) {
      if (value === "save" || value === "pass") decisions[id] = value;
    }
    const history = Array.isArray(parsed.history)
      ? parsed.history.filter(
          (id): id is string => typeof id === "string" && id in decisions,
        )
      : [];
    return { decisions, history };
  } catch {
    return { decisions: {}, history: [] };
  }
}

export interface SwipeDeckProps {
  entries: DeckEntry[];
  conditions: Conditions;
  /** 덱 재료 이름: "내 후보" · "실거래 제안" · "예시 후보" */
  poolLabel: string;
  /** 재료 출처·주의 한 줄 (예: 실거래 기준·호가 미확인, 조회 실패 폴백) */
  poolNote?: string;
  /** entries가 비었을 때의 상태. loading/error면 빈 화면 대신 안내를 낸다. */
  status?: "ready" | "loading" | "error";
  /** status가 error일 때 보여줄 조회 실패 이유 */
  errorMessage?: string;
  /** status가 ready인데 비었을 때의 이유 (예: 닿는 범위 제안 없음) */
  emptyNote?: string;
  onRetry?: () => void;
  /** 기본 거르기(40㎡ 미만·유형 미확인)로 뺀 실거래 제안 그룹 수 */
  smallHiddenCount?: number;
  /** 소형까지 포함해서 보는 중인가 (지역 상태, 저장 안 함) */
  includeSmall?: boolean;
  onToggleSmall?: () => void;
  onOpen: (candidateId: string) => void;
  onGoList: () => void;
}

export function SwipeDeck(p: SwipeDeckProps) {
  const [state, setState] = useState<DeckState>(loadDeckState);
  const [compareOpen, setCompareOpen] = useState(false);
  const [flying, setFlying] = useState<DeckDecision | null>(null);
  // 제스처 상태는 렌더와 분리한다: 드래그 중 transform은 rAF에서
  // 카드 요소 style에 직접 써서 React 재렌더 없이 손가락을 따라간다.
  const gestureRef = useRef<GestureState | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const saveStampRef = useRef<HTMLSpanElement | null>(null);
  const passStampRef = useRef<HTMLSpanElement | null>(null);
  const saveBtnRef = useRef<HTMLButtonElement | null>(null);
  const passBtnRef = useRef<HTMLButtonElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  // 스프링 복귀 중 다시 잡으면 지금 보이는 위치에서 이어 끌 수 있게
  // 시각 오프셋의 기준점을 따로 둔다(판정 거리는 제스처 dx만 본다).
  const baseOffsetRef = useRef(0);
  const springingRef = useRef(false);

  useEffect(() => {
    safeSetItem(DECK_KEY, JSON.stringify(state));
  }, [state]);
  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  const idx = deckIndex(p.entries, state.decisions);
  const current = p.entries[idx] ?? null;
  const next = p.entries[idx + 1] ?? null;
  const savedEntries = useMemo(
    () => p.entries.filter((e) => state.decisions[e.candidate.id] === "save"),
    [p.entries, state.decisions],
  );
  const passedCount = p.entries.filter(
    (e) => state.decisions[e.candidate.id] === "pass",
  ).length;
  const done = p.entries.length > 0 && current === null;
  const canUndo = state.history.some((id) =>
    p.entries.some((e) => e.candidate.id === id),
  );

  const reducedMotion = () =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const clearHot = () => {
    saveBtnRef.current?.classList.remove("hot");
    passBtnRef.current?.classList.remove("hot");
  };

  /** 카드 위치·스탬프·버튼 강조를 한 번에 맞춘다 (progress가 단일 기준). */
  const applyOffset = (offset: number, prog: number) => {
    const card = cardRef.current;
    if (card) {
      card.style.transform = `translateX(${offset}px) rotate(${offset / 22}deg)`;
    }
    if (saveStampRef.current) {
      saveStampRef.current.style.opacity = String(offset > 0 ? prog : 0);
    }
    if (passStampRef.current) {
      passStampRef.current.style.opacity = String(offset < 0 ? prog : 0);
    }
    saveBtnRef.current?.classList.toggle("hot", offset > 0 && prog >= 1);
    passBtnRef.current?.classList.toggle("hot", offset < 0 && prog >= 1);
  };

  const resetCardStyle = () => {
    const card = cardRef.current;
    if (card) {
      card.style.transition = "";
      card.style.transform = "";
      card.style.opacity = "";
    }
    if (saveStampRef.current) saveStampRef.current.style.opacity = "0";
    if (passStampRef.current) passStampRef.current.style.opacity = "0";
    clearHot();
    baseOffsetRef.current = 0;
    springingRef.current = false;
  };

  const commitDecision = (id: string, decision: DeckDecision) => {
    setState((prev) => ({
      decisions: { ...prev.decisions, [id]: decision },
      history: [...prev.history.filter((h) => h !== id), id],
    }));
    setFlying(null);
    resetCardStyle();
  };

  const decide = (decision: DeckDecision) => {
    if (!current || flying) return;
    const id = current.candidate.id;
    gestureRef.current = null;
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    // 동작 줄이기: 날아가기 없이 바로 다음 카드로 교체한다.
    if (reducedMotion()) {
      commitDecision(id, decision);
      return;
    }
    setFlying(decision);
    const card = cardRef.current;
    const width = card?.offsetWidth ?? 350;
    if (card) {
      card.style.transition = "transform 0.26s ease, opacity 0.26s ease";
      // 다음 프레임에 목표 위치를 써야 현재 위치에서 날아간다.
      requestAnimationFrame(() => {
        if (cardRef.current !== card) return;
        const target = (width + 90) * (decision === "save" ? 1 : -1);
        card.style.transform = `translateX(${target}px) rotate(${target / 22}deg)`;
        card.style.opacity = "0";
      });
    }
    clearHot();
    timerRef.current = window.setTimeout(() => commitDecision(id, decision), 260);
  };

  /** 판정에 못 미치면 스프링으로 제자리 복귀. 동작 줄이기면 바로 복귀. */
  const springBack = () => {
    const card = cardRef.current;
    clearHot();
    if (!card || reducedMotion()) {
      resetCardStyle();
      return;
    }
    springingRef.current = true;
    card.style.transition =
      "transform 0.28s cubic-bezier(0.2, 1.4, 0.4, 1), opacity 0.28s ease";
    requestAnimationFrame(() => {
      if (cardRef.current !== card) return;
      card.style.transform = "translateX(0px) rotate(0deg)";
      card.style.opacity = "1";
      if (saveStampRef.current) saveStampRef.current.style.opacity = "0";
      if (passStampRef.current) passStampRef.current.style.opacity = "0";
    });
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(resetCardStyle, 290);
  };

  const onCardPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (flying || gestureRef.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const card = e.currentTarget;
    // 스프링 복귀 중 다시 잡기: 지금 보이는 위치를 기준점으로 삼는다.
    if (springingRef.current) {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      springingRef.current = false;
      const matrix = new DOMMatrixReadOnly(getComputedStyle(card).transform);
      baseOffsetRef.current = Number.isFinite(matrix.e) ? matrix.e : 0;
      card.style.transition = "";
      card.style.transform = `translateX(${baseOffsetRef.current}px) rotate(${baseOffsetRef.current / 22}deg)`;
    } else {
      baseOffsetRef.current = 0;
      card.style.transition = "";
    }
    gestureRef.current = startGesture(
      e.pointerId,
      e.clientX,
      e.clientY,
      e.timeStamp,
      card.offsetWidth,
    );
    try {
      card.setPointerCapture(e.pointerId);
    } catch {
      // 캡처 실패해도 move/up은 카드 위에서 계속 받는다.
    }
  };

  const onCardPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || flying) return;
    const next = moveGesture(gesture, e.pointerId, e.clientX, e.clientY, e.timeStamp);
    if (next === gesture) return;
    gestureRef.current = next;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const currentGesture = gestureRef.current;
      if (!currentGesture) return;
      applyOffset(
        baseOffsetRef.current + dragOffset(currentGesture),
        gestureProgress(currentGesture),
      );
    });
  };

  const finishGesture = (result: { decision: DeckDecision | null; suppressClick: boolean }) => {
    gestureRef.current = null;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (result.suppressClick) suppressClickRef.current = true;
    if (result.decision) decide(result.decision);
    else springBack();
  };

  const onCardPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    // release는 이벤트 좌표를 쓰지 않고 마지막 move 좌표만 본다.
    finishGesture(releaseGesture(gesture, e.pointerId));
  };

  const onCardPointerCancel = (e: React.PointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    // 취소(세로 스크롤 인계 등)는 절대 판정하지 않는다.
    finishGesture(cancelGesture(gesture));
  };

  const undo = () => {
    if (flying) return;
    setState((prev) => {
      const history = [...prev.history];
      let last: string | undefined;
      while (history.length > 0) {
        last = history.pop();
        if (last && p.entries.some((e) => e.candidate.id === last)) break;
        last = undefined;
      }
      if (!last) return prev;
      const decisions = { ...prev.decisions };
      delete decisions[last];
      return { decisions, history };
    });
    setCompareOpen(false);
  };

  const restart = () => {
    if (flying) return;
    const ids = new Set(p.entries.map((e) => e.candidate.id));
    setState((prev) => ({
      decisions: Object.fromEntries(
        Object.entries(prev.decisions).filter(([id]) => !ids.has(id)),
      ),
      history: prev.history.filter((id) => !ids.has(id)),
    }));
    setCompareOpen(false);
  };

  // 데스크톱(1024px 이상) 키보드: ← 빼기 · → 남기기 · Enter 상세.
  // 입력창에 포커스가 있으면 글자 입력을 방해하지 않게 건너뛴다.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!window.matchMedia("(min-width: 1024px)").matches) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest("input, textarea, select") ||
        target?.isContentEditable
      ) {
        return;
      }
      if (!current || flying) return;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        decide("pass");
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        decide("save");
      } else if (e.key === "Enter") {
        // 버튼·링크에 포커스가 있으면 그 요소의 기본 동작(클릭)에 맡긴다.
        if (target?.closest("button, a")) return;
        e.preventDefault();
        p.onOpen(current.candidate.id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (p.entries.length === 0) {
    if (p.status === "loading") {
      return (
        <section className="deck" aria-label="한 장씩 보기">
          <div className="card empty-card" role="status" aria-busy="true">
            <h3>조건에 맞는 실거래 단지를 불러오는 중이에요</h3>
            <p className="card-meta">
              담은 후보가 없어, 지금 조건으로 닿는 단지를 최근 실거래에서
              찾고 있어요. 실거래 제안은 지금 매물이 있다는 뜻이 아니에요.
            </p>
          </div>
        </section>
      );
    }
    if (p.status === "error") {
      return (
        <section className="deck" aria-label="한 장씩 보기">
          <div className="card empty-card" role="alert">
            <h3>실거래 제안을 불러오지 못했어요</h3>
            <p className="card-meta">
              {p.errorMessage ??
                "단지 제안을 불러오지 못했어요. 잠시 후 다시 시도해 주세요."}
            </p>
            <div className="empty-actions">
              {p.onRetry && (
                <button type="button" className="btn primary" onClick={p.onRetry}>
                  다시 시도
                </button>
              )}
              <button type="button" className="btn" onClick={p.onGoList}>
                목록으로 가기
              </button>
            </div>
          </div>
        </section>
      );
    }
    if ((p.smallHiddenCount ?? 0) > 0 && !p.includeSmall && p.onToggleSmall) {
      return (
        <section className="deck" aria-label="한 장씩 보기">
          <div className="card empty-card" role="status">
            <h3>40㎡ 이상·유형 확인된 제안이 없어요</h3>
            <p className="card-meta">
              조건에 맞는 실거래 제안이 40㎡ 미만·유형 미확인{" "}
              {p.smallHiddenCount}곳뿐이라 기본 거르기로 뺐어요. 소형까지
              포함해서 보거나 목록에서 조건을 바꿔 보세요.
            </p>
            <div className="empty-actions">
              <button type="button" className="btn primary" onClick={p.onToggleSmall}>
                소형까지 포함해서 보기
              </button>
              <button type="button" className="btn" onClick={p.onGoList}>
                목록에서 조건 바꾸기
              </button>
            </div>
          </div>
        </section>
      );
    }
    return (
      <section className="deck" aria-label="한 장씩 보기">
        <div className="card empty-card" role="status">
          <h3>한 장씩 볼 후보가 없어요</h3>
          <p className="card-meta">
            {p.emptyNote ??
              "검색 조건에 맞는 후보가 없어요. 목록에서 조건을 넓히거나 후보를 먼저 추가해 보세요."}
          </p>
          <div className="empty-actions">
            <button type="button" className="btn primary" onClick={p.onGoList}>
              목록으로 가기
            </button>
          </div>
        </div>
      </section>
    );
  }

  const progressNow = Math.min(idx + 1, p.entries.length);

  return (
    <section className="deck" aria-label="한 장씩 보기">
      <div className="deck-head">
        <div className="deck-head-text">
          <h2 className="deck-title">한 장씩 고르기</h2>
          <p className="deck-sub">
            {p.poolLabel} {p.entries.length}곳 · 끌거나 버튼으로 골라요
          </p>
          {p.poolNote && (
            <p className="deck-pool-note" role="status">
              {p.poolNote}
              {p.onRetry && (
                <>
                  {" "}
                  <button type="button" className="text-btn" onClick={p.onRetry}>
                    다시 시도
                  </button>
                </>
              )}
            </p>
          )}
          {p.onToggleSmall && ((p.smallHiddenCount ?? 0) > 0 || p.includeSmall) && (
            <button
              type="button"
              className="deck-small-toggle"
              aria-pressed={Boolean(p.includeSmall)}
              onClick={p.onToggleSmall}
            >
              {p.includeSmall
                ? "40㎡ 이상·유형 확인된 곳만 보기"
                : "소형까지 포함해서 보기"}
            </button>
          )}
        </div>
        <button
          type="button"
          className="deck-undo"
          onClick={undo}
          disabled={!canUndo || flying !== null}
        >
          ↩ 되돌리기
        </button>
      </div>

      <div className="deck-progress" aria-label={`진행 ${progressNow} / ${p.entries.length}, 고른 집 ${savedEntries.length}개`}>
        <span className="deck-progress-num">
          {progressNow} <span>/ {p.entries.length}</span>
        </span>
        <span className="deck-progress-bar" aria-hidden="true">
          <span
            style={{ width: `${(progressNow / p.entries.length) * 100}%` }}
          />
        </span>
        <span className="deck-saved-count">
          고른 집 <strong>{savedEntries.length}개</strong>
        </span>
      </div>

      {done ? (
        <div className="deck-card deck-end" role="status">
          <p className="deck-end-emoji" aria-hidden="true">🏠</p>
          <h3>{p.entries.length}장 다 봤어요</h3>
          <p>
            고른 집 {savedEntries.length}개 · 뺀 집 {passedCount}개
            <br />
            {savedEntries.length >= 2
              ? "고른 집끼리 나란히 비교하고 임장 순서를 정해 보세요."
              : "2개 이상 남기면 비교표가 열려요. 되돌리기로 다시 볼 수 있어요."}
          </p>
          <div className="deck-end-actions">
            <button type="button" className="btn" onClick={restart}>
              처음부터 다시
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={savedEntries.length < 2}
              onClick={() => setCompareOpen(true)}
            >
              비교하러 가기 →
            </button>
          </div>
        </div>
      ) : (
        current && (
          <>
            <div className="deck-stage">
              {next && (
                <div className="deck-card deck-behind" aria-hidden="true">
                  <p className="deck-behind-name">{next.candidate.name}</p>
                  <p className="deck-behind-price">
                    {formatMan(next.candidate.priceMan)}
                    {isDiscoverCandidateId(next.candidate.id) && (
                      <span className="deck-behind-basis">실거래 기준</span>
                    )}
                  </p>
                </div>
              )}
              <DeckCard
                key={current.candidate.id}
                entry={current}
                flying={flying !== null}
                cardRef={cardRef}
                saveStampRef={saveStampRef}
                passStampRef={passStampRef}
                onPointerDown={onCardPointerDown}
                onPointerMove={onCardPointerMove}
                onPointerUp={onCardPointerUp}
                onPointerCancel={onCardPointerCancel}
                onClickCapture={(e) => {
                  // 끌고 난 뒤의 클릭은 카드 탭으로 읽지 않는다.
                  if (suppressClickRef.current) {
                    suppressClickRef.current = false;
                    e.preventDefault();
                    e.stopPropagation();
                  }
                }}
              />
            </div>
            <p className="deck-hint">
              카드를 좌우로 끌거나 아래 버튼으로 골라 보세요. 뺀 집은
              제외되지 않고 되돌리기로 복구돼요.
              <span className="deck-keys-hint">
                {" "}
                키보드 ← 빼기 · → 남기기 · Enter 상세
              </span>
            </p>
            <div className={`deck-actions${compareOpen ? " static" : ""}`}>
              <button
                ref={passBtnRef}
                type="button"
                className="deck-act pass"
                onClick={() => decide("pass")}
                disabled={flying !== null}
              >
                <span aria-hidden="true">✕</span> 빼기
              </button>
              <button
                type="button"
                className="deck-act detail"
                onClick={() => p.onOpen(current.candidate.id)}
                disabled={flying !== null}
              >
                <span aria-hidden="true">≡</span> 상세
              </button>
              <button
                ref={saveBtnRef}
                type="button"
                className="deck-act save"
                onClick={() => decide("save")}
                disabled={flying !== null}
              >
                <span aria-hidden="true">♥</span> 남기기
              </button>
            </div>
          </>
        )
      )}

      <button
        type="button"
        className="deck-compare-btn"
        disabled={savedEntries.length < 2}
        aria-expanded={compareOpen}
        onClick={() => setCompareOpen((v) => !v)}
      >
        {savedEntries.length < 2
          ? `비교하려면 ${2 - savedEntries.length}개 더 남겨 주세요`
          : compareOpen
            ? `고른 집 ${savedEntries.length}개 비교 접기`
            : `고른 집 ${savedEntries.length}개 비교하기 →`}
      </button>

      <p className="deck-partner-note">
        배우자 공유는 준비 중이에요. 지금 고른 집은 이 기기에서만 보여요.
      </p>

      {savedEntries.length > 0 && (
        <p className="deck-saved-list">
          고른 집: {savedEntries.map((e) => e.candidate.name).join(" · ")}
        </p>
      )}

      {compareOpen && savedEntries.length >= 2 && (
        <div className="deck-compare">
          <h3 className="deck-compare-title">
            고른 집 {savedEntries.length}개 비교
          </h3>
          <CompareTable
            candidates={savedEntries.map((e) => e.candidate)}
            conditions={p.conditions}
          />
          <div className="deck-visit">
            <h4>임장 순서 제안</h4>
            <ol>
              {visitOrder(savedEntries).map((e) => (
                <li key={e.candidate.id}>
                  <button
                    type="button"
                    className="deck-visit-name"
                    onClick={() => p.onOpen(e.candidate.id)}
                  >
                    {e.candidate.name}
                  </button>{" "}
                  <span className="deck-visit-why">
                    {hasKnownGap(e.candidate)
                      ? `괴리 ${gapText(e.candidate.gapPct)}`
                      : isDiscoverCandidateId(e.candidate.id)
                        ? "괴리 미확인(호가 없음)"
                        : "괴리 미입력"}
                    {" · "}
                    {e.eval.shortfallMan > 0
                      ? `부족 ${formatMan(e.eval.shortfallMan)}`
                      : "지금 살 수 있음"}
                    {e.candidate.stationWalkMin > 0
                      ? ` · 역 도보 ${e.candidate.stationWalkMin}분`
                      : ""}
                    {" — "}
                    {e.candidate.detail.nextAction}
                  </span>
                </li>
              ))}
            </ol>
            <p>
              순서 기준: 보정 전 괴리 기준으로 가격 괴리가 낮고, 부족액이 적고, 역이 가까운 순이에요.
              실제 동선은 지도에서 가까운 집끼리 다시 묶어 보세요.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

function DeckCard(props: {
  entry: DeckEntry;
  flying: boolean;
  cardRef: React.RefObject<HTMLElement | null>;
  saveStampRef: React.RefObject<HTMLSpanElement | null>;
  passStampRef: React.RefObject<HTMLSpanElement | null>;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: React.PointerEvent<HTMLElement>) => void;
  onClickCapture: (e: React.MouseEvent<HTMLElement>) => void;
}) {
  const c: Candidate = props.entry.candidate;
  const ev = props.entry.eval;
  const isDiscover = isDiscoverCandidateId(c.id);
  const gapKnown = hasKnownGap(c);
  const risks = deckRisks(props.entry);
  const meta = [
    c.address,
    c.areaSqm > 0 ? `전용 ${c.areaSqm}㎡` : "전용 미입력",
    c.rooms ? `방 ${c.rooms}` : null,
    c.floor,
    c.stationWalkMin > 0
      ? `${c.stationName ? `${c.stationName} ` : ""}도보 ${c.stationWalkMin}분`
      : "역 도보 미입력",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <article
      ref={props.cardRef}
      className={`deck-card deck-top${props.flying ? " flying" : ""}`}
      onPointerDown={props.onPointerDown}
      onPointerMove={props.onPointerMove}
      onPointerUp={props.onPointerUp}
      onPointerCancel={props.onPointerCancel}
      onLostPointerCapture={props.onPointerCancel}
      onClickCapture={props.onClickCapture}
      onDragStart={(e) => e.preventDefault()}
      aria-label={`${c.name} 후보 카드`}
    >
      <span ref={props.saveStampRef} className="deck-stamp save" style={{ opacity: 0 }} aria-hidden="true">
        남기기 ♥
      </span>
      <span ref={props.passStampRef} className="deck-stamp pass" style={{ opacity: 0 }} aria-hidden="true">
        빼기 ✕
      </span>

      <div className="deck-card-head">
        <div className="deck-card-title">
          <h3>
            {c.name}
            {isDiscover ? (
              <span className="discover-tag">실거래 제안</span>
            ) : (
              isExampleCandidateId(c.id) && (
                <span className="example-tag">예시 후보</span>
              )
            )}
            {c.areaSqm > 0 && c.areaSqm < 40 && (
              <span className="deck-small-chip">소형 {c.areaSqm}㎡</span>
            )}
          </h3>
          <p>{meta}</p>
        </div>
        <div className="deck-price">
          <strong>{formatMan(c.priceMan)}</strong>
          {isDiscover && (
            <span className="deck-price-basis">실거래 기준 · 호가 미확인</span>
          )}
          <span>
            {ev.affordable
              ? "지금 살 수 있음"
              : ev.verdict === "borderline"
                ? "경계 · 확인 필요"
                : `부족 ${formatMan(ev.shortfallMan)}`}
          </span>
        </div>
      </div>

      <p className="deck-verdict">
        <span>결론</span>
        {c.detail.verdict}
      </p>

      <div className="deck-gap">
        <div className="deck-gap-head">
          <span>가격 괴리 · 호가 vs 최근 실거래</span>
          <strong className={gapKnown ? gapTone(c.gapPct) : undefined}>
            {gapKnown ? gapText(c.gapPct) : isDiscover ? "미확인" : "미입력"}
          </strong>
        </div>
        {gapKnown ? (
          <>
            <div className="deck-gap-track" aria-hidden="true">
              <span style={{ left: `${gapMarkerPct(c.gapPct)}%` }} />
            </div>
            <p>
              최근 실거래 {formatMan(c.lastTradeMan)}
              {c.lastTradeDate ? ` · ${c.lastTradeDate}` : ""}
              {c.gapNote ? ` · ${c.gapNote}` : ""}
            </p>
          </>
        ) : isDiscover ? (
          <p>
            기준가가 최근 실거래 {formatMan(c.lastTradeMan)}
            {c.lastTradeDate ? ` (${c.lastTradeDate})` : ""}라 괴리를 계산할
            수 없어요. 실제 매물 호가를 확인해야 해요.
          </p>
        ) : (
          <p>최근 실거래가 없어 괴리를 계산할 수 없어요. 상세에서 확인하세요.</p>
        )}
      </div>

      {risks.length > 0 && (
        <ul className="deck-risks" aria-label="핵심 리스크">
          {risks.map((risk) => (
            <li key={risk}>
              <span aria-hidden="true">!</span>
              <span>{risk}</span>
            </li>
          ))}
        </ul>
      )}

      <p className="deck-next">
        <span>다음 행동</span>
        {c.detail.nextAction}
      </p>
      <p className="deck-source">{candidateSourceLine(c)}</p>
    </article>
  );
}
