import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { ChurchHome } from "./host/ChurchHome";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ChurchHome />
  </StrictMode>
);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => {
      // Service Worker 등록 실패 시 일반 웹앱으로 정상 동작
    });
  });
}
