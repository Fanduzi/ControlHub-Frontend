"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import Link from "@/lib/link";
import { useLocale, useTranslations } from "use-intl";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Database,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import {
  QueryAccessRequestDialog,
  type QueryAccessTargetOption,
} from "@/components/query/query-access-request-dialog";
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
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { useAdminRole } from "@/lib/auth-role";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import {
  approveQueryAccessRequest,
  cancelQueryAccessRequest,
  listQueryAccessRequests,
  MAX_QUERY_ACCESS_DECISION_NOTE_LENGTH,
  rejectQueryAccessRequest,
  revokeQueryAccessRequest,
} from "@/services/query-access-requests";
import { getQueryTargets } from "@/services/query-targets";
import {
  QUERY_ACCESS_DURATION_OPTIONS,
  type QueryAccessDurationMinutes,
  type QueryAccessRequest,
  type QueryAccessRequestEffectiveStatus,
} from "@/types/query-access-request";

type ApprovalTab = "queue" | "mine";
type QueueFilter = "pending" | "active" | "all";
type DecisionMode = "approve" | "reject" | "revoke";

type ActiveDecision = {
  readonly mode: DecisionMode;
  readonly request: QueryAccessRequest;
};

export type QueryApprovalsPageProps = {
  initialTargets?: readonly QueryAccessTargetOption[];
};

const SELECT_CLASSNAME =
  "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground outline-none transition-[color,background-color,border-color,box-shadow] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";

const STATUS_BADGE_CLASSES: Record<QueryAccessRequestEffectiveStatus, string> = {
  pending:
    "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  active:
    "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  expired: "border-border bg-muted/50 text-muted-foreground",
  rejected: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  revoked: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  canceled: "border-border bg-muted/50 text-muted-foreground",
};

