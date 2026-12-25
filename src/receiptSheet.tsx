// 영수증 화면: 가격 슬라이더 하나로 찍히는 과정이 본편이다.
// 항목 한 줄씩(~120ms) → 합계 카운트업(~600ms) → 결론 도장 스프링.
// 공유 이미지는 캔버스로 다시 그린다. 가진 현금·소득·부족액은
// 화면에만 있고 공유 이미지에는 넣지 않는다.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  formatMan,
  resolveConditions,
  type Conditions,
  type ConditionsSource,
} from "./calc";
import {
  buildReceipt,
  clampReceiptPriceMan,
  formatReceiptMan,
  RECEIPT_PRICE_DEFAULT_MAN,
  RECEIPT_PRICE_MAX_MAN,
  RECEIPT_PRICE_MIN_MAN,
  RECEIPT_PRICE_STEP_MAN,
  type Receipt,
} from "./receipt";
import { Sheet } from "./ui";
import "./receipt.css";

const LINE_INTERVAL_MS = 120;
const COUNTUP_MS = 600;
const REPRINT_DEBOUNCE_MS = 350;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** 5,000 → "5,000만", 25,000 → "2.5억" (기준 줄 한 줄 유지용) */
function shortMan(man: number): string {
  return man >= 10_000 ? formatMan(man) : `${man.toLocaleString("ko-KR")}만`;
}

function vibrate(pattern: number) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // 미지원 기기는 조용히 무시한다.
  }
}

export interface ReceiptSheetProps {
  conditions: Conditions;
  conditionsSource: ConditionsSource;
  /** 상세에서 왔으면 그 가격으로 채운다. 없으면 6억 기본값. */
  initialPriceMan?: number | null;
  /** 상세에서 온 단지·후보 이름. 영수증 머리에 적는다. */
  label?: string | null;
  exclusiveAreaSqm?: number;
  onClose: () => void;
  onEditConditions: () => void;
}

