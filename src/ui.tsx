import {
  Component,
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { backLayers } from "./backLayers";
import { headlineMark } from "./fit";
import type { CardRoutePath } from "./route";

/**
 * 어느 화면에서나 가이드 카드 시트를 여는 입구 (정보 연결층 ②).
 * App이 실제 구현(주소 이동·뒤로가기 스택)을 제공하고, 화면은
 * useOpenCard()(카드 id)만 부른다. path를 안 주면 지금 경로 맥락을 쓰고,
 * 맥락이 없으면 주소는 #/ways/all/<카드 id>가 된다.
 */
export interface OpenCardOptions {
  path?: CardRoutePath;
  /** 시트 뒤로가기 버튼 문구(예: "상세로"). 없으면 "뒤로". */
  backLabel?: string;
}
export type OpenCard = (cardId: string, opts?: OpenCardOptions) => void;
export const OpenCardContext = createContext<OpenCard>(() => {});
export function useOpenCard(): OpenCard {
  return useContext(OpenCardContext);
}

/**
 * 결론 문장에서 핵심 구절만 하이라이트 밑줄 (표시 전용, 판정 문구는 그대로).
 * 홈 히어로·내 정보 결론 카드·둘이 같이 보기가 같은 구절·같은 표시를 쓴다.
 */
export function MarkedHeadline({ headline }: { headline: string }) {
  const mark = headlineMark(headline);
  if (!mark) return <>{headline}</>;
  const at = headline.indexOf(mark);
  return (
    <>
      {headline.slice(0, at)}
      <mark className="verdict-mark">{mark}</mark>
      {headline.slice(at + mark.length)}
    </>
  );
}

/**
 * 접힘 진입 행 — 정보 삭제 없이 위계로 숨긴다.
 * 닫힌 상태에서는 제목 1줄 + 요약 1줄만 보인다.
 */
export function Fold({
  title,
  summary,
  defaultOpen = false,
  open: openProp,
  onOpenChange,
  className,
  children,
}: {
  title: string;
  summary?: string;
  defaultOpen?: boolean;
  /** 데스크톱 배치용 추가 클래스(예: home-paths). 없으면 기존 그대로. */
  className?: string;
  /** 바깥에서 여닫을 때(예: 다른 화면에서 제안 결과를 바로 보여줄 때) */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const [openState, setOpenState] = useState(defaultOpen);
  const open = openProp ?? openState;
  const setOpen = (next: boolean | ((v: boolean) => boolean)) => {
    const value = typeof next === "function" ? next(open) : next;
    setOpenState(value);
    onOpenChange?.(value);
  };
  const bodyId = useId();
  const headRef = useRef<HTMLButtonElement | null>(null);
  return (
    <section className={`fold ${className ?? ""}`}>
      <button
        ref={headRef}
        type="button"
        className="fold-head"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) {
            // 펼친 내용이 화면 아래에 열리면 아무 일도 안 일어난 것처럼
            // 보인다. 머리말이 화면 아래쪽에 있으면 위로 끌어올린다.
            requestAnimationFrame(() => {
              const head = headRef.current;
              if (!head) return;
              const rect = head.getBoundingClientRect();
              if (rect.top > window.innerHeight * 0.45) {
                head.scrollIntoView({ behavior: "smooth", block: "start" });
              }
            });
          }
        }}
      >
        <span className="fold-title">{title}</span>
        {summary && <span className="fold-summary">{summary}</span>}
        <span className="fold-chevron" aria-hidden="true">
          {open ? "접기" : "열기"}
        </span>
      </button>
      {open && (
        <div className="fold-body" id={bodyId} role="region" aria-label={title}>
          {children}
        </div>
      )}
    </section>
  );
}

/**
 * 입력칸 주소 착지 (정보 연결층 ④): data-input-field 앵커로 스크롤하고
 * 안의 입력·첫 칩에 포커스한다. 칩 그룹은 첫 칩, 표시 전용 앵커는
 * 앵커 자체(tabIndex -1)에 포커스한다. 앵커가 없으면 false.
 */
