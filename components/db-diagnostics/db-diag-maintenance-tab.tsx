"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FilePlus2,
  Ghost,
  Info,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import {
  ARCHIVE_WHERE_MAX_UTF8_BYTES,
  savePendingChangeSql,
  utf8ByteLength,
} from "@/lib/byoa-sql-handoff";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { useRouter } from "@/lib/router";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import {
  dbDiagnosticsQueryKeys,
  estimateDBArchive,
  scanDBGhostOrphans,
} from "@/services/db-diagnostics";
import {
  listScopedDBExecutionCredentials,
  sqlExecutionQueryKeys,
} from "@/services/sql-execution";
import {
  isPostgresDiagEngine,
  type DBArchiveAction,
  type DBArchiveEstimateResponse,
  type DBClusterMaintenanceLockResponse,
  type DBDiagEngine,
  type DBGhostOrphanItem,
} from "@/types/db-diagnostics";
import { DBClusterMaintenanceLockBanner } from "./db-cluster-lock-banner";
import { formatBytes } from "./db-diag-badges";

export type DBMaintenancePrefillState = {
  action: "archive" | "ghost_cleanup" | null;
  database: string;
  schema: string;
  table: string;
};

export type DBArchivePlannerSectionProps = {
  resourceId: number;
  engine: DBDiagEngine;
  canCreateChange: boolean;
  isAdmin?: boolean;
  prefill?: DBMaintenancePrefillState;
  collapsible?: boolean;
  defaultOpen?: boolean;
};

function quoteMysqlIdentifier(ident: string): string {
  return `\`${ident.replace(/`/g, "``")}\``;
}

function buildGhostCleanupSql(
  items: readonly Pick<DBGhostOrphanItem, "databaseName" | "tableName">[],
): string {
  return items
    .map(
      (item) =>
        `DROP TABLE IF EXISTS ${quoteMysqlIdentifier(item.databaseName)}.${quoteMysqlIdentifier(item.tableName)};`,
    )
    .join("\n");
}

function orphanItemKey(item: Pick<DBGhostOrphanItem, "databaseName" | "tableName">): string {
  return `${item.databaseName}.${item.tableName}`;
}

function buildArchiveRequestFingerprint(params: {
  resourceId: number;
  execCredentialId: string;
  databaseName: string;
  schemaName: string;
  tableName: string;
  wherePredicate: string;
  archiveAction: DBArchiveAction;
  archiveTargetTable: string;
  isPg: boolean;
}): string {
  return JSON.stringify({
    resourceId: params.resourceId,
    execCredentialId: params.execCredentialId.trim(),
    databaseName: params.databaseName.trim(),
    schemaName: params.isPg ? params.schemaName.trim() : "",
    tableName: params.tableName.trim(),
    wherePredicate: params.wherePredicate.trim(),
    archiveAction: params.archiveAction,
    archiveTargetTable:
      params.archiveAction === "copy_then_delete"
        ? params.archiveTargetTable.trim()
        : "",
  });
}

function parseStrictCooldownHours(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 24 || parsed > 720) {
    return null;
  }
  return parsed;
}

