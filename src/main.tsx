import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "@/app/globals.css";
import { App } from "@/src/App";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root mount element #root not found");
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
