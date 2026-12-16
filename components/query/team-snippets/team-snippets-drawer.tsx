"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookMarked,
  CornerDownLeft,
  FilePlus2,
  Globe,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { useOperatorSession } from "@/components/providers/operator-session-provider";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import {
  deleteTeamSqlSnippet,
  listTeamSqlSnippets,
} from "@/services/team-sql-snippets";
import { listPublicTeams } from "@/services/teams";
import { isGlobalAdminIdentity } from "@/types/operator-session";
import type { PageInfo } from "@/types/resource";
import type { TeamSummary } from "@/types/team";
import {
  TEAM_SNIPPET_ENGINES,
  TEAM_SNIPPET_TAG_PATTERN,
  type TeamSQLSnippet,
  type TeamSQLSnippetEngine,
} from "@/types/team-sql-snippet";
import { TeamSnippetFormDialog } from "./team-snippet-form-dialog";

export type TeamSnippetsDrawerProps = {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  activeEngine?: string;
  activeStatement?: string;
  canInsertSql: boolean;
  onInsertAtCursor: (snippet: TeamSQLSnippet) => boolean | void;
  onOpenInNewTab: (snippet: TeamSQLSnippet) => boolean | void;
};

const EMPTY_PAGE_INFO: PageInfo = {
  page: 1,
  pageSize: 20,
  totalItems: 0,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
};

function normalizeSnippetEngine(
  engine: string | undefined,
): TeamSQLSnippetEngine {
  const lowered = engine?.trim().toLowerCase();
  if (
    lowered === "mysql" ||
    lowered === "tidb" ||
    lowered === "postgresql" ||
    lowered === "clickhouse"
  ) {
    return lowered;
  }
  return "mysql";
}

/**
 * Governed Team SQL Snippet Library drawer mounted in the Query Workbench.
 * Fetches snippets lazily when opened with AbortController + monotonic
 * generation token race guards, clears stale items on close/error, validates
 * filter syntax before issuing requests, and NEVER auto-executes SQL.
 */
