import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { isOpsHash, isTogetherHash } from "./route";
import { OpsPanel } from "./opsPanel";
import { TogetherPage } from "./together";
import { ErrorBoundary } from "./ui";
import "./brand.css";
import "./styles.css";
import "./desktop.css";

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("root element not found");

/** 둘이 같이 보기로 받은 링크면 앱 대신 읽기 전용 화면을 띄운다. */
function Root() {
  const receivedHash = () =>
    isTogetherHash(window.location.hash) ? window.location.hash : null;
  const [received, setReceived] = useState(receivedHash);
  const [ops, setOps] = useState(() => isOpsHash(window.location.hash));
  useEffect(() => {
    const onHash = () => {
      setReceived(receivedHash());
      setOps(isOpsHash(window.location.hash));
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  // 운영자 확인 화면은 앱 탭·첫 진입 게이트 없이 따로 연다.
  if (ops) {
    return (
      <main className="main ops-main">
        <OpsPanel />
      </main>
    );
  }
  if (received === null) return <App />;
  return (
    <TogetherPage
      key={received}
      hash={received}
      onStart={() => {
        window.location.hash = "#/home";
      }}
    />
  );
}

createRoot(rootEl).render(
  <StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </StrictMode>,
);

// PWA 서비스워커: 프로덕션에서만 등록. 새 버전이 준비되면 새로고침 배너를 띄우고,
// 사용자가 누를 때만 교체한다(사용 중 화면이 갑자기 바뀌지 않게).
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => {
        reg.addEventListener("updatefound", () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener("statechange", () => {
            if (worker.state !== "installed" || !navigator.serviceWorker.controller) return;
            const bar = document.createElement("div");
            bar.setAttribute("role", "status");
            bar.style.cssText =
              "position:fixed;left:16px;right:16px;bottom:calc(84px + env(safe-area-inset-bottom));z-index:2000;display:flex;align-items:center;gap:10px;padding:12px 14px;border-radius:14px;background:var(--surface,#201d16);color:var(--ink,#f3ecdd);border:1px solid var(--line,rgb(255 255 255/.09));font-size:14px;font-weight:600;box-shadow:0 8px 28px rgb(0 0 0/.35)";
            const text = document.createElement("span");
            text.textContent = "새 버전이 있습니다.";
            text.style.flex = "1";
            const btn = document.createElement("button");
            btn.type = "button";
            btn.textContent = "새로고침";
            btn.style.cssText =
              "min-height:44px;padding:0 16px;border-radius:999px;border:none;background:var(--primary-bg,#14532d);color:var(--primary-ink,#fdfaf3);font-weight:700";
            btn.onclick = () => {
              navigator.serviceWorker.addEventListener(
                "controllerchange",
                () => window.location.reload(),
                { once: true },
              );
              worker.postMessage("SKIP_WAITING");
            };
            bar.append(text, btn);
            document.body.appendChild(bar);
          });
        });
      })
      .catch(() => {
        // 서비스워커 실패는 앱 사용을 막지 않는다.
      });
  });
}
