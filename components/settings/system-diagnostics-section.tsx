"use client";

import { useQuery } from "@tanstack/react-query";
import { Activity, RefreshCw } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { WorkbookEnginesDiagnostics } from "@/components/settings/workbook-engines-diagnostics";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { useAdminRole } from "@/lib/auth-role";
import { formatDateTime } from "@/lib/format";
import { fetchSystemDiagnostics } from "@/services/diagnostics";

/**
 * Admin-only operational diagnostics panel on Settings.
 * Never fires `/readyz`, `/ops/*`, or `/admin/legacy-hash-count` requests for
 * non-administrator sessions.
 */
export function SystemDiagnosticsSection() {
  const t = useTranslations("pages.settings.diagnostics");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const isAdmin = useAdminRole();

  const query = useQuery({
    queryKey: ["system-diagnostics"],
    queryFn: fetchSystemDiagnostics,
    enabled: isAdmin === true,
    retry: false,
  });

  if (isAdmin !== true) {
    return null;
  }

  const data = query.data;
  const isReady = data?.readiness.status === "ready";

  return (
    <DetailPanel
      title={t("title")}
      description={t("description")}
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            void query.refetch();
          }}
          disabled={query.isFetching}
        >
          <RefreshCw
            className={`mr-1.5 size-3.5 ${query.isFetching ? "animate-spin" : ""}`}
            aria-hidden
          />
          {query.isFetching ? t("refreshing") : t("refresh")}
        </Button>
      }
    >
      {query.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <Skeleton key={idx} className="h-20 w-full rounded-lg" />
          ))}
        </div>
      ) : query.isError || !data ? (
        <p role="alert" className="text-sm text-destructive">
          {t("loadError")}
        </p>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-lg border border-border bg-background px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  {t("readinessLabel")}
                </span>
                <Activity className="size-3.5 text-muted-foreground" aria-hidden />
              </div>
              <div className="mt-2 flex items-center gap-2">
                <Badge variant={isReady ? "secondary" : "destructive"}>
                  {isReady ? t("ready") : t("notReady")}
                </Badge>
                {data.readiness.reason ? (
                  <span className="font-mono text-xs text-muted-foreground">
                    {data.readiness.reason}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-background px-4 py-3">
              <p className="text-xs font-medium text-muted-foreground">
                {t("schemaLabel")}
              </p>
              <p className="mt-2 font-mono text-lg font-semibold tabular-nums text-foreground">
                {t("schemaValue", {
                  current: data.readiness.schemaVersion ?? 0,
                  expected: data.readiness.expectedSchemaVersion ?? 0,
                })}
              </p>
            </div>

            <div className="rounded-lg border border-border bg-background px-4 py-3">
              <p className="text-xs font-medium text-muted-foreground">
                {t("authAuditFailuresLabel")}
              </p>
              <p className="mt-2 font-mono text-lg font-semibold tabular-nums text-foreground">
                {data.authAuditMetrics.authAuditPersistenceFailures}
              </p>
            </div>

            <div className="rounded-lg border border-border bg-background px-4 py-3">
              <p className="text-xs font-medium text-muted-foreground">
                {t("authAuditSuppressedLabel")}
              </p>
              <p className="mt-2 font-mono text-lg font-semibold tabular-nums text-foreground">
                {data.authAuditMetrics.authAuditSuppressedRejections}
              </p>
            </div>

            <div className="rounded-lg border border-border bg-background px-4 py-3">
              <p className="text-xs font-medium text-muted-foreground">
                {t("queryEvidenceFailuresLabel")}
              </p>
              <p className="mt-2 font-mono text-lg font-semibold tabular-nums text-foreground">
                {data.queryEvidenceMetrics.queryEvidencePersistenceFailures}
              </p>
            </div>

            <div className="rounded-lg border border-border bg-background px-4 py-3">
              <p className="text-xs font-medium text-muted-foreground">
                {t("legacyHashCountLabel")}
              </p>
              <p className="mt-2 font-mono text-lg font-semibold tabular-nums text-foreground">
                {data.legacyHashCount.count}
              </p>
            </div>
          </div>

          {data.workbookEngines ? (
            <WorkbookEnginesDiagnostics diagnostics={data.workbookEngines} />
          ) : null}

          <p className="text-xs text-muted-foreground">
            {t("checkedAt", { timestamp: formatDateTime(data.fetchedAt, locale) })}
          </p>
        </div>
      )}
    </DetailPanel>
  );
}
