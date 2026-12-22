import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./design/base.css";
import "./design/components.css";
import "./design/motion.css";
import "./design/design-page.css";
import { DesignPage } from "./design/DesignPage";

// Phase 1: the app is the design page. The real screens replace it in phase 2.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <DesignPage />
  </StrictMode>,
);
