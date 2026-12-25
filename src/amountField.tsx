// 금액·숫자 입력칸 공용 부품 — 입력 효과 ①floating label ②밑줄 차오름
// ③지우기 X ⑦오류(빨간 밑줄+문구)를 한곳에서 구현한다.
// 표시본(2026-12-24) 적용 부위만 이 부품을 쓰고, 유지 부위(검색칸·후보
// 추가·계정·칩)는 건드리지 않는다.
//
// 값 계약: 빈 값은 미입력(undefined)과 0을 구분한다. 오류인 입력은
// onChange로 넘기지 않는다 — 계산·초안은 마지막 유효값을 유지하고,
// 오류 문구와 aria-invalid만 보여준다. 적용 버튼 비활성은
// onValidityChange로 부모가 받는다.

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  caretAfterFormat,
  commaText,
  formatRawAmountText,
  judgeAmountInput,
  judgePriceTextInput,
  significantCount,
  type JudgeOptions,
} from "./inputFx";

export interface AmountFieldProps extends JudgeOptions {
  label: string;
  hint?: string;
  unit: string;
  /** 현재 값. undefined = 미입력 (0과 구분) */
  value: number | undefined;
  /** 유효한 값·빈 값만 넘어온다. 빈 값이면 emptyValue를 넘긴다 */
  onChange: (value: number | undefined) => void;
  /** 빈 값일 때 onChange로 넘길 값 (기본 undefined=미입력) */
  emptyValue?: number | undefined;
  /** float = ① 라벨이 떠오름, fixed = 라벨 고정(②③⑦만) */
  variant?: "float" | "fixed";
  /** 입력칸 오른쪽 환산 표기 (예: 5억). 오류 중에는 숨긴다 */
  eokText?: string;
  /** 라벨 옆 추가 표기 (첫 진입 예시 태그 등) */
  labelExtra?: ReactNode;
  placeholder?: string;
  ariaLabel?: string;
  /** 입력칸 주소 착지 앵커 (data-input-field) */
  dataField?: string;
  /** 오류 여부 보고 — 적용 버튼 비활성(④) 판단용 */
  fieldId?: string;
  onValidityChange?: (fieldId: string, valid: boolean) => void;
  className?: string;
}

function ClearButton({ onClear }: { onClear: () => void }) {
  return (
    <button
      type="button"
      className="fx-clear"
      aria-label="입력 지우기"
      tabIndex={-1}
      // 포커스를 입력칸에 남긴 채 지운다 (blur로 라벨이 내려가지 않게)
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClear}
    >
      <span className="fx-clear-dot" aria-hidden="true">
        <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
          <path
            d="M2 2l8 8M10 2l-8 8"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      </span>
    </button>
  );
}

