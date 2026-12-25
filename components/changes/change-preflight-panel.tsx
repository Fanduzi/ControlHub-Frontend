"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
  X,
  XCircle,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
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

const SUPPORTED_CONSOLE_ROUTE_PATTERNS: readonly RegExp[] = [
  /^\/(overview|status|incidents|oncall|changes|runbooks|schedules|expiry-radar|sre-dashboard|cmdb|databases|resources|query|topology|audits|investigations|settings)$/,
  /^\/incidents\/[1-9]\d*$/,
  /^\/changes\/[1-9]\d*$/,
  /^\/changes\/rollouts$/,
  /^\/changes\/rollouts\/[1-9]\d*$/,
  /^\/databases\/(dictionary|schema-diff)$/,
  /^\/databases\/[1-9]\d*\/diagnostics$/,
  /^\/resources\/[1-9]\d*$/,
  /^\/query\/exports$/,
  /^\/investigations\/[1-9]\d*$/,
  /^\/settings\/[a-z0-9-]+$/,
];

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

/**
 * Normalizes known legacy backend paths and verifies the result is a supported
 * same-origin console route before rendering a clickable Link.
 */
export function normalizeSafePreflightHref(
  href: string | null | undefined,
): string | null {
  if (!href) return null;
  const trimmed = href.trim();
  if (!/^\/(?!\/)/.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed, "https://console.local");
  } catch {
    return null;
  }
  if (parsed.origin !== "https://console.local") return null;

  let pathname = parsed.pathname.replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(parsed.search);

  if (pathname === "/governance-windows") {
    pathname = "/changes";
    params.set("tab", "windows");
  } else {
    const workloadMatch = pathname.match(/^\/databases\/([1-9]\d*)\/workload$/);
    if (workloadMatch) {
      pathname = `/databases/${workloadMatch[1]}/diagnostics`;
      params.set("tab", "workload");
    } else {
      const dbTabMatch = pathname.match(/^\/databases\/([1-9]\d*)$/);
      if (dbTabMatch && params.get("tab") === "workload") {
        pathname = `/databases/${dbTabMatch[1]}/diagnostics`;
      } else {
        const rolloutMatch = pathname.match(/^\/sql-rollouts\/([1-9]\d*)$/);
        if (rolloutMatch) {
          pathname = `/changes/rollouts/${rolloutMatch[1]}`;
        }
      }
    }
  }

  if (params.get("tab") === "pgMaintenance") {
    params.set("tab", "maintenance");
  }

  const supported = SUPPORTED_CONSOLE_ROUTE_PATTERNS.some((pattern) =>
    pattern.test(pathname),
  );
  if (!supported) return null;

  const qs = params.toString();
  return qs ? `${pathname}?${qs}${parsed.hash}` : `${pathname}${parsed.hash}`;
}

function isValidPreflightReport(
  value: unknown,
): value is ChangePreflightReport {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ChangePreflightReport>;
  return (
    Array.isArray(candidate.checks) &&
    typeof candidate.verdict === "string" &&
    candidate.verdict in VERDICT_PILL_STYLE
  );
}