export function DBArchivePlannerSection({
  resourceId,
  engine,
  canCreateChange,
  isAdmin = false,
  prefill,
  collapsible = false,
  defaultOpen = true,
}: DBArchivePlannerSectionProps) {
  const t = useTranslations("dbDiagnostics.maintenance.archive");
  const tErrors = useTranslations("errors");
  const router = useRouter();
  const session = useOperatorSession();
  const operatorScope = deriveOperatorStorageScope(session.identity);
  const isPg = isPostgresDiagEngine(engine);

  const archivePrefill = useMemo(
    () =>
      prefill && prefill.action !== "ghost_cleanup"
        ? {
            action: prefill.action,
            database: prefill.database,
            schema: prefill.schema,
            table: prefill.table,
          }
        : {
            action: null,
            database: "",
            schema: "",
            table: "",
          },
    [prefill],
  );

  const [open, setOpen] = useState(
    collapsible ? (defaultOpen || archivePrefill.action === "archive") : true,
  );

  const [credentialId, setCredentialId] = useState("");
  const [databaseName, setDatabaseName] = useState(archivePrefill.database);
  const [schemaName, setSchemaName] = useState(
    archivePrefill.schema || (isPg ? "public" : ""),
  );
  const [tableName, setTableName] = useState(archivePrefill.table);
  const [archiveAction, setArchiveAction] =
    useState<DBArchiveAction>("copy_then_delete");
  const [archiveTargetTable, setArchiveTargetTable] = useState("");
  const [wherePredicate, setWherePredicate] = useState("");
  const [estimating, setEstimating] = useState(false);
  const [estimateError, setEstimateError] = useState<string | null>(null);
  const [estimateState, setEstimateState] = useState<{
    fingerprint: string;
    result: DBArchiveEstimateResponse;
  } | null>(null);
  const [handoffError, setHandoffError] = useState<string | null>(null);

  const userTouchedDbRef = useRef(Boolean(archivePrefill.database));
  const estimateAbortRef = useRef<AbortController | null>(null);
  const estimateSeqRef = useRef(0);
  const prevResourceRef = useRef(resourceId);
  const prevArchivePrefillRef = useRef(archivePrefill);

  const currentFingerprint = useMemo(
    () =>
      buildArchiveRequestFingerprint({
        resourceId,
        execCredentialId: credentialId,
        databaseName,
        schemaName,
        tableName,
        wherePredicate,
        archiveAction,
        archiveTargetTable,
        isPg,
      }),
    [
      resourceId,
      credentialId,
      databaseName,
      schemaName,
      tableName,
      wherePredicate,
      archiveAction,
      archiveTargetTable,
      isPg,
    ],
  );
  const currentFingerprintRef = useRef(currentFingerprint);
  currentFingerprintRef.current = currentFingerprint;

  const trimmedWhere = wherePredicate.trim();
  const whereByteCount = useMemo(
    () => utf8ByteLength(trimmedWhere),
    [trimmedWhere],
  );
  const whereBytesExceeded = whereByteCount > ARCHIVE_WHERE_MAX_UTF8_BYTES;

  const estimateResult =
    estimateState && estimateState.fingerprint === currentFingerprint
      ? estimateState.result
      : null;

  useEffect(() => {
    if (prevResourceRef.current !== resourceId) {
      prevResourceRef.current = resourceId;
      prevArchivePrefillRef.current = archivePrefill;
      estimateAbortRef.current?.abort();
      estimateAbortRef.current = null;
      estimateSeqRef.current += 1;
      userTouchedDbRef.current = Boolean(archivePrefill.database);
      setCredentialId("");
      setDatabaseName(archivePrefill.database);
      setSchemaName(archivePrefill.schema || (isPg ? "public" : ""));
      setTableName(archivePrefill.table);
      setArchiveAction("copy_then_delete");
      setArchiveTargetTable("");
      setWherePredicate("");
      setEstimating(false);
      setEstimateError(null);
      setEstimateState(null);
      setHandoffError(null);
    }
  }, [resourceId, isPg, archivePrefill]);

  useEffect(() => {
    if (archivePrefill.action === "archive" && collapsible) {
      setOpen(true);
    }
  }, [archivePrefill.action, collapsible]);

  useEffect(() => {
    const prev = prevArchivePrefillRef.current;
    prevArchivePrefillRef.current = archivePrefill;
    if (prev.database !== archivePrefill.database) {
      setDatabaseName(archivePrefill.database);
      userTouchedDbRef.current = Boolean(archivePrefill.database);
    }
    if (prev.schema !== archivePrefill.schema) {
      setSchemaName(archivePrefill.schema || (isPg ? "public" : ""));
    }
    if (prev.table !== archivePrefill.table) {
      setTableName(archivePrefill.table);
    }
  }, [archivePrefill, isPg]);

  // Abort any in-flight estimate and clear stale estimate/errors whenever ANY normalized input changes.
  useEffect(() => {
    if (estimateAbortRef.current) {
      estimateAbortRef.current.abort();
      estimateAbortRef.current = null;
      estimateSeqRef.current += 1;
      setEstimating(false);
    }
    setEstimateState((prev) =>
      prev && prev.fingerprint === currentFingerprint ? prev : null,
    );
    setEstimateError(null);
    setHandoffError(null);
  }, [currentFingerprint]);

  useEffect(() => {
    return () => {
      estimateAbortRef.current?.abort();
      estimateSeqRef.current += 1;
    };
  }, []);

  const credsQuery = useQuery({
    queryKey: sqlExecutionQueryKeys.scopedCredentials(resourceId),
    enabled: canCreateChange && open && resourceId > 0,
    queryFn: async ({ signal }) =>
      (await listScopedDBExecutionCredentials(resourceId, { signal })) ?? {
        items: [],
      },
    retry: false,
  });

  const eligibleCredentials = useMemo(() => {
    const items = credsQuery.data?.items ?? [];
    return items.filter(
      (c) =>
        c.enabled &&
        c.resourceId === resourceId &&
        c.allowedModes.includes("throttled_archive"),
    );
  }, [credsQuery.data?.items, resourceId]);

  const selectedCred = useMemo(
    () =>
      eligibleCredentials.find((c) => String(c.id) === credentialId.trim()) ??
      null,
    [eligibleCredentials, credentialId],
  );

  useEffect(() => {
    if (eligibleCredentials.length === 0) {
      if (credsQuery.isSuccess && credentialId !== "") {
        setCredentialId("");
      }
      return;
    }
    if (
      credentialId === "" ||
      !eligibleCredentials.some((c) => String(c.id) === credentialId)
    ) {
      const first = eligibleCredentials[0]!;
      setCredentialId(String(first.id));
      if (
        !userTouchedDbRef.current &&
        !databaseName.trim() &&
        first.allowedDatabases.length > 0
      ) {
        setDatabaseName(first.allowedDatabases[0]!);
      }
    }
  }, [credsQuery.isSuccess, eligibleCredentials, credentialId, databaseName]);

  function clearEstimate() {
    setEstimateState(null);
    setEstimateError(null);
    setHandoffError(null);
  }

  async function handleEstimate() {
    if (!canCreateChange || estimating) return;
    setEstimateError(null);
    setHandoffError(null);

    const parsedCredId = Number(credentialId.trim());
    if (!Number.isSafeInteger(parsedCredId) || parsedCredId < 1) {
      setEstimateError(t("validation.credentialRequired"));
      return;
    }
    const trimmedDb = databaseName.trim();
    if (!trimmedDb) {
      setEstimateError(t("validation.databaseRequired"));
      return;
    }
    const trimmedTable = tableName.trim();
    if (!trimmedTable) {
      setEstimateError(t("validation.tableRequired"));
      return;
    }
    if (!trimmedWhere) {
      setEstimateError(t("validation.whereRequired"));
      return;
    }
    if (whereBytesExceeded) {
      setEstimateError(
        t("validation.whereTooLong", { max: ARCHIVE_WHERE_MAX_UTF8_BYTES }),
      );
      return;
    }
    const trimmedTarget = archiveTargetTable.trim();
    if (archiveAction === "copy_then_delete" && !trimmedTarget) {
      setEstimateError(t("validation.targetTableRequired"));
      return;
    }

    estimateAbortRef.current?.abort();
    const controller = new AbortController();
    estimateAbortRef.current = controller;
    const seq = ++estimateSeqRef.current;
    const reqResourceId = resourceId;
    const reqFingerprint = currentFingerprint;

    setEstimating(true);
    try {
      const resp = await estimateDBArchive(
        reqResourceId,
        {
          execCredentialId: parsedCredId,
          databaseName: trimmedDb,
          ...(isPg && schemaName.trim()
            ? { schemaName: schemaName.trim() }
            : {}),
          tableName: trimmedTable,
          wherePredicate: trimmedWhere,
          archiveAction,
          ...(archiveAction === "copy_then_delete"
            ? { archiveTargetTable: trimmedTarget }
            : {}),
        },
        { signal: controller.signal },
      );
      if (
        controller.signal.aborted ||
        estimateSeqRef.current !== seq ||
        resp.resourceId !== reqResourceId ||
        currentFingerprintRef.current !== reqFingerprint
      ) {
        return;
      }
      setEstimateState({ fingerprint: reqFingerprint, result: resp });
    } catch (err) {
      if (
        controller.signal.aborted ||
        estimateSeqRef.current !== seq ||
        currentFingerprintRef.current !== reqFingerprint
      ) {
        return;
      }
      setEstimateState(null);
      setEstimateError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (estimateSeqRef.current === seq) {
        estimateAbortRef.current = null;
        setEstimating(false);
      }
    }
  }

  function handleCreateArchiveChange() {
    if (!canCreateChange || !estimateResult || !estimateResult.safe) return;
    if (whereBytesExceeded) {
      setHandoffError(
        t("validation.whereTooLong", { max: ARCHIVE_WHERE_MAX_UTF8_BYTES }),
      );
      return;
    }
    const parsedCredId = Number(credentialId.trim());
    const fqTable = [
      estimateResult.databaseName,
      estimateResult.schemaName,
      estimateResult.tableName,
    ]
      .filter(Boolean)
      .join(".");
    const sql =
      estimateResult.suggestedSql.trim() ||
      `DELETE FROM ${fqTable} WHERE ${trimmedWhere}`;
    const title =
      estimateResult.archiveAction === "copy_then_delete"
        ? t("changeTitleArchive", {
            table: fqTable,
            target: estimateResult.archiveTargetTable,
          })
        : t("changeTitlePurge", { table: fqTable });
    const description =
      estimateResult.archiveAction === "copy_then_delete"
        ? t("changeDescriptionArchive", {
            table: fqTable,
            target: estimateResult.archiveTargetTable,
            rows: estimateResult.estimatedRows.toLocaleString(),
            index: estimateResult.indexUsed || "PRIMARY",
          })
        : t("changeDescriptionPurge", {
            table: fqTable,
            rows: estimateResult.estimatedRows.toLocaleString(),
            index: estimateResult.indexUsed || "PRIMARY",
          });

    const saved = savePendingChangeSql(sql, operatorScope, {
      source: "maintenance_archive",
      engine,
      targetId: resourceId,
      database: estimateResult.databaseName,
      schema: estimateResult.schemaName || null,
      title,
      description,
      changeType: "database_dml",
      executionKind: "managed_sql",
      executionMode: "throttled_archive",
      archiveDraft: {
        ...(Number.isSafeInteger(parsedCredId) && parsedCredId > 0
          ? { execCredentialId: parsedCredId }
          : {}),
        archiveAction: estimateResult.archiveAction,
        ...(estimateResult.archiveAction === "copy_then_delete" &&
        estimateResult.archiveTargetTable
          ? { archiveTargetTable: estimateResult.archiveTargetTable }
          : {}),
        tableName: estimateResult.tableName,
        wherePredicate: wherePredicate.trim(),
        recommendedBatchSize: estimateResult.recommendedBatchSize,
        recommendedSleepMs: estimateResult.recommendedSleepMs,
        estimatedRows: estimateResult.estimatedRows,
        ...(estimateResult.indexUsed
          ? { indexUsed: estimateResult.indexUsed }
          : {}),
      },
    });
    if (!saved) {
      setHandoffError(t("handoffFailed"));
      return;
    }
    setHandoffError(null);
    router.push("/changes?newChange=1");
  }

  return (
    <section
      data-testid="db-maint-archive-planner"
      className="space-y-3 rounded-xl border border-border bg-card p-4"
    >
      {collapsible ? (
        <button
          type="button"
          data-testid="db-maint-archive-collapse-toggle"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className="flex w-full cursor-pointer items-center justify-between gap-2 text-left"
        >
          <div className="flex items-center gap-2">
            {open ? (
              <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
            ) : (
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
            )}
            <Archive className="size-4 text-purple-600 dark:text-purple-400" aria-hidden />
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                {t("title")}
              </h3>
              <p className="text-xs text-muted-foreground">{t("description")}</p>
            </div>
          </div>
          <Badge variant="outline" className="font-mono text-[10px]">
            AIMD
          </Badge>
        </button>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-0.5">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Archive className="size-4 text-purple-600 dark:text-purple-400" aria-hidden />
              {t("title")}
            </h3>
            <p className="text-xs text-muted-foreground">{t("description")}</p>
          </div>
          <Badge variant="outline" className="font-mono text-[10px]">
            throttled_archive · AIMD
          </Badge>
        </div>
      )}

      {open ? (
        <div className="space-y-3 pt-1">
          {!canCreateChange ? (
            <div
              role="status"
              data-testid="db-maint-archive-viewer-notice"
              className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
            >
              <Info className="size-4 shrink-0" aria-hidden />
              <span>{t("viewerReadonlyNotice")}</span>
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-foreground">
                    {t("credentialLabel")}
                  </span>
                  {credsQuery.isPending ? (
                    <Skeleton className="h-8 w-full" />
                  ) : credsQuery.isError ? (
                    <div
                      role="alert"
                      data-testid="db-maint-archive-cred-error"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive"
                    >
                      <span>
                        {credsQuery.error instanceof ApiError
                          ? controlledErrorCopy(tErrors, credsQuery.error)
                          : t("credentialLoadError")}
                      </span>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        data-testid="db-maint-archive-cred-retry"
                        onClick={() => void credsQuery.refetch()}
                      >
                        <RefreshCw className="mr-1 size-3" aria-hidden />
                        {t("retry")}
                      </Button>
                    </div>
                  ) : eligibleCredentials.length > 0 ? (
                    <select
                      data-testid="db-maint-archive-cred-select"
                      aria-label={t("credentialLabel")}
                      value={credentialId}
                      disabled={estimating}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setCredentialId(nextId);
                        clearEstimate();
                        const nextCred = eligibleCredentials.find(
                          (c) => String(c.id) === nextId,
                        );
                        if (
                          nextCred &&
                          !userTouchedDbRef.current &&
                          nextCred.allowedDatabases.length > 0
                        ) {
                          setDatabaseName(nextCred.allowedDatabases[0]!);
                        }
                      }}
                      className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                    >
                      <option value="">{t("selectCredential")}</option>
                      {eligibleCredentials.map((cred) => (
                        <option key={cred.id} value={String(cred.id)}>
                          {cred.name} ({cred.allowedDatabases.join(", ") || "*"})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div
                      data-testid="db-maint-archive-no-creds"
                      className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200"
                    >
                      {isAdmin ? (
                        <>
                          {t("noCredentialsHint")}{" "}
                          <Link
                            href="/settings/db-execution"
                            className="font-medium text-primary underline underline-offset-2"
                          >
                            {t("configureCredentialsLink")}
                          </Link>
                        </>
                      ) : (
                        <span>{t("editorNoCredentialsHint")}</span>
                      )}
                    </div>
                  )}
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-foreground">
                    {t("databaseLabel")}
                  </span>
                  <Input
                    data-testid="db-maint-archive-db-input"
                    aria-label={t("databaseLabel")}
                    list={`db-maint-archive-dbs-${resourceId}`}
                    value={databaseName}
                    disabled={estimating}
                    placeholder={t("databasePlaceholder")}
                    onChange={(e) => {
                      userTouchedDbRef.current = true;
                      setDatabaseName(e.target.value);
                      clearEstimate();
                    }}
                    className="h-8 text-xs"
                  />
                  {selectedCred && selectedCred.allowedDatabases.length > 0 ? (
                    <datalist id={`db-maint-archive-dbs-${resourceId}`}>
                      {selectedCred.allowedDatabases.map((db) => (
                        <option key={db} value={db} />
                      ))}
                    </datalist>
                  ) : null}
                </label>

                {isPg ? (
                  <label className="space-y-1 text-xs">
                    <span className="font-medium text-foreground">
                      {t("schemaLabel")}
                    </span>
                    <Input
                      data-testid="db-maint-archive-schema-input"
                      aria-label={t("schemaLabel")}
                      value={schemaName}
                      disabled={estimating}
                      placeholder="public"
                      onChange={(e) => {
                        setSchemaName(e.target.value);
                        clearEstimate();
                      }}
                      className="h-8 text-xs"
                    />
                  </label>
                ) : null}

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-foreground">
                    {t("tableLabel")}
                  </span>
                  <Input
                    data-testid="db-maint-archive-table-input"
                    aria-label={t("tableLabel")}
                    value={tableName}
                    disabled={estimating}
                    placeholder={t("tablePlaceholder")}
                    onChange={(e) => {
                      setTableName(e.target.value);
                      clearEstimate();
                    }}
                    className="h-8 font-mono text-xs"
                  />
                </label>

                <div className="space-y-1 text-xs">
                  <span className="font-medium text-foreground">
                    {t("actionLabel")}
                  </span>
                  <div
                    role="group"
                    aria-label={t("actionLabel")}
                    className="grid grid-cols-2 gap-1 rounded-md border border-border bg-muted/30 p-0.5"
                  >
                    <button
                      type="button"
                      data-testid="db-maint-archive-action-copy_then_delete"
                      aria-pressed={archiveAction === "copy_then_delete"}
                      disabled={estimating}
                      onClick={() => {
                        setArchiveAction("copy_then_delete");
                        clearEstimate();
                      }}
                      className={cn(
                        "h-7 cursor-pointer rounded px-2 text-[11px] font-medium transition-colors",
                        archiveAction === "copy_then_delete"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t("actions.copy_then_delete")}
                    </button>
                    <button
                      type="button"
                      data-testid="db-maint-archive-action-purge"
                      aria-pressed={archiveAction === "purge"}
                      disabled={estimating}
                      onClick={() => {
                        setArchiveAction("purge");
                        clearEstimate();
                      }}
                      className={cn(
                        "h-7 cursor-pointer rounded px-2 text-[11px] font-medium transition-colors",
                        archiveAction === "purge"
                          ? "bg-destructive text-destructive-foreground"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t("actions.purge")}
                    </button>
                  </div>
                </div>

                {archiveAction === "copy_then_delete" ? (
                  <label className="space-y-1 text-xs">
                    <span className="font-medium text-foreground">
                      {t("targetTableLabel")}
                    </span>
                    <Input
                      data-testid="db-maint-archive-target-table-input"
                      aria-label={t("targetTableLabel")}
                      value={archiveTargetTable}
                      disabled={estimating}
                      placeholder={t("targetTablePlaceholder")}
                      onChange={(e) => {
                        setArchiveTargetTable(e.target.value);
                        clearEstimate();
                      }}
                      className="h-8 font-mono text-xs"
                    />
                  </label>
                ) : null}
              </div>

              {archiveAction === "purge" ? (
                <div
                  role="alert"
                  data-testid="db-maint-archive-purge-warning"
                  className="flex items-start gap-2 rounded-md border border-rose-500/45 bg-rose-500/10 px-3 py-2 text-xs text-rose-900 dark:text-rose-200"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>{t("purgeIrreversibleWarning")}</span>
                </div>
              ) : null}

              <label className="block space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">
                    {t("whereLabel")}
                  </span>
                  <span
                    data-testid="db-maint-archive-where-bytes"
                    className={cn(
                      "font-mono text-[11px] tabular-nums",
                      whereBytesExceeded
                        ? "font-medium text-destructive"
                        : "text-muted-foreground",
                    )}
                  >
                    {whereByteCount.toLocaleString()} /{" "}
                    {ARCHIVE_WHERE_MAX_UTF8_BYTES.toLocaleString()} B
                  </span>
                </div>
                <Textarea
                  data-testid="db-maint-archive-where-input"
                  aria-label={t("whereLabel")}
                  rows={2}
                  value={wherePredicate}
                  disabled={estimating}
                  placeholder={t("wherePlaceholder")}
                  onChange={(e) => {
                    setWherePredicate(e.target.value);
                    clearEstimate();
                  }}
                  className="font-mono text-xs"
                />
              </label>

              {whereBytesExceeded ? (
                <div
                  role="alert"
                  data-testid="db-maint-archive-where-error"
                  className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>
                    {t("validation.whereTooLong", {
                      max: ARCHIVE_WHERE_MAX_UTF8_BYTES,
                    })}
                  </span>
                </div>
              ) : null}

              {estimateError ? (
                <div
                  role="alert"
                  data-testid="db-maint-archive-error"
                  className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>{estimateError}</span>
                </div>
              ) : null}

              {handoffError ? (
                <div
                  role="alert"
                  data-testid="db-maint-archive-handoff-error"
                  className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  {handoffError}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="db-maint-archive-estimate-btn"
                  disabled={estimating}
                  onClick={() => void handleEstimate()}
                >
                  <Sparkles className="mr-1.5 size-3.5" aria-hidden />
                  {estimating ? t("estimating") : t("estimateButton")}
                </Button>

                {estimateResult?.safe ? (
                  <Button
                    type="button"
                    size="sm"
                    data-testid="db-maint-archive-create-change-btn"
                    onClick={handleCreateArchiveChange}
                  >
                    <FilePlus2 className="mr-1.5 size-3.5" aria-hidden />
                    {t("createChangeButton")}
                  </Button>
                ) : null}
              </div>

              {estimateResult ? (
                <div
                  data-testid="db-maint-archive-estimate-result"
                  className="space-y-3 rounded-lg border border-border bg-muted/20 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant="outline"
                      data-testid="db-maint-archive-safe-badge"
                      data-safe={String(estimateResult.safe)}
                      className={cn(
                        "gap-1 text-[11px] font-semibold",
                        estimateResult.safe
                          ? "border-emerald-500/45 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                          : "border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300",
                      )}
                    >
                      {estimateResult.safe ? (
                        <CheckCircle2 className="size-3.5" aria-hidden />
                      ) : (
                        <ShieldAlert className="size-3.5" aria-hidden />
                      )}
                      {estimateResult.safe
                        ? t("safeBadge")
                        : t("rejectedBadge")}
                    </Badge>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {estimateResult.databaseName}
                      {estimateResult.schemaName
                        ? `.${estimateResult.schemaName}`
                        : ""}
                      .{estimateResult.tableName}
                    </span>
                  </div>

                  <dl className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
                    <div className="rounded border border-border/80 bg-background p-2">
                      <dt className="text-[10px] text-muted-foreground">
                        {t("metrics.estimatedRows")}
                      </dt>
                      <dd
                        data-testid="db-maint-archive-est-rows"
                        className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground"
                      >
                        {estimateResult.estimatedRows.toLocaleString()}
                      </dd>
                    </div>
                    <div className="rounded border border-border/80 bg-background p-2">
                      <dt className="text-[10px] text-muted-foreground">
                        {t("metrics.indexUsed")}
                      </dt>
                      <dd className="mt-0.5 truncate font-mono text-xs font-semibold text-foreground">
                        {estimateResult.indexUsed || "—"}
                      </dd>
                    </div>
                    <div className="rounded border border-border/80 bg-background p-2">
                      <dt className="text-[10px] text-muted-foreground">
                        {t("metrics.accessType")}
                      </dt>
                      <dd className="mt-0.5 font-mono text-xs font-semibold text-foreground">
                        {estimateResult.accessType || "—"}
                      </dd>
                    </div>
                    <div className="rounded border border-border/80 bg-background p-2">
                      <dt className="text-[10px] text-muted-foreground">
                        {t("metrics.pkColumn")}
                      </dt>
                      <dd className="mt-0.5 font-mono text-xs font-semibold text-foreground">
                        {estimateResult.pkColumn
                          ? `${estimateResult.pkColumn}${estimateResult.pkType ? ` (${estimateResult.pkType})` : ""}`
                          : "—"}
                      </dd>
                    </div>
                    <div className="rounded border border-border/80 bg-background p-2">
                      <dt className="text-[10px] text-muted-foreground">
                        {t("metrics.recommendedBatch")}
                      </dt>
                      <dd className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-foreground">
                        {estimateResult.recommendedBatchSize}
                      </dd>
                    </div>
                    <div className="rounded border border-border/80 bg-background p-2">
                      <dt className="text-[10px] text-muted-foreground">
                        {t("metrics.recommendedSleep")}
                      </dt>
                      <dd className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-foreground">
                        {estimateResult.recommendedSleepMs} ms
                      </dd>
                    </div>
                  </dl>

                  {estimateResult.rejectionReasons.length > 0 ? (
                    <div
                      role="alert"
                      data-testid="db-maint-archive-rejections"
                      className="space-y-1 rounded-md border border-rose-500/45 bg-rose-500/10 p-2.5 text-rose-900 dark:text-rose-200"
                    >
                      <p className="font-semibold">{t("rejectionsTitle")}</p>
                      <ul className="list-disc space-y-0.5 pl-4">
                        {estimateResult.rejectionReasons.map((code) => {
                          const key = `rejectionReasons.${code}`;
                          return (
                            <li
                              key={code}
                              data-testid={`db-maint-archive-rejection-${code}`}
                            >
                              {t.has(key) ? t(key) : code}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}

                  {estimateResult.warnings.length > 0 ? (
                    <div
                      data-testid="db-maint-archive-warnings"
                      className="space-y-1 rounded-md border border-amber-500/45 bg-amber-500/10 p-2.5 text-amber-900 dark:text-amber-200"
                    >
                      <p className="font-semibold">{t("warningsTitle")}</p>
                      <ul className="list-disc space-y-0.5 pl-4">
                        {estimateResult.warnings.map((code) => {
                          const key = `warnings.${code}`;
                          return (
                            <li
                              key={code}
                              data-testid={`db-maint-archive-warning-${code}`}
                            >
                              {t.has(key) ? t(key) : code}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}

                  {estimateResult.suggestedSql ? (
                    <div className="space-y-1">
                      <p className="text-[11px] font-medium text-muted-foreground">
                        {t("suggestedSqlLabel")}
                      </p>
                      <pre className="overflow-x-auto whitespace-pre-wrap rounded border border-border bg-background p-2 font-mono text-[11px] text-foreground">
                        {estimateResult.suggestedSql}
                      </pre>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}

const COOLDOWN_PRESETS = [24, 48, 72, 168] as const;

function DBGhostOrphanScannerSection({
  resourceId,
  engine,
  canCreateChange,
  prefill,
}: {
  resourceId: number;
  engine: DBDiagEngine;
  canCreateChange: boolean;
  prefill?: DBMaintenancePrefillState;
}) {
  const t = useTranslations("dbDiagnostics.maintenance.ghostOrphans");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const router = useRouter();
  const session = useOperatorSession();
  const operatorScope = deriveOperatorStorageScope(session.identity);

  const [cooldownInput, setCooldownInput] = useState("24");
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [handoffError, setHandoffError] = useState<string | null>(null);
  const [dismissedContextKey, setDismissedContextKey] = useState<string | null>(
    null,
  );
  const sectionRef = useRef<HTMLElement | null>(null);
  const focusedPrefillKeyRef = useRef<string | null>(null);

  const parsedCooldownHours = parseStrictCooldownHours(cooldownInput);
  const isCooldownValid = parsedCooldownHours !== null;

  const ghostPrefillKey =
    prefill?.action === "ghost_cleanup"
      ? `${resourceId}:${prefill.database}:${prefill.table}`
      : null;

  const activeGhostContext =
    ghostPrefillKey &&
    dismissedContextKey !== ghostPrefillKey &&
    (prefill?.database || prefill?.table)
      ? {
          database: prefill.database.trim(),
          table: prefill.table.trim(),
        }
      : null;

  useEffect(() => {
    setSelectedKeys([]);
    setHandoffError(null);
  }, [resourceId, cooldownInput]);

  useEffect(() => {
    if (!ghostPrefillKey) {
      focusedPrefillKeyRef.current = null;
      return;
    }
    if (focusedPrefillKeyRef.current === ghostPrefillKey) return;
    focusedPrefillKeyRef.current = ghostPrefillKey;
    setDismissedContextKey(null);
    sectionRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    sectionRef.current?.focus?.();
  }, [ghostPrefillKey]);

  const isMysql = engine === "mysql";

  const scanQuery = useQuery({
    queryKey: dbDiagnosticsQueryKeys.ghostOrphans(
      resourceId,
      parsedCooldownHours ?? 0,
    ),
    enabled: isMysql && resourceId > 0 && parsedCooldownHours !== null,
    queryFn: async ({ signal }) =>
      (await scanDBGhostOrphans(
        resourceId,
        { cooldownHours: parsedCooldownHours! },
        { signal },
      )) ?? null,
    retry: false,
  });

  const scanData =
    parsedCooldownHours !== null &&
    scanQuery.data &&
    scanQuery.data.resourceId === resourceId &&
    scanQuery.data.minCooldownHours === parsedCooldownHours
      ? scanQuery.data
      : null;

  const eligibleItemMap = useMemo(() => {
    const map = new Map<string, DBGhostOrphanItem>();
    for (const item of scanData?.items ?? []) {
      if (item.eligibleForCleanup) {
        map.set(orphanItemKey(item), item);
      }
    }
    return map;
  }, [scanData?.items]);

  const selectedOrphans = useMemo(
    () =>
      isCooldownValid && scanData
        ? selectedKeys
            .map((k) => eligibleItemMap.get(k))
            .filter((item): item is DBGhostOrphanItem => Boolean(item))
        : [],
    [isCooldownValid, scanData, selectedKeys, eligibleItemMap],
  );

  if (!isMysql) {
    return (
      <section
        ref={sectionRef}
        tabIndex={-1}
        data-testid="db-maint-ghost-tidb-unsupported"
        className="space-y-1.5 rounded-xl border border-border bg-muted/25 p-4 text-xs focus:outline-none"
      >
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <Ghost className="size-4 text-muted-foreground" aria-hidden />
          {t("title")}
        </h3>
        <p className="text-muted-foreground">{t("tidbUnsupportedNotice")}</p>
      </section>
    );
  }

  function applyCooldownValue(raw: string) {
    setCooldownInput(raw);
    setSelectedKeys([]);
    setHandoffError(null);
  }

  function toggleSelection(item: DBGhostOrphanItem) {
    if (!item.eligibleForCleanup || !isCooldownValid || !scanData) return;
    const key = orphanItemKey(item);
    setSelectedKeys((prev) =>
      prev.includes(key)
        ? prev.filter((k) => k !== key)
        : prev.length >= 20
          ? prev
          : [...prev, key],
    );
  }

  function localizeReason(code: string | null | undefined): string | null {
    if (!code) return null;
    const key = `reasons.${code}`;
    return t.has(key) ? t(key) : t("reasons.unknown");
  }

  function matchesGhostContext(item: DBGhostOrphanItem): boolean {
    if (!activeGhostContext) return false;
    const dbOk =
      !activeGhostContext.database ||
      item.databaseName.toLowerCase() ===
        activeGhostContext.database.toLowerCase();
    const tblOk =
      !activeGhostContext.table ||
      item.baseTableName.toLowerCase() ===
        activeGhostContext.table.toLowerCase() ||
      item.tableName.toLowerCase() === activeGhostContext.table.toLowerCase();
    return dbOk && tblOk;
  }

  function handleCreateCleanupChange() {
    if (
      !canCreateChange ||
      !isCooldownValid ||
      !scanData ||
      selectedOrphans.length === 0
    ) {
      return;
    }
    const validCooldown = parsedCooldownHours!;
    const firstDb = selectedOrphans[0]!.databaseName;
    const totalBytes = selectedOrphans.reduce(
      (sum, item) => sum + Math.max(0, item.sizeBytes),
      0,
    );
    const baseTables = Array.from(
      new Set(selectedOrphans.map((item) => item.baseTableName)),
    )
      .slice(0, 3)
      .join(", ");
    const sql = buildGhostCleanupSql(selectedOrphans);
    const title = t("changeTitle", {
      count: selectedOrphans.length,
      tables: baseTables || firstDb,
    });
    const description = t("changeDescription", {
      count: selectedOrphans.length,
      cooldown: validCooldown,
      bytes: formatBytes(totalBytes),
    });

    const saved = savePendingChangeSql(sql, operatorScope, {
      source: "maintenance_ghost_cleanup",
      engine: "mysql",
      targetId: resourceId,
      database: firstDb,
      title,
      description,
      changeType: "database_ddl",
      executionKind: "managed_sql",
      executionMode: "ghost_orphan_cleanup",
      ghostCleanupDraft: {
        tables: selectedOrphans.map((item) => ({
          databaseName: item.databaseName,
          tableName: item.tableName,
        })),
        minCooldownHours: validCooldown,
        drainLargeTables: selectedOrphans.some((item) => item.requiresPreDrain),
        drainBatchSize: 2000,
        drainSleepMs: 100,
      },
    });
    if (!saved) {
      setHandoffError(t("handoffFailed"));
      return;
    }
    setHandoffError(null);
    router.push("/changes?newChange=1");
  }

  const contextTargetLabel = activeGhostContext
    ? [activeGhostContext.database, activeGhostContext.table]
        .filter(Boolean)
        .join(".")
    : "";

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      data-testid="db-maint-ghost-scanner"
      data-ghost-targeted={String(prefill?.action === "ghost_cleanup")}
      className={cn(
        "space-y-3 rounded-xl border bg-card p-4 focus:outline-none",
        prefill?.action === "ghost_cleanup"
          ? "border-rose-500/50 ring-1 ring-rose-500/20"
          : "border-border",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Ghost className="size-4 text-rose-600 dark:text-rose-400" aria-hidden />
            {t("title")}
          </h3>
          <p className="text-xs text-muted-foreground">{t("description")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <span className="text-xs text-muted-foreground">
              {t("cooldownLabel")}:
            </span>
            {COOLDOWN_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                data-testid={`db-maint-ghost-cooldown-${preset}`}
                aria-pressed={parsedCooldownHours === preset}
                onClick={() => applyCooldownValue(String(preset))}
                className={cn(
                  "h-7 cursor-pointer rounded px-2 font-mono text-[11px] font-medium transition-colors",
                  parsedCooldownHours === preset
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {preset}h
              </button>
            ))}
            <Input
              data-testid="db-maint-ghost-cooldown-input"
              aria-label={t("cooldownLabel")}
              aria-invalid={!isCooldownValid}
              type="text"
              inputMode="numeric"
              value={cooldownInput}
              onChange={(e) => applyCooldownValue(e.target.value)}
              className={cn(
                "h-7 w-16 font-mono text-xs",
                !isCooldownValid && "border-destructive focus-visible:ring-destructive",
              )}
            />
          </div>

          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="db-maint-ghost-scan-btn"
            disabled={!isCooldownValid || scanQuery.isFetching}
            onClick={() => {
              if (!isCooldownValid) return;
              void scanQuery.refetch();
            }}
          >
            <RefreshCw
              className={cn(
                "mr-1.5 size-3.5",
                scanQuery.isFetching && "animate-spin",
              )}
              aria-hidden
            />
            {scanQuery.isFetching ? t("scanning") : t("scanButton")}
          </Button>
        </div>
      </div>

      {activeGhostContext ? (
        <div
          role="status"
          data-testid="db-maint-ghost-context-filter"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-900 dark:text-rose-200"
        >
          <span>
            {t("contextFilterBadge", { target: contextTargetLabel })}
          </span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            data-testid="db-maint-ghost-clear-context-btn"
            onClick={() => setDismissedContextKey(ghostPrefillKey)}
          >
            {t("clearContextFilter")}
          </Button>
        </div>
      ) : null}

      {!isCooldownValid ? (
        <div
          role="alert"
          data-testid="db-maint-ghost-cooldown-error"
          className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <AlertTriangle className="size-4 shrink-0" aria-hidden />
          <span>{t("cooldownInvalidRange")}</span>
        </div>
      ) : null}

      {!isCooldownValid ? (
        canCreateChange ? (
          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              variant="destructive"
              data-testid="db-maint-ghost-create-change-btn"
              disabled
            >
              <Trash2 className="mr-1.5 size-3.5" aria-hidden />
              {t("createChangeButton", { count: 0 })}
            </Button>
          </div>
        ) : null
      ) : scanQuery.isPending && !scanData ? (
        <div className="space-y-2" data-testid="db-maint-ghost-loading">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : scanQuery.isError ? (
        <div
          role="alert"
          data-testid="db-maint-ghost-error"
          className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <AlertTriangle className="size-4 shrink-0" aria-hidden />
          <span>
            {scanQuery.error instanceof ApiError
              ? controlledErrorCopy(tErrors, scanQuery.error)
              : tErrors("unexpected")}
          </span>
        </div>
      ) : scanData ? (
        <>
          <div
            data-testid="db-maint-ghost-summary"
            className="grid gap-2.5 sm:grid-cols-3"
          >
            <div className="rounded-lg border border-border bg-background p-2.5">
              <p className="text-[11px] text-muted-foreground">
                {t("summary.totalOrphans")}
              </p>
              <p
                data-testid="db-maint-ghost-total"
                className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-foreground"
              >
                {scanData.totalOrphans}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-background p-2.5">
              <p className="text-[11px] text-muted-foreground">
                {t("summary.eligibleCount")}
              </p>
              <p
                data-testid="db-maint-ghost-eligible"
                className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-300"
              >
                {scanData.eligibleCount}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-background p-2.5">
              <p className="text-[11px] text-muted-foreground">
                {t("summary.reclaimableBytes")}
              </p>
              <p
                data-testid="db-maint-ghost-reclaimable"
                className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-foreground"
              >
                {formatBytes(scanData.totalReclaimableBytes)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>
              {t("scannedAt", {
                time: formatDateTime(scanData.scannedAt, locale),
              })}
            </span>
            {canCreateChange ? (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                data-testid="db-maint-ghost-create-change-btn"
                disabled={
                  !isCooldownValid ||
                  scanQuery.isFetching ||
                  selectedOrphans.length === 0
                }
                onClick={handleCreateCleanupChange}
              >
                <Trash2 className="mr-1.5 size-3.5" aria-hidden />
                {t("createChangeButton", { count: selectedOrphans.length })}
              </Button>
            ) : (
              <span className="text-xs">{t("viewerReadonlyNotice")}</span>
            )}
          </div>

          {handoffError ? (
            <div
              role="alert"
              data-testid="db-maint-ghost-handoff-error"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {handoffError}
            </div>
          ) : null}

          {scanData.items.length === 0 ? (
            <div
              data-testid="db-maint-ghost-empty"
              className="flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/5 px-3 py-3 text-xs text-emerald-800 dark:text-emerald-200"
            >
              <ShieldCheck className="size-4 shrink-0" aria-hidden />
              <span>{t("empty")}</span>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <Table data-testid="db-maint-ghost-table">
                <TableHeader>
                  <TableRow className="bg-muted/20">
                    <TableHead className="w-9">{t("columns.select")}</TableHead>
                    <TableHead>{t("columns.database")}</TableHead>
                    <TableHead>{t("columns.table")}</TableHead>
                    <TableHead>{t("columns.baseTable")}</TableHead>
                    <TableHead>{t("columns.suffix")}</TableHead>
                    <TableHead>{t("columns.rows")}</TableHead>
                    <TableHead>{t("columns.size")}</TableHead>
                    <TableHead>{t("columns.idleHours")}</TableHead>
                    <TableHead>{t("columns.safety")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {scanData.items.map((item) => {
                    const key = orphanItemKey(item);
                    const checked = selectedKeys.includes(key);
                    const isContextMatch = matchesGhostContext(item);
                    const activeReasonText = localizeReason(
                      item.activeMigrationReason,
                    );
                    const ineligibleText = localizeReason(item.ineligibleReason);
                    return (
                      <TableRow
                        key={key}
                        data-testid={`db-maint-ghost-row-${key}`}
                        data-eligible={String(item.eligibleForCleanup)}
                        data-context-match={String(isContextMatch)}
                        className={cn(isContextMatch && "bg-rose-500/8")}
                      >
                        <TableCell>
                          <input
                            type="checkbox"
                            data-testid={`db-maint-ghost-select-${key}`}
                            aria-label={t("selectTableAria", { table: key })}
                            checked={checked}
                            disabled={
                              !item.eligibleForCleanup ||
                              !isCooldownValid ||
                              scanQuery.isFetching
                            }
                            onChange={() => toggleSelection(item)}
                          />
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {item.databaseName}
                        </TableCell>
                        <TableCell className="font-mono text-xs font-medium">
                          {item.tableName}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {item.baseTableName}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className="font-mono text-[10px]"
                          >
                            _{item.suffix}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums">
                          {item.estimatedRows.toLocaleString()}
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums">
                          {formatBytes(item.sizeBytes)}
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums">
                          {Number.isFinite(item.idleHours)
                            ? t("idleHoursValue", {
                                hours: item.idleHours.toFixed(1),
                              })
                            : "—"}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1">
                            {item.activeMigrationDetected ? (
                              <Badge
                                variant="outline"
                                data-testid={`db-maint-ghost-active-badge-${key}`}
                                className="border-rose-500/50 bg-rose-500/12 text-[10px] text-rose-800 dark:text-rose-200"
                              >
                                {t("activeMigrationExcluded")}
                                {activeReasonText ? `: ${activeReasonText}` : ""}
                              </Badge>
                            ) : null}

                            {item.cooldownSatisfied ? (
                              <Badge
                                variant="outline"
                                className="gap-1 border-emerald-500/40 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-300"
                              >
                                <Clock className="size-2.5" aria-hidden />
                                {t("cooldownSatisfied", {
                                  hours: scanData.minCooldownHours,
                                })}
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className="gap-1 border-amber-500/45 bg-amber-500/10 text-[10px] text-amber-800 dark:text-amber-300"
                              >
                                <Clock className="size-2.5" aria-hidden />
                                {t("cooldownPending", {
                                  hours: scanData.minCooldownHours,
                                })}
                              </Badge>
                            )}

                            {item.requiresPreDrain ? (
                              <Badge
                                variant="secondary"
                                data-testid={`db-maint-ghost-predrain-badge-${key}`}
                                className="text-[10px]"
                              >
                                {t("preDrainBadge")}
                              </Badge>
                            ) : null}

                            {!item.eligibleForCleanup &&
                            !item.activeMigrationDetected &&
                            ineligibleText ? (
                              <span className="text-[11px] text-muted-foreground">
                                {ineligibleText}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}

export type DBDiagMaintenanceTabProps = {
  resourceId: number;
  engine: DBDiagEngine;
  canCreateChange?: boolean;
  isAdmin?: boolean;
  prefill?: DBMaintenancePrefillState;
  initialMaintenanceLock?: DBClusterMaintenanceLockResponse | null;
};

export function DBDiagMaintenanceTab({
  resourceId,
  engine,
  canCreateChange = false,
  isAdmin = false,
  prefill,
  initialMaintenanceLock = null,
}: DBDiagMaintenanceTabProps) {
  return (
    <div
      role="tabpanel"
      data-testid="db-diag-tabpanel-maintenance"
      data-engine={engine}
      className="space-y-5"
    >
      <DBClusterMaintenanceLockBanner
        resourceId={resourceId}
        initialData={initialMaintenanceLock}
      />

      <DBArchivePlannerSection
        resourceId={resourceId}
        engine={engine}
        canCreateChange={canCreateChange}
        isAdmin={isAdmin}
        prefill={prefill}
      />

      <DBGhostOrphanScannerSection
        resourceId={resourceId}
        engine={engine}
        canCreateChange={canCreateChange}
        prefill={prefill}
      />
    </div>
  );
}

export default DBDiagMaintenanceTab;