function DecisionDialogForm({
  decision,
  onCancel,
  onCompleted,
}: {
  decision: ActiveDecision;
  onCancel: () => void;
  onCompleted: (mode: DecisionMode, updated: QueryAccessRequest) => void;
}) {
  const t = useTranslations("queryApprovals");
  const tErrors = useTranslations("errors");
  const durationFieldId = useId();
  const noteFieldId = useId();

  const [approvedDurationMinutes, setApprovedDurationMinutes] =
    useState<QueryAccessDurationMinutes>(
      decision.request.requestedDurationMinutes,
    );
  const [decisionNote, setDecisionNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const noteRequired = decision.mode === "reject";

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const trimmedNote = decisionNote.trim();
    if (noteRequired && !trimmedNote) {
      setErrorMessage(t("decisionDialog.noteRequiredError"));
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    try {
      let updated: QueryAccessRequest;
      if (decision.mode === "approve") {
        updated = await approveQueryAccessRequest(decision.request.id, {
          approvedDurationMinutes,
          decisionNote: trimmedNote || undefined,
        });
      } else if (decision.mode === "reject") {
        updated = await rejectQueryAccessRequest(decision.request.id, {
          decisionNote: trimmedNote,
        });
      } else {
        updated = await revokeQueryAccessRequest(decision.request.id, {
          decisionNote: trimmedNote || undefined,
        });
      }
      if (!mountedRef.current) return;
      setSubmitting(false);
      onCompleted(decision.mode, updated);
    } catch (error) {
      if (!mountedRef.current) return;
      setSubmitting(false);
      if (error instanceof ApiError) {
        setErrorMessage(
          controlledErrorCopy(tErrors, {
            code: error.code,
            status: error.status,
          }),
        );
      } else {
        setErrorMessage(controlledErrorCopy(tErrors, {}));
      }
    }
  };

  const confirmLabel =
    decision.mode === "approve"
      ? t("decisionDialog.confirmApprove")
      : decision.mode === "reject"
        ? t("decisionDialog.confirmReject")
        : t("decisionDialog.confirmRevoke");

  const notePlaceholder =
    decision.mode === "approve"
      ? t("decisionDialog.notePlaceholderApprove")
      : decision.mode === "reject"
        ? t("decisionDialog.notePlaceholderReject")
        : t("decisionDialog.notePlaceholderRevoke");

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1 rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2 font-medium text-foreground">
          <span>{decision.request.targetDisplayName}</span>
          <Badge variant="outline" className="text-[11px]">
            {t(`kind.${decision.request.kind}`)}
          </Badge>
          {decision.request.databaseName ? (
            <span className="font-mono text-muted-foreground">
              {decision.request.databaseName}
            </span>
          ) : null}
        </div>
        <p className="text-muted-foreground">
          {t("fields.requester")}: {decision.request.requesterEmail}
        </p>
        <p className="break-words text-foreground/90">
          {t("fields.reason")}: {decision.request.reason}
        </p>
      </div>

      {decision.mode === "approve" ? (
        <div className="space-y-1.5">
          <label
            htmlFor={durationFieldId}
            className="text-xs font-medium text-foreground"
          >
            {t("decisionDialog.durationLabel")}
          </label>
          <select
            id={durationFieldId}
            data-testid="query-approval-duration"
            value={String(approvedDurationMinutes)}
            disabled={submitting}
            onChange={(event) =>
              setApprovedDurationMinutes(
                Number(event.target.value) as QueryAccessDurationMinutes,
              )
            }
            className={SELECT_CLASSNAME}
          >
            {QUERY_ACCESS_DURATION_OPTIONS.map((minutes) => (
              <option key={minutes} value={String(minutes)}>
                {t(`duration.${minutes}`)}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={noteFieldId}
            className="text-xs font-medium text-foreground"
          >
            {noteRequired
              ? t("decisionDialog.noteLabelRequired")
              : t("decisionDialog.noteLabelOptional")}
          </label>
          <span className="text-xs tabular-nums text-muted-foreground">
            {Array.from(decisionNote).length}/
            {MAX_QUERY_ACCESS_DECISION_NOTE_LENGTH}
          </span>
        </div>
        <Textarea
          id={noteFieldId}
          data-testid="query-approval-decision-note"
          value={decisionNote}
          onChange={(event) => {
            setDecisionNote(event.target.value);
            if (errorMessage) setErrorMessage(null);
          }}
          placeholder={notePlaceholder}
          maxLength={MAX_QUERY_ACCESS_DECISION_NOTE_LENGTH}
          rows={3}
          disabled={submitting}
          aria-invalid={errorMessage ? true : undefined}
        />
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={submitting}
        >
          {t("decisionDialog.cancel")}
        </Button>
        <Button
          type="submit"
          data-testid="query-approval-confirm"
          variant={decision.mode === "approve" ? "default" : "destructive"}
          disabled={submitting || (noteRequired && decisionNote.trim().length === 0)}
        >
          {submitting ? (
            <>
              <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden />
              {t("decisionDialog.submitting")}
            </>
          ) : (
            confirmLabel
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function QueryApprovalsPage({
  initialTargets,
}: QueryApprovalsPageProps) {
  const t = useTranslations("queryApprovals");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const isAdmin = useAdminRole();

  const [selectedTab, setSelectedTab] = useState<ApprovalTab | null>(null);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>("pending");
  const [items, setItems] = useState<QueryAccessRequest[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [cancelingId, setCancelingId] = useState<number | null>(null);

  const [requestDialogOpen, setRequestDialogOpen] = useState(false);
  const [activeDecision, setActiveDecision] = useState<ActiveDecision | null>(
    null,
  );

  const [targets, setTargets] = useState<readonly QueryAccessTargetOption[]>(
    initialTargets ?? [],
  );
  const [targetsLoaded, setTargetsLoaded] = useState(initialTargets !== undefined);
  const [targetsLoading, setTargetsLoading] = useState(false);

  const listControllerRef = useRef<AbortController | null>(null);
  const targetsControllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      listControllerRef.current?.abort();
      targetsControllerRef.current?.abort();
    };
  }, []);

  const activeTab: ApprovalTab = isAdmin ? (selectedTab ?? "queue") : "mine";

  const fetchRequests = useCallback(
    (tab: ApprovalTab, filter: QueueFilter) => {
      listControllerRef.current?.abort();
      const controller = new AbortController();
      listControllerRef.current = controller;

      const params =
        tab === "queue"
          ? {
              scope: "all" as const,
              ...(filter !== "all" ? { status: filter } : {}),
            }
          : { scope: "mine" as const };

      void listQueryAccessRequests(params, { signal: controller.signal }).then(
        (response) => {
          if (controller.signal.aborted || !mountedRef.current) return;
          setItems(response.items);
          setLoadError(null);
          setRefreshing(false);
        },
        (error) => {
          if (controller.signal.aborted || !mountedRef.current) return;
          setRefreshing(false);
          if (error instanceof ApiError) {
            setLoadError(
              controlledErrorCopy(tErrors, {
                code: error.code,
                status: error.status,
              }),
            );
          } else {
            setLoadError(t("loadError"));
          }
        },
      );
    },
    [t, tErrors],
  );

  const fetchTargetsIfNeeded = useCallback(() => {
    if (targetsLoaded || targetsLoading) return;
    targetsControllerRef.current?.abort();
    const controller = new AbortController();
    targetsControllerRef.current = controller;
    setTargetsLoading(true);

    void getQueryTargets(
      { page: 1, pageSize: 100 },
      { signal: controller.signal },
    ).then(
      (response) => {
        if (controller.signal.aborted || !mountedRef.current) return;
        setTargets(response.items);
        setTargetsLoaded(true);
        setTargetsLoading(false);
      },
      () => {
        if (controller.signal.aborted || !mountedRef.current) return;
        setTargetsLoading(false);
      },
    );
  }, [targetsLoaded, targetsLoading]);

  useEffect(() => {
    if (isAdmin === null) return;
    fetchRequests(activeTab, queueFilter);
    return () => {
      listControllerRef.current?.abort();
    };
  }, [isAdmin, activeTab, queueFilter, fetchRequests]);

  const handleOpenNewRequest = () => {
    setActionError(null);
    fetchTargetsIfNeeded();
    setRequestDialogOpen(true);
  };

  const handleCancelRequest = async (request: QueryAccessRequest) => {
    if (cancelingId !== null) return;
    setCancelingId(request.id);
    setActionError(null);
    setNotice(null);
    try {
      await cancelQueryAccessRequest(request.id);
      if (!mountedRef.current) return;
      setCancelingId(null);
      setNotice(t("notices.canceled"));
      fetchRequests(activeTab, queueFilter);
    } catch (error) {
      if (!mountedRef.current) return;
      setCancelingId(null);
      if (error instanceof ApiError) {
        setActionError(
          controlledErrorCopy(tErrors, {
            code: error.code,
            status: error.status,
          }),
        );
      } else {
        setActionError(controlledErrorCopy(tErrors, {}));
      }
    }
  };

  const emptyStateCopy = (() => {
    if (activeTab === "mine") {
      return {
        title: t("empty.mineTitle"),
        description: t("empty.mineDescription"),
      };
    }
    if (queueFilter === "pending") {
      return {
        title: t("empty.queuePendingTitle"),
        description: t("empty.queuePendingDescription"),
      };
    }
    if (queueFilter === "active") {
      return {
        title: t("empty.queueActiveTitle"),
        description: t("empty.queueActiveDescription"),
      };
    }
    return {
      title: t("empty.queueAllTitle"),
      description: t("empty.queueAllDescription"),
    };
  })();

  const decisionDialogTitle =
    activeDecision?.mode === "approve"
      ? t("decisionDialog.approveTitle")
      : activeDecision?.mode === "reject"
        ? t("decisionDialog.rejectTitle")
        : t("decisionDialog.revokeTitle");

  const decisionDialogDescription = activeDecision
    ? activeDecision.mode === "approve"
      ? t("decisionDialog.approveDescription", {
          requester: activeDecision.request.requesterEmail,
          target: activeDecision.request.targetDisplayName,
        })
      : activeDecision.mode === "reject"
        ? t("decisionDialog.rejectDescription", {
            requester: activeDecision.request.requesterEmail,
            target: activeDecision.request.targetDisplayName,
          })
        : t("decisionDialog.revokeDescription", {
            requester: activeDecision.request.requesterEmail,
            target: activeDecision.request.targetDisplayName,
          })
    : "";

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/settings"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          {t("backToSettings")}
        </Link>
      </div>

      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isAdmin === null || refreshing}
              onClick={() => {
                setActionError(null);
                setLoadError(null);
                setRefreshing(true);
                fetchRequests(activeTab, queueFilter);
              }}
            >
              <RefreshCw
                className={cn("mr-1.5 size-3.5", refreshing && "animate-spin")}
                aria-hidden
              />
              {t("refresh")}
            </Button>
            <Button
              type="button"
              size="sm"
              data-testid="query-approval-new-request"
              disabled={isAdmin === null}
              onClick={handleOpenNewRequest}
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              {t("newRequest")}
            </Button>
          </>
        }
      />

      {isAdmin === null ? (
        <div
          aria-busy="true"
          className="space-y-4 rounded-xl border border-border bg-card p-4"
        >
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-72" />
          <div className="space-y-2.5 pt-2">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {isAdmin ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label={t("title")}
                className="inline-flex rounded-lg border border-border bg-muted/40 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "queue"}
                  data-testid="query-approval-tab-queue"
                  onClick={() => {
                    if (activeTab === "queue") return;
                    setSelectedTab("queue");
                    setRefreshing(true);
                    setNotice(null);
                    setActionError(null);
                    setLoadError(null);
                  }}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                    activeTab === "queue"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("tabs.queue")}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "mine"}
                  data-testid="query-approval-tab-mine"
                  onClick={() => {
                    if (activeTab === "mine") return;
                    setSelectedTab("mine");
                    setRefreshing(true);
                    setNotice(null);
                    setActionError(null);
                    setLoadError(null);
                  }}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                    activeTab === "mine"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("tabs.mine")}
                </button>
              </div>

              {activeTab === "queue" ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      {
                        value: "pending",
                        testId: "query-approval-filter-pending",
                        label: t("filters.pending"),
                      },
                      {
                        value: "active",
                        testId: "query-approval-filter-active",
                        label: t("filters.active"),
                      },
                      {
                        value: "all",
                        testId: "query-approval-filter-all",
                        label: t("filters.all"),
                      },
                    ] as const
                  ).map((filterOption) => (
                    <Button
                      key={filterOption.value}
                      type="button"
                      size="sm"
                      variant={
                        queueFilter === filterOption.value ? "default" : "outline"
                      }
                      aria-pressed={queueFilter === filterOption.value}
                      data-testid={filterOption.testId}
                      onClick={() => {
                        if (queueFilter === filterOption.value) return;
                        setQueueFilter(filterOption.value);
                        setRefreshing(true);
                        setActionError(null);
                        setLoadError(null);
                      }}
                    >
                      {filterOption.label}
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {notice ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300"
            >
              <CheckCircle2 className="size-4 shrink-0" aria-hidden />
              <span>{notice}</span>
            </div>
          ) : null}

          {actionError ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" aria-hidden />
              <span>{actionError}</span>
            </div>
          ) : null}

          <DetailPanel
            title={
              activeTab === "queue"
                ? t("panel.queueTitle")
                : t("panel.mineTitle")
            }
            description={
              activeTab === "queue"
                ? t("panel.queueDescription")
                : t("panel.mineDescription")
            }
          >
            {loadError ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
              >
                <span className="flex items-center gap-2">
                  <AlertCircle className="size-4 shrink-0" aria-hidden />
                  {loadError}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setLoadError(null);
                    setRefreshing(true);
                    fetchRequests(activeTab, queueFilter);
                  }}
                >
                  {t("retry")}
                </Button>
              </div>
            ) : items === null ? (
              <div className="space-y-3" aria-busy="true">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : !items || items.length === 0 ? (
              <EmptyState
                title={emptyStateCopy.title}
                description={emptyStateCopy.description}
              />
            ) : (
              <ul className="divide-y divide-border">
                {items.map((req) => {
                  const isQueueView = isAdmin && activeTab === "queue";
                  const canReview =
                    isQueueView && req.effectiveStatus === "pending";
                  const canRevoke =
                    isQueueView && req.effectiveStatus === "active";
                  const canCancel =
                    activeTab === "mine" && req.effectiveStatus === "pending";

                  return (
                    <li
                      key={req.id}
                      data-testid={`query-approval-row-${req.id}`}
                      className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 lg:flex-row lg:items-start lg:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                            <Database
                              className="size-3.5 shrink-0 text-muted-foreground"
                              aria-hidden
                            />
                            {req.targetDisplayName}
                          </span>
                          <Badge variant="outline" className="font-mono text-xs">
                            {req.targetEngine}
                          </Badge>
                          <Badge variant="secondary" className="text-xs">
                            {t(`kind.${req.kind}`)}
                          </Badge>
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-xs",
                              STATUS_BADGE_CLASSES[req.effectiveStatus],
                            )}
                          >
                            {t(`status.${req.effectiveStatus}`)}
                          </Badge>
                          {req.databaseName ? (
                            <span className="rounded-md border border-border bg-muted/40 px-2 py-0.5 font-mono text-xs text-muted-foreground">
                              {req.databaseName}
                            </span>
                          ) : null}
                        </div>

                        <p className="break-words text-sm text-foreground">
                          {req.reason}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span>
                            {t("fields.requester")}:{" "}
                            <span className="font-medium text-foreground">
                              {req.requesterEmail}
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="size-3" aria-hidden />
                            {t("fields.requestedDuration")}:{" "}
                            {t(`duration.${req.requestedDurationMinutes}`)}
                          </span>
                          {req.approvedDurationMinutes ? (
                            <span>
                              {t("fields.approvedDuration")}:{" "}
                              {t(`duration.${req.approvedDurationMinutes}`)}
                            </span>
                          ) : null}
                          <span suppressHydrationWarning>
                            {t("fields.createdAt")}:{" "}
                            {formatDateTime(req.createdAt, locale)}
                          </span>
                          {req.expiresAt ? (
                            <span suppressHydrationWarning>
                              {t("fields.expiresAt")}:{" "}
                              {formatDateTime(req.expiresAt, locale)}
                            </span>
                          ) : null}
                          {req.revokedAt ? (
                            <span suppressHydrationWarning>
                              {t("fields.revokedAt")}:{" "}
                              {formatDateTime(req.revokedAt, locale)}
                            </span>
                          ) : null}
                        </div>

                        {req.reviewerEmail || req.decisionNote ? (
                          <div className="rounded-md border border-border/70 bg-muted/25 px-3 py-2 text-xs text-muted-foreground">
                            {req.reviewerEmail ? (
                              <span className="mr-3">
                                {t("fields.reviewer")}:{" "}
                                <span className="font-medium text-foreground">
                                  {req.reviewerEmail}
                                </span>
                              </span>
                            ) : null}
                            {req.decisionNote ? (
                              <span className="break-words">
                                {t("fields.decisionNote")}:{" "}
                                <span className="text-foreground">
                                  {req.decisionNote}
                                </span>
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {canReview ? (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              data-testid={`query-approval-approve-${req.id}`}
                              onClick={() => {
                                setActionError(null);
                                setActiveDecision({
                                  mode: "approve",
                                  request: req,
                                });
                              }}
                            >
                              <ShieldCheck className="mr-1.5 size-3.5" aria-hidden />
                              {t("actions.approve")}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              data-testid={`query-approval-reject-${req.id}`}
                              onClick={() => {
                                setActionError(null);
                                setActiveDecision({
                                  mode: "reject",
                                  request: req,
                                });
                              }}
                            >
                              <XCircle className="mr-1.5 size-3.5" aria-hidden />
                              {t("actions.reject")}
                            </Button>
                          </>
                        ) : null}

                        {canRevoke ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            data-testid={`query-approval-revoke-${req.id}`}
                            onClick={() => {
                              setActionError(null);
                              setActiveDecision({
                                mode: "revoke",
                                request: req,
                              });
                            }}
                          >
                            <ShieldAlert className="mr-1.5 size-3.5" aria-hidden />
                            {t("actions.revoke")}
                          </Button>
                        ) : null}

                        {canCancel ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            data-testid={`query-approval-cancel-${req.id}`}
                            disabled={cancelingId === req.id}
                            onClick={() => void handleCancelRequest(req)}
                          >
                            {cancelingId === req.id ? (
                              <>
                                <Loader2
                                  className="mr-1.5 size-3.5 animate-spin"
                                  aria-hidden
                                />
                                {t("actions.canceling")}
                              </>
                            ) : (
                              t("actions.cancel")
                            )}
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </DetailPanel>
        </div>
      )}

      <QueryAccessRequestDialog
        open={requestDialogOpen}
        onOpenChange={setRequestDialogOpen}
        targets={targets}
        targetsLoading={targetsLoading}
        onSubmitted={() => {
          setNotice(t("notices.submitted"));
          setActionError(null);
          fetchRequests(activeTab, queueFilter);
        }}
      />

      <Dialog
        open={activeDecision !== null}
        onOpenChange={(open) => {
          if (!open) setActiveDecision(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{decisionDialogTitle}</DialogTitle>
            <DialogDescription>{decisionDialogDescription}</DialogDescription>
          </DialogHeader>
          {activeDecision ? (
            <DecisionDialogForm
              key={`${activeDecision.mode}-${activeDecision.request.id}`}
              decision={activeDecision}
              onCancel={() => setActiveDecision(null)}
              onCompleted={(mode) => {
                setActiveDecision(null);
                setNotice(
                  mode === "approve"
                    ? t("notices.approved")
                    : mode === "reject"
                      ? t("notices.rejected")
                      : t("notices.revoked"),
                );
                fetchRequests(activeTab, queueFilter);
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
