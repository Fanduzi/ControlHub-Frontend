"use client";

import Link from "@/lib/link";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  ArrowRightLeft,
  Download,
  GitPullRequestArrow,
  ShieldCheck,
  SquareTerminal,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { StatusBadge } from "@/components/blocks/status-badge";
import { useOptionalPendingApprovals } from "@/components/providers/pending-approvals-provider";
import { useAdminRole } from "@/lib/auth-role";
import { formatLabel } from "@/lib/format";
import { buildDatabaseOperationalSignal } from "@/lib/database-operational-signal";
import { buildStatusReasonKey } from "@/lib/diagnostic-copy";
import { hasMissingCollectorHealthObservation } from "@/lib/health-observation-guidance";
import { isActionableAttention } from "@/lib/overview-attention";
import { localizeResourceType } from "@/lib/resource-summary";
import { cn } from "@/lib/utils";
import { HEALTH_BORDER, HEALTH_METRIC_TEXT, POSTURE_BAR_COLORS } from "@/lib/severity-colors";
import type { ResourceListViewModel } from "@/types/view-models";

export type OverviewMetrics = {
  total: number;
  critical: number;
  warning: number;
  pending: number;
};

type OverviewContentProps = {
  resources: ResourceListViewModel[];
  attentionResources: ResourceListViewModel[];
  metrics?: OverviewMetrics;
  hasMissingHealthObservation?: boolean;
};

const SEVERITY_ORDER: Record<string, number> = {
  critical: 0,
  warning: 1,
  unknown: 2,
  healthy: 3,
};

function severityRank(resource: ResourceListViewModel): number {
  const healthRank = SEVERITY_ORDER[resource.healthStatus] ?? 99;
  const lifecycleBonus = resource.lifecycleStatus !== "running" ? 0 : 10;
  if (healthRank < 3) return healthRank * 100 + lifecycleBonus;

  if (
    resource.resourceType === "database_cluster" ||
    resource.resourceType === "database_instance"
  ) {
    const signal = buildDatabaseOperationalSignal(resource);
    if (signal.level === "needs_attention" || signal.level === "critical") {
      return 150;
    }
  }

  return healthRank * 100 + lifecycleBonus;
}

function computeMetrics(resources: ResourceListViewModel[]): OverviewMetrics {
  return {
    total: resources.length,
    critical: resources.filter(
      (r) => r.healthStatus === "critical",
    ).length,
    warning: resources.filter((r) => r.healthStatus === "warning").length,
    pending: resources.filter(isActionableAttention).length,
  };
}

function buildAttentionReason(
  resource: ResourceListViewModel,
  t: ReturnType<typeof useTranslations>,
  locale: string,
): string {
  if (
    resource.resourceType === "database_cluster" ||
    resource.resourceType === "database_instance"
  ) {
    const signal = buildDatabaseOperationalSignal(resource);
    if (signal.reason === "cluster_member_critical" && signal.memberCount != null) {
      return t("pages.overview.attention.databaseMemberSignal", {
        count: signal.memberCount,
        status: t("tables.databases.signalCritical"),
      });
    }
    if (signal.reason === "cluster_member_warning" && signal.memberCount != null) {
      return t("pages.overview.attention.databaseMemberSignal", {
        count: signal.memberCount,
        status: t("tables.databases.signalNeedsAttention"),
      });
    }
    if (signal.reason === "cluster_member_lifecycle" && signal.memberCount != null) {
      return t("pages.overview.attention.databaseMemberSignal", {
        count: signal.memberCount,
        status: t("pages.overview.attention.lifecycleAbnormal"),
      });
    }
  }

  const reasons: string[] = [];

  function localizeStatusReason(field: "healthStatus" | "lifecycleStatus", value: string) {
    const { fallbackKey, fieldKey, valueKey } = buildStatusReasonKey(field, value);
    if (t.has(fallbackKey)) return t(fallbackKey);
    return t("diagnostics.reasonFallback", {
      field: t(fieldKey),
      value: t.has(valueKey) ? t(valueKey) : formatLabel(value),
    });
  }

  if (resource.healthStatus === "critical" || resource.healthStatus === "warning") {
    reasons.push(localizeStatusReason("healthStatus", resource.healthStatus));
  }
  if (
    resource.lifecycleStatus !== "running" &&
    resource.lifecycleStatus !== "unknown"
  ) {
    reasons.push(localizeStatusReason("lifecycleStatus", resource.lifecycleStatus));
  }
  const separator = locale.startsWith("zh") ? "，" : ", ";
  return reasons.join(separator) || t("statusValues.unknown");
}

