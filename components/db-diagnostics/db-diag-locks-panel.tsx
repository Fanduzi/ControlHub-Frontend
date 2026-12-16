"use client";

import { AlertTriangle, Ban, ShieldAlert, XCircle } from "lucide-react";
import { useTranslations } from "use-intl";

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
import type {
  DBDiagLockSummary,
  DBDiagSessionItem,
} from "@/types/db-diagnostics";
import { DBDiagCapabilityBadge, formatMs, formatSec } from "./db-diag-badges";

export type DBDiagLocksPanelProps = {
  locks: DBDiagLockSummary;
  detailRedactedByScope: boolean;
  remediationAvailable: boolean;
  remediationHandlesPartial?: boolean;
  canSoftCancel: boolean;
  canHardTerminate: boolean;
  onRemediate: (session: DBDiagSessionItem, mode: "soft" | "hard") => void;
};

function formatObjectRef(
  schema: string | null,
  name: string | null,
  indexName: string | null,
): string {
  const base = [schema, name].filter(Boolean).join(".");
  if (!base && !indexName) return "—";
  if (base && indexName) return `${base} (${indexName})`;
  return base || indexName || "—";
}

function formatSessionNode(sessionId: string, instance?: string | null): string {
  return instance ? `${sessionId} @ ${instance}` : sessionId;
}

