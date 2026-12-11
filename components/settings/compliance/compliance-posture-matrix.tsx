"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Info,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale, type AppLocale } from "@/i18n/locales";
import { formatDateTime, formatLabel } from "@/lib/format";
import {
  COMPLIANCE_POSTURE_WINDOWS,
  type ComplianceControlResult,
  type ComplianceControlStatus,
  type CompliancePostureResponse,
  type CompliancePostureWindow,
} from "@/types/compliance";

interface CompliancePostureMatrixProps {
  window: CompliancePostureWindow;
  onWindowChange: (next: CompliancePostureWindow) => void;
  posture: CompliancePostureResponse | undefined;
  isPending: boolean;
  isFetching: boolean;
  errorMessage: string | null;
  onRefresh: () => void;
}

const ISO_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

function statusBadgeStyle(status: ComplianceControlStatus): string {
  switch (status) {
    case "pass":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "warn":
      return "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "fail":
      return "border-destructive/40 bg-destructive/10 text-destructive";
    case "insufficient_data":
      return "border-border bg-muted/60 text-muted-foreground";
  }
}

function StatusIcon({ status }: { status: ComplianceControlStatus }) {
  switch (status) {
    case "pass":
      return <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />;
    case "warn":
      return <AlertTriangle className="size-3.5 shrink-0" aria-hidden />;
    case "fail":
      return <XCircle className="size-3.5 shrink-0" aria-hidden />;
    case "insufficient_data":
      return <HelpCircle className="size-3.5 shrink-0" aria-hidden />;
  }
}

function formatEvidenceKey(key: string): string {
  return formatLabel(key.replace(/([a-z0-9])([A-Z])/g, "$1 $2"));
}

function formatEvidenceScalar(value: unknown, locale: AppLocale): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") {
    if (ISO_TIMESTAMP_RE.test(value)) {
      const parsed = Date.parse(value);
      if (!Number.isNaN(parsed)) {
        return formatDateTime(value, locale);
      }
    }
    return value;
  }
  return JSON.stringify(value);
}

function isVaultTableArray(
  value: unknown,
): value is Array<{
  table: string;
  totalCount: number;
  primaryCount: number;
  legacyCount: number;
}> {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        item !== null &&
        typeof item === "object" &&
        "table" in item &&
        typeof (item as { table: unknown }).table === "string",
    )
  );
}

