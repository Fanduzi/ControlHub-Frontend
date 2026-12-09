import { useState, type ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { AbstractIntlMessages } from "use-intl";

import { AccentProvider } from "@/components/providers/accent-provider";
import { LocaleProvider } from "@/components/providers/locale-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import type { AppLocale } from "@/i18n/locales";
import { createAppQueryClient } from "@/lib/query-client";

type AppProvidersProps = {
  children: ReactNode;
  locale?: AppLocale;
  messages?: AbstractIntlMessages;
  timeZone?: string;
};

export function AppProviders({
  children,
  locale,
  messages,
  timeZone,
}: AppProvidersProps) {
  const [queryClient] = useState(createAppQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      <LocaleProvider
        initialLocale={locale}
        initialMessages={messages}
        timeZone={timeZone}
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
          storageKey="controlhub.theme"
        >
          <AccentProvider>
            {/* EnvironmentProvider and TooltipProvider live in ConsoleLayout
                only so /login stays minimal and avoids authenticated probes or
                base-ui popup runtime on the entry chunk. */}
            {children}
          </AccentProvider>
        </ThemeProvider>
      </LocaleProvider>
    </QueryClientProvider>
  );
}
