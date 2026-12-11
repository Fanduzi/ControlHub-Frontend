"use client";

import { useTranslations } from "use-intl";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import type { QueryTarget } from "@/types/query-target";
import type { PageInfo } from "@/types/resource";

type DisclosureTargetSelectorProps = {
  readonly targetList: readonly QueryTarget[];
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
    <div className="flex items-center gap-3">
      <label
        htmlFor="disclosure-target-select"
        className="text-sm font-medium text-foreground"
      >
        {t("targetLabel")}
      </label>
      <div className="w-[280px] space-y-2">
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
              targetList.map((target) => (
                <CommandItem
                  key={target.resourceId}
                  value={target.displayName}
                  forceMount
                  onSelect={() => onSelectTarget(target.resourceId)}
                  className="cursor-default rounded px-2 py-1.5 text-sm data-[selected=true]:bg-muted"
                >
                  {target.displayName}
                </CommandItem>
              ))
            )}
          </CommandList>
        </Command>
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
