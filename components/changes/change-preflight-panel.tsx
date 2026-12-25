"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BookmarkCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  HelpCircle,
  History,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Users,
  XCircle,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { copyToClipboard } from "@/lib/clipboard";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import {
  changePreflightQueryKeys,
  getChangePreflight,
  listChangePreflightHistory,
  runAndSaveChangePreflight,
} from "@/services/change-preflight";
import type { ChangeRequest } from "@/types/change";
import {
  CHANGE_PREFLIGHT_CHECK_KEYS,
  type ChangePreflightCheckItem,
  type ChangePreflightMetricValue,
  type ChangePreflightReport,
  type ChangePreflightStatus,
} from "@/types/change-preflight";

const AUTO_FETCH_STATUSES = new Set<ChangeRequest["status"]>([
  "draft",
  "pending_approval",
  "approved",
]);

const VERDICT_PILL_STYLE: Record<ChangePreflightStatus, string> = {
  green:
    "border-emerald-500/45 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300",
  yellow:
    "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-200",
  red: "border-rose-500/50 bg-rose-500/15 text-rose-800 dark:text-rose-200",
  gray: "border-border bg-muted/60 text-muted-foreground",
};

const CHECK_ROW_BORDER: Record<ChangePreflightStatus, string> = {
  green: "border-emerald-500/25 bg-emerald-500/[0.03]",
  yellow: "border-amber-500/35 bg-amber-500/[0.05]",
  red: "border-rose-500/40 bg-rose-500/[0.06]",
  gray: "border-border bg-muted/20",
};

function VerdictIcon({
  status,
  className = "size-3.5",
}: {
  status: ChangePreflightStatus;
  className?: string;
}) {
  switch (status) {
    case "green":
      return <CheckCircle2 className={cn(className, "shrink-0")} aria-hidden />;
    case "yellow":
      return <AlertTriangle className={cn(className, "shrink-0")} aria-hidden />;
    case "red":
      return <XCircle className={cn(className, "shrink-0")} aria-hidden />;
    case "gray":
    default:
      return <HelpCircle className={cn(className, "shrink-0")} aria-hidden />;
  }
}

function isSafeInternalHref(href: string | null | undefined): href is string {
  if (!href) return false;
  const trimmed = href.trim();
  return /^\/(?!\/)/.test(trimmed);
}

function sortChecksCanonically(
  checks: readonly ChangePreflightCheckItem[],
): ChangePreflightCheckItem[] {
  const rank = new Map<string, number>(
    CHANGE_PREFLIGHT_CHECK_KEYS.map((key, idx) => [key, idx]),
  );
  return [...checks].sort((a, b) => {
    const ra = rank.get(a.checkKey) ?? 999;
    const rb = rank.get(b.checkKey) ?? 999;
    return ra - rb;
  });
}

export type ChangePreflightPanelProps = {
  change: ChangeRequest;
  canMutate?: boolean;
};

