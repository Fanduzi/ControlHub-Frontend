"use client";

import Link from "@/lib/link";
import { useMemo, useState } from "react";
import { useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { StatusBadge } from "@/components/blocks/status-badge";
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
  return reasons.join("，") || t("statusValues.unknown");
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

  const barTotal = metrics.critical + metrics.warning + metrics.pending;
  const barRemainder = Math.max(0, metrics.total - barTotal);

  return (
    <div className="space-y-6">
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
              style={{ flexGrow: metrics.pending }}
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
      {visibleAttention.length === 0 ? (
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
                      {buildAttentionReason(resource, t)}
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
