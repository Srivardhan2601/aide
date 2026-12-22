import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./design/base.css";
import "./design/components.css";
import "./design/motion.css";
import "./design/design-page.css";
import "./app/app.css";
import { App } from "./app/App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
