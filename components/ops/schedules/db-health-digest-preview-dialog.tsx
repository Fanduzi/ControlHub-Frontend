"use client";

import { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  Check,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  FileText,
  Flame,
  Gauge,
  HardDrive,
  Inbox,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { formatBytes } from "@/components/db-diagnostics/db-diag-badges";
import { healthGradeToneClass } from "@/components/db-diagnostics/db-health-utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { copyToClipboard } from "@/lib/clipboard";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import { getDBHealthDigestPreview } from "@/services/schedules";
import type {
  DBHealthDigestSummary,
  DBHealthDigestTargetItem,
} from "@/types/schedules";

export type DBHealthDigestPreviewDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException
    ? err.name === "AbortError"
    : err instanceof Error && err.name === "AbortError";
}

function targetStatusBadgeClass(
  status: DBHealthDigestTargetItem["status"],
): string {
  switch (status) {
    case "critical":
    case "unreachable":
      return "border-destructive/40 bg-destructive/10 text-destructive";
    case "warning":
      return "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300";
  }
}

function formatMs(ms: number): string {
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;
  }
  return `${Math.round(ms)} ms`;
}

export function DBHealthDigestPreviewDialog({
  open,
  onOpenChange,
}: DBHealthDigestPreviewDialogProps) {
  const t = useTranslations("schedules");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  const [digest, setDigest] = useState<DBHealthDigestSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);

  const requestGenRef = useRef(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) {
      requestGenRef.current += 1;
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      setLoading(false);
      setCopied(false);
      setCopyError(false);
      return;
    }

    const controller = new AbortController();
    const gen = ++requestGenRef.current;
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setLoading(true);
    setError(null);
    setCopied(false);
    setCopyError(false);

    void getDBHealthDigestPreview({ signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted || gen !== requestGenRef.current) return;
        setDigest(res);
      })
      .catch((err: unknown) => {
        if (
          controller.signal.aborted ||
          isAbortError(err) ||
          gen !== requestGenRef.current
        ) {
          return;
        }
        if (copyTimerRef.current) {
          clearTimeout(copyTimerRef.current);
          copyTimerRef.current = null;
        }
        setDigest(null);
        setCopied(false);
        setCopyError(false);
        setError(
          err instanceof ApiError
            ? controlledErrorCopy(tErrors, err)
            : tErrors("unexpected"),
        );
      })
      .finally(() => {
        if (!controller.signal.aborted && gen === requestGenRef.current) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [open, refreshNonce, tErrors]);

  async function handleCopyMarkdown() {
    if (!digest?.markdownPreview || loading || error) return;
    setCopyError(false);
    const ok = await copyToClipboard(digest.markdownPreview);
    if (!ok) {
      setCopied(false);
      setCopyError(true);
      return;
    }
    setCopied(true);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 2000);
  }

  const pendingChanges = digest?.pendingApprovals.pendingChanges ?? 0;
  const pendingDataExports = digest?.pendingApprovals.pendingDataExports ?? 0;
  const pendingQueryAccess =
    digest?.pendingApprovals.pendingQueryAccessRequests ?? 0;
  const pendingDisclosureReveals =
    digest?.pendingApprovals.pendingDisclosureReveals ?? 0;
  const totalPendingApprovals = digest?.pendingApprovals.totalPending ?? 0;

  const totalTargets = digest?.fleetHealth.totalTargets ?? 0;
  const healthyCount = digest?.fleetHealth.healthyCount ?? 0;
  const warningCount = digest?.fleetHealth.warningCount ?? 0;
  const criticalCount = digest?.fleetHealth.criticalCount ?? 0;
  const unreachableCount = digest?.fleetHealth.unreachableCount ?? 0;
  const noSnapshotCount = digest?.fleetHealth.noSnapshotCount ?? 0;
  const isAllHealthy =
    totalTargets > 0 &&
    healthyCount === totalTargets &&
    warningCount === 0 &&
    criticalCount === 0 &&
    unreachableCount === 0 &&
    noSnapshotCount === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="db-health-digest-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-3xl"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="size-4 text-primary" aria-hidden />
            <span>{t("digestPreview.title")}</span>
          </DialogTitle>
          <DialogDescription>{t("digestPreview.description")}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div className="text-xs text-muted-foreground">
            {digest?.generatedAt ? (
              <span data-testid="db-health-digest-generated-at">
                {t("digestPreview.generatedAt", {
                  time: formatDateTime(digest.generatedAt, locale),
                })}
              </span>
            ) : (
              <span>{t("digestPreview.scopeNotice")}</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="db-health-digest-refresh"
              disabled={loading}
              onClick={() => setRefreshNonce((n) => n + 1)}
            >
              <RefreshCw
                className={`mr-1.5 size-3.5 ${loading ? "animate-spin" : ""}`}
                aria-hidden
              />
              {t("actions.refresh")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="db-health-digest-copy"
              disabled={!digest?.markdownPreview || loading || Boolean(error)}
              onClick={() => void handleCopyMarkdown()}
            >
              {copied ? (
                <Check className="mr-1.5 size-3.5 text-emerald-600" aria-hidden />
              ) : (
                <Copy className="mr-1.5 size-3.5" aria-hidden />
              )}
              {copied
                ? t("digestPreview.copiedMarkdown")
                : t("digestPreview.copyMarkdown")}
            </Button>
          </div>
        </div>

        {copyError ? (
          <p
            role="alert"
            data-testid="db-health-digest-copy-error"
            className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
          >
            {t("digestPreview.copyError")}
          </p>
        ) : null}

        {loading && !digest ? (
          <div
            className="space-y-4 py-2"
            data-testid="db-health-digest-loading"
            aria-busy="true"
          >
            <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
              <Skeleton className="h-18 w-full" />
              <Skeleton className="h-18 w-full" />
              <Skeleton className="h-18 w-full" />
              <Skeleton className="h-18 w-full" />
              <Skeleton className="h-18 w-full" />
              <Skeleton className="h-18 w-full" />
              <Skeleton className="h-18 w-full" />
            </div>
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : error ? (
          <div
            role="alert"
            data-testid="db-health-digest-error"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/35 bg-destructive/10 p-4 text-sm text-destructive"
          >
            <span>{error}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="db-health-digest-retry"
              onClick={() => setRefreshNonce((n) => n + 1)}
            >
              <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
              {t("digestPreview.retry")}
            </Button>
          </div>
        ) : digest ? (
          <div className="space-y-5" data-testid="db-health-digest-content">
            {/* Live Fleet Health & Incidents KPI Strip */}
            <div
              className="grid gap-2.5 grid-cols-2 sm:grid-cols-4"
              data-testid="db-health-digest-fleet-kpis"
            >
              <div className="rounded-lg border border-border bg-card p-3">
                <p className="text-[11px] text-muted-foreground">
                  {t("digestPreview.kpis.totalTargets")}
                </p>
                <p
                  data-testid="digest-kpi-total"
                  className="mt-1 font-mono text-xl font-semibold text-foreground tabular-nums"
                >
                  {totalTargets}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-card p-3">
                <p className="text-[11px] text-muted-foreground">
                  {t("digestPreview.kpis.healthy")}
                </p>
                <p
                  data-testid="digest-kpi-healthy"
                  className="mt-1 font-mono text-xl font-semibold text-emerald-700 tabular-nums dark:text-emerald-300"
                >
                  {healthyCount}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-card p-3">
                <p className="text-[11px] text-muted-foreground">
                  {t("digestPreview.kpis.warning")}
                </p>
                <p
                  data-testid="digest-kpi-warning"
                  className="mt-1 font-mono text-xl font-semibold text-amber-700 tabular-nums dark:text-amber-300"
                >
                  {warningCount}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-card p-3">
                <p className="text-[11px] text-muted-foreground">
                  {t("digestPreview.kpis.critical")}
                </p>
                <p
                  data-testid="digest-kpi-critical"
                  className="mt-1 font-mono text-xl font-semibold text-destructive tabular-nums"
                >
                  {criticalCount}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-card p-3">
                <p className="text-[11px] text-muted-foreground">
                  {t("digestPreview.kpis.unreachable")}
                </p>
                <p
                  data-testid="digest-kpi-unreachable"
                  className="mt-1 font-mono text-xl font-semibold text-destructive tabular-nums"
                >
                  {unreachableCount}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-card p-3">
                <p className="text-[11px] text-muted-foreground">
                  {t("digestPreview.kpis.noSnapshot")}
                </p>
                <p
                  data-testid="digest-kpi-no-snapshot"
                  className="mt-1 font-mono text-xl font-semibold text-muted-foreground tabular-nums"
                >
                  {noSnapshotCount}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-card p-3">
                <p className="text-[11px] text-muted-foreground">
                  {t("digestPreview.kpis.openIncidents")}
                </p>
                <p
                  data-testid="digest-kpi-open-incidents"
                  className="mt-1 font-mono text-xl font-semibold text-primary tabular-nums"
                >
                  {digest.openIncidentsCount}
                </p>
              </div>
            </div>

            {/* Fleet Health Profile Scores (v1.22.0 additive) */}
            {digest.healthProfileSummary ? (
              <section
                data-testid="db-health-digest-profile-summary"
                className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Gauge className="size-3.5 text-primary" aria-hidden />
                    {t("digestPreview.healthProfile.title")}
                  </h4>
                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                    {(
                      [
                        ["A", digest.healthProfileSummary.gradeA],
                        ["B", digest.healthProfileSummary.gradeB],
                        ["C", digest.healthProfileSummary.gradeC],
                        ["D", digest.healthProfileSummary.gradeD],
                        ["F", digest.healthProfileSummary.gradeF],
                      ] as const
                    ).map(([grade, count]) => (
                      <Badge
                        key={grade}
                        variant="outline"
                        data-testid={`digest-grade-chip-${grade}`}
                        className={`text-[10px] tabular-nums ${healthGradeToneClass(grade)}`}
                      >
                        {t("digestPreview.healthProfile.gradeChip", {
                          grade,
                          count,
                        })}
                      </Badge>
                    ))}
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <div className="rounded-md border border-border bg-background px-3 py-2">
                    <p className="text-[11px] text-muted-foreground">
                      {t("digestPreview.healthProfile.scoredTargets")}
                    </p>
                    <p
                      data-testid="digest-health-scored-targets"
                      className="mt-0.5 font-mono text-base font-semibold tabular-nums text-foreground"
                    >
                      {digest.healthProfileSummary.scoredTargets}
                    </p>
                  </div>
                  <div className="rounded-md border border-border bg-background px-3 py-2">
                    <p className="text-[11px] text-muted-foreground">
                      {t("digestPreview.healthProfile.averageScore")}
                    </p>
                    <p
                      data-testid="digest-health-average-score"
                      className="mt-0.5 font-mono text-base font-semibold tabular-nums text-foreground"
                    >
                      {digest.healthProfileSummary.averageScore !== null
                        ? Math.round(digest.healthProfileSummary.averageScore)
                        : "—"}
                    </p>
                  </div>
                  <div className="rounded-md border border-border bg-background px-3 py-2">
                    <p className="text-[11px] text-muted-foreground">
                      {t("digestPreview.healthProfile.degradedCount")}
                    </p>
                    <p
                      data-testid="digest-health-degraded-count"
                      className="mt-0.5 font-mono text-base font-semibold tabular-nums text-destructive"
                    >
                      {digest.healthProfileSummary.degradedCount}
                    </p>
                  </div>
                </div>
              </section>
            ) : null}

            {/* Top 24h Score Drops (v1.22.0 additive) */}
            {digest.topScoreDrops && digest.topScoreDrops.length > 0 ? (
              <section
                data-testid="db-health-digest-score-drops"
                className="space-y-2.5"
              >
                <h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <ArrowDownRight
                    className="size-3.5 text-destructive"
                    aria-hidden
                  />
                  {t("digestPreview.scoreDrops.title")}
                </h4>
                <div className="divide-y divide-border rounded-lg border border-border bg-card">
                  {digest.topScoreDrops.map((item) => (
                    <div
                      key={item.resourceId}
                      data-testid={`digest-score-drop-${item.resourceId}`}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-foreground">
                            {item.resourceName}
                          </span>
                          <Badge
                            variant="outline"
                            className="text-[10px] uppercase"
                          >
                            {item.engine}
                          </Badge>
                          {item.environmentSlug ? (
                            <Badge variant="secondary" className="text-[10px]">
                              {item.environmentSlug}
                            </Badge>
                          ) : null}
                          <Badge
                            variant="outline"
                            className={`font-mono text-[10px] ${healthGradeToneClass(item.grade)}`}
                          >
                            {item.overallScore !== null
                              ? `${item.overallScore} · ${item.grade}`
                              : item.grade}
                          </Badge>
                        </div>
                        {item.topFindingSummary ? (
                          <p className="text-[11px] text-muted-foreground">
                            {item.topFindingSummary}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="outline"
                          className="border-destructive/40 bg-destructive/10 font-mono text-[11px] text-destructive tabular-nums"
                        >
                          {t("digestPreview.scoreDrops.delta24h", {
                            delta: item.scoreDelta24h,
                          })}
                        </Badge>
                        {item.criticalFindings > 0 ? (
                          <Badge
                            variant="outline"
                            className="font-mono text-[10px] text-destructive"
                          >
                            {t("digestPreview.scoreDrops.criticalFindings", {
                              count: item.criticalFindings,
                            })}
                          </Badge>
                        ) : null}
                        <Link
                          href={`/databases/${item.resourceId}/diagnostics?tab=health`}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                        >
                          {t("digestPreview.scoreDrops.inspectHealth")}
                          <ExternalLink className="size-3" aria-hidden />
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Top Capacity Risks (v1.22.0 additive) */}
            {digest.topCapacityRisks && digest.topCapacityRisks.length > 0 ? (
              <section
                data-testid="db-health-digest-capacity-risks"
                className="space-y-2.5"
              >
                <h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <HardDrive
                    className="size-3.5 text-amber-600 dark:text-amber-400"
                    aria-hidden
                  />
                  {t("digestPreview.capacityRisks.title")}
                </h4>
                <div className="grid gap-2 sm:grid-cols-2">
                  {digest.topCapacityRisks.map((risk) => (
                    <div
                      key={risk.resourceId}
                      data-testid={`digest-capacity-risk-${risk.resourceId}`}
                      className="space-y-1.5 rounded-lg border border-border bg-card p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-foreground">
                            {risk.resourceName}
                          </span>
                          <Badge
                            variant="outline"
                            className="text-[10px] uppercase"
                          >
                            {risk.engine}
                          </Badge>
                        </div>
                        {risk.daysUntilThreshold !== null ? (
                          <Badge
                            variant="outline"
                            className="border-amber-500/45 bg-amber-500/12 font-mono text-[11px] text-amber-800 tabular-nums dark:text-amber-300"
                          >
                            {t("digestPreview.capacityRisks.runwayDays", {
                              days: risk.daysUntilThreshold,
                            })}
                          </Badge>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-muted-foreground">
                        <span>
                          {t("digestPreview.capacityRisks.currentStorage", {
                            size: formatBytes(risk.totalStorageBytes),
                          })}
                          {risk.estimatedDailyGrowthBytes !== null &&
                          risk.estimatedDailyGrowthBytes > 0
                            ? ` · ${t("digestPreview.capacityRisks.dailyGrowth", {
                                growth: formatBytes(
                                  risk.estimatedDailyGrowthBytes,
                                ),
                              })}`
                            : ""}
                        </span>
                        <Link
                          href={`/databases/${risk.resourceId}/diagnostics?tab=health`}
                          className="inline-flex items-center gap-1 font-sans text-[11px] font-medium text-primary hover:underline"
                        >
                          {t("digestPreview.capacityRisks.inspectHealth")}
                          <ExternalLink className="size-3" aria-hidden />
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {/* Pending Approvals Breakdown */}
            <section
              data-testid="db-health-digest-pending-approvals"
              className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Inbox className="size-3.5 text-primary" aria-hidden />
                  {t("digestPreview.pendingApprovals.title")}
                </h4>
                <Badge variant="secondary" className="font-mono text-[11px]">
                  {t("digestPreview.pendingApprovals.total", {
                    count: totalPendingApprovals,
                  })}
                </Badge>
              </div>
              <div className="grid gap-2 sm:grid-cols-4">
                <div className="rounded-md border border-border bg-background px-3 py-2">
                  <p className="text-[11px] text-muted-foreground">
                    {t("digestPreview.pendingApprovals.changes")}
                  </p>
                  <p
                    data-testid="digest-pending-changes"
                    className="mt-0.5 font-mono text-base font-semibold text-foreground tabular-nums"
                  >
                    {pendingChanges}
                  </p>
                </div>
                <div className="rounded-md border border-border bg-background px-3 py-2">
                  <p className="text-[11px] text-muted-foreground">
                    {t("digestPreview.pendingApprovals.dataExports")}
                  </p>
                  <p
                    data-testid="digest-pending-exports"
                    className="mt-0.5 font-mono text-base font-semibold text-foreground tabular-nums"
                  >
                    {pendingDataExports}
                  </p>
                </div>
                <div className="rounded-md border border-border bg-background px-3 py-2">
                  <p className="text-[11px] text-muted-foreground">
                    {t("digestPreview.pendingApprovals.queryAccessRequests")}
                  </p>
                  <p
                    data-testid="digest-pending-query-access"
                    className="mt-0.5 font-mono text-base font-semibold text-foreground tabular-nums"
                  >
                    {pendingQueryAccess}
                  </p>
                </div>
                <div className="rounded-md border border-border bg-background px-3 py-2">
                  <p className="text-[11px] text-muted-foreground">
                    {t("digestPreview.pendingApprovals.disclosureReveals")}
                  </p>
                  <p
                    data-testid="digest-pending-reveals"
                    className="mt-0.5 font-mono text-base font-semibold text-foreground tabular-nums"
                  >
                    {pendingDisclosureReveals}
                  </p>
                </div>
              </div>
            </section>

            {/* Top Degraded Targets */}
            <section
              data-testid="db-health-digest-degraded-targets"
              className="space-y-2.5"
            >
              <h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <ShieldAlert className="size-3.5 text-amber-600 dark:text-amber-400" aria-hidden />
                {t("digestPreview.degradedTargets.title")}
              </h4>
              {digest.topDegradedTargets.length === 0 ? (
                totalTargets === 0 ? (
                  <div
                    data-testid="digest-degraded-no-targets"
                    className="flex items-center gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2.5 text-xs text-muted-foreground"
                  >
                    <Database className="size-4 shrink-0" aria-hidden />
                    <span>{t("digestPreview.degradedTargets.noTargets")}</span>
                  </div>
                ) : isAllHealthy ? (
                  <div
                    data-testid="digest-degraded-all-healthy"
                    className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5 text-xs text-emerald-800 dark:text-emerald-200"
                  >
                    <CheckCircle2 className="size-4 shrink-0" aria-hidden />
                    <span>{t("digestPreview.degradedTargets.empty")}</span>
                  </div>
                ) : (
                  <div
                    data-testid="digest-degraded-incomplete-telemetry"
                    className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-200"
                  >
                    <AlertTriangle className="size-4 shrink-0" aria-hidden />
                    <span>
                      {t("digestPreview.degradedTargets.incompleteTelemetry", {
                        healthy: healthyCount,
                        total: totalTargets,
                        unreachable: unreachableCount,
                        noSnapshot: noSnapshotCount,
                      })}
                    </span>
                  </div>
                )
              ) : (
                <div className="space-y-2">
                  {digest.topDegradedTargets.map((target) => {
                    const targetId = target.resourceId;
                    const targetName = target.displayName;
                    const targetEnv = target.environmentName ?? "";
                    const lagSec =
                      typeof target.replicationLagMs === "number"
                        ? Number((target.replicationLagMs / 1000).toFixed(1))
                        : null;
                    const xidPct =
                      typeof target.pgXidFreezeRatioPct === "number"
                        ? target.pgXidFreezeRatioPct
                        : null;
                    const deadlocks =
                      typeof target.deadlockDelta === "number"
                        ? target.deadlockDelta
                        : null;

                    return (
                      <div
                        key={targetId}
                        data-testid={`digest-degraded-target-${targetId}`}
                        className="rounded-lg border border-border bg-card p-3 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Database
                              className="size-3.5 text-muted-foreground"
                              aria-hidden
                            />
                            <span className="text-xs font-semibold text-foreground">
                              {targetName}
                            </span>
                            <Badge variant="outline" className="text-[10px] uppercase">
                              {target.engine}
                            </Badge>
                            {targetEnv ? (
                              <Badge variant="secondary" className="text-[10px]">
                                {targetEnv}
                              </Badge>
                            ) : null}
                          </div>
                          <Badge
                            variant="outline"
                            className={`text-[11px] ${targetStatusBadgeClass(target.status)}`}
                          >
                            {target.status === "critical" ||
                            target.status === "unreachable" ? (
                              <AlertTriangle className="mr-1 size-3" aria-hidden />
                            ) : (
                              <Activity className="mr-1 size-3" aria-hidden />
                            )}
                            {t(`digestPreview.targetStatus.${target.status}`)}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap gap-1.5 text-[11px] font-mono text-muted-foreground">
                          {lagSec !== null ? (
                            <span className="rounded bg-muted px-1.5 py-0.5 tabular-nums">
                              {t("digestPreview.metrics.replicationLag", {
                                sec: lagSec,
                              })}
                            </span>
                          ) : null}
                          {typeof target.blockedSessions === "number" ? (
                            <span className="rounded bg-muted px-1.5 py-0.5 tabular-nums">
                              {t("digestPreview.metrics.blockedSessions", {
                                count: target.blockedSessions,
                              })}
                            </span>
                          ) : null}
                          {typeof target.maxLockWaitMs === "number" ? (
                            <span className="rounded bg-muted px-1.5 py-0.5 tabular-nums">
                              {t("digestPreview.metrics.maxLockWait", {
                                ms: formatMs(target.maxLockWaitMs),
                              })}
                            </span>
                          ) : null}
                          {xidPct !== null ? (
                            <span className="rounded bg-muted px-1.5 py-0.5 tabular-nums">
                              {t("digestPreview.metrics.xidWraparound", {
                                pct: xidPct.toFixed(1),
                              })}
                            </span>
                          ) : null}
                          {deadlocks !== null ? (
                            <span className="rounded bg-muted px-1.5 py-0.5 tabular-nums">
                              {t("digestPreview.metrics.deadlocks", {
                                count: deadlocks,
                              })}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Top Slow Queries */}
            <section
              data-testid="db-health-digest-slow-queries"
              className="space-y-2.5"
            >
              <h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Flame className="size-3.5 text-orange-600 dark:text-orange-400" aria-hidden />
                {t("digestPreview.slowQueries.title")}
              </h4>
              {digest.topSlowQueries.length === 0 ? (
                <p className="rounded-lg border border-border bg-muted/20 px-3 py-2.5 text-xs text-muted-foreground">
                  {t("digestPreview.slowQueries.empty")}
                </p>
              ) : (
                <div className="divide-y divide-border rounded-lg border border-border bg-card">
                  {digest.topSlowQueries.map((sq, idx) => {
                    const sqTargetId = sq.resourceId;
                    const sqTargetName = sq.displayName;
                    const sqFingerprint = sq.digestPreview || sq.digest;
                    const sqAvgMs = sq.avgLatencyMs;
                    const sqRuns = sq.countStar;
                    return (
                      <div
                        key={`${sqTargetId}-${idx}`}
                        className="space-y-1 p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-foreground">
                            {sqTargetName}
                            {sq.schemaName ? (
                              <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">
                                ({sq.schemaName})
                              </span>
                            ) : null}
                          </span>
                          <div className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                            <span>
                              {t("digestPreview.slowQueries.avgDuration", {
                                duration: formatMs(sqAvgMs),
                              })}
                            </span>
                            <span>·</span>
                            <span>
                              {t("digestPreview.slowQueries.executions", {
                                count: sqRuns,
                              })}
                            </span>
                          </div>
                        </div>
                        <pre className="overflow-x-auto rounded bg-muted/50 px-2 py-1 font-mono text-[11px] text-foreground">
                          <code>{sqFingerprint}</code>
                        </pre>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Markdown Preview */}
            <section className="space-y-2">
              <h4 className="text-xs font-semibold text-foreground">
                {t("digestPreview.markdownTitle")}
              </h4>
              <pre
                data-testid="db-health-digest-markdown"
                className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-muted/40 p-3 font-mono text-[11px] leading-relaxed text-foreground"
              >
                {digest.markdownPreview}
              </pre>
            </section>
          </div>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t("digestPreview.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default DBHealthDigestPreviewDialog;
