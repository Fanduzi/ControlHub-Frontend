"use client";

import { useQuery } from "@tanstack/react-query";
import {
  AlertOctagon,
  AlertTriangle,
  ExternalLink,
  Lock,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import {
  dbDiagnosticsQueryKeys,
  getDBClusterMaintenanceLock,
} from "@/services/db-diagnostics";
import type { DBClusterMaintenanceLockResponse } from "@/types/db-diagnostics";

export type DBClusterMaintenanceLockBannerProps = {
  resourceId: number;
  initialData?: DBClusterMaintenanceLockResponse | null;
};

export function DBClusterMaintenanceLockBanner({
  resourceId,
  initialData = null,
}: DBClusterMaintenanceLockBannerProps) {
  const t = useTranslations("dbDiagnostics.maintenance.clusterLock");
  const tModes = useTranslations("sqlExecution.modes");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  const lockQuery = useQuery({
    queryKey: dbDiagnosticsQueryKeys.maintenanceLock(resourceId),
    enabled: Number.isSafeInteger(resourceId) && resourceId > 0,
    queryFn: async ({ signal }) =>
      (await getDBClusterMaintenanceLock(resourceId, { signal })) ?? null,
    retry: false,
  });

  const resolvedData =
    lockQuery.data && lockQuery.data.resourceId === resourceId
      ? lockQuery.data
      : initialData && initialData.resourceId === resourceId
        ? initialData
        : null;

  if (lockQuery.isPending && !resolvedData) {
    return (
      <Skeleton
        data-testid="db-diag-cluster-lock-loading"
        className="h-16 w-full rounded-xl"
      />
    );
  }

  if (lockQuery.isError) {
    return (
      <section
        role="alert"
        data-testid="db-diag-cluster-lock-error"
        data-lock-state="unavailable"
        className="space-y-1.5 rounded-xl border border-amber-500/50 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-950 dark:text-amber-100"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle
              className="size-4 shrink-0 text-amber-600 dark:text-amber-400"
              aria-hidden
            />
            <span>{t("states.unavailable")}</span>
          </div>
          <Button
            type="button"
            size="xs"
            variant="outline"
            data-testid="db-diag-cluster-lock-refresh"
            disabled={lockQuery.isFetching}
            onClick={() => void lockQuery.refetch()}
          >
            <RefreshCw
              className={cn(
                "mr-1 size-3",
                lockQuery.isFetching && "animate-spin",
              )}
              aria-hidden
            />
            {t("retry")}
          </Button>
        </div>
        <p className="text-xs opacity-90">{t("unavailableDescription")}</p>
        <p className="text-[11px] text-destructive">
          {lockQuery.error instanceof ApiError
            ? controlledErrorCopy(tErrors, lockQuery.error)
            : tErrors("unexpected")}
        </p>
      </section>
    );
  }

  if (!resolvedData) {
    return null;
  }

  const lock = resolvedData.locked ? resolvedData.lock : null;
  const lockState: "unlocked" | "active" | "unknown_held" = !lock
    ? "unlocked"
    : lock.lockState === "unknown_held"
      ? "unknown_held"
      : "active";

  const toneClass =
    lockState === "unknown_held"
      ? "border-rose-600/50 bg-rose-600/10 text-rose-950 dark:text-rose-100"
      : lockState === "active"
        ? "border-violet-500/45 bg-violet-500/10 text-violet-950 dark:text-violet-100"
        : "border-emerald-500/40 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100";

  const modeLabel =
    lock && lock.executionMode
      ? tModes.has(lock.executionMode)
        ? tModes(lock.executionMode)
        : lock.executionMode
      : null;

  const sourceKey = `keySources.${resolvedData.clusterKeySource}`;
  const sourceLabel = t.has(sourceKey)
    ? t(sourceKey)
    : resolvedData.clusterKeySource;

  return (
    <section
      data-testid="db-diag-cluster-lock-banner"
      data-lock-state={lockState}
      className={cn("space-y-2 rounded-xl border p-3.5 text-xs", toneClass)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {lockState === "unknown_held" ? (
            <AlertOctagon className="size-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden />
          ) : lockState === "active" ? (
            <Lock className="size-4 shrink-0 text-violet-600 dark:text-violet-400" aria-hidden />
          ) : (
            <ShieldCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
          )}
          <span className="font-semibold">
            {t(`states.${lockState}`)}
          </span>
          <Badge variant="outline" className="font-mono text-[10px]">
            {resolvedData.clusterLockKey}
          </Badge>
          <Badge variant="secondary" className="text-[10px]">
            {sourceLabel}
          </Badge>
          <Badge variant="outline" className="font-mono text-[10px] tabular-nums">
            {t("memberCount", { count: resolvedData.memberResourceIds.length })}
          </Badge>
        </div>

        <Button
          type="button"
          size="xs"
          variant="outline"
          data-testid="db-diag-cluster-lock-refresh"
          disabled={lockQuery.isFetching}
          onClick={() => void lockQuery.refetch()}
        >
          <RefreshCw
            className={cn("mr-1 size-3", lockQuery.isFetching && "animate-spin")}
            aria-hidden
          />
          {t("refresh")}
        </Button>
      </div>

      {lockState === "unlocked" ? (
        <p className="text-xs opacity-90">{t("unlockedDescription")}</p>
      ) : lock ? (
        <div className="space-y-1.5">
          {lockState === "unknown_held" ? (
            <p
              data-testid="db-diag-cluster-lock-unknown-warning"
              className="font-medium text-rose-800 dark:text-rose-200"
            >
              {t("unknownHeldWarning")}
            </p>
          ) : (
            <p className="opacity-90">{t("activeDescription")}</p>
          )}

          <div className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 bg-background/75 px-2.5 py-2 text-foreground">
            {modeLabel ? (
              <Badge variant="outline" className="font-mono text-[10px]">
                {modeLabel}
              </Badge>
            ) : null}

            {lock.holderRestricted ? (
              <Badge
                variant="outline"
                data-testid="db-diag-cluster-lock-restricted-holder"
                className="gap-1 border-amber-500/45 bg-amber-500/10 text-[11px] text-amber-900 dark:text-amber-200"
              >
                <ShieldOff className="size-3" aria-hidden />
                {t("holderRestricted")}
              </Badge>
            ) : (
              <>
                {lock.holderChangeRequestId && lock.holderChangeKey ? (
                  <Link
                    href={`/changes/${lock.holderChangeRequestId}`}
                    data-testid="db-diag-cluster-lock-holder-link"
                    className="inline-flex items-center gap-1 font-mono font-semibold text-primary hover:underline"
                  >
                    <span>{lock.holderChangeKey}</span>
                    <ExternalLink className="size-3" aria-hidden />
                  </Link>
                ) : null}
                {lock.holderExecutionKey ? (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {lock.holderExecutionKey}
                  </span>
                ) : null}
                {lock.holderTargetDisplayName ? (
                  <span className="text-[11px] text-muted-foreground">
                    · {lock.holderTargetDisplayName}
                  </span>
                ) : null}
              </>
            )}

            <span className="ml-auto font-mono text-[11px] text-muted-foreground">
              {t("acquiredAt", { time: formatDateTime(lock.acquiredAt, locale) })}
            </span>
          </div>
        </div>
      ) : null}
    </section>
  );
}
