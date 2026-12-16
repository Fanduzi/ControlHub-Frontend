"use client";

import { useTransition } from "react";
import { useLocale, useTranslations } from "use-intl";

import { SlidingSegmentedControl } from "@/components/motion/sliding-segmented-control";
import { useAppLocale } from "@/components/providers/locale-provider";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/lib/router";
import {
  LOCALE_COOKIE_NAME,
  isAppLocale,
} from "@/i18n/locales";
import { cn } from "@/lib/utils";

const LOCALE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;
const localeOptions = [
  { value: "zh-CN", label: "中" },
  { value: "en", label: "EN" },
] as const;

function persistLocale(nextLocale: string) {
  document.cookie = `${LOCALE_COOKIE_NAME}=${nextLocale}; path=/; max-age=${LOCALE_MAX_AGE_SECONDS}; SameSite=Lax`;
}

export function LanguageSwitcher() {
  const t = useTranslations("controls.language");
  const locale = useLocale();
  const { setLocale } = useAppLocale();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const value = isAppLocale(locale) ? locale : "zh-CN";

  function handleLocaleChange(nextLocale: string) {
    if (!isAppLocale(nextLocale) || nextLocale === value) {
      return;
    }

    persistLocale(nextLocale);
    setLocale(nextLocale);
    startTransition(() => {
      router.refresh();
    });
  }

  return (
    <SlidingSegmentedControl
      activeKey={value}
      aria-label={t("label")}
      className={cn(
        "transition-opacity duration-[var(--motion-micro)]",
        isPending && "opacity-75",
      )}
      indicatorClassName="bg-primary ring-0 shadow-xs dark:bg-primary"
      role="group"
    >
      {localeOptions.map((option) => {
        const active = option.value === value;

        return (
          <Button
            key={option.value}
            data-segment-key={option.value}
            aria-label={option.label}
            aria-pressed={active}
            className={cn(
              "ch-interactive relative z-10 h-8 min-w-10 rounded-md border-transparent px-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.16em]",
              active
                ? "bg-transparent text-primary-foreground shadow-none hover:bg-transparent hover:text-primary-foreground"
                : "bg-transparent text-muted-foreground hover:bg-transparent hover:text-foreground",
            )}
            onClick={() => handleLocaleChange(option.value)}
            size="sm"
            variant="ghost"
          >
            {option.label}
          </Button>
        );
      })}
    </SlidingSegmentedControl>
  );
}
