"use client";

import {
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { QueryClientContext } from "@tanstack/react-query";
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
import { useOperatorSession } from "@/components/providers/operator-session-provider";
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
import { usePathname, useRouter, useSearchParams } from "@/lib/router";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { approvalWorkflowQueryKeys } from "@/services/approval-workflows";
import {
  cancelQueryAccessRequest,
  listQueryAccessRequests,
} from "@/services/query-access-requests";
import { getQueryTargets } from "@/services/query-targets";
import type {
  QueryAccessRequest,
  QueryAccessRequestKind,
} from "@/types/query-access-request";
import { ApprovalRequestRow } from "./query-approvals/approval-request-row";
import { DecisionDialogForm } from "./query-approvals/decision-dialog-form";
import type { ActiveDecision, ApprovalTab, QueueFilter } from "./query-approvals/types";

const ApprovalWorkflowsTab = lazy(
  () => import("./query-approvals/approval-workflows-tab"),
);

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
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isAdmin = useAdminRole();
  const session = useOperatorSession();
  const currentUserId = session.identity?.userId;
  const currentUserEmail = session.identity?.email;
  const isViewer = session.identity?.role === "viewer";
  const queryClient = useContext(QueryClientContext);
  const invalidatePendingApprovals = useInvalidatePendingApprovals();

  const urlTabParam = searchParams.get("tab");
  const urlStatusParam = searchParams.get("status");
  const initialQueueFilter: QueueFilter =
    urlStatusParam === "pending" ||
    urlStatusParam === "active" ||
    urlStatusParam === "all"
      ? urlStatusParam
      : "pending";

  const [selectedTab, setSelectedTab] = useState<ApprovalTab | null>(null);
  const prevUrlTabRef = useRef<string | null>(urlTabParam);
  useEffect(() => {
    if (prevUrlTabRef.current !== urlTabParam) {
      prevUrlTabRef.current = urlTabParam;
      setSelectedTab(null);
    }
  }, [urlTabParam]);
  const [queueFilter, setQueueFilter] =
    useState<QueueFilter>(initialQueueFilter);
  const [mineStatusFilter, setMineStatusFilter] = useState<
    "all" | "pending" | "active" | "expired" | "rejected"
  >("all");
  const [kindFilter, setKindFilter] = useState<
    "all" | QueryAccessRequestKind
  >("all");
  const [listState, setListState] = useState<{
    requestKey: string;
    items: QueryAccessRequest[];
  } | null>(null);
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

  const activeTab: ApprovalTab = isAdmin
    ? selectedTab === "queue" ||
      selectedTab === "mine" ||
      selectedTab === "workflows"
      ? selectedTab
      : urlTabParam === "queue" ||
          urlTabParam === "mine" ||
          urlTabParam === "workflows"
        ? urlTabParam
        : "queue"
    : !isViewer && selectedTab === "approvable"
      ? "approvable"
      : !isViewer && selectedTab === null && urlTabParam === "approvable"
        ? "approvable"
        : "mine";

  const handleSelectTab = (nextTab: ApprovalTab) => {
    if (activeTab === nextTab) return;
    setSelectedTab(nextTab);
    if (nextTab !== "workflows") {
      setRefreshing(true);
    }
    setNotice(null);
    setActionError(null);
    setLoadError(null);
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.set("tab", nextTab);
    prevUrlTabRef.current = nextTab;
    const qs = nextParams.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  };

  const activeRequestKey = `${activeTab}|${queueFilter}|${kindFilter}|${mineStatusFilter}`;
  const visibleItems =
    listState && listState.requestKey === activeRequestKey
      ? listState.items
      : null;

  const fetchRequests = useCallback(
    (
      tab: ApprovalTab,
      filter: QueueFilter,
      kind: "all" | QueryAccessRequestKind,
      mineStatus: "all" | "pending" | "active" | "expired" | "rejected",
    ) => {
      if (tab === "workflows") {
        setRefreshing(false);
        return;
      }
      listControllerRef.current?.abort();
      const controller = new AbortController();
      listControllerRef.current = controller;
      const requestKey = `${tab}|${filter}|${kind}|${mineStatus}`;

      const params =
        tab === "queue"
          ? {
              scope: "all" as const,
              ...(filter !== "all" ? { status: filter } : {}),
              ...(kind !== "all" ? { kind } : {}),
            }
          : tab === "approvable"
            ? {
                scope: "approvable" as const,
                ...(kind !== "all" ? { kind } : {}),
              }
            : {
                scope: "mine" as const,
                ...(mineStatus !== "all" ? { status: mineStatus } : {}),
                ...(kind !== "all" ? { kind } : {}),
              };

      void listQueryAccessRequests(params, { signal: controller.signal }).then(
        (response) => {
          if (controller.signal.aborted || !mountedRef.current) return;
          setListState({ requestKey, items: response.items });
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
    fetchRequests(activeTab, queueFilter, kindFilter, mineStatusFilter);
    return () => {
      listControllerRef.current?.abort();
    };
  }, [isAdmin, activeTab, queueFilter, kindFilter, mineStatusFilter, fetchRequests]);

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
      fetchRequests(activeTab, queueFilter, kindFilter, mineStatusFilter);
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
    if (activeTab === "approvable") {
      return {
        title: t("empty.approvableTitle"),
        description: t("empty.approvableDescription"),
      };
    }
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
      ? activeDecision.request.kind === "disclosure_reveal"
        ? t("decisionDialog.approvePiiRevealTitle")
        : t("decisionDialog.approveTitle")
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
              data-testid="query-approval-refresh"
              disabled={isAdmin === null || refreshing}
              onClick={() => {
                setActionError(null);
                setLoadError(null);
                setRefreshing(true);
                invalidatePendingApprovals();
                if (activeTab === "workflows") {
                  void Promise.all([
                    queryClient
                      ? queryClient.invalidateQueries({
                          queryKey: approvalWorkflowQueryKeys.all,
                        })
                      : Promise.resolve(),
                    queryClient
                      ? queryClient.invalidateQueries({
                          queryKey: ["teams", "public"],
                        })
                      : Promise.resolve(),
                  ]).finally(() => {
                    if (mountedRef.current) {
                      setRefreshing(false);
                    }
                  });
                  return;
                }
                fetchRequests(activeTab, queueFilter, kindFilter, mineStatusFilter);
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
          <div className="flex flex-wrap items-center justify-between gap-3">
            {isAdmin ? (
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
                  onClick={() => handleSelectTab("queue")}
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
                  onClick={() => handleSelectTab("mine")}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                    activeTab === "mine"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("tabs.mine")}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "workflows"}
                  data-testid="query-approval-tab-workflows"
                  onClick={() => handleSelectTab("workflows")}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                    activeTab === "workflows"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("tabs.workflows")}
                </button>
              </div>
            ) : !isViewer ? (
              <div
                role="tablist"
                aria-label={t("title")}
                className="inline-flex rounded-lg border border-border bg-muted/40 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "mine"}
                  data-testid="query-approval-tab-mine"
                  onClick={() => handleSelectTab("mine")}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                    activeTab === "mine"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("tabs.mine")}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "approvable"}
                  data-testid="query-approval-tab-approvable"
                  onClick={() => handleSelectTab("approvable")}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                    activeTab === "approvable"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("tabs.approvable")}
                </button>
              </div>
            ) : (
              <div />
            )}

            {activeTab !== "workflows" ? (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={t("filters.kindLabel")}
                  data-testid="query-approval-filter-kind"
                  value={kindFilter}
                  onChange={(e) => {
                    setKindFilter(e.target.value as "all" | QueryAccessRequestKind);
                    setRefreshing(true);
                    setActionError(null);
                    setLoadError(null);
                  }}
                  className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
                >
                  <option value="all">{t("filters.allKinds")}</option>
                  <option value="target_access">{t("kind.target_access")}</option>
                  <option value="export_exception">{t("kind.export_exception")}</option>
                  <option value="disclosure_reveal">{t("kind.disclosure_reveal")}</option>
                </select>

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
                ) : activeTab === "mine" ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { value: "all", label: t("filters.all") },
                        { value: "pending", label: t("filters.pending") },
                        { value: "active", label: t("filters.active") },
                        { value: "rejected", label: t("status.rejected") },
                      ] as const
                    ).map((filterOption) => (
                      <Button
                        key={filterOption.value}
                        type="button"
                        size="sm"
                        variant={
                          mineStatusFilter === filterOption.value
                            ? "default"
                            : "outline"
                        }
                        aria-pressed={mineStatusFilter === filterOption.value}
                        data-testid={`query-approval-mine-filter-${filterOption.value}`}
                        onClick={() => {
                          if (mineStatusFilter === filterOption.value) return;
                          setMineStatusFilter(filterOption.value);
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
          </div>

          {activeTab === "workflows" && isAdmin ? (
            <Suspense
              fallback={
                <div className="space-y-3 rounded-xl border border-border bg-card p-4">
                  <Skeleton className="h-6 w-48" />
                  <Skeleton className="h-24 w-full" />
                </div>
              }
            >
              <ApprovalWorkflowsTab />
            </Suspense>
          ) : (
            <>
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
                    : activeTab === "approvable"
                      ? t("panel.approvableTitle")
                      : t("panel.mineTitle")
                }
                description={
                  activeTab === "queue"
                    ? t("panel.queueDescription")
                    : activeTab === "approvable"
                      ? t("panel.approvableDescription")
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
                        fetchRequests(activeTab, queueFilter, kindFilter, mineStatusFilter);
                      }}
                    >
                      {t("retry")}
                    </Button>
                  </div>
                ) : visibleItems === null ? (
                  <div className="space-y-3" aria-busy="true">
                    <Skeleton className="h-24 w-full" />
                    <Skeleton className="h-24 w-full" />
                  </div>
                ) : visibleItems.length === 0 ? (
                  <EmptyState
                    title={emptyStateCopy.title}
                    description={emptyStateCopy.description}
                  />
                ) : (
                  <ul className="divide-y divide-border">
                    {visibleItems.map((req) => (
                      <ApprovalRequestRow
                        key={req.id}
                        request={req}
                        isAdmin={isAdmin}
                        currentUserId={currentUserId}
                        currentUserEmail={currentUserEmail}
                        sessionProvided={session.provided}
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
            </>
          )}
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
          fetchRequests(activeTab, queueFilter, kindFilter, mineStatusFilter);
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
              onCompleted={(mode, updated) => {
                const prevStageOrder =
                  activeDecision.request.approvalWorkflow?.currentStageOrder ??
                  null;
                setActiveDecision(null);
                if (mode === "approve" && updated.status === "pending") {
                  const approvedStage =
                    prevStageOrder ??
                    (updated.approvalWorkflow?.currentStageOrder &&
                    updated.approvalWorkflow.currentStageOrder > 1
                      ? updated.approvalWorkflow.currentStageOrder - 1
                      : 1);
                  setNotice(
                    t("notices.stageApproved", { stage: approvedStage }),
                  );
                } else {
                  setNotice(
                    mode === "approve"
                      ? t("notices.approved")
                      : mode === "reject"
                        ? t("notices.rejected")
                        : t("notices.revoked"),
                  );
                }
                invalidatePendingApprovals();
                fetchRequests(activeTab, queueFilter, kindFilter, mineStatusFilter);
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
