"use client";

import { AlertTriangle, ArrowUpRight, Flame } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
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
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
  DBDiagOverviewResponse,
  DBWorkloadLagCulprit,
} from "@/types/db-diagnostics";
import {
  DBDiagCapabilityBadge,
  formatBytes,
  formatMs,
  formatPct,
} from "./db-diag-badges";
import { DBDiagEngineExtras } from "./db-diag-engine-extras";

export type DBDiagReplicationPanelProps = {
  overview: DBDiagOverviewResponse;
  writeCulprits?: readonly DBWorkloadLagCulprit[];
  onInspectTable?: (tableKey: string) => void;
};

export function DBDiagReplicationPanel({
  overview,
  writeCulprits = [],
  onInspectTable,
}: DBDiagReplicationPanelProps) {
  const t = useTranslations("dbDiagnostics.replication");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  const { replication, engine } = overview;
  const pgReplicas = replication.pgReplicas ?? [];
  const pgSlots = replication.pgSlots ?? [];
  const ticdc = replication.ticdc;
  const galera = replication.galera;

  const fmtTime = (value: string | null | undefined) =>
    value ? formatDateTime(value, locale) : "—";

  return (
    <div className="space-y-4" data-testid="db-diag-replication-section">
      <DetailPanel
        title={t("title")}
        description={t("description")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              {t("role")}: {t(`roles.${replication.role}`)}
            </Badge>
            <Badge variant="outline" className="font-mono tabular-nums">
              {t("maxLag")}: {formatMs(replication.maxLagMs)}
            </Badge>
            <DBDiagCapabilityBadge
              status={replication.status}
              testId="db-diag-replication-status-badge"
            />
          </div>
        }
      >
        <div className="space-y-5">
          {engine === "mysql" ? (
            <>
              <div className="space-y-2">
                <h3 className="text-sm font-medium text-foreground">
                  {t("channelsTitle")}
                </h3>
                {replication.channels.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t("noChannels")}
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <Table data-testid="db-diag-mysql-channels-table">
                      <TableHeader>
                        <TableRow className="bg-muted/20">
                          <TableHead>{t("columns.channel")}</TableHead>
                          <TableHead>{t("columns.source")}</TableHead>
                          <TableHead>{t("columns.ioSql")}</TableHead>
                          <TableHead>{t("columns.lag")}</TableHead>
                          <TableHead>{t("columns.errno")}</TableHead>
                          <TableHead>{t("columns.state")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {replication.channels.map((ch, idx) => (
                          <TableRow key={`${ch.channelName || "default"}-${idx}`}>
                            <TableCell className="font-mono text-xs">
                              {ch.channelName || "default"}
                            </TableCell>
                            <TableCell className="font-mono text-xs">
                              {ch.sourceHost}
                              {ch.sourcePort ? `:${ch.sourcePort}` : ""}
                            </TableCell>
                            <TableCell className="font-mono text-xs">
                              {ch.ioRunning} / {ch.sqlRunning}
                            </TableCell>
                            <TableCell className="font-mono text-xs tabular-nums">
                              {formatMs(ch.lagMs)}
                            </TableCell>
                            <TableCell className="font-mono text-xs tabular-nums">
                              {ch.lastIoErrno} / {ch.lastSqlErrno}
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline">
                                {t(`channelStates.${ch.state}`)}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>

              {replication.groupMembers.length > 0 ? (
                <div className="space-y-2">
                  <h3 className="text-sm font-medium text-foreground">
                    {t("mgrTitle")}
                  </h3>
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <Table data-testid="db-diag-mgr-table">
                      <TableHeader>
                        <TableRow className="bg-muted/20">
                          <TableHead>{t("columns.member")}</TableHead>
                          <TableHead>{t("columns.memberRole")}</TableHead>
                          <TableHead>{t("columns.state")}</TableHead>
                          <TableHead>{t("columns.txQueue")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {replication.groupMembers.map((m) => (
                          <TableRow key={`${m.memberHost}:${m.memberPort}`}>
                            <TableCell className="font-mono text-xs">{m.memberHost}:{m.memberPort}</TableCell>
                            <TableCell className="text-xs">{m.memberRole}</TableCell>
                            <TableCell className="text-xs">{m.memberState}</TableCell>
                            <TableCell className="font-mono text-xs tabular-nums">{m.txInQueue ?? "—"} / {m.txRemoteApplied ?? "—"}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              ) : null}

              {galera?.active ? (
                <div
                  data-testid="db-diag-galera-card"
                  className="rounded-lg border border-border bg-muted/20 p-3.5"
                >
                  <p className="text-sm font-medium text-foreground">
                    {t("galeraTitle")}
                  </p>
                  <dl className="mt-2 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-5">
                    <div>
                      <dt className="text-muted-foreground">
                        {t("galeraClusterSize")}
                      </dt>
                      <dd className="mt-0.5 font-mono text-sm font-semibold">
                        {galera.clusterSize ?? "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">
                        {t("galeraLocalState")}
                      </dt>
                      <dd className="mt-0.5 font-medium">
                        {galera.localStateComment || "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">
                        {t("galeraFlowControl")}
                      </dt>
                      <dd className="mt-0.5 font-mono text-sm">
                        {galera.flowControlPaused !== null
                          ? formatPct(galera.flowControlPaused * 100)
                          : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">
                        {t("galeraRecvQueue")}
                      </dt>
                      <dd className="mt-0.5 font-mono text-sm">
                        {galera.localRecvQueue ?? "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">
                        {t("galeraSendQueue")}
                      </dt>
                      <dd className="mt-0.5 font-mono text-sm">
                        {galera.localSendQueue ?? "—"}
                      </dd>
                    </div>
                  </dl>
                </div>
              ) : null}
            </>
          ) : null}

          {engine === "postgresql" ? (
            <div className="space-y-5">
              {pgReplicas.length > 0 ? (
                <div className="space-y-2">
                  <h3 className="text-sm font-medium text-foreground">
                    {t("pgReplicasTitle")}
                  </h3>
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <Table data-testid="db-diag-pg-replicas-table">
                      <TableHeader>
                        <TableRow className="bg-muted/20">
                          <TableHead>{t("columns.appName")}</TableHead>
                          <TableHead>{t("columns.state")}</TableHead>
                          <TableHead>{t("columns.syncState")}</TableHead>
                          <TableHead>{t("columns.replayLagBytes")}</TableHead>
                          <TableHead>{t("columns.lagBreakdown")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pgReplicas.map((rep, idx) => (
                          <TableRow key={`${rep.applicationName}-${idx}`}>
                            <TableCell className="font-mono text-xs">
                              {rep.applicationName || "—"}
                            </TableCell>
                            <TableCell className="text-xs">
                              <span>{rep.state}</span>
                              {rep.caughtUpIdle ? (
                                <Badge variant="secondary" className="ml-1.5 text-[10px]">
                                  {t("pgCaughtUpIdle")}
                                </Badge>
                              ) : null}
                            </TableCell>
                            <TableCell className="text-xs">
                              {rep.syncState} (p{rep.syncPriority})
                            </TableCell>
                            <TableCell className="font-mono text-xs tabular-nums">
                              {formatBytes(rep.replayLagBytes)}
                            </TableCell>
                            <TableCell className="font-mono text-xs tabular-nums">
                              {formatMs(rep.writeLagMs)} /{" "}
                              {formatMs(rep.flushLagMs)} /{" "}
                              {formatMs(rep.replayLagMs)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              ) : null}

              {replication.pgWalReceiver ? (
                <div
                  data-testid="db-diag-pg-wal-receiver"
                  className="rounded-lg border border-border bg-muted/20 p-3.5 text-xs"
                >
                  <p className="text-sm font-medium text-foreground">
                    {t("pgWalReceiverTitle")}
                  </p>
                  <dl className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <dt className="text-muted-foreground">{t("columns.state")}</dt>
                      <dd className="mt-0.5 font-mono font-medium">
                        {replication.pgWalReceiver.status}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{t("columns.source")}</dt>
                      <dd className="mt-0.5 font-mono">
                        {replication.pgWalReceiver.senderHost}
                        {replication.pgWalReceiver.senderPort
                          ? `:${replication.pgWalReceiver.senderPort}`
                          : ""}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">
                        {t("columns.replayLagBytes")}
                      </dt>
                      <dd className="mt-0.5 font-mono">
                        {formatBytes(replication.pgWalReceiver.receiveLagBytes)} /{" "}
                        {formatBytes(replication.pgWalReceiver.replayLagBytes)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{t("columns.lag")}</dt>
                      <dd className="mt-0.5 font-mono">
                        {formatMs(replication.pgWalReceiver.replayAgeMs)} (
                        {fmtTime(replication.pgWalReceiver.lastXactReplayAt)})
                      </dd>
                    </div>
                  </dl>
                </div>
              ) : null}

              <div className="space-y-2" data-testid="db-diag-pg-slots-card">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-medium text-foreground">
                    {t("pgSlotsTitle")}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge variant="outline" className="font-mono tabular-nums">
                      {t("pgInactiveSlots")}:{" "}
                      {replication.pgInactiveSlotCount ?? 0}
                    </Badge>
                    {(replication.pgCriticalInactiveSlotCount ?? 0) > 0 ? (
                      <Badge variant="destructive" className="font-mono tabular-nums">
                        {t("pgCriticalInactiveSlots")}:{" "}
                        {replication.pgCriticalInactiveSlotCount}
                      </Badge>
                    ) : null}
                    <Badge variant="outline" className="font-mono tabular-nums">
                      {t("pgMaxRetainedWal")}:{" "}
                      {formatBytes(replication.pgMaxSlotRetainedBytes)}
                    </Badge>
                    {overview.capabilities.slots ? (
                      <DBDiagCapabilityBadge status={overview.capabilities.slots} />
                    ) : null}
                  </div>
                </div>
                {pgSlots.length === 0 ? (
                  overview.detailRedactedByScope ? (
                    <p data-testid="db-diag-pg-slots-redacted" className="text-xs text-muted-foreground">
                      {t("pgSlotsRedacted")}
                    </p>
                  ) : (overview.capabilities.slots && overview.capabilities.slots !== "available") ||
                    (replication.pgInactiveSlotCount ?? 0) > 0 ||
                    (replication.pgCriticalInactiveSlotCount ?? 0) > 0 ||
                    (replication.pgMaxSlotRetainedBytes ?? 0) > 0 ? (
                    <p data-testid="db-diag-pg-slots-unavailable" className="text-xs text-muted-foreground">
                      {t("pgSlotsUnavailable")}
                    </p>
                  ) : (
                    <p data-testid="db-diag-pg-slots-empty" className="text-xs text-muted-foreground">
                      {t("pgNoSlots")}
                    </p>
                  )
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <Table data-testid="db-diag-pg-slots-table">
                      <TableHeader>
                        <TableRow className="bg-muted/20">
                          <TableHead>{t("columns.slotName")}</TableHead>
                          <TableHead>{t("columns.slotType")}</TableHead>
                          <TableHead>{t("columns.active")}</TableHead>
                          <TableHead>{t("columns.walStatus")}</TableHead>
                          <TableHead>{t("columns.retainedWal")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pgSlots.map((slot) => (
                          <TableRow key={slot.slotName}>
                            <TableCell className="font-mono text-xs">
                              {slot.slotName}
                            </TableCell>
                            <TableCell className="text-xs">
                              {slot.slotType}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={slot.active ? "secondary" : "destructive"}
                              >
                                {slot.active ? t("activeYes") : t("activeNo")}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-mono text-xs">
                              {slot.walStatus || "—"}
                            </TableCell>
                            <TableCell className="font-mono text-xs tabular-nums">
                              {formatBytes(slot.retainedWalBytes)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {engine === "tidb" && ticdc ? (
            <div className="space-y-2.5" data-testid="db-diag-ticdc-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium text-foreground">
                  {t("ticdcTitle")}
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="font-mono tabular-nums">
                    {t("maxLag")}: {formatMs(ticdc.maxLagMs)}
                  </Badge>
                  {ticdc.totalChangefeeds !== undefined ? (
                    <Badge variant="outline" className="font-mono tabular-nums">
                      {t("ticdcTotal")}: {ticdc.totalChangefeeds}
                    </Badge>
                  ) : null}
                  {(ticdc.failedOrStoppedCount ?? 0) > 0 ? (
                    <Badge variant="destructive" className="font-mono tabular-nums">
                      {t("ticdcFailed")}: {ticdc.failedOrStoppedCount}
                    </Badge>
                  ) : null}
                  <DBDiagCapabilityBadge
                    status={ticdc.status}
                    testId="db-diag-ticdc-status-badge"
                  />
                </div>
              </div>

              {(ticdc.clockSkewCount ?? 0) > 0 ? (
                <div
                  role="status"
                  data-testid="db-diag-ticdc-clock-skew-notice"
                  className="flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"
                >
                  <AlertTriangle className="size-4 shrink-0" aria-hidden />
                  <span>
                    {t("ticdcClockSkewNotice", {
                      count: ticdc.clockSkewCount ?? 0,
                    })}
                  </span>
                </div>
              ) : null}

              {ticdc.truncated ? (
                <p className="text-xs text-muted-foreground">
                  {t("ticdcTruncatedNotice")}
                </p>
              ) : null}

              {ticdc.changefeeds.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {t("ticdcNoChangefeeds")}
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <Table data-testid="db-diag-ticdc-table">
                    <TableHeader>
                      <TableRow className="bg-muted/20">
                        <TableHead>{t("columns.changefeed")}</TableHead>
                        <TableHead>{t("columns.state")}</TableHead>
                        <TableHead>{t("columns.checkpoint")}</TableHead>
                        <TableHead>{t("columns.lag")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {ticdc.changefeeds.map((cf) => (
                        <TableRow key={`${cf.namespace}:${cf.changefeedId}`}>
                          <TableCell className="font-mono text-xs">
                            {cf.changefeedId}
                            {cf.namespace ? (
                              <span className="ml-1.5 text-muted-foreground">
                                ({cf.namespace})
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-xs">
                            <Badge variant="outline">{cf.state}</Badge>
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {fmtTime(cf.checkpointPhysicalAt)}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums">
                            {formatMs(cf.lagMs)}
                            {cf.clockSkewDetected ? (
                              <Badge
                                variant="outline"
                                className="ml-1.5 border-amber-500/40 text-amber-800 dark:text-amber-300"
                              >
                                {t("ticdcClockSkew")}
                              </Badge>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          ) : null}

          {writeCulprits.length > 0 ? (
            <div
              data-testid="db-diag-replication-write-culprits"
              className="space-y-2.5 rounded-lg border border-amber-500/35 bg-amber-500/[0.06] p-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <Flame
                      className="size-4 shrink-0 text-amber-600 dark:text-amber-400"
                      aria-hidden
                    />
                    {t("writeCulprits.title")}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {t("writeCulprits.description")}
                  </p>
                </div>
              </div>

              <ul className="space-y-2">
                {writeCulprits.slice(0, 5).map((culprit) => {
                  const highSurge =
                    culprit.surgeRatio !== null && culprit.surgeRatio >= 2;
                  return (
                    <li
                      key={culprit.tableKey}
                      data-testid={`replication-culprit-${culprit.tableKey}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-semibold text-foreground">
                            {culprit.tableKey}
                          </span>
                          <Badge
                            variant="outline"
                            className="font-mono text-[10px] uppercase"
                          >
                            {culprit.dominantOp}
                          </Badge>
                          {culprit.surgeRatio !== null ? (
                            <Badge
                              variant="outline"
                              className={cn(
                                "font-mono text-[10px] tabular-nums",
                                highSurge
                                  ? "border-destructive/50 bg-destructive/15 font-semibold text-destructive"
                                  : "border-border bg-muted text-muted-foreground",
                              )}
                            >
                              {t("writeCulprits.surgeBadge", {
                                ratio: culprit.surgeRatio.toFixed(1),
                              })}
                            </Badge>
                          ) : null}
                          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                            {t("writeCulprits.writeShare", {
                              pct: culprit.writeSharePct.toFixed(1),
                            })}
                          </span>
                          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                            {t("writeCulprits.rowsAffected", {
                              rows: culprit.rowsAffected.toLocaleString(),
                            })}
                          </span>
                        </div>
                        {culprit.reason ? (
                          <p className="text-muted-foreground">
                            {culprit.reason}
                          </p>
                        ) : null}
                      </div>

                      {onInspectTable ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          data-testid={`replication-inspect-culprit-${culprit.tableKey}`}
                          onClick={() => onInspectTable(culprit.tableKey)}
                        >
                          {t("writeCulprits.inspectButton")}
                          <ArrowUpRight className="ml-1 size-3" aria-hidden />
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </div>
      </DetailPanel>

      <DBDiagEngineExtras overview={overview} />
    </div>
  );
}
