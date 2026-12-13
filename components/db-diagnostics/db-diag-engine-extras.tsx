"use client";

import { DatabaseBackup } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import type { DBDiagOverviewResponse } from "@/types/db-diagnostics";
import {
  DBDiagCapabilityBadge,
  formatPct,
  formatSec,
} from "./db-diag-badges";

export function DBDiagEngineExtras({
  overview,
}: {
  overview: DBDiagOverviewResponse;
}) {
  const t = useTranslations("dbDiagnostics.replication");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const { engine, pgBloatAndXid, tidbDdlJobs, binlogBackup } = overview;

  const fmtTime = (value: string | null | undefined) =>
    value ? formatDateTime(value, locale) : "—";

  return (
    <>
      {engine === "postgresql" && pgBloatAndXid ? (
        <DetailPanel
          title={t("pgBloatXidTitle")}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                data-testid="db-diag-pg-max-freeze-ratio"
                className="font-mono tabular-nums"
              >
                {t("pgMaxFreezeRatio")}:{" "}
                {formatPct(pgBloatAndXid.maxXidFreezeRatioPct)}
              </Badge>
              <Badge
                variant="outline"
                data-testid="db-diag-pg-max-wraparound"
                className="font-mono tabular-nums"
              >
                {t("pgMaxWraparound")}:{" "}
                {formatPct(pgBloatAndXid.maxXidWraparoundPct)}
              </Badge>
              <DBDiagCapabilityBadge status={pgBloatAndXid.status} />
            </div>
          }
        >
          <div className="space-y-5" data-testid="db-diag-pg-bloat-xid-panel">
            {pgBloatAndXid.databases.length > 0 ? (
              <div className="space-y-2">
                <h3 className="text-sm font-medium text-foreground">
                  {t("pgXidSubTitle")}
                </h3>
                <div className="overflow-x-auto rounded-lg border border-border">
                  <Table data-testid="db-diag-pg-xid-table">
                    <TableHeader>
                      <TableRow className="bg-muted/20">
                        <TableHead>{t("columns.datname")}</TableHead>
                        <TableHead>{t("columns.xidAge")}</TableHead>
                        <TableHead>{t("columns.freezeMaxAge")}</TableHead>
                        <TableHead>{t("columns.freezeRatio")}</TableHead>
                        <TableHead>{t("columns.wraparoundPct")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pgBloatAndXid.databases.map((db) => (
                        <TableRow key={db.datname}>
                          <TableCell className="font-mono text-xs font-medium">
                            {db.datname}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums">
                            {db.xidAge.toLocaleString()}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums">
                            {db.autovacuumFreezeMaxAge.toLocaleString()}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums">
                            {formatPct(db.xidFreezeRatioPct)}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums">
                            {formatPct(db.xidWraparoundPct)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            ) : null}

            <div className="space-y-2">
              <h3 className="text-sm font-medium text-foreground">
                {t("pgBloatSubTitle")}
              </h3>
              {pgBloatAndXid.deadTuplesEstimated ? (
                <p className="text-xs text-muted-foreground">
                  {t("pgEstimatedNotice")}
                </p>
              ) : null}
              {pgBloatAndXid.topDeadTupleTables.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t("pgNoBloat")}</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <Table data-testid="db-diag-pg-bloat-table">
                    <TableHeader>
                      <TableRow className="bg-muted/20">
                        <TableHead>{t("columns.table")}</TableHead>
                        <TableHead>{t("columns.deadLive")}</TableHead>
                        <TableHead>{t("columns.deadRatio")}</TableHead>
                        <TableHead>{t("columns.lastVacuum")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pgBloatAndXid.topDeadTupleTables.map((tbl) => (
                        <TableRow key={`${tbl.schemaName}.${tbl.tableName}`}>
                          <TableCell className="font-mono text-xs">
                            {tbl.schemaName}.{tbl.tableName}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums">
                            {tbl.deadTuples.toLocaleString()} /{" "}
                            {tbl.liveTuples.toLocaleString()}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums">
                            {formatPct(tbl.deadRatioPct)}
                          </TableCell>
                          <TableCell className="text-xs">
                            <div>{fmtTime(tbl.lastAutovacuum)}</div>
                            <div className="text-[11px] text-muted-foreground">
                              {fmtTime(tbl.lastVacuum)}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          </div>
        </DetailPanel>
      ) : null}

      {engine === "tidb" && tidbDdlJobs ? (
        <DetailPanel
          title={t("tidbDdlTitle")}
          actions={<DBDiagCapabilityBadge status={tidbDdlJobs.status} />}
        >
          <div data-testid="db-diag-tidb-ddl-panel">
            {tidbDdlJobs.items.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t("tidbNoDdlJobs")}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border">
                <Table data-testid="db-diag-tidb-ddl-table">
                  <TableHeader>
                    <TableRow className="bg-muted/20">
                      <TableHead>{t("columns.jobId")}</TableHead>
                      <TableHead>{t("columns.table")}</TableHead>
                      <TableHead>{t("columns.jobType")}</TableHead>
                      <TableHead>{t("columns.schemaState")}</TableHead>
                      <TableHead>{t("columns.rows")}</TableHead>
                      <TableHead>{t("columns.timeWindow")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tidbDdlJobs.items.map((job) => (
                      <TableRow key={job.jobId}>
                        <TableCell className="font-mono text-xs">
                          #{job.jobId}
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {job.dbName}.{job.tableName}
                        </TableCell>
                        <TableCell className="text-xs">{job.jobType}</TableCell>
                        <TableCell className="text-xs">
                          {job.schemaState} / {job.state}
                        </TableCell>
                        <TableCell className="font-mono text-xs tabular-nums">
                          {job.rowCount.toLocaleString()}
                        </TableCell>
                        <TableCell className="text-xs">
                          <div>{fmtTime(job.startTime)}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {fmtTime(job.endTime)}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </DetailPanel>
      ) : null}

      {binlogBackup ? (
        <DetailPanel
          title={t("binlogTitle")}
          actions={
            <DBDiagCapabilityBadge
              status={binlogBackup.status}
              testId="db-diag-binlog-status-badge"
            />
          }
        >
          <div
            data-testid="db-diag-binlog-card"
            className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="rounded-lg border border-border bg-background p-3">
              <p className="flex items-center gap-1.5 text-muted-foreground">
                <DatabaseBackup className="size-3.5" aria-hidden />
                {t("binlogTaskState")}
              </p>
              <p className="mt-1 font-mono text-sm font-semibold text-foreground">
                {binlogBackup.taskState || "—"}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {t("binlogReplStatus")}: {binlogBackup.replicationStatus || "—"}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-background p-3">
              <p className="text-muted-foreground">{t("binlogContinuous")}</p>
              <p className="mt-1 text-sm font-semibold text-foreground">
                {binlogBackup.windowContinuous === false
                  ? t("binlogContinuousNo", {
                      count: binlogBackup.windowBreakCount ?? 1,
                    })
                  : binlogBackup.windowContinuous === true
                    ? t("binlogContinuousYes")
                    : "—"}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                {t("binlogLag")}: {formatSec(binlogBackup.lagSeconds)}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-background p-3">
              <p className="text-muted-foreground">{t("binlogWindow")}</p>
              <p className="mt-1 font-mono text-[11px] text-foreground">
                {fmtTime(binlogBackup.windowStartAt)}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                → {fmtTime(binlogBackup.windowEndAt)}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-background p-3">
              <p className="text-muted-foreground">{t("binlogOpenFindings")}</p>
              <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground">
                {binlogBackup.openFindingsCount} (
                {t("binlogCriticalFindings")}:{" "}
                {binlogBackup.criticalFindingsCount})
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                {t("binlogUploadFailures")}: {binlogBackup.uploadFailureCount}
              </p>
            </div>
          </div>
        </DetailPanel>
      ) : null}
    </>
  );
}
