"use client";

import { useTranslations } from "use-intl";
import { ShieldCheck } from "lucide-react";

import { PersonalQueryHistory } from "@/components/query/personal-query-history";
import { QueryGovernancePanel } from "@/components/query/query-governance-panel";
import { QueryObjectQuickNavigator } from "@/components/query/query-object-quick-navigator";
import { RedisKeySearch } from "@/components/query/redis-key-search";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { SchemaCatalog } from "@/lib/schema-catalog";
import { cn } from "@/lib/utils";
import type { Worksheet } from "@/lib/worksheet-session";
import type { PersonalExecutionSummary } from "@/types/query-execution";
import type { ObjectSummary } from "@/types/query-schema";
import type { QueryTarget, QueryTargetConnection } from "@/types/query-target";
import type { WorksheetTab } from "./helpers";

export function WorksheetSectionHeader({
  worksheetTabs,
  displayedTab,
  activeSectionPanelId,
  aiExecutionId,
  activeTargetResourceId,
  isRedisTarget,
  canImportReview,
  onSelectTab,
  onImportReview,
}: {
  worksheetTabs: readonly { id: WorksheetTab; labelKey: string }[];
  displayedTab: WorksheetTab;
  activeSectionPanelId?: string | null;
  aiExecutionId?: string;
  activeTargetResourceId: number;
  isRedisTarget: boolean;
  canImportReview: (record: PersonalExecutionSummary) => boolean;
  onSelectTab: (tab: WorksheetTab) => void;
  onImportReview: (record: PersonalExecutionSummary) => void;
}) {
  const t = useTranslations("queryWorkbench");

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between border-b border-border bg-muted/30">
      <div role="tablist" aria-label={t("editor.sectionsTab")} className="flex min-w-0 flex-wrap">
        {worksheetTabs.map((tab, index) => {
          const active = tab.id === displayedTab;
          const panelId =
            activeSectionPanelId !== undefined
              ? activeSectionPanelId
              : `section-panel-${tab.id}`;
          return (
            <button
              key={tab.id}
              type="button"
              id={`section-tab-${tab.id}`}
              role="tab"
              aria-selected={active}
              aria-controls={active && panelId ? panelId : undefined}
              tabIndex={active ? 0 : -1}
              onKeyDown={(e) => {
                const tabs = worksheetTabs;
                const focusTab = (id: WorksheetTab) => {
                  onSelectTab(id);
                  document.getElementById(`section-tab-${id}`)?.focus();
                };
                if (e.key === "ArrowRight") {
                  e.preventDefault();
                  focusTab(tabs[(index + 1) % tabs.length]!.id);
                } else if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  focusTab(tabs[(index - 1 + tabs.length) % tabs.length]!.id);
                } else if (e.key === "Home") {
                  e.preventDefault();
                  focusTab(tabs[0]!.id);
                } else if (e.key === "End") {
                  e.preventDefault();
                  focusTab(tabs[tabs.length - 1]!.id);
                }
              }}
              onClick={() => onSelectTab(tab.id)}
              className={cn(
                "border-b-2 px-3 py-1.5 text-sm transition-colors",
                active
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t(tab.labelKey)}
            </button>
          );
        })}
      </div>
      <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2 pr-3">
        <PersonalQueryHistory
          key={aiExecutionId ?? "recent"}
          initialExecutionId={aiExecutionId}
          activeTargetId={activeTargetResourceId}
          canImport={canImportReview}
          onImport={onImportReview}
        />
        <div className="hidden min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground sm:flex">
          <Badge
            variant="outline"
            className="gap-1 border-emerald-600/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
          >
            <ShieldCheck className="size-3 shrink-0" aria-hidden="true" />
            {t("editor.readonlyBadge")}
          </Badge>
          {!isRedisTarget && (
            <>
              <span>{t("editor.timeout")}</span>
              <span>{t("editor.maxRows")}</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function TargetContextControls({
  worksheetTarget,
  activeTarget,
  activeWorksheet,
  schemaStore,
  isRedisTarget,
  mongoPagingEnabled,
  isPostgresTarget,
  pgConnections,
  activeConnection,
  resolvedSchema,
  activeSchemaListing,
  effectiveCompletionDatabase,
  onOpenRedisKey,
  onMongoPagingChange,
  onDatabaseSelect,
  onSchemaSelect,
  onInsertQuickObject,
  onOpenRetargetDialog,
  onChooseTarget,
}: {
  worksheetTarget: QueryTarget | null;
  activeTarget: QueryTarget;
  activeWorksheet: Worksheet;
  schemaStore: SchemaCatalog;
  isRedisTarget: boolean;
  mongoPagingEnabled: boolean;
  isPostgresTarget: boolean;
  pgConnections: readonly QueryTargetConnection[];
  activeConnection: QueryTargetConnection | null;
  resolvedSchema: string | null;
  activeSchemaListing: {
    readonly items: readonly string[];
    readonly status: string;
  };
  effectiveCompletionDatabase: string | null;
  onOpenRedisKey: (key: string, command?: string) => void;
  onMongoPagingChange: (enabled: boolean) => void;
  onDatabaseSelect: (database: string) => void;
  onSchemaSelect: (schema: string | null) => void;
  onInsertQuickObject: (object: Pick<ObjectSummary, "database" | "name" | "schema">) => void;
  onOpenRetargetDialog: () => void;
  onChooseTarget?: () => void;
}) {
  const t = useTranslations("queryWorkbench");

  if (!worksheetTarget) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center gap-2 border-b border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200"
      >
        <span>{t("workspace.targetUnavailable")}</span>
        {activeTarget.availableActions.run === true ? (
          <Button type="button" size="sm" variant="outline" onClick={onOpenRetargetDialog}>
            {t("workspace.retargetTo", { target: activeTarget.displayName })}
          </Button>
        ) : (
          <Button type="button" size="sm" variant="outline" onClick={onChooseTarget}>
            {t("workspace.chooseTarget")}
          </Button>
        )}
      </div>
    );
  }

  return (
    <>
      {!isRedisTarget && (
        <QueryObjectQuickNavigator
          catalog={schemaStore}
          targetId={activeWorksheet.targetResourceId}
          activeDatabase={activeWorksheet.activeDatabase}
          activeSchema={resolvedSchema}
          connections={isPostgresTarget ? pgConnections : undefined}
          onDatabaseSelect={onDatabaseSelect}
          onSchemaSelect={onSchemaSelect}
          onInsertObject={onInsertQuickObject}
        />
      )}
      <div className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border bg-muted/15 px-3 py-1">
        {isPostgresTarget ? (
          <div
            className="flex min-w-0 max-w-full flex-wrap items-center gap-2"
            data-testid="pg-context-bar"
          >
            <label className="flex min-w-0 max-w-full items-center gap-1.5 text-xs text-muted-foreground">
              <span className="shrink-0">{t("schema.connectionLabel")}</span>
              <select
                value={activeWorksheet.activeDatabase ?? ""}
                onChange={(event) => onDatabaseSelect(event.target.value)}
                aria-label={t("schema.connectionLabel")}
                data-testid="pg-connection-select"
                className="h-7 min-w-0 max-w-full truncate rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="" disabled>
                  {t("schema.connectionPlaceholder")}
                </option>
                {pgConnections.map((row) => (
                  <option key={row.database} value={row.database} disabled={row.enabled === false}>
                    {row.database}
                    {row.enabled === false ? ` (${t("schema.connectionDisabledBadge")})` : ""}
                  </option>
                ))}
              </select>
            </label>
            {activeWorksheet.activeDatabase ? (
              <label className="flex min-w-0 max-w-full items-center gap-1.5 text-xs text-muted-foreground">
                <span className="shrink-0">{t("schema.schemaLabel")}</span>
                <select
                  value={activeWorksheet.activeSchema ?? ""}
                  onChange={(event) =>
                    onSchemaSelect(event.target.value === "" ? null : event.target.value)
                  }
                  aria-label={t("schema.schemaLabel")}
                  data-testid="pg-schema-select"
                  disabled={activeSchemaListing.status === "loading"}
                  className="h-7 min-w-0 max-w-full truncate rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="">
                    {t("schema.schemaDefault", {
                      schema: activeConnection?.defaultSchema ?? "",
                    })}
                  </option>
                  {activeSchemaListing.items.map((schema) => (
                    <option key={schema} value={schema}>
                      {schema}
                    </option>
                  ))}
                  {activeWorksheet.activeSchema !== null &&
                  activeSchemaListing.status === "ready" &&
                  !activeSchemaListing.items.includes(activeWorksheet.activeSchema) ? (
                    <option value={activeWorksheet.activeSchema} disabled>
                      {t("schema.schemaMissingOption", { schema: activeWorksheet.activeSchema })}
                    </option>
                  ) : null}
                </select>
              </label>
            ) : null}
          </div>
        ) : effectiveCompletionDatabase ? (
          <div
            className="flex min-w-0 max-w-full flex-wrap items-center gap-2 text-xs text-muted-foreground"
            data-testid="mysql-context-bar"
          >
            <span
              className="min-w-0 max-w-full truncate font-medium text-foreground"
              title={t("schema.mysqlDatabase", { database: effectiveCompletionDatabase })}
            >
              {t("schema.mysqlDatabase", { database: effectiveCompletionDatabase })}
            </span>
            <span className="hidden xl:inline">{t("schema.mysqlDatabaseHint")}</span>
          </div>
        ) : null}
        <QueryGovernancePanel
          target={worksheetTarget}
          activeDatabase={activeConnection?.database ?? activeWorksheet.activeDatabase}
          inline
        />
      </div>
      {isRedisTarget && worksheetTarget.availableActions.redisKeySearch && (
        <div className="border-b border-border px-3 py-1.5">
          <RedisKeySearch
            key={`${activeWorksheet.id}/${activeWorksheet.targetResourceId}`}
            targetId={activeWorksheet.targetResourceId}
            onOpenKey={onOpenRedisKey}
          />
        </div>
      )}
      {worksheetTarget.availableActions.mongoPaging && (
        <label
          className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-xs text-muted-foreground"
          title={t("mongoPaging.hint")}
        >
          <input
            type="checkbox"
            checked={mongoPagingEnabled}
            onChange={(event) => onMongoPagingChange(event.target.checked)}
          />
          {t("mongoPaging.label")}
        </label>
      )}
    </>
  );
}
