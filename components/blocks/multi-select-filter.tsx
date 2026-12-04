"use client";

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, X } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

type MultiSelectFilterOption = {
  value: string;
  label: string;
};

type MultiSelectFilterProps = {
  label: string;
  clearLabel?: string;
  options: MultiSelectFilterOption[];
  selectedValues: string[];
  onValuesChange: (values: string[]) => void;
  className?: string;
  deferValuesChange?: boolean;
};

const FILTER_CHANGE_DELAY_MS = 50;

export function MultiSelectFilter({
  label,
  clearLabel,
  options,
  selectedValues,
  onValuesChange,
  className,
  deferValuesChange = false,
}: MultiSelectFilterProps) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);

  const handleToggle = useCallback(
    (value: string) => {
      const next = selectedValues.includes(value)
        ? selectedValues.filter((v) => v !== value)
        : [...selectedValues, value];
      setOpen(false);
      if (deferValuesChange) {
        window.setTimeout(() => onValuesChange(next), FILTER_CHANGE_DELAY_MS);
        return;
      }
      onValuesChange(next);
    },
    [selectedValues, onValuesChange, deferValuesChange],
  );

  const handleClearAll = useCallback(() => {
    setOpen(false);
    if (deferValuesChange) {
      window.setTimeout(() => onValuesChange([]), FILTER_CHANGE_DELAY_MS);
      return;
    }
    onValuesChange([]);
  }, [onValuesChange, deferValuesChange]);

  const triggerText =
    selectedValues.length === 0
      ? label
      : selectedValues.length === 1
        ? `${label}: ${options.find((o) => o.value === selectedValues[0])?.label ?? selectedValues[0]}`
        : `${label}: ${selectedValues.length}`;
  const selectedKey = selectedValues.join("\u0000");

  return (
    <div className="flex items-center gap-1">
      <DropdownMenu
        key={selectedKey}
        modal={false}
        open={open}
        onOpenChange={setOpen}
      >
        <DropdownMenuTrigger
          data-slot="multi-select-trigger"
          className={cn(
            "ch-interactive flex h-9 items-center justify-between gap-1 rounded-lg border border-border bg-background px-3 text-sm tabular-nums outline-none transition-colors duration-[var(--motion-tactile)] hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring/50",
            className,
          )}
          aria-label={label}
        >
          <span className="truncate">{triggerText}</span>
          <ChevronDown
            className={cn(
              "size-3.5 shrink-0 opacity-50 transition-[rotate] duration-[var(--motion-micro)] ease-[var(--ease-in-out-spatial)] motion-reduce:transition-none",
              open && "rotate-180",
            )}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-[180px]">
          {options.map((option) => (
            <DropdownMenuCheckboxItem
              key={option.value}
              checked={selectedValues.includes(option.value)}
              onCheckedChange={() => handleToggle(option.value)}
            >
              {option.label}
            </DropdownMenuCheckboxItem>
          ))}
          {selectedValues.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={handleClearAll}>
                {clearLabel ?? t("common.actions.clearAll")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {selectedValues.length > 0 && (
        <button
          type="button"
          onClick={handleClearAll}
          className="ch-interactive flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground transition-colors duration-[var(--motion-tactile)] hover:bg-muted/60 hover:text-foreground"
          aria-label={t("common.actions.clearAll")}
        >
          <X className="size-3" />
        </button>
      )}
    </div>
  );
}

/**
 * Read repeated URL parameter values for multi-select.
 * Returns an array of all values for the given key.
 */
export function readMultiSelectValues(
  searchParams: URLSearchParams,
  key: string,
): string[] {
  return searchParams.getAll(key).filter(Boolean);
}

/**
 * Build updated URL search params with multi-select values.
 * Removes all existing values for the key, then adds new ones.
 * Always resets page to 1.
 */
export function buildMultiSelectParams(
  searchParams: URLSearchParams,
  key: string,
  values: string[],
): URLSearchParams {
  const params = new URLSearchParams(searchParams.toString());
  params.delete(key);
  params.set("page", "1");
  for (const value of values) {
    params.append(key, value);
  }
  return params;
}
