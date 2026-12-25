"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarRange,
  GitPullRequestArrow,
  Layers,
  Plus,
  RefreshCw,
  Search,
  ShieldBan,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { PaginationControls } from "@/components/blocks/pagination-controls";
import { SlidingSegmentedControl } from "@/components/motion/sliding-segmented-control";
import {
  ChangeCalendarGrid,
  type ChangeCalendarItem,
} from "@/components/ops/change-calendar-grid";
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
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import { inferSqlChangeType } from "@/lib/byoa-sql-extract";
import {
  boundChangeDescriptionDraft,
  consumePendingChangeSql,
  savePendingSqlExecPlanDraft,
} from "@/lib/byoa-sql-handoff";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { parsePositiveDecimalInteger } from "@/lib/list-page-search-params";
import Link from "@/lib/link";
import { useRouter, useSearchParams } from "@/lib/router";
import { ApiError } from "@/services/api-client";
import { listChanges, listGovernanceWindows } from "@/services/changes";
import { listResources } from "@/services/resources";
import { listEnvironments } from "@/services/settings";
import { listPublicTeams } from "@/services/teams";
import type {
  ChangeRequest,
  ChangeRequestStatus,
  ChangeRiskLevel,
  ChangeType,
} from "@/types/change";
import type { SQLExecMode } from "@/types/sql-execution";
import {
  ChangeExecutionKindBadge,
  ChangeRiskBadge,
  ChangeStatusBadge,
  ChangeTypeBadge,
  isGovernanceWindowActive,
  mapChangesAndWindowsToCalendarItems,
} from "./change-badges";
import { ChangeDetailSheet } from "./change-detail-sheet";
import {
  ChangeFormDialog,
  type ChangeFormInitialDraft,
} from "./change-form-dialog";
import { GovernanceWindowsPanel } from "./governance-windows-panel";

type ChangesTab = "requests" | "calendar" | "windows";

const STATUS_OPTIONS: readonly ChangeRequestStatus[] = [
  "draft",
  "pending_approval",
  "approved",
  "executing",
  "completed",
  "failed",
  "rolled_back",
  "rejected",
  "cancelled",
];

const RISK_OPTIONS: readonly ChangeRiskLevel[] = [
  "low",
  "medium",
  "high",
  "critical",
];

const CHANGE_TYPE_OPTIONS: readonly ChangeType[] = [
  "deployment",
  "config",
  "database_ddl",
  "database_dml",
  "infrastructure",
  "runbook",
  "other",
];

