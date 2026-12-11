"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpenCheck,
  History,
  Plus,
  RefreshCw,
  Search,
  ServerCog,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { PaginationControls } from "@/components/blocks/pagination-controls";
import { SlidingSegmentedControl } from "@/components/motion/sliding-segmented-control";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useDebounceCallback } from "@/hooks/use-debounce";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { parsePositiveDecimalInteger } from "@/lib/list-page-search-params";
import { useRouter, useSearchParams } from "@/lib/router";
import { ApiError } from "@/services/api-client";
import { listResources } from "@/services/resources";
import { listRunbooks, listRunbookTargets } from "@/services/runbooks";
import { listEnvironments } from "@/services/settings";
import { listPublicTeams } from "@/services/teams";
import type {
  RunbookActionKind,
  RunbookExecution,
  RunbookStatus,
} from "@/types/runbook";
import { RunbookCreateDialog } from "./runbook-create-dialog";
import { RunbookDetailSheet } from "./runbook-detail-sheet";
import { RunbookExecutionsPanel } from "./runbook-executions-panel";
import { RunbookActionBadge, RunbookStatusBadge } from "./runbook-helpers";
import { RunbookTargetsPanel } from "./runbook-targets-panel";

type RunbooksTab = "catalog" | "executions" | "targets";

const STATUS_OPTIONS: readonly RunbookStatus[] = [
  "draft",
  "published",
  "archived",
];

const ACTION_KIND_OPTIONS: readonly RunbookActionKind[] = [
  "sop_only",
  "webhook_call",
  "k8s_rollout_restart",
  "k8s_scale_deployment",
  "k8s_cordon_node",
  "k8s_uncordon_node",
  "ci_dispatch",
];