export function focusInputField(field: string): boolean {
  const anchor = document.querySelector<HTMLElement>(
    `[data-input-field="${field}"]`,
  );
  if (!anchor) return false;
  anchor.scrollIntoView({ block: "center" });
  const inner = anchor.querySelector<HTMLElement>(
    'input:not([disabled]), button:not([disabled]), select:not([disabled]), textarea:not([disabled])',
  );
  (inner ?? anchor).focus({ preventScroll: true });
  return true;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * 열려 있는 동안 뒤로가기가 앱 밖으로 나가지 않고 이 화면만 닫게 한다.
 * 주소가 없는 시트·문항·소식 화면에 쓴다.
 */
export function useBackLayer(active: boolean, onBack: () => void): void {
  const backRef = useRef(onBack);
  backRef.current = onBack;
  useEffect(() => {
    if (!active) return;
    return backLayers().open(() => backRef.current());
  }, [active]);
}

/**
 * 모달 시트: 열릴 때 안으로 포커스 이동, Tab 순환(트랩), Esc·배경 클릭 닫기,
 * 닫힐 때 열었던 요소로 포커스 복귀, 배경 스크롤 잠금.
 *
 * inactive: 위에 다른 시트(가이드 카드)가 떠 있는 동안 아래 시트를
 * 언마운트하지 않고 숨겨 둔다. 접힘·스크롤 상태가 그대로 남아 위
 * 시트를 닫으면 보던 자리로 돌아간다. 숨은 동안 Esc·Tab 트랩은
 * 위 시트만 맡고, 포커스·스크롤 잠금 복귀는 언마운트 때만 한다.
 */
export function Sheet({
  label,
  onClose,
  inactive = false,
  ownHistory = false,
  className,
  children,
}: {
  label: string;
  onClose: () => void;
  inactive?: boolean;
  /** 주소나 자체 히스토리로 여닫는 시트. 뒤로가기 칸을 따로 쌓지 않는다. */
  ownHistory?: boolean;
  /** 배경(backdrop)에 붙는 추가 클래스. 데스크톱 대화상자 변형 등. */
  className?: string;
  children: ReactNode;
}) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useBackLayer(!ownHistory, onClose);

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const sheet = sheetRef.current;
    // 첫 입력칸에 자동 포커스하면 시트가 중간부터 스크롤된 채 열려
    // 상단 안내가 잘린다. 시트 자체에 포커스하고 맨 위부터 보여준다.
    if (sheet) sheet.scrollTop = 0;
    sheet?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = prevOverflow;
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
    };
  }, []);

  useEffect(() => {
    if (inactive) return;
    const sheet = sheetRef.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab" || !sheet) return;
      const items = [...sheet.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (items.length === 0) {
        e.preventDefault();
        sheet.focus();
        return;
      }
      const firstEl = items[0];
      const lastEl = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === firstEl || !sheet.contains(document.activeElement))) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && (document.activeElement === lastEl || !sheet.contains(document.activeElement))) {
        e.preventDefault();
        firstEl.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [inactive]);

  return (
    <div
      className={className ? `sheet-backdrop ${className}` : "sheet-backdrop"}
      onClick={inactive ? undefined : onClose}
      aria-hidden={inactive || undefined}
      inert={inactive}
      data-sheet-inactive={inactive || undefined}
      style={
        inactive ? { visibility: "hidden", pointerEvents: "none" } : undefined
      }
    >
      <div
        ref={sheetRef}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

/** 렌더 중 JS 오류 시 빈 화면 대신 복구 안내를 보여준다. */
export class ErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("home-guide render error", error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="app">
        <main className="main">
          <div className="card" role="alert">
            <h1 className="section-title" style={{ marginTop: 0 }}>
              화면을 불러오지 못했습니다
            </h1>
            <p className="card-meta">
              일시적인 오류일 수 있습니다. 저장된 조건·후보는 이 기기에 그대로
              남아 있습니다.
            </p>
            <div className="card-actions">
              <button
                type="button"
                className="btn primary"
                onClick={() => window.location.reload()}
              >
                새로고침
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  window.location.hash = "#/home";
                  this.setState({ failed: false });
                }}
              >
                홈으로 가기
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }
}
