// 화면 정리 1단계 공통 조각: 목록 묶음·줄·상태 칩·시트 머리.
// 색은 토큰(var(--…))만 쓰고, 제목·버튼·칩 글꼴은 styles.css가 맡는다.

import type { ReactNode } from "react";
import { Icon } from "./brand/Icon";

/** 작은 라벨 + 둥근 상자. 줄들은 상자 안에서 구분선으로 나뉜다. */
export function ListGroup({
  label,
  children,
}: {
  label?: string;
  children: ReactNode;
}) {
  return (
    <section className="list-group">
      {label && <h3 className="list-group-label">{label}</h3>}
      <div className="list-box">{children}</div>
    </section>
  );
}

/**
 * 목록 한 줄: 왼쪽 이름, 오른쪽 값·꼬리표, chevron.
 * 줄 전체가 버튼이라 키보드·스크린리더 이름은 "이름 값"으로 읽힌다.
 * 비어 있는 값은 흐린 '비어 있음'으로 보여준다(empty).
 */
export function ListRow({
  name,
  value,
  empty = false,
  tag,
  changed = false,
  sub,
  onClick,
  ariaLabel,
}: {
  name: string;
  value?: ReactNode;
  empty?: boolean;
  /** 값 옆 꼬리표 (예: 가정 StatusChip) */
  tag?: ReactNode;
  /** 아직 적용 안 된 바뀐 줄: 옅은 초록 바탕 + '바뀜' 꼬리표 */
  changed?: boolean;
  /** 줄 아래 보조 영역 (진행 막대 등) */
  sub?: ReactNode;
  onClick?: () => void;
  ariaLabel?: string;
}) {
  const inner = (
    <>
      <span className="list-row-main">
        <span className="list-row-name">{name}</span>
        <span className="list-row-right">
          {value !== undefined && (
            <span className={empty ? "list-row-value empty" : "list-row-value"}>
              {value}
            </span>
          )}
          {tag}
          {changed && <span className="list-row-changed-tag">바뀜</span>}
          {onClick && (
            <Icon name="chevron-right" size={18} className="list-row-chevron" />
          )}
        </span>
      </span>
      {sub}
    </>
  );
  const className = `list-row${changed ? " changed" : ""}`;
  if (!onClick) return <div className={className}>{inner}</div>;
  return (
    <button
      type="button"
      className={className}
      onClick={onClick}
      aria-label={ariaLabel}
    >
      {inner}
    </button>
  );
}

export type StatusTone = "ok" | "warn" | "bad" | "neutral";

/** 판정·상태를 말로 보여주는 칩. 색은 --status-* 토큰과 짝이다. */
export function StatusChip({
  tone,
  children,
}: {
  tone: StatusTone;
  children: ReactNode;
}) {
  return <span className={`status-chip ${tone}`}>{children}</span>;
}

/** 시트 머리: 제목 + 닫기(Icon close). */
export function SheetHead({
  title,
  onClose,
  closeLabel = "닫기",
}: {
  title: string;
  onClose: () => void;
  closeLabel?: string;
}) {
  return (
    <div className="sheet-head">
      <h2 className="sheet-title">{title}</h2>
      <button
        type="button"
        className="sheet-close"
        aria-label={closeLabel}
        onClick={onClose}
      >
        <Icon name="close" size={20} />
      </button>
    </div>
  );
}
