"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  Copy,
  Database,
  FilePlus2,
  PackageCheck,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import {
  savePendingChangeSql,
  savePendingQuerySql,
} from "@/lib/byoa-sql-handoff";
import { copyToClipboard } from "@/lib/clipboard";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { useRouter } from "@/lib/router";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import {
  dbDiagnosticsQueryKeys,
  getDatabasePGMaintenanceAdvisor,
} from "@/services/db-diagnostics";
import type {
  DBDiagSessionItem,
  DBRemediationAction,
  PGFreezeAgeTableItem,
  PGIdleInTxSessionItem,
  PGMaintenanceAdvisorResponse,
  PGMaintenanceSeverity,
  PGSeqScanHotspotItem,
  PGTableMaintenanceItem,
  PGUnusedIndexItem,
} from "@/types/db-diagnostics";
import {
  areRfc3339NanoInstantsEqual,
  hasValidPgSessionIdentity,
} from "./db-diag-badges";
import {
  PGFreezeAgeTablesSection,
  PGIdleInTxSection,
  PGXidRadarCard,
} from "./db-diag-pg-depth-sections";
import { DBDiagRemediationModal } from "./db-diag-remediation-modal";

export type DBDiagPGAdvisorTabProps = {
  resourceId: number;
  targetGeneration?: number;
  canCreateChange?: boolean;
  canHardTerminate?: boolean;
  environmentTier?: string | null;
  overviewRedactedByScope?: boolean;
  overviewSessions?: readonly DBDiagSessionItem[];
  remediationAvailable?: boolean;
  onRemediate?: (session: DBDiagSessionItem, mode: "soft" | "hard") => void;
};

function isHardRefusalError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return (
    error.status === 400 ||
    error.status === 401 ||
    error.status === 403 ||
    error.status === 404 ||
    error.status === 409 ||
    error.status === 422 ||
    error.code === "mfa_enrollment_required" ||
    error.code === "db_diag_target_not_found" ||
    error.code === "db_diag_target_drift" ||
    error.code === "validation_failed" ||
    error.code === "db_diag_credential_overprivileged" ||
    error.code === "db_diag_target_unsupported"
  );
}

export function formatAdvisorBytes(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) {
    return "—";
  }
  if (value < 1024) return `${Math.round(value)} B`;
  const units = ["KB", "MB", "GB", "TB"] as const;
  let size = value / 1024;
  let idx = 0;
  while (size >= 1024 && idx < units.length - 1) {
    size /= 1024;
    idx += 1;
  }
  return `${size.toFixed(size >= 100 ? 0 : 1)} ${units[idx]}`;
}

export function quotePgIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

export function buildSeqScanExplainSql(
  schemaName: string,
  tableName: string,
): string {
  const safeSchema = schemaName.trim() || "public";
  const safeTable = tableName.trim();
  return `EXPLAIN (BUFFERS) SELECT * FROM ${quotePgIdentifier(safeSchema)}.${quotePgIdentifier(safeTable)} LIMIT 50;`;
}

function buildWorkbenchHref(
  targetId: number,
  database?: string | null,
  schema?: string | null,
): string {
  const params = new URLSearchParams({ targetId: String(targetId) });
  if (database?.trim()) {
    params.set("database", database.trim());
  }
  if (schema?.trim()) {
    params.set("schema", schema.trim());
  }
  return `/query?${params.toString()}`;
}

function severityToneClass(severity: PGMaintenanceSeverity): string {
  switch (severity) {
    case "critical":
      return "border-destructive/40 bg-destructive/10 text-destructive";
    case "warning":
      return "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "healthy":
    default:
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  }
}

function normalizeAdvisorResponse(
  resp: PGMaintenanceAdvisorResponse,
): PGMaintenanceAdvisorResponse {
  return {
    ...resp,
    detailRedactedByScope: Boolean(resp.detailRedactedByScope),
    tables: Array.isArray(resp.tables) ? resp.tables : [],
    unusedIndexes: Array.isArray(resp.unusedIndexes) ? resp.unusedIndexes : [],
    seqScanHotspots: Array.isArray(resp.seqScanHotspots)
      ? resp.seqScanHotspots
      : [],
  };
}

