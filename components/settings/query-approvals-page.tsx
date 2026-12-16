"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "@/lib/link";
import { useLocale, useTranslations } from "use-intl";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Plus,
  RefreshCw,
} from "lucide-react";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { useInvalidatePendingApprovals } from "@/components/providers/pending-approvals-provider";
import {
  QueryAccessRequestDialog,
  type QueryAccessTargetOption,
} from "@/components/query/query-access-request-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { useAdminRole } from "@/lib/auth-role";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import {
  cancelQueryAccessRequest,
  listQueryAccessRequests,
} from "@/services/query-access-requests";
import { getQueryTargets } from "@/services/query-targets";
import type { QueryAccessRequest } from "@/types/query-access-request";
import { ApprovalRequestRow } from "./query-approvals/approval-request-row";
import { DecisionDialogForm } from "./query-approvals/decision-dialog-form";
import type { ActiveDecision, ApprovalTab, QueueFilter } from "./query-approvals/types";

export type QueryApprovalsPageProps = {
  initialTargets?: readonly QueryAccessTargetOption[];
};

export function QueryApprovalsPage({
  initialTargets,
}: QueryApprovalsPageProps) {
  const t = useTranslations("queryApprovals");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const isAdmin = useAdminRole();
  const invalidatePendingApprovals = useInvalidatePendingApprovals();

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
      invalidatePendingApprovals();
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
                invalidatePendingApprovals();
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
              className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-300"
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
                    invalidatePendingApprovals();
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
                {items.map((req) => (
                  <ApprovalRequestRow
                    key={req.id}
                    request={req}
                    isAdmin={isAdmin}
                    activeTab={activeTab}
                    locale={locale}
                    cancelingId={cancelingId}
                    onStartDecision={(decision) => {
                      setActionError(null);
                      setActiveDecision(decision);
                    }}
                    onCancelRequest={(request) => void handleCancelRequest(request)}
                  />
                ))}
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
          invalidatePendingApprovals();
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
                invalidatePendingApprovals();
                fetchRequests(activeTab, queueFilter);
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