function ControlCard({
  control,
  locale,
  expanded,
  onToggle,
}: {
  control: ComplianceControlResult;
  locale: AppLocale;
  expanded: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations("complianceCenter.posture");
  const titleKey = `controls.${control.id}`;
  const localizedTitle = t.has(titleKey) ? t(titleKey) : control.title;
  const evidenceEntries = Object.entries(control.evidence ?? {});
  const scalarEntries = evidenceEntries.filter(
    ([, val]) => !Array.isArray(val) && (val === null || typeof val !== "object"),
  );
  const tableEntries = evidenceEntries.filter(([, val]) =>
    isVaultTableArray(val),
  );

  return (
    <div
      data-testid={`compliance-control-${control.id}`}
      data-status={control.status}
      className="rounded-lg border border-border bg-background p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              data-testid={`compliance-control-status-${control.id}`}
              className={`gap-1 ${statusBadgeStyle(control.status)}`}
            >
              <StatusIcon status={control.status} />
              {t(`statuses.${control.status}`)}
            </Badge>
            <h3 className="text-sm font-semibold text-foreground">
              {localizedTitle}
            </h3>
            <span className="font-mono text-xs text-muted-foreground">
              {control.id}
            </span>
          </div>
          <p className="text-sm text-muted-foreground">{control.summary}</p>
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {control.frameworkRefs.map((ref) => (
              <Badge
                key={ref}
                variant="secondary"
                className="font-mono text-[11px]"
              >
                {ref}
              </Badge>
            ))}
          </div>
        </div>

        {evidenceEntries.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-testid={`compliance-control-toggle-${control.id}`}
            onClick={onToggle}
            aria-expanded={expanded}
          >
            {expanded ? (
              <>
                <ChevronUp className="mr-1 size-3.5" aria-hidden />
                {t("hideEvidence")}
              </>
            ) : (
              <>
                <ChevronDown className="mr-1 size-3.5" aria-hidden />
                {t("showEvidence")}
              </>
            )}
          </Button>
        ) : null}
      </div>

      {expanded && evidenceEntries.length > 0 ? (
        <div
          data-testid={`compliance-control-evidence-${control.id}`}
          className="mt-3 space-y-2.5 border-t border-border pt-3"
        >
          <p className="text-xs font-medium text-muted-foreground">
            {t("evidenceHeading")}
          </p>
          {scalarEntries.length > 0 ? (
            <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {scalarEntries.map(([key, value]) => (
                <div
                  key={key}
                  className="rounded-md border border-border/70 bg-muted/20 px-2.5 py-1.5"
                >
                  <dt className="text-[11px] text-muted-foreground">
                    {formatEvidenceKey(key)}
                  </dt>
                  <dd className="mt-0.5 break-all font-mono text-xs font-medium tabular-nums text-foreground">
                    {formatEvidenceScalar(value, locale)}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}

          {tableEntries.map(([key, value]) => {
            if (!isVaultTableArray(value)) return null;
            return (
              <div key={key} className="space-y-1">
                <p className="text-[11px] font-medium text-muted-foreground">
                  {formatEvidenceKey(key)}
                </p>
                <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                  {value.map((row) => (
                    <div
                      key={row.table}
                      className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-muted/20 px-2.5 py-1.5 font-mono text-xs"
                    >
                      <span className="truncate text-foreground">
                        {row.table}
                      </span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {row.primaryCount}/{row.totalCount}
                        {row.legacyCount > 0 ? ` (${row.legacyCount} legacy)` : ""}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function CompliancePostureMatrix({
  window,
  onWindowChange,
  posture,
  isPending,
  isFetching,
  errorMessage,
  onRefresh,
}: CompliancePostureMatrixProps) {
  const t = useTranslations("complianceCenter");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <DetailPanel
      title={t("posture.title")}
      description={t("posture.description")}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={t("posture.title")}
            className="inline-flex rounded-md border border-border bg-muted/30 p-0.5"
          >
            {COMPLIANCE_POSTURE_WINDOWS.map((option) => (
              <Button
                key={option}
                type="button"
                size="xs"
                variant={window === option ? "secondary" : "ghost"}
                data-testid={`compliance-window-${option}`}
                onClick={() => onWindowChange(option)}
              >
                {t(`posture.windows.${option}`)}
              </Button>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="compliance-posture-refresh"
            disabled={isFetching}
            onClick={onRefresh}
          >
            <RefreshCw
              className={`mr-1.5 size-3.5 ${isFetching ? "animate-spin" : ""}`}
              aria-hidden
            />
            {isFetching ? t("posture.refreshing") : t("posture.refresh")}
          </Button>
        </div>
      }
    >
      <div
        data-testid="compliance-attestation-banner"
        className="mb-4 flex items-start gap-2.5 rounded-lg border border-border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground"
      >
        <Info className="mt-0.5 size-4 shrink-0 text-foreground" aria-hidden />
        <div className="space-y-0.5">
          <p className="font-medium text-foreground">{t("attestationTitle")}</p>
          <p>{posture?.attestationNote || t("attestationDefaultNote")}</p>
        </div>
      </div>

      {isPending ? (
        <div className="space-y-3" aria-busy="true">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, idx) => (
              <Skeleton key={idx} className="h-20 w-full rounded-lg" />
            ))}
          </div>
          {Array.from({ length: 4 }).map((_, idx) => (
            <Skeleton key={idx} className="h-24 w-full rounded-lg" />
          ))}
        </div>
      ) : errorMessage ? (
        <p role="alert" data-testid="compliance-posture-error" className="text-sm text-destructive">
          {errorMessage}
        </p>
      ) : !posture ? (
        <EmptyState
          title={t("posture.noControlsTitle")}
          description={t("posture.noControlsDescription")}
        />
      ) : (
        <div className="space-y-4">
          <div
            data-testid="compliance-posture-summary"
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
          >
            <div className="rounded-lg border border-border bg-background px-4 py-3">
              <p className="text-xs font-medium text-muted-foreground">
                {t("posture.summary.total")}
              </p>
              <p
                data-testid="compliance-summary-total"
                className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground"
              >
                {posture.summary.total}
              </p>
            </div>
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-4 py-3">
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                {t("posture.summary.passed")}
              </p>
              <p
                data-testid="compliance-summary-passed"
                className="mt-1 font-mono text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-300"
              >
                {posture.summary.passed}
              </p>
            </div>
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3">
              <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                {t("posture.summary.warned")}
              </p>
              <p
                data-testid="compliance-summary-warned"
                className="mt-1 font-mono text-2xl font-semibold tabular-nums text-amber-800 dark:text-amber-300"
              >
                {posture.summary.warned}
              </p>
            </div>
            <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3">
              <p className="text-xs font-medium text-destructive">
                {t("posture.summary.failed")}
              </p>
              <p
                data-testid="compliance-summary-failed"
                className="mt-1 font-mono text-2xl font-semibold tabular-nums text-destructive"
              >
                {posture.summary.failed}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-muted/20 px-4 py-3">
              <p className="text-xs font-medium text-muted-foreground">
                {t("posture.summary.insufficientData")}
              </p>
              <p
                data-testid="compliance-summary-insufficient"
                className="mt-1 font-mono text-2xl font-semibold tabular-nums text-foreground"
              >
                {posture.summary.insufficientData}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{t("posture.summary.honestScopeHint")}</span>
            <div className="flex flex-wrap items-center gap-3">
              <span>
                {t("posture.windowRange", {
                  from: formatDateTime(posture.windowFrom, locale),
                  to: formatDateTime(posture.windowTo, locale),
                })}
              </span>
              <span>
                {t("posture.generatedAt", {
                  timestamp: formatDateTime(posture.generatedAt, locale),
                })}
              </span>
            </div>
          </div>

          {posture.controls.length === 0 ? (
            <EmptyState
              title={t("posture.noControlsTitle")}
              description={t("posture.noControlsDescription")}
            />
          ) : (
            <div
              data-testid="compliance-controls-matrix"
              className="space-y-3"
            >
              {posture.controls.map((control) => (
                <ControlCard
                  key={control.id}
                  control={control}
                  locale={locale}
                  expanded={Boolean(expandedIds[control.id])}
                  onToggle={() => toggleExpanded(control.id)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </DetailPanel>
  );
}
