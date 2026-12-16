"use client";

import { useTranslations } from "use-intl";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";
import type { QueryTarget } from "@/types/query-target";
import type { PageInfo } from "@/types/resource";

type DisclosureTargetSelectorProps = {
  readonly targetList: readonly QueryTarget[];
  readonly readyCount?: number;
  readonly readyOnly?: boolean;
  readonly onToggleReadyOnly?: () => void;
  readonly selectedTarget: QueryTarget | undefined;
  readonly targetSearch: string;
  readonly targetPageInfo: PageInfo;
  readonly targetsLoading: boolean;
  readonly targetLoadError: string | null;
  readonly onSearchChange: (value: string) => void;
  readonly onSelectTarget: (targetId: number) => void;
  readonly onLoadPage: (page: number) => void;
};

export function DisclosureTargetSelector({
  targetList,
  readyCount = 0,
  readyOnly = false,
  onToggleReadyOnly,
  selectedTarget,
  targetSearch,
  targetPageInfo,
  targetsLoading,
  targetLoadError,
  onSearchChange,
  onSelectTarget,
  onLoadPage,
}: DisclosureTargetSelectorProps) {
  const t = useTranslations("queryDisclosureSettings");
  const tCommon = useTranslations("common");

  return (
    <div className="flex flex-wrap items-start gap-3">
      <label
        htmlFor="disclosure-target-select"
        className="pt-1.5 text-sm font-medium text-foreground"
      >
        {t("targetLabel")}
      </label>
      <div className="w-[340px] max-w-full space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground">
            {t("readyTargetSummary", { count: readyCount })}
          </span>
          {onToggleReadyOnly ? (
            <button
              type="button"
              role="switch"
              aria-checked={readyOnly}
              data-testid="disclosure-ready-only-toggle"
              onClick={onToggleReadyOnly}
              className={cn(
                "rounded-md border px-2 py-0.5 text-xs font-medium transition-colors",
                readyOnly
                  ? "border-emerald-600/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              {t("readyOnlyToggle")}
            </button>
          ) : null}
        </div>
        <Command shouldFilter={false} className="rounded-lg border border-input">
          <CommandInput
            id="disclosure-target-select"
            aria-label={t("targetLabel")}
            value={targetSearch}
            onValueChange={onSearchChange}
            placeholder={selectedTarget?.displayName ?? t("targetSelectPlaceholder")}
            className="h-8 w-full bg-transparent px-2.5 text-sm outline-none placeholder:text-muted-foreground"
          />
          <CommandList className="max-h-48 overflow-y-auto p-1">
            {targetList.length === 0 ? (
              <p className="py-2 text-center text-sm text-muted-foreground">
                {tCommon("noResults")}
              </p>
            ) : (
              targetList.map((target) => {
                const isReady = target.readiness === "ready";
                const isSelected = selectedTarget?.resourceId === target.resourceId;
                const readinessHint = isReady
                  ? t("targetReadyHint")
                  : t("targetNotReadyHint");
                return (
                  <CommandItem
                    key={target.resourceId}
                    value={target.displayName}
                    aria-describedby={
                      isReady
                        ? "disclosure-target-ready-hint"
                        : "disclosure-target-not-ready-hint"
                    }
                    forceMount
                    onSelect={() => onSelectTarget(target.resourceId)}
                    className={cn(
                      "flex cursor-default items-center justify-between gap-2 rounded px-2 py-1.5 text-sm data-[selected=true]:bg-muted",
                      isSelected && "bg-primary/10 font-medium text-foreground",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden="true"
                        title={readinessHint}
                        className={cn(
                          "size-2 shrink-0 rounded-full",
                          isReady ? "bg-emerald-500" : "bg-muted-foreground/40",
                        )}
                      />
                      <span className="truncate">{target.displayName}</span>
                    </span>
                    <span
                      aria-hidden="true"
                      className="shrink-0 font-mono text-[10px] uppercase text-muted-foreground"
                    >
                      {target.connectionContext.engine}
                    </span>
                  </CommandItem>
                );
              })
            )}
          </CommandList>
        </Command>
        <span id="disclosure-target-ready-hint" className="sr-only">
          {t("targetReadyHint")}
        </span>
        <span id="disclosure-target-not-ready-hint" className="sr-only">
          {t("targetNotReadyHint")}
        </span>
        {targetLoadError && (
          <div
            role="alert"
            className="ch-arrival flex items-center justify-between gap-2 text-xs text-destructive"
          >
            <span>{targetLoadError}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onLoadPage(targetPageInfo.page)}
            >
              {tCommon("actions.tryAgain")}
            </Button>
          </div>
        )}
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="tabular-nums">
            {t("targetPage", {
              page: targetPageInfo.page,
              totalPages: targetPageInfo.totalPages,
              totalItems: targetPageInfo.totalItems,
            })}
          </span>
          <div className="flex gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={targetsLoading || !targetPageInfo.hasPreviousPage}
              onClick={() => onLoadPage(targetPageInfo.page - 1)}
            >
              {t("previousTargets")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={targetsLoading || !targetPageInfo.hasNextPage}
              onClick={() => onLoadPage(targetPageInfo.page + 1)}
            >
              {t("nextTargets")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