export function DBDiagLocksPanel({
  locks,
  detailRedactedByScope,
  remediationAvailable,
  remediationHandlesPartial = false,
  canSoftCancel,
  canHardTerminate,
  onRemediate,
}: DBDiagLocksPanelProps) {
  const t = useTranslations("dbDiagnostics.locks");

  const counterValue = (val: number | null) =>
    val === null || val === undefined ? "—" : String(val);

  return (
    <DetailPanel
      title={t("title")}
      description={t("description")}
      actions={
        <DBDiagCapabilityBadge
          status={locks.status}
          testId="db-diag-locks-status-badge"
        />
      }
    >
      <div className="space-y-5" data-testid="db-diag-locks-panel">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-lg border border-border bg-background px-3 py-2.5">
            <p className="text-xs text-muted-foreground">{t("activeSessions")}</p>
            <p
              data-testid="db-diag-metric-active-sessions"
              className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground"
            >
              {counterValue(locks.activeSessions)}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-background px-3 py-2.5">
            <p className="text-xs text-muted-foreground">{t("blockedSessions")}</p>
            <p
              data-testid="db-diag-metric-blocked-sessions"
              className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                (locks.blockedSessions ?? 0) > 0
                  ? "text-amber-700 dark:text-amber-300"
                  : "text-foreground"
              }`}
            >
              {counterValue(locks.blockedSessions)}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-background px-3 py-2.5">
            <p className="text-xs text-muted-foreground">{t("rootBlockers")}</p>
            <p
              data-testid="db-diag-metric-root-blockers"
              className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground"
            >
              {counterValue(locks.rootBlockerCount)}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-background px-3 py-2.5">
            <p className="text-xs text-muted-foreground">{t("maxTrxAge")}</p>
            <p
              data-testid="db-diag-metric-max-trx-age"
              className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground"
            >
              {formatSec(locks.maxTrxAgeSec)}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-background px-3 py-2.5">
            <p className="text-xs text-muted-foreground">{t("maxLockWait")}</p>
            <p
              data-testid="db-diag-metric-max-lock-wait"
              className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground"
            >
              {formatMs(locks.maxLockWaitMs)}
            </p>
          </div>
        </div>

        {locks.partialTree ? (
          <div
            role="status"
            data-testid="db-diag-partial-tree-banner"
            className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div>
              <p className="font-semibold">{t("partialTreeTitle")}</p>
              <p className="mt-0.5">{t("partialTreeDescription")}</p>
            </div>
          </div>
        ) : null}

        {remediationHandlesPartial ? (
          <p
            data-testid="db-diag-handles-partial-notice"
            className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
          >
            {t("handlesPartialNotice")}
          </p>
        ) : null}

        {detailRedactedByScope ? (
          <p
            data-testid="db-diag-locks-redacted-note"
            className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
          >
            {t("redactedSessionsEmpty")}
          </p>
        ) : (
          <>
            <div className="space-y-2">
              <h3 className="text-sm font-medium text-foreground">
                {t("blockingEdgesTitle", { count: locks.blockingWaits.length })}
              </h3>
              {locks.blockingWaits.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {t("noBlockingEdges")}
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <Table data-testid="db-diag-blocking-edges-table">
                    <TableHeader>
                      <TableRow className="bg-muted/20">
                        <TableHead>{t("columns.waiter")}</TableHead>
                        <TableHead>{t("columns.blocker")}</TableHead>
                        <TableHead>{t("columns.lock")}</TableHead>
                        <TableHead>{t("columns.object")}</TableHead>
                        <TableHead>{t("columns.waitAge")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {locks.blockingWaits.map((edge, idx) => (
                        <TableRow
                          key={`${edge.waiterSessionId}-${edge.blockerSessionId}-${idx}`}
                        >
                          <TableCell className="font-mono text-xs">
                            {formatSessionNode(
                              edge.waiterSessionId,
                              edge.waiterInstance,
                            )}
                          </TableCell>
                          <TableCell className="font-mono text-xs font-semibold text-amber-800 dark:text-amber-300">
                            {formatSessionNode(
                              edge.blockerSessionId,
                              edge.blockerInstance,
                            )}
                          </TableCell>
                          <TableCell className="text-xs">
                            {[edge.lockType, edge.lockMode]
                              .filter(Boolean)
                              .join(" / ") || "—"}
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {formatObjectRef(
                              edge.objectSchema,
                              edge.objectName,
                              edge.indexName,
                            )}
                          </TableCell>
                          <TableCell className="font-mono text-xs tabular-nums">
                            {formatMs(edge.waitAgeMs)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>

            {locks.metadataLockWaits.length > 0 ? (
              <div className="space-y-2">
                <h3 className="text-sm font-medium text-foreground">
                  {t("mdlWaitsTitle", { count: locks.metadataLockWaits.length })}
                </h3>
                <div className="overflow-x-auto rounded-lg border border-border">
                  <Table data-testid="db-diag-mdl-table">
                    <TableHeader>
                      <TableRow className="bg-muted/20">
                        <TableHead>{t("columns.sessionId")}</TableHead>
                        <TableHead>{t("columns.objectType")}</TableHead>
                        <TableHead>{t("columns.object")}</TableHead>
                        <TableHead>{t("columns.lock")}</TableHead>
                        <TableHead>{t("columns.lockDuration")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {locks.metadataLockWaits.map((mdl, idx) => (
                        <TableRow key={`${mdl.sessionId}-${mdl.objectName}-${idx}`}>
                          <TableCell className="font-mono text-xs">
                            {mdl.sessionId}
                          </TableCell>
                          <TableCell className="text-xs">{mdl.objectType}</TableCell>
                          <TableCell className="font-mono text-xs">
                            {formatObjectRef(mdl.objectSchema, mdl.objectName, null)}
                          </TableCell>
                          <TableCell className="text-xs">{mdl.lockType}</TableCell>
                          <TableCell className="text-xs">
                            {mdl.lockDuration} / {mdl.lockStatus}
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
                {t("sessionsTitle", { count: locks.sessions.length })}
              </h3>
              {locks.sessions.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t("noSessions")}</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <Table data-testid="db-diag-sessions-table">
                    <TableHeader>
                      <TableRow className="bg-muted/20">
                        <TableHead>{t("columns.sessionId")}</TableHead>
                        <TableHead>{t("columns.userHost")}</TableHead>
                        <TableHead>{t("columns.database")}</TableHead>
                        <TableHead>{t("columns.commandState")}</TableHead>
                        <TableHead>{t("columns.timeTrx")}</TableHead>
                        <TableHead>{t("columns.waitInfo")}</TableHead>
                        <TableHead className="text-right">
                          {t("columns.actions")}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {locks.sessions.map((session) => {
                        const hasHandle =
                          Boolean(session.observationHandle?.trim()) &&
                          session.actionable &&
                          remediationAvailable;
                        const blockingRef = session.blockingSessionId
                          ? formatSessionNode(
                              session.blockingSessionId,
                              session.blockingInstance,
                            )
                          : session.blockingPids && session.blockingPids.length > 0
                            ? session.blockingPids.join(", ")
                            : null;
                        const waitLabel = [
                          session.waitEventType,
                          session.waitEvent,
                        ]
                          .filter(Boolean)
                          .join(":");

                        return (
                          <TableRow
                            key={`${session.instance ?? "local"}:${session.sessionId}`}
                            data-testid={`db-diag-session-row-${session.sessionId}`}
                          >
                            <TableCell className="font-mono text-xs">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-foreground">
                                  {session.sessionId}
                                </span>
                                {session.instance ? (
                                  <span className="text-[11px] text-muted-foreground">
                                    @{session.instance}
                                  </span>
                                ) : null}
                                {session.isRootBlocker ? (
                                  <Badge
                                    variant="outline"
                                    className="border-destructive/40 bg-destructive/10 text-[10px] text-destructive"
                                  >
                                    {t("rootBlockerBadge")}
                                  </Badge>
                                ) : null}
                                {session.blockedCount > 0 ? (
                                  <Badge
                                    variant="outline"
                                    className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-800 dark:text-amber-300"
                                  >
                                    {t("blockedBadge", {
                                      count: session.blockedCount,
                                    })}
                                  </Badge>
                                ) : null}
                              </div>
                            </TableCell>
                            <TableCell className="text-xs">
                              <div className="font-medium text-foreground">
                                {session.dbUser || "—"}
                              </div>
                              <div className="font-mono text-[11px] text-muted-foreground">
                                {session.host || session.applicationName || "—"}
                              </div>
                            </TableCell>
                            <TableCell className="font-mono text-xs">
                              {session.dbName || "—"}
                            </TableCell>
                            <TableCell className="text-xs">
                              <div>{session.command || session.backendType || "—"}</div>
                              <div className="text-[11px] text-muted-foreground">
                                {session.state || "—"}
                              </div>
                            </TableCell>
                            <TableCell className="font-mono text-xs tabular-nums">
                              <div>{formatSec(session.timeSec)}</div>
                              {session.trxAgeSec !== null ? (
                                <div className="text-[11px] text-muted-foreground">
                                  trx {formatSec(session.trxAgeSec)}
                                </div>
                              ) : null}
                            </TableCell>
                            <TableCell className="text-xs">
                              {blockingRef ? (
                                <div className="font-mono text-amber-800 dark:text-amber-300">
                                  ← {blockingRef}
                                </div>
                              ) : null}
                              {waitLabel ? (
                                <div className="font-mono text-[11px] text-muted-foreground">
                                  {waitLabel}
                                </div>
                              ) : null}
                              {session.waitAgeMs !== null ? (
                                <div className="font-mono text-[11px] text-muted-foreground">
                                  {formatMs(session.waitAgeMs)}
                                </div>
                              ) : null}
                              {!blockingRef && !waitLabel && session.waitAgeMs === null
                                ? "—"
                                : null}
                            </TableCell>
                            <TableCell className="text-right">
                              {hasHandle && canSoftCancel ? (
                                <div className="flex flex-wrap justify-end gap-1.5">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    data-testid={`db-diag-cancel-query-${session.sessionId}`}
                                    onClick={() => onRemediate(session, "soft")}
                                  >
                                    <XCircle
                                      className="mr-1 size-3.5"
                                      aria-hidden
                                    />
                                    {t("cancelQuery")}
                                  </Button>
                                  {canHardTerminate ? (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      data-testid={`db-diag-terminate-session-${session.sessionId}`}
                                      className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                                      onClick={() => onRemediate(session, "hard")}
                                    >
                                      <Ban
                                        className="mr-1 size-3.5"
                                        aria-hidden
                                      />
                                      {t("terminateSession")}
                                    </Button>
                                  ) : null}
                                </div>
                              ) : (() => {
                                const readonlyReason = !canSoftCancel
                                  ? t("readonlyReasons.viewerRole")
                                  : !remediationAvailable
                                    ? t("readonlyReasons.remediationUnavailable")
                                    : !session.actionable
                                      ? t("readonlyReasons.systemOrIdle")
                                      : t("readonlyReasons.noHandle");
                                return (
                                  <div
                                    data-testid={`db-diag-readonly-reason-${session.sessionId}`}
                                    title={readonlyReason}
                                    className="inline-flex max-w-[240px] flex-col items-end gap-0.5 text-right"
                                  >
                                    <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
                                      {session.isRootBlocker ? (
                                        <ShieldAlert
                                          className="size-3.5 text-amber-600"
                                          aria-hidden
                                        />
                                      ) : null}
                                      {t("notActionable")}
                                    </span>
                                    <span className="whitespace-normal text-[11px] leading-snug text-muted-foreground/85">
                                      {readonlyReason}
                                    </span>
                                  </div>
                                );
                              })()}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </DetailPanel>
  );
}
