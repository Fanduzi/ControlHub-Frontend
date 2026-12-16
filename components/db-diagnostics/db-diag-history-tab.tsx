"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "use-intl";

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
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import {
  dbDiagnosticsQueryKeys,
  getDatabaseDiagnosticsHistory,
} from "@/services/db-diagnostics";
import type {
  DBDiagEngine,
  DBDiagSnapshotRecord,
} from "@/types/db-diagnostics";
import {
  DBDiagStatusBadge,
  formatMs,
  formatPct,
  formatSec,
} from "./db-diag-badges";

function SnapshotSparkline({
  snapshots,
  accessor,
  label,
  strokeClass,
}: {
  snapshots: readonly DBDiagSnapshotRecord[];
  accessor: (row: DBDiagSnapshotRecord) => number | null;
  label: string;
  strokeClass: string;
}) {
  const ordered = [...snapshots].reverse();
  const values = ordered.map(accessor);
  const numeric = values.filter((v): v is number => v !== null && v >= 0);
  const maxVal = numeric.length > 0 ? Math.max(...numeric, 1) : 1;
  const width = 200;
  const height = 40;
  const segments: string[] = [];
  let current: string[] = [];

  values.forEach((v, idx) => {
    if (v === null) {
      if (current.length > 0) {
        segments.push(current.join(" "));
        current = [];
      }
      return;
    }
    const x =
      values.length === 1 ? width / 2 : (idx / (values.length - 1)) * width;
    const y = height - 4 - (v / maxVal) * (height - 8);
    current.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  });
  if (current.length > 0) segments.push(current.join(" "));

  const latest = numeric.length > 0 ? numeric[numeric.length - 1] : null;

  return (
    <div className="rounded-lg border border-border bg-background p-3">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono font-semibold tabular-nums text-foreground">
          {latest === null ? "—" : latest}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-2 h-10 w-full overflow-visible"
        role="img"
        aria-label={label}
      >
        {segments.map((points, idx) => (
          <polyline
            key={idx}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className={strokeClass}
            points={points}
          />
        ))}
      </svg>
    </div>
  );
}

export function DBDiagHistoryTab({
  resourceId,
  engine,
}: {
  resourceId: number;
  engine?: DBDiagEngine;
}) {
  const t = useTranslations("dbDiagnostics.insights.history");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const historyQuery = useQuery({
    queryKey: dbDiagnosticsQueryKeys.history(resourceId, page, pageSize),
    queryFn: ({ signal }) =>
      getDatabaseDiagnosticsHistory(resourceId, { page, pageSize }, { signal }),
    retry: false,
  });

  if (historyQuery.isPending) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }
  if (historyQuery.isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {historyQuery.error instanceof ApiError
          ? controlledErrorCopy(tErrors, historyQuery.error)
          : tErrors("unexpected")}
      </p>
    );
  }
  if (!historyQuery.data || historyQuery.data.items.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("empty")}</p>;
  }

  const showPgMetrics = engine === "postgresql";

  return (
    <div className="space-y-4">
      <p className="text-xs font-medium text-muted-foreground">
        {t("trendTitle", { generation: historyQuery.data.targetGeneration })}
      </p>
      <div className="grid gap-3 md:grid-cols-3">
        <SnapshotSparkline
          snapshots={historyQuery.data.items}
          accessor={(s) => s.blockedSessions}
          label={t("blockedSeries")}
          strokeClass="text-amber-600 dark:text-amber-400"
        />
        <SnapshotSparkline
          snapshots={historyQuery.data.items}
          accessor={(s) => s.maxLockWaitMs}
          label={t("lockWaitSeries")}
          strokeClass="text-destructive"
        />
        <SnapshotSparkline
          snapshots={historyQuery.data.items}
          accessor={(s) => s.replicationLagMs}
          label={t("replLagSeries")}
          strokeClass="text-primary"
        />
      </div>

      <div className="overflow-x-auto rounded-lg border border-border">
        <Table data-testid="db-diag-history-table">
          <TableHeader>
            <TableRow className="bg-muted/20">
              <TableHead>{t("columns.capturedAt")}</TableHead>
              <TableHead>{t("columns.status")}</TableHead>
              <TableHead>{t("columns.sessions")}</TableHead>
              <TableHead>{t("columns.maxLockWait")}</TableHead>
              <TableHead>{t("columns.maxTrxAge")}</TableHead>
              <TableHead>{t("columns.replLag")}</TableHead>
              <TableHead>{t("columns.deadlockDelta")}</TableHead>
              {showPgMetrics ? (
                <TableHead>{t("columns.pgMetrics")}</TableHead>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {historyQuery.data.items.map((snap) => (
              <TableRow key={snap.id}>
                <TableCell className="text-xs whitespace-nowrap">
                  {formatDateTime(snap.capturedAt, locale)}
                </TableCell>
                <TableCell>
                  <DBDiagStatusBadge status={snap.status} />
                </TableCell>
                <TableCell className="font-mono text-xs tabular-nums">
                  {snap.activeSessions ?? "—"} / {snap.blockedSessions ?? "—"}
                </TableCell>
                <TableCell className="font-mono text-xs tabular-nums">
                  {formatMs(snap.maxLockWaitMs)}
                </TableCell>
                <TableCell className="font-mono text-xs tabular-nums">
                  {formatSec(snap.maxTrxAgeSec)}
                </TableCell>
                <TableCell className="font-mono text-xs tabular-nums">
                  {formatMs(snap.replicationLagMs)}
                </TableCell>
                <TableCell className="font-mono text-xs tabular-nums">
                  {snap.deadlockDelta ?? "—"}
                </TableCell>
                {showPgMetrics ? (
                  <TableCell className="font-mono text-xs tabular-nums">
                    {snap.pgXidFreezeRatioPct !== null ||
                    snap.pgInactiveSlotCount !== null
                      ? `${formatPct(snap.pgXidFreezeRatioPct)} / ${snap.pgInactiveSlotCount ?? "—"}`
                      : "—"}
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {historyQuery.data.pageInfo.totalPages > 1 ? (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {t("pageSummary", {
              page: historyQuery.data.pageInfo.page,
              totalPages: historyQuery.data.pageInfo.totalPages,
              total: historyQuery.data.pageInfo.totalItems,
            })}
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!historyQuery.data.pageInfo.hasPreviousPage}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              {t("prev")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!historyQuery.data.pageInfo.hasNextPage}
              onClick={() => setPage((p) => p + 1)}
            >
              {t("next")}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
