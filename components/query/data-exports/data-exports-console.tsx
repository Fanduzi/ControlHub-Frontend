"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { Download, Plus, RefreshCw, Shield, Terminal } from "lucide-react";

import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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

export function DataExportsConsole() {
  const t = useTranslations("dataExports");
  const tErrors = useTranslations("errors");
  const tPagination = useTranslations("pagination");
  const { identity } = useOperatorSession();

  const isAdmin = identity?.role === "admin";
  const isViewer = identity?.role === "viewer";
  const currentUserId = identity?.userId;

  const [targets, setTargets] = useState<QueryTarget[]>([]);
  const [items, setItems] = useState<DataExportTicket[]>([]);
  const [pagination, setPagination] = useState<PageInfo>({
    page: 1,
    pageSize: PAGE_SIZE,
    totalItems: 0,
    totalPages: 0,
    hasNextPage: false,
    hasPreviousPage: false,
  });
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [targetFilter, setTargetFilter] = useState<string>("all");
  const [mineOnly, setMineOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [pendingDraft, setPendingDraft] =
    useState<DataExportWorkbenchDraft | null>(null);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [selectedTicket, setSelectedTicket] =
    useState<DataExportTicket | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const listReqGenRef = useRef(0);
  const detailReqGenRef = useRef(0);
  const selectedIdRef = useRef<number | null>(null);
  const draftConsumedRef = useRef(false);

  const eligibleTargets = useMemo(
    () => targets.filter(isDataExportTargetEligible),
    [targets],
  );

  useEffect(() => {
    const controller = new AbortController();
    void getQueryTargets({ pageSize: 100 }, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setTargets(res.items);
        }
      })
      .catch(() => {
        // Non-fatal: target filter still works by server response.
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (draftConsumedRef.current || isViewer) {
      return;
    }
    draftConsumedRef.current = true;
    const draft = consumeDataExportDraft();
    if (draft) {
      setPendingDraft(draft);
      setCreateOpen(true);
    }
  }, [isViewer]);

  const loadList = useCallback(async () => {
    const gen = ++listReqGenRef.current;
    setLoading(true);
    setListError(null);
    try {
      const res = await listDataExports({
        status:
          statusFilter !== "all"
            ? (statusFilter as DataExportStatus)
            : undefined,
        targetResourceId:
          targetFilter !== "all" ? Number(targetFilter) : undefined,
        mine: mineOnly ? true : undefined,
        page,
        pageSize: PAGE_SIZE,
      });
      if (listReqGenRef.current !== gen) return;
      setItems(res.items);
      setPagination(res.pagination);
    } catch (err) {
      if (listReqGenRef.current !== gen) return;
      setListError(
        controlledErrorCopy(tErrors, err instanceof ApiError ? err : {}),
      );
    } finally {
      if (listReqGenRef.current === gen) {
        setLoading(false);
      }
    }
  }, [statusFilter, targetFilter, mineOnly, page, tErrors]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const loadDetail = useCallback(
    async (id: number, seed?: DataExportTicket) => {
      selectedIdRef.current = id;
      setSelectedId(id);
      if (seed) {
        setSelectedTicket(seed);
      }
      const gen = ++detailReqGenRef.current;
      setDetailLoading(true);
      setDetailError(null);
      try {
        const fresh = await getDataExport(id);
        if (detailReqGenRef.current !== gen || selectedIdRef.current !== id) {
          return;
        }
        setSelectedTicket(fresh);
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
    [tErrors],
  );

  // Gentle auto-refresh when viewing an approved/running ticket so the operator
  // observes the background worker transition into ready/failed automatically.
  const selectedStatus = selectedTicket?.status;
  useEffect(() => {
    if (
      selectedId === null ||
      (selectedStatus !== "approved" && selectedStatus !== "running")
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      void loadDetail(selectedId);
      void loadList();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [selectedId, selectedStatus, loadDetail, loadList]);

  const pendingCount = useMemo(
    () => items.filter((item) => item.status === "pending_approval").length,
    [items],
  );
  const readyCount = useMemo(
    () => items.filter((item) => item.status === "ready").length,
    [items],
  );

  function handleCloseDrawer(nextOpen: boolean) {
    if (!nextOpen) {
      selectedIdRef.current = null;
      detailReqGenRef.current += 1;
      setSelectedId(null);
      setSelectedTicket(null);
      setDetailError(null);
      setDetailLoading(false);
    }
  }

  function handleTicketCreated(created: DataExportTicket) {
    setPendingDraft(null);
    setBannerMessage(t("create.submittedSuccess", { id: created.id }));
    setPage(1);
    void loadList();
    void loadDetail(created.id, created);
  }

  function handleTicketMutated(updated: DataExportTicket) {
    setItems((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item)),
    );
    if (selectedIdRef.current === updated.id) {
      setSelectedTicket(updated);
    }
    void loadList();
  }

  return (
    <div className="space-y-6">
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
              render={<Link href="/query" />}
            >
              <Terminal className="mr-1.5 size-3.5" aria-hidden />
              {t("actions.openWorkbench")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadList()}
              disabled={loading}
            >
              <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
              {t("actions.refresh")}
            </Button>
            {!isViewer ? (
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
              }
            }}
          >
            <SelectTrigger
              id="export-filter-status"
              aria-label={t("filters.statusLabel")}
            >
              <SelectValue />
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
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("filters.allTargets")}</SelectItem>
              {eligibleTargets.map((target) => (
                <SelectItem
                  key={target.resourceId}
                  value={String(target.resourceId)}
                >
                  {target.resourceName} ({target.connectionContext.engine})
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
            !isViewer ? (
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
                <th className="px-4 py-3 text-right font-medium">
                  {t("table.actions")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {items.map((ticket) => {
                const isProd =
                  ticket.targetEnvironment.toLowerCase() === "production" ||
                  ticket.targetEnvironment.toLowerCase() === "prod";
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
                    <td className="px-4 py-3 text-right align-top">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        data-testid={`open-export-detail-${ticket.id}`}
                        onClick={() => void loadDetail(ticket.id, ticket)}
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
            <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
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

      <CreateDataExportDialog
        open={createOpen}
        onOpenChange={(nextOpen) => {
          setCreateOpen(nextOpen);
          if (!nextOpen) {
            setPendingDraft(null);
          }
        }}
        targets={targets}
        initialDraft={pendingDraft}
        onCreated={handleTicketCreated}
      />

      <DataExportDetailDrawer
        open={selectedId !== null}
        ticket={selectedTicket}
        loading={detailLoading}
        loadError={detailError}
        isAdmin={isAdmin}
        currentUserId={currentUserId}
        onOpenChange={handleCloseDrawer}
        onRefresh={() => {
          if (selectedId !== null) {
            void loadDetail(selectedId);
            void loadList();
          }
        }}
        onMutated={handleTicketMutated}
      />
    </div>
  );
}
