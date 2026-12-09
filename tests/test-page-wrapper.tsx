import { Component, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, type RenderResult } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { IntlProvider, type AbstractIntlMessages } from "use-intl";

import type { AppLocale } from "@/i18n/locales";
import { AppNavigationProvider } from "@/lib/router";
import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";

const MESSAGES: Record<AppLocale, AbstractIntlMessages> = {
  en: en as AbstractIntlMessages,
  "zh-CN": zhCN as AbstractIntlMessages,
};

class CaptureErrorBoundary extends Component<
  { onError?: (error: Error) => void; children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    this.props.onError?.(error);
  }

  render() {
    if (this.state.error) {
      return <div data-testid="captured-page-error">{this.state.error.message}</div>;
    }
    return this.props.children;
  }
}

export function renderWithPageProviders(
  element: ReactNode,
  options: {
    route?: string;
    path?: string;
    locale?: AppLocale;
    messages?: AbstractIntlMessages;
    onError?: (error: Error) => void;
  } = {},
): RenderResult & { queryClient: QueryClient } {
  const {
    route = "/",
    path,
    locale = "en",
    messages = MESSAGES[locale],
    onError,
  } = options;
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
    },
  });

  const body = path ? (
    <Routes>
      <Route path={path} element={element} />
    </Routes>
  ) : (
    element
  );

  const result = render(
    <QueryClientProvider client={queryClient}>
      <IntlProvider locale={locale} messages={messages} timeZone="Asia/Shanghai">
        <MemoryRouter initialEntries={[route]}>
          <AppNavigationProvider>
            {onError ? (
              <CaptureErrorBoundary onError={onError}>
                {body}
              </CaptureErrorBoundary>
            ) : (
              body
            )}
          </AppNavigationProvider>
        </MemoryRouter>
      </IntlProvider>
    </QueryClientProvider>,
  );

  return { ...result, queryClient };
}
