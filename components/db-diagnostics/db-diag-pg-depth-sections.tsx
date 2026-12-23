"use client";

import {
  Activity,
  Ban,
  Check,
  Clock,
  Copy,
  FilePlus2,
  Flame,
  Shield,
  Snowflake,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type {
  PGFreezeAgeTableItem,
  PGIdleInTxSessionItem,
  PGIdleInTxSummary,
  PGMaintenanceSeverity,
  PGXIDHealthSummary,
} from "@/types/db-diagnostics";
import { formatSec, hasValidPgSessionIdentity } from "./db-diag-badges";

function normalizeStatusSeverity(status: string | null | undefined): PGMaintenanceSeverity {
  const normalized = (status ?? "").trim().toLowerCase();
  if (normalized === "critical") return "critical";
  if (normalized === "warning" || normalized === "warn") return "warning";
  return "healthy";
}

function statusToneClass(severity: PGMaintenanceSeverity): string {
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

export function PGXidRadarCard({
  xidHealth,
}: {
  xidHealth: PGXIDHealthSummary;
}) {
  const t = useTranslations("dbDiagnostics.insights.pgMaintenance");
  const severity = normalizeStatusSeverity(xidHealth.status);

  return (
    <div
      data-testid="pg-advisor-xid-radar-card"
      className="rounded-lg border border-border bg-background p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Flame className="size-4 text-amber-600 dark:text-amber-400" aria-hidden />
          <h3 className="text-sm font-semibold text-foreground">
            {t("xidRadar.title")}
          </h3>
        </div>
        <Badge
          variant="outline"
          data-testid="pg-advisor-xid-status"
          data-severity={severity}
          className={cn("font-medium", statusToneClass(severity))}
        >
          {t(`severity.${severity}`)}
        </Badge>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {t("xidRadar.description")}
      </p>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="rounded-md border border-border/80 bg-muted/15 p-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              {t("xidRadar.xidLabel")}
            </span>
            <span
              data-testid="pg-advisor-xid-wraparound-pct"
              className="font-mono text-lg font-semibold tabular-nums text-foreground"
            >
              {xidHealth.xidWraparoundPct.toFixed(1)}%
            </span>
          </div>
          <p className="mt-1 font-mono text-[11px] tabular-nums text-muted-foreground">
            {t("xidRadar.ageBreakdown", {
              age: xidHealth.xidAge.toLocaleString(),
              maxAge: xidHealth.xidFreezeMaxAge.toLocaleString(),
            })}
          </p>
        </div>

        <div className="rounded-md border border-border/80 bg-muted/15 p-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              {t("xidRadar.mxidLabel")}
            </span>
            <span
              data-testid="pg-advisor-mxid-wraparound-pct"
              className="font-mono text-lg font-semibold tabular-nums text-foreground"
            >
              {xidHealth.mxidWraparoundPct.toFixed(1)}%
            </span>
          </div>
          <p className="mt-1 font-mono text-[11px] tabular-nums text-muted-foreground">
            {t("xidRadar.ageBreakdown", {
              age: xidHealth.mxidAge.toLocaleString(),
              maxAge: xidHealth.mxidFreezeMaxAge.toLocaleString(),
            })}
          </p>
        </div>
      </div>
    </div>
  );
}

export function PGFreezeAgeTablesSection({
  tables,
  formatBytes,
  copiedKey,
  effectiveCanCreateChange,
  onCopySql,
  onCreateFreezeVacuumChange,
}: {
  tables: readonly PGFreezeAgeTableItem[];
  formatBytes: (value: number | null | undefined) => string;
  copiedKey: string | null;
  effectiveCanCreateChange: boolean;
  onCopySql: (key: string, sql: string) => void;
  onCreateFreezeVacuumChange: (item: PGFreezeAgeTableItem) => void;
}) {
  const t = useTranslations("dbDiagnostics.insights.pgMaintenance");

  return (
    <section
      data-testid="pg-advisor-freeze-age-section"
      className="space-y-2.5"
    >
      <div>
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <Snowflake className="size-4 text-cyan-600 dark:text-cyan-400" aria-hidden />
          {t("xidRadar.topTablesTitle")}
        </h3>
        <p className="text-xs text-muted-foreground">
          {t("xidRadar.topTablesDescription")}
        </p>
      </div>

      {tables.length === 0 ? (
        <div
          data-testid="pg-advisor-freeze-age-empty"
          className="rounded-lg border border-dashed border-border bg-muted/15 px-4 py-5 text-center text-sm text-muted-foreground"
        >
          {t("xidRadar.topTablesEmpty")}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table data-testid="pg-advisor-freeze-age-table">
            <TableHeader>
              <TableRow className="bg-muted/20">
                <TableHead>{t("xidRadar.columns.table")}</TableHead>
                <TableHead>{t("xidRadar.columns.xidAge")}</TableHead>
                <TableHead>{t("xidRadar.columns.mxidAge")}</TableHead>
                <TableHead>{t("xidRadar.columns.size")}</TableHead>
                <TableHead className="text-right">
                  {t("xidRadar.columns.actions")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tables.map((item) => {
                const rowKey = `${item.schemaName}.${item.tableName}`;
                const copyId = `freeze:${rowKey}`;
                const hasSql = item.suggestedSql.trim().length > 0;
                return (
                  <TableRow key={rowKey}>
                    <TableCell className="font-mono text-xs font-medium">
                      {rowKey}
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums">
                      {item.xidAge.toLocaleString()}
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums">
                      {item.mxidAge.toLocaleString()}
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums whitespace-nowrap">
                      {formatBytes(item.tableSizeBytes)}
                    </TableCell>
                    <TableCell className="text-right">
                      {hasSql ? (
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            data-testid={`pg-advisor-copy-freeze-${rowKey}`}
                            onClick={() => onCopySql(copyId, item.suggestedSql)}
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
                            data-testid={`pg-advisor-freeze-vacuum-btn-${rowKey}`}
                            disabled={!effectiveCanCreateChange}
                            title={
                              effectiveCanCreateChange
                                ? item.suggestedSql
                                : t("viewerReadonlyHint")
                            }
                            onClick={() => onCreateFreezeVacuumChange(item)}
                            className="h-7 px-2 text-xs"
                          >
                            <FilePlus2
                              className="mr-1 size-3.5"
                              aria-hidden
                            />
                            {t("actions.createFreezeVacuumChange")}
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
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
  );
}

export function PGIdleInTxSection({
  summary,
  isRedactedByScope,
  canHardTerminate,
  remediationAvailable,
  refreshing = false,
  hasObservationHandle,
  onTerminateSession,
}: {
  summary: PGIdleInTxSummary;
  isRedactedByScope: boolean;
  canHardTerminate: boolean;
  remediationAvailable: boolean;
  refreshing?: boolean;
  hasObservationHandle?: (session: PGIdleInTxSessionItem) => boolean;
  onTerminateSession: (session: PGIdleInTxSessionItem) => void;
}) {
  const t = useTranslations("dbDiagnostics.insights.pgMaintenance");
  const severity = normalizeStatusSeverity(summary.status);
  const sessions = Array.isArray(summary.sessions) ? summary.sessions : [];
  const canTerminate = canHardTerminate && remediationAvailable && !refreshing;

  return (
    <section
      data-testid="pg-advisor-idle-in-tx-section"
      className="space-y-3 rounded-lg border border-border bg-background p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Clock className="size-4 text-rose-600 dark:text-rose-400" aria-hidden />
            {t("idleInTx.title")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("idleInTx.description")}
          </p>
        </div>
        <Badge
          variant="outline"
          data-testid="pg-advisor-idle-in-tx-status"
          data-severity={severity}
          className={cn("font-medium", statusToneClass(severity))}
        >
          {t(`severity.${severity}`)}
        </Badge>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-md border border-border/80 bg-muted/15 p-2.5">
          <p className="text-xs text-muted-foreground">
            {t("idleInTx.kpiCount")}
          </p>
          <p
            data-testid="pg-advisor-idle-in-tx-count"
            className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-foreground"
          >
            {summary.idleInTxCount.toLocaleString()}
          </p>
        </div>
        <div className="rounded-md border border-border/80 bg-muted/15 p-2.5">
          <p className="text-xs text-muted-foreground">
            {t("idleInTx.kpiMaxIdle")}
          </p>
          <p
            data-testid="pg-advisor-idle-in-tx-max-sec"
            className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-foreground"
          >
            {formatSec(summary.maxIdleInTxSec)}
          </p>
        </div>
        <div className="rounded-md border border-border/80 bg-muted/15 p-2.5">
          <p className="text-xs text-muted-foreground">
            {t("idleInTx.kpiOldestXmin")}
          </p>
          <p
            data-testid="pg-advisor-idle-in-tx-oldest-xmin"
            className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-foreground"
          >
            {formatSec(summary.oldestXminAgeSec)}
          </p>
        </div>
      </div>

      {isRedactedByScope ? (
        <div
          role="status"
          data-testid="pg-advisor-idle-in-tx-redacted"
          className="flex items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-muted-foreground"
        >
          <Shield className="size-3.5 shrink-0 text-primary" aria-hidden />
          <span>{t("idleInTx.redactedNotice")}</span>
        </div>
      ) : sessions.length === 0 ? (
        <div
          data-testid="pg-advisor-idle-in-tx-empty"
          className="rounded-md border border-dashed border-border bg-muted/15 px-4 py-5 text-center text-xs text-muted-foreground"
        >
          {t("idleInTx.empty")}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table data-testid="pg-advisor-idle-in-tx-table">
            <TableHeader>
              <TableRow className="bg-muted/20">
                <TableHead>{t("idleInTx.columns.pid")}</TableHead>
                <TableHead>{t("idleInTx.columns.userApp")}</TableHead>
                <TableHead>{t("idleInTx.columns.state")}</TableHead>
                <TableHead>{t("idleInTx.columns.duration")}</TableHead>
                <TableHead className="text-right">
                  {t("idleInTx.columns.actions")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sessions.map((sess, idx) => {
                const rowKey = `${sess.pid}:${sess.backendStart}:${idx}`;
                const hasValidIdentity = hasValidPgSessionIdentity(
                  sess.pid,
                  sess.backendStart,
                );
                const handleReady = hasObservationHandle
                  ? hasObservationHandle(sess)
                  : Boolean(sess.observationHandle?.trim());
                const rowCanTerminate =
                  canTerminate && hasValidIdentity && handleReady;
                const disabledHint = !canHardTerminate
                  ? t("idleInTx.adminOnlyTerminateHint")
                  : !remediationAvailable
                    ? t("idleInTx.remediationUnavailableHint")
                    : !hasValidIdentity
                      ? t("idleInTx.missingIdentityHint")
                      : !handleReady
                        ? t("idleInTx.missingHandleHint")
                        : refreshing
                          ? t("refreshing")
                          : undefined;
                return (
                  <TableRow
                    key={rowKey}
                    data-testid={`pg-advisor-idle-row-${sess.pid}`}
                  >
                    <TableCell className="font-mono text-xs">
                      <div className="font-semibold text-foreground">
                        {sess.pid}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {sess.backendStart || "—"}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="font-mono font-medium text-foreground">
                        {sess.usename || "—"}
                      </div>
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {sess.applicationName || "—"}
                      </div>
                      {sess.dbName?.trim() ? (
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {sess.dbName.trim()}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{sess.state || "—"}</span>
                        {sess.holdingBackendXmin ? (
                          <Badge
                            variant="outline"
                            data-testid={`pg-advisor-idle-xmin-badge-${sess.pid}`}
                            className="gap-1 border-destructive/40 bg-destructive/10 text-[10px] text-destructive"
                          >
                            <Activity className="size-3" aria-hidden />
                            {t("idleInTx.holdingXminBadge")}
                          </Badge>
                        ) : null}
                      </div>
                      {sess.queryPreview ? (
                        <p className="mt-0.5 max-w-xs truncate font-mono text-[11px] text-muted-foreground">
                          {sess.queryPreview}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums whitespace-nowrap">
                      <div>
                        {t("idleInTx.idleLabel")}: {formatSec(sess.idleDurationSec)}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {t("idleInTx.xactLabel")}: {formatSec(sess.xactDurationSec)}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      {canHardTerminate ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          data-testid={`pg-advisor-idle-terminate-btn-${sess.pid}`}
                          disabled={!rowCanTerminate}
                          title={disabledHint}
                          onClick={() => onTerminateSession(sess)}
                          className="h-7 border-destructive/40 px-2 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Ban className="mr-1 size-3.5" aria-hidden />
                          {t("idleInTx.terminateButton")}
                        </Button>
                      ) : (
                        <span
                          className="text-xs text-muted-foreground"
                          title={t("idleInTx.adminOnlyTerminateHint")}
                        >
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
  );
}
