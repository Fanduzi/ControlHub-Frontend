"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { Loader2, Plus, Search } from "lucide-react";

import type {
  QuerySavedStatementParameterDefinition,
  QuerySavedStatementRecord,
  QuerySavedStatementScope,
} from "@/types/query-saved-statement";
import {
  createSavedStatement,
  deleteSavedStatement,
  listSavedStatements,
  SavedStatementError,
  updateSavedStatement,
} from "@/services/query-saved-statements";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { useLatchedValue } from "@/hooks/use-latched-value";
import { useMediaQuery } from "@/hooks/use-media-query";
import { hasDeclarationErrors } from "./saved-statements/parameter-declarations-form";
import {
  SavedStatementCreateDialog,
  SavedStatementDeleteDialog,
  SavedStatementEditDialog,
  type CreateDialogState,
  type DeleteDialogState,
  type EditDialogState,
} from "./saved-statements/saved-statement-dialogs";
import { SavedStatementRow } from "./saved-statements/saved-statement-row";

/** Returns true when viewport >= 768px (md breakpoint). SSR/test-safe (defaults true). */
function useIsDesktop(): boolean {
  return useMediaQuery("(min-width: 768px)", true);
}

type QuerySavedStatementsProps = {
  clickHouse?: boolean;
  clickHouseGeneration?: string;
  targetResourceId: number;
  /** PostgreSQL connection selector; omitted for MySQL/TiDB whose statements
   * are stored under the legacy empty database scope. */
  database?: string;
  /** PostgreSQL namespace pin recorded on create; omitted for MySQL/TiDB. */
  schema?: string;
  currentStatement: string;
  /** Passes the full authorized record so the editor can enter template mode
   * with the statement ID and parameter definitions. */
  onStatementLoad: (item: QuerySavedStatementRecord) => void;
  className?: string;
};

type SavedStatementsState = {
  status: "idle" | "loading" | "ready" | "error";
  items: QuerySavedStatementRecord[];
  error?: "forbidden" | "not_found" | "retryable";
  canManageSharedTemplates: boolean;
  page: number;
  totalPages: number;
};

