import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./design/base.css";
import "./design/components.css";
import "./design/motion.css";
import "./design/design-page.css";
import "./app/app.css";
import { App } from "./app/App";
import { go } from "./app/route";
import { DesignPage } from "./design/DesignPage";

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/sw.js").catch(() => {}); // no notifications then; the app still works
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data?.type === "go") go(e.data.path); // a tapped notification
  });
}

// /design shows every component on its own, for checking the look.
createRoot(document.getElementById("root")!).render(
  <StrictMode>{location.pathname === "/design" ? <DesignPage /> : <App />}</StrictMode>,
);
