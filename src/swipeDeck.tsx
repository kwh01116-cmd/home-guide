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
const SWIPE_THRESHOLD = 90;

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
  onOpen: (candidateId: string) => void;
  onGoList: () => void;
}

export function SwipeDeck(p: SwipeDeckProps) {
  const [state, setState] = useState<DeckState>(loadDeckState);
  const [compareOpen, setCompareOpen] = useState(false);
  const [dragX, setDragX] = useState(0);
  const [flying, setFlying] = useState<DeckDecision | null>(null);
  const dragRef = useRef<{ pointerId: number; startX: number } | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    safeSetItem(DECK_KEY, JSON.stringify(state));
  }, [state]);
  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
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

  const decide = (decision: DeckDecision) => {
    if (!current || flying) return;
    const id = current.candidate.id;
    setFlying(decision);
    setDragX(decision === "save" ? 460 : -460);
    timerRef.current = window.setTimeout(() => {
      setState((prev) => ({
        decisions: { ...prev.decisions, [id]: decision },
        history: [...prev.history.filter((h) => h !== id), id],
      }));
      setFlying(null);
      setDragX(0);
    }, 260);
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
                dragX={dragX}
                flying={flying !== null}
                onPointerDown={(e) => {
                  if (flying) return;
                  dragRef.current = { pointerId: e.pointerId, startX: e.clientX };
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  const drag = dragRef.current;
                  if (!drag || drag.pointerId !== e.pointerId || flying) return;
                  setDragX(e.clientX - drag.startX);
                }}
                onPointerEnd={(e) => {
                  const drag = dragRef.current;
                  if (!drag || drag.pointerId !== e.pointerId) return;
                  dragRef.current = null;
                  const dx = e.clientX - drag.startX;
                  if (dx > SWIPE_THRESHOLD) decide("save");
                  else if (dx < -SWIPE_THRESHOLD) decide("pass");
                  else setDragX(0);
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
  dragX: number;
  flying: boolean;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerEnd: (e: React.PointerEvent<HTMLElement>) => void;
}) {
  const c: Candidate = props.entry.candidate;
  const ev = props.entry.eval;
  const isDiscover = isDiscoverCandidateId(c.id);
  const gapKnown = hasKnownGap(c);
  const risks = deckRisks(props.entry);
  const saveOpacity = Math.min(1, Math.max(0, props.dragX / 80));
  const passOpacity = Math.min(1, Math.max(0, -props.dragX / 80));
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
      className={`deck-card deck-top${props.flying ? " flying" : ""}`}
      style={{
        transform: `translateX(${props.dragX}px) rotate(${props.dragX / 22}deg)`,
        opacity: props.flying ? 0 : 1,
      }}
      onPointerDown={props.onPointerDown}
      onPointerMove={props.onPointerMove}
      onPointerUp={props.onPointerEnd}
      onPointerCancel={props.onPointerEnd}
      aria-label={`${c.name} 후보 카드`}
    >
      <span className="deck-stamp save" style={{ opacity: saveOpacity }} aria-hidden="true">
        남기기 ♥
      </span>
      <span className="deck-stamp pass" style={{ opacity: passOpacity }} aria-hidden="true">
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
