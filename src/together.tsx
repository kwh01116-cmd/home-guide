// 둘이 같이 보기: 보내는 창(TogetherSheet)과 상대가 여는 화면(TogetherPage).
// 상대 화면은 앱(App) 없이 따로 그려서, 여는 사람의 저장된 숫자와 집을
// 읽지도 바꾸지도 않는다. 무엇을 싣는지는 togetherLink.ts에 있다.

import { useEffect, useMemo, useState } from "react";
import { BrandLogo } from "./brand/BrandLogo";
import { formatMan, type Conditions } from "./calc";
import { headlineOfCode, type ConclusionCode } from "./fit";
import { ListGroup, SheetHead, StatusChip, type StatusTone } from "./listUi";
import {
  daysSince,
  localDate,
  parseTogetherHash,
  TOGETHER_MAX_HOMES,
  TOGETHER_REASON,
  TOGETHER_VERDICT_TEXT,
  togetherHash,
  togetherHomes,
  type TogetherHome,
  type TogetherVerdict,
} from "./togetherLink";
import { MarkedHeadline, Sheet } from "./ui";

const TONE: Record<TogetherVerdict, StatusTone> = {
  ok: "ok",
  check: "warn",
  save: "neutral",
  far: "neutral",
};
/** 이만큼 지난 링크에는 가격과 규정이 달라졌을 수 있다고 알린다. */
const OLD_DAYS = 30;

