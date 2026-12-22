import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./design/base.css";
import "./design/components.css";
import "./design/motion.css";
import "./design/design-page.css";
import "./app/app.css";
import { App } from "./app/App";

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/sw.js").catch(() => {}); // no notifications then; the app still works
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data?.type === "go") location.hash = `/${e.data.route}`; // a tapped notification
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
