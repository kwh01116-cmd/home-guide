import { createRoot } from "react-dom/client";
import { BrandLogo } from "../src/brand/BrandLogo";
import { TabIcon } from "../src/brand/TabIcon";
import { Icon } from "../src/brand/Icon";
import { ListGroup, SheetHead, StatusChip } from "../src/listUi";
import "../src/brand.css";
import "../src/styles.css";
import "../src/receipt.css";
import "../src/desktop.css";
import "./mock.css";

const HOMES = [
  { name: "주공2", meta: "노원구 중계동 · 44.52㎡ · 1992년", price: "3.85억", tone: "warn", chip: "확인 필요" },
  { name: "서원", meta: "도봉구 도봉동 · 49.77㎡ · 1996년", price: "4.4억", tone: "warn", chip: "확인 필요" },
  { name: "W컨템포287", meta: "금천구 시흥동 · 44.95㎡ · 2024년", price: "4.57억", tone: "neutral", chip: "저축하면 닿아요" },
] as const;

function Homes({ compact = false }: { compact?: boolean }) {
  return (
    <ListGroup>
      <div className={compact ? "tg-homes compact" : "tg-homes"}>
        {HOMES.map((h) => (
          <div className="tg-home" key={h.name}>
            <span className="tg-home-main">
              <span className="suggest-name">{h.name}</span>
              {!compact && <span className="suggest-meta">{h.meta}</span>}
            </span>
            <span className="tg-home-side">
              <span className="suggest-price">{h.price}</span>
              <StatusChip tone={h.tone}>{h.chip}</StatusChip>
            </span>
          </div>
        ))}
      </div>
    </ListGroup>
  );
}

function Topbar({ actions = true }: { actions?: boolean }) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <h1 className="brand-title"><button type="button" className="logo-home-btn"><BrandLogo height={26} title="" /></button></h1>
        {actions && (
          <div className="topbar-actions">
            <button type="button" className="news-entry-btn">소식</button>
            <button type="button" className="settings-btn"><Icon name="gear" size={24} /></button>
          </div>
        )}
      </div>
    </header>
  );
}

function Verdict({ label, ceiling, decisive }: { label: string; ceiling?: boolean; decisive?: string }) {
  return (
    <div className="verdict-head">
      <p className="hero-label">{label}</p>
      <p className="fit-verdict">지금 살 수 있는지 <mark className="verdict-mark">확인이 필요</mark>해요</p>
      {ceiling && (
        <div className="ceiling-row"><span className="ceiling-label">살 수 있는 상한</span><span className="ceiling-num">4.41억</span></div>
      )}
      {decisive && <p className="fit-decisive"><span className="para">{decisive}</span></p>}
    </div>
  );
}

function Home() {
  return (
    <main className="main">
      <section className="verdict-home">
        <Verdict label="두 분 상황에선" ceiling decisive="돈은 닿는데 은행 확인이 남았어요. 대출이 다 나오면 지금 사기, 덜 나오면 저축 후 사기예요." />
        <button type="button" className="receipt-entry tg-new">
          <span className="receipt-entry-main">
            <span className="receipt-entry-title">둘이 같이 보기</span>
            <span className="receipt-entry-sub">결론과 담은 집 3곳을 링크로 보내요. 내 현금과 소득은 안 보여요.</span>
          </span>
          <span className="receipt-entry-go">보내기 ›</span>
        </button>
        <button type="button" className="receipt-entry">
          <span className="receipt-entry-main">
            <span className="receipt-entry-title">집값 영수증 뽑아보기</span>
            <span className="receipt-entry-sub">얼마짜리 집인지 하나만 고르면 필요한 현금과 매달 갚을 돈을 영수증으로 찍어 드려요.</span>
          </span>
          <span className="receipt-entry-go">뽑아보기 ›</span>
        </button>
        <button type="button" className="receipt-entry">
          <span className="receipt-entry-main">
            <span className="receipt-entry-title">전세대출 한도 계산</span>
            <span className="receipt-entry-sub">보증금을 넣으면 상품별 한도와 매달 이자를 보여 드려요.</span>
          </span>
          <span className="receipt-entry-go">계산하기 ›</span>
        </button>
      </section>
    </main>
  );
}

const TABS = [["home", "홈"], ["find", "집 찾기"], ["cheongyak", "청약"], ["ways", "방법"], ["me", "내 정보"]] as const;
function Tabbar() {
  return (
    <nav className="tabbar">
      {TABS.map(([id, label]) => (
        <button key={id} type="button" className={id === "home" ? "tab active" : "tab"}>
          <TabIcon name={id as never} /><span className="tab-label">{label}</span>
        </button>
      ))}
    </nav>
  );
}

function SendSheet() {
  return (
    <div className="sheet-backdrop">
      <div className="sheet" role="dialog">
        <SheetHead title="둘이 같이 보기" onClose={() => {}} />
        <p className="tg-lead">상대에게는 이렇게 보여요.</p>
        <div className="tg-preview">
          <p className="tg-preview-verdict">지금 살 수 있는지 확인이 필요해요</p>
          <Homes compact />
        </div>
        <div className="tg-hidden">
          <Icon name="info" size={18} />
          <p><strong>안 보내는 것</strong><br />현금, 소득, 대출, 모자란 금액</p>
        </div>
        <label className="tg-option">
          <span className="tg-option-main">
            <span className="tg-option-title">살 수 있는 상한도 보내기</span>
            <span className="tg-option-sub">상한을 보면 돈 사정을 짐작할 수 있어서 꺼 뒀어요.</span>
          </span>
          <span className="tg-switch" aria-hidden="true"><span /></span>
        </label>
        <div className="empty-actions">
          <button type="button" className="btn primary">링크 보내기</button>
          <button type="button" className="btn">링크 복사</button>
        </div>
      </div>
    </div>
  );
}

function Received() {
  return (
    <main className="main tg-received">
      <h2 className="find-verdict">같이 볼 집이 도착했어요</h2>
      <p className="find-verdict-sub">12월 26일에 보낸 결과예요. 보낸 사람의 숫자로 계산했어요.</p>
      <Verdict label="보낸 사람 기준 결론" decisive="돈은 닿는데 은행 확인이 남았어요. 대출이 다 나오면 지금 사기, 덜 나오면 저축 후 사기예요." />
      <h3 className="section-title">담은 집 3곳</h3>
      <Homes />
      <p className="section-note">가격은 최근 실거래 기준이에요. 지금 매물이 있다는 뜻은 아니에요.</p>
      <div className="next-step-card">
        <button type="button" className="btn primary conclusion-primary">내 숫자로도 계산해 보기</button>
        <p className="primary-hint">로그인 없이 바로 시작해요.</p>
      </div>
    </main>
  );
}

const s = new URLSearchParams(location.search).get("s") ?? "1";
createRoot(document.getElementById("root")!).render(
  s === "3" ? (<div className="app"><Topbar actions={false} /><Received /></div>) : (
    <div className="app"><Topbar /><Tabbar /><Home />{s === "2" && <SendSheet />}</div>
  ),
);