function HomeRows({ homes, brief = false }: { homes: TogetherHome[]; brief?: boolean }) {
  return (
    <ListGroup>
      <ul className={brief ? "together-homes brief" : "together-homes"}>
        {homes.map((h, i) => (
          <li key={`${h.name}-${i}`} className="together-home">
            <span className="together-home-main">
              <span className="suggest-name">{h.name}</span>
              {!brief && (
                <span className="suggest-meta">
                  {[
                    h.place,
                    h.areaSqm > 0 ? `${Number(h.areaSqm.toFixed(2))}㎡` : "",
                    h.builtYear > 0 ? `${h.builtYear}년` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )}
            </span>
            <span className="together-home-side">
              <span className="suggest-price">{formatMan(h.priceMan)}</span>
              <StatusChip tone={TONE[h.verdict]}>
                {TOGETHER_VERDICT_TEXT[h.verdict]}
              </StatusChip>
            </span>
          </li>
        ))}
      </ul>
    </ListGroup>
  );
}

export function TogetherSheet({
  code,
  ceilingMan,
  entries,
  conditions,
  onClose,
}: {
  code: ConclusionCode;
  ceilingMan: number;
  /** 담은 집과 판정 */
  entries: Parameters<typeof togetherHomes>[0];
  conditions: Conditions;
  onClose: () => void;
}) {
  const [withCeiling, setWithCeiling] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [showUrl, setShowUrl] = useState(false);
  const homes = togetherHomes(entries, conditions);
  const url = `${window.location.origin}/${togetherHash({
    date: localDate(new Date()),
    code,
    ceilingMan: withCeiling ? ceilingMan : null,
    homes,
  })}`;
  const canShare = typeof navigator.share === "function";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setShowUrl(false);
      setStatus("링크를 복사했어요. 상대와의 대화창에 붙여 넣으면 돼요.");
    } catch {
      setShowUrl(true);
      setStatus("자동으로 복사하지 못했어요. 아래 주소를 직접 복사하면 돼요.");
    }
  };
  const send = async () => {
    try {
      // 글을 같이 넘기면 글만 붙고 주소가 빠지는 앱이 있어 주소만 넘긴다.
      await navigator.share({ title: "우리살집에서 같이 볼 집", url });
      setStatus("링크를 보냈어요.");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setStatus("보내기를 취소했어요.");
        return;
      }
      await copy();
    }
  };

  return (
    <Sheet label="둘이 같이 보기" onClose={onClose}>
      <SheetHead title="둘이 같이 보기" onClose={onClose} />
      <p className="together-lead">상대에게는 이렇게 보여요.</p>
      <div className="together-preview">
        <div className="together-preview-verdict">
          <p>{headlineOfCode(code)}</p>
          {withCeiling && (
            <p className="together-preview-ceiling">
              살 수 있는 상한 {formatMan(ceilingMan)}
            </p>
          )}
        </div>
        {homes.length > 0 ? (
          <HomeRows homes={homes} brief />
        ) : (
          <p className="together-empty">
            담은 집이 없어서 결론만 보내요. 집을 담으면 같이 보낼 수 있어요.
          </p>
        )}
        {entries.length > TOGETHER_MAX_HOMES && (
          <p className="together-empty">
            담은 집 {entries.length}곳 중 가까운 {TOGETHER_MAX_HOMES}곳만 보내요.
          </p>
        )}
      </div>

      <div className="together-hidden">
        <p>
          <strong>안 보내는 것</strong>
        </p>
        <p>현금, 소득, 대출, 모자란 금액</p>
        {homes.length > 0 && !withCeiling && (
          <p className="together-hidden-note">
            집마다 붙은 말로 상한을 대강 짐작할 수는 있어요.
          </p>
        )}
      </div>

      {ceilingMan > 0 && (
        <button
          type="button"
          role="switch"
          aria-checked={withCeiling}
          className="together-option"
          onClick={() => {
            setWithCeiling((v) => !v);
            setStatus(null);
            setShowUrl(false);
          }}
        >
          <span className="together-option-main">
            <span className="together-option-title">살 수 있는 상한도 보내기</span>
            <span className="together-option-sub">
              {withCeiling
                ? `상대에게 상한 ${formatMan(ceilingMan)}이 보여요.`
                : "상한을 보면 돈 사정을 짐작할 수 있어서 꺼 뒀어요."}
            </span>
          </span>
          <span className="together-switch" aria-hidden="true">
            <span />
          </span>
        </button>
      )}

      <div className="empty-actions together-actions">
        {canShare && (
          <button type="button" className="btn primary" onClick={() => void send()}>
            링크 보내기
          </button>
        )}
        <button
          type="button"
          className={canShare ? "btn" : "btn primary"}
          onClick={() => void copy()}
        >
          링크 복사
        </button>
      </div>
      <p className="together-status" role="status">
        {status ?? "링크를 받은 사람은 누구나 열어 볼 수 있어요."}
      </p>
      {showUrl && (
        <textarea
          className="together-url"
          readOnly
          rows={3}
          value={url}
          aria-label="보낼 주소"
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
    </Sheet>
  );
}

export function TogetherPage({ hash, onStart }: { hash: string; onStart: () => void }) {
  const share = useMemo(() => parseTogetherHash(hash), [hash]);
  useEffect(() => {
    const before = document.title;
    document.title = "같이 볼 집 · 우리살집";
    window.scrollTo({ top: 0 });
    return () => {
      document.title = before;
    };
  }, []);

  if (!share) {
    return (
      <TogetherShell>
        <h1 className="find-verdict">링크를 읽지 못했어요</h1>
        <p className="find-verdict-sub">
          주소가 중간에 잘린 것 같아요. 보낸 사람에게 링크를 다시 받으면 열려요.
        </p>
        <StartCard label="내 숫자로 시작하기" onStart={onStart} />
      </TogetherShell>
    );
  }

  const [, month, day] = share.date.split("-").map(Number);
  const days = daysSince(share.date, new Date());
  return (
    <TogetherShell>
      <h1 className="find-verdict">
        {share.homes.length > 0 ? "같이 볼 집이 도착했어요" : "같이 볼 결과가 도착했어요"}
      </h1>
      <p className="find-verdict-sub">
        {month}월 {day}일에 보낸 결과예요. 보낸 사람이 넣은 숫자로 계산했어요.
      </p>
      {days >= OLD_DAYS && (
        <p className="together-old" role="note">
          보낸 지 {days}일 지났어요. 그사이 가격이나 대출 규정이 바뀌었을 수 있어요.
        </p>
      )}
      <section className="verdict-head" aria-label="보낸 사람 기준 결론">
        <p className="hero-label">보낸 사람 기준 결론</p>
        <p className="fit-verdict">
          <MarkedHeadline headline={headlineOfCode(share.code)} />
        </p>
        {share.ceilingMan !== null && (
          <div className="ceiling-row">
            <span className="ceiling-label">살 수 있는 상한</span>
            <span className="ceiling-num">{formatMan(share.ceilingMan)}</span>
          </div>
        )}
        <p className="fit-decisive">{TOGETHER_REASON[share.code]}</p>
      </section>
      {share.homes.length > 0 && (
        <>
          <h2 className="section-title">담은 집 {share.homes.length}곳</h2>
          <HomeRows homes={share.homes} />
          <p className="section-note">
            가격은 보낸 사람이 집을 담을 때의 값입니다. 지금 매물이 있다는 뜻은
            아닙니다.
          </p>
        </>
      )}
      <StartCard label="내 숫자로도 계산해 보기" onStart={onStart} />
    </TogetherShell>
  );
}

function TogetherShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="app">
      <header className="together-top">
        <BrandLogo height={26} />
      </header>
      <main className="main together-page">{children}</main>
    </div>
  );
}

function StartCard({ label, onStart }: { label: string; onStart: () => void }) {
  return (
    <div className="next-step-card">
      <button type="button" className="btn primary conclusion-primary" onClick={onStart}>
        {label}
      </button>
      <p className="primary-hint">로그인 없이 바로 시작해요.</p>
    </div>
  );
}
