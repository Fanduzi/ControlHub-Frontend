"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Loader2, RefreshCw, Shield, ShieldCheck } from "lucide-react";
import { useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
import {
  canDiscoverSensitiveColumns,
  DisclosureDiscoveryPanel,
} from "@/components/settings/query-disclosure/disclosure-discovery-panel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import Link from "@/lib/link";
import type { QueryTarget } from "@/types/query-target";

export type DataDictionaryPiiTabProps = {
  role: string | null;
  sessionLoading: boolean;
  targets: readonly QueryTarget[];
  targetsLoading: boolean;
  targetsErrorMessage: string | null;
  onRetryTargets: () => void;
  initialTargetId?: number;
  pinnedTargetId?: number | null;
  pinnedTargetStatus?: "idle" | "resolving" | "resolved" | "unavailable" | "error";
  pinnedTargetErrorMessage?: string | null;
  onRetryPinnedTarget?: () => void;
  onClearPinnedTarget?: () => void;
  initialDatabase?: string;
  initialSchema?: string;
};

const ENGINE_LABELS: Record<string, string> = {
  mysql: "MySQL",
  mariadb: "MariaDB",
  percona: "Percona",
  tidb: "TiDB",
  postgresql: "PostgreSQL",
  postgres: "PostgreSQL",
};

function formatEngineLabel(engine?: string | null): string {
  if (!engine) return "";
  const normalized = engine.trim().toLowerCase();
  return ENGINE_LABELS[normalized] ?? engine.trim();
}

export function DataDictionaryPiiTab({
  role,
  sessionLoading,
  targets,
  targetsLoading,
  targetsErrorMessage,
  onRetryTargets,
  initialTargetId,
  pinnedTargetId,
  pinnedTargetStatus,
  pinnedTargetErrorMessage,
  onRetryPinnedTarget,
  onClearPinnedTarget,
  initialDatabase,
  initialSchema,
}: DataDictionaryPiiTabProps) {
  const t = useTranslations("dataDictionary");

  const eligibleTargets = useMemo(
    () => targets.filter(canDiscoverSensitiveColumns),
    [targets],
  );

  const hasPinnedTarget =
    typeof pinnedTargetId === "number" && pinnedTargetId > 0;

  const [selectedTargetId, setSelectedTargetId] = useState<number>(() =>
    hasPinnedTarget
      ? pinnedTargetId
      : initialTargetId && initialTargetId > 0
        ? initialTargetId
        : 0,
  );
  const prevInitialTargetIdRef = useRef<number | undefined>(
    hasPinnedTarget ? pinnedTargetId : undefined,
  );

  useEffect(() => {
    if (hasPinnedTarget) {
      prevInitialTargetIdRef.current = pinnedTargetId;
      setSelectedTargetId(pinnedTargetId);
      return;
    }
    if (
      initialTargetId &&
      initialTargetId > 0 &&
      initialTargetId !== prevInitialTargetIdRef.current &&
      eligibleTargets.some((item) => item.resourceId === initialTargetId)
    ) {
      prevInitialTargetIdRef.current = initialTargetId;
      setSelectedTargetId(initialTargetId);
      return;
    }
    setSelectedTargetId((prev) => {
      if (
        prev > 0 &&
        eligibleTargets.some((item) => item.resourceId === prev)
      ) {
        return prev;
      }
      return eligibleTargets[0]?.resourceId ?? 0;
    });
  }, [eligibleTargets, hasPinnedTarget, initialTargetId, pinnedTargetId]);

  if (sessionLoading || role === null) {
    return (
      <div
        data-testid="dictionary-pii-loading"
        className="space-y-3 rounded-xl border border-border bg-card p-6"
        aria-busy="true"
      >
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  if (role !== "admin") {
    return (
      <section
        data-testid="dictionary-pii-non-admin-notice"
        className="rounded-xl border border-border bg-card p-6 space-y-3"
      >
        <div className="flex items-start gap-3">
          <div className="rounded-lg border border-primary/25 bg-primary/10 p-2 text-primary">
            <Shield className="size-5" aria-hidden />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-foreground">
              {t("pii.nonAdminTitle")}
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t("pii.nonAdminDescription")}
            </p>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="size-3.5 shrink-0 text-primary" aria-hidden />
              <span>{t("pii.nonAdminGlossaryTip")}</span>
            </p>
          </div>
        </div>
      </section>
    );
  }

  const effectiveTargetId = hasPinnedTarget ? pinnedTargetId : selectedTargetId;
  const selectedTarget = eligibleTargets.find(
    (item) => item.resourceId === effectiveTargetId,
  );
  const isPinnedResolving =
    hasPinnedTarget &&
    !selectedTarget &&
    (targetsLoading ||
      pinnedTargetStatus === "resolving" ||
      pinnedTargetStatus === "idle" ||
      pinnedTargetStatus === undefined);
  const isPinnedUnavailable =
    hasPinnedTarget && !selectedTarget && pinnedTargetStatus === "unavailable";
  const isPinnedError =
    hasPinnedTarget && !selectedTarget && pinnedTargetStatus === "error";

  return (
    <div data-testid="dictionary-pii-panel" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-border bg-card p-4">
        <label className="min-w-60 flex-1 space-y-1 text-xs">
          <span className="font-medium text-muted-foreground">
            {t("pii.targetLabel")}
          </span>
          <select
            data-testid="dictionary-pii-target-select"
            value={effectiveTargetId > 0 ? String(effectiveTargetId) : ""}
            disabled={
              targetsLoading ||
              isPinnedResolving ||
              (eligibleTargets.length === 0 && !hasPinnedTarget)
            }
            onChange={(e) => {
              const next = Number(e.target.value);
              if (Number.isSafeInteger(next) && next > 0) {
                onClearPinnedTarget?.();
                setSelectedTargetId(next);
              }
            }}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {eligibleTargets.length === 0 && !hasPinnedTarget ? (
              <option value="">{t("pii.selectTargetPlaceholder")}</option>
            ) : null}
            {hasPinnedTarget && !selectedTarget ? (
              <option value={String(pinnedTargetId)} disabled>
                {`#${pinnedTargetId}`}
              </option>
            ) : null}
            {eligibleTargets.map((target) => (
              <option key={target.resourceId} value={String(target.resourceId)}>
                {`${target.displayName} (${formatEngineLabel(target.connectionContext.engine)} · ${target.connectionContext.environment})`}
              </option>
            ))}
          </select>
        </label>

        <Link
          href={
            selectedTarget
              ? `/settings/query-disclosure-policies?targetId=${selectedTarget.resourceId}`
              : "/settings/query-disclosure-policies"
          }
          data-testid="dictionary-pii-settings-link"
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
        >
          {t("pii.openDisclosureSettings")}
          <ArrowUpRight className="size-3.5" aria-hidden />
        </Link>
      </div>

      {isPinnedResolving ? (
        <div
          data-testid="dictionary-pii-targets-loading"
          className="flex items-center gap-2 rounded-xl border border-border bg-card p-6 text-xs text-muted-foreground"
        >
          <Loader2 className="size-4 animate-spin" aria-hidden />
          <span>{t("pii.resolvingTarget", { targetId: pinnedTargetId })}</span>
        </div>
      ) : isPinnedError ? (
        <div
          role="alert"
          data-testid="pii-pinned-target-error"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/35 bg-destructive/10 p-4 text-xs text-destructive"
        >
          <span>
            {pinnedTargetErrorMessage ||
              t("pii.pinnedTargetLoadError", { targetId: pinnedTargetId })}
          </span>
          {onRetryPinnedTarget ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="pii-pinned-target-retry"
              onClick={onRetryPinnedTarget}
            >
              <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
              {t("er.retry")}
            </Button>
          ) : null}
        </div>
      ) : isPinnedUnavailable ? (
        <div
          data-testid="pii-pinned-target-unavailable"
          className="rounded-xl border border-border bg-card p-6"
        >
          <EmptyState
            title={t("pii.pinnedTargetUnavailableTitle")}
            description={t("pii.pinnedTargetUnavailableDescription", {
              targetId: pinnedTargetId,
            })}
          />
        </div>
      ) : targetsLoading && eligibleTargets.length === 0 ? (
        <div
          data-testid="dictionary-pii-targets-loading"
          className="flex items-center gap-2 rounded-xl border border-border bg-card p-6 text-xs text-muted-foreground"
        >
          <Loader2 className="size-4 animate-spin" aria-hidden />
          <span>{t("pii.loadingTargets")}</span>
        </div>
      ) : targetsErrorMessage && eligibleTargets.length === 0 ? (
        <div
          role="alert"
          data-testid="dictionary-pii-targets-error"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/35 bg-destructive/10 p-4 text-xs text-destructive"
        >
          <span>{targetsErrorMessage}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRetryTargets}
          >
            <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
            {t("er.retry")}
          </Button>
        </div>
      ) : !selectedTarget ? (
        <div
          data-testid="dictionary-pii-empty-targets"
          className="rounded-xl border border-border bg-card p-6"
        >
          <EmptyState
            title={t("pii.noTargetsTitle")}
            description={t("pii.noTargetsDescription")}
          />
        </div>
      ) : (
        <DisclosureDiscoveryPanel
          key={`dict-pii-${selectedTarget.resourceId}`}
          target={selectedTarget}
          initialDatabase={
            selectedTarget.resourceId === initialTargetId
              ? initialDatabase
              : undefined
          }
          initialSchema={
            selectedTarget.resourceId === initialTargetId
              ? initialSchema
              : undefined
          }
          onTightened={() => {}}
        />
      )}
    </div>
  );
}

export default DataDictionaryPiiTab;