export function ReceiptSheet(p: ReceiptSheetProps) {
  const [priceMan, setPriceMan] = useState(() =>
    clampReceiptPriceMan(p.initialPriceMan ?? RECEIPT_PRICE_DEFAULT_MAN),
  );
  // 슬라이더를 움직이는 동안은 가격 표시만 따라가고, 멈추면 다시 찍는다.
  const [printedPriceMan, setPrintedPriceMan] = useState(priceMan);
  useEffect(() => {
    if (priceMan === printedPriceMan) return;
    const timer = window.setTimeout(
      () => setPrintedPriceMan(priceMan),
      REPRINT_DEBOUNCE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [priceMan, printedPriceMan]);

  const receipt = useMemo(
    () =>
      buildReceipt(printedPriceMan, p.conditions, {
        source: p.conditionsSource,
        exclusiveAreaSqm: p.exclusiveAreaSqm,
      }),
    [printedPriceMan, p.conditions, p.conditionsSource, p.exclusiveAreaSqm],
  );
  const c = resolveConditions(p.conditions);
  const isExample = p.conditionsSource === "example";

  // 찍히는 과정: 줄 수 → 카운트업 → 도장.
  const [visibleLines, setVisibleLines] = useState(0);
  const [displayRequired, setDisplayRequired] = useState(0);
  const [displayMonthly, setDisplayMonthly] = useState(0);
  const [stamped, setStamped] = useState(false);
  const [counting, setCounting] = useState(false);
  const printKey = `${receipt.priceMan}:${receipt.requiredCashMan}:${receipt.monthlyMan}:${receipt.stampText}`;
  const lastPrintKey = useRef<string | null>(null);

  useEffect(() => {
    if (lastPrintKey.current === printKey) return;
    lastPrintKey.current = printKey;
    const totalLines = receipt.lines.length;
    if (prefersReducedMotion()) {
      setVisibleLines(totalLines);
      setDisplayRequired(receipt.requiredCashMan);
      setDisplayMonthly(receipt.monthlyMan);
      setCounting(true);
      setStamped(true);
      return;
    }
    setVisibleLines(0);
    setDisplayRequired(0);
    setDisplayMonthly(0);
    setCounting(false);
    setStamped(false);
    let shown = 0;
    let raf = 0;
    const lineTimer = window.setInterval(() => {
      shown += 1;
      setVisibleLines(shown);
      if (shown >= totalLines) {
        window.clearInterval(lineTimer);
        setCounting(true);
        const start = performance.now();
        const tick = (now: number) => {
          const t = Math.min(1, Math.max(0, (now - start) / COUNTUP_MS));
          const eased = 1 - Math.pow(1 - t, 3);
          setDisplayRequired(Math.round(receipt.requiredCashMan * eased));
          setDisplayMonthly(Math.round(receipt.monthlyMan * eased));
          if (t < 1) {
            raf = requestAnimationFrame(tick);
          } else {
            setStamped(true);
            vibrate(14);
          }
        };
        raf = requestAnimationFrame(tick);
      }
    }, LINE_INTERVAL_MS);
    // 탭이 가려져 타이머·rAF가 멈춰도 최종 상태에 닿게 한다.
    const fallback = window.setTimeout(
      () => {
        setVisibleLines(totalLines);
        setDisplayRequired(receipt.requiredCashMan);
        setDisplayMonthly(receipt.monthlyMan);
        setCounting(true);
        setStamped(true);
      },
      totalLines * LINE_INTERVAL_MS + COUNTUP_MS + 400,
    );
    return () => {
      window.clearInterval(lineTimer);
      window.clearTimeout(fallback);
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printKey]);

  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<"share" | "save" | null>(null);
  const [busy, setBusy] = useState(false);

  const doShareOrSave = async (mode: "share" | "save") => {
    setConfirming(null);
    setBusy(true);
    setShareStatus(null);
    try {
      const blob = await renderReceiptImage(receipt, p.label ?? null);
      const file = new File([blob], "woorisaljip-receipt.png", {
        type: "image/png",
      });
      const nav = navigator as Navigator & {
        canShare?: (data: { files: File[] }) => boolean;
      };
      if (
        mode === "share" &&
        typeof nav.share === "function" &&
        nav.canShare?.({ files: [file] })
      ) {
        await nav.share({
          files: [file],
          title: "우리살집 영수증",
          text: `${formatReceiptMan(receipt.priceMan)} 집이면 필요한 현금 ${formatReceiptMan(receipt.requiredCashMan)}, 매달 ${receipt.monthlyMan.toLocaleString("ko-KR")}만원`,
        });
        setShareStatus("공유했어요.");
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "woorisaljip-receipt.png";
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
        setShareStatus(
          mode === "share"
            ? "이 기기에서는 공유 시트를 열 수 없어 이미지로 저장했어요."
            : "이미지를 저장했어요.",
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setShareStatus("공유를 취소했어요.");
      } else {
        setShareStatus("이미지 생성에 실패했어요.");
      }
    } finally {
      setBusy(false);
    }
  };

  const requestShareOrSave = (mode: "share" | "save") => {
    // 내 숫자로 바꾼 경우: 필요한 현금·매달·결론이 이미지에 들어가므로 먼저 확인한다.
    // 가진 현금·소득 자체는 이미지에 넣지 않는다.
    if (!isExample) {
      setConfirming(mode);
      return;
    }
    void doShareOrSave(mode);
  };

  const explain =
    receipt.shortfallMan > 0
      ? `가진 현금보다 ${formatReceiptMan(receipt.shortfallMan)} 모자라요.`
      : "가진 현금 안에 들어요.";

  return (
    <Sheet label="영수증" onClose={p.onClose}>
      <div className="sheet-head">
        <h2 className="sheet-title" style={{ flex: 1 }}>
          영수증
        </h2>
        <button
          type="button"
          className="sheet-close"
          onClick={p.onClose}
          aria-label="영수증 닫기"
        >
          ✕
        </button>
      </div>
      <div className="receipt-sheet">

        <p className="receipt-question">얼마짜리 집 보고 있어요?</p>

        <div>
          <div className="receipt-price-row">
            <span className="receipt-price-label">집값</span>
            <span className="receipt-price-value">
              {formatReceiptMan(priceMan)}
            </span>
          </div>
          <input
            className="receipt-slider"
            type="range"
            min={RECEIPT_PRICE_MIN_MAN}
            max={RECEIPT_PRICE_MAX_MAN}
            step={RECEIPT_PRICE_STEP_MAN}
            value={priceMan}
            aria-label="집값"
            aria-valuetext={formatReceiptMan(priceMan)}
            onChange={(e) => setPriceMan(Number(e.target.value))}
          />
          <div className="receipt-slider-scale" aria-hidden="true">
            <span>{formatMan(RECEIPT_PRICE_MIN_MAN)}</span>
            <span>{formatMan(RECEIPT_PRICE_MAX_MAN)}</span>
          </div>
        </div>

        <div className="receipt-basis">
          <p className="receipt-basis-text">
            {isExample
              ? `예시 숫자 기준 · 현금 ${shortMan(c.cashMan)} · 연소득 ${shortMan(c.incomeMan)}`
              : "내 숫자 기준"}
          </p>
          <button
            type="button"
            className="receipt-basis-btn"
            onClick={p.onEditConditions}
          >
            {isExample ? "내 숫자로 바꾸기" : "내 숫자 바꾸기"}
          </button>
        </div>

        <p className="receipt-sr-only" role="status">
          {`${formatReceiptMan(receipt.priceMan)} 집, 필요한 현금 ${formatReceiptMan(receipt.requiredCashMan)}, 매달 ${receipt.monthlyMan.toLocaleString("ko-KR")}만원. ${receipt.stampText}`}
        </p>

        <div className="receipt-paper-wrap">
          <article className="receipt-paper" aria-label="찍힌 영수증">
            <div className="receipt-paper-head">
              <span className="receipt-logo">우리살집</span>
              <p className="receipt-paper-sub">
                {p.label ? `${p.label} 영수증` : "집값 영수증"} ·{" "}
                {isExample ? "예시 숫자 기준" : "내 숫자 기준"}
              </p>
            </div>
            <hr className="receipt-dash" />
            <div className="receipt-lines">
              {receipt.lines.map((line, i) => (
                <div
                  key={line.id}
                  className={`receipt-line ${
                    i < visibleLines ? "is-printed" : "is-pending"
                  }`}
                >
                  <span className="receipt-line-label">{line.label}</span>
                  <span className="receipt-line-dots" aria-hidden="true" />
                  <span className="receipt-line-amount">
                    {line.minus ? "−" : ""}
                    {line.amountMan.toLocaleString("ko-KR")}만원
                  </span>
                </div>
              ))}
            </div>
            <hr className="receipt-dash" />
            <div className={`receipt-big ${counting ? "" : "is-pending"}`}>
              <div className="receipt-big-row">
                <span className="receipt-big-label">필요한 현금</span>
                <span className="receipt-big-value">
                  <mark>{formatReceiptMan(displayRequired)}</mark>
                </span>
              </div>
              <div className="receipt-big-row">
                <span className="receipt-big-label">매달 갚을 돈</span>
                <span className="receipt-big-value is-monthly">
                  {displayMonthly.toLocaleString("ko-KR")}만원
                </span>
              </div>
              {receipt.requiredCashRangeMan.highMan >
                receipt.requiredCashMan && (
                <p className="receipt-range">
                  방공제·등기비용 확인 전 구간{" "}
                  {formatReceiptMan(receipt.requiredCashRangeMan.lowMan)}~
                  {formatReceiptMan(receipt.requiredCashRangeMan.highMan)}
                </p>
              )}
            </div>
            <div className="receipt-stamp-zone">
              <span
                className={`receipt-stamp ${stamped ? "is-stamped" : "is-pending"}`}
              >
                {receipt.stampText}
              </span>
            </div>
            {receipt.stampUncertain && (
              <p className="receipt-premise">
                ※ 자격 확인 전 잠정 판정입니다.
              </p>
            )}
            <p className="receipt-premise">{receipt.premiseText}</p>
            <p className="receipt-notice">{receipt.noticeText}</p>
            <div className="receipt-barcode" aria-hidden="true" />
            <p className="receipt-paper-foot">내 숫자로 뽑아보기 · 우리살집</p>
          </article>
        </div>

        <p className="receipt-explain">{explain}</p>

        {confirming && (
          <div className="receipt-confirm" role="alertdialog" aria-label="공유 확인">
            <p>
              내 숫자로 계산한 영수증이에요. 필요한 현금·매달 갚을 돈·결론이
              이미지에 들어가요. 가진 현금과 소득은 넣지 않았어요.{" "}
              {confirming === "share" ? "공유할까요?" : "저장할까요?"}
            </p>
            <div className="receipt-actions">
              <button
                type="button"
                className="btn"
                onClick={() => setConfirming(null)}
              >
                취소
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => void doShareOrSave(confirming)}
              >
                {confirming === "share" ? "공유하기" : "저장하기"}
              </button>
            </div>
          </div>
        )}

        <div className="receipt-actions">
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => requestShareOrSave("save")}
          >
            이미지 저장
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={() => requestShareOrSave("share")}
          >
            영수증 공유
          </button>
        </div>
        {shareStatus && (
          <p className="receipt-status" role="status">
            {shareStatus}
          </p>
        )}
      </div>
    </Sheet>
  );
}

/* ---------- 공유 이미지(캔버스) ----------
   가진 현금·소득·부족액은 그리지 않는다. 예시 기준 표기는 유지한다. */

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(" ");
  const rows: string[] = [];
  let row = "";
  for (const word of words) {
    const next = row ? `${row} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && row) {
      rows.push(row);
      row = word;
    } else {
      row = next;
    }
  }
  if (row) rows.push(row);
  return rows;
}

export async function renderReceiptImage(
  receipt: Receipt,
  label: string | null,
): Promise<Blob> {
  const W = 1080;
  const H = 1620;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas unavailable");

  // 배경: 딥그린
  ctx.fillStyle = "#14532d";
  ctx.fillRect(0, 0, W, H);

  // 종이: 톱니 가장자리
  const px = 90;
  const pw = W - px * 2;
  const py = 70;
  const ph = H - py * 2;
  const tooth = 36;
  const depth = 14;
  ctx.beginPath();
  ctx.moveTo(px, py + depth);
  for (let x = px; x < px + pw; x += tooth) {
    ctx.lineTo(x + tooth / 2, py);
    ctx.lineTo(Math.min(x + tooth, px + pw), py + depth);
  }
  ctx.lineTo(px + pw, py + ph - depth);
  for (let x = px + pw; x > px; x -= tooth) {
    ctx.lineTo(x - tooth / 2, py + ph);
    ctx.lineTo(Math.max(x - tooth, px), py + ph - depth);
  }
  ctx.closePath();
  ctx.fillStyle = "#fdfaf3";
  ctx.shadowColor = "rgb(0 0 0 / 0.35)";
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 16;
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  const ink = "#1c1a16";
  const muted = "#6b6353";
  const green = "#14532d";
  const orange = "#b83a1f";
  const cx = W / 2;
  const left = px + 64;
  const right = px + pw - 64;
  let y = py + 96;

  // 로고: 맞물린 두 고리 + 이름
  ctx.strokeStyle = green;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(cx - 26, y - 18, 24, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "#6f9f7d";
  ctx.beginPath();
  ctx.arc(cx + 26, y - 18, 24, 0, Math.PI * 2);
  ctx.stroke();
  y += 56;
  ctx.fillStyle = green;
  ctx.font = "800 58px NanumSquareRound, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("우리살집", cx, y);
  y += 48;
  ctx.fillStyle = muted;
  ctx.font = "400 32px sans-serif";
  ctx.fillText(
    `${label ? `${label} 영수증` : "집값 영수증"} · ${
      receipt.source === "example" ? "예시 숫자 기준" : "내 숫자 기준"
    }`,
    cx,
    y,
  );

  const dash = () => {
    y += 34;
    ctx.strokeStyle = "rgb(28 26 22 / 0.25)";
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.setLineDash([]);
    y += 52;
  };
  dash();

  ctx.font = "400 36px sans-serif";
  for (const line of receipt.lines) {
    ctx.fillStyle = ink;
    ctx.textAlign = "left";
    ctx.fillText(line.label, left, y);
    ctx.textAlign = "right";
    ctx.font = "700 36px sans-serif";
    ctx.fillText(
      `${line.minus ? "−" : ""}${line.amountMan.toLocaleString("ko-KR")}만원`,
      right,
      y,
    );
    ctx.font = "400 36px sans-serif";
    y += 56;
  }
  dash();

  // 큰 숫자 둘
  ctx.textAlign = "left";
  ctx.fillStyle = muted;
  ctx.font = "700 34px sans-serif";
  ctx.fillText("필요한 현금", left, y + 8);
  ctx.textAlign = "right";
  ctx.fillStyle = ink;
  ctx.font = "800 76px NanumSquareRound, sans-serif";
  ctx.fillText(formatReceiptMan(receipt.requiredCashMan), right, y + 16);
  y += 96;
  ctx.textAlign = "left";
  ctx.fillStyle = muted;
  ctx.font = "700 34px sans-serif";
  ctx.fillText("매달 갚을 돈", left, y + 8);
  ctx.textAlign = "right";
  ctx.fillStyle = ink;
  ctx.font = "800 60px NanumSquareRound, sans-serif";
  ctx.fillText(
    `${receipt.monthlyMan.toLocaleString("ko-KR")}만원`,
    right,
    y + 12,
  );
  y += 84;

  // 결론 도장
  ctx.save();
  ctx.translate(cx, y + 44);
  ctx.rotate((-4 * Math.PI) / 180);
  ctx.font = "800 48px NanumSquareRound, sans-serif";
  const stampW = ctx.measureText(receipt.stampText).width + 72;
  ctx.strokeStyle = orange;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(-stampW / 2, -52, stampW, 92, 16);
  ctx.stroke();
  ctx.fillStyle = orange;
  ctx.textAlign = "center";
  ctx.fillText(receipt.stampText, 0, 16);
  ctx.restore();
  y += 150;

  // 전제·고지
  ctx.fillStyle = muted;
  ctx.font = "400 27px sans-serif";
  ctx.textAlign = "left";
  const notes = [
    ...(receipt.stampUncertain ? ["※ 자격 확인 전 잠정 판정입니다."] : []),
    receipt.premiseText,
    receipt.noticeText,
  ];
  for (const note of notes) {
    for (const row of wrapText(ctx, note, right - left)) {
      ctx.fillText(row, left, y);
      y += 40;
    }
    y += 8;
  }

  // 바코드 + 푸터
  const barcodeY = py + ph - 150;
  ctx.fillStyle = ink;
  let bx = left;
  let seed = 7;
  while (bx < right - 8) {
    seed = (seed * 37 + 11) % 97;
    const w = 2 + (seed % 5);
    if (seed % 3 !== 0) ctx.fillRect(bx, barcodeY, w, 56);
    bx += w + 5;
  }
  ctx.fillStyle = muted;
  ctx.font = "400 30px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(
    "내 숫자로 뽑아보기 · 우리살집",
    cx,
    py + ph - 56,
  );

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("toBlob failed"))),
      "image/png",
    );
  });
}
