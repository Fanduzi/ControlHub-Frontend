"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { ChevronDown, ChevronRight, Layers, Loader2, Lock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { ClickHouseWorksheetCatalog } from "@/lib/use-clickhouse-worksheet-catalog";
import {
  formatExplorerBytes,
  getClickHouseSchema,
  listClickHousePartitions,
  type ClickHousePartitionsResponse,
  type ClickHouseSchemaColumn,
  type ClickHouseSchemaResponse,
  type ClickHouseSchemaTable,
} from "@/services/query-explorers";

type PartitionPanelState = {
  cacheKey: string;
  open: boolean;
  loading: boolean;
  error: boolean;
  data: ClickHousePartitionsResponse | null;
};

function formatCompressionRatio(
  uncompressedBytes: number,
  bytesOnDisk: number,
): string | null {
  if (
    !Number.isFinite(uncompressedBytes) ||
    !Number.isFinite(bytesOnDisk) ||
    bytesOnDisk <= 0 ||
    uncompressedBytes <= 0
  ) {
    return null;
  }
  return `${(uncompressedBytes / bytesOnDisk).toFixed(1)}x`;
}

function ClickHouseTablePartitions({
  targetId,
  generation,
  tableName,
}: {
  targetId: number;
  generation: string;
  tableName: string;
}) {
  const t = useTranslations("queryWorkbench.clickHouseExplorer");
  const cacheKey = `${targetId}:${generation}:${tableName}`;
  const [state, setState] = useState<PartitionPanelState>({
    cacheKey,
    open: false,
    loading: false,
    error: false,
    data: null,
  });
  const controllerRef = useRef<AbortController | null>(null);
  const isOpenRef = useRef(false);

  useEffect(() => {
    // Abort any in-flight request and discard cached partitions when catalog identity changes.
    controllerRef.current?.abort();
    controllerRef.current = null;
    isOpenRef.current = false;
    setState({
      cacheKey,
      open: false,
      loading: false,
      error: false,
      data: null,
    });
    return () => {
      controllerRef.current?.abort();
      controllerRef.current = null;
      isOpenRef.current = false;
    };
  }, [cacheKey]);

  function toggleOpen() {
    if (state.open) {
      controllerRef.current?.abort();
      controllerRef.current = null;
      isOpenRef.current = false;
      setState((prev) => ({ ...prev, open: false, loading: false }));
      return;
    }
    isOpenRef.current = true;
    if (state.data !== null && state.cacheKey === cacheKey) {
      setState((prev) => ({ ...prev, open: true }));
      return;
    }
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({
      cacheKey,
      open: true,
      loading: true,
      error: false,
      data: null,
    });
    void listClickHousePartitions(
      targetId,
      tableName,
      { limit: 30 },
      controller.signal,
    )
      .then((res) => {
        if (controller.signal.aborted || !isOpenRef.current) return;
        if (res.generation !== generation || res.table !== tableName) {
          setState((prev) =>
            prev.open && prev.cacheKey === cacheKey
              ? { ...prev, loading: false, error: true, data: null }
              : prev,
          );
          return;
        }
        setState((prev) =>
          prev.open && prev.cacheKey === cacheKey
            ? { cacheKey, open: true, loading: false, error: false, data: res }
            : prev,
        );
      })
      .catch(() => {
        if (controller.signal.aborted || !isOpenRef.current) return;
        setState((prev) =>
          prev.open && prev.cacheKey === cacheKey
            ? { ...prev, loading: false, error: true, data: null }
            : prev,
        );
      });
  }

  return (
    <div className="mt-1.5 border-t border-border/60 pt-1.5 font-sans">
      <button
        type="button"
        aria-expanded={state.open}
        data-testid={`clickhouse-partitions-toggle-${tableName}`}
        onClick={toggleOpen}
        className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        {state.open ? (
          <ChevronDown className="size-3" aria-hidden />
        ) : (
          <ChevronRight className="size-3" aria-hidden />
        )}
        <Layers className="size-3 text-primary" aria-hidden />
        <span>{t("activePartitions")}</span>
      </button>

      {state.open ? (
        <div
          data-testid={`clickhouse-partitions-panel-${tableName}`}
          className="mt-1.5 space-y-1.5 rounded-md border border-border/70 bg-muted/20 p-2 text-[11px]"
        >
          {state.loading ? (
            <p
              role="status"
              className="inline-flex items-center gap-1.5 text-muted-foreground"
            >
              <Loader2 className="size-3 animate-spin" aria-hidden />
              {t("loadingPartitions")}
            </p>
          ) : state.error ? (
            <p role="alert" className="text-destructive">
              {t("partitionsError")}
            </p>
          ) : state.data && !state.data.partitionsAvailable ? (
            <p className="text-muted-foreground">
              {t("partitionsUnavailable")}
            </p>
          ) : state.data && state.data.partitions.length === 0 ? (
            <p className="text-muted-foreground">{t("partitionsEmpty")}</p>
          ) : state.data ? (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] tabular-nums text-muted-foreground">
                <span>
                  {t("partitionsSummary", {
                    parts: state.data.totalActiveParts,
                    rows: state.data.totalActiveRows.toLocaleString(),
                    size: formatExplorerBytes(state.data.totalActiveBytes),
                  })}
                </span>
                {state.data.truncated ? (
                  <Badge variant="outline" className="h-4 px-1 text-[9px]">
                    {t("partitionsTruncated")}
                  </Badge>
                ) : null}
              </div>

              <div className="divide-y divide-border/60 rounded border border-border/60 bg-background">
                {state.data.partitions.map((part) => {
                  const ratio = formatCompressionRatio(
                    part.uncompressedBytes,
                    part.bytesOnDisk,
                  );
                  return (
                    <div
                      key={part.partitionId}
                      data-testid={`clickhouse-partition-row-${part.partitionId}`}
                      className="space-y-0.5 px-2 py-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="inline-flex flex-wrap items-center gap-1.5 font-mono">
                          <span className="font-medium text-foreground">
                            {part.partition || part.partitionId}
                          </span>
                          {part.partitionId &&
                          part.partition &&
                          part.partitionId !== part.partition ? (
                            <span
                              data-testid={`clickhouse-partition-id-${part.partitionId}`}
                              className="text-[10px] text-muted-foreground"
                            >
                              ({part.partitionId})
                            </span>
                          ) : null}
                        </span>
                        <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                          {t("partCount", { count: part.partCount })} ·{" "}
                          {t("rowCount", {
                            count: part.rows.toLocaleString(),
                          })}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] tabular-nums text-muted-foreground">
                        <span>
                          {t("diskSize", {
                            size: formatExplorerBytes(part.bytesOnDisk),
                          })}
                        </span>
                        <span>
                          {t("rawSize", {
                            size: formatExplorerBytes(part.uncompressedBytes),
                          })}
                        </span>
                        {ratio ? (
                          <Badge
                            variant="secondary"
                            className="h-3.5 px-1 font-mono text-[9px]"
                          >
                            {ratio}
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function ClickHouseWorksheetObjects({
  targetId,
  catalog,
  onInsertIdentifier,
}: {
  targetId?: number;
  catalog?: ClickHouseWorksheetCatalog;
  onInsertIdentifier?: (identifier: string) => void;
}) {
  const t = useTranslations("queryWorkbench.clickHousePreview");
  const tExplorer = useTranslations("queryWorkbench.clickHouseExplorer");

  const resolvedTargetId = targetId ?? catalog?.identity.targetId;
  const expectedGeneration = catalog?.identity.generation;
  const catalogCacheKey =
    resolvedTargetId && expectedGeneration
      ? `${resolvedTargetId}:${expectedGeneration}`
      : null;

  const [loadedSchema, setLoadedSchema] = useState<{
    cacheKey: string;
    data: ClickHouseSchemaResponse;
  } | null>(null);

  useEffect(() => {
    if (!resolvedTargetId || !expectedGeneration || !catalogCacheKey) return;
    const controller = new AbortController();
    void getClickHouseSchema(resolvedTargetId, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data.generation !== expectedGeneration) {
          // Reject stale/mismatched generation; fall back cleanly to current worksheet catalog columns.
          setLoadedSchema((prev) =>
            prev?.cacheKey === catalogCacheKey ? null : prev,
          );
          return;
        }
        setLoadedSchema({ cacheKey: catalogCacheKey, data });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        // Gracefully fall back to existing catalog columns when schema endpoint is unavailable.
        setLoadedSchema((prev) =>
          prev?.cacheKey === catalogCacheKey ? null : prev,
        );
      });
    return () => controller.abort();
  }, [resolvedTargetId, expectedGeneration, catalogCacheKey]);

  const schemaByTable = useMemo(() => {
    const map = new Map<string, ClickHouseSchemaTable>();
    if (
      loadedSchema &&
      catalogCacheKey !== null &&
      loadedSchema.cacheKey === catalogCacheKey &&
      loadedSchema.data.generation === expectedGeneration
    ) {
      for (const tbl of loadedSchema.data.tables) {
        map.set(tbl.name, tbl);
      }
    }
    return map;
  }, [loadedSchema, catalogCacheKey, expectedGeneration]);

  if (!catalog) return <p role="status">{t("loading")}</p>;
  const ns = catalog.namespace;
  if (!ns) return <p role="alert">{t("failed")}</p>;
  if (!ns.tables.length) return <p role="status">{t("noTables")}</p>;

  return (
    <ul className="space-y-2 text-sm">
      {ns.tables.map((table) => {
        const schemaTable = schemaByTable.get(table.name);
        const schemaColumns: readonly ClickHouseSchemaColumn[] | null =
          schemaTable && schemaTable.columns.length > 0
            ? schemaTable.columns
            : null;
        const fallbackColumns = ns.loadedColumns?.[table.name] ?? [];

        return (
          <li
            key={table.name}
            className="rounded-md border border-border/60 bg-background/60 px-2 py-1.5"
          >
            <details>
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-1 font-medium">
                {/* Keep exact table name text node directly visible for E2E & unit tests */}
                <span>{table.name}</span>
                {schemaTable?.engine ? (
                  <Badge
                    variant="outline"
                    data-testid={`clickhouse-engine-${table.name}`}
                    className="h-4 px-1.5 font-mono text-[10px] font-normal"
                  >
                    {schemaTable.engine}
                  </Badge>
                ) : null}
              </summary>

              <div className="mt-1.5 space-y-1.5 pl-2">
                {schemaTable ? (
                  <div
                    data-testid={`clickhouse-table-meta-${table.name}`}
                    className="space-y-1 text-[11px]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1 text-muted-foreground tabular-nums">
                      <span>
                        {tExplorer("rowCount", {
                          count: schemaTable.totalRows.toLocaleString(),
                        })}{" "}
                        · {formatExplorerBytes(schemaTable.totalBytes)}
                      </span>
                      {onInsertIdentifier ? (
                        <button
                          type="button"
                          data-testid={`clickhouse-insert-table-${table.name}`}
                          onClick={() => onInsertIdentifier(table.name)}
                          className="rounded border border-border px-1.5 py-0.5 text-[10px] text-foreground hover:bg-muted"
                        >
                          {tExplorer("insertIdentifier")}
                        </button>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {schemaTable.sortingKey ? (
                        <Badge
                          variant="secondary"
                          className="max-w-full truncate font-mono text-[10px] font-normal"
                          title={`ORDER BY ${schemaTable.sortingKey}`}
                        >
                          ORDER BY {schemaTable.sortingKey}
                        </Badge>
                      ) : null}
                      {schemaTable.partitionKey ? (
                        <Badge
                          variant="outline"
                          className="max-w-full truncate font-mono text-[10px] font-normal"
                          title={`PARTITION BY ${schemaTable.partitionKey}`}
                        >
                          PARTITION BY {schemaTable.partitionKey}
                        </Badge>
                      ) : null}
                      {schemaTable.primaryKey ? (
                        <Badge
                          variant="outline"
                          className="max-w-full truncate font-mono text-[10px] font-normal"
                          title={`PRIMARY KEY ${schemaTable.primaryKey}`}
                        >
                          PRIMARY KEY {schemaTable.primaryKey}
                        </Badge>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                <ul className="space-y-0.5 pl-3 font-mono text-xs">
                  {schemaColumns
                    ? schemaColumns.map((col) => {
                        const isMasked =
                          col.disclosureMode !== "raw_copy_allowed";
                        return (
                          <li
                            key={col.name}
                            className="flex flex-wrap items-center justify-between gap-1"
                            title={col.comment || col.type}
                          >
                            {onInsertIdentifier ? (
                              <button
                                type="button"
                                data-testid={`clickhouse-insert-col-${table.name}-${col.name}`}
                                onClick={() => onInsertIdentifier(col.name)}
                                className="truncate text-left hover:text-primary hover:underline"
                              >
                                {col.name}
                              </button>
                            ) : (
                              <span className="truncate">{col.name}</span>
                            )}
                            <span className="flex shrink-0 items-center gap-1">
                              <span className="text-[10px] text-muted-foreground">
                                {col.type}
                              </span>
                              {isMasked ? (
                                <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/10 px-1 py-0.5 font-sans text-[9px] text-amber-800 dark:text-amber-300">
                                  <Lock className="size-2.5" aria-hidden />
                                  {tExplorer("badgeMasked")}
                                </span>
                              ) : null}
                            </span>
                          </li>
                        );
                      })
                    : fallbackColumns.map((name) => (
                        <li key={name}>
                          {onInsertIdentifier ? (
                            <button
                              type="button"
                              onClick={() => onInsertIdentifier(name)}
                              className="truncate text-left hover:text-primary hover:underline"
                            >
                              {name}
                            </button>
                          ) : (
                            name
                          )}
                        </li>
                      ))}
                </ul>

                {resolvedTargetId && expectedGeneration ? (
                  <ClickHouseTablePartitions
                    key={`${resolvedTargetId}:${expectedGeneration}:${table.name}`}
                    targetId={resolvedTargetId}
                    generation={expectedGeneration}
                    tableName={table.name}
                  />
                ) : null}
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}
