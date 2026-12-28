// '한 장씩' 모드: 후보를 카드 한 장씩 보고 남기기/빼기로 거른다.
// 목록·지도·전세를 대체하지 않는 1차 선별 화면이다(벤치마크 결론).
// 재료는 App이 정한다: 직접 추가한 후보가 있으면 내 후보, 없으면 조건에 맞는
// 실거래 단지 제안(Discover)을 자동 조회해 채우고, 제안도 없을 때만
// 예시 후보로 폴백한다. 제안에서 남기기를 누르면 바로 담은 집이 된다. 새 API·스크래핑·계산 변경 없이 기존
// /api/discover 제안과 App이 이미 계산한 판정을 재사용하고, 비교는
// 기존 CompareTable을 그대로 쓴다. 실거래 제안 카드는 기준가가 최근
// 실거래가라 "실거래 기준 · 호가 미확인"으로 표시하고 괴리 숫자를
// 만들지 않는다. 배우자에게 보내기는 홈의 둘이 같이 보기가 맡는다.
//
// 화면은 전체화면 레이어다(모바일 fixed inset 0, 데스크톱 가운데 기둥).
// 상세는 덱 안 바텀시트로 열고 history에 한 칸 쌓아 뒤로가기가 시트만
// 닫는다. 판정은 버튼만으로도 전부 가능하고, 제스처는 deckGesture
// 상태머신이 맡는다(축 잠금·취소 무판정·속도 판정).

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { formatMan, type Conditions } from "./calc";
import { formatDateKoYear } from "./format";
import {
  candidateSourceLine,
  hasKnownGap,
  isDiscoverCandidateId,
  isExampleCandidateId,
  type Candidate,
} from "./data";
import { CompareTable, setCandidateMark } from "./compare";
import { safeSetItem } from "./storage";
import { Sheet } from "./ui";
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
  deckDecisions,
  deckEndHint,
  deckFrontRisks,
  deckIndex,
  deckRiskItems,
  deckUndoId,
  gapChipText,
  gapMarkerPct,
  gapText,
  gapTone,
  objectParticle,
  tradeYearMonth,
  visitOrder,
  type DeckDecision,
  type DeckEntry,
} from "./swipeDeck";

const DECK_KEY = "home-guide:swipe-deck:v1";
/** 예전에 한 장씩에서만 기억하던 고른 집을 담은 집으로 한 번 옮겼는가 */
const DECK_MOVED_KEY = "home-guide:swipe-deck:moved";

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

type DeckSheet =
  | { kind: "detail"; candidateId: string }
  | { kind: "saved" };

export interface SwipeDeckProps {
  entries: DeckEntry[];
  /**
   * 목록과 같은 담은 집 전부. 있으면 담은 집 수·목록·비교표가 이것을 쓴다.
   * 직접 추가한 내 후보를 추리는 중이면 없다(판정만 센다).
   */
  kept?: DeckEntry[];
  /** 실거래 제안을 담은 집에 넣는다 */
  onKeep?: (candidate: Candidate) => void;
  /** 방금 넣은 집을 되돌린다 */
  onUnkeep?: (candidateId: string) => void;
  conditions: Conditions;
  /** 덱 재료 이름: "내 후보" · "실거래 제안" · "예시 후보" */
  poolLabel: string;
  /** 재료 출처·주의 짧은 형태 (말줄임 없이 한 줄에 들어가는 길이) */
  poolNote?: string;
  /** poolNote의 긴 설명. 화면에는 짧은 형태만 내고 aria-label로 읽힌다. */
  poolNoteLong?: string;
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
  /** 덱 닫기 (App이 history back / #/find replace를 정한다) */
  onCloseDeck: () => void;
  onGoList: () => void;
  /** 내 숫자를 넣어 홈에서 둘이 같이 보기를 보낼 수 있는가 */
  canSendTogether: boolean;
  /** 남기기=담은 집 반영 후 App의 marks 상태를 다시 읽게 한다. */
  onMarkChange?: () => void;
  /**
   * 덱 안 상세 시트 본문. 담은 후보는 기존 CandidateDetail, 실거래
   * 제안은 DiscoverDetail을 App이 그대로 넘긴다. onClose는 시트 닫기
   * (history back)다.
   */
  renderDetail?: (
    candidateId: string,
    opts: { onClose: () => void; afterHead: ReactNode },
  ) => ReactNode;
}

