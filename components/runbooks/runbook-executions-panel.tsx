"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import { PaginationControls } from "@/components/blocks/pagination-controls";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { useInvalidatePendingApprovals } from "@/components/providers/pending-approvals-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import {
  approveRunbookExecution,
  cancelRunbookExecution,
  executeRunbookExecution,
  getRunbookExecution,
  listRunbookExecutions,
  rejectRunbookExecution,
} from "@/services/runbooks";
import type {
  RunbookExecution,
  RunbookExecutionStatus,
} from "@/types/runbook";
import { ExecutionStatusBadge, RunbookActionBadge } from "./runbook-helpers";

const EXEC_STATUSES: readonly RunbookExecutionStatus[] = [
  "pending_approval",
  "approved",
  "running",
  "succeeded",
  "failed",
  "rejected",
  "cancelled",
  "unknown",
];

export type RunbookExecutionsPanelProps = {
  canMutate: boolean;
  isAdmin: boolean;
  initialExecutionId?: number | null;
  onFeedback?: (message: string) => void;
};

export function RunbookExecutionsPanel({
  canMutate,
  isAdmin,
  initialExecutionId,
  onFeedback,
}: RunbookExecutionsPanelProps) {
  const t = useTranslations("runbooks.executions");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const queryClient = useQueryClient();
  const session = useOperatorSession();
  const currentUserId = session.identity?.userId;
  const invalidatePendingApprovals = useInvalidatePendingApprovals();

  const [statusFilter, setStatusFilter] = useState<"" | RunbookExecutionStatus>(
    "",
  );
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [selectedExecId, setSelectedExecId] = useState<number | null>(
    initialExecutionId ?? null,
  );
  const [sheetOpen, setSheetOpen] = useState(Boolean(initialExecutionId));
  const [approvalTtlHours, setApprovalTtlHours] = useState("24");
  const [rejectReason, setRejectReason] = useState("");
  const [freezeOverride, setFreezeOverride] = useState(false);
  const [freezeOverrideReason, setFreezeOverrideReason] = useState("");
  const [freezeBlockedHint, setFreezeBlockedHint] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (initialExecutionId) {
      setSelectedExecId(initialExecutionId);
      setSheetOpen(true);
    }
  }, [initialExecutionId]);

  useEffect(() => {
    setActionError(null);
    setRejectReason("");
    setFreezeOverride(false);
    setFreezeOverrideReason("");
    setFreezeBlockedHint(false);
    setApprovalTtlHours("24");
  }, [selectedExecId, sheetOpen]);

  const listQuery = useQuery({
    queryKey: ["runbook-executions", statusFilter, page, pageSize],
    queryFn: ({ signal }) =>
      listRunbookExecutions(
        {
          ...(statusFilter ? { status: statusFilter } : {}),
          page,
          pageSize,
        },
        { signal },
      ),
  });

  const detailQuery = useQuery({
    queryKey: ["runbook-execution-detail", selectedExecId],
    enabled: sheetOpen && selectedExecId !== null,
    queryFn: ({ signal }) => getRunbookExecution(selectedExecId!, { signal }),
  });

  const execution = detailQuery.data ?? null;
  const items = listQuery.data?.items ?? [];
  const pageInfo = listQuery.data?.pageInfo;

  async function runAction(
    actionKey: string,
    fn: () => Promise<RunbookExecution>,
    feedbackKey: string,
  ) {
    setActionError(null);
    setBusyAction(actionKey);
    try {
      const updated = await fn();
      setFreezeBlockedHint(false);
      onFeedback?.(
        t(`feedback.${feedbackKey}`, { key: updated.executionKey }),
      );
      await Promise.all([
        detailQuery.refetch(),
        queryClient.invalidateQueries({ queryKey: ["runbook-executions"] }),
      ]);
      invalidatePendingApprovals();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "change_freeze_active") {
          setFreezeBlockedHint(true);
        }
        setActionError(controlledErrorCopy(tErrors, err));
      } else {
        setActionError(tErrors("unexpected"));
      }
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-4" data-testid="runbook-executions-panel">
      <DetailPanel title={t("title")} description={t("description")}>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <select
              aria-label={t("statusFilterLabel")}
              data-testid="executions-status-filter"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as "" | RunbookExecutionStatus);
                setPage(1);
              }}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">{t("allStatuses")}</option>
              {EXEC_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {t(`statuses.${st}`)}
                </option>
              ))}
            </select>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8"
              onClick={() => void listQuery.refetch()}
            >
              <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
              {t("refresh")}
            </Button>
          </div>

          {listQuery.isPending ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : listQuery.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {listQuery.error instanceof ApiError
                ? controlledErrorCopy(tErrors, listQuery.error)
                : tErrors("unexpected")}
            </p>
          ) : items.length === 0 ? (
            <EmptyState
              title={t("emptyTitle")}
              description={t("emptyDescription")}
            />
          ) : (
            <div className="overflow-x-auto">
              <Table data-testid="runbook-executions-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("columns.execution")}</TableHead>
                    <TableHead>{t("columns.runbook")}</TableHead>
                    <TableHead>{t("columns.status")}</TableHead>
                    <TableHead>{t("columns.httpStatus")}</TableHead>
                    <TableHead>{t("columns.createdAt")}</TableHead>
                    <TableHead className="text-right">
                      {t("columns.actions")}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => (
                    <TableRow
                      key={item.id}
                      data-testid={`execution-row-${item.id}`}
                      className="cursor-pointer hover:bg-muted/40"
                      onClick={() => {
                        setSelectedExecId(item.id);
                        setSheetOpen(true);
                      }}
                    >
                      <TableCell className="font-mono text-xs font-medium text-foreground">
                        {item.executionKey}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-medium text-foreground">
                            {item.runbookName || `#${item.runbookId}`}
                          </span>
                          <Badge variant="outline" className="font-mono text-[10px]">
                            v{item.runbookVersion}
                          </Badge>
                          {item.actionKind ? (
                            <RunbookActionBadge
                              actionKind={item.actionKind}
                              className="text-[10px]"
                            />
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell>
                        <ExecutionStatusBadge status={item.status} />
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {item.httpStatus ?? "—"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-[11px] text-muted-foreground">
                        {formatDateTime(item.createdAt, locale)}
                      </TableCell>
                      <TableCell
                        className="text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          data-testid={`execution-inspect-${item.id}`}
                          onClick={() => {
                            setSelectedExecId(item.id);
                            setSheetOpen(true);
                          }}
                        >
                          {t("inspect")}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {pageInfo && pageInfo.totalItems > 0 ? (
            <PaginationControls
              pageInfo={pageInfo}
              onPageChange={(nextPage) => setPage(nextPage)}
              onPageSizeChange={(nextPageSize) => {
                setPageSize(nextPageSize);
                setPage(1);
              }}
            />
          ) : null}
        </div>
      </DetailPanel>

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent
          data-testid="runbook-execution-detail-sheet"
          className="overflow-y-auto sm:max-w-2xl"
        >
          <SheetHeader>
            <SheetTitle className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm">
                {execution ? execution.executionKey : t("detail.loading")}
              </span>
              {execution ? (
                <ExecutionStatusBadge status={execution.status} />
              ) : null}
            </SheetTitle>
            <SheetDescription>
              {execution
                ? `${execution.runbookName ?? `#${execution.runbookId}`} (v${execution.runbookVersion})`
                : t("detail.loadingDescription")}
            </SheetDescription>
          </SheetHeader>

          <div className="mt-4 space-y-4 px-4 pb-6">
            {detailQuery.isPending ? (
              <div className="space-y-2">
                <Skeleton className="h-20 w-full" />
                <Skeleton className="h-28 w-full" />
              </div>
            ) : !execution ? (
              <p className="text-sm text-muted-foreground">
                {t("detail.notFound")}
              </p>
            ) : (
              <>
                <div
                  data-testid="execution-pinned-integrity"
                  className="space-y-2 rounded-lg border border-border bg-muted/20 p-3.5 text-xs"
                >
                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                    <ShieldCheck className="size-4 text-primary" aria-hidden />
                    <span>{t("detail.pinnedTitle")}</span>
                  </div>
                  <div className="grid gap-1.5 font-mono text-[11px] text-muted-foreground sm:grid-cols-2">
                    <div>
                      {t("detail.runbookVersion")}: v{execution.runbookVersion}
                    </div>
                    <div>
                      {t("detail.targetVersion")}:{" "}
                      {execution.targetVersion !== null
                        ? `${execution.targetName || `#${execution.targetId}`} @ v${execution.targetVersion}`
                        : "—"}
                    </div>
                    <div className="sm:col-span-2">
                      {t("detail.paramsSha")}: {execution.paramsSha256}
                    </div>
                    <div>
                      {t("detail.requester")}:{" "}
                      {execution.requestedByDisplayName ||
                        execution.requestedByEmail ||
                        `#${execution.requestedByUserId}`}
                    </div>
                    <div>
                      {t("detail.httpStatus")}: {execution.httpStatus ?? "—"}
                    </div>
                    {execution.resourceDisplayName || execution.resourceName ? (
                      <div>
                        {t("detail.resource")}:{" "}
                        {execution.resourceDisplayName || execution.resourceName}
                      </div>
                    ) : null}
                    {execution.environmentName ? (
                      <div>
                        {t("detail.environment")}: {execution.environmentName}
                      </div>
                    ) : null}
                    {execution.owningTeamName ? (
                      <div>
                        {t("detail.owningTeam")}: {execution.owningTeamName}
                      </div>
                    ) : null}
                    {execution.approvedByDisplayName ? (
                      <div>
                        {t("detail.approvedBy")}: {execution.approvedByDisplayName}
                      </div>
                    ) : null}
                    {execution.executedByDisplayName ? (
                      <div>
                        {t("detail.executedBy")}: {execution.executedByDisplayName}
                      </div>
                    ) : null}
                  </div>
                  {(execution.linkedIncidentId || execution.linkedChangeId) && (
                    <div className="flex flex-wrap gap-3 border-t border-border/70 pt-2">
                      {execution.linkedIncidentId ? (
                        <Link
                          href={`/incidents/${execution.linkedIncidentId}`}
                          className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                        >
                          {t("detail.linkedIncident", {
                            id: execution.linkedIncidentId,
                          })}
                          <ExternalLink className="size-3" aria-hidden />
                        </Link>
                      ) : null}
                      {execution.linkedChangeId ? (
                        <Link
                          href={`/changes?changeId=${execution.linkedChangeId}`}
                          className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                        >
                          {t("detail.linkedChange", {
                            id: execution.linkedChangeId,
                          })}
                          <ExternalLink className="size-3" aria-hidden />
                        </Link>
                      ) : null}
                    </div>
                  )}
                </div>

                <div className="space-y-1 text-xs">
                  <p className="font-semibold text-foreground">
                    {t("detail.paramsTitle")}
                  </p>
                  <pre className="max-h-40 overflow-auto rounded-md border border-border bg-muted/25 p-2.5 font-mono text-[11px] text-foreground">
                    {JSON.stringify(execution.params ?? {}, null, 2)}
                  </pre>
                </div>

                {actionError ? (
                  <div
                    role="alert"
                    data-testid="execution-detail-error"
                    className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
                  >
                    {actionError}
                  </div>
                ) : null}

                {canMutate ? (
                  <div className="space-y-3 border-t border-border pt-3">
                    {execution.status === "pending_approval" ? (
                      <div className="space-y-3 rounded-lg border border-border bg-card p-3">
                        <p className="text-xs text-muted-foreground">
                          {t("detail.twoPersonNotice")}
                        </p>
                        {currentUserId !== undefined &&
                        execution.requestedByUserId === currentUserId ? (
                          <p
                            role="status"
                            data-testid="execution-sod-notice"
                            className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-900 dark:text-amber-200"
                          >
                            {t("detail.sodSelfApproveNotice")}
                          </p>
                        ) : null}
                        <div className="flex flex-wrap items-end gap-2">
                          <Input
                            aria-label={t("detail.approvalTtlHours")}
                            type="number"
                            min={1}
                            max={168}
                            value={approvalTtlHours}
                            onChange={(e) =>
                              setApprovalTtlHours(e.target.value)
                            }
                            className="h-8 w-24 text-xs"
                            disabled={
                              busyAction !== null ||
                              (currentUserId !== undefined &&
                                execution.requestedByUserId === currentUserId)
                            }
                          />
                          <Button
                            type="button"
                            size="sm"
                            data-testid="execution-action-approve"
                            disabled={
                              busyAction !== null ||
                              (currentUserId !== undefined &&
                                execution.requestedByUserId === currentUserId)
                            }
                            onClick={() => {
                              const ttl = Number.parseInt(approvalTtlHours, 10);
                              void runAction(
                                "approve",
                                () =>
                                  approveRunbookExecution(execution.id, {
                                    ...(Number.isInteger(ttl) &&
                                    ttl >= 1 &&
                                    ttl <= 168
                                      ? { approvalTtlHours: ttl }
                                      : {}),
                                  }),
                                "approved",
                              );
                            }}
                          >
                            <CheckCircle2
                              className="mr-1.5 size-3.5"
                              aria-hidden
                            />
                            <StablePendingLabel
                              pending={busyAction === "approve"}
                              idle={t("actions.approve")}
                              pendingLabel={t("actions.approving")}
                            />
                          </Button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
                          <Input
                            aria-label={t("detail.rejectReason")}
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            placeholder={t("detail.rejectPlaceholder")}
                            className="h-8 min-w-[180px] flex-1 text-xs"
                            disabled={busyAction !== null}
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid="execution-action-reject"
                            disabled={busyAction !== null}
                            onClick={() =>
                              void runAction(
                                "reject",
                                () =>
                                  rejectRunbookExecution(execution.id, {
                                    reason: rejectReason.trim() || undefined,
                                  }),
                                "rejected",
                              )
                            }
                          >
                            <XCircle className="mr-1.5 size-3.5" aria-hidden />
                            {t("actions.reject")}
                          </Button>
                        </div>
                      </div>
                    ) : null}

                    {execution.status === "approved" ? (
                      <div className="space-y-3 rounded-lg border border-border bg-card p-3">
                        {freezeBlockedHint ? (
                          <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs text-amber-800 dark:text-amber-200">
                            <AlertTriangle
                              className="mt-0.5 size-4 shrink-0"
                              aria-hidden
                            />
                            <span>{t("detail.freezeBlockedGuidance")}</span>
                          </div>
                        ) : null}

                        {isAdmin ? (
                          <div className="space-y-2 rounded-md border border-border/70 bg-muted/20 p-2.5">
                            <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                              <input
                                type="checkbox"
                                data-testid="execution-freeze-override-toggle"
                                checked={freezeOverride}
                                onChange={(e) =>
                                  setFreezeOverride(e.target.checked)
                                }
                                disabled={busyAction !== null}
                              />
                              <span>{t("actions.emergencyFreezeOverride")}</span>
                            </label>
                            {freezeOverride ? (
                              <Textarea
                                data-testid="execution-freeze-override-reason"
                                value={freezeOverrideReason}
                                onChange={(e) =>
                                  setFreezeOverrideReason(e.target.value)
                                }
                                placeholder={t("detail.freezeOverridePlaceholder")}
                                rows={2}
                                disabled={busyAction !== null}
                              />
                            ) : null}
                          </div>
                        ) : null}

                        <Button
                          type="button"
                          size="sm"
                          data-testid="execution-action-execute"
                          disabled={
                            busyAction !== null ||
                            (freezeOverride &&
                              freezeOverrideReason.trim().length < 10)
                          }
                          onClick={() =>
                            void runAction(
                              "execute",
                              () =>
                                executeRunbookExecution(execution.id, {
                                  ...(freezeOverride
                                    ? {
                                        freezeOverride: true,
                                        freezeOverrideReason:
                                          freezeOverrideReason.trim(),
                                      }
                                    : {}),
                                }),
                              "executed",
                            )
                          }
                        >
                          <Play className="mr-1.5 size-3.5" aria-hidden />
                          <StablePendingLabel
                            pending={busyAction === "execute"}
                            idle={t("actions.execute")}
                            pendingLabel={t("actions.executing")}
                          />
                        </Button>
                      </div>
                    ) : null}

                    {execution.status === "pending_approval" ||
                    execution.status === "approved" ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="execution-action-cancel"
                        disabled={busyAction !== null}
                        onClick={() =>
                          void runAction(
                            "cancel",
                            () => cancelRunbookExecution(execution.id),
                            "cancelled",
                          )
                        }
                      >
                        {t("actions.cancel")}
                      </Button>
                    ) : null}
                  </div>
                ) : null}

                <div className="space-y-1.5 border-t border-border pt-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">
                      {t("detail.outputTitle")}
                    </span>
                    {execution.errorCode ? (
                      <Badge variant="destructive" className="font-mono text-[10px]">
                        {execution.errorCode}
                      </Badge>
                    ) : null}
                  </div>
                  <pre
                    data-testid="execution-output-log"
                    className="max-h-56 overflow-auto rounded-md border border-border bg-muted/35 p-3 font-mono text-[11px] whitespace-pre-wrap text-foreground"
                  >
                    {execution.outputSummary || t("detail.noOutput")}
                  </pre>
                </div>
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
