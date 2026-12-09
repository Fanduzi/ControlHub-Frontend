"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslations } from "use-intl";
import { Loader2, Shield } from "lucide-react";

import type { QueryTarget } from "@/types/query-target";
import type { PageInfo } from "@/types/resource";
import type { QueryCredentialStatusResponse } from "@/types/query-credential";
import {
  getQueryCredential,
  getQueryCredentialsBatch,
} from "@/services/query-credentials";
import { getQueryTargets } from "@/services/query-targets";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLatchedValue } from "@/hooks/use-latched-value";
import { useAdminRole } from "@/lib/auth-role";
import type {
  CredentialFilterState,
  GroupingMode,
  TargetOperationResult,
} from "@/lib/query-credential-operations";
import {
  ALL_FILTER_VALUE,
  buildOperationRows,
  collectClusters,
  collectEnvironments,
  collectEngines,
  collectRuntimeStatuses,
  credentialRowKey,
  deriveCoverageCounts,
  EMPTY_CREDENTIAL_FILTERS,
  filterCredentialRows,
  groupOperationRows,
  isCompositeCredentialRow,
} from "@/lib/query-credential-operations";
import {
  BulkActionBar,
  CoverageSummaryCards,
  FilterControls,
  PaginationControls,
} from "./query-credentials/coverage-and-filters";
import { CredentialDetailPanel } from "./query-credentials/credential-detail-panel";
import {
  canOnboard,
  credentialFetchUnits,
  toCredentialPageSize,
  toCredentialPageSizeFromValue,
  type CredentialFetchUnit,
  type CredentialPageSize,
} from "./query-credentials/helpers";
import { ManagedVaultSecretsSection } from "./query-credentials/managed-vault-secrets";
import { OperationsTable } from "./query-credentials/operations-table";

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

type QueryCredentialSettingsProps = {
  targets: QueryTarget[];
  pageInfo: PageInfo;
};

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

/**
 * Admin-only credential operations surface (Phase 38B).
 *
 * Uses the shared `useAdminRole` hook which reads
 * `sessionStorage["controlhub.role"]` first, then falls back to decoding
 * the bearer token payload.  SSR and first client render are identical
 * (both produce the loading skeleton). Non-admin users see a "managed
 * by administrators" message.
 */