export function TeamSnippetsDrawer({
  open: controlledOpen,
  onOpenChange: onControlledOpenChange,
  activeEngine,
  activeStatement,
  canInsertSql,
  onInsertAtCursor,
  onOpenInNewTab,
}: TeamSnippetsDrawerProps) {
  const t = useTranslations("queryWorkbench.teamSnippets");
  const tErrors = useTranslations("errors");
  const session = useOperatorSession();

  const role = session.loading ? null : (session.identity?.role ?? null);
  const canMutate = role === "admin" || role === "editor";
  const canManageGlobal =
    !session.loading && isGlobalAdminIdentity(session.identity);

  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (onControlledOpenChange) {
        onControlledOpenChange(next);
      } else {
        setInternalOpen(next);
      }
    },
    [onControlledOpenChange],
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [engineFilter, setEngineFilter] = useState<"" | TeamSQLSnippetEngine>(
    "",
  );
  const [teamFilter, setTeamFilter] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<TeamSQLSnippet[]>([]);
  const [pageInfo, setPageInfo] = useState<PageInfo>(EMPTY_PAGE_INFO);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingSnippet, setEditingSnippet] = useState<TeamSQLSnippet | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<TeamSQLSnippet | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchGenRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const openCycleRef = useRef(0);
  const openRef = useRef(open);
  openRef.current = open;

  const filtersRef = useRef({
    engineFilter,
    teamFilter,
    tagFilter,
    searchQuery,
    page,
  });
  filtersRef.current = {
    engineFilter,
    teamFilter,
    tagFilter,
    searchQuery,
    page,
  };

  const trimmedTag = tagFilter.trim().toLowerCase();
  const tagFilterInvalid =
    trimmedTag.length > 0 && !TEAM_SNIPPET_TAG_PATTERN.test(trimmedTag);

  const loadSnippets = useCallback(
    async (pageOverride?: number) => {
      if (!mountedRef.current || !openRef.current) return;
      const active = filtersRef.current;
      const targetPage = pageOverride ?? active.page;
      const normalizedTag = active.tagFilter.trim().toLowerCase();

      fetchAbortRef.current?.abort();
      const controller = new AbortController();
      fetchAbortRef.current = controller;
      const gen = ++fetchGenRef.current;

      if (
        normalizedTag.length > 0 &&
        !TEAM_SNIPPET_TAG_PATTERN.test(normalizedTag)
      ) {
        setItems([]);
        setPageInfo(EMPTY_PAGE_INFO);
        setLoading(false);
        return;
      }

      setLoading(true);
      setDrawerError(null);

      const parsedTeam = active.teamFilter
        ? Number.parseInt(active.teamFilter, 10)
        : undefined;
      const boundedQuery = Array.from(active.searchQuery.trim())
        .slice(0, 128)
        .join("");
      try {
        const response = await listTeamSqlSnippets(
          {
            ...(active.engineFilter ? { engine: active.engineFilter } : {}),
            ...(parsedTeam && Number.isInteger(parsedTeam)
              ? { teamId: parsedTeam }
              : {}),
            ...(normalizedTag ? { tag: normalizedTag } : {}),
            ...(boundedQuery ? { q: boundedQuery } : {}),
            page: targetPage,
            pageSize: 20,
          },
          { signal: controller.signal },
        );
        if (
          !mountedRef.current ||
          gen !== fetchGenRef.current ||
          controller.signal.aborted ||
          !openRef.current
        ) {
          return;
        }
        setItems(response.items);
        setPageInfo(response.pageInfo);
      } catch (err) {
        if (
          !mountedRef.current ||
          gen !== fetchGenRef.current ||
          controller.signal.aborted ||
          !openRef.current
        ) {
          return;
        }
        setItems([]);
        setPageInfo(EMPTY_PAGE_INFO);
        setDrawerError(
          err instanceof ApiError
            ? controlledErrorCopy(tErrors, err)
            : tErrors("unexpected"),
        );
      } finally {
        if (mountedRef.current && gen === fetchGenRef.current) {
          setLoading(false);
        }
      }
    },
    [tErrors],
  );

  useEffect(() => {
    openCycleRef.current += 1;
    if (!open) {
      fetchGenRef.current += 1;
      fetchAbortRef.current?.abort();
      fetchAbortRef.current = null;
      setItems([]);
      setPageInfo(EMPTY_PAGE_INFO);
      setDrawerError(null);
      setFeedback(null);
      setLoading(false);
      setDeleteTarget(null);
      setDeleting(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    void loadSnippets();
  }, [
    open,
    engineFilter,
    teamFilter,
    tagFilter,
    searchQuery,
    page,
    loadSnippets,
  ]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      openCycleRef.current += 1;
      fetchGenRef.current += 1;
      fetchAbortRef.current?.abort();
      fetchAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void listPublicTeams({ signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setTeams(res.items);
        }
      })
      .catch(() => {
        // Non-fatal: team filter simply shows global/existing options.
      });
    return () => controller.abort();
  }, [open]);

  async function handleConfirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDrawerError(null);
    const target = deleteTarget;
    const startedCycle = openCycleRef.current;
    const startedFilters = { ...filtersRef.current };
    const preDeleteItemCount = items.length;
    try {
      await deleteTeamSqlSnippet(target.id);
      if (!mountedRef.current || openCycleRef.current !== startedCycle) {
        return;
      }
      setDeleteTarget(null);
      setFeedback(t("deletedFeedback", { name: target.name }));
      const current = filtersRef.current;
      const sameFiltersAndPage =
        current.engineFilter === startedFilters.engineFilter &&
        current.teamFilter === startedFilters.teamFilter &&
        current.tagFilter === startedFilters.tagFilter &&
        current.searchQuery === startedFilters.searchQuery &&
        current.page === startedFilters.page;
      if (sameFiltersAndPage && preDeleteItemCount <= 1 && startedFilters.page > 1) {
        setPage(startedFilters.page - 1);
      } else {
        await loadSnippets(current.page);
      }
    } catch (err) {
      if (!mountedRef.current || openCycleRef.current !== startedCycle) {
        return;
      }
      setDeleteTarget(null);
      setDrawerError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (mountedRef.current && openCycleRef.current === startedCycle) {
        setDeleting(false);
      }
    }
  }

  return (
    <>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="shrink-0"
              aria-label={t("triggerButton")}
              data-testid="team-snippets-trigger"
            />
          }
        >
          <BookMarked className="size-3.5" aria-hidden />
          <span className="hidden sm:inline">{t("triggerButton")}</span>
        </SheetTrigger>
        <SheetContent
          data-testid="team-snippets-drawer"
          className="flex flex-col overflow-hidden sm:max-w-2xl"
        >
          <SheetHeader>
            <div className="flex items-center justify-between gap-2 pr-8">
              <SheetTitle className="flex items-center gap-2">
                <BookMarked className="size-4 text-primary" aria-hidden />
                {t("drawerTitle")}
              </SheetTitle>
              {canMutate ? (
                <Button
                  type="button"
                  size="sm"
                  data-testid="team-snippet-new-button"
                  onClick={() => {
                    setEditingSnippet(null);
                    setFormOpen(true);
                  }}
                >
                  <Plus className="mr-1 size-3.5" aria-hidden />
                  {t("newSnippetButton")}
                </Button>
              ) : null}
            </div>
            <SheetDescription>{t("drawerDescription")}</SheetDescription>
          </SheetHeader>

          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-6">
            {!canMutate ? (
              <p
                data-testid="team-snippets-viewer-notice"
                className="rounded-md border border-border bg-muted/30 px-2.5 py-2 text-xs text-muted-foreground"
              >
                {t("viewerReadOnlyNotice")}
              </p>
            ) : null}

            <div className="grid gap-2 sm:grid-cols-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground"
                  aria-hidden
                />
                <Input
                  type="search"
                  data-testid="team-snippets-search"
                  aria-label={t("searchPlaceholder")}
                  placeholder={t("searchPlaceholder")}
                  maxLength={128}
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  className="h-8 pl-8 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Input
                  data-testid="team-snippets-tag-filter"
                  aria-label={t("tagFilterPlaceholder")}
                  placeholder={t("tagFilterPlaceholder")}
                  maxLength={32}
                  value={tagFilter}
                  onChange={(e) => {
                    setTagFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-8 font-mono text-xs"
                />
                {tagFilterInvalid ? (
                  <p
                    role="alert"
                    data-testid="team-snippets-tag-invalid"
                    className="text-[11px] text-destructive"
                  >
                    {t("tagFilterInvalid")}
                  </p>
                ) : null}
              </div>

              <select
                data-testid="team-snippets-engine-filter"
                aria-label={t("engineAll")}
                value={engineFilter}
                onChange={(e) => {
                  setEngineFilter(e.target.value as "" | TeamSQLSnippetEngine);
                  setPage(1);
                }}
                className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
              >
                <option value="">{t("engineAll")}</option>
                {TEAM_SNIPPET_ENGINES.map((eng) => (
                  <option key={eng} value={eng}>
                    {eng}
                  </option>
                ))}
              </select>

              <div className="flex gap-1.5">
                <select
                  data-testid="team-snippets-team-filter"
                  aria-label={t("teamAll")}
                  value={teamFilter}
                  onChange={(e) => {
                    setTeamFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                >
                  <option value="">{t("teamAll")}</option>
                  {teams.map((team) => (
                    <option key={team.id} value={String(team.id)}>
                      {team.name}
                    </option>
                  ))}
                </select>
                {searchQuery || engineFilter || teamFilter || tagFilter ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setSearchQuery("");
                      setEngineFilter("");
                      setTeamFilter("");
                      setTagFilter("");
                      setPage(1);
                    }}
                  >
                    {t("clearFilters")}
                  </Button>
                ) : null}
              </div>
            </div>

            {feedback ? (
              <div
                role="status"
                data-testid="team-snippets-feedback"
                className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300"
              >
                {feedback}
              </div>
            ) : null}

            {drawerError ? (
              <div
                role="alert"
                data-testid="team-snippets-error"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs font-medium text-destructive"
              >
                {drawerError}
              </div>
            ) : null}

            {loading ? (
              <div className="space-y-2">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : items.length === 0 ? (
              <div
                data-testid="team-snippets-empty"
                className="rounded-lg border border-dashed border-border p-6 text-center text-xs"
              >
                <p className="font-semibold text-foreground">
                  {t("emptyTitle")}
                </p>
                <p className="mt-1 text-muted-foreground">
                  {t("emptyDescription")}
                </p>
              </div>
            ) : (
              <ul className="space-y-2.5" data-testid="team-snippets-list">
                {items.map((snippet) => {
                  const canEditThisSnippet =
                    canMutate && (!snippet.isGlobal || canManageGlobal);
                  return (
                    <li
                      key={snippet.id}
                      data-testid={`team-snippet-card-${snippet.id}`}
                      className="space-y-2 rounded-lg border border-border bg-card p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-foreground">
                          {snippet.name}
                        </span>
                        <Badge
                          variant="outline"
                          className="font-mono text-[10px]"
                        >
                          {snippet.engineType}
                        </Badge>
                        {snippet.isGlobal ? (
                          <Badge
                            variant="secondary"
                            className="gap-1 text-[10px]"
                          >
                            <Globe className="size-2.5" aria-hidden />
                            {t("globalBadge")}
                          </Badge>
                        ) : snippet.teamName ? (
                          <Badge variant="outline" className="text-[10px]">
                            {snippet.teamName}
                          </Badge>
                        ) : null}
                        <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                          {t("versionLabel", { version: snippet.version })}
                        </span>
                      </div>

                      {snippet.description ? (
                        <p className="text-muted-foreground">
                          {snippet.description}
                        </p>
                      ) : null}

                      {snippet.tags.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {snippet.tags.map((tag) => (
                            <Badge
                              key={tag}
                              variant="outline"
                              className="font-mono text-[10px]"
                            >
                              #{tag}
                            </Badge>
                          ))}
                        </div>
                      ) : null}

                      <pre className="max-h-28 overflow-auto rounded border border-border bg-muted/30 p-2 font-mono text-[11px] leading-relaxed text-foreground">
                        {snippet.statement}
                      </pre>

                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!canInsertSql}
                          data-testid={`team-snippet-insert-${snippet.id}`}
                          className="h-7 px-2 text-xs"
                          onClick={() => {
                            setDrawerError(null);
                            setFeedback(null);
                            const ok = onInsertAtCursor(snippet);
                            if (ok === false) {
                              setDrawerError(t("insertBlockedWorkspace"));
                            } else {
                              setFeedback(
                                t("insertedFeedback", { name: snippet.name }),
                              );
                            }
                          }}
                        >
                          <CornerDownLeft className="mr-1 size-3" aria-hidden />
                          {t("insertAtCursor")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={!canInsertSql}
                          data-testid={`team-snippet-open-tab-${snippet.id}`}
                          className="h-7 px-2 text-xs"
                          onClick={() => {
                            setDrawerError(null);
                            setFeedback(null);
                            const ok = onOpenInNewTab(snippet);
                            if (ok === false) {
                              setDrawerError(t("openTabBlockedLimit"));
                            } else {
                              setFeedback(
                                t("openedTabFeedback", { name: snippet.name }),
                              );
                              setOpen(false);
                            }
                          }}
                        >
                          <FilePlus2 className="mr-1 size-3" aria-hidden />
                          {t("openInNewTab")}
                        </Button>

                        {canEditThisSnippet ? (
                          <div className="ml-auto flex items-center gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              data-testid={`team-snippet-edit-${snippet.id}`}
                              className="h-7 px-2 text-xs"
                              onClick={() => {
                                setEditingSnippet(snippet);
                                setFormOpen(true);
                              }}
                            >
                              <Pencil className="mr-1 size-3" aria-hidden />
                              {t("editButton")}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              data-testid={`team-snippet-delete-${snippet.id}`}
                              className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                              onClick={() => setDeleteTarget(snippet)}
                            >
                              <Trash2 className="mr-1 size-3" aria-hidden />
                              {t("deleteButton")}
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {pageInfo.totalPages > 1 ? (
              <div className="flex items-center justify-between border-t border-border pt-2 text-xs">
                <span className="tabular-nums text-muted-foreground">
                  {t("pageStatus", {
                    page: pageInfo.page,
                    totalPages: pageInfo.totalPages,
                    total: pageInfo.totalItems,
                  })}
                </span>
                <div className="flex gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!pageInfo.hasPreviousPage || loading}
                    onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                  >
                    {t("prevPage")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!pageInfo.hasNextPage || loading}
                    onClick={() => setPage((prev) => prev + 1)}
                  >
                    {t("nextPage")}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </SheetContent>
      </Sheet>

      {formOpen ? (
        <TeamSnippetFormDialog
          key={editingSnippet ? `edit-${editingSnippet.id}` : "create-new"}
          open={formOpen}
          onOpenChange={setFormOpen}
          editingSnippet={editingSnippet}
          defaultEngine={normalizeSnippetEngine(activeEngine)}
          defaultStatement={editingSnippet ? undefined : activeStatement}
          teams={teams}
          canManageGlobal={canManageGlobal}
          onSaved={(saved) => {
            setFeedback(t("savedFeedback", { name: saved.name }));
            void loadSnippets();
          }}
        />
      ) : null}

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent data-testid="team-snippet-delete-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteConfirmDescription", {
                name: deleteTarget?.name ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t("form.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              data-testid="team-snippet-delete-confirm"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              {t("deleteButton")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
