"use client";

import { useState } from "react";
import { Check, Palette } from "lucide-react";
import { useTranslations } from "next-intl";

import { useAccent } from "@/components/providers/accent-provider";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { ACCENTS, type AccentName } from "@/lib/preferences";

const accentSwatchClassNames: Record<AccentName, string> = {
  blue: "bg-[oklch(0.53_0.12_241.34)]",
  purple: "bg-[oklch(0.58_0.17_300.43)]",
  emerald: "bg-[oklch(0.62_0.14_166.84)]",
  amber: "bg-[oklch(0.71_0.15_74.83)]",
};

type AccentSwitcherProps = {
  variant?: "menu" | "inline";
};

export function AccentSwitcher({
  variant = "menu",
}: AccentSwitcherProps = {}) {
  const t = useTranslations("controls.accent");
  const { accent, setAccent } = useAccent();
  const [open, setOpen] = useState(false);

  if (variant === "inline") {
    return (
      <div
        aria-label={t("label")}
        className="grid grid-cols-2 gap-2 sm:grid-cols-4"
        role="group"
      >
        {ACCENTS.map((option) => {
          const selected = option === accent;

          return (
            <Button
              key={option}
              variant="outline"
              className={cn(
                "ch-interactive h-10 justify-start gap-2 px-3",
                selected && "border-primary/40 bg-primary/10 text-foreground",
              )}
              onClick={() => setAccent(option)}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-2.5 rounded-full ring-1 ring-border/80 transition-colors duration-[var(--motion-micro)]",
                  accentSwatchClassNames[option],
                )}
              />
              <span>{t(`options.${option}`)}</span>
              <Check
                aria-hidden="true"
                className={cn(
                  "ml-auto size-4 text-primary transition-[opacity,scale] duration-[var(--motion-micro)] ease-[var(--ease-spring-micro)] motion-reduce:transition-opacity",
                  selected ? "scale-100 opacity-100" : "opacity-0 motion-safe:scale-75",
                )}
              />
            </Button>
          );
        })}
      </div>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={t("label")}
            aria-haspopup="menu"
            className="ch-interactive relative"
            title={t("label")}
          />
        }
      >
        <Palette className="size-3.5 text-muted-foreground" />
        <span
          aria-hidden="true"
          className={cn(
            "absolute right-1.5 bottom-1.5 size-2 rounded-full ring-1 ring-background transition-colors duration-[var(--motion-micro)]",
            accentSwatchClassNames[accent],
          )}
        />
      </PopoverTrigger>

      <PopoverContent align="end" sideOffset={6} className="w-44 gap-0 p-1">
        <div role="menu" aria-label={t("label")} className="flex flex-col">
          <p className="px-2 py-1 text-xs font-medium text-muted-foreground">
            {t("label")}
          </p>
          {ACCENTS.map((option) => {
            const selected = option === accent;

            return (
              <button
                key={option}
                aria-checked={selected}
                className="ch-interactive flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground"
                onClick={() => {
                  setAccent(option);
                  setOpen(false);
                }}
                role="menuitemradio"
                type="button"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2.5 rounded-full ring-1 ring-border/80 transition-colors duration-[var(--motion-micro)]",
                    accentSwatchClassNames[option],
                  )}
                />
                <span>{t(`options.${option}`)}</span>
                <Check
                  aria-hidden="true"
                  className={cn(
                    "ml-auto size-4 text-primary transition-[opacity,scale] duration-[var(--motion-micro)] ease-[var(--ease-spring-micro)] motion-reduce:transition-opacity",
                    selected ? "scale-100 opacity-100" : "opacity-0 motion-safe:scale-75",
                  )}
                />
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