export function QueryCredentialSettings({
  targets,
  pageInfo,
}: QueryCredentialSettingsProps) {
  const t = useTranslations("queryCredentialSettings");
  const isAdmin = useAdminRole();

  // Credential status maps keyed by the composite row identity
  // (resourceId or resourceId@database for PostgreSQL connections).
  const [credentialMap, setCredentialMap] = useState<
    Map<string, QueryCredentialStatusResponse | null>
  >(new Map());
  const [errorMap, setErrorMap] = useState<Map<string, string>>(new Map());
  const [statusesLoading, setStatusesLoading] = useState(false);
  const [targetList, setTargetList] = useState<QueryTarget[]>(targets);
  const [targetPageInfo, setTargetPageInfo] = useState<PageInfo>(pageInfo);
  const [targetsLoading, setTargetsLoading] = useState(false);
  const [targetLoadError, setTargetLoadError] = useState<string | null>(null);

  // Selection
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

  // Filters and grouping
  const [filters, setFilters] = useState<CredentialFilterState>(
    EMPTY_CREDENTIAL_FILTERS,
  );
  const [groupingMode, setGroupingMode] = useState<GroupingMode>("flat");

  // Bulk operation results
  const [operationResults, setOperationResults] = useState<
    TargetOperationResult[]
  >([]);

  const [activeRowKey, setActiveRowKey] = useState<string | null>(null);
  const [dialogTarget, setDialogTarget] = useState<{
    resourceId: number;
    database: string;
  } | null>(null);
  const [latchedDialogTarget, clearLatchedDialogTarget] = useLatchedValue(
    dialogTarget,
    dialogTarget !== null,
  );
  const [page, setPage] = useState(pageInfo.page);
  const [pageSize, setPageSize] = useState<CredentialPageSize>(() =>
    toCredentialPageSize(pageInfo.pageSize),
  );
  const targetFetchGenerationRef = useRef(0);
  const targetFetchControllerRef = useRef<AbortController | null>(null);
  const statusFetchGenerationRef = useRef(0);
  const statusFetchControllerRef = useRef<AbortController | null>(null);
  const targetListIdsKeyRef = useRef("");
  const visibleTargetIdsKeyRef = useRef("");
  const trimmedSearch = filters.search.trim();
  const [debouncedSearch, setDebouncedSearch] = useState(trimmedSearch);
  const effectiveSearch = trimmedSearch === "" ? "" : debouncedSearch;
  const targetQueryKey = `${page}:${pageSize}:${effectiveSearch}:${filters.engine}`;
  const lastTargetQueryKeyRef = useRef(targetQueryKey);

  useEffect(() => {
    if (trimmedSearch === "") return;
    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmedSearch);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [trimmedSearch]);

  useEffect(() => () => {
    statusFetchControllerRef.current?.abort();
  }, []);

  // --- Fetch all credential statuses with bounded fan-out ---
  // Each fetch unit is one addressable connection row: (resourceId) for
  // legacy targets, (resourceId, database) per enumerated connection for
  // composite PostgreSQL targets. A composite target the backend does not
  // enumerate connections for is unaddressable — it is marked in place
  // instead of issuing a request that must 400 by contract.
  const fetchAllCredentialStatuses = useCallback(
    async (targetsForPage: QueryTarget[]) => {
      const generation = statusFetchGenerationRef.current + 1;
      statusFetchGenerationRef.current = generation;
      statusFetchControllerRef.current?.abort();
      const controller = new AbortController();
      statusFetchControllerRef.current = controller;
      const targetPageGeneration = targetFetchGenerationRef.current;
      const targetIdsKey = targetsForPage
        .map((target) => target.resourceId)
        .join(",");
      if (targetsForPage.length === 0) {
        setCredentialMap(new Map());
        setErrorMap(new Map());
        setStatusesLoading(false);
        return;
      }

      setStatusesLoading(true);
      const newMap = new Map<
        string,
        QueryCredentialStatusResponse | null
      >();
      const newErrors = new Map<string, string>();

      const fetchUnits: Extract<CredentialFetchUnit, { kind: "fetch" }>[] = [];
      for (const target of targetsForPage) {
        for (const unit of credentialFetchUnits(target)) {
          if (unit.kind === "unavailable") {
            newMap.set(unit.rowKey, null);
            newErrors.set(
              unit.rowKey,
              t("errors.connectionEnumerationUnavailable"),
            );
          } else {
            fetchUnits.push(unit);
          }
        }
      }

      const targetIds = [...new Set(fetchUnits.map((unit) => unit.resourceId))];
      if (targetIds.length > 0) {
        try {
          const response = await getQueryCredentialsBatch(targetIds, {
            signal: controller.signal,
          });
          if (
            controller.signal.aborted ||
            statusFetchGenerationRef.current !== generation ||
            targetFetchGenerationRef.current !== targetPageGeneration ||
            targetListIdsKeyRef.current !== targetIdsKey
          ) {
            return;
          }

          const byRowKey = new Map<string, QueryCredentialStatusResponse>();
          for (const item of response.items) {
            const key = credentialRowKey(
              item.resourceId,
              item.database ? item.database : undefined,
            );
            byRowKey.set(key, item);
          }

          for (const unit of fetchUnits) {
            const status = byRowKey.get(unit.rowKey);
            if (status) {
              newMap.set(unit.rowKey, status);
            } else {
              newMap.set(unit.rowKey, null);
              newErrors.set(unit.rowKey, t("errors.loadFailed"));
            }
          }
        } catch {
          if (
            controller.signal.aborted ||
            statusFetchGenerationRef.current !== generation ||
            targetFetchGenerationRef.current !== targetPageGeneration ||
            targetListIdsKeyRef.current !== targetIdsKey
          ) {
            return;
          }
          for (const unit of fetchUnits) {
            newMap.set(unit.rowKey, null);
            newErrors.set(unit.rowKey, t("errors.loadFailed"));
          }
        }
      }

      setCredentialMap(new Map(newMap));
      setErrorMap(new Map(newErrors));

      if (
        !controller.signal.aborted &&
        statusFetchGenerationRef.current === generation &&
        targetFetchGenerationRef.current === targetPageGeneration &&
        targetListIdsKeyRef.current === targetIdsKey
      ) {
        setStatusesLoading(false);
      }
    },
    [t],
  );

  // --- Build operation rows ---
  const operationRows = useMemo(
    () => buildOperationRows(targetList, credentialMap, errorMap),
    [targetList, credentialMap, errorMap],
  );

  // --- Coverage counts ---
  const coverage = useMemo(
    () => deriveCoverageCounts(operationRows),
    [operationRows],
  );

  // --- Filtered rows ---
  const filteredRows = useMemo(
    () => filterCredentialRows(operationRows, filters),
    [operationRows, filters],
  );

  // --- Grouped rows ---
  const groups = useMemo(
    () => groupOperationRows(filteredRows, groupingMode),
    [filteredRows, groupingMode],
  );

  const pagedGroups = groups;

  const visibleRows = useMemo(
    () => pagedGroups.flatMap((group) => group.rows),
    [pagedGroups],
  );

  const visibleTargetIdsKey = useMemo(
    () => visibleRows.map((row) => row.rowKey).join(","),
    [visibleRows],
  );
  useEffect(() => {
    visibleTargetIdsKeyRef.current = visibleTargetIdsKey;
  }, [visibleTargetIdsKey]);

  const targetListIdsKey = useMemo(
    () => targetList.map((target) => target.resourceId).join(","),
    [targetList],
  );
  useEffect(() => {
    targetListIdsKeyRef.current = targetListIdsKey;
  }, [targetListIdsKey]);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    queueMicrotask(() => {
      if (active) void fetchAllCredentialStatuses(targetList);
    });
    return () => {
      active = false;
    };
  }, [isAdmin, targetList, fetchAllCredentialStatuses]);

  useEffect(() => {
    if (!isAdmin) return;
    if (lastTargetQueryKeyRef.current === targetQueryKey) {
      return;
    }

    const previousQueryKey = lastTargetQueryKeyRef.current;
    lastTargetQueryKeyRef.current = targetQueryKey;
    let completed = false;
    const generation = targetFetchGenerationRef.current + 1;
    targetFetchGenerationRef.current = generation;
    targetFetchControllerRef.current?.abort();
    const controller = new AbortController();
    targetFetchControllerRef.current = controller;
    const trimmedQuery = effectiveSearch;

    const loadTargets = async () => {
      setTargetsLoading(true);
      setTargetLoadError(null);

      const response = await getQueryTargets(
        {
          page,
          pageSize,
          ...(trimmedQuery && { q: trimmedQuery }),
          ...(filters.engine !== "" &&
            filters.engine !== ALL_FILTER_VALUE && { engine: filters.engine }),
        },
        { signal: controller.signal },
      );

      if (
        targetFetchGenerationRef.current !== generation ||
        controller.signal.aborted
      ) {
        return;
      }
      completed = true;
      setTargetList(response.items);
      setTargetPageInfo(response.pageInfo);
      setSelectedIds(new Set());
      setActiveRowKey(null);
      setDialogTarget(null);
    };

    void loadTargets()
      .catch(() => {
        if (
          targetFetchGenerationRef.current !== generation ||
          controller.signal.aborted
        ) {
          return;
        }
        lastTargetQueryKeyRef.current = previousQueryKey;
        setTargetLoadError(t("errors.loadTargetsFailed"));
      })
      .finally(() => {
        if (targetFetchGenerationRef.current === generation) {
          setTargetsLoading(false);
        }
      });

    return () => {
      controller.abort();
      if (!completed) {
        lastTargetQueryKeyRef.current = previousQueryKey;
      }
    };
  }, [effectiveSearch, filters.engine, isAdmin, page, pageSize, t, targetQueryKey]);

  // --- Unique values for filter dropdowns ---
  const environments = useMemo(
    () => collectEnvironments(operationRows),
    [operationRows],
  );
  const clusters = useMemo(
    () => collectClusters(operationRows),
    [operationRows],
  );
  const engines = useMemo(
    () => collectEngines(operationRows),
    [operationRows],
  );
  const runtimeStatuses = useMemo(
    () => collectRuntimeStatuses(operationRows),
    [operationRows],
  );

  // --- Selection helpers ---
  const selectableRows = useMemo(
    () => visibleRows.filter((r) => r.selectable),
    [visibleRows],
  );

  const selectedCount = useMemo(
    () =>
      [...selectedIds].filter((id) =>
        selectableRows.some((r) => r.resourceId === id),
      ).length,
    [selectedIds, selectableRows],
  );

  const selectedOperationTargets = useMemo(
    () =>
      selectableRows
        .filter((row) => selectedIds.has(row.resourceId))
        .map((row) => ({
          resourceId: row.resourceId,
          displayName: row.displayName,
          resourceName: row.resourceName,
          connectionContext: {
            engine: row.engine,
            host: row.host,
            port: row.port,
            environment: row.environment,
            owner: "",
            clusterName: row.clusterName,
          },
        })) as QueryTarget[],
    [selectableRows, selectedIds],
  );

  function handleFilterByStatus(status: string) {
    if (status === "") {
      setFilters({ ...EMPTY_CREDENTIAL_FILTERS });
    } else if (status === "needs_attention") {
      setFilters({ ...EMPTY_CREDENTIAL_FILTERS, runtimeStatus: "needs_attention" });
    } else {
      setFilters({ ...EMPTY_CREDENTIAL_FILTERS, runtimeStatus: status });
    }
    setPage(1);
  }

  function handleFiltersChange(nextFilters: CredentialFilterState) {
    setFilters(nextFilters);
    setPage(1);
  }

  function handleGroupingModeChange(nextMode: GroupingMode) {
    setGroupingMode(nextMode);
    setPage(1);
  }

  function handlePageSizeChange(nextPageSize: string | null) {
    const nextSize = toCredentialPageSizeFromValue(nextPageSize);
    if (nextSize !== null) {
      setPageSize(nextSize);
      setPage(1);
    }
  }

  function toggleSelect(resourceId: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(resourceId)) {
        next.delete(resourceId);
      } else {
        next.add(resourceId);
      }
      return next;
    });
  }

  function clearResults() {
    setOperationResults([]);
  }

  // Retry reloads every addressable connection of the target — composite
  // targets settle per-connection results; an unenumerable composite target
  // keeps its unavailable marker.
  function retryFetchForTarget(resourceId: number) {
    const target = targetList.find((t) => t.resourceId === resourceId);
    if (!target) return;
    const targetPageGeneration = targetFetchGenerationRef.current;
    const targetIdsKey = visibleTargetIdsKeyRef.current;
    void (async () => {
      const units = credentialFetchUnits(target);
      const results = await Promise.all(
        units.map(async (unit) => {
          if (unit.kind === "unavailable") {
            return {
              rowKey: unit.rowKey,
              data: null,
              error: t("errors.connectionEnumerationUnavailable"),
            };
          }
          try {
            return {
              rowKey: unit.rowKey,
              data: await getQueryCredential(unit.resourceId, unit.database),
              error: null,
            };
          } catch {
            return { rowKey: unit.rowKey, data: null, error: t("errors.loadFailed") };
          }
        }),
      );
      if (
        targetFetchGenerationRef.current !== targetPageGeneration ||
        visibleTargetIdsKeyRef.current !== targetIdsKey ||
        !units.some((unit) => targetIdsKey.split(",").includes(unit.rowKey))
      ) {
        return;
      }
      setCredentialMap((prev) => {
        const next = new Map(prev);
        for (const result of results) next.set(result.rowKey, result.data);
        return next;
      });
      setErrorMap((prev) => {
        const next = new Map(prev);
        for (const result of results) {
          if (result.error) {
            next.set(result.rowKey, result.error);
          } else {
            next.delete(result.rowKey);
          }
        }
        return next;
      });
    })();
  }

  // --- Hydration-safe loading state ---
  if (isAdmin === null) {
    return (
      <div className="flex h-[400px] items-center justify-center rounded-xl border border-border bg-card">
        <Loader2
          className="size-5 animate-spin text-muted-foreground"
          aria-hidden
        />
      </div>
    );
  }

  // --- Non-admin: restricted view ---
  if (!isAdmin) {
    return (
      <div className="flex h-[400px] flex-col items-center justify-center gap-3 rounded-xl border border-border bg-card p-6 text-center">
        <Shield className="size-8 text-muted-foreground" aria-hidden />
        <p className="text-sm font-medium text-foreground">
          {t("workbench.credentialManagedByAdmin")}
        </p>
        <p className="text-xs text-muted-foreground">
          {t("workbench.contactAdmin")}
        </p>
      </div>
    );
  }

  const matchedDialogTarget =
    latchedDialogTarget !== null
      ? targetList.find((item) => item.resourceId === latchedDialogTarget.resourceId) ?? null
      : null;

  // --- Admin: full operations UI ---
  return (
    <div className="space-y-6">
      {/* Coverage summary cards */}
      <CoverageSummaryCards coverage={coverage} loading={statusesLoading} onFilterByStatus={handleFilterByStatus} />

      {/* Filter and grouping controls */}
      <FilterControls
        filters={filters}
        onFiltersChange={handleFiltersChange}
        groupingMode={groupingMode}
        onGroupingModeChange={handleGroupingModeChange}
        environments={environments}
        clusters={clusters}
        engines={engines}
        runtimeStatuses={runtimeStatuses}
        targetsLoading={targetsLoading}
      />

      {/* Bulk action bar */}
      <BulkActionBar
        selectedCount={selectedCount}
        selectedTargets={selectedOperationTargets}
        operationResults={operationResults}
        onClearResults={clearResults}
        onResultsAppended={(results) =>
          setOperationResults((prev) => [...prev, ...results])
        }
        onRefreshStatuses={() => void fetchAllCredentialStatuses(targetList)}
      />

      {/* Operations table + pagination */}
      <div className="space-y-4">
        {targetLoadError && (
          <p className="ch-arrival rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {targetLoadError}
          </p>
        )}
        <OperationsTable
          groups={pagedGroups}
          selectedIds={selectedIds}
          onToggleSelect={toggleSelect}
          activeRowKey={activeRowKey}
          onSelectTarget={(row) => {
            setActiveRowKey(row.rowKey);
            if (isCompositeCredentialRow(row) && row.database === "" && !canOnboard(row)) return;
            setDialogTarget({ resourceId: row.resourceId, database: row.database });
          }}
          onOpenDialog={(row) => {
            setActiveRowKey(row.rowKey);
            if (isCompositeCredentialRow(row) && row.database === "" && !canOnboard(row)) return;
            setDialogTarget({ resourceId: row.resourceId, database: row.database });
          }}
          onRetryFetch={retryFetchForTarget}
        />

        <PaginationControls
          pageInfo={targetPageInfo}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={handlePageSizeChange}
        />
      </div>

      <ManagedVaultSecretsSection
        onSecretsChanged={() => void fetchAllCredentialStatuses(targetList)}
      />

      <Dialog
        open={dialogTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDialogTarget(null);
          }
        }}
        onOpenChangeComplete={(open) => {
          if (!open) {
            clearLatchedDialogTarget();
          }
        }}
      >
        <DialogContent className="inset-0 max-h-none max-w-none translate-x-0 translate-y-0 overflow-y-auto overflow-x-hidden rounded-none p-4 sm:inset-auto sm:top-1/2 sm:left-1/2 sm:max-h-[85vh] sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl sm:p-4">
          <DialogHeader className="pr-8">
            <DialogTitle>
              {latchedDialogTarget !== null
                ? t("detail.title", {
                    name:
                      (targetList.find(
                        (t) => t.resourceId === latchedDialogTarget.resourceId,
                      )?.displayName ?? "") +
                      (latchedDialogTarget.database
                        ? ` · ${latchedDialogTarget.database}`
                        : ""),
                  })
                : t("detail.title", { name: "" })}
            </DialogTitle>
          </DialogHeader>
          {latchedDialogTarget !== null && matchedDialogTarget !== null && (
            <CredentialDetailPanel
              key={credentialRowKey(latchedDialogTarget.resourceId, latchedDialogTarget.database)}
              target={matchedDialogTarget}
              database={latchedDialogTarget.database}
              onCredentialChanged={(database, saved) => {
                if (!database) {
                  void fetchAllCredentialStatuses(targetList);
                  return;
                }
                const targetId = latchedDialogTarget.resourceId;
                setTargetList((current) => current.map((item) => {
                  if (item.resourceId !== targetId) return item;
                  const connections = (item.connections ?? []).filter((entry) => entry.database !== database);
                  if (saved?.configured && saved.defaultSchema) {
                    connections.push({
                      database,
                      defaultSchema: saved.defaultSchema,
                      enabled: saved.enabled,
                      environmentPolicy: saved.environmentPolicy,
                      runtime: saved.runtimeStatus,
                    });
                  }
                  return { ...item, connections };
                }));
              }}
              onClose={() => setDialogTarget(null)}
            />
          )}
        </DialogContent>
      </Dialog>
      {targetsLoading && <span className="sr-only">Loading query targets</span>}
    </div>
  );
}
