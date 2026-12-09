import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { IntlProvider, type AbstractIntlMessages } from "use-intl";

import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE_NAME,
  isAppLocale,
  type AppLocale,
} from "@/i18n/locales";

const DEFAULT_TIME_ZONE = "Asia/Shanghai";

const messageCache = new Map<AppLocale, AbstractIntlMessages>();

export async function loadLocaleMessages(
  locale: AppLocale,
): Promise<AbstractIntlMessages> {
  const cached = messageCache.get(locale);
  if (cached) return cached;
  const mod =
    locale === "en"
      ? await import("@/messages/en.json")
      : await import("@/messages/zh-CN.json");
  const loaded = mod.default as AbstractIntlMessages;
  messageCache.set(locale, loaded);
  return loaded;
}

export function readCookieLocale(): AppLocale {
  if (typeof document === "undefined") return DEFAULT_LOCALE;
  const match = document.cookie.match(
    new RegExp(`(?:^|;\\s*)${LOCALE_COOKIE_NAME.replace(".", "\\.")}=([^;]+)`),
  );
  const raw = match?.[1];
  return raw && isAppLocale(raw) ? raw : DEFAULT_LOCALE;
}

type LocaleContextValue = {
  locale: AppLocale;
  setLocale: (next: AppLocale) => void;
};

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({
  initialLocale,
  initialMessages,
  timeZone = DEFAULT_TIME_ZONE,
  children,
}: {
  initialLocale?: AppLocale;
  initialMessages?: AbstractIntlMessages;
  timeZone?: string;
  children: ReactNode;
}) {
  const resolvedInitialLocale = initialLocale ?? readCookieLocale();
  if (initialMessages) {
    messageCache.set(resolvedInitialLocale, initialMessages);
  }

  const [state, setState] = useState<{
    locale: AppLocale;
    messages: AbstractIntlMessages;
  }>(() => ({
    locale: resolvedInitialLocale,
    messages:
      initialMessages ??
      messageCache.get(resolvedInitialLocale) ??
      ({} as AbstractIntlMessages),
  }));
  const requestSeqRef = useRef(0);

  const setLocale = useCallback((next: AppLocale) => {
    const cached = messageCache.get(next);
    if (cached) {
      requestSeqRef.current += 1;
      setState({ locale: next, messages: cached });
      return;
    }
    const seq = ++requestSeqRef.current;
    void loadLocaleMessages(next).then((loaded) => {
      if (requestSeqRef.current === seq) {
        setState({ locale: next, messages: loaded });
      }
    });
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = state.locale;
    }
  }, [state.locale]);

  useEffect(() => {
    if (Object.keys(state.messages).length > 0) return;
    let cancelled = false;
    void loadLocaleMessages(state.locale).then((loaded) => {
      if (!cancelled) {
        setState((prev) =>
          prev.locale === state.locale ? { ...prev, messages: loaded } : prev,
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [state.locale, state.messages]);

  const contextValue = useMemo(
    () => ({ locale: state.locale, setLocale }),
    [state.locale, setLocale],
  );

  return (
    <LocaleContext.Provider value={contextValue}>
      <IntlProvider
        locale={state.locale}
        messages={state.messages}
        timeZone={timeZone}
      >
        {children}
      </IntlProvider>
    </LocaleContext.Provider>
  );
}

export function useAppLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  return (
    ctx ?? {
      locale: DEFAULT_LOCALE,
      setLocale: () => {},
    }
  );
}