export function SwipeDeck(p: SwipeDeckProps) {
  const partnerNote = p.canSendTogether
    ? "고른 집은 이 기기에만 저장돼요. 홈의 둘이 같이 보기로 상대에게 보낼 수 있어요."
    : "고른 집은 이 기기에만 저장돼요. 내 현금과 연소득을 넣으면 홈의 둘이 같이 보기로 보낼 수 있어요.";
  const [state, setState] = useState<DeckState>(loadDeckState);
  const [flying, setFlying] = useState<DeckDecision | null>(null);
  const [sheetStack, setSheetStack] = useState<DeckSheet[]>([]);
  const [closeConfirm, setCloseConfirm] = useState(false);
  const [toast, setToast] = useState<{
    id: string;
    name: string;
    decision: DeckDecision;
    key: number;
  } | null>(null);
  const [announce, setAnnounce] = useState("");
  // 제스처 상태는 렌더와 분리한다: 드래그 중 transform은 rAF에서
  // 카드 요소 style에 직접 써서 React 재렌더 없이 손가락을 따라간다.
  const gestureRef = useRef<GestureState | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const saveStampRef = useRef<HTMLSpanElement | null>(null);
  const passStampRef = useRef<HTMLSpanElement | null>(null);
  const saveBtnRef = useRef<HTMLButtonElement | null>(null);
  const passBtnRef = useRef<HTMLButtonElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);
  const layerRef = useRef<HTMLElement | null>(null);
  // 스프링 복귀 중 다시 잡으면 지금 보이는 위치에서 이어 끌 수 있게
  // 시각 오프셋의 기준점을 따로 둔다(판정 거리는 제스처 dx만 본다).
  const baseOffsetRef = useRef(0);
  const springingRef = useRef(false);
  const sheetStackRef = useRef<DeckSheet[]>([]);
  sheetStackRef.current = sheetStack;
  const closingSheetRef = useRef(false);
  const sessionDecisionsRef = useRef(0);
  const enteringRef = useRef<{ id: string; from: DeckDecision } | null>(null);
  const prevCurrentIdRef = useRef<string | null>(null);

  useEffect(() => {
    safeSetItem(DECK_KEY, JSON.stringify(state));
  }, [state]);

  // 덱이 열려 있는 동안 배경 스크롤 잠금, 닫힐 때 복원.
  useEffect(() => {
    const prevHtml = document.documentElement.style.overflow;
    const prevBody = document.body.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = prevHtml;
      document.body.style.overflow = prevBody;
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (toastTimerRef.current !== null)
        window.clearTimeout(toastTimerRef.current);
      if (suppressTimerRef.current !== null)
        window.clearTimeout(suppressTimerRef.current);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // 덱 뒤 화면은 스크린리더·탭 순서에서 뺀다: 덱 레이어 바깥 형제에
  // inert를 걸고 닫을 때 제거한다. 상단바·탭바가 main 밖이라 조상을
  // 타고 올라가며 각 단계의 형제를 막는다. 마운트 시점에 있던 요소만
  // 건드려, 덱 위로 나중에 뜨는 가이드 카드 시트는 막지 않는다.
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const inerted: HTMLElement[] = [];
    let node: HTMLElement = layer;
    while (node.parentElement && node !== document.body) {
      for (const sibling of node.parentElement.children) {
        if (sibling === node || !(sibling instanceof HTMLElement)) continue;
        if (sibling.inert) continue;
        sibling.inert = true;
        inerted.push(sibling);
      }
      node = node.parentElement;
    }
    layer.focus({ preventScroll: true });
    return () => {
      for (const el of inerted) el.inert = false;
    };
  }, []);

  const { kept } = p;
  const decisions = useMemo(
    () =>
      deckDecisions(
        state.decisions,
        kept && new Set(kept.map((e) => e.candidate.id)),
      ),
    [state.decisions, kept],
  );
  // 이번에 연 동안 고른 제안. 되돌리기는 이 집만 담은 집에서 뺀다.
  const keptHereRef = useRef<Set<string>>(new Set());
  const idx = deckIndex(p.entries, decisions);
  const current = p.entries[idx] ?? null;
  const next = p.entries[idx + 1] ?? null;
  const savedEntries = useMemo(
    () => kept ?? p.entries.filter((e) => decisions[e.candidate.id] === "save"),
    [kept, p.entries, decisions],
  );
  const passedCount = p.entries.filter(
    (e) => decisions[e.candidate.id] === "pass",
  ).length;
  const done = p.entries.length > 0 && current === null;
  const undoId = deckUndoId(
    state.history,
    p.entries,
    decisions,
    keptHereRef.current,
  );
  const canUndo = undoId !== undefined;

  // 전에는 제안에서 고른 집을 한 장씩 안에서만 기억했다. 그때 고른 집을
  // 처음 한 번 담은 집으로 옮긴다. 지금 제안에 없는 집은 다시 고르게 둔다.
  useEffect(() => {
    if (!kept || !p.onKeep) return;
    if (!p.entries.some((e) => isDiscoverCandidateId(e.candidate.id))) return;
    if (localStorage.getItem(DECK_MOVED_KEY)) return;
    safeSetItem(DECK_MOVED_KEY, "1");
    const shown = new Map(p.entries.map((e) => [e.candidate.id, e.candidate]));
    const old = Object.keys(state.decisions).filter(
      (id) => isDiscoverCandidateId(id) && state.decisions[id] === "save",
    );
    for (const id of old) {
      const candidate = shown.get(id);
      if (candidate) p.onKeep(candidate);
    }
    const gone = new Set(old.filter((id) => !shown.has(id)));
    if (gone.size === 0) return;
    setState((prev) => ({
      decisions: Object.fromEntries(
        Object.entries(prev.decisions).filter(([id]) => !gone.has(id)),
      ),
      history: prev.history.filter((id) => !gone.has(id)),
    }));
    // 재료가 처음 채워졌을 때 한 번만 돈다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.entries.length > 0]);
  const sheet = sheetStack[sheetStack.length - 1] ?? null;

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

  const focusCardTitle = () => {
    requestAnimationFrame(() => {
      titleRef.current?.focus({ preventScroll: true });
    });
  };

  const commitDecision = (id: string, decision: DeckDecision) => {
    const entry = p.entries.find((e) => e.candidate.id === id);
    // 남기기는 목록의 담은 집과 같은 개념이다. 실거래 제안은 담은 집에
    // 넣고, 예시·내 후보는 담기 표시를 켠다.
    if (decision === "save" && entry) {
      if (!isDiscoverCandidateId(id)) {
        setCandidateMark(id, "saved");
        p.onMarkChange?.();
      } else if (kept) {
        keptHereRef.current.add(id);
        p.onKeep?.(entry.candidate);
      }
    }
    sessionDecisionsRef.current += 1;
    setState((prev) => ({
      decisions: { ...prev.decisions, [id]: decision },
      history: [...prev.history.filter((h) => h !== id), id],
    }));
    setFlying(null);
    resetCardStyle();
    if (entry) {
      const name = entry.candidate.name;
      setToast({ id, name, decision, key: Date.now() });
      if (toastTimerRef.current !== null)
        window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setToast(null), 4500);
      const remaining = p.entries.filter(
        (e) => e.candidate.id !== id && !decisions[e.candidate.id],
      );
      setAnnounce(
        remaining.length > 0
          ? `${name}${objectParticle(name)} ${decision === "save" ? "남김" : "제외"}. 다음 카드 ${remaining[0].candidate.name}`
          : `${name}${objectParticle(name)} ${decision === "save" ? "남김" : "제외"}. 마지막 카드.`,
      );
    }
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
      requestAnimationFrame(() => {
        if (cardRef.current !== card) return;
        const target = (width + 90) * (decision === "save" ? 1 : -1);
        card.style.transform = `translateX(${target}px) rotate(${target / 22}deg)`;
        card.style.opacity = "0";
      });
    }
    clearHot();
    timerRef.current = window.setTimeout(
      () => commitDecision(id, decision),
      260,
    );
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

  const undo = () => {
    if (flying || !undoId) return;
    const undone = decisions[undoId] ?? "pass";
    setState((prev) => ({
      decisions: Object.fromEntries(
        Object.entries(prev.decisions).filter(([id]) => id !== undoId),
      ),
      history: prev.history.filter((id) => id !== undoId),
    }));
    if (undone === "save") {
      if (!isDiscoverCandidateId(undoId)) {
        setCandidateMark(undoId, null);
        p.onMarkChange?.();
      } else if (keptHereRef.current.delete(undoId)) {
        p.onUnkeep?.(undoId);
      }
    }
    // 나간 방향에서 다시 들어온다 (동작 줄이기면 바로 교체).
    enteringRef.current = { id: undoId, from: undone };
    setToast(null);
    const entry = p.entries.find((e) => e.candidate.id === undoId);
    if (entry) setAnnounce(`${entry.candidate.name} 판정을 되돌렸어요.`);
  };

  const restart = () => {
    if (flying) return;
    const ids = new Set(p.entries.map((e) => e.candidate.id));
    sessionDecisionsRef.current = 0;
    setToast(null);
    setState((prev) => ({
      decisions: Object.fromEntries(
        Object.entries(prev.decisions).filter(([id]) => !ids.has(id)),
      ),
      history: prev.history.filter((id) => !ids.has(id)),
    }));
  };

  // 되돌린 카드 진입 애니메이션 + 판정 뒤 다음 카드 제목 포커스.
  useEffect(() => {
    const currentId = current?.candidate.id ?? null;
    const prevId = prevCurrentIdRef.current;
    prevCurrentIdRef.current = currentId;
    if (!currentId || prevId === null || prevId === currentId) return;
    focusCardTitle();
    const entering = enteringRef.current;
    if (entering && entering.id === currentId && !reducedMotion()) {
      enteringRef.current = null;
      const card = cardRef.current;
      if (card) {
        const from = (card.offsetWidth * 0.7 + 60) * (entering.from === "save" ? 1 : -1);
        card.style.transition = "none";
        card.style.transform = `translateX(${from}px) rotate(${from / 22}deg)`;
        card.style.opacity = "0";
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (cardRef.current !== card) return;
            card.style.transition =
              "transform 0.28s cubic-bezier(0.2, 1.2, 0.4, 1), opacity 0.28s ease";
            card.style.transform = "translateX(0px) rotate(0deg)";
            card.style.opacity = "1";
            window.setTimeout(resetCardStyle, 300);
          });
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.candidate.id]);

  /* ---------- 시트 + history ---------- */
  const openSheet = (nextSheet: DeckSheet) => {
    window.history.pushState(
      { deckSheet: nextSheet.kind === "detail" ? nextSheet.candidateId : "saved" },
      "",
      window.location.href,
    );
    setSheetStack((prev) => [...prev, nextSheet]);
  };

  const requestCloseSheet = () => {
    if (sheetStackRef.current.length === 0 || closingSheetRef.current) return;
    closingSheetRef.current = true;
    window.history.back();
    // popstate가 안 오는 경우(히스토리가 바뀐 경우)에도 시트는 닫는다.
    // 왔으면 더 닫지 않는다(담은 집 목록 위에 연 상세만 닫히게).
    window.setTimeout(() => {
      if (!closingSheetRef.current) return;
      closingSheetRef.current = false;
      setSheetStack((prev) => prev.slice(0, -1));
      focusCardTitle();
    }, 350);
  };

  // 상세에서 그 집을 목록에서 빼면 보여줄 것이 없다. 빈 시트가 남아
  // 뒤로 가기와 키보드가 먹통이 되지 않게 닫는다.
  const sheetEntry =
    sheet?.kind === "detail"
      ? [...p.entries, ...savedEntries].find(
          (e) => e.candidate.id === sheet.candidateId,
        )
      : undefined;
  const sheetGone = sheet?.kind === "detail" && !sheetEntry;
  useEffect(() => {
    if (sheetGone) requestCloseSheet();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetGone]);

  useEffect(() => {
    const onPopState = () => {
      closingSheetRef.current = false;
      if (sheetStackRef.current.length === 0) return;
      // 뒤로가기는 시트만 닫고 보던 카드로 돌아간다.
      setSheetStack((prev) => prev.slice(0, -1));
      focusCardTitle();
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const decideFromSheet = (decision: DeckDecision) => {
    // 시트를 닫고 카드가 날아간다. history 칸도 함께 되돌린다.
    setSheetStack([]);
    window.history.back();
    window.setTimeout(() => decide(decision), 70);
  };

  const requestCloseDeck = () => {
    if (sessionDecisionsRef.current > 0 && !done && p.entries.length > 0) {
      setCloseConfirm(true);
      return;
    }
    p.onCloseDeck();
  };

  /* ---------- 제스처 ---------- */
  const onCardPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    // 새 터치가 시작되면 지난 제스처의 click 억제는 무효다. 세로
    // 스크롤·pointercancel 뒤에는 click이 안 와 플래그가 남을 수 있어,
    // 여기서 풀지 않으면 다음 카드 첫 탭이 먹힌다.
    suppressClickRef.current = false;
    if (flying || gestureRef.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button, a")) return;
    const card = e.currentTarget;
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
    const nextGesture = moveGesture(
      gesture,
      e.pointerId,
      e.clientX,
      e.clientY,
      e.timeStamp,
    );
    if (nextGesture === gesture) return;
    gestureRef.current = nextGesture;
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

  const finishGesture = (result: {
    decision: DeckDecision | null;
    suppressClick: boolean;
  }) => {
    gestureRef.current = null;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (result.suppressClick) {
      suppressClickRef.current = true;
      // click이 끝내 안 오는 경우(판정·취소)에도 플래그가 남지 않게
      // 400ms 뒤 자동으로 푼다.
      if (suppressTimerRef.current !== null)
        window.clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = window.setTimeout(() => {
        suppressClickRef.current = false;
        suppressTimerRef.current = null;
      }, 400);
    }
    if (result.decision) decide(result.decision);
    else springBack();
  };

  const onCardPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    finishGesture(releaseGesture(gesture, e.pointerId));
  };

  const onCardPointerCancel = (e: React.PointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    finishGesture(cancelGesture(gesture));
  };

  /* ---------- 키보드 ---------- */
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest("input, textarea, select") ||
        target?.isContentEditable
      ) {
        return;
      }
      if (sheetStackRef.current.length > 0) return; // 시트 Esc·Tab은 Sheet가 맡는다
      if (closeConfirm) {
        if (e.key === "Escape") {
          e.preventDefault();
          setCloseConfirm(false);
        }
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        requestCloseDeck();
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
        if (target?.closest("button, a")) return;
        e.preventDefault();
        openSheet({ kind: "detail", candidateId: current.candidate.id });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const progressNow = Math.min(idx + 1, p.entries.length);
  const decidedCount = p.entries.filter(
    (e) => decisions[e.candidate.id],
  ).length;

  const topBar = (
    <header className="deck-topbar">
      <button
        type="button"
        className="deck-icon-btn"
        aria-label="한 장씩 닫기"
        onClick={requestCloseDeck}
      >
        ✕
      </button>
      <button
        type="button"
        className="deck-icon-btn"
        aria-label="되돌리기"
        onClick={undo}
        disabled={!canUndo || flying !== null}
      >
        ↩
      </button>
      <div
        className="deck-segments"
        role="img"
        aria-label={`진행 ${progressNow} / ${p.entries.length}, 담은 집 ${savedEntries.length}개`}
      >
        {p.entries.length > 0 && p.entries.length <= 30 ? (
          p.entries.map((e, i) => {
            const d = decisions[e.candidate.id];
            return (
              <span
                key={e.candidate.id}
                className={`deck-segment${d === "save" ? " saved" : d === "pass" ? " passed" : i === idx ? " current" : ""}`}
              />
            );
          })
        ) : (
          <span className="deck-segment-bar">
            <span
              style={{
                width: `${p.entries.length ? (decidedCount / p.entries.length) * 100 : 0}%`,
              }}
            />
          </span>
        )}
      </div>
      <span className="deck-count" aria-hidden="true">
        {p.entries.length > 0 ? `${progressNow}/${p.entries.length}` : ""}
      </span>
      <button
        type="button"
        className="deck-saved-chip"
        onClick={() => openSheet({ kind: "saved" })}
        aria-label={`담은 집 ${savedEntries.length}개 목록 보기`}
      >
        담은 집 {savedEntries.length}
      </button>
    </header>
  );

  const poolLine = (
    <div className="deck-pool-line">
      <p
        className="deck-pool-text"
        role="status"
        aria-label={
          p.poolNoteLong
            ? `${p.poolLabel}${p.entries.length > 0 ? ` ${p.entries.length}곳` : ""}. ${p.poolNoteLong}`
            : undefined
        }
      >
        {p.poolLabel}
        {p.entries.length > 0 ? ` ${p.entries.length}곳` : ""}
        {p.poolNote ? ` · ${p.poolNote}` : ""}
        {p.onRetry && (
          <>
            {" "}
            <button type="button" className="text-btn" onClick={p.onRetry}>
              다시 시도
            </button>
          </>
        )}
      </p>
      {p.onToggleSmall && ((p.smallHiddenCount ?? 0) > 0 || p.includeSmall) && (
        <button
          type="button"
          className="deck-small-toggle"
          aria-pressed={Boolean(p.includeSmall)}
          onClick={p.onToggleSmall}
        >
          {p.includeSmall ? "40㎡ 이상만 보기" : "소형까지 보기"}
        </button>
      )}
    </div>
  );

  const sheets = (
    <>
      {sheet?.kind === "detail" &&
        (() => {
          const entry = sheetEntry;
          if (!entry) return null;
          return (
            <Sheet
              label={`${entry.candidate.name} 상세`}
              ownHistory
              onClose={requestCloseSheet}
            >
              {p.renderDetail ? (
                p.renderDetail(sheet.candidateId, {
                  onClose: requestCloseSheet,
                  // 헤더(단지명+닫기, sticky) 바로 아래에 괴리·리스크 근거.
                  afterHead: <DeckDetailExtras entry={entry} />,
                })
              ) : (
                <DeckDetailExtras entry={entry} />
              )}
              {/* 이 단추는 지금 카드를 넘긴다. 담은 집 상세에서 누르면
                  엉뚱한 카드가 빠지므로 지금 카드일 때만 낸다. */}
              {current?.candidate.id === sheet.candidateId && (
                <div className="deck-sheet-actions">
                  <button
                    type="button"
                    className="deck-act pass"
                    onClick={() => decideFromSheet("pass")}
                  >
                    <span aria-hidden="true">✕</span> 빼기
                  </button>
                  <button
                    type="button"
                    className="deck-act save"
                    onClick={() => decideFromSheet("save")}
                  >
                    <span aria-hidden="true">♥</span> 후보로 유지
                  </button>
                </div>
              )}
            </Sheet>
          );
        })()}
      {sheet?.kind === "saved" && (
        <Sheet label="담은 집 목록" ownHistory onClose={requestCloseSheet}>
          <div className="sheet-head">
            <h2 className="sheet-title">담은 집 {savedEntries.length}개</h2>
            <button
              type="button"
              className="sheet-close"
              aria-label="닫기"
              onClick={requestCloseSheet}
            >
              ✕
            </button>
          </div>
          {savedEntries.length === 0 ? (
            <p className="card-meta">
              담은 집 없음. 카드에서 후보로 유지를 누르면 담은 집에 모여요.
            </p>
          ) : (
            <ul className="deck-saved-items">
              {savedEntries.map((e) => (
                <li key={e.candidate.id}>
                  <button
                    type="button"
                    className="deck-saved-item"
                    onClick={() =>
                      openSheet({ kind: "detail", candidateId: e.candidate.id })
                    }
                  >
                    <span>{e.candidate.name}</span>
                    <strong>{formatMan(e.candidate.priceMan)}</strong>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="deck-partner-note">
            {partnerNote}
          </p>
        </Sheet>
      )}
      {closeConfirm && (
        <Sheet
          label="한 장씩 그만하기"
          className="deck-confirm"
          ownHistory
          onClose={() => setCloseConfirm(false)}
        >
          <div className="sheet-head">
            <h2 className="sheet-title">여기까지 검토 완료</h2>
            <button
              type="button"
              className="sheet-close"
              aria-label="닫기"
              onClick={() => setCloseConfirm(false)}
            >
              ✕
            </button>
          </div>
          <p className="card-meta">
            이번에 {sessionDecisionsRef.current}곳을 골랐고 아직{" "}
            {p.entries.length - decidedCount}장이 남았어요. 고른 판정은 이
            기기에 저장돼 있어요.
          </p>
          <div className="empty-actions">
            <button
              type="button"
              className="btn primary"
              onClick={() => setCloseConfirm(false)}
            >
              계속
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setCloseConfirm(false);
                p.onCloseDeck();
              }}
            >
              그만
            </button>
          </div>
        </Sheet>
      )}
    </>
  );

  const liveRegion = (
    <p className="deck-live" role="status" aria-live="polite">
      {announce}
    </p>
  );

  if (p.entries.length === 0) {
    let body: ReactNode;
    if (p.status === "loading") {
      body = (
        <div className="deck-card deck-message" role="status" aria-busy="true">
          <h2>조건에 맞는 실거래 단지 조회 중</h2>
          <p className="card-meta">
            지금 조건으로 닿는 단지를 최근 실거래에서 찾고 있어요.
            실거래 제안은 지금 매물이 있다는 뜻이 아닙니다.
          </p>
        </div>
      );
    } else if (p.status === "error") {
      body = (
        <div className="deck-card deck-message" role="alert">
          <h2>실거래 제안을 불러오지 못했어요</h2>
          <p className="card-meta">
            {p.errorMessage ??
              "단지 제안을 불러오지 못했어요. 잠시 뒤 다시 조회하면 볼 수 있어요."}
          </p>
          <div className="empty-actions">
            {p.onRetry && (
              <button type="button" className="btn primary" onClick={p.onRetry}>
                다시 시도
              </button>
            )}
            <button type="button" className="btn" onClick={p.onGoList}>
              목록에서 조건 바꾸기
            </button>
          </div>
        </div>
      );
    } else if ((p.smallHiddenCount ?? 0) > 0 && !p.includeSmall && p.onToggleSmall) {
      body = (
        <div className="deck-card deck-message" role="status">
          <h2>40㎡ 이상·유형 확인된 제안 없음</h2>
          <p className="card-meta">
            조건에 맞는 실거래 제안이 40㎡ 미만·유형 미확인{" "}
            {p.smallHiddenCount}곳뿐이라 기본 거르기로 제외. 소형까지
            포함 표시 또는 목록에서 조건 변경 필요.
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
      );
    } else {
      body = (
        <div className="deck-card deck-message" role="status">
          <h2>한 장씩 볼 후보가 없어요</h2>
          <p className="card-meta">
            {p.emptyNote ??
              "검색 조건에 맞는 후보 없음. 목록에서 조건을 넓히거나 후보를 먼저 추가할 수 있어요."}
          </p>
          <div className="empty-actions">
            <button type="button" className="btn primary" onClick={p.onGoList}>
              목록에서 조건 바꾸기
            </button>
          </div>
        </div>
      );
    }
    return (
      <section
        ref={layerRef}
        className="deck deck-layer"
        role="dialog"
        aria-modal="true"
        aria-label="한 장씩 고르기"
        tabIndex={-1}
      >
        <div className="deck-frame">
          {topBar}
          {poolLine}
          <div className="deck-stage deck-stage-message">{body}</div>
        </div>
        {sheets}
        {liveRegion}
      </section>
    );
  }

  return (
    <section
      ref={layerRef}
      className="deck deck-layer"
      role="dialog"
      aria-modal="true"
      aria-label="한 장씩 고르기"
      tabIndex={-1}
    >
      <div className="deck-frame">
        {topBar}
        {poolLine}
        {done ? (
          <div className="deck-stage deck-stage-end">
            <div className="deck-end" role="status">
              <p className="deck-end-emoji" aria-hidden="true">🏠</p>
              <h2>{p.entries.length}장 다 봤어요</h2>
              <p>
                담은 집 {savedEntries.length}개 · 뺀 집 {passedCount}개
                <br />
                {deckEndHint(savedEntries.length, canUndo)}
              </p>
              <div className="deck-end-actions">
                {/* 담은 집은 그대로 두고 뺀 집만 다시 보여준다 */}
                {(!kept || passedCount > 0) && (
                  <button type="button" className="btn" onClick={restart}>
                    {kept ? "뺀 집 다시 보기" : "처음부터"}
                  </button>
                )}
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => p.onCloseDeck()}
                >
                  덱 닫기
                </button>
              </div>
              <p className="deck-partner-note">
                {partnerNote}
              </p>
              {savedEntries.length >= 2 && (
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
                            onClick={() =>
                              openSheet({
                                kind: "detail",
                                candidateId: e.candidate.id,
                              })
                            }
                          >
                            {e.candidate.name}
                          </button>{" "}
                          <span className="deck-visit-why">
                            {hasKnownGap(e.candidate)
                              ? `호가·실거래 차이 ${gapText(e.candidate.gapPct)}`
                              : isDiscoverCandidateId(e.candidate.id)
                                ? "호가·실거래 차이 미확인(호가 없음)"
                                : "호가·실거래 차이 미입력"}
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
                      순서 기준: 보정 전 차이 기준으로 호가·실거래 차이가 낮고,
                      부족액·역 거리 순. 실제 동선은
                      지도에서 가까운 집끼리 다시 묶기.
                    </p>
                  </div>
                </div>
              )}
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
                  titleRef={titleRef}
                  saveStampRef={saveStampRef}
                  passStampRef={passStampRef}
                  onPointerDown={onCardPointerDown}
                  onPointerMove={onCardPointerMove}
                  onPointerUp={onCardPointerUp}
                  onPointerCancel={onCardPointerCancel}
                  onClickCapture={(e) => {
                    if (suppressClickRef.current) {
                      suppressClickRef.current = false;
                      if (suppressTimerRef.current !== null) {
                        window.clearTimeout(suppressTimerRef.current);
                        suppressTimerRef.current = null;
                      }
                      e.preventDefault();
                      e.stopPropagation();
                    }
                  }}
                  onTap={() =>
                    openSheet({
                      kind: "detail",
                      candidateId: current.candidate.id,
                    })
                  }
                />
              </div>
              {toast && (
                <div className="deck-toast" key={toast.key} role="status">
                  <span>
                    {toast.name}
                    {objectParticle(toast.name)}{" "}
                    {toast.decision === "save" ? "남김" : "제외"}
                  </span>
                  <button type="button" onClick={undo}>
                    되돌리기
                  </button>
                </div>
              )}
              <div className="deck-actions">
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
                  onClick={() =>
                    openSheet({
                      kind: "detail",
                      candidateId: current.candidate.id,
                    })
                  }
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
                  <span aria-hidden="true">♥</span> 후보로 유지
                </button>
              </div>
              <p className="deck-keys-hint">
                키보드 ← 제외 · → 후보로 유지 · Enter 상세 · Esc 닫기
              </p>
            </>
          )
        )}
      </div>
      {sheets}
      {liveRegion}
    </section>
  );
}

function DeckCard(props: {
  entry: DeckEntry;
  flying: boolean;
  cardRef: React.RefObject<HTMLElement | null>;
  titleRef: React.RefObject<HTMLHeadingElement | null>;
  saveStampRef: React.RefObject<HTMLSpanElement | null>;
  passStampRef: React.RefObject<HTMLSpanElement | null>;
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: React.PointerEvent<HTMLElement>) => void;
  onClickCapture: (e: React.MouseEvent<HTMLElement>) => void;
  onTap: () => void;
}) {
  const c: Candidate = props.entry.candidate;
  const ev = props.entry.eval;
  const isDiscover = isDiscoverCandidateId(c.id);
  const gapKnown = hasKnownGap(c);
  const frontRisks = deckFrontRisks(props.entry);
  const small = c.areaSqm > 0 && c.areaSqm < 40;
  const affordChip = ev.affordable
    ? { tone: "ok", text: "지금 매수 가능" }
    : ev.verdict === "borderline"
      ? { tone: "warn", text: "경계 · 확인 필요" }
      : { tone: "red", text: `현금 부족 ${formatMan(ev.shortfallMan)}` };
  const builtFact =
    c.builtYear > 0
      ? `${c.builtYear}년${c.households ? ` · ${c.households}세대` : ""}`
      : c.floor || "미입력";
  const tradeFact =
    c.lastTradeMan > 0
      ? `${formatMan(c.lastTradeMan)}${tradeYearMonth(c.lastTradeDate) ? ` · ${tradeYearMonth(c.lastTradeDate)}` : ""}`
      : "미입력";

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
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button, a")) return;
        props.onTap();
      }}
      onDragStart={(e) => e.preventDefault()}
      aria-label={`${c.name} 후보 카드. 탭하면 전체 상세`}
    >
      <span ref={props.saveStampRef} className="deck-stamp save" style={{ opacity: 0 }} aria-hidden="true">
        후보로 유지 ♥
      </span>
      <span ref={props.passStampRef} className="deck-stamp pass" style={{ opacity: 0 }} aria-hidden="true">
        빼기 ✕
      </span>

      <div className="deck-card-body">
        <div className="deck-card-head">
          <div className="deck-card-title">
            <h2 ref={props.titleRef} tabIndex={-1}>
              {c.name}
              {isDiscover ? (
                <span className="discover-tag">실거래 제안</span>
              ) : (
                isExampleCandidateId(c.id) && (
                  <span className="example-tag">예시 후보</span>
                )
              )}
            </h2>
            <p className="deck-address">{c.address}</p>
          </div>
          <div className="deck-price">
            <span className="deck-price-basis">
              {isDiscover ? "실거래 기준" : "호가"}
            </span>
            <strong>{formatMan(c.priceMan)}</strong>
          </div>
        </div>

        <div className="deck-chip-row">
          <span className={`deck-chip ${affordChip.tone}`}>{affordChip.text}</span>
          {gapKnown ? (
            <span className={`deck-chip gap ${gapTone(c.gapPct)}`}>
              {gapChipText(c)}
            </span>
          ) : isDiscover ? (
            <span className="deck-chip outline">
              호가 미확인 · 차이 계산 안 함
            </span>
          ) : (
            <span className="deck-chip outline">호가·실거래 차이 미입력</span>
          )}
          {small && <span className="deck-chip warn">소형 {c.areaSqm}㎡</span>}
        </div>

        <p className="deck-verdict-v2">{c.detail.verdict}</p>
        {ev.shortfallMan > 0 && !ev.affordable && (
          <p className="deck-shortfall-basis">
            부족액은 집값−상한이 아니라 필요현금 {formatMan(ev.requiredCashMan)}에서
            보유 현금 차감 후 값
            {isDiscover ? " · 실거래 기준이라 실제 호가면 더 커질 수 있어요" : ""}
          </p>
        )}

        <dl className="deck-facts">
          <div className={small ? "warn" : undefined}>
            <dt>전용</dt>
            <dd>{c.areaSqm > 0 ? `${c.areaSqm}㎡` : "미입력"}</dd>
          </div>
          <div>
            <dt>역 도보</dt>
            <dd>
              {c.stationWalkMin > 0
                ? `${c.stationName ? `${c.stationName} ` : ""}${c.stationWalkMin}분`
                : "미입력"}
            </dd>
          </div>
          <div>
            <dt>준공</dt>
            <dd>{builtFact}</dd>
          </div>
          <div>
            <dt>최근 실거래</dt>
            <dd>{tradeFact}</dd>
          </div>
        </dl>

        {frontRisks.length > 0 && (
          <ul className="deck-risks" aria-label="핵심 리스크">
            {frontRisks.map((risk) => (
              <li key={risk.kind + risk.text}>
                <span aria-hidden="true">!</span>
                <span>{risk.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <footer className="deck-card-foot">
        <p className="deck-next-v2">
          <span>다음 행동</span>
          {c.detail.nextAction}
        </p>
        <p className="deck-source-row">
          <span className="deck-source">{candidateSourceLine(c)}</span>
          <span className="deck-tap-hint" aria-hidden="true">
            탭하면 전체 ›
          </span>
        </p>
      </footer>
    </article>
  );
}

/** 상세 시트 맨 위: 앞면에서 뺀 괴리 막대·전체 리스크·근거. */
function DeckDetailExtras({ entry }: { entry: DeckEntry }) {
  const c = entry.candidate;
  const isDiscover = isDiscoverCandidateId(c.id);
  const gapKnown = hasKnownGap(c);
  const risks = deckRiskItems(entry);
  return (
    <section className="deck-detail-extras" aria-label="호가·실거래 차이와 리스크 근거">
      <div className="deck-gap">
        <div className="deck-gap-head">
          <span>호가·실거래 차이 · 호가 vs 최근 실거래</span>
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
              {c.lastTradeDate ? ` · ${formatDateKoYear(c.lastTradeDate)}` : ""}
              {c.gapNote ? ` · ${c.gapNote}` : ""}
            </p>
          </>
        ) : isDiscover ? (
          <p>
            실거래 기준 · 호가 미확인이라 차이를 계산하지 않아요. 기준가는
            최근 실거래 {formatMan(c.lastTradeMan)}
            {c.lastTradeDate ? ` (${formatDateKoYear(c.lastTradeDate)})` : ""}이에요. 실제 매물
            호가 확인이 필요해요.
          </p>
        ) : (
          <p>최근 실거래가 없어 차이를 계산할 수 없어요.</p>
        )}
      </div>
      {risks.length > 0 && (
        <>
          <h3 className="deck-detail-risks-title">리스크 전체</h3>
          <ul className="deck-risks" aria-label="리스크 전체">
            {risks.map((risk) => (
              <li key={risk.kind + risk.text}>
                <span aria-hidden="true">!</span>
                <span>{risk.text}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="deck-next-v2 deck-detail-next">
        <span>다음 행동</span>
        {c.detail.nextAction}
      </p>
      <p className="deck-source">{candidateSourceLine(c)}</p>
    </section>
  );
}