function attentionRowColor(resource: ResourceListViewModel): string {
  return HEALTH_BORDER[resource.healthStatus] ?? HEALTH_BORDER[resource.lifecycleStatus] ?? "";
}

const ATTENTION_PAGE_SIZE = 10;

export function OverviewContent({
  resources,
  attentionResources,
  metrics: metricsOverride,
  hasMissingHealthObservation: missingHealthOverride,
}: OverviewContentProps) {
  const t = useTranslations();
  const locale = useLocale();
  const isAdmin = useAdminRole();
  const pendingApprovals = useOptionalPendingApprovals();
  const [isAttentionExpanded, setIsAttentionExpanded] = useState(false);

  const missingHealthObservation =
    missingHealthOverride ?? hasMissingCollectorHealthObservation(resources);

  const metrics = useMemo(
    () => metricsOverride ?? computeMetrics(resources),
    [metricsOverride, resources],
  );

  const actionableAttention = useMemo(
    () =>
      [...attentionResources]
        .filter(isActionableAttention)
        .sort((a, b) => severityRank(a) - severityRank(b)),
    [attentionResources],
  );

  const visibleAttention = isAttentionExpanded
    ? actionableAttention
    : actionableAttention.slice(0, ATTENTION_PAGE_SIZE);
  const hasMoreAttention = actionableAttention.length > ATTENTION_PAGE_SIZE;

  const otherPending = Math.max(
    0,
    metrics.pending - metrics.critical - metrics.warning,
  );
  const barTotal = metrics.critical + metrics.warning + otherPending;
  const barRemainder = Math.max(0, metrics.total - barTotal);

  const adminPendingTotal = pendingApprovals?.totalActionable ?? 0;
  const devPendingChanges = pendingApprovals?.pendingChanges ?? 0;
  const devExportsCount =
    (pendingApprovals?.pendingDataExports ?? 0) +
    (pendingApprovals?.readyDataExports ?? 0);
  const devQueryAccessCount = pendingApprovals?.pendingQueryAccess ?? 0;
  const devActiveTotal =
    devPendingChanges + devExportsCount + devQueryAccessCount;
  const devPrimaryRequestsHref =
    devPendingChanges > 0
      ? "/changes?status=pending_approval"
      : devExportsCount > 0
        ? "/query/exports"
        : devQueryAccessCount > 0
          ? "/settings/query-approvals"
          : "/changes";

  return (
    <div className="space-y-6">
      {isAdmin === true ? (
        <DetailPanel
          title={t("pages.overview.roleInbox.adminTitle")}
          description={t("pages.overview.roleInbox.adminDescription")}
          actions={
            adminPendingTotal > 0 ? (
              <span
                data-testid="overview-admin-pending-total"
                className="inline-flex items-center rounded-full bg-amber-500/15 px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-amber-700 dark:text-amber-300"
              >
                {t("pages.overview.roleInbox.pendingBadge", {
                  count: adminPendingTotal,
                })}
              </span>
            ) : null
          }
        >
          <div
            data-testid="overview-admin-pending-inbox"
            className="grid gap-3 sm:grid-cols-3"
          >
            <Link
              href="/changes?status=pending_approval"
              className="group flex items-center justify-between rounded-lg border border-border bg-background px-4 py-3 transition-colors hover:border-primary/40 hover:bg-muted/40"
            >
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <GitPullRequestArrow className="size-3.5 text-primary" aria-hidden />
                  {t("pages.overview.roleInbox.sqlChanges")}
                </p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
                  {pendingApprovals?.pendingChanges ?? 0}
                </p>
              </div>
              <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
            </Link>

            <Link
              href="/query/exports?status=pending_approval"
              className="group flex items-center justify-between rounded-lg border border-border bg-background px-4 py-3 transition-colors hover:border-primary/40 hover:bg-muted/40"
            >
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Download className="size-3.5 text-primary" aria-hidden />
                  {t("pages.overview.roleInbox.dataExports")}
                </p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
                  {pendingApprovals?.pendingDataExports ?? 0}
                </p>
              </div>
              <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
            </Link>

            <Link
              href="/settings/query-approvals?status=pending"
              className="group flex items-center justify-between rounded-lg border border-border bg-background px-4 py-3 transition-colors hover:border-primary/40 hover:bg-muted/40"
            >
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <ShieldCheck className="size-3.5 text-primary" aria-hidden />
                  {t("pages.overview.roleInbox.queryAccess")}
                </p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
                  {pendingApprovals?.pendingQueryAccess ?? 0}
                </p>
              </div>
              <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
            </Link>
          </div>
        </DetailPanel>
      ) : isAdmin === false ? (
        <DetailPanel
          title={t("pages.overview.roleInbox.developerTitle")}
          description={t("pages.overview.roleInbox.developerDescription")}
          actions={
            <div className="flex flex-wrap items-center gap-1.5">
              {devPendingChanges > 0 ? (
                <Link
                  href="/changes?status=pending_approval"
                  data-testid="overview-developer-active-changes"
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                >
                  <span>{t("pages.overview.roleInbox.sqlChanges")}</span>
                  <span className="font-mono font-semibold tabular-nums text-primary">
                    {devPendingChanges}
                  </span>
                </Link>
              ) : null}
              {devExportsCount > 0 ? (
                <Link
                  href="/query/exports"
                  data-testid="overview-developer-active-exports"
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                >
                  <span>{t("pages.overview.roleInbox.dataExports")}</span>
                  <span className="font-mono font-semibold tabular-nums text-primary">
                    {devExportsCount}
                  </span>
                </Link>
              ) : null}
              {devQueryAccessCount > 0 ? (
                <Link
                  href="/settings/query-approvals"
                  data-testid="overview-developer-active-query-access"
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                >
                  <span>{t("pages.overview.roleInbox.queryAccess")}</span>
                  <span className="font-mono font-semibold tabular-nums text-primary">
                    {devQueryAccessCount}
                  </span>
                </Link>
              ) : null}
              {devActiveTotal === 0 ? (
                <Link
                  href={devPrimaryRequestsHref}
                  data-testid="overview-developer-active-requests"
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-0.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                >
                  <span>{t("pages.overview.roleInbox.myActiveRequests")}</span>
                  <span className="font-mono font-semibold tabular-nums text-primary">
                    0
                  </span>
                </Link>
              ) : null}
            </div>
          }
        >
          <div
            data-testid="overview-developer-quick-access"
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <Link
              href="/query"
              className="group flex items-center justify-between rounded-lg border border-border bg-background px-3.5 py-3 transition-colors hover:border-primary/40 hover:bg-muted/40"
            >
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                  <SquareTerminal className="size-4 text-primary" aria-hidden />
                  {t("navigation.query.title")}
                </p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {t("pages.overview.roleInbox.quickQueryHint")}
                </p>
              </div>
              <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
            </Link>

            <Link
              href="/databases/schema-diff"
              className="group flex items-center justify-between rounded-lg border border-border bg-background px-3.5 py-3 transition-colors hover:border-primary/40 hover:bg-muted/40"
            >
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                  <ArrowRightLeft className="size-4 text-primary" aria-hidden />
                  {t("navigation.schemaDiff.title")}
                </p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {t("pages.overview.roleInbox.quickSchemaDiffHint")}
                </p>
              </div>
              <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
            </Link>

            <Link
              href="/query/exports"
              className="group flex items-center justify-between rounded-lg border border-border bg-background px-3.5 py-3 transition-colors hover:border-primary/40 hover:bg-muted/40"
            >
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                  <Download className="size-4 text-primary" aria-hidden />
                  {t("navigation.dataExports.title")}
                </p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {t("pages.overview.roleInbox.quickExportsHint")}
                </p>
              </div>
              <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
            </Link>

            <Link
              href="/changes"
              className="group flex items-center justify-between rounded-lg border border-border bg-background px-3.5 py-3 transition-colors hover:border-primary/40 hover:bg-muted/40"
            >
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                  <GitPullRequestArrow className="size-4 text-primary" aria-hidden />
                  {t("pages.overview.roleInbox.newSqlChange")}
                </p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {t("pages.overview.roleInbox.quickChangesHint")}
                </p>
              </div>
              <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
            </Link>
          </div>
        </DetailPanel>
      ) : null}

      {/* Posture: 4-column segmented grid + proportional bar */}
      <DetailPanel
        title={t("pages.overview.posture.title")}
        description={t("pages.overview.posture.description")}
      >
        <div className="grid grid-cols-2 rounded-lg border border-border divide-x divide-border overflow-hidden sm:grid-cols-4 divide-y sm:divide-y-0">
          <div className="bg-background px-4 py-4 border-l-2 border-l-primary">
            <p className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
              {t("pages.overview.posture.total")}
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
              {metrics.total}
            </p>
          </div>
          <div className="bg-background px-4 py-4 border-l-2 border-l-rose-500">
            <p className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
              {t("pages.overview.posture.critical")}
            </p>
            <p className={`mt-1 text-2xl font-semibold tabular-nums ${HEALTH_METRIC_TEXT.critical}`}>
              {metrics.critical}
            </p>
          </div>
          <div className="bg-background px-4 py-4 border-l-2 border-l-amber-500 dark:border-l-amber-400">
            <p className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
              {t("pages.overview.posture.warning")}
            </p>
            <p className={`mt-1 text-2xl font-semibold tabular-nums ${HEALTH_METRIC_TEXT.warning}`}>
              {metrics.warning}
            </p>
          </div>
          <div className="bg-background px-4 py-4 border-l-2 border-l-sky-500">
            <p className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
              {t("pages.overview.posture.pending")}
            </p>
            <p className={`mt-1 text-2xl font-semibold tabular-nums ${HEALTH_METRIC_TEXT.pending}`}>
              {metrics.pending}
            </p>
          </div>
        </div>

        {barTotal > 0 && metrics.total > 0 && (
          <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                POSTURE_BAR_COLORS.critical,
                "min-w-0 basis-0 transition-[flex-grow] duration-[var(--motion-enter-standard)] ease-[var(--ease-out-fluid)]",
              )}
              style={{ flexGrow: metrics.critical }}
            />
            <div
              className={cn(
                POSTURE_BAR_COLORS.warning,
                "min-w-0 basis-0 transition-[flex-grow] duration-[var(--motion-enter-standard)] ease-[var(--ease-out-fluid)]",
              )}
              style={{ flexGrow: metrics.warning }}
            />
            <div
              className={cn(
                POSTURE_BAR_COLORS.pending,
                "min-w-0 basis-0 transition-[flex-grow] duration-[var(--motion-enter-standard)] ease-[var(--ease-out-fluid)]",
              )}
              style={{ flexGrow: otherPending }}
            />
            <div
              aria-hidden="true"
              className="min-w-0 basis-0 transition-[flex-grow] duration-[var(--motion-enter-standard)] ease-[var(--ease-out-fluid)]"
              style={{ flexGrow: barRemainder }}
            />
          </div>
        )}
      </DetailPanel>

      {missingHealthObservation && (
        <p
          data-testid="health-observation-hint"
          className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground"
        >
          {t("pages.overview.healthObservationHint")}
        </p>
      )}

      {/* Attention queue */}
      {metrics.total === 0 ? (
        <div
          data-testid="overview-empty-workspace-cta"
          className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground"
        >
          <p className="font-medium text-foreground">
            {t("pages.overview.emptyWorkspace.title")}
          </p>
          <p className="max-w-md text-xs text-muted-foreground">
            {t("pages.overview.emptyWorkspace.description")}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {isAdmin === true ? (
              <Link
                href="/settings/onboarding"
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
              >
                {t("pages.overview.emptyWorkspace.onboardingCta")}
                <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            ) : null}
            <Link
              href="/resources"
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              {t("pages.overview.emptyWorkspace.resourcesCta")}
            </Link>
          </div>
        </div>
      ) : visibleAttention.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border px-4 py-3 text-center text-sm text-muted-foreground">
          {missingHealthObservation
            ? t("pages.overview.attention.unknownHealthEmpty")
            : t("pages.overview.attention.emptyDescription")}
        </div>
      ) : (
        <DetailPanel
          title={t("pages.overview.attention.title")}
          description={t("pages.overview.attention.description")}
        >
          <div className="overflow-x-auto">
            <table
              id="overview-attention-table"
              className="w-full text-sm"
              aria-label={t("pages.overview.attention.title")}
            >
              <thead>
                <tr className="border-b border-border text-left">
                  <th scope="col" className="px-3 py-2 text-xs font-medium uppercase tracking-[0.1em] text-muted-foreground">
                    {t("common.fields.resource")}
                  </th>
                  <th scope="col" className="px-3 py-2 text-xs font-medium uppercase tracking-[0.1em] text-muted-foreground">
                    {t("common.fields.resourceType")}
                  </th>
                  <th scope="col" className="px-3 py-2 text-xs font-medium uppercase tracking-[0.1em] text-muted-foreground">
                    {t("common.fields.environment")}
                  </th>
                  <th scope="col" className="px-3 py-2 text-xs font-medium uppercase tracking-[0.1em] text-muted-foreground">
                    {t("common.fields.status")}
                  </th>
                  <th scope="col" className="px-3 py-2 text-xs font-medium uppercase tracking-[0.1em] text-muted-foreground">
                    {t("pages.overview.attention.reasonColumn")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleAttention.map((resource) => (
                  <tr
                    key={resource.id}
                    className={`border-b border-border/50 transition-colors duration-[var(--motion-tactile)] hover:bg-muted/45 ${attentionRowColor(resource)}`}
                  >
                    <td className="px-3 py-2">
                      <Link
                        href={`/resources/${resource.id}`}
                        className="font-medium text-foreground hover:underline"
                      >
                        {resource.displayName}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {localizeResourceType(resource.resourceType, t)}
                      {resource.resourceSubtype
                        ? ` / ${formatLabel(resource.resourceSubtype)}`
                        : ""}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {resource.environmentName}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex gap-1">
                        {!(
                          resource.healthStatus === "unknown" &&
                          ["provisioning", "decommissioning"].includes(
                            resource.lifecycleStatus,
                          )
                        ) && (
                          <StatusBadge
                            status={resource.healthStatus}
                            tone="health"
                          />
                        )}
                        <StatusBadge
                          status={resource.lifecycleStatus}
                          tone="lifecycle"
                        />
                      </div>
                    </td>
                    <td className="max-w-[200px] truncate px-3 py-2 text-muted-foreground">
                      {buildAttentionReason(resource, t, locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {hasMoreAttention && (
              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  aria-controls="overview-attention-table"
                  aria-expanded={isAttentionExpanded}
                  onClick={() => setIsAttentionExpanded((expanded) => !expanded)}
                  className="ch-interactive text-sm text-primary hover:underline"
                >
                  {t(
                    isAttentionExpanded
                      ? "pages.overview.attention.showLess"
                      : "pages.overview.attention.viewAll",
                  )}
                </button>
              </div>
            )}
          </div>
        </DetailPanel>
      )}
    </div>
  );
}