export function ChangesPage() {
  const t = useTranslations("changes");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const session = useOperatorSession();

  const resolvedRole = session.loading ? null : (session.identity?.role ?? null);
  const canMutate = resolvedRole === "admin" || resolvedRole === "editor";
  const isAdmin = resolvedRole === "admin";

  const initialTab = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState<ChangesTab>(
    initialTab === "calendar" || initialTab === "windows"
      ? initialTab
      : "requests",
  );
  const initialStatusParam = searchParams.get("status");
  const resolvedUrlStatus: "" | ChangeRequestStatus =
    initialStatusParam &&
    (STATUS_OPTIONS as readonly string[]).includes(initialStatusParam)
      ? (initialStatusParam as ChangeRequestStatus)
      : "";
  const [statusFilter, setStatusFilter] = useState<"" | ChangeRequestStatus>(
    resolvedUrlStatus,
  );
  const prevUrlStatusRef = useRef(resolvedUrlStatus);
  useEffect(() => {
    if (prevUrlStatusRef.current !== resolvedUrlStatus) {
      prevUrlStatusRef.current = resolvedUrlStatus;
      setStatusFilter(resolvedUrlStatus);
    }
  }, [resolvedUrlStatus]);
  const [riskFilter, setRiskFilter] = useState<"" | ChangeRiskLevel>("");
  const [teamFilter, setTeamFilter] = useState("");
  const [envFilter, setEnvFilter] = useState("");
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

  const urlChangeId = parsePositiveDecimalInteger(
    searchParams.get("changeId") ?? undefined,
  );
  const [selectedChangeId, setSelectedChangeId] = useState<number | null>(
    urlChangeId ?? null,
  );
  const [detailOpen, setDetailOpen] = useState(Boolean(urlChangeId));
  const [formOpen, setFormOpen] = useState(false);
  const [editingChange, setEditingChange] = useState<ChangeRequest | null>(
    null,
  );
  const [prefillDraft, setPrefillDraft] =
    useState<ChangeFormInitialDraft | null>(null);
  const [selectedCalendarWindow, setSelectedCalendarWindow] =
    useState<ChangeCalendarItem | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const operatorScope = deriveOperatorStorageScope(session.identity);
  const wantsNewChange =
    searchParams.get("newChange") === "1" ||
    searchParams.get("create") === "1";
  const urlDraftResourceId = parsePositiveDecimalInteger(
    searchParams.get("resourceId") ?? undefined,
  );
  const rawUrlDraftChangeType = searchParams.get("changeType");
  const urlDraftChangeType: ChangeType | undefined =
    rawUrlDraftChangeType &&
    (CHANGE_TYPE_OPTIONS as readonly string[]).includes(rawUrlDraftChangeType)
      ? (rawUrlDraftChangeType as ChangeType)
      : undefined;
  const handledNewChangeRef = useRef(false);

  useEffect(() => {
    if (urlChangeId) {
      setSelectedChangeId(urlChangeId);
      setDetailOpen(true);
    }
  }, [urlChangeId]);

  useEffect(() => {
    if (!wantsNewChange) {
      handledNewChangeRef.current = false;
      return;
    }
    if (session.loading || handledNewChangeRef.current) return;
    handledNewChangeRef.current = true;
    const pending = consumePendingChangeSql(operatorScope);
    if (canMutate) {
      setEditingChange(null);
      if (pending) {
        const isPgRepackDraft =
          pending.changeMeta?.executionMode === "pg_repack";
        const isArchiveDraft =
          pending.changeMeta?.executionMode === "throttled_archive";
        const isGhostCleanupDraft =
          pending.changeMeta?.executionMode === "ghost_orphan_cleanup";
        const resolvedExecutionKind =
          pending.changeMeta?.executionKind ?? "managed_sql";
        const resolvedSource =
          pending.changeMeta?.source ??
          (isPgRepackDraft
            ? "pg_advisor"
            : isArchiveDraft
              ? "maintenance_archive"
              : isGhostCleanupDraft
                ? "maintenance_ghost_cleanup"
                : "ai");
        const resolvedTitle =
          pending.changeMeta?.title?.trim() ||
          (resolvedSource === "pg_advisor"
            ? t("form.pgAdvisorDraftDefaultTitle")
            : resolvedSource === "query_workbench"
              ? t("form.workbenchSqlDraftDefaultTitle")
              : resolvedSource === "health_profile"
                ? t("form.healthProfileDraftDefaultTitle")
                : resolvedSource === "maintenance_archive"
                  ? t("form.maintenanceArchiveDraftDefaultTitle")
                  : resolvedSource === "maintenance_ghost_cleanup"
                    ? t("form.maintenanceGhostCleanupDraftDefaultTitle")
                    : t("form.aiSqlDraftDefaultTitle"));
        const proseLines: string[] = [];
        if (resolvedSource === "pg_advisor") {
          proseLines.push(t("form.defaultDescriptionPgAdvisor"));
        } else if (resolvedSource === "query_workbench") {
          proseLines.push(t("form.defaultDescriptionWorkbench"));
        } else if (resolvedSource === "health_profile") {
          proseLines.push(t("form.defaultDescriptionHealthProfile"));
        } else if (resolvedSource === "maintenance_archive") {
          proseLines.push(t("form.defaultDescriptionMaintenanceArchive"));
        } else if (resolvedSource === "maintenance_ghost_cleanup") {
          proseLines.push(t("form.defaultDescriptionMaintenanceGhostCleanup"));
        } else {
          proseLines.push(t("form.defaultDescriptionAi"));
        }
        if (pending.changeMeta?.description) {
          proseLines.push(pending.changeMeta.description);
        }
        if (pending.changeMeta?.database) {
          proseLines.push(
            `${t("form.fields.sqlDatabase")}: ${pending.changeMeta.database}${pending.changeMeta.schema ? `.${pending.changeMeta.schema}` : ""}`,
          );
        } else if (
          resolvedExecutionKind === "manual" &&
          pending.changeMeta?.inventoryLabel
        ) {
          proseLines.push(
            `${t("form.fields.resource")}: ${pending.changeMeta.inventoryLabel}`,
          );
        }
        const bounded = boundChangeDescriptionDraft(proseLines.join("\n"));
        const resolvedResourceId =
          pending.changeMeta?.targetId ?? urlDraftResourceId;
        const resolvedChangeType = isPgRepackDraft || isGhostCleanupDraft
          ? "database_ddl"
          : isArchiveDraft
            ? "database_dml"
            : (pending.changeMeta?.changeType ??
              urlDraftChangeType ??
              inferSqlChangeType(pending.sql));
        setPrefillDraft({
          sql: pending.sql,
          description: bounded.text,
          descriptionTruncated: Boolean(pending.truncated || bounded.truncated),
          source: resolvedSource,
          ...(pending.changeMeta?.engine
            ? { engine: pending.changeMeta.engine }
            : {}),
          changeType: resolvedChangeType,
          executionKind: resolvedExecutionKind,
          ...(pending.changeMeta?.database
            ? { database: pending.changeMeta.database }
            : {}),
          ...(pending.changeMeta?.inventoryLabel
            ? { inventoryLabel: pending.changeMeta.inventoryLabel }
            : {}),
          ...(pending.changeMeta?.schema
            ? { schema: pending.changeMeta.schema }
            : {}),
          ...(isPgRepackDraft
            ? {
                executionMode: "pg_repack",
                ...(pending.changeMeta?.repackTarget
                  ? { repackTarget: pending.changeMeta.repackTarget }
                  : {}),
              }
            : {}),
          ...(isArchiveDraft
            ? {
                executionMode: "throttled_archive",
                ...(pending.changeMeta?.archiveDraft
                  ? { archiveDraft: pending.changeMeta.archiveDraft }
                  : {}),
              }
            : {}),
          ...(isGhostCleanupDraft
            ? {
                executionMode: "ghost_orphan_cleanup",
                ...(pending.changeMeta?.ghostCleanupDraft
                  ? { ghostCleanupDraft: pending.changeMeta.ghostCleanupDraft }
                  : {}),
              }
            : {}),
          title: resolvedTitle,
          ...(resolvedResourceId ? { resourceId: resolvedResourceId } : {}),
        });
      } else if (urlDraftResourceId || urlDraftChangeType) {
        const isSqlUrlType =
          urlDraftChangeType === "database_ddl" ||
          urlDraftChangeType === "database_dml";
        setPrefillDraft({
          ...(urlDraftResourceId ? { resourceId: urlDraftResourceId } : {}),
          ...(urlDraftChangeType ? { changeType: urlDraftChangeType } : {}),
          ...(isSqlUrlType ? { executionKind: "managed_sql" } : {}),
        });
      } else {
        setPrefillDraft(null);
      }
      setFormOpen(true);
    }
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete("newChange");
    nextParams.delete("create");
    nextParams.delete("resourceId");
    nextParams.delete("changeType");
    const qs = nextParams.toString();
    router.replace(qs ? `/changes?${qs}` : "/changes");
  }, [
    wantsNewChange,
    urlDraftResourceId,
    urlDraftChangeType,
    session.loading,
    operatorScope,
    canMutate,
    searchParams,
    router,
    t,
  ]);

  const refsQuery = useQuery({
    queryKey: ["changes-reference-data"],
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

  const urlEnvSlug = searchParams.get("environment");
  const resolvedUrlEnvId = useMemo(() => {
    if (!urlEnvSlug || urlEnvSlug === "all") return undefined;
    return environments.find((e) => e.slug === urlEnvSlug)?.id;
  }, [environments, urlEnvSlug]);

  const effectiveEnvId = envFilter ? Number(envFilter) : resolvedUrlEnvId;

  const changesQuery = useQuery({
    queryKey: [
      "changes",
      statusFilter,
      riskFilter,
      teamFilter,
      effectiveEnvId ?? null,
      debouncedSearch,
      page,
      pageSize,
    ],
    queryFn: ({ signal }) =>
      listChanges(
        {
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(riskFilter ? { riskLevel: riskFilter } : {}),
          ...(teamFilter ? { teamId: Number(teamFilter) } : {}),
          ...(effectiveEnvId ? { environmentId: effectiveEnvId } : {}),
          ...(debouncedSearch.trim() ? { q: debouncedSearch.trim() } : {}),
          page,
          pageSize,
        },
        { signal },
      ),
  });

  const calendarWindowsQuery = useQuery({
    queryKey: ["governance-windows-overview", effectiveEnvId ?? null, teamFilter],
    queryFn: ({ signal }) =>
      listGovernanceWindows(
        {
          ...(effectiveEnvId ? { environmentId: effectiveEnvId } : {}),
          ...(teamFilter ? { teamId: Number(teamFilter) } : {}),
        },
        { signal },
      ),
  });

  const kpiQuery = useQuery({
    queryKey: ["changes-kpis", effectiveEnvId ?? null, teamFilter],
    queryFn: async ({ signal }) => {
      const base = {
        ...(teamFilter ? { teamId: Number(teamFilter) } : {}),
        ...(effectiveEnvId ? { environmentId: effectiveEnvId } : {}),
        page: 1,
        pageSize: 1,
      };
      const [pending, approved, executing] = await Promise.all([
        listChanges({ ...base, status: "pending_approval" }, { signal }),
        listChanges({ ...base, status: "approved" }, { signal }),
        listChanges({ ...base, status: "executing" }, { signal }),
      ]);
      return {
        pending: pending.pageInfo.totalItems,
        approved: approved.pageInfo.totalItems,
        executing: executing.pageInfo.totalItems,
      };
    },
  });

  const windows = useMemo(
    () => calendarWindowsQuery.data?.items ?? [],
    [calendarWindowsQuery.data?.items],
  );
  const activeFreezeCount = useMemo(
    () =>
      windows.filter(
        (w) => w.windowKind === "change_freeze" && isGovernanceWindowActive(w),
      ).length,
    [windows],
  );

  const items = useMemo(
    () => changesQuery.data?.items ?? [],
    [changesQuery.data?.items],
  );
  const pageInfo = changesQuery.data?.pageInfo;

  const calendarItems = useMemo(
    () => mapChangesAndWindowsToCalendarItems(items, windows),
    [items, windows],
  );

  function resetPage() {
    if (page !== 1) {
      const next = new URLSearchParams(searchParams.toString());
      next.set("page", "1");
      router.replace(`/changes?${next.toString()}`);
    }
  }

  async function refreshAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["changes"] }),
      queryClient.invalidateQueries({ queryKey: ["changes-kpis"] }),
      queryClient.invalidateQueries({ queryKey: ["governance-windows"] }),
      queryClient.invalidateQueries({
        queryKey: ["governance-windows-overview"],
      }),
    ]);
  }

  function handleCalendarSelect(item: ChangeCalendarItem) {
    if (item.id.startsWith("change-")) {
      const parsedId = Number(item.id.slice("change-".length));
      if (Number.isSafeInteger(parsedId) && parsedId > 0) {
        setSelectedCalendarWindow(null);
        setSelectedChangeId(parsedId);
        setDetailOpen(true);
      }
      return;
    }
    setSelectedCalendarWindow(item);
  }

  return (
    <div className="space-y-6" data-testid="changes-page">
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
                aria-selected={activeTab === "requests"}
                data-segment-key="requests"
                data-testid="changes-tab-requests"
                onClick={() => setActiveTab("requests")}
                className="relative z-10 inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium text-foreground"
              >
                <GitPullRequestArrow className="size-3.5" aria-hidden />
                {t("tabs.requests")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "calendar"}
                data-segment-key="calendar"
                data-testid="changes-tab-calendar"
                onClick={() => setActiveTab("calendar")}
                className="relative z-10 inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium text-foreground"
              >
                <CalendarRange className="size-3.5" aria-hidden />
                {t("tabs.calendar")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "windows"}
                data-segment-key="windows"
                data-testid="changes-tab-windows"
                onClick={() => setActiveTab("windows")}
                className="relative z-10 inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium text-foreground"
              >
                <ShieldBan className="size-3.5" aria-hidden />
                {t("tabs.windows")}
              </button>
            </SlidingSegmentedControl>

            <Link
              href="/changes/rollouts"
              data-testid="changes-rollouts-link"
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
            >
              <Layers className="size-3.5" aria-hidden />
              {t("rolloutsButton")}
            </Link>

            {canMutate ? (
              <Button
                type="button"
                size="sm"
                data-testid="change-create-button"
                onClick={() => {
                  setEditingChange(null);
                  setPrefillDraft(null);
                  setFormOpen(true);
                }}
              >
                <Plus className="mr-1.5 size-3.5" aria-hidden />
                {t("newChangeButton")}
              </Button>
            ) : null}
          </div>
        }
      />

      {feedback ? (
        <p
          role="status"
          data-testid="changes-feedback"
          className="rounded-md border border-border bg-muted/40 px-4 py-2.5 text-sm text-foreground"
        >
          {feedback}
        </p>
      ) : null}

      {activeTab === "requests" ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div
              data-testid="changes-kpi-pending"
              className="rounded-xl border border-amber-500/35 bg-card p-4"
            >
              <p className="text-xs font-medium text-muted-foreground">
                {t("kpis.pendingApproval")}
              </p>
              <p className="mt-1 font-mono text-2xl font-semibold text-foreground">
                {kpiQuery.data?.pending ?? 0}
              </p>
            </div>
            <div
              data-testid="changes-kpi-approved"
              className="rounded-xl border border-indigo-500/35 bg-card p-4"
            >
              <p className="text-xs font-medium text-muted-foreground">
                {t("kpis.approvedScheduled")}
              </p>
              <p className="mt-1 font-mono text-2xl font-semibold text-foreground">
                {kpiQuery.data?.approved ?? 0}
              </p>
            </div>
            <div
              data-testid="changes-kpi-executing"
              className="rounded-xl border border-blue-500/35 bg-card p-4"
            >
              <p className="text-xs font-medium text-muted-foreground">
                {t("kpis.executing")}
              </p>
              <p className="mt-1 font-mono text-2xl font-semibold text-foreground">
                {kpiQuery.data?.executing ?? 0}
              </p>
            </div>
            <div
              data-testid="changes-kpi-freezes"
              className="rounded-xl border border-rose-500/40 bg-card p-4"
            >
              <p className="text-xs font-medium text-muted-foreground">
                {t("kpis.activeFreezes")}
              </p>
              <p className="mt-1 font-mono text-2xl font-semibold text-rose-700 dark:text-rose-300">
                {activeFreezeCount}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3">
            <div className="relative min-w-[200px] flex-1">
              <Search
                className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground"
                aria-hidden
              />
              <Input
                value={searchInput}
                data-testid="changes-search-input"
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
              data-testid="changes-status-filter"
              value={statusFilter}
              onChange={(e) => {
                const nextStatus = e.target.value as "" | ChangeRequestStatus;
                setStatusFilter(nextStatus);
                if (searchParams.has("status") || page !== 1) {
                  const next = new URLSearchParams(searchParams.toString());
                  if (searchParams.has("status")) {
                    if (nextStatus) {
                      next.set("status", nextStatus);
                    } else {
                      next.delete("status");
                    }
                  }
                  if (page !== 1) {
                    next.set("page", "1");
                  }
                  const qs = next.toString();
                  router.replace(qs ? `/changes?${qs}` : "/changes");
                }
              }}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">{t("filters.allStatuses")}</option>
              {STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>
                  {t(`statuses.${status}`)}
                </option>
              ))}
            </select>

            <select
              aria-label={t("filters.riskLevel")}
              data-testid="changes-risk-filter"
              value={riskFilter}
              onChange={(e) => {
                setRiskFilter(e.target.value as "" | ChangeRiskLevel);
                resetPage();
              }}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">{t("filters.allRisks")}</option>
              {RISK_OPTIONS.map((risk) => (
                <option key={risk} value={risk}>
                  {t(`riskLevels.${risk}`)}
                </option>
              ))}
            </select>

            <select
              aria-label={t("filters.team")}
              data-testid="changes-team-filter"
              value={teamFilter}
              onChange={(e) => {
                setTeamFilter(e.target.value);
                resetPage();
              }}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">{t("filters.allTeams")}</option>
              {teams.map((tm) => (
                <option key={tm.id} value={String(tm.id)}>
                  {tm.name}
                </option>
              ))}
            </select>

            <select
              aria-label={t("filters.environment")}
              data-testid="changes-environment-filter"
              value={envFilter}
              onChange={(e) => {
                setEnvFilter(e.target.value);
                resetPage();
              }}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            >
              <option value="">{t("filters.allEnvironments")}</option>
              {environments.map((env) => (
                <option key={env.id} value={String(env.id)}>
                  {env.name}
                </option>
              ))}
            </select>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8"
              onClick={() => void refreshAll()}
            >
              <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
              {t("refresh")}
            </Button>
          </div>

          <div className="rounded-xl border border-border bg-card">
            {changesQuery.isPending ? (
              <div className="space-y-3 p-4">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : changesQuery.isError ? (
              <p role="alert" className="p-4 text-sm text-destructive">
                {changesQuery.error instanceof ApiError
                  ? controlledErrorCopy(tErrors, changesQuery.error)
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
                <Table data-testid="changes-table">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("columns.change")}</TableHead>
                      <TableHead>{t("columns.type")}</TableHead>
                      <TableHead>{t("columns.risk")}</TableHead>
                      <TableHead>{t("columns.status")}</TableHead>
                      <TableHead>{t("columns.scope")}</TableHead>
                      <TableHead>{t("columns.plannedWindow")}</TableHead>
                      <TableHead className="text-right">
                        {t("columns.actions")}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((change) => (
                      <TableRow
                        key={change.id}
                        data-testid={`change-row-${change.id}`}
                        className="cursor-pointer hover:bg-muted/40"
                        onClick={() => {
                          setSelectedChangeId(change.id);
                          setDetailOpen(true);
                        }}
                      >
                        <TableCell className="max-w-sm">
                          <div className="font-mono text-xs text-muted-foreground">
                            {change.changeKey}
                          </div>
                          <div className="truncate font-medium text-foreground">
                            {change.title}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1">
                            <ChangeTypeBadge changeType={change.changeType} />
                            <ChangeExecutionKindBadge
                              executionKind={change.executionKind}
                            />
                          </div>
                        </TableCell>
                        <TableCell>
                          <ChangeRiskBadge riskLevel={change.riskLevel} />
                        </TableCell>
                        <TableCell>
                          <ChangeStatusBadge status={change.status} />
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          <div className="flex flex-wrap gap-1">
                            {change.environmentName ? (
                              <Badge variant="outline" className="text-[10px]">
                                {change.environmentName}
                              </Badge>
                            ) : null}
                            {change.owningTeamName ? (
                              <Badge
                                variant="secondary"
                                className="text-[10px]"
                              >
                                {change.owningTeamName}
                              </Badge>
                            ) : null}
                            {!change.environmentName && !change.owningTeamName
                              ? "—"
                              : null}
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono text-[11px] text-muted-foreground">
                          {change.plannedStartAt
                            ? formatDateTime(change.plannedStartAt, locale)
                            : formatDateTime(change.createdAt, locale)}
                        </TableCell>
                        <TableCell
                          className="text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            data-testid={`change-inspect-${change.id}`}
                            onClick={() => {
                              setSelectedChangeId(change.id);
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

      {activeTab === "calendar" ? (
        <div className="space-y-4">
          <ChangeCalendarGrid
            items={calendarItems}
            onSelectItem={handleCalendarSelect}
          />

          {selectedCalendarWindow ? (
            <div
              data-testid="calendar-selected-window"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-xs"
            >
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  {selectedCalendarWindow.title}
                </p>
                {selectedCalendarWindow.summary ? (
                  <p className="text-muted-foreground">
                    {selectedCalendarWindow.summary}
                  </p>
                ) : null}
                <p className="font-mono text-muted-foreground">
                  {formatDateTime(selectedCalendarWindow.startsAt, locale)} →{" "}
                  {formatDateTime(selectedCalendarWindow.endsAt, locale)}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setActiveTab("windows")}
              >
                {t("manageWindows")}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {activeTab === "windows" ? (
        <GovernanceWindowsPanel
          canMutate={canMutate}
          environments={environments}
          teams={teams}
          resources={resources}
          onMutated={() => void refreshAll()}
        />
      ) : null}

      <ChangeFormDialog
        open={formOpen}
        onOpenChange={(nextOpen) => {
          setFormOpen(nextOpen);
          if (!nextOpen) setPrefillDraft(null);
        }}
        editing={editingChange}
        initialDraft={prefillDraft}
        environments={environments}
        teams={teams}
        resources={resources}
        onSaved={(saved, mode, meta) => {
          setFeedback(
            t(
              mode === "created" ? "feedback.created" : "feedback.updated",
              { key: saved.changeKey },
            ),
          );
          if (mode === "created" && meta?.executionKind === "managed_sql") {
            const expectedResourceId = prefillDraft?.resourceId ?? null;
            let draftSaveFailedMode: SQLExecMode | null = null;
            if (
              meta.executionMode === "pg_repack" &&
              prefillDraft?.executionMode === "pg_repack" &&
              expectedResourceId !== null &&
              saved.resourceId === expectedResourceId
            ) {
              const savedDraft = savePendingSqlExecPlanDraft(
                saved.id,
                operatorScope,
                {
                  executionMode: "pg_repack",
                  repackTarget: meta.repackTarget,
                  database: meta.database,
                  schema: meta.schema,
                },
              );
              if (!savedDraft) {
                draftSaveFailedMode = "pg_repack";
              }
            } else if (
              meta.executionMode === "throttled_archive" &&
              prefillDraft?.executionMode === "throttled_archive" &&
              expectedResourceId !== null &&
              saved.resourceId === expectedResourceId &&
              meta.archiveDraft
            ) {
              const savedDraft = savePendingSqlExecPlanDraft(
                saved.id,
                operatorScope,
                {
                  executionMode: "throttled_archive",
                  database: meta.database,
                  schema: meta.schema,
                  archiveDraft: meta.archiveDraft,
                },
              );
              if (!savedDraft) {
                draftSaveFailedMode = "throttled_archive";
              }
            } else if (
              meta.executionMode === "ghost_orphan_cleanup" &&
              prefillDraft?.executionMode === "ghost_orphan_cleanup" &&
              expectedResourceId !== null &&
              saved.resourceId === expectedResourceId &&
              meta.ghostCleanupDraft
            ) {
              const savedDraft = savePendingSqlExecPlanDraft(
                saved.id,
                operatorScope,
                {
                  executionMode: "ghost_orphan_cleanup",
                  database: meta.database,
                  ghostCleanupDraft: meta.ghostCleanupDraft,
                },
              );
              if (!savedDraft) {
                draftSaveFailedMode = "ghost_orphan_cleanup";
              }
            }
            if (draftSaveFailedMode) {
              setFeedback(
                t("feedback.planDraftStorageFailed", { key: saved.changeKey }),
              );
            }
            void refreshAll();
            const targetUrl = draftSaveFailedMode
              ? `/changes/${saved.id}?managedSql=1&planDraftLost=1&intendedMode=${encodeURIComponent(draftSaveFailedMode)}`
              : `/changes/${saved.id}?managedSql=1`;
            router.push(targetUrl);
            return;
          }
          setSelectedChangeId(saved.id);
          setDetailOpen(true);
          void refreshAll();
        }}
      />

      <ChangeDetailSheet
        changeId={selectedChangeId}
        open={detailOpen}
        onOpenChange={setDetailOpen}
        canMutate={canMutate}
        isAdmin={isAdmin}
        onEditDraft={(draft) => {
          setEditingChange(draft);
          setFormOpen(true);
        }}
        onUpdated={(_updated, msg) => {
          setFeedback(msg);
          void refreshAll();
        }}
      />
    </div>
  );
}