export function AmountField(p: AmountFieldProps) {
  const variant = p.variant ?? "float";
  const inputId = useId();
  const helperId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  // raw = 입력 중 원문(쉼표 표기). null이면 value를 표기한다.
  const [raw, setRaw] = useState<string | null>(null);
  const focusedRef = useRef(false);

  const display =
    raw ?? (p.value === undefined ? "" : commaText(p.value));
  const judged = judgeAmountInput(display, p);
  const error = judged.state === "error" ? judged.message : null;
  const filled = display.length > 0;

  // 오류 보고 + 언마운트 시 오류 해제(접힘·시트 닫힘으로 칸이 사라지면
  // 적용 버튼이 영원히 막히지 않게).
  const { fieldId } = p;
  const validityRef = useRef(p.onValidityChange);
  validityRef.current = p.onValidityChange;
  const hasError = error !== null;
  useEffect(() => {
    if (!fieldId || !validityRef.current) return;
    validityRef.current(fieldId, !hasError);
    return () => {
      if (hasError) validityRef.current?.(fieldId, true);
    };
  }, [fieldId, hasError]);

  // 바깥에서 값이 바뀌면(슬라이더·되돌리기) 오류 원문은 버리고 새 값을
  // 보여준다. 입력 중(포커스)에는 건드리지 않는다.
  const prevValue = useRef(p.value);
  useEffect(() => {
    if (prevValue.current !== p.value) {
      prevValue.current = p.value;
      if (!focusedRef.current) setRaw(null);
    }
  }, [p.value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const el = e.target;
    const caret = el.selectionStart ?? el.value.length;
    const significant = significantCount(el.value, caret);
    const formatted = formatRawAmountText(el.value);
    setRaw(formatted);
    const result = judgeAmountInput(formatted, p);
    if (result.state === "valid") p.onChange(result.value);
    else if (result.state === "empty") p.onChange(p.emptyValue);
    // 오류면 onChange를 부르지 않는다 — 마지막 유효값 유지
    requestAnimationFrame(() => {
      const node = inputRef.current;
      if (!node || document.activeElement !== node) return;
      const pos = caretAfterFormat(formatted, significant);
      try {
        node.setSelectionRange(pos, pos);
      } catch {
        /* 일부 브라우저는 text 입력에서도 거부할 수 있다 */
      }
    });
  };

  const handleClear = () => {
    setRaw("");
    p.onChange(p.emptyValue);
    inputRef.current?.focus();
  };

  const helperText = error ?? p.hint ?? "";
  const rootClass = [
    "fx-field",
    variant === "float" ? "fx-float" : "fx-fixed",
    filled ? "fx-filled" : "",
    error ? "fx-error" : "",
    p.className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={rootClass} data-input-field={p.dataField}>
      {variant === "fixed" && (
        <label className="fx-fixed-label" htmlFor={inputId}>
          {p.label}
          {p.labelExtra}
        </label>
      )}
      <div className="fx-control">
        {variant === "float" && (
          <label className="fx-label" htmlFor={inputId}>
            {p.label}
            {p.labelExtra}
          </label>
        )}
        <input
          ref={inputRef}
          id={inputId}
          className="fx-input"
          type="text"
          inputMode={p.decimal ? "decimal" : "numeric"}
          autoComplete="off"
          value={display}
          placeholder={variant === "fixed" ? p.placeholder : undefined}
          aria-label={p.ariaLabel ?? `${p.label} (${p.unit})`}
          aria-invalid={error ? true : undefined}
          aria-describedby={helperText ? helperId : undefined}
          onChange={handleChange}
          onFocus={() => {
            focusedRef.current = true;
          }}
          onBlur={() => {
            focusedRef.current = false;
            // 유효·빈 값이면 표기를 정규화한다(05000→5,000, 빈 칸→0 등).
            // 오류 원문은 남겨서 고칠 수 있게 한다.
            if (!error) setRaw(null);
          }}
        />
        <span className="fx-trailing">
          {filled && <ClearButton onClear={handleClear} />}
          <span className="fx-unit" aria-hidden="true">
            {p.unit}
          </span>
          {variant === "fixed" && p.eokText && (
            <span
              className="fx-eok"
              aria-hidden="true"
              style={error ? { visibility: "hidden" } : undefined}
            >
              {p.eokText}
            </span>
          )}
        </span>
        <span className="fx-underline" aria-hidden="true" />
      </div>
      <p
        id={helperId}
        className={`fx-helper${error ? " fx-helper-error" : ""}${helperText ? "" : " fx-helper-empty"}`}
        aria-live={error ? "polite" : undefined}
      >
        <span className="fx-helper-text">{helperText}</span>
        {variant === "float" && p.eokText && !error && (
          <span className="fx-helper-eok" aria-hidden="true">
            {p.eokText}
          </span>
        )}
      </p>
    </div>
  );
}

/**
 * "3억3천" 텍스트형 금액 칸 (집 찾기 전세 뷰 보증금 예산) — ②③⑦만.
 * 파싱은 부모의 기존 parsePriceMan 결과를 받아 오류만 판정한다.
 * 오류인 동안 부모는 마지막 유효 예산을 유지한다.
 */
export function PriceTextField(p: {
  label: string;
  value: string;
  parsedMan: number;
  placeholder?: string;
  ariaLabel?: string;
  onChange: (text: string) => void;
  className?: string;
}) {
  const inputId = useId();
  const helperId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const judged = judgePriceTextInput(p.value, p.parsedMan);
  const error = judged.state === "error" ? judged.message : null;
  const filled = p.value.length > 0;

  return (
    <div
      className={`fx-field fx-fixed${filled ? " fx-filled" : ""}${error ? " fx-error" : ""}${p.className ? ` ${p.className}` : ""}`}
    >
      <label className="fx-fixed-label" htmlFor={inputId}>
        {p.label}
      </label>
      <div className="fx-control">
        <input
          ref={inputRef}
          id={inputId}
          className="fx-input"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={p.value}
          placeholder={p.placeholder}
          aria-label={p.ariaLabel ?? p.label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? helperId : undefined}
          onChange={(e) => p.onChange(e.target.value)}
        />
        <span className="fx-trailing">
          {filled && (
            <ClearButton
              onClear={() => {
                p.onChange("");
                inputRef.current?.focus();
              }}
            />
          )}
        </span>
        <span className="fx-underline" aria-hidden="true" />
      </div>
      <p
        id={helperId}
        className={`fx-helper${error ? " fx-helper-error" : " fx-helper-empty"}`}
        aria-live={error ? "polite" : undefined}
      >
        <span className="fx-helper-text">{error ?? ""}</span>
      </p>
    </div>
  );
}