export function DBDiagPGAdvisorTab({
  resourceId,
  targetGeneration,
  canCreateChange,
  canHardTerminate,
  environmentTier = null,
  overviewRedactedByScope = false,
  overviewSessions = [],
  remediationAvailable = true,
  onRemediate,
}: DBDiagPGAdvisorTabProps) {
  const t = useTranslations("dbDiagnostics.insights.pgMaintenance");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const router = useRouter();
  const queryClient = useQueryClient();
  const session = useOperatorSession();

  const operatorScope = deriveOperatorStorageScope(session.identity);
  const actorUserId = session.identity?.userId ?? null;
  const role = session.loading ? null : (session.identity?.role ?? null);
  const effectiveCanCreateChange =
    canCreateChange ?? (role === "admin" || role === "editor");
  const effectiveCanHardTerminate = canHardTerminate ?? role === "admin";

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [handoffError, setHandoffError] = useState<string | null>(null);
  const [localRemediationState, setLocalRemediationState] = useState<{
    actorUserId: number | null;
    resourceId: number;
    targetGeneration: number | undefined;
    session: DBDiagSessionItem;
    completedAction: DBRemediationAction | null;
  } | null>(null);

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevTargetGenRef = useRef<number | undefined>(targetGeneration);

  const advisorQuery = useQuery({
    queryKey: dbDiagnosticsQueryKeys.pgMaintenanceAdvisor(resourceId),
    queryFn: async ({ signal }) =>
      normalizeAdvisorResponse(
        await getDatabasePGMaintenanceAdvisor(resourceId, { signal }),
      ),
    retry: false,
    staleTime: 0,
  });

  useEffect(() => {
    return () => {
      void queryClient.cancelQueries({
        queryKey: dbDiagnosticsQueryKeys.pgMaintenanceAdvisor(resourceId),
      });
    };
  }, [queryClient, resourceId]);

  useEffect(() => {
    if (prevTargetGenRef.current !== targetGeneration) {
      prevTargetGenRef.current = targetGeneration;
      setHandoffError(null);
      void advisorQuery.refetch();
    }
  }, [targetGeneration, advisorQuery]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const error = advisorQuery.isError ? advisorQuery.error : null;
  const advisor =
    error && isHardRefusalError(error) ? null : (advisorQuery.data ?? null);
  const loading = advisorQuery.isPending;
  const refreshing = advisorQuery.isFetching && !advisorQuery.isPending;

  const isRedactedByScope =
    overviewRedactedByScope || advisor?.detailRedactedByScope === true;

  const isLocalRemediationValid = (() => {
    if (!localRemediationState) return false;
    if (localRemediationState.completedAction !== null) {
      return (
        localRemediationState.resourceId === resourceId &&
        localRemediationState.actorUserId === actorUserId
      );
    }
    if (localRemediationState.resourceId !== resourceId) return false;
    if (localRemediationState.actorUserId !== actorUserId) return false;
    if (localRemediationState.targetGeneration !== targetGeneration) {
      return false;
    }
    if (
      isRedactedByScope ||
      !remediationAvailable ||
      !effectiveCanHardTerminate
    ) {
      return false;
    }
    return true;
  })();

  useEffect(() => {
    if (localRemediationState && !isLocalRemediationValid) {
      setLocalRemediationState(null);
    }
  }, [localRemediationState, isLocalRemediationValid]);

  const catalogDatabase = advisor?.catalogDatabase?.trim() || null;
  const inventoryLabel = advisor?.databaseName?.trim() || null;

  async function handleCopySql(key: string, sql: string) {
    const ok = await copyToClipboard(sql);
    if (!ok) return;
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    setCopiedKey(key);
    copyTimerRef.current = setTimeout(() => {
      setCopiedKey(null);
      copyTimerRef.current = null;
    }, 1500);
  }

  function handleCreateVacuumChange(item: PGTableMaintenanceItem) {
    if (!effectiveCanCreateChange || !item.suggestedSql.trim()) return;
    const fqTable = `${item.schemaName}.${item.tableName}`;
    const saved = savePendingChangeSql(item.suggestedSql, operatorScope, {
      source: "pg_advisor",
      engine: "postgresql",
      targetId: resourceId,
      database: catalogDatabase,
      schema: item.schemaName || null,
      ...(inventoryLabel ? { inventoryLabel } : {}),
      title: t("vacuumChangeTitle", { table: fqTable }),
      executionKind: "manual",
    });
    if (!saved) {
      setHandoffError(t("handoffFailed"));
      return;
    }
    setHandoffError(null);
    router.push("/changes?newChange=1");
  }

  function handleCreateFreezeVacuumChange(item: PGFreezeAgeTableItem) {
    if (!effectiveCanCreateChange) return;
    const fqTable = `${item.schemaName}.${item.tableName}`;
    const sql =
      item.suggestedSql.trim() ||
      `VACUUM (FREEZE, ANALYZE) ${quotePgIdentifier(item.schemaName)}.${quotePgIdentifier(item.tableName)};`;
    const saved = savePendingChangeSql(sql, operatorScope, {
      source: "pg_advisor",
      engine: "postgresql",
      targetId: resourceId,
      database: catalogDatabase,
      schema: item.schemaName || null,
      ...(inventoryLabel ? { inventoryLabel } : {}),
      title: t("freezeVacuumChangeTitle", { table: fqTable }),
      executionKind: "manual",
    });
    if (!saved) {
      setHandoffError(t("handoffFailed"));
      return;
    }
    setHandoffError(null);
    router.push("/changes?newChange=1");
  }

  function handleCreateRepackChange(item: PGTableMaintenanceItem) {
    if (!effectiveCanCreateChange || !item.repackEligible) return;
    const fqTable = `${item.schemaName}.${item.tableName}`;
    const target =
      item.repackTarget?.trim() ||
      `${quotePgIdentifier(item.schemaName)}.${quotePgIdentifier(item.tableName)}`;
    const sql = `REPACK TABLE ${target};`;
    const saved = savePendingChangeSql(sql, operatorScope, {
      source: "pg_advisor",
      engine: "postgresql",
      targetId: resourceId,
      database: catalogDatabase,
      ...(inventoryLabel ? { inventoryLabel } : {}),
      schema: item.schemaName || null,
      title: t("repackChangeTitle", { table: fqTable }),
      executionKind: "managed_sql",
      executionMode: "pg_repack",
      repackTarget: target,
    });
    if (!saved) {
      setHandoffError(t("handoffFailed"));
      return;
    }
    setHandoffError(null);
    router.push("/changes?newChange=1");
  }

  function resolveIdleSessionHandle(item: PGIdleInTxSessionItem): string | null {
    if (!hasValidPgSessionIdentity(item.pid, item.backendStart)) return null;
    if (item.observationHandle?.trim()) {
      return item.observationHandle.trim();
    }
    const pidStr = String(item.pid);
    const exactMatches = overviewSessions.filter(
      (s) =>
        s.sessionId === pidStr &&
        areRfc3339NanoInstantsEqual(item.backendStart, s.backendStart),
    );
    const matchedOverviewSession =
      exactMatches.length === 1 ? exactMatches[0]! : null;
    return matchedOverviewSession?.observationHandle?.trim() || null;
  }

  function handleTerminateIdleInTxSession(item: PGIdleInTxSessionItem) {
    if (!effectiveCanHardTerminate || !remediationAvailable || refreshing) return;
    if (!hasValidPgSessionIdentity(item.pid, item.backendStart)) return;

    const pidStr = String(item.pid);
    const exactMatches = overviewSessions.filter(
      (s) =>
        s.sessionId === pidStr &&
        areRfc3339NanoInstantsEqual(item.backendStart, s.backendStart),
    );
    const matchedOverviewSession =
      exactMatches.length === 1 ? exactMatches[0]! : null;

    const resolvedHandle =
      item.observationHandle?.trim() ||
      matchedOverviewSession?.observationHandle?.trim() ||
      null;
    const resolvedSessionDbName =
      item.dbName?.trim() || matchedOverviewSession?.dbName?.trim() || "";

    const targetSession: DBDiagSessionItem = {
      ...(matchedOverviewSession ?? {
        sessionId: pidStr,
        threadId: null,
        dbUser: item.usename,
        host: "",
        dbName: resolvedSessionDbName,
        command: "idle in transaction",
        state: item.state,
        timeSec: item.idleDurationSec,
        trxId: null,
        trxAgeSec: item.xactDurationSec,
        rowsLocked: null,
        rowsModified: null,
        lockType: null,
        lockMode: null,
        lockStatus: null,
        objectSchema: null,
        objectName: null,
        indexName: null,
        blockingSessionId: null,
        isRootBlocker: item.holdingBackendXmin,
        blockedCount: 0,
        waitAgeMs: null,
        actionable: Boolean(resolvedHandle),
      }),
      sessionId: pidStr,
      dbUser: item.usename || matchedOverviewSession?.dbUser || "",
      applicationName:
        item.applicationName || matchedOverviewSession?.applicationName,
      dbName: resolvedSessionDbName,
      state: item.state || matchedOverviewSession?.state || "",
      backendStart: item.backendStart.trim(),
      timeSec: item.idleDurationSec,
      trxAgeSec: item.xactDurationSec,
      observationHandle: resolvedHandle,
    };

    if (onRemediate) {
      onRemediate(targetSession, "hard");
    } else {
      setLocalRemediationState({
        actorUserId,
        resourceId,
        targetGeneration,
        session: targetSession,
        completedAction: null,
      });
    }
  }

  function handleCreateDropIndexChange(item: PGUnusedIndexItem) {
    if (!effectiveCanCreateChange || !item.suggestedSql.trim()) return;
    const fqTable = `${item.schemaName}.${item.tableName}`;
    const saved = savePendingChangeSql(item.suggestedSql, operatorScope, {
      source: "pg_advisor",
      engine: "postgresql",
      targetId: resourceId,
      database: catalogDatabase,
      schema: item.schemaName || null,
      ...(inventoryLabel ? { inventoryLabel } : {}),
      title: t("dropIndexChangeTitle", {
        index: item.indexName,
        table: fqTable,
      }),
      executionKind: "managed_sql",
    });
    if (!saved) {
      setHandoffError(t("handoffFailed"));
      return;
    }
    setHandoffError(null);
    router.push("/changes?newChange=1");
  }

  function handleAnalyzeInWorkbench(item: PGSeqScanHotspotItem) {
    if (!catalogDatabase) return;
    const sql = buildSeqScanExplainSql(item.schemaName, item.tableName);
    const schemaName = item.schemaName?.trim() || "public";
    const saved = savePendingQuerySql(sql, operatorScope, {
      targetId: resourceId,
      engine: "postgresql",
      database: catalogDatabase,
      schema: schemaName,
    });
    if (!saved) {
      setHandoffError(t("handoffFailed"));
      return;
    }
    setHandoffError(null);
    router.push(buildWorkbenchHref(resourceId, catalogDatabase, schemaName));
  }

  function resolveErrorMessage(err: unknown): string {
    if (err instanceof ApiError) {
      if (err.code === "db_diag_unreachable") {
        return t("targetUnreachable");
      }
      return controlledErrorCopy(tErrors, err);
    }
    return tErrors("unexpected");
  }

  function resolveSeqScanGuidance(item: PGSeqScanHotspotItem): string {
    if (Number.isFinite(item.idxScan) && item.idxScan === 0) {
      return t("seqScanHotspots.guidanceNoIndexScans");
    }
    if (Number.isFinite(item.idxScan) && item.idxScan > 0) {
      return t("seqScanHotspots.guidanceSeqDominated");
    }
    return item.guidance || t("seqScanHotspots.defaultGuidance");
  }

  function formatOptionalTimestamp(ts: string | null | undefined): string {
    return ts ? formatDateTime(ts, locale) : "—";
  }

  if (loading && !advisor) {
    return (
      <div
        role="tabpanel"
        data-testid="db-diag-tabpanel-pgMaintenance"
        className="space-y-4"
      >
        <div data-testid="pg-advisor-loading" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-36 w-full" />
        </div>
      </div>
    );
  }

  if (error && !advisor) {
    return (
      <div
        role="tabpanel"
        data-testid="db-diag-tabpanel-pgMaintenance"
        className="space-y-3"
      >
        <div
          role="alert"
          data-testid="pg-advisor-error"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{resolveErrorMessage(error)}</span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="pg-advisor-retry-btn"
            onClick={() => {
              setHandoffError(null);
              void advisorQuery.refetch();
            }}
          >
            <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
            {t("retry")}
          </Button>
        </div>
      </div>
    );
  }

  if (!advisor) {
    return null;
  }

  const bloatAlertCount =
    advisor.summary.bloatWarningCount + advisor.summary.bloatCriticalCount;

  return (
    <div
      role="tabpanel"
      data-testid="db-diag-tabpanel-pgMaintenance"
      className="space-y-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-2">
          <ShieldCheck
            className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
            aria-hidden
          />
          <span>{t("safeNote")}</span>
          {advisor.databaseName ? (
            <Badge
              variant="outline"
              data-testid="pg-advisor-database-badge"
              className="gap-1 font-mono text-[11px]"
            >
              <Database className="size-3" aria-hidden />
              {advisor.databaseName}
            </Badge>
          ) : null}
          {catalogDatabase && catalogDatabase !== inventoryLabel ? (
            <Badge
              variant="secondary"
              data-testid="pg-advisor-catalog-database-badge"
              className="gap-1 font-mono text-[11px]"
            >
              {t("catalogDatabaseBadge", { database: catalogDatabase })}
            </Badge>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <span className="tabular-nums">
            {t("collectedAt", {
              time: formatDateTime(advisor.collectedAt, locale),
            })}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="pg-advisor-refresh-btn"
            disabled={refreshing}
            onClick={() => {
              setHandoffError(null);
              void advisorQuery.refetch();
            }}
          >
            <RefreshCw
              className={cn("mr-1.5 size-3.5", refreshing && "animate-spin")}
              aria-hidden
            />
            {refreshing ? t("refreshing") : t("refresh")}
          </Button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          data-testid="pg-advisor-error"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
            {resolveErrorMessage(error)}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="pg-advisor-retry-btn"
            onClick={() => {
              setHandoffError(null);
              void advisorQuery.refetch();
            }}
          >
            {t("retry")}
          </Button>
        </div>
      ) : null}

      {handoffError ? (
        <div
          role="alert"
          data-testid="pg-advisor-handoff-error"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          {handoffError}
        </div>
      ) : null}

      <div
        data-testid="pg-advisor-kpi-strip"
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="rounded-lg border border-border bg-background p-3">
          <p className="text-xs text-muted-foreground">
            {t("kpi.tablesAnalyzed")}
          </p>
          <p
            data-testid="pg-advisor-kpi-tables"
            className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground"
          >
            {advisor.summary.tablesAnalyzed.toLocaleString()}
          </p>
        </div>

        <div className="rounded-lg border border-border bg-background p-3">
          <p className="text-xs text-muted-foreground">
            {t("kpi.bloatAlerts")}
          </p>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              data-testid="pg-advisor-kpi-bloat"
              className="font-mono text-xl font-semibold tabular-nums text-foreground"
            >
              {bloatAlertCount.toLocaleString()}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {t("kpi.bloatBreakdown", {
                warning: advisor.summary.bloatWarningCount,
                critical: advisor.summary.bloatCriticalCount,
              })}
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-background p-3">
          <p className="text-xs text-muted-foreground">
            {t("kpi.unusedIndexes")}
          </p>
          <div className="mt-1 flex items-baseline gap-2">
            <span
              data-testid="pg-advisor-kpi-unused-indexes"
              className="font-mono text-xl font-semibold tabular-nums text-foreground"
            >
              {advisor.summary.unusedIndexCount.toLocaleString()}
            </span>
            <span
              data-testid="pg-advisor-kpi-reclaimable"
              className="font-mono text-xs text-muted-foreground tabular-nums"
            >
              {t("kpi.reclaimable", {
                bytes: formatAdvisorBytes(
                  advisor.summary.unusedIndexReclaimableBytes,
                ),
              })}
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-background p-3">
          <p className="text-xs text-muted-foreground">
            {t("kpi.seqScanHotspots")}
          </p>
          <p
            data-testid="pg-advisor-kpi-seq-scans"
            className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground"
          >
            {advisor.summary.seqScanHotspotCount.toLocaleString()}
          </p>
        </div>
      </div>

      {advisor.xidHealth ? (
        <PGXidRadarCard xidHealth={advisor.xidHealth} />
      ) : null}

      {advisor.idleInTxSummary ? (
        <PGIdleInTxSection
          summary={advisor.idleInTxSummary}
          isRedactedByScope={isRedactedByScope}
          canHardTerminate={effectiveCanHardTerminate}
          remediationAvailable={remediationAvailable}
          refreshing={refreshing}
          hasObservationHandle={(sess) => Boolean(resolveIdleSessionHandle(sess))}
          onTerminateSession={handleTerminateIdleInTxSession}
        />
      ) : null}

      {isRedactedByScope ? (
        <div
          role="status"
          data-testid="pg-advisor-redacted-banner"
          className="flex items-start gap-2.5 rounded-lg border border-primary/35 bg-primary/5 p-3.5 text-xs text-foreground"
        >
          <Shield className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <span>{t("redactedNotice")}</span>
        </div>
      ) : (
        <>
          {advisor.xidHealth ? (
            <PGFreezeAgeTablesSection
              tables={
                Array.isArray(advisor.xidHealth.topFreezeAgeTables)
                  ? advisor.xidHealth.topFreezeAgeTables
                  : []
              }
              formatBytes={formatAdvisorBytes}
              copiedKey={copiedKey}
              effectiveCanCreateChange={effectiveCanCreateChange}
              onCopySql={(key, sql) => void handleCopySql(key, sql)}
              onCreateFreezeVacuumChange={handleCreateFreezeVacuumChange}
            />
          ) : null}

          {/* Section 1: Dead-Tuple & Autovacuum Radar */}
          <section
            data-testid="pg-advisor-tables-section"
            className="space-y-2.5"
          >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Sparkles className="size-4 text-primary" aria-hidden />
              {t("tables.title")}
            </h3>
            <p className="text-xs text-muted-foreground">
              {t("tables.description")}
            </p>
          </div>
          {!effectiveCanCreateChange ? (
            <Badge variant="outline" className="text-[11px] font-normal">
              {t("viewerReadonlyHint")}
            </Badge>
          ) : null}
        </div>

        {advisor.tables.length === 0 ? (
          <div
            data-testid="pg-advisor-tables-empty"
            className="rounded-lg border border-dashed border-border bg-muted/15 px-4 py-6 text-center text-sm text-muted-foreground"
          >
            {t("tables.empty")}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table data-testid="pg-advisor-tables-table">
              <TableHeader>
                <TableRow className="bg-muted/20">
                  <TableHead>{t("tables.columns.table")}</TableHead>
                  <TableHead>{t("tables.columns.tuples")}</TableHead>
                  <TableHead>{t("tables.columns.deadRatio")}</TableHead>
                  <TableHead>{t("tables.columns.size")}</TableHead>
                  <TableHead>{t("tables.columns.lastMaintenance")}</TableHead>
                  <TableHead>{t("tables.columns.severity")}</TableHead>
                  <TableHead className="text-right">
                    {t("tables.columns.actions")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {advisor.tables.map((item) => {
                  const rowKey = `${item.schemaName}.${item.tableName}`;
                  const copyId = `vacuum:${rowKey}`;
                  const hasSql = item.suggestedSql.trim().length > 0;
                  return (
                    <TableRow key={rowKey}>
                      <TableCell className="font-mono text-xs font-medium">
                        {rowKey}
                      </TableCell>
                      <TableCell className="font-mono text-xs tabular-nums">
                        <span className="text-foreground">
                          {item.deadTuples.toLocaleString()}
                        </span>
                        <span className="text-muted-foreground">
                          {" "}
                          / {item.liveTuples.toLocaleString()}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-xs tabular-nums font-medium">
                        {item.deadTupleRatioPct.toFixed(1)}%
                      </TableCell>
                      <TableCell className="font-mono text-xs tabular-nums whitespace-nowrap">
                        {formatAdvisorBytes(item.tableSizeBytes)}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        <div className="space-y-0.5 whitespace-nowrap">
                          <div>
                            <span className="font-medium text-foreground/80">
                              {t("tables.lastAutovacuumLabel")}:{" "}
                            </span>
                            {formatOptionalTimestamp(item.lastAutovacuumAt)}
                          </div>
                          <div>
                            <span className="font-medium text-foreground/80">
                              {t("tables.lastVacuumLabel")}:{" "}
                            </span>
                            {formatOptionalTimestamp(item.lastVacuumAt)}
                          </div>
                          <div>
                            <span className="font-medium text-foreground/80">
                              {t("tables.lastAnalyzeLabel")}:{" "}
                            </span>
                            {formatOptionalTimestamp(item.lastAnalyzeAt)}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          data-testid={`pg-advisor-severity-${rowKey}`}
                          data-severity={item.severity}
                          className={cn(
                            "font-medium",
                            severityToneClass(item.severity),
                          )}
                        >
                          {t(`severity.${item.severity}`)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {hasSql || item.repackEligible ? (
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {hasSql ? (
                              <>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  data-testid={`pg-advisor-copy-vacuum-${rowKey}`}
                                  onClick={() =>
                                    void handleCopySql(copyId, item.suggestedSql)
                                  }
                                  className="h-7 px-2 text-xs"
                                >
                                  {copiedKey === copyId ? (
                                    <Check
                                      className="mr-1 size-3.5 text-emerald-600"
                                      aria-hidden
                                    />
                                  ) : (
                                    <Copy className="mr-1 size-3.5" aria-hidden />
                                  )}
                                  {copiedKey === copyId
                                    ? t("actions.copied")
                                    : t("actions.copySql")}
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  data-testid={`pg-advisor-vacuum-btn-${rowKey}`}
                                  disabled={!effectiveCanCreateChange}
                                  title={
                                    effectiveCanCreateChange
                                      ? item.suggestedSql
                                      : t("viewerReadonlyHint")
                                  }
                                  onClick={() => handleCreateVacuumChange(item)}
                                  className="h-7 px-2 text-xs"
                                >
                                  <FilePlus2
                                    className="mr-1 size-3.5"
                                    aria-hidden
                                  />
                                  {t("actions.createVacuumChange")}
                                </Button>
                              </>
                            ) : null}
                            {item.repackEligible ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                data-testid={`pg-advisor-repack-btn-${rowKey}`}
                                disabled={!effectiveCanCreateChange}
                                title={
                                  effectiveCanCreateChange
                                    ? item.repackTarget || rowKey
                                    : t("viewerReadonlyHint")
                                }
                                onClick={() => handleCreateRepackChange(item)}
                                className="h-7 px-2 text-xs"
                              >
                                <PackageCheck
                                  className="mr-1 size-3.5"
                                  aria-hidden
                                />
                                {t("actions.createRepackChange")}
                              </Button>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            —
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      {/* Section 2: Unused Indexes */}
      <section
        data-testid="pg-advisor-unused-indexes-section"
        className="space-y-2.5"
      >
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Trash2 className="size-4 text-amber-600 dark:text-amber-400" aria-hidden />
            {t("unusedIndexes.title")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("unusedIndexes.description")}
          </p>
        </div>

        {advisor.unusedIndexes.length === 0 ? (
          <div
            data-testid="pg-advisor-unused-indexes-empty"
            className="rounded-lg border border-dashed border-border bg-muted/15 px-4 py-6 text-center text-sm text-muted-foreground"
          >
            {t("unusedIndexes.empty")}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table data-testid="pg-advisor-unused-indexes-table">
              <TableHeader>
                <TableRow className="bg-muted/20">
                  <TableHead>{t("unusedIndexes.columns.table")}</TableHead>
                  <TableHead>{t("unusedIndexes.columns.index")}</TableHead>
                  <TableHead>{t("unusedIndexes.columns.size")}</TableHead>
                  <TableHead>{t("unusedIndexes.columns.scans")}</TableHead>
                  <TableHead className="text-right">
                    {t("unusedIndexes.columns.actions")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {advisor.unusedIndexes.map((item) => {
                  const rowKey = `${item.schemaName}.${item.indexName}`;
                  const copyId = `drop:${rowKey}`;
                  const hasSql = item.suggestedSql.trim().length > 0;
                  return (
                    <TableRow key={rowKey}>
                      <TableCell className="font-mono text-xs">
                        {item.schemaName}.{item.tableName}
                      </TableCell>
                      <TableCell className="font-mono text-xs font-medium">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{item.indexName}</span>
                          {item.isPrimary ? (
                            <Badge variant="outline" className="text-[10px]">
                              PRIMARY
                            </Badge>
                          ) : null}
                          {item.isUnique ? (
                            <Badge variant="outline" className="text-[10px]">
                              UNIQUE
                            </Badge>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs tabular-nums whitespace-nowrap">
                        {formatAdvisorBytes(item.indexSizeBytes)}
                      </TableCell>
                      <TableCell className="font-mono text-xs tabular-nums">
                        {item.idxScan.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right">
                        {hasSql ? (
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              data-testid={`pg-advisor-copy-drop-${rowKey}`}
                              onClick={() =>
                                void handleCopySql(copyId, item.suggestedSql)
                              }
                              className="h-7 px-2 text-xs"
                            >
                              {copiedKey === copyId ? (
                                <Check
                                  className="mr-1 size-3.5 text-emerald-600"
                                  aria-hidden
                                />
                              ) : (
                                <Copy className="mr-1 size-3.5" aria-hidden />
                              )}
                              {copiedKey === copyId
                                ? t("actions.copied")
                                : t("actions.copySql")}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              data-testid={`pg-advisor-drop-index-btn-${rowKey}`}
                              disabled={!effectiveCanCreateChange}
                              title={
                                effectiveCanCreateChange
                                  ? item.suggestedSql
                                  : t("viewerReadonlyHint")
                              }
                              onClick={() => handleCreateDropIndexChange(item)}
                              className="h-7 px-2 text-xs"
                            >
                              <FilePlus2
                                className="mr-1 size-3.5"
                                aria-hidden
                              />
                              {t("actions.createDropIndexChange")}
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            —
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      {/* Section 3: Sequential-Scan Hotspots */}
      <section
        data-testid="pg-advisor-seq-scans-section"
        className="space-y-2.5"
      >
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Search className="size-4 text-sky-600 dark:text-sky-400" aria-hidden />
            {t("seqScanHotspots.title")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("seqScanHotspots.description")}
          </p>
        </div>

        {advisor.seqScanHotspots.length === 0 ? (
          <div
            data-testid="pg-advisor-seq-scans-empty"
            className="rounded-lg border border-dashed border-border bg-muted/15 px-4 py-6 text-center text-sm text-muted-foreground"
          >
            {t("seqScanHotspots.empty")}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <Table data-testid="pg-advisor-seq-scans-table">
              <TableHeader>
                <TableRow className="bg-muted/20">
                  <TableHead>{t("seqScanHotspots.columns.table")}</TableHead>
                  <TableHead>
                    {t("seqScanHotspots.columns.liveTuples")}
                  </TableHead>
                  <TableHead>{t("seqScanHotspots.columns.scans")}</TableHead>
                  <TableHead>
                    {t("seqScanHotspots.columns.seqScanPct")}
                  </TableHead>
                  <TableHead>{t("seqScanHotspots.columns.size")}</TableHead>
                  <TableHead>{t("seqScanHotspots.columns.guidance")}</TableHead>
                  <TableHead className="text-right">
                    {t("seqScanHotspots.columns.actions")}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {advisor.seqScanHotspots.map((item) => {
                  const rowKey = `${item.schemaName}.${item.tableName}`;
                  return (
                    <TableRow key={rowKey}>
                      <TableCell className="font-mono text-xs font-medium">
                        {rowKey}
                      </TableCell>
                      <TableCell className="font-mono text-xs tabular-nums">
                        {item.liveTuples.toLocaleString()}
                      </TableCell>
                      <TableCell className="font-mono text-xs tabular-nums whitespace-nowrap">
                        <span>{item.seqScan.toLocaleString()}</span>
                        <span className="text-muted-foreground">
                          {" "}
                          / {item.idxScan.toLocaleString()}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-xs tabular-nums font-medium text-amber-700 dark:text-amber-300">
                        {item.seqScanPct.toFixed(1)}%
                      </TableCell>
                      <TableCell className="font-mono text-xs tabular-nums whitespace-nowrap">
                        {formatAdvisorBytes(item.tableSizeBytes)}
                      </TableCell>
                      <TableCell className="max-w-xs text-xs text-muted-foreground">
                        {resolveSeqScanGuidance(item)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!catalogDatabase}
                          title={
                            !catalogDatabase
                              ? t("actions.analyzeMissingDatabaseHint")
                              : undefined
                          }
                          data-testid={`pg-advisor-analyze-btn-${rowKey}`}
                          onClick={() => handleAnalyzeInWorkbench(item)}
                          className="h-7 px-2 text-xs"
                        >
                          <Search className="mr-1 size-3.5" aria-hidden />
                          {t("actions.analyzeInWorkbench")}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
          </section>
        </>
      )}

      {!onRemediate && localRemediationState && isLocalRemediationValid ? (
        <DBDiagRemediationModal
          open
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setLocalRemediationState(null);
          }}
          resourceId={resourceId}
          resourceName={inventoryLabel}
          engine="postgresql"
          environmentTier={environmentTier}
          session={localRemediationState.session}
          initialMode="hard"
          isAdmin={effectiveCanHardTerminate}
          onCompleted={(action) => {
            setLocalRemediationState((prev) =>
              prev ? { ...prev, completedAction: action } : null,
            );
            void queryClient.invalidateQueries({
              queryKey: dbDiagnosticsQueryKeys.pgMaintenanceAdvisor(resourceId),
            });
          }}
        />
      ) : null}
    </div>
  );
}

export default DBDiagPGAdvisorTab;
