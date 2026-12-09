import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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
import enMessages from "@/messages/en.json";
import zhCNMessages from "@/messages/zh-CN.json";

const MESSAGES_BY_LOCALE: Record<AppLocale, AbstractIntlMessages> = {
  "zh-CN": zhCNMessages as AbstractIntlMessages,
  en: enMessages as AbstractIntlMessages,
};

const DEFAULT_TIME_ZONE = "Asia/Shanghai";

function readCookieLocale(): AppLocale {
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
  const [locale, setLocaleState] = useState<AppLocale>(
    () => initialLocale ?? readCookieLocale(),
  );

  const setLocale = useCallback((next: AppLocale) => {
    setLocaleState(next);
  }, []);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const contextValue = useMemo(
    () => ({ locale, setLocale }),
    [locale, setLocale],
  );

  const messages =
    initialMessages && locale === initialLocale
      ? initialMessages
      : MESSAGES_BY_LOCALE[locale];

  return (
    <LocaleContext.Provider value={contextValue}>
      <IntlProvider locale={locale} messages={messages} timeZone={timeZone}>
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
