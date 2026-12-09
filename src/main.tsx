import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "@/app/globals.css";
import {
  loadLocaleMessages,
  readCookieLocale,
} from "@/components/providers/locale-provider";
import { App } from "@/src/App";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root mount element #root not found");
}

async function mount() {
  const initialLocale = readCookieLocale();
  const initialMessages = await loadLocaleMessages(initialLocale);
  createRoot(rootEl!).render(
    <StrictMode>
      <App initialLocale={initialLocale} initialMessages={initialMessages} />
    </StrictMode>,
  );
}

void mount();
