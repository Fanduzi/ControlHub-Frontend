"use client";

import { useTranslations } from "use-intl";

import { Button } from "@/components/ui/button";

type ExplorerSearchHeaderProps = {
  readonly databaseDraftQuery: string;
  readonly isPostgres: boolean;
  readonly includeSystem: boolean;
  readonly isLoading: boolean;
  readonly onSearchDatabases: (draftQuery: string) => void;
  readonly onClearDatabaseSearch: () => void;
  readonly onRefreshSchema: () => void;
  readonly onToggleIncludeSystem: (includeSystem: boolean) => void;
};

export function ExplorerSearchHeader({
  databaseDraftQuery,
  isPostgres,
  includeSystem,
  isLoading,
  onSearchDatabases,
  onClearDatabaseSearch,
  onRefreshSchema,
  onToggleIncludeSystem,
}: ExplorerSearchHeaderProps) {
  const t = useTranslations("queryWorkbench");

  return (
    <div className="space-y-2 pb-3">
      <label htmlFor="schema-database-search" className="text-xs font-medium">
        {t("schema.searchDatabasesLabel")}
      </label>
      <div className="flex gap-2">
        <input
          id="schema-database-search"
          name="database-search"
          value={databaseDraftQuery}
          placeholder={t("schema.searchDatabasesPlaceholder")}
          className="min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onChange={(event) => onSearchDatabases(event.target.value)}
        />
        {databaseDraftQuery ? (
          <Button type="button" variant="ghost" size="sm" onClick={onClearDatabaseSearch}>
            {t("schema.clearDatabaseSearch")}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isLoading}
          onClick={onRefreshSchema}
        >
          {t("schema.refresh")}
        </Button>
      </div>
      {isPostgres ? null : (
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={includeSystem}
            onChange={(event) => onToggleIncludeSystem(event.target.checked)}
          />
          {t("schema.includeSystemDatabases")}
        </label>
      )}
    </div>
  );
}