export function ChangePreflightPanel({
  change,
  canMutate,
}: ChangePreflightPanelProps) {
  const t = useTranslations("changePreflight");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const queryClient = useQueryClient();
  const session = useOperatorSession();

  const effectiveCanMutate =
    canMutate !== undefined
      ? canMutate
      : !session.loading &&
        (session.identity?.role === "admin" ||
          session.identity?.role === "editor");

  const isAutoFetchStatus = AUTO_FETCH_STATUSES.has(change.status);

  const [onDemandEnabled, setOnDemandEnabled] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [selectedSnapshot, setSelectedSnapshot] =
    useState<ChangePreflightReport | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);

  useEffect(() => {
    setOnDemandEnabled(false);
    setHistoryOpen(false);
    setSelectedSnapshot(null);
    setSaving(false);
    setSaveError(null);
    setSaveFeedback(null);
    setCopiedNotice(false);
  }, [change.id, change.specSha256]);

  const liveQuery = useQuery({
    queryKey: changePreflightQueryKeys.latest(change.id),
    enabled: isAutoFetchStatus || onDemandEnabled,
    queryFn: ({ signal }) => getChangePreflight(change.id, { signal }),
    retry: false,
  });

  const historyQuery = useQuery({
    queryKey: changePreflightQueryKeys.history(change.id, 10),
    enabled: historyOpen || !isAutoFetchStatus,
    queryFn: ({ signal }) =>
      listChangePreflightHistory(change.id, { limit: 10 }, { signal }),
    retry: false,
  });

  const historyItems = historyQuery.data?.items ?? [];
  const latestPersistedItem = historyItems[0] ?? null;

  const activeReport: ChangePreflightReport | null =
    selectedSnapshot ??
    liveQuery.data ??
    (!isAutoFetchStatus ? latestPersistedItem : null);

  const orderedChecks = useMemo(
    () => (activeReport ? sortChecksCanonically(activeReport.checks) : []),
    [activeReport],
  );

  const { visibleOwners, restrictedOwnersCount } = useMemo(() => {
    if (!activeReport) {
      return { visibleOwners: [], restrictedOwnersCount: 0 };
    }
    const visible = activeReport.affectedOwners.filter((o) => !o.restricted);
    const restrictedEntries = activeReport.affectedOwners.filter(
      (o) => o.restricted,
    ).length;
    const count = Math.max(
      restrictedEntries,
      activeReport.restrictedOwnerCount ?? 0,
    );
    return { visibleOwners: visible, restrictedOwnersCount: count };
  }, [activeReport]);

  function formatMetricValue(
    key: string,
    val: ChangePreflightMetricValue,
  ): string {
    if (typeof val === "boolean") {
      return val ? t("metricValues.yes") : t("metricValues.no");
    }
    if (Array.isArray(val)) {
      return val.join(", ");
    }
    if (
      typeof val === "number" &&
      (key === "peakHourUtc" || key === "quietHourUtc")
    ) {
      return t("metricValues.utcHour", {
        hour: String(val).padStart(2, "0"),
      });
    }
    return String(val);
  }

  async function handleRunAndSave() {
    if (!effectiveCanMutate || saving) return;
    setSaving(true);
    setSaveError(null);
    setSaveFeedback(null);
    try {
      const saved = await runAndSaveChangePreflight(change.id);
      queryClient.setQueryData(
        changePreflightQueryKeys.latest(change.id),
        saved,
      );
      setSelectedSnapshot(null);
      setOnDemandEnabled(true);
      void queryClient.invalidateQueries({
        queryKey: changePreflightQueryKeys.history(change.id, 10),
      });
      setSaveFeedback(
        saved.id ? t("feedback.saved", { id: saved.id }) : t("feedback.saved", { id: "—" }),
      );
    } catch (err) {
      setSaveError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyNotice() {
    if (!activeReport?.notificationDraft?.trim()) return;
    const ok = await copyToClipboard(activeReport.notificationDraft);
    if (!ok) return;
    setCopiedNotice(true);
    window.setTimeout(() => setCopiedNotice(false), 2500);
  }

  const isLoadingInitial =
    !activeReport &&
    ((isAutoFetchStatus && liveQuery.isPending) ||
      (!isAutoFetchStatus && !onDemandEnabled && historyQuery.isPending) ||
      (onDemandEnabled && liveQuery.isPending));

  const queryError =
    !activeReport && liveQuery.isError
      ? liveQuery.error instanceof ApiError
        ? controlledErrorCopy(tErrors, liveQuery.error)
        : tErrors("unavailable")
      : null;

  return (
    <section
      data-testid="change-preflight-panel"
      className="space-y-3 rounded-lg border border-border bg-card p-3.5 text-xs shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="size-4 text-primary" aria-hidden />
            <h3 className="text-sm font-semibold text-foreground">
              {t("title")}
            </h3>
            {activeReport ? (
              <Badge
                variant="outline"
                data-testid="preflight-verdict-pill"
                data-verdict={activeReport.verdict}
                className={cn(
                  "gap-1 text-[11px] font-semibold",
                  VERDICT_PILL_STYLE[activeReport.verdict],
                )}
              >
                <VerdictIcon status={activeReport.verdict} className="size-3" />
                {t(`verdicts.${activeReport.verdict}`)}
              </Badge>
            ) : null}
            {activeReport?.timedOut ? (
              <Badge
                variant="outline"
                data-testid="preflight-timeout-badge"
                className="gap-1 border-amber-500/45 bg-amber-500/12 text-[10px] text-amber-800 dark:text-amber-200"
              >
                <Clock className="size-3" aria-hidden />
                {t("timeoutBadge")}
              </Badge>
            ) : null}
          </div>
          <p className="text-[11px] text-muted-foreground">{t("subtitle")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeReport?.notificationDraft?.trim() ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="preflight-copy-notice-button"
              onClick={() => void handleCopyNotice()}
            >
              {copiedNotice ? (
                <Check className="mr-1 size-3 text-emerald-600" aria-hidden />
              ) : (
                <Copy className="mr-1 size-3" aria-hidden />
              )}
              {copiedNotice
                ? t("actions.copiedNotice")
                : t("actions.copyNotice")}
            </Button>
          ) : null}

          {isAutoFetchStatus || onDemandEnabled ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="preflight-refresh-button"
              disabled={liveQuery.isFetching || saving}
              onClick={() => {
                setSelectedSnapshot(null);
                void liveQuery.refetch();
              }}
            >
              <RefreshCw
                className={cn(
                  "mr-1 size-3",
                  liveQuery.isFetching && "animate-spin",
                )}
                aria-hidden
              />
              {t("actions.refresh")}
            </Button>
          ) : (
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="preflight-run-ondemand-button"
              disabled={saving}
              onClick={() => {
                setSelectedSnapshot(null);
                setOnDemandEnabled(true);
              }}
            >
              <RefreshCw className="mr-1 size-3" aria-hidden />
              {t("actions.runOnDemand")}
            </Button>
          )}

          {effectiveCanMutate ? (
            <Button
              type="button"
              size="xs"
              data-testid="preflight-run-save-button"
              disabled={saving}
              onClick={() => void handleRunAndSave()}
            >
              {saving ? (
                <Loader2 className="mr-1 size-3 animate-spin" aria-hidden />
              ) : (
                <BookmarkCheck className="mr-1 size-3" aria-hidden />
              )}
              {saving ? t("actions.saving") : t("actions.runAndSave")}
            </Button>
          ) : null}

          <Button
            type="button"
            size="xs"
            variant="ghost"
            data-testid="preflight-history-toggle"
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((prev) => !prev)}
          >
            <History className="mr-1 size-3" aria-hidden />
            {historyOpen
              ? t("actions.hideHistory")
              : historyItems.length > 0
                ? t("actions.showHistory", { count: historyItems.length })
                : t("actions.openHistory")}
            {historyOpen ? (
              <ChevronUp className="ml-0.5 size-3" aria-hidden />
            ) : (
              <ChevronDown className="ml-0.5 size-3" aria-hidden />
            )}
          </Button>
        </div>
      </div>

      {saveFeedback ? (
        <div
          role="status"
          data-testid="preflight-save-feedback"
          className="flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-200"
        >
          <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />
          <span>{saveFeedback}</span>
        </div>
      ) : null}

      {saveError ? (
        <div
          role="alert"
          data-testid="preflight-save-error"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] font-medium text-destructive"
        >
          {saveError}
        </div>
      ) : null}

      {selectedSnapshot && selectedSnapshot.id ? (
        <div
          role="status"
          data-testid="preflight-viewing-snapshot-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/35 bg-primary/5 px-2.5 py-1.5 text-[11px] text-foreground"
        >
          <span>
            {t("history.viewingSnapshot", { id: selectedSnapshot.id })}
            {selectedSnapshot.createdAt
              ? ` · ${formatDateTime(selectedSnapshot.createdAt, locale)}`
              : ""}
          </span>
          {liveQuery.data ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => setSelectedSnapshot(null)}
            >
              {t("actions.backToLive")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {isLoadingInitial ? (
        <div data-testid="preflight-loading" className="space-y-2">
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : queryError ? (
        <div
          role="alert"
          data-testid="preflight-load-error"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <span>{queryError}</span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => void liveQuery.refetch()}
          >
            {t("actions.retry")}
          </Button>
        </div>
      ) : !activeReport ? (
        <div
          data-testid="preflight-terminal-empty"
          className="rounded-md border border-dashed border-border bg-muted/20 px-3 py-2.5 text-xs text-muted-foreground"
        >
          {t("empty.terminalNoHistory")}
        </div>
      ) : (
        <>
          <div
            data-testid="preflight-counters"
            className="flex flex-wrap items-center gap-2 rounded-md border border-border/80 bg-muted/25 px-2.5 py-1.5 text-[11px]"
          >
            <span
              className={cn(
                "font-medium tabular-nums",
                activeReport.hardBlockCount > 0
                  ? "text-rose-700 dark:text-rose-300"
                  : "text-muted-foreground",
              )}
            >
              {t("counters.hardBlocks", { count: activeReport.hardBlockCount })}
            </span>
            <span className="text-muted-foreground/50">·</span>
            <span
              className={cn(
                "font-medium tabular-nums",
                activeReport.warningCount > 0
                  ? "text-amber-700 dark:text-amber-300"
                  : "text-muted-foreground",
              )}
            >
              {t("counters.warnings", { count: activeReport.warningCount })}
            </span>
            <span className="text-muted-foreground/50">·</span>
            <span className="font-medium tabular-nums text-muted-foreground">
              {t("counters.unknowns", { count: activeReport.unknownCount })}
            </span>
            <span className="text-muted-foreground/50">·</span>
            <span
              data-testid="preflight-elapsed-ms"
              className="font-mono tabular-nums text-muted-foreground"
            >
              {t("counters.elapsedMs", { ms: activeReport.durationMs })}
            </span>
            {activeReport.latestSavedAt ? (
              <span className="ml-auto text-[11px] text-muted-foreground">
                {t("lastSavedAt", {
                  time: formatDateTime(activeReport.latestSavedAt, locale),
                })}
              </span>
            ) : activeReport.id && activeReport.createdAt ? (
              <span className="ml-auto text-[11px] text-muted-foreground">
                {t("persistedBadge", { id: activeReport.id })} ·{" "}
                {formatDateTime(activeReport.createdAt, locale)}
              </span>
            ) : null}
          </div>

          {activeReport.timedOut ? (
            <div
              role="status"
              data-testid="preflight-timed-out-notice"
              className="flex items-start gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200"
            >
              <Clock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>{t("timedOutNotice")}</span>
            </div>
          ) : null}

          {orderedChecks.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t("empty.noChecks")}
            </p>
          ) : (
            <ul
              data-testid="preflight-checks-list"
              className="grid gap-2 sm:grid-cols-2"
            >
              {orderedChecks.map((check) => {
                const titleKey = `checks.${check.checkKey}.title`;
                const fallbackKey = `checks.${check.checkKey}.fallback`;
                const detailKey = `detailCodes.${check.detailCode}`;
                const checkTitle = t.has(titleKey)
                  ? t(titleKey)
                  : check.checkKey;
                const checkDetail = t.has(detailKey)
                  ? t(detailKey)
                  : check.summary ||
                    (t.has(fallbackKey) ? t(fallbackKey) : check.detailCode);
                const metricEntries = Object.entries(check.metrics ?? {}).filter(
                  ([, v]) =>
                    v !== undefined &&
                    v !== null &&
                    (Array.isArray(v) ? v.length > 0 : String(v).length > 0),
                );

                return (
                  <li
                    key={check.checkKey}
                    data-testid={`preflight-check-${check.checkKey}`}
                    data-status={check.status}
                    className={cn(
                      "space-y-1.5 rounded-md border p-2.5",
                      CHECK_ROW_BORDER[check.status],
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-semibold text-foreground">
                        {checkTitle}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant="outline"
                          data-testid={`preflight-check-status-${check.checkKey}`}
                          className={cn(
                            "gap-1 text-[10px]",
                            VERDICT_PILL_STYLE[check.status],
                          )}
                        >
                          <VerdictIcon status={check.status} className="size-2.5" />
                          {t(`statuses.${check.status}`)}
                        </Badge>
                        <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                          {check.durationMs}ms
                        </span>
                      </div>
                    </div>

                    <p className="text-[11px] leading-snug text-muted-foreground">
                      {checkDetail}
                    </p>

                    {metricEntries.length > 0 || isSafeInternalHref(check.href) ? (
                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        {metricEntries.map(([mKey, mVal]) => {
                          const labelKey = `metricLabels.${mKey}`;
                          const label = t.has(labelKey) ? t(labelKey) : mKey;
                          return (
                            <span
                              key={mKey}
                              className="inline-flex items-center gap-1 rounded bg-background/80 px-1.5 py-0.5 text-[10px] text-foreground ring-1 ring-border/70"
                            >
                              <span className="text-muted-foreground">
                                {label}:
                              </span>
                              <span className="font-mono tabular-nums">
                                {formatMetricValue(mKey, mVal)}
                              </span>
                            </span>
                          );
                        })}
                        {isSafeInternalHref(check.href) ? (
                          <Link
                            href={check.href}
                            data-testid={`preflight-check-link-${check.checkKey}`}
                            className="ml-auto inline-flex items-center gap-0.5 text-[11px] font-medium text-primary hover:underline"
                          >
                            {t("actions.openLink")}
                            <ExternalLink className="size-2.5" aria-hidden />
                          </Link>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}

          {visibleOwners.length > 0 || restrictedOwnersCount > 0 ? (
            <div
              data-testid="preflight-affected-owners"
              className="space-y-1.5 rounded-md border border-border/80 bg-muted/20 p-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                  <Users className="size-3.5 text-primary" aria-hidden />
                  {t("affectedOwners.title")}
                </span>
                {restrictedOwnersCount > 0 ? (
                  <Badge
                    variant="outline"
                    data-testid="preflight-restricted-owners-badge"
                    className="border-amber-500/45 bg-amber-500/10 text-[10px] text-amber-800 dark:text-amber-200"
                  >
                    {t("affectedOwners.restrictedBadge", {
                      count: restrictedOwnersCount,
                    })}
                  </Badge>
                ) : null}
              </div>

              {visibleOwners.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {visibleOwners.map((owner, idx) => (
                    <div
                      key={`${owner.serviceResourceId ?? "svc"}-${owner.teamId ?? "team"}-${idx}`}
                      className="inline-flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-[11px]"
                    >
                      {owner.serviceName ? (
                        <span className="font-medium text-foreground">
                          {owner.serviceName}
                        </span>
                      ) : null}
                      {owner.teamName ? (
                        <Badge variant="secondary" className="text-[10px]">
                          {owner.teamName}
                        </Badge>
                      ) : null}
                      {owner.leadDisplayNames &&
                      owner.leadDisplayNames.length > 0 ? (
                        <span className="text-muted-foreground">
                          {t("affectedOwners.leadsLabel")}:{" "}
                          <span className="text-foreground">
                            {owner.leadDisplayNames.join(", ")}
                          </span>
                        </span>
                      ) : null}
                      {typeof owner.hopDistance === "number" &&
                      owner.hopDistance > 0 ? (
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {t("affectedOwners.hopLabel", {
                            hop: owner.hopDistance,
                          })}
                        </span>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      )}

      {historyOpen ? (
        <div
          data-testid="preflight-history-list"
          className="space-y-2 border-t border-border pt-2.5"
        >
          <p className="font-semibold text-foreground">{t("history.title")}</p>
          {historyQuery.isPending ? (
            <Skeleton className="h-12 w-full" />
          ) : historyItems.length === 0 ? (
            <p className="text-muted-foreground">{t("history.empty")}</p>
          ) : (
            <ul className="space-y-1.5">
              {historyItems.map((item, idx) => (
                <li
                  key={item.id ?? `hist-${idx}`}
                  data-testid={`preflight-history-item-${item.id ?? idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/80 bg-muted/15 px-2.5 py-1.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant="outline"
                      className={cn(
                        "gap-1 text-[10px]",
                        VERDICT_PILL_STYLE[item.verdict],
                      )}
                    >
                      <VerdictIcon status={item.verdict} className="size-2.5" />
                      {t(`verdicts.${item.verdict}`)}
                    </Badge>
                    <span className="font-mono font-medium text-foreground">
                      {item.id
                        ? t("history.snapshotLabel", { id: item.id })
                        : t("history.liveLabel")}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {t("counters.hardBlocks", { count: item.hardBlockCount })} ·{" "}
                      {t("counters.warnings", { count: item.warningCount })} ·{" "}
                      {t("counters.unknowns", { count: item.unknownCount })}
                    </span>
                    {item.triggeredByDisplayName ? (
                      <span className="text-muted-foreground">
                        {item.triggeredByDisplayName}
                      </span>
                    ) : null}
                    {item.createdAt ? (
                      <span className="text-muted-foreground">
                        {formatDateTime(item.createdAt, locale)}
                      </span>
                    ) : null}
                  </div>
                  <Button
                    type="button"
                    size="xs"
                    variant={
                      selectedSnapshot?.id && selectedSnapshot.id === item.id
                        ? "secondary"
                        : "outline"
                    }
                    onClick={() => setSelectedSnapshot(item)}
                  >
                    {t("actions.viewSnapshot")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}

export default ChangePreflightPanel;
