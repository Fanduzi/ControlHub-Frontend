"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "use-intl";
import { BarChart3 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  computeColumnProfile,
  formatProfileNumber,
  formatProfilePercent,
} from "@/lib/query-result-column-profile";
import { isColumnCopyable } from "@/lib/query-result-range";
import type { QueryResultCellValue, QueryResultColumn } from "@/types/query-execution";

export type ColumnProfilePopoverProps = {
  column: QueryResultColumn | null;
  columnIndex: number | null;
  rows: readonly (readonly QueryResultCellValue[])[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

/**
 * Instant client-side column statistics popover over already-delivered result
 * page rows. Never triggers network requests and never modifies or unmasks
 * protected cells.
 */
export function ColumnProfilePopover({
  column,
  columnIndex,
  rows,
  open: controlledOpen,
  onOpenChange,
}: ColumnProfilePopoverProps) {
  const t = useTranslations("queryWorkbench.result");
  const locale = useLocale();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);

  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : uncontrolledOpen;

  function handleOpenChange(next: boolean) {
    if (!isControlled) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);
  }

  const profile = useMemo(
    () => (isOpen && column !== null && columnIndex !== null ? computeColumnProfile(rows, columnIndex) : null),
    [isOpen, column, columnIndex, rows],
  );

  if (column === null || columnIndex === null) {
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled
        data-testid="column-profile-trigger"
      >
        <BarChart3 className="size-3.5" aria-hidden />
        {t("columnProfile")}
      </Button>
    );
  }

  const protectedColumn = !isColumnCopyable(column);

  return (
    <Popover open={isOpen} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="column-profile-trigger"
            aria-label={t("columnProfileFor", { name: column.name })}
          />
        }
      >
        <BarChart3 className="size-3.5" aria-hidden />
        {t("columnProfile")}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        data-testid="column-profile-popover"
        className="w-80 max-w-[calc(100vw-2rem)] space-y-3 p-3 text-xs"
      >
        <PopoverHeader className="gap-1">
          <PopoverTitle className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-mono font-semibold" title={column.name}>
              {column.name}
            </span>
            {column.databaseType ? (
              <Badge variant="outline" className="shrink-0 px-1.5 py-0 font-mono text-[10px]">
                {column.databaseType}
              </Badge>
            ) : null}
          </PopoverTitle>
          <PopoverDescription className="text-[11px] tabular-nums">
            {t("columnProfileScope", { count: profile?.totalRows ?? rows.length })}
          </PopoverDescription>
          {protectedColumn ? (
            <p
              data-testid="column-profile-protected-note"
              className="text-[11px] text-amber-700 dark:text-amber-300"
            >
              {t("columnProfileProtectedNote")}
            </p>
          ) : null}
        </PopoverHeader>

        {profile === null || profile.totalRows === 0 ? (
          <p className="text-muted-foreground">{t("columnProfileEmpty")}</p>
        ) : (
          <>
            <dl className="grid grid-cols-3 gap-2 rounded-md border border-border bg-muted/25 p-2 tabular-nums">
              <div data-testid="column-profile-non-null">
                <dt className="text-[10px] text-muted-foreground">{t("columnProfileNonNull")}</dt>
                <dd className="font-mono font-semibold text-foreground">{profile.nonNullCount}</dd>
              </div>
              <div data-testid="column-profile-null">
                <dt className="text-[10px] text-muted-foreground">{t("columnProfileNull")}</dt>
                <dd className="font-mono font-semibold text-foreground">
                  {profile.nullCount}{" "}
                  <span className="font-normal text-muted-foreground">
                    ({formatProfilePercent(profile.nullPercent, locale)})
                  </span>
                </dd>
              </div>
              <div data-testid="column-profile-distinct">
                <dt className="text-[10px] text-muted-foreground">{t("columnProfileDistinct")}</dt>
                <dd className="font-mono font-semibold text-foreground">{profile.distinctCount}</dd>
              </div>
            </dl>

            {profile.numericStats !== null ? (
              <div data-testid="column-profile-numeric" className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-medium text-foreground">
                  <span>{t("columnProfileNumeric")}</span>
                  {profile.numericStats.count !== profile.nonNullCount ? (
                    <span className="tabular-nums text-muted-foreground">
                      {t("columnProfileNumericCount")}: {profile.numericStats.count}
                    </span>
                  ) : null}
                </div>
                <dl className="grid grid-cols-2 gap-2 rounded-md border border-border bg-muted/20 p-2 tabular-nums">
                  <div data-testid="column-profile-min">
                    <dt className="text-[10px] text-muted-foreground">{t("columnProfileMin")}</dt>
                    <dd className="truncate font-mono font-medium text-foreground">
                      {formatProfileNumber(profile.numericStats.min, locale)}
                    </dd>
                  </div>
                  <div data-testid="column-profile-max">
                    <dt className="text-[10px] text-muted-foreground">{t("columnProfileMax")}</dt>
                    <dd className="truncate font-mono font-medium text-foreground">
                      {formatProfileNumber(profile.numericStats.max, locale)}
                    </dd>
                  </div>
                  <div data-testid="column-profile-avg">
                    <dt className="text-[10px] text-muted-foreground">{t("columnProfileAvg")}</dt>
                    <dd className="truncate font-mono font-medium text-foreground">
                      {formatProfileNumber(profile.numericStats.avg, locale)}
                    </dd>
                  </div>
                  <div data-testid="column-profile-sum">
                    <dt className="text-[10px] text-muted-foreground">{t("columnProfileSum")}</dt>
                    <dd className="truncate font-mono font-medium text-foreground">
                      {formatProfileNumber(profile.numericStats.sum, locale)}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : null}

            <div data-testid="column-profile-top-values" className="space-y-1.5">
              <p className="text-[11px] font-medium text-foreground">{t("columnProfileTopValues")}</p>
              {profile.nonNullCount === 0 ? (
                <p className="text-muted-foreground">{t("columnProfileAllNull")}</p>
              ) : (
                <ul className="space-y-1.5">
                  {profile.topValues.map((item) => {
                    const label = item.value === "" ? t("columnProfileEmptyString") : item.value;
                    const barWidth = `${Math.min(100, Math.max(2, item.percent))}%`;
                    return (
                      <li
                        key={item.value}
                        data-testid="column-profile-top-value-item"
                        className="space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2 tabular-nums">
                          <span
                            className={
                              item.value === ""
                                ? "truncate italic text-muted-foreground"
                                : "truncate font-mono text-foreground"
                            }
                            title={item.value}
                          >
                            {label}
                          </span>
                          <span className="shrink-0 text-[11px] text-muted-foreground">
                            {item.count} ({formatProfilePercent(item.percent, locale)})
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            data-testid="column-profile-top-bar"
                            className="h-full rounded-full bg-primary/70"
                            style={{ width: barWidth }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