export function QuerySavedStatements({
  clickHouse = false,
  clickHouseGeneration,
  targetResourceId,
  database,
  schema,
  currentStatement,
  onStatementLoad,
  className,
}: QuerySavedStatementsProps) {
  const t = useTranslations("queryWorkbench.savedStatements");
  const session = useOperatorSession();
  const isViewer = session.identity?.role === "viewer";
  const isDesktop = useIsDesktop();
  const [state, setState] = useState<SavedStatementsState>({
    status: "idle",
    items: [],
    canManageSharedTemplates: false,
    page: 1,
    totalPages: 1,
  });
  const [search, setSearch] = useState("");
  const [searchDebounced, setSearchDebounced] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const generationRef = useRef(0);
  const deleteInFlightRef = useRef(false);
  const activeTargetRef = useRef(targetResourceId);
  const targetGenerationRef = useRef(0);
  const previousTargetRef = useRef(targetResourceId);
  if (activeTargetRef.current !== targetResourceId) {
    activeTargetRef.current = targetResourceId;
    targetGenerationRef.current += 1;
  }

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => setSearchDebounced(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Fetch saved statements
  const fetchStatements = useCallback(
    async (page: number = 1) => {
      const generation = ++generationRef.current;
      const requestTarget = targetResourceId;
      const requestTargetGeneration = targetGenerationRef.current;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setState((prev) => ({ ...prev, status: "loading" }));

      try {
        const response = await listSavedStatements(targetResourceId, {
          q: searchDebounced || undefined,
          database,
          page,
          signal: controller.signal,
        });

        if (
          generationRef.current !== generation ||
          activeTargetRef.current !== requestTarget ||
          targetGenerationRef.current !== requestTargetGeneration
        )
          return;

        setState({
          status: "ready",
          items: [...response.items],
          canManageSharedTemplates: response.canManageSharedTemplates,
          page: response.pageInfo.page,
          totalPages: response.pageInfo.totalPages,
        });
      } catch (error) {
        if (
          generationRef.current !== generation ||
          activeTargetRef.current !== requestTarget ||
          targetGenerationRef.current !== requestTargetGeneration
        )
          return;
        setState((prev) => ({
          ...prev,
          status: "error",
          items: [],
          error:
            error instanceof SavedStatementError && error.code === "forbidden"
              ? "forbidden"
              : error instanceof SavedStatementError &&
                  (error.code === "not_found" ||
                    error.code === "saved_statement_not_found" ||
                    error.code === "query_target_not_found")
                ? "not_found"
                : "retryable",
        }));
      }
    },
    [targetResourceId, database, searchDebounced],
  );

  // Fetch on mount and search change
  useEffect(() => {
    void fetchStatements(1);
    return () => abortRef.current?.abort();
  }, [fetchStatements]);

  // --- Focus restoration helper ---
  const restoreFocus = useCallback(
    (ref: React.RefObject<HTMLButtonElement | null>) => {
      requestAnimationFrame(() => {
        ref.current?.focus();
      });
    },
    [],
  );

  // --- Create dialog ---
  const [createDialog, setCreateDialog] = useState<CreateDialogState>({
    open: false,
    scope: "personal",
    triggerRef: { current: null },
  });
  const [createName, setCreateName] = useState("");
  const [createStatement, setCreateStatement] = useState("");
  const [createParameters, setCreateParameters] = useState<
    readonly QuerySavedStatementParameterDefinition[]
  >([]);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createPending, setCreatePending] = useState(false);

  const canWrite = !clickHouse || Boolean(clickHouseGeneration);
  const createHasDeclarationErrors = hasDeclarationErrors(createParameters);
  const createSubmitDisabled =
    createPending ||
    !canWrite ||
    createHasDeclarationErrors ||
    createName.trim().length === 0;

  const handleCreateOpen = useCallback(
    (
      scope: QuerySavedStatementScope,
      triggerRef: React.RefObject<HTMLButtonElement | null>,
    ) => {
      setCreateName("");
      setCreateStatement(currentStatement);
      setCreateParameters([]);
      setCreateError(null);
      setCreateDialog({ open: true, scope, triggerRef });
    },
    [currentStatement],
  );

  const handleCreateClose = useCallback(
    (open: boolean) => {
      if (!open) {
        setCreateDialog((prev) => ({ ...prev, open: false }));
        restoreFocus(createDialog.triggerRef);
      }
    },
    [createDialog.triggerRef, restoreFocus],
  );

  const handleCreateSubmit = useCallback(async () => {
    if (!canWrite || createPending) return;
    const requestTarget = targetResourceId;
    const requestTargetGeneration = targetGenerationRef.current;
    setCreatePending(true);
    setCreateError(null);
    try {
      await createSavedStatement(requestTarget, {
        name: createName.trim(),
        statement: createStatement.trim(),
        scope: createDialog.scope,
        ...(clickHouseGeneration ? { clickHouseGeneration } : {}),
        database,
        schema,
        parameters: createParameters,
      });
      if (
        activeTargetRef.current !== requestTarget ||
        targetGenerationRef.current !== requestTargetGeneration
      )
        return;
      setCreateDialog((prev) => ({ ...prev, open: false }));
      restoreFocus(createDialog.triggerRef);
      void fetchStatements(1);
    } catch (error) {
      if (
        activeTargetRef.current !== requestTarget ||
        targetGenerationRef.current !== requestTargetGeneration
      )
        return;
      if (error instanceof SavedStatementError) {
        setCreateError(
          error.code === "validation_failed"
            ? t("error.validationFailed")
            : t("error.createFailed"),
        );
      } else {
        setCreateError(t("error.createFailed"));
      }
    } finally {
      setCreatePending(false);
    }
  }, [
    createName,
    createStatement,
    createParameters,
    createPending,
    createDialog.scope,
    createDialog.triggerRef,
    canWrite,
    clickHouseGeneration,
    targetResourceId,
    database,
    schema,
    fetchStatements,
    restoreFocus,
    t,
  ]);

  // --- Delete dialog ---
  const [deleteDialog, setDeleteDialog] = useState<DeleteDialogState>(null);
  const [latchedDeleteDialog, clearLatchedDeleteDialog] = useLatchedValue(
    deleteDialog,
    Boolean(deleteDialog),
  );
  /** Polite reconciliation announcement (deletion outcome, no-longer-exists). */
  const [announcement, setAnnouncement] = useState("");

  const handleDelete = useCallback(async () => {
    if (!deleteDialog || deleteDialog.pending || deleteInFlightRef.current)
      return;
    deleteInFlightRef.current = true;
    const requestTarget = targetResourceId;
    const requestTargetGeneration = targetGenerationRef.current;
    const item = deleteDialog.item;
    const triggerRef = deleteDialog.triggerRef;
    setDeleteDialog((prev) =>
      prev ? { ...prev, pending: true, error: undefined } : prev,
    );
    try {
      await deleteSavedStatement(requestTarget, item.id);
      if (
        activeTargetRef.current !== requestTarget ||
        targetGenerationRef.current !== requestTargetGeneration
      )
        return;
      const lastRowOnLaterPage = state.items.length === 1 && state.page > 1;
      setDeleteDialog(null);
      restoreFocus(triggerRef);
      setAnnouncement(t("deleted", { name: item.name }));
      void fetchStatements(lastRowOnLaterPage ? state.page - 1 : state.page);
    } catch (error) {
      if (
        activeTargetRef.current !== requestTarget ||
        targetGenerationRef.current !== requestTargetGeneration
      )
        return;
      if (
        error instanceof SavedStatementError &&
        (error.code === "not_found" ||
          error.code === "saved_statement_not_found")
      ) {
        // Not a success: refresh the current list and announce absence.
        setDeleteDialog(null);
        restoreFocus(triggerRef);
        setAnnouncement(t("noLongerExists", { name: item.name }));
        void fetchStatements(state.page);
        return;
      }
      const retryable = !(
        error instanceof SavedStatementError && error.code === "forbidden"
      );
      setDeleteDialog((prev) =>
        prev
          ? {
              ...prev,
              pending: false,
              error: retryable ? "retryable" : "forbidden",
            }
          : prev,
      );
    } finally {
      deleteInFlightRef.current = false;
    }
  }, [
    deleteDialog,
    targetResourceId,
    fetchStatements,
    state.page,
    state.items.length,
    restoreFocus,
    t,
  ]);

  // --- Edit dialog ---
  const [editDialog, setEditDialog] = useState<EditDialogState>(null);
  const [latchedEditDialog, clearLatchedEditDialog] = useLatchedValue(
    editDialog,
    Boolean(editDialog),
  );
  const [editName, setEditName] = useState("");
  const [editStatement, setEditStatement] = useState("");
  const [editParameters, setEditParameters] = useState<
    readonly QuerySavedStatementParameterDefinition[]
  >([]);
  const [editError, setEditError] = useState<string | null>(null);
  const [editPending, setEditPending] = useState(false);

  useEffect(() => {
    if (previousTargetRef.current === targetResourceId) return;
    previousTargetRef.current = targetResourceId;
    setSearch("");
    setSearchDebounced("");
    setState({
      status: "loading",
      items: [],
      canManageSharedTemplates: false,
      page: 1,
      totalPages: 1,
    });
    setCreateDialog((prev) => ({ ...prev, open: false }));
    setCreateError(null);
    deleteInFlightRef.current = false;
    setDeleteDialog(null);
    setEditDialog(null);
    setEditError(null);
  }, [targetResourceId]);

  const editHasDeclarationErrors = hasDeclarationErrors(editParameters);
  const editSubmitDisabled =
    editPending ||
    !canWrite ||
    editHasDeclarationErrors ||
    editName.trim().length === 0;

  const handleEditOpen = useCallback(
    (
      item: QuerySavedStatementRecord,
      triggerRef: React.RefObject<HTMLButtonElement | null>,
    ) => {
      setEditDialog({ item, triggerRef });
      setEditName(item.name);
      setEditStatement(item.statement);
      setEditParameters(item.parameters);
      setEditError(null);
    },
    [],
  );

  const handleEditClose = useCallback(
    (open: boolean) => {
      if (!open) {
        setEditDialog(null);
        if (editDialog) restoreFocus(editDialog.triggerRef);
      }
    },
    [editDialog, restoreFocus],
  );

  const handleEditSave = useCallback(async () => {
    if (!editDialog || !canWrite || editPending) return;
    const requestTarget = targetResourceId;
    const requestTargetGeneration = targetGenerationRef.current;
    setEditPending(true);
    setEditError(null);
    try {
      await updateSavedStatement(requestTarget, editDialog.item.id, {
        name: editName.trim(),
        statement: editStatement.trim(),
        ...(clickHouseGeneration ? { clickHouseGeneration } : {}),
        parameters: editParameters,
      });
      if (
        activeTargetRef.current !== requestTarget ||
        targetGenerationRef.current !== requestTargetGeneration
      )
        return;
      const triggerRef = editDialog.triggerRef;
      setEditDialog(null);
      restoreFocus(triggerRef);
      void fetchStatements(state.page);
    } catch (error) {
      if (
        activeTargetRef.current !== requestTarget ||
        targetGenerationRef.current !== requestTargetGeneration
      )
        return;
      if (error instanceof SavedStatementError) {
        setEditError(
          error.code === "validation_failed"
            ? t("error.validationFailed")
            : t("error.updateFailed"),
        );
      } else {
        setEditError(t("error.updateFailed"));
      }
    } finally {
      setEditPending(false);
    }
  }, [
    editDialog,
    editName,
    editStatement,
    editParameters,
    editPending,
    canWrite,
    clickHouseGeneration,
    targetResourceId,
    fetchStatements,
    state.page,
    restoreFocus,
    t,
  ]);

  // Load statement into editor
  const handleLoad = useCallback(
    (item: QuerySavedStatementRecord) => {
      onStatementLoad(item);
    },
    [onStatementLoad],
  );

  // Refs for create buttons (focus restoration)
  const createPersonalRef = useRef<HTMLButtonElement>(null);
  const createSharedRef = useRef<HTMLButtonElement>(null);

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {/* Polite reconciliation announcements; never steals focus. */}
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
      {/* Search */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative w-full sm:flex-1">
          <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder={t("searchPlaceholder")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8"
            aria-label={t("searchAriaLabel")}
          />
        </div>
        {!isViewer ? (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Button
              ref={createPersonalRef}
              variant="outline"
              size="sm"
              disabled={!canWrite || state.status !== "ready"}
              onClick={() => handleCreateOpen("personal", createPersonalRef)}
              aria-label={t("createPersonalAriaLabel")}
            >
              <Plus className="mr-1 h-4 w-4" />
              {t("createPersonal")}
            </Button>
            {!clickHouse && state.canManageSharedTemplates && (
              <Button
                ref={createSharedRef}
                variant="outline"
                size="sm"
                disabled={state.status !== "ready"}
                onClick={() =>
                  handleCreateOpen("shared_template", createSharedRef)
                }
                aria-label={t("createSharedAriaLabel")}
              >
                <Plus className="mr-1 h-4 w-4" />
                {t("createShared")}
              </Button>
            )}
          </div>
        ) : (
          <p
            role="status"
            data-testid="saved-statements-viewer-readonly"
            className="text-xs text-muted-foreground"
          >
            {t("viewerReadOnly")}
          </p>
        )}
      </div>

      {/* Content */}
      {state.status === "loading" && (
        <div
          className="flex items-center justify-center p-4"
          role="status"
          aria-live="polite"
        >
          <Loader2 className="h-4 w-4 animate-spin" />
          <span className="ml-2">{t("loading")}</span>
        </div>
      )}

      {state.status === "error" && (
        <div className="p-4 text-sm text-destructive" role="alert">
          {t(`error.${state.error}`)}
          {state.error === "retryable" && (
            <Button
              variant="outline"
              size="sm"
              className="ml-2"
              onClick={() => void fetchStatements(state.page)}
            >
              {t("retry")}
            </Button>
          )}
        </div>
      )}

      {state.status === "ready" && state.items.length === 0 && (
        <div className="p-4 text-sm text-muted-foreground">{t("empty")}</div>
      )}

      {(state.status === "ready" || state.status === "loading") &&
        state.items.length > 0 && (
          <div
            className={cn(
              "space-y-1 transition-opacity duration-[var(--motion-micro)] ease-[var(--ease-tactile)]",
              state.status === "loading" && "opacity-65",
            )}
            aria-busy={state.status === "loading"}
          >
            {state.items.map((item) => (
              <SavedStatementRow
                key={item.id}
                item={item}
                canManageSharedTemplates={state.canManageSharedTemplates}
                disabled={state.status === "loading"}
                onLoad={handleLoad}
                onEdit={handleEditOpen}
                onDelete={(rowItem, triggerRef) =>
                  setDeleteDialog({
                    item: rowItem,
                    triggerRef,
                    pending: false,
                  })
                }
                t={t}
              />
            ))}
          </div>
        )}

      {/* Pagination */}
      {state.status === "ready" && state.totalPages > 1 && (
        <div className="flex items-center justify-between">
          <Button
            variant="outline"
            size="sm"
            disabled={state.page <= 1}
            onClick={() => void fetchStatements(state.page - 1)}
          >
            {t("previous")}
          </Button>
          <span className="text-sm tabular-nums text-muted-foreground">
            {t("pageInfo", { page: state.page, total: state.totalPages })}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={state.page >= state.totalPages}
            onClick={() => void fetchStatements(state.page + 1)}
          >
            {t("next")}
          </Button>
        </div>
      )}

      {/* Delete confirmation dialog — terminal state machine */}
      <SavedStatementDeleteDialog
        deleteDialog={deleteDialog}
        latchedDeleteDialog={latchedDeleteDialog}
        onDismiss={() => {
          if (!deleteDialog || deleteDialog.pending) return;
          const ref = deleteDialog.triggerRef;
          setDeleteDialog(null);
          restoreFocus(ref);
        }}
        onClearLatched={clearLatchedDeleteDialog}
        onConfirmDelete={() => void handleDelete()}
        t={t}
      />

      {/* Create dialog — desktop Dialog / mobile Sheet */}
      <SavedStatementCreateDialog
        isDesktop={isDesktop}
        clickHouse={clickHouse}
        dialog={createDialog}
        name={createName}
        onNameChange={setCreateName}
        statement={createStatement}
        onStatementChange={setCreateStatement}
        parameters={createParameters}
        onParametersChange={setCreateParameters}
        error={createError}
        pending={createPending}
        submitDisabled={createSubmitDisabled}
        onOpenChange={handleCreateClose}
        onSubmit={() => void handleCreateSubmit()}
        t={t}
      />

      {/* Edit dialog — desktop Dialog / mobile Sheet */}
      <SavedStatementEditDialog
        isDesktop={isDesktop}
        clickHouse={clickHouse}
        editDialog={editDialog}
        latchedEditDialog={latchedEditDialog}
        name={editName}
        onNameChange={setEditName}
        statement={editStatement}
        onStatementChange={setEditStatement}
        parameters={editParameters}
        onParametersChange={setEditParameters}
        error={editError}
        pending={editPending}
        submitDisabled={editSubmitDisabled}
        onOpenChange={handleEditClose}
        onClearLatched={clearLatchedEditDialog}
        onSave={() => void handleEditSave()}
        t={t}
      />
    </div>
  );
}