function sortChecksCanonically(
  checks: readonly ChangePreflightCheckItem[] | undefined | null,
): ChangePreflightCheckItem[] {
  if (!Array.isArray(checks)) return [];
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

  const evidenceRevision = useMemo(
    () => ({
      specSha256: change.specSha256 ?? "",
      precheckId: change.latestSqlPrecheck?.id ?? null,
      planId: change.latestSqlExecutionPlan?.id ?? null,
      planSha256: change.latestSqlExecutionPlan?.planSha256 ?? "",
    }),
    [
      change.specSha256,
      change.latestSqlPrecheck?.id,
      change.latestSqlExecutionPlan?.id,
      change.latestSqlExecutionPlan?.planSha256,
    ],
  );

  const [onDemandEnabled, setOnDemandEnabled] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [selectedSnapshot, setSelectedSnapshot] =
    useState<ChangePreflightReport | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [copyFallbackText, setCopyFallbackText] = useState<string | null>(null);

  const activeChangeIdRef = useRef(change.id);
  const requestGenRef = useRef(0);

  useEffect(() => {
    activeChangeIdRef.current = change.id;
    requestGenRef.current += 1;
    setOnDemandEnabled(false);
    setHistoryOpen(false);
    setSelectedSnapshot(null);
    setSaving(false);
    setSaveError(null);
    setSaveFeedback(null);
    setCopiedNotice(false);
    setCopyFallbackText(null);
  }, [
    change.id,
    evidenceRevision.specSha256,
    evidenceRevision.precheckId,
    evidenceRevision.planId,
    evidenceRevision.planSha256,
  ]);

  useEffect(() => {
    return () => {
      requestGenRef.current += 1;
    };
  }, []);

  const liveQuery = useQuery({
    queryKey: changePreflightQueryKeys.latest(change.id, evidenceRevision),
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

  const historyItems = Array.isArray(historyQuery.data?.items)
    ? historyQuery.data.items.filter(isValidPreflightReport)
    : [];
  const latestPersistedItem = historyItems[0] ?? null;
  const liveReport = isValidPreflightReport(liveQuery.data)
    ? liveQuery.data
    : null;

  const isTerminalHistoryFallback =
    !selectedSnapshot &&
    !liveReport &&
    !isAutoFetchStatus &&
    latestPersistedItem !== null;

  const activeReport: ChangePreflightReport | null =
    selectedSnapshot ??
    liveReport ??
    (isTerminalHistoryFallback ? latestPersistedItem : null);

  const isViewingHistoricalSnapshot =
    selectedSnapshot !== null || isTerminalHistoryFallback;

  const orderedChecks = useMemo(
    () => (activeReport ? sortChecksCanonically(activeReport.checks) : []),
    [activeReport],
  );

  const affectedOwners = useMemo(
    () =>
      Array.isArray(activeReport?.affectedOwners)
        ? activeReport.affectedOwners
        : [],
    [activeReport],
  );
  const restrictedImpactedCount = activeReport?.restrictedImpactedCount ?? 0;

  const liveRefreshError =
    (isAutoFetchStatus || onDemandEnabled) && liveQuery.isError
      ? liveQuery.error instanceof ApiError
        ? controlledErrorCopy(tErrors, liveQuery.error)
        : tErrors("unavailable")
      : null;

  const historyError = historyQuery.isError
    ? historyQuery.error instanceof ApiError
      ? controlledErrorCopy(tErrors, historyQuery.error)
      : tErrors("unavailable")
    : null;

  const liveRefreshFailedWithPreviousEvidence = Boolean(
    liveRefreshError && activeReport && !isViewingHistoricalSnapshot,
  );

  const displayVerdict: ChangePreflightStatus | null = activeReport
    ? liveRefreshFailedWithPreviousEvidence
      ? "gray"
      : activeReport.verdict
    : null;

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
      (key === "peakHourUtc" ||
        key === "quietHourUtc" ||
        key === "currentHourUtc")
    ) {
      return t("metricValues.utcHour", {
        hour: String(val).padStart(2, "0"),
      });
    }
    if (key === "lockState" && typeof val === "string") {
      const lockStateKey = `metricValues.lockStates.${val}`;
      if (t.has(lockStateKey)) {
        return t(lockStateKey);
      }
    }
    return String(val);
  }

  function buildLocalizedNotice(report: ChangePreflightReport): string {
    const changeKey = report.changeKey || change.changeKey;
    const targetName =
      report.targetDisplayName ||
      change.resourceDisplayName ||
      change.resourceName ||
      t("noticeTemplate.unspecifiedTarget");
    const verdictLabel = t(`verdicts.${report.verdict}`);
    const evaluatedText = report.evaluatedAt
      ? formatDateTime(report.evaluatedAt, locale)
      : "—";

    const allServices = Array.from(
      new Set(
        (Array.isArray(report.affectedOwners) ? report.affectedOwners : [])
          .flatMap((owner) => owner.serviceNames ?? [])
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    );
    let servicesLine =
      allServices.length > 0
        ? allServices.join(", ")
        : t("noticeTemplate.noneDetected");
    if (report.restrictedImpactedCount > 0) {
      const restrictedSuffix = t("affectedOwners.restrictedBadge", {
        count: report.restrictedImpactedCount,
      });
      servicesLine =
        allServices.length > 0
          ? `${servicesLine} (${restrictedSuffix})`
          : restrictedSuffix;
    }

    const teamParts = report.affectedOwners.map((owner) => {
      const leads = (owner.leadNames ?? []).filter(Boolean);
      const teamLabel = owner.teamName || owner.teamSlug || `#${owner.teamId}`;
      return leads.length > 0
        ? `${teamLabel} (${t("affectedOwners.leadsLabel")}: ${leads.join(", ")})`
        : teamLabel;
    });
    const teamsLine =
      teamParts.length > 0
        ? teamParts.join("; ")
        : t("noticeTemplate.noneDetected");

    return [
      t("noticeTemplate.header", {
        key: changeKey,
        title: change.title,
      }),
      t("noticeTemplate.targetLine", { target: targetName }),
      t("noticeTemplate.verdictLine", {
        verdict: verdictLabel,
        blocks: report.hardBlockCount,
        warnings: report.warningCount,
        unknowns: report.unknownCount,
      }),
      t("noticeTemplate.evaluatedLine", { time: evaluatedText }),
      t("noticeTemplate.servicesLine", { services: servicesLine }),
      t("noticeTemplate.teamsLine", { teams: teamsLine }),
    ].join("\n");
  }

  async function handleRunAndSave() {
    if (!effectiveCanMutate || saving) return;
    const targetChangeId = change.id;
    const targetRevision = evidenceRevision;
    const gen = ++requestGenRef.current;

    setSaving(true);
    setSaveError(null);
    setSaveFeedback(null);
    try {
      const saved = await runAndSaveChangePreflight(targetChangeId);
      void queryClient.invalidateQueries({
        queryKey: changePreflightQueryKeys.history(targetChangeId, 10),
      });
      if (
        gen !== requestGenRef.current ||
        activeChangeIdRef.current !== targetChangeId
      ) {
        return;
      }
      queryClient.setQueryData(
        changePreflightQueryKeys.latest(targetChangeId, targetRevision),
        saved,
      );
      setSelectedSnapshot(null);
      setOnDemandEnabled(true);
      setSaveFeedback(
        saved.reportId !== null && saved.reportId > 0
          ? t("feedback.saved", { id: saved.reportId })
          : t("feedback.saved", { id: "—" }),
      );
    } catch (err) {
      if (
        gen !== requestGenRef.current ||
        activeChangeIdRef.current !== targetChangeId
      ) {
        return;
      }
      setSaveError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (
        gen === requestGenRef.current &&
        activeChangeIdRef.current === targetChangeId
      ) {
        setSaving(false);
      }
    }
  }

  async function handleCopyNotice() {
    if (!activeReport) return;
    const noticeText = buildLocalizedNotice(activeReport);
    const ok = await copyToClipboard(noticeText);
    if (ok) {
      setCopyFallbackText(null);
      setCopiedNotice(true);
      window.setTimeout(() => setCopiedNotice(false), 2500);
    } else {
      setCopiedNotice(false);
      setCopyFallbackText(noticeText);
    }
  }

  const isLoadingInitial =
    !activeReport &&
    ((isAutoFetchStatus && liveQuery.isPending) ||
      (!isAutoFetchStatus && !onDemandEnabled && historyQuery.isPending) ||
      (onDemandEnabled && liveQuery.isPending));

  const blockingLiveError = !activeReport ? liveRefreshError : null;
  const blockingTerminalHistoryError =
    !activeReport && !isAutoFetchStatus && !onDemandEnabled
      ? historyError
      : null;

  const activeTimestamp = activeReport?.evaluatedAt || activeReport?.createdAt;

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
            {activeReport && displayVerdict ? (
              <Badge
                variant="outline"
                data-testid="preflight-verdict-pill"
                data-verdict={displayVerdict}
                className={cn(
                  "gap-1 text-[11px] font-semibold",
                  VERDICT_PILL_STYLE[displayVerdict],
                )}
              >
                <VerdictIcon status={displayVerdict} className="size-3" />
                {t(`verdicts.${displayVerdict}`)}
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
          {activeReport ? (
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

      {copyFallbackText ? (
        <div
          data-testid="preflight-copy-notice-fallback-box"
          className="space-y-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px]"
        >
          <div className="flex items-center justify-between gap-2 text-amber-900 dark:text-amber-200">
            <span>{t("feedback.copyFallbackHint")}</span>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              aria-label={t("actions.dismiss")}
              onClick={() => setCopyFallbackText(null)}
            >
              <X className="size-3" aria-hidden />
            </Button>
          </div>
          <Textarea
            readOnly
            rows={5}
            value={copyFallbackText}
            aria-label={t("actions.copyNotice")}
            data-testid="preflight-copy-notice-fallback"
            onFocus={(e) => e.currentTarget.select()}
            className="bg-background font-mono text-[11px]"
          />
        </div>
      ) : null}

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

      {liveRefreshFailedWithPreviousEvidence && activeReport ? (
        <div
          role="alert"
          data-testid="preflight-refresh-error"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11px] text-destructive"
        >
          <span>
            {t("errors.refreshFailedStaleEvidence", {
              error: liveRefreshError ?? tErrors("unavailable"),
              time: activeTimestamp
                ? formatDateTime(activeTimestamp, locale)
                : "—",
            })}
          </span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            data-testid="preflight-refresh-retry"
            onClick={() => void liveQuery.refetch()}
          >
            {t("actions.retry")}
          </Button>
        </div>
      ) : null}

      {isViewingHistoricalSnapshot && activeReport ? (
        <div
          role="status"
          data-testid="preflight-viewing-snapshot-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/35 bg-primary/5 px-2.5 py-1.5 text-[11px] text-foreground"
        >
          <span>
            {activeReport.reportId !== null && activeReport.reportId > 0
              ? t("history.viewingSnapshot", { id: activeReport.reportId })
              : t("history.viewingHistorical")}
            {activeTimestamp
              ? ` · ${formatDateTime(activeTimestamp, locale)}`
              : ""}
          </span>
          {selectedSnapshot && liveQuery.data ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="preflight-back-to-live-button"
              onClick={() => setSelectedSnapshot(null)}
            >
              {t("actions.backToLive")}
            </Button>
          ) : isTerminalHistoryFallback ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="preflight-snapshot-run-live-button"
              onClick={() => {
                setSelectedSnapshot(null);
                setOnDemandEnabled(true);
              }}
            >
              {t("actions.runOnDemand")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {isLoadingInitial ? (
        <div data-testid="preflight-loading" className="space-y-2">
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : blockingLiveError ? (
        <div
          role="alert"
          data-testid="preflight-load-error"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <span>{blockingLiveError}</span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => void liveQuery.refetch()}
          >
            {t("actions.retry")}
          </Button>
        </div>
      ) : blockingTerminalHistoryError ? (
        <div
          role="alert"
          data-testid="preflight-history-error"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <span>
            {t("errors.historyLoadFailed", {
              error: blockingTerminalHistoryError,
            })}
          </span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            data-testid="preflight-history-retry"
            onClick={() => void historyQuery.refetch()}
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
            {activeTimestamp ? (
              <span
                data-testid="preflight-evaluated-at"
                className="text-[11px] text-muted-foreground"
              >
                {t("evaluatedAt", {
                  time: formatDateTime(activeTimestamp, locale),
                })}
              </span>
            ) : null}
            {activeReport.reportId !== null && activeReport.reportId > 0 ? (
              <span
                data-testid="preflight-persisted-badge"
                className="ml-auto text-[11px] text-muted-foreground"
              >
                {t("persistedBadge", { id: activeReport.reportId })}
              </span>
            ) : activeReport.latestSavedAt ? (
              <span className="ml-auto text-[11px] text-muted-foreground">
                {t("lastSavedAt", {
                  time: formatDateTime(activeReport.latestSavedAt, locale),
                })}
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
                  : t.has(fallbackKey)
                    ? t(fallbackKey)
                    : t("detailCodes.unknownFallback");
                const metricEntries = Object.entries(check.metrics ?? {}).filter(
                  ([, v]) =>
                    v !== undefined &&
                    v !== null &&
                    (Array.isArray(v) ? v.length > 0 : String(v).length > 0),
                );
                const safeHref = normalizeSafePreflightHref(check.href);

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

                    {metricEntries.length > 0 || safeHref ? (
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
                        {safeHref ? (
                          <Link
                            href={safeHref}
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

          {affectedOwners.length > 0 || restrictedImpactedCount > 0 ? (
            <div
              data-testid="preflight-affected-owners"
              className="space-y-1.5 rounded-md border border-border/80 bg-muted/20 p-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                  <Users className="size-3.5 text-primary" aria-hidden />
                  {t("affectedOwners.title")}
                </span>
                {restrictedImpactedCount > 0 ? (
                  <Badge
                    variant="outline"
                    data-testid="preflight-restricted-owners-badge"
                    className="border-amber-500/45 bg-amber-500/10 text-[10px] text-amber-800 dark:text-amber-200"
                  >
                    {t("affectedOwners.restrictedBadge", {
                      count: restrictedImpactedCount,
                    })}
                  </Badge>
                ) : null}
              </div>

              {affectedOwners.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {affectedOwners.map((owner, idx) => {
                    const leads = (owner.leadNames ?? []).filter(Boolean);
                    const services = (owner.serviceNames ?? []).filter(Boolean);
                    return (
                      <div
                        key={`${owner.teamId}-${owner.teamSlug || idx}`}
                        className="inline-flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-[11px]"
                      >
                        <Badge variant="secondary" className="text-[10px]">
                          {owner.teamName || owner.teamSlug || `#${owner.teamId}`}
                        </Badge>
                        {owner.teamSlug ? (
                          <span className="font-mono text-[10px] text-muted-foreground">
                            @{owner.teamSlug}
                          </span>
                        ) : null}
                        {services.length > 0 ? (
                          <span className="text-muted-foreground">
                            {t("affectedOwners.servicesLabel")}:{" "}
                            <span className="font-medium text-foreground">
                              {services.join(", ")}
                            </span>
                          </span>
                        ) : null}
                        {leads.length > 0 ? (
                          <span className="text-muted-foreground">
                            {t("affectedOwners.leadsLabel")}:{" "}
                            <span className="text-foreground">
                              {leads.join(", ")}
                            </span>
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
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
          ) : historyError ? (
            <div
              role="alert"
              data-testid="preflight-history-list-error"
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive"
            >
              <span>{t("errors.historyLoadFailed", { error: historyError })}</span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="preflight-history-list-retry"
                onClick={() => void historyQuery.refetch()}
              >
                {t("actions.retry")}
              </Button>
            </div>
          ) : historyItems.length === 0 ? (
            <p className="text-muted-foreground">{t("history.empty")}</p>
          ) : (
            <ul className="space-y-1.5">
              {historyItems.map((item, idx) => {
                const itemTimestamp = item.evaluatedAt || item.createdAt;
                const isSelected =
                  selectedSnapshot !== null &&
                  ((selectedSnapshot.reportId !== null &&
                    selectedSnapshot.reportId === item.reportId) ||
                    selectedSnapshot === item);
                return (
                  <li
                    key={item.reportId ?? `hist-${idx}`}
                    data-testid={`preflight-history-item-${item.reportId ?? idx}`}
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
                        {item.reportId !== null && item.reportId > 0
                          ? t("history.snapshotLabel", { id: item.reportId })
                          : t("history.liveLabel")}
                      </span>
                      <span className="tabular-nums text-muted-foreground">
                        {t("counters.hardBlocks", { count: item.hardBlockCount })} ·{" "}
                        {t("counters.warnings", { count: item.warningCount })} ·{" "}
                        {t("counters.unknowns", { count: item.unknownCount })}
                      </span>
                      {itemTimestamp ? (
                        <span className="text-muted-foreground">
                          {formatDateTime(itemTimestamp, locale)}
                        </span>
                      ) : null}
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant={isSelected ? "secondary" : "outline"}
                      data-testid={`preflight-history-inspect-${item.reportId ?? idx}`}
                      onClick={() => setSelectedSnapshot(item)}
                    >
                      {t("actions.viewSnapshot")}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}

export default ChangePreflightPanel;
