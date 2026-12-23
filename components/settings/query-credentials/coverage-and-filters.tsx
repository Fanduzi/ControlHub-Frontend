"use client";

import { useState } from "react";
import { useTranslations } from "use-intl";
import { Filter, Layers, Loader2, Search, Trash2 } from "lucide-react";

import type { QueryTarget } from "@/types/query-target";
import type { PageInfo } from "@/types/resource";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { credentialRuntimeStatusLabel } from "@/lib/query-target-display";
import { cn } from "@/lib/utils";
import type {
  CoverageCounts,
  CredentialFilterState,
  GroupingMode,
  TargetOperationResult,
} from "@/lib/query-credential-operations";
import { ALL_FILTER_VALUE } from "@/lib/query-credential-operations";
import {
  BulkApplyDialog,
  BulkRemoveDialog,
  OperationResultsPanel,
} from "./bulk-dialogs";
import {
  CREDENTIAL_PAGE_SIZES,
  type CredentialPageSize,
} from "./helpers";

// ---------------------------------------------------------------------------
// Coverage Summary Cards
// ---------------------------------------------------------------------------

export function CoverageSummaryCards({
  coverage,
  loading,
  onFilterByStatus,
}: {
  coverage: CoverageCounts;
  loading: boolean;
  onFilterByStatus: (status: string) => void;
}) {
  const t = useTranslations("queryCredentialSettings");

  const needsAttentionCount =
    coverage.missingMetadata +
    coverage.secretMissing +
    coverage.bindingMismatch +
    coverage.invalidRef +
    coverage.policyBlocked +
    coverage.disabled;

  const cards: { key: string; label: string; tone: string; count: number; filterValue: string }[] = [
    { key: "total", label: t("coverage.total"), tone: "text-foreground", count: coverage.total, filterValue: "" },
    { key: "ready", label: t("coverage.ready"), tone: "text-emerald-600 dark:text-emerald-400", count: coverage.ready, filterValue: "secret_resolved" },
    { key: "needsAttention", label: t("coverage.needsAttention"), tone: "text-amber-600 dark:text-amber-400", count: needsAttentionCount, filterValue: "needs_attention" },
    ...(coverage.workbookManaged > 0
      ? [{
          key: "workbookManaged",
          label: t("coverage.workbookManaged"),
          tone: "text-sky-600 dark:text-sky-400",
          count: coverage.workbookManaged,
          filterValue: "workbook_managed",
        }]
      : []),
    { key: "unsupported", label: t("coverage.unsupported"), tone: coverage.unsupportedOrIncomplete > 0 ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground", count: coverage.unsupportedOrIncomplete, filterValue: "unsupported_target" },
  ];

  return (
    <div>
      <div className="mb-3 flex items-center gap-2">
        <h2 className="text-sm font-semibold text-foreground">
          {t("coverage.title")}
        </h2>
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
          {t("coverage.scope")}
        </span>
      </div>
      <div
        className={cn(
          "grid grid-cols-2 gap-3",
          cards.length === 5 ? "sm:grid-cols-5" : "sm:grid-cols-4",
        )}
      >
        {cards.map((card) => (
          <button
            key={card.key}
            type="button"
            onClick={() => onFilterByStatus(card.filterValue)}
            className="ch-interactive cursor-pointer rounded-lg border border-border bg-card p-3 text-center hover:bg-muted/50"
          >
            <p className="text-xs text-muted-foreground">{card.label}</p>
            <p className={cn("mt-1 flex h-7 items-center justify-center text-xl font-bold tabular-nums", card.tone)}>
              {loading && card.key !== "total" ? (
                <Loader2
                  className="mx-auto size-5 animate-spin"
                  aria-hidden
                />
              ) : (
                card.count
              )}
            </p>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Filter Controls
// ---------------------------------------------------------------------------

export function FilterControls({
  filters,
  onFiltersChange,
  groupingMode,
  onGroupingModeChange,
  environments,
  clusters,
  engines,
  runtimeStatuses,
  targetsLoading,
}: {
  filters: CredentialFilterState;
  onFiltersChange: (f: CredentialFilterState) => void;
  groupingMode: GroupingMode;
  onGroupingModeChange: (m: GroupingMode) => void;
  environments: string[];
  clusters: string[];
  engines: string[];
  runtimeStatuses: string[];
  targetsLoading: boolean;
}) {
  const t = useTranslations("queryCredentialSettings");
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  function updateFilter<K extends keyof CredentialFilterState>(
    key: K,
    value: CredentialFilterState[K],
  ) {
    onFiltersChange({ ...filters, [key]: value });
  }

  const needsAttentionStatuses = ["missing_metadata", "secret_missing", "binding_mismatch", "invalid_ref", "policy_blocked", "disabled"];
  const displayStatuses = [
    ...runtimeStatuses.filter((s) => !needsAttentionStatuses.includes(s)),
    "needs_attention",
  ];

  function getRuntimeStatusLabel(status: string): string {
    if (status === "needs_attention") {
      return t("coverage.needsAttention");
    }
    if (status === "workbook_managed") {
      return t("coverage.workbookManaged");
    }
    return credentialRuntimeStatusLabel(t, status);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {/* Search */}
        <div className="relative min-w-[200px] flex-1">
          <Search
            className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            type="search"
            value={filters.search}
            onChange={(e) => updateFilter("search", e.target.value)}
            placeholder={t("filters.search")}
            aria-label={t("filters.search")}
            className="h-9 pr-8 pl-8"
          />
          {targetsLoading && (
            <Loader2
              className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground"
              aria-hidden
            />
          )}
        </div>

        {/* Runtime status filter */}
        <Select
          value={filters.runtimeStatus || ALL_FILTER_VALUE}
          onValueChange={(v) => v !== null && updateFilter("runtimeStatus", v)}
        >
          <SelectTrigger className="h-9 w-[160px]">
            <span>
              {filters.runtimeStatus
                ? getRuntimeStatusLabel(filters.runtimeStatus)
                : t("filters.allStatuses")}
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_FILTER_VALUE}>
              {t("filters.allStatuses")}
            </SelectItem>
            {displayStatuses.map((s) => (
              <SelectItem key={s} value={s}>
                {getRuntimeStatusLabel(s)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Environment filter */}
        <Select
          value={filters.environment || ALL_FILTER_VALUE}
          onValueChange={(v) => v !== null && updateFilter("environment", v)}
        >
          <SelectTrigger className="h-9 w-[150px]">
            <span>
              {filters.environment || t("filters.allEnvironments")}
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_FILTER_VALUE}>
              {t("filters.allEnvironments")}
            </SelectItem>
            {environments.map((env) => (
              <SelectItem key={env} value={env}>
                {env}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* More filters button */}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setShowMoreFilters(!showMoreFilters)}
          className="h-9 gap-1.5"
        >
          <Filter className="size-3.5" aria-hidden />
          {showMoreFilters ? t("filters.hideFilters") : t("filters.moreFilters")}
        </Button>
      </div>

      {/* Additional filters (collapsed by default) */}
      {showMoreFilters && (
        <div className="flex flex-wrap items-center gap-2">
          {/* Engine filter */}
          <Select
            value={filters.engine || ALL_FILTER_VALUE}
            onValueChange={(v) => v !== null && updateFilter("engine", v)}
          >
            <SelectTrigger className="h-9 w-[130px]">
              <span>{filters.engine || t("filters.allEngines")}</span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_FILTER_VALUE}>
                {t("filters.allEngines")}
              </SelectItem>
              {engines.map((e) => (
                <SelectItem key={e} value={e}>
                  {e}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Cluster filter */}
          <Select
            value={filters.cluster || ALL_FILTER_VALUE}
            onValueChange={(v) => v !== null && updateFilter("cluster", v)}
          >
            <SelectTrigger className="h-9 w-[150px]">
              <span>{filters.cluster || t("filters.allClusters")}</span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_FILTER_VALUE}>
                {t("filters.allClusters")}
              </SelectItem>
              {clusters.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Configured state filter */}
          <Select
            value={filters.configuredState}
            onValueChange={(v) => v !== null && updateFilter("configuredState", v)}
          >
            <SelectTrigger className="h-9 w-[130px]">
              <span>
                {filters.configuredState === "all"
                  ? t("filters.all")
                  : filters.configuredState === "configured"
                    ? t("filters.configured")
                    : t("filters.unconfigured")}
              </span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("filters.all")}</SelectItem>
              <SelectItem value="configured">
                {t("filters.configured")}
              </SelectItem>
              <SelectItem value="unconfigured">
                {t("filters.unconfigured")}
              </SelectItem>
            </SelectContent>
          </Select>

          {/* Readiness filter */}
          <Select
            value={filters.readinessFilter}
            onValueChange={(v) => v !== null && updateFilter("readinessFilter", v)}
          >
            <SelectTrigger className="h-9 w-[120px]">
              <span>
                {filters.readinessFilter === "all"
                  ? t("filters.all")
                  : filters.readinessFilter === "ready"
                    ? t("filters.ready")
                    : t("filters.notReady")}
              </span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("filters.all")}</SelectItem>
              <SelectItem value="ready">{t("filters.ready")}</SelectItem>
              <SelectItem value="not_ready">
                {t("filters.notReady")}
              </SelectItem>
            </SelectContent>
          </Select>

          {/* Grouping mode */}
          <div className="flex items-center gap-1.5">
            <Layers className="size-4 text-muted-foreground" aria-hidden />
            <Select
              value={groupingMode}
              onValueChange={(v) => onGroupingModeChange(v as GroupingMode)}
            >
              <SelectTrigger className="h-9 w-[130px]">
                <span>
                  {groupingMode === "flat"
                    ? t("grouping.flat")
                    : groupingMode === "environment"
                      ? t("grouping.environment")
                      : t("grouping.cluster")}
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="flat">{t("grouping.flat")}</SelectItem>
                <SelectItem value="environment">
                  {t("grouping.environment")}
                </SelectItem>
                <SelectItem value="cluster">
                  {t("grouping.cluster")}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bulk Action Bar
// ---------------------------------------------------------------------------

export function BulkActionBar({
  selectedCount,
  selectedTargets,
  operationResults,
  onClearResults,
  onResultsAppended,
  onRefreshStatuses,
}: {
  selectedCount: number;
  selectedTargets: QueryTarget[];
  operationResults: TargetOperationResult[];
  onClearResults: () => void;
  onResultsAppended: (results: TargetOperationResult[]) => void;
  onRefreshStatuses: () => void;
}) {
  const t = useTranslations("queryCredentialSettings");
  const [showBulkApply, setShowBulkApply] = useState(false);
  const [showBulkRemove, setShowBulkRemove] = useState(false);

  if (selectedCount === 0 && operationResults.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3">
      {selectedCount > 0 && (
        <div className="ch-arrival flex flex-wrap items-center gap-2">
          <span className="text-sm tabular-nums text-muted-foreground">
            {t("operations.selectedCount", { count: selectedCount })}
          </span>
          <Button
            type="button"
            size="sm"
            onClick={() => setShowBulkApply(true)}
          >
            {t("bulkApply.button")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setShowBulkRemove(true)}
          >
            <Trash2 className="size-3.5" aria-hidden />
            {t("bulkRemove.button")}
          </Button>
        </div>
      )}

      {/* Operation results */}
      {operationResults.length > 0 && (
        <OperationResultsPanel
          results={operationResults}
          onClear={onClearResults}
        />
      )}

      {/* Bulk apply dialog */}
      {showBulkApply && (
        <BulkApplyDialog
          selectedTargets={selectedTargets}
          onClose={() => setShowBulkApply(false)}
          onResults={(results) => {
            onResultsAppended(results);
            onRefreshStatuses();
          }}
        />
      )}

      {/* Bulk remove dialog */}
      {showBulkRemove && (
        <BulkRemoveDialog
          selectedTargets={selectedTargets}
          onClose={() => setShowBulkRemove(false)}
          onResults={(results) => {
            onResultsAppended(results);
            onRefreshStatuses();
          }}
        />
      )}
    </div>
  );
}

export function PaginationControls({
  pageInfo,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: {
  pageInfo: PageInfo;
  pageSize: CredentialPageSize;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: string | null) => void;
}) {
  const t = useTranslations("queryCredentialSettings");
  const tPagination = useTranslations("pagination");
  const start =
    pageInfo.totalItems === 0 ? 0 : (pageInfo.page - 1) * pageInfo.pageSize + 1;
  const end = Math.min(pageInfo.page * pageInfo.pageSize, pageInfo.totalItems);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-sm tabular-nums text-muted-foreground">
          {t("operations.pagination.showing", {
            start,
            end,
            total: pageInfo.totalItems,
          })}
        </p>
        <p className="text-xs text-muted-foreground">
          {t("operations.pagination.scope")}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Button
          aria-label={tPagination("previous")}
          type="button"
          variant="outline"
          size="sm"
          disabled={!pageInfo.hasPreviousPage}
          onClick={() => onPageChange(pageInfo.page - 1)}
        >
          {tPagination("previous")}
        </Button>
        <Button
          aria-label={tPagination("next")}
          type="button"
          variant="outline"
          size="sm"
          disabled={!pageInfo.hasNextPage}
          onClick={() => onPageChange(pageInfo.page + 1)}
        >
          {tPagination("next")}
        </Button>
        <Select value={String(pageSize)} onValueChange={onPageSizeChange}>
          <SelectTrigger aria-label={t("operations.pagination.pageSize")} size="sm">
            <span>{t("operations.pagination.pageSizeValue", { pageSize })}</span>
          </SelectTrigger>
          <SelectContent>
            {CREDENTIAL_PAGE_SIZES.map((option) => (
              <SelectItem key={option} value={String(option)}>
                {t("operations.pagination.pageSizeValue", { pageSize: option })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
