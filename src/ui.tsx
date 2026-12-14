import { useState, type ReactNode } from "react";

/**
 * 접힘 진입 행 — 정보 삭제 없이 위계로 숨긴다.
 * 닫힌 상태에서는 제목 1줄 + 요약 1줄만 보인다.
 */
export function Fold({
  title,
  summary,
  defaultOpen = false,
  children,
}: {
  title: string;
  summary?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="fold">
      <button
        type="button"
        className="fold-head"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="fold-title">{title}</span>
        {summary && <span className="fold-summary">{summary}</span>}
        <span className="fold-chevron" aria-hidden="true">
          {open ? "접기" : "열기"}
        </span>
      </button>
      {open && <div className="fold-body">{children}</div>}
    </section>
  );
}
