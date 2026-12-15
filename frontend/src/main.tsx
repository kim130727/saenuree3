import { lazy, StrictMode, Suspense } from "react";
import { hosted } from "./eapproval/api";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";

const Portal = lazy(() => import("./eapproval/Portal"));
const memberRoute = hosted && /^\/(approvals|accounts)(\/|$)/.test(location.pathname);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {memberRoute ? <Suspense fallback={<p>전자결재 불러오는 중…</p>}><Portal/></Suspense> : <App />}
  </StrictMode>
);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => {
      // Service Worker 등록 실패 시 일반 웹앱으로 정상 동작
    });
  });
}
