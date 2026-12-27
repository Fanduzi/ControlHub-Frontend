"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { Download, Plus, RefreshCw, Shield, Terminal } from "lucide-react";

import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { useInvalidatePendingApprovals } from "@/components/providers/pending-approvals-provider";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { consumeDataExportDraft } from "@/lib/data-export-draft";
import Link from "@/lib/link";
import { usePathname, useRouter, useSearchParams } from "@/lib/router";
import { ApiError } from "@/services/api-client";
import { getDataExport, listDataExports } from "@/services/data-exports";
import { getQueryTargets } from "@/services/query-targets";
import type {
  DataExportStatus,
  DataExportTicket,
  DataExportWorkbenchDraft,
} from "@/types/data-export";
import type { QueryTarget } from "@/types/query-target";
import type { PageInfo } from "@/types/resource";

import {
  CreateDataExportDialog,
  formatTargetOptionLabel,
  isDataExportTargetEligible,
} from "./create-data-export-dialog";
import {
  DataExportDetailDrawer,
  formatByteSize,
  statusBadgeVariant,
} from "./data-export-detail-drawer";

const STATUS_FILTER_OPTIONS: readonly DataExportStatus[] = [
  "pending_approval",
  "approved",
  "running",
  "ready",
  "consumed",
  "rejected",
  "cancelled",
  "revoked",
  "expired",
  "failed",
];

const PAGE_SIZE = 20;

function isWriterRole(role: string | undefined): boolean {
  return role === "admin" || role === "editor" || role === "operator";
}