export function RunbooksPage() {
  const t = useTranslations("runbooks");
  const tErrors = useTranslations("errors");
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const session = useOperatorSession();

  const role = session.identity?.role;
  const canMutate = role !== "viewer";
  const isAdmin = role === "admin";

  const initialTabParam = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState<RunbooksTab>(
    initialTabParam === "executions"
      ? "executions"
      : initialTabParam === "targets" && isAdmin
        ? "targets"
        : "catalog",
  );

  const [statusFilter, setStatusFilter] = useState<"" | RunbookStatus>("");
  const [actionKindFilter, setActionKindFilter] = useState<
    "" | RunbookActionKind
  >("");
  const [resourceTypeFilter, setResourceTypeFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const updateDebouncedSearch = useDebounceCallback((next: string) => {
    setDebouncedSearch(next);
  }, 250);

  const page =
    parsePositiveDecimalInteger(searchParams.get("page") ?? undefined) ?? 1;
  const pageSize =
    parsePositiveDecimalInteger(searchParams.get("pageSize") ?? undefined) ??
    20;

  const urlRunbookId = parsePositiveDecimalInteger(
    searchParams.get("runbookId") ?? undefined,
  );
  const urlIncidentId = parsePositiveDecimalInteger(
    searchParams.get("incidentId") ?? undefined,
  );
  const urlExecutionId = parsePositiveDecimalInteger(
    searchParams.get("executionId") ?? undefined,
  );

  const [selectedRunbookId, setSelectedRunbookId] = useState<number | null>(
    urlRunbookId ?? null,
  );
  const [detailOpen, setDetailOpen] = useState(Boolean(urlRunbookId));
  const [focusedExecutionId, setFocusedExecutionId] = useState<number | null>(
    urlExecutionId ?? null,
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (urlRunbookId) {
      setSelectedRunbookId(urlRunbookId);
      setDetailOpen(true);
    }
  }, [urlRunbookId]);

  useEffect(() => {
    if (urlExecutionId) {
      setFocusedExecutionId(urlExecutionId);
      setActiveTab("executions");
    }
  }, [urlExecutionId]);

  const refsQuery = useQuery({
    queryKey: ["runbooks-reference-data"],
    queryFn: async () => {
      const [environments, teamsRes, resourcesRes] = await Promise.all([
        listEnvironments().catch(() => []),
        listPublicTeams().catch(() => ({ items: [] })),
        listResources({ page: 1, pageSize: 100 }).catch(() => ({
          items: [],
          pageInfo: {
            page: 1,
            pageSize: 100,
            totalItems: 0,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        })),
      ]);
      return {
        environments,
        teams: teamsRes.items,
        resources: resourcesRes.items,
      };
    },
  });

  const adminTargetsQuery = useQuery({
    queryKey: ["admin-runbook-targets"],
    queryFn: ({ signal }) => listRunbookTargets({ signal }),
    enabled: isAdmin,
    retry: false,
  });

  const environments = useMemo(
    () => refsQuery.data?.environments ?? [],
    [refsQuery.data?.environments],
  );
  const teams = useMemo(
    () => refsQuery.data?.teams ?? [],
    [refsQuery.data?.teams],
  );
  const resources = useMemo(
    () => refsQuery.data?.resources ?? [],
    [refsQuery.data?.resources],
  );
  const targets = useMemo(
    () => adminTargetsQuery.data?.items ?? [],
    [adminTargetsQuery.data?.items],
  );

  const urlEnvSlug = searchParams.get("environment");
  const resolvedUrlEnvId = useMemo(() => {
    if (!urlEnvSlug || urlEnvSlug === "all") return undefined;
    return environments.find((e) => e.slug === urlEnvSlug)?.id;
  }, [environments, urlEnvSlug]);

  const runbooksQuery = useQuery({
    queryKey: [
      "runbooks",
      statusFilter,
      actionKindFilter,
      resourceTypeFilter,
      resolvedUrlEnvId ?? null,
      debouncedSearch,
      page,
      pageSize,
    ],
    queryFn: ({ signal }) =>
      listRunbooks(
        {
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(actionKindFilter ? { actionKind: actionKindFilter } : {}),
          ...(resourceTypeFilter.trim()
            ? { resourceType: resourceTypeFilter.trim() }
            : {}),
          ...(resolvedUrlEnvId ? { environmentId: resolvedUrlEnvId } : {}),
          ...(debouncedSearch.trim() ? { q: debouncedSearch.trim() } : {}),
          page,
          pageSize,
        },
        { signal },
      ),
  });

  const items = runbooksQuery.data?.items ?? [];
  const pageInfo = runbooksQuery.data?.pageInfo;

  function resetPage() {
    if (page !== 1) {
      const next = new URLSearchParams(searchParams.toString());
      next.set("page", "1");
      router.replace(`/runbooks?${next.toString()}`);
    }
  }

  async function refreshCatalog() {
    await queryClient.invalidateQueries({ queryKey: ["runbooks"] });
  }

  function handleExecutionCreated(execution: RunbookExecution) {
    setDetailOpen(false);
    setFocusedExecutionId(execution.id);
    setActiveTab("executions");
    setFeedback(
      t("feedback.executionCreated", { key: execution.executionKey }),
    );
    void queryClient.invalidateQueries({ queryKey: ["runbook-executions"] });
  }

  return (
    <div className="space-y-6" data-testid="runbooks-page">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SlidingSegmentedControl
              activeKey={activeTab}
              role="tablist"
              aria-label={t("tabs.ariaLabel")}
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "catalog"}
                data-segment-key="catalog"
                data-testid="runbooks-tab-catalog"
                onClick={() => setActiveTab("catalog")}
                className="relative z-10 inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium text-foreground"
              >
                <BookOpenCheck className="size-3.5" aria-hidden />
                {t("tabs.catalog")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "executions"}
                data-segment-key="executions"
                data-testid="runbooks-tab-executions"
                onClick={() => setActiveTab("executions")}
                className="relative z-10 inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium text-foreground"
              >
                <History className="size-3.5" aria-hidden />
                {t("tabs.executions")}
              </button>
              {isAdmin ? (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "targets"}
                  data-segment-key="targets"
                  data-testid="runbooks-tab-targets"
                  onClick={() => setActiveTab("targets")}
                  className="relative z-10 inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium text-foreground"
                >
                  <ServerCog className="size-3.5" aria-hidden />
                  {t("tabs.targets")}
                </button>
              ) : null}
            </SlidingSegmentedControl>

            {canMutate ? (
              <Button
                type="button"
                size="sm"
                data-testid="runbook-create-button"
                onClick={() => setCreateOpen(true)}
              >
                <Plus className="mr-1.5 size-3.5" aria-hidden />
                {t("createButton")}
              </Button>
            ) : null}
          </div>
        }
      />

      {feedback ? (
        <p
          role="status"
          data-testid="runbooks-feedback"
          className="rounded-md border border-border bg-muted/40 px-4 py-2.5 text-sm text-foreground"
        >
          {feedback}
        </p>
      ) : null}

      {activeTab === "catalog" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3">
            <div className="relative min-w-[200px] flex-1">
              <Search
                className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground"
                aria-hidden
              />
              <Input
                value={searchInput}
                data-testid="runbooks-search-input"
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  updateDebouncedSearch(e.target.value);
                  resetPage();
                }}
                placeholder={t("filters.searchPlaceholder")}
                className="h-8 pl-8 text-xs"
              />
            </div>

            <select
              aria-label={t("filters.status")}
              data-testid="runbooks-status-filter"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as "" | RunbookStatus);
                resetPage();
              }}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">{t("filters.allStatuses")}</option>
              {STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {t(`statuses.${st}`)}
                </option>
              ))}
            </select>

            <select
              aria-label={t("filters.actionKind")}
              data-testid="runbooks-action-filter"
              value={actionKindFilter}
              onChange={(e) => {
                setActionKindFilter(e.target.value as "" | RunbookActionKind);
                resetPage();
              }}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">{t("filters.allActionKinds")}</option>
              {ACTION_KIND_OPTIONS.map((kind) => (
                <option key={kind} value={kind}>
                  {t(`actionKinds.${kind}`)}
                </option>
              ))}
            </select>

            <Input
              aria-label={t("filters.resourceType")}
              data-testid="runbooks-resource-type-filter"
              value={resourceTypeFilter}
              onChange={(e) => {
                setResourceTypeFilter(e.target.value);
                resetPage();
              }}
              placeholder={t("filters.resourceTypePlaceholder")}
              className="h-8 w-40 font-mono text-xs"
            />

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8"
              onClick={() => void refreshCatalog()}
            >
              <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
              {t("refresh")}
            </Button>
          </div>

          <div className="rounded-xl border border-border bg-card">
            {runbooksQuery.isPending ? (
              <div className="space-y-3 p-4">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : runbooksQuery.isError ? (
              <p role="alert" className="p-4 text-sm text-destructive">
                {runbooksQuery.error instanceof ApiError
                  ? controlledErrorCopy(tErrors, runbooksQuery.error)
                  : tErrors("unexpected")}
              </p>
            ) : items.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title={t("emptyTitle")}
                  description={t("emptyDescription")}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table data-testid="runbooks-table">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("columns.runbook")}</TableHead>
                      <TableHead>{t("columns.action")}</TableHead>
                      <TableHead>{t("columns.status")}</TableHead>
                      <TableHead>{t("columns.version")}</TableHead>
                      <TableHead>{t("columns.scope")}</TableHead>
                      <TableHead className="text-right">
                        {t("columns.actions")}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((rb) => (
                      <TableRow
                        key={rb.id}
                        data-testid={`runbook-row-${rb.id}`}
                        className="cursor-pointer hover:bg-muted/40"
                        onClick={() => {
                          setSelectedRunbookId(rb.id);
                          setDetailOpen(true);
                        }}
                      >
                        <TableCell className="max-w-sm">
                          <div className="font-medium text-foreground">
                            {rb.name}
                          </div>
                          <div className="font-mono text-[11px] text-muted-foreground">
                            {rb.slug}
                            {rb.ruleKey ? ` · rule:${rb.ruleKey}` : ""}
                            {rb.resourceType ? ` · ${rb.resourceType}` : ""}
                          </div>
                        </TableCell>
                        <TableCell>
                          <RunbookActionBadge actionKind={rb.actionKind} />
                        </TableCell>
                        <TableCell>
                          <RunbookStatusBadge status={rb.status} />
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {rb.publishedVersion
                            ? `v${rb.publishedVersion} / v${rb.latestVersion}`
                            : `v${rb.latestVersion}`}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          <div className="flex flex-wrap gap-1">
                            {rb.isGlobal ? (
                              <Badge variant="secondary" className="text-[10px]">
                                {t("globalBadge")}
                              </Badge>
                            ) : null}
                            {rb.environmentName ? (
                              <Badge variant="outline" className="text-[10px]">
                                {rb.environmentName}
                              </Badge>
                            ) : null}
                            {rb.owningTeamName ? (
                              <Badge variant="outline" className="text-[10px]">
                                {rb.owningTeamName}
                              </Badge>
                            ) : null}
                            {!rb.isGlobal &&
                            !rb.environmentName &&
                            !rb.owningTeamName
                              ? "—"
                              : null}
                          </div>
                        </TableCell>
                        <TableCell
                          className="text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            data-testid={`runbook-inspect-${rb.id}`}
                            onClick={() => {
                              setSelectedRunbookId(rb.id);
                              setDetailOpen(true);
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
          </div>

          {pageInfo && pageInfo.totalItems > 0 ? (
            <PaginationControls pageInfo={pageInfo} />
          ) : null}
        </div>
      ) : null}

      {activeTab === "executions" ? (
        <RunbookExecutionsPanel
          canMutate={canMutate}
          isAdmin={isAdmin}
          initialExecutionId={focusedExecutionId}
          onFeedback={setFeedback}
        />
      ) : null}

      {activeTab === "targets" && isAdmin ? (
        <RunbookTargetsPanel environments={environments} />
      ) : null}

      <RunbookCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        isAdmin={isAdmin}
        targets={targets}
        environments={environments}
        teams={teams}
        onCreated={(detail) => {
          setFeedback(t("feedback.created", { name: detail.runbook.name }));
          setSelectedRunbookId(detail.runbook.id);
          setDetailOpen(true);
          void refreshCatalog();
        }}
      />

      <RunbookDetailSheet
        runbookId={selectedRunbookId}
        initialIncidentId={urlIncidentId}
        open={detailOpen}
        onOpenChange={setDetailOpen}
        canMutate={canMutate}
        environments={environments}
        resources={resources}
        onMutated={(msg) => {
          setFeedback(msg);
          void refreshCatalog();
        }}
        onExecutionCreated={handleExecutionCreated}
      />
    </div>
  );
}