export function DataExportsConsole() {
  const t = useTranslations("dataExports");
  const tErrors = useTranslations("errors");
  const tPagination = useTranslations("pagination");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { identity, loading: sessionLoading } = useOperatorSession();

  const isAdmin = !sessionLoading && identity?.role === "admin";
  const isViewer = !sessionLoading && identity?.role === "viewer";
  const canSubmit = !sessionLoading && isWriterRole(identity?.role);

  const initialUrlStatus = searchParams.get("status");
  const resolvedUrlStatus =
    initialUrlStatus &&
    (STATUS_FILTER_OPTIONS as readonly string[]).includes(initialUrlStatus)
      ? initialUrlStatus
      : "all";

  const [targets, setTargets] = useState<QueryTarget[]>([]);
  const [targetsLoaded, setTargetsLoaded] = useState(false);
  const [items, setItems] = useState<DataExportTicket[]>([]);
  const [serverPendingCount, setServerPendingCount] = useState<number | null>(
    null,
  );
  const [serverReadyCount, setServerReadyCount] = useState<number | null>(null);
  const [pagination, setPagination] = useState<PageInfo>({
    page: 1,
    pageSize: PAGE_SIZE,
    totalItems: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPreviousPage: false,
  });
  const [statusFilter, setStatusFilter] = useState<string>(resolvedUrlStatus);
  const prevUrlStatusRef = useRef(resolvedUrlStatus);
  useEffect(() => {
    if (prevUrlStatusRef.current !== resolvedUrlStatus) {
      prevUrlStatusRef.current = resolvedUrlStatus;
      setStatusFilter(resolvedUrlStatus);
      setPage(1);
    }
  }, [resolvedUrlStatus]);
  const [targetFilter, setTargetFilter] = useState<string>("all");
  const [mineOnly, setMineOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [listRefreshTick, setListRefreshTick] = useState(0);

  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [pendingDraft, setPendingDraft] =
    useState<DataExportWorkbenchDraft | null>(null);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedTicket, setSelectedTicket] =
    useState<DataExportTicket | null>(null);
  const [detailLoadedForId, setDetailLoadedForId] = useState<number | null>(
    null,
  );
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const listReqGenRef = useRef(0);
  const detailReqGenRef = useRef(0);
  const selectedIdRef = useRef<number | null>(null);
  const selectedStatusRef = useRef<DataExportStatus | null>(null);
  selectedStatusRef.current = selectedTicket?.status ?? null;
  const draftConsumedRef = useRef(false);

  const eligibleTargets = useMemo(
    () => targets.filter(isDataExportTargetEligible),
    [targets],
  );

  const invalidatePendingApprovals = useInvalidatePendingApprovals();
  const triggerListRefresh = useCallback(() => {
    setListRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void getQueryTargets({ pageSize: 100 }, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setTargets(res.items);
          setTargetsLoaded(true);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setTargetsLoaded(true);
        }
      });
    return () => controller.abort();
  }, []);

  // Consume one-shot workbench draft ONLY after identity resolves to a writer role.
  useEffect(() => {
    if (sessionLoading || !canSubmit || draftConsumedRef.current) {
      return;
    }
    draftConsumedRef.current = true;
    const draft = consumeDataExportDraft();
    if (draft) {
      setPendingDraft(draft);
      setCreateOpen(true);
    }
  }, [sessionLoading, canSubmit]);

  // Close create dialog automatically if operator role loses write permission.
  useEffect(() => {
    if (!canSubmit && createOpen) {
      setCreateOpen(false);
      setPendingDraft(null);
    }
  }, [canSubmit, createOpen]);

  useEffect(() => {
    const controller = new AbortController();
    const gen = ++listReqGenRef.current;
    setLoading(true);
    setListError(null);
    void listDataExports({
      status:
        statusFilter !== "all"
          ? (statusFilter as DataExportStatus)
          : undefined,
      targetResourceId:
        targetFilter !== "all" ? Number(targetFilter) : undefined,
      mine: mineOnly ? true : undefined,
      page,
      pageSize: PAGE_SIZE,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted || listReqGenRef.current !== gen) return;
        // Clamp out-of-range page (e.g. removing the last row on page 2) instead
        // of stranding the operator on an empty page with hidden pagination.
        if (
          res.items.length === 0 &&
          res.pagination.totalPages > 0 &&
          page > res.pagination.totalPages
        ) {
          setPage(res.pagination.totalPages);
          return;
        }
        setItems(res.items);
        setPagination(res.pagination);
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted || listReqGenRef.current !== gen) return;
        setListError(
          controlledErrorCopy(tErrors, err instanceof ApiError ? err : {}),
        );
        setLoading(false);
      });

    return () => controller.abort();
  }, [statusFilter, targetFilter, mineOnly, page, listRefreshTick, tErrors]);

  const fetchDetailForActive = useCallback(
    async (id: number) => {
      if (selectedIdRef.current !== id) return;
      const gen = ++detailReqGenRef.current;
      setDetailLoading(true);
      setDetailError(null);
      try {
        const fresh = await getDataExport(id);
        if (detailReqGenRef.current !== gen || selectedIdRef.current !== id) {
          return;
        }
        const prevStatus = selectedStatusRef.current;
        if (
          prevStatus !== null &&
          prevStatus !== fresh.status &&
          (fresh.status === "ready" || fresh.status === "failed")
        ) {
          invalidatePendingApprovals();
        }
        setSelectedTicket((prev) => {
          if (prev && prev.id === fresh.id && fresh.version < prev.version) {
            return prev;
          }
          return fresh;
        });
        setDetailLoadedForId(id);
      } catch (err) {
        if (detailReqGenRef.current !== gen || selectedIdRef.current !== id) {
          return;
        }
        setDetailError(
          controlledErrorCopy(tErrors, err instanceof ApiError ? err : {}),
        );
      } finally {
        if (detailReqGenRef.current === gen && selectedIdRef.current === id) {
          setDetailLoading(false);
        }
      }
    },
    [invalidatePendingApprovals, tErrors],
  );

  const openDetail = useCallback(
    (id: number, seed?: DataExportTicket) => {
      selectedIdRef.current = id;
      setSelectedId(id);
      const seedHasFullStatement =
        seed !== undefined &&
        typeof seed.statement === "string" &&
        seed.statement.length > 0;
      setSelectedTicket(seed ?? null);
      setDetailLoadedForId(seedHasFullStatement ? id : null);
      setDetailError(null);
      void fetchDetailForActive(id);
    },
    [fetchDetailForActive],
  );

  // Refresh detail ONLY if the operator is still viewing that exact ticket,
  // while always refreshing the list under current active filters/page.
  const refreshDetailIfStillOpen = useCallback(
    (expectedId: number) => {
      triggerListRefresh();
      if (selectedIdRef.current === expectedId) {
        void fetchDetailForActive(expectedId);
      }
    },
    [fetchDetailForActive, triggerListRefresh],
  );

  // Sequential polling (schedules next tick only AFTER prior GET settles) so slow
  // responses never pile up or discard each other while ticket is approved/running.
  const selectedStatus = selectedTicket?.status;
  useEffect(() => {
    if (
      selectedId === null ||
      (selectedStatus !== "approved" && selectedStatus !== "running")
    ) {
      return;
    }
    let cancelled = false;
    let timerId: number | null = null;

    const scheduleNext = () => {
      if (cancelled) return;
      timerId = window.setTimeout(async () => {
        if (cancelled || selectedIdRef.current !== selectedId) return;
        await fetchDetailForActive(selectedId);
        if (cancelled || selectedIdRef.current !== selectedId) return;
        triggerListRefresh();
        scheduleNext();
      }, 3000);
    };

    scheduleNext();
    return () => {
      cancelled = true;
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [selectedId, selectedStatus, fetchDetailForActive, triggerListRefresh]);

  // Server-backed KPI counts so pending/ready cards never undercount when
  // matching tickets sit on page 2+.
  useEffect(() => {
    const controller = new AbortController();
    const targetResId =
      targetFilter !== "all" ? Number(targetFilter) : undefined;
    const mine = mineOnly ? true : undefined;
    void Promise.all([
      listDataExports({
        status: "pending_approval",
        targetResourceId: targetResId,
        mine,
        page: 1,
        pageSize: 1,
        signal: controller.signal,
      }).catch(() => null),
      listDataExports({
        status: "ready",
        targetResourceId: targetResId,
        mine,
        page: 1,
        pageSize: 1,
        signal: controller.signal,
      }).catch(() => null),
    ]).then(([pendingRes, readyRes]) => {
      if (controller.signal.aborted) return;
      if (pendingRes?.pagination) {
        setServerPendingCount(pendingRes.pagination.totalItems);
      }
      if (readyRes?.pagination) {
        setServerReadyCount(readyRes.pagination.totalItems);
      }
    });
    return () => controller.abort();
  }, [targetFilter, mineOnly, listRefreshTick]);

  const sortedItems = useMemo(() => {
    if (statusFilter !== "all") return items;
    const priority = (status: DataExportStatus): number => {
      if (status === "pending_approval") return 0;
      if (status === "ready") return 1;
      if (status === "approved" || status === "running") return 2;
      return 3;
    };
    return [...items].sort((a, b) => priority(a.status) - priority(b.status));
  }, [items, statusFilter]);

  const pendingCount = useMemo(
    () =>
      serverPendingCount ??
      items.filter((item) => item.status === "pending_approval").length,
    [serverPendingCount, items],
  );
  const readyCount = useMemo(
    () =>
      serverReadyCount ??
      items.filter((item) => item.status === "ready").length,
    [serverReadyCount, items],
  );

  function handleCloseDrawer(nextOpen: boolean) {
    if (!nextOpen) {
      selectedIdRef.current = null;
      detailReqGenRef.current += 1;
      setSelectedId(null);
      setSelectedTicket(null);
      setDetailLoadedForId(null);
      setDetailError(null);
      setDetailLoading(false);
    }
  }

  function handleTicketCreated(created: DataExportTicket) {
    setPendingDraft(null);
    setBannerMessage(t("create.submittedSuccess", { id: created.id }));
    setPage(1);
    triggerListRefresh();
    invalidatePendingApprovals();
    openDetail(created.id, created);
  }

  function handleTicketMutated(updated: DataExportTicket) {
    setItems((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item)),
    );
    if (selectedIdRef.current === updated.id) {
      // Invalidate any older in-flight detail GET so it cannot overwrite this mutation.
      detailReqGenRef.current += 1;
      setDetailLoading(false);
      setDetailError(null);
      setSelectedTicket((prev) => {
        if (prev && prev.id === updated.id && updated.version < prev.version) {
          return prev;
        }
        return updated;
      });
      if (typeof updated.statement === "string" && updated.statement.length > 0) {
        setDetailLoadedForId(updated.id);
      }
    }
    triggerListRefresh();
    invalidatePendingApprovals();
  }

  const statusFilterLabel =
    statusFilter === "all"
      ? t("filters.allStatuses")
      : t(`status.${statusFilter as DataExportStatus}`);

  const selectedFilterTarget = useMemo(
    () =>
      eligibleTargets.find(
        (target) => String(target.resourceId) === targetFilter,
      ),
    [eligibleTargets, targetFilter],
  );
  const targetFilterLabel = selectedFilterTarget
    ? formatTargetOptionLabel(selectedFilterTarget)
    : t("filters.allTargets");

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <>
            <Link
              href="/query"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <Terminal className="mr-1.5 size-3.5" aria-hidden />
              {t("actions.openWorkbench")}
            </Link>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={triggerListRefresh}
              disabled={loading}
            >
              <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
              {t("actions.refresh")}
            </Button>
            {canSubmit ? (
              <Button
                type="button"
                size="sm"
                data-testid="new-data-export-btn"
                onClick={() => {
                  setPendingDraft(null);
                  setCreateOpen(true);
                }}
              >
                <Plus className="mr-1.5 size-3.5" aria-hidden />
                {t("actions.newTicket")}
              </Button>
            ) : null}
          </>
        }
      />

      {isViewer ? (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-4 py-2.5 text-xs text-muted-foreground">
          <Shield className="size-4 shrink-0" aria-hidden />
          <span>{t("stats.viewerNotice")}</span>
        </div>
      ) : null}

      {bannerMessage ? (
        <div
          role="status"
          data-testid="data-exports-banner"
          className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-800 dark:text-emerald-200"
        >
          {bannerMessage}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">{t("stats.total")}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
              {pagination.totalItems}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">
              {t("stats.pendingApproval")}
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
              {pendingCount}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">
              {t("stats.readyToDownload")}
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
              {readyCount}
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-4">
        <div className="min-w-44 space-y-1">
          <label
            htmlFor="export-filter-status"
            className="text-xs font-medium text-muted-foreground"
          >
            {t("filters.statusLabel")}
          </label>
          <Select
            value={statusFilter}
            onValueChange={(value) => {
              if (value) {
                setStatusFilter(value);
                setPage(1);
                if (searchParams.has("status")) {
                  const next = new URLSearchParams(searchParams.toString());
                  if (value === "all") {
                    next.delete("status");
                  } else {
                    next.set("status", value);
                  }
                  const qs = next.toString();
                  router.replace(qs ? `${pathname}?${qs}` : pathname);
                }
              }
            }}
          >
            <SelectTrigger
              id="export-filter-status"
              aria-label={t("filters.statusLabel")}
              className="w-full"
            >
              <SelectValue>{statusFilterLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("filters.allStatuses")}</SelectItem>
              {STATUS_FILTER_OPTIONS.map((status) => (
                <SelectItem key={status} value={status}>
                  {t(`status.${status}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="min-w-56 space-y-1">
          <label
            htmlFor="export-filter-target"
            className="text-xs font-medium text-muted-foreground"
          >
            {t("filters.targetLabel")}
          </label>
          <Select
            value={targetFilter}
            onValueChange={(value) => {
              if (value) {
                setTargetFilter(value);
                setPage(1);
              }
            }}
          >
            <SelectTrigger
              id="export-filter-target"
              aria-label={t("filters.targetLabel")}
              className="w-full"
            >
              <SelectValue>{targetFilterLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("filters.allTargets")}</SelectItem>
              {eligibleTargets.map((target) => (
                <SelectItem
                  key={target.resourceId}
                  value={String(target.resourceId)}
                >
                  {formatTargetOptionLabel(target)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border border-border px-3 text-xs font-medium text-foreground">
          <input
            type="checkbox"
            checked={mineOnly}
            onChange={(e) => {
              setMineOnly(e.target.checked);
              setPage(1);
            }}
            className="size-3.5 rounded border-border"
          />
          {t("filters.mineOnly")}
        </label>
      </div>

      {listError ? (
        <div
          role="alert"
          className="rounded-md border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-800 dark:text-rose-200"
        >
          {listError}
        </div>
      ) : null}

      {!loading && items.length === 0 ? (
        <EmptyState
          title={t("table.emptyTitle")}
          description={t("table.emptyDescription")}
          icon={<Download className="size-8" aria-hidden />}
          action={
            canSubmit ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setPendingDraft(null);
                  setCreateOpen(true);
                }}
              >
                <Plus className="mr-1.5 size-3.5" aria-hidden />
                {t("actions.newTicket")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/30 text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">{t("table.ticket")}</th>
                <th className="px-4 py-3 font-medium">{t("table.target")}</th>
                <th className="px-4 py-3 font-medium">
                  {t("table.statement")}
                </th>
                <th className="px-4 py-3 font-medium">
                  {t("table.formatRows")}
                </th>
                <th className="px-4 py-3 font-medium">{t("table.status")}</th>
                <th className="px-4 py-3 font-medium">
                  {t("table.downloads")}
                </th>
                <th className="py-3 pl-4 pr-14 text-right font-medium">
                  {t("table.actions")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sortedItems.map((ticket) => {
                const isProd = ticket.targetTier === "production";
                return (
                  <tr
                    key={ticket.id}
                    data-testid={`export-row-${ticket.id}`}
                    className="transition-colors hover:bg-muted/20"
                  >
                    <td className="px-4 py-3 align-top">
                      <div className="font-mono text-xs font-semibold tabular-nums text-foreground">
                        #{ticket.id}
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {ticket.requesterEmail || `#${ticket.requesterUserId}`}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
                        <span>
                          {ticket.targetDisplayName ||
                            `#${ticket.targetResourceId}`}
                        </span>
                        {isProd ? (
                          <Badge variant="destructive" className="text-[10px]">
                            {t("table.prodBadge")}
                          </Badge>
                        ) : null}
                      </div>
                      <div className="mt-0.5 font-mono text-xs text-muted-foreground">
                        {ticket.engine.toUpperCase()} · {ticket.databaseName}
                        {ticket.schemaName ? `.${ticket.schemaName}` : ""}
                      </div>
                    </td>
                    <td className="max-w-xs px-4 py-3 align-top">
                      <p className="truncate font-mono text-xs text-foreground">
                        {ticket.statementPreview || ticket.statement}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {ticket.maskedColumns.length > 0 ? (
                          <Badge variant="secondary" className="text-[10px]">
                            {t("table.maskedBadge", {
                              count: ticket.maskedColumns.length,
                            })}
                          </Badge>
                        ) : null}
                        {ticket.truncated ? (
                          <Badge variant="outline" className="text-[10px]">
                            {t("table.truncatedBadge")}
                          </Badge>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top font-mono text-xs tabular-nums">
                      <div className="font-medium text-foreground">
                        {ticket.format.toUpperCase()}
                      </div>
                      <div className="mt-0.5 text-muted-foreground">
                        {ticket.rowCount > 0
                          ? t("table.rowsExported", {
                              rows: ticket.rowCount.toLocaleString(),
                              cap: ticket.maxRows.toLocaleString(),
                            })
                          : t("table.maxRowsCap", {
                              cap: ticket.maxRows.toLocaleString(),
                            })}
                      </div>
                      {ticket.artifactBytes > 0 ? (
                        <div className="text-muted-foreground">
                          {formatByteSize(ticket.artifactBytes)}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <Badge variant={statusBadgeVariant(ticket.status)}>
                        {t(`status.${ticket.status}`)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 align-top font-mono text-xs tabular-nums text-foreground">
                      {t("table.downloadsRatio", {
                        used: ticket.downloadCount,
                        max: ticket.maxDownloads,
                      })}
                    </td>
                    <td className="py-3 pl-4 pr-14 text-right align-top">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        data-testid={`open-export-detail-${ticket.id}`}
                        onClick={() => openDetail(ticket.id, ticket)}
                      >
                        {t("actions.viewDetail")}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {pagination.totalPages > 1 ? (
            <div
              data-pagination-controls="true"
              className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground"
            >
              <span className="tabular-nums">
                {pagination.page} / {pagination.totalPages}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!pagination.hasPreviousPage || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  {tPagination("previous")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!pagination.hasNextPage || loading}
                  onClick={() => setPage((p) => p + 1)}
                >
                  {tPagination("next")}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {canSubmit ? (
        <CreateDataExportDialog
          open={createOpen}
          onOpenChange={(nextOpen) => {
            setCreateOpen(nextOpen);
            if (!nextOpen) {
              setPendingDraft(null);
            }
          }}
          targets={targets}
          targetsLoaded={targetsLoaded}
          initialDraft={pendingDraft}
          onCreated={handleTicketCreated}
          onStaleCreated={() => {
            triggerListRefresh();
            invalidatePendingApprovals();
          }}
        />
      ) : null}

      <DataExportDetailDrawer
        open={selectedId !== null}
        ticket={selectedTicket}
        detailReady={selectedId !== null && detailLoadedForId === selectedId}
        loading={detailLoading}
        loadError={detailError}
        isAdmin={isAdmin}
        onOpenChange={handleCloseDrawer}
        onRefresh={refreshDetailIfStillOpen}
        onMutated={handleTicketMutated}
      />
    </div>
  );
}
