"use client";

import type { RefObject } from "react";
import { useId } from "react";
import { useTranslations } from "use-intl";
import { Columns2, Download, FileUp, Loader2 } from "lucide-react";

import { ByoaTriggerButton } from "@/components/byoa/byoa-trigger-button";
import { TeamSnippetsDrawer } from "@/components/query/team-snippets/team-snippets-drawer";
import { Button } from "@/components/ui/button";
import { buildQueryErrorContext } from "@/lib/agent-context";
import { cn } from "@/lib/utils";
import type { Worksheet } from "@/lib/worksheet-session";
import { canDownloadWorksheetSql } from "@/lib/worksheet-sql-file";
import type { QueryTarget } from "@/types/query-target";
import type { TeamSQLSnippet } from "@/types/team-sql-snippet";
import { sqlFileScope, type SqlFileNotice } from "./helpers";
import {
  hasMultipleWorksheetTargets,
  WorksheetTabActionsMenu,
  WorksheetTargetPill,
} from "./worksheet-tab-actions";

export function WorkspaceStatusBanners({
  workspaceConflict,
  workspaceProblem,
  worksheetLimitReached,
  handoffLimitBlocked = false,
  onRetryBlockedHandoff,
  onDismissBlockedHandoff,
  sqlFileNotice,
  activeWorksheet,
  onReloadWorkspace,
  onRetryWorkspaceProblem,
}: {
  workspaceConflict: boolean;
  workspaceProblem: "load" | "save" | null;
  worksheetLimitReached: boolean;
  handoffLimitBlocked?: boolean;
  onRetryBlockedHandoff?: () => void;
  onDismissBlockedHandoff?: () => void;
  sqlFileNotice: { kind: SqlFileNotice; scope: string } | null;
  activeWorksheet: Worksheet;
  onReloadWorkspace: () => void;
  onRetryWorkspaceProblem: () => void;
}) {
  const t = useTranslations("queryWorkbench");

  return (
    <>
      {workspaceConflict ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 border-b border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200"
        >
          <span>{t("error.query_workspace_conflict")}</span>
          <Button type="button" size="sm" variant="outline" onClick={onReloadWorkspace}>
            {t("workspace.reload")}
          </Button>
        </div>
      ) : workspaceProblem ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 border-b border-rose-500/40 bg-rose-500/5 px-3 py-2 text-sm text-rose-800 dark:text-rose-200"
        >
          <span>{t(`workspace.${workspaceProblem}Error`)}</span>
          <Button type="button" size="sm" variant="outline" onClick={onRetryWorkspaceProblem}>
            {t("workspace.retry")}
          </Button>
        </div>
      ) : null}
      {handoffLimitBlocked ? (
        <div
          role="alert"
          data-testid="workbench-handoff-tab-limit"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200"
        >
          <span>{t("workspace.handoffLimitReached")}</span>
          <div className="flex items-center gap-1.5">
            {onRetryBlockedHandoff ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="workbench-handoff-retry"
                onClick={onRetryBlockedHandoff}
              >
                {t("workspace.retryHandoff")}
              </Button>
            ) : null}
            {onDismissBlockedHandoff ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                data-testid="workbench-handoff-dismiss"
                onClick={onDismissBlockedHandoff}
              >
                {t("workspace.dismissHandoff")}
              </Button>
            ) : null}
          </div>
        </div>
      ) : worksheetLimitReached ? (
        <p
          role="alert"
          className="border-b border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200"
        >
          {t("workspace.limitReached")}
        </p>
      ) : null}
      {sqlFileNotice?.scope === sqlFileScope(activeWorksheet) && (
        <p
          role={sqlFileNotice.kind === "opened" ? "status" : "alert"}
          className="border-b border-border px-3 py-2 text-sm text-muted-foreground"
        >
          {t(`sqlFile.${sqlFileNotice.kind}`)}
        </p>
      )}
    </>
  );
}

export function WorksheetTabBar({
  worksheets,
  activeWorksheet,
  activeWorksheetId,
  renamingWorksheetId,
  renameValue,
  showSqlFilePicker,
  canOpenSqlFile,
  isReadingSqlFile,
  sqlFileInputRef,
  showSqlDraftDownload,
  worksheetTarget,
  targetsById,
  worksheetEngine,
  isSqlInsertTarget,
  resolvedSchema,
  teamSnippetsOpen,
  onTeamSnippetsOpenChange,
  onInsertTeamSnippet,
  onOpenTeamSnippetInNewTab,
  onActivateWorksheet,
  onAddWorksheet,
  onDuplicateWorksheet,
  onCloseOtherTabs,
  onCloseTabsToRight,
  onCloseWorksheet,
  onStartRename,
  onRenameValueChange,
  onCommitRename,
  onCancelRename,
  onChooseSqlFile,
  onSqlFileInputChange,
  onDownloadSqlDraft,
  splitOpen = false,
  onToggleSplit,
}: {
  worksheets: readonly Worksheet[];
  activeWorksheet: Worksheet;
  activeWorksheetId: string;
  renamingWorksheetId: string | null;
  renameValue: string;
  showSqlFilePicker: boolean;
  canOpenSqlFile: boolean;
  isReadingSqlFile: boolean;
  sqlFileInputRef: RefObject<HTMLInputElement | null>;
  showSqlDraftDownload: boolean;
  worksheetTarget: QueryTarget | null;
  targetsById: ReadonlyMap<number, QueryTarget>;
  worksheetEngine: string | undefined;
  isSqlInsertTarget: boolean;
  resolvedSchema: string | null;
  teamSnippetsOpen: boolean;
  onTeamSnippetsOpenChange: (open: boolean) => void;
  onInsertTeamSnippet: (snippet: TeamSQLSnippet) => boolean;
  onOpenTeamSnippetInNewTab: (snippet: TeamSQLSnippet) => boolean;
  onActivateWorksheet: (id: string) => void;
  onAddWorksheet: () => void;
  onDuplicateWorksheet: () => void;
  onCloseOtherTabs: () => void;
  onCloseTabsToRight: () => void;
  onCloseWorksheet: (id: string) => void;
  onStartRename: (id: string, name: string) => void;
  onRenameValueChange: (value: string) => void;
  onCommitRename: (id: string, name: string) => void;
  onCancelRename: () => void;
  onChooseSqlFile: () => void;
  onSqlFileInputChange: (file: File | null) => void;
  onDownloadSqlDraft: () => void;
  splitOpen?: boolean;
  onToggleSplit?: () => void;
}) {
  const t = useTranslations("queryWorkbench");
  const sqlFileHintId = useId();
  const showTargetPills = hasMultipleWorksheetTargets(worksheets);

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1 border-b border-border bg-muted/30 px-2 py-1">
      <div
        className="flex min-w-0 flex-1 basis-32 items-center gap-1 overflow-x-auto"
        role="tablist"
        aria-label={t("editor.worksheetTab")}
      >
        {worksheets.map((ws) => {
          const wsTarget = showTargetPills
            ? targetsById.get(ws.targetResourceId)
            : undefined;
          return (
          <button
            key={ws.id}
            type="button"
            id={`ws-tab-${ws.id}`}
            role="tab"
            aria-selected={ws.id === activeWorksheetId}
            aria-controls={ws.id === activeWorksheetId ? "worksheet-content" : undefined}
            aria-description={
              wsTarget
                ? `${wsTarget.connectionContext.engine} · ${wsTarget.displayName}`
                : undefined
            }
            tabIndex={ws.id === activeWorksheetId ? 0 : -1}
            className={cn(
              "cursor-pointer rounded-t-md border px-3 py-1.5 text-sm transition-colors duration-[var(--motion-tactile)] ease-[var(--ease-tactile)]",
              ws.id === activeWorksheetId
                ? "border-border border-b-transparent bg-background text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("[data-close-worksheet]")) {
                onCloseWorksheet(ws.id);
                return;
              }
              if (ws.id !== activeWorksheetId) {
                onActivateWorksheet(ws.id);
              }
            }}
            onKeyDown={(e) => {
              const tabs = worksheets.map((w) => w.id);
              const currentIndex = tabs.indexOf(ws.id);
              const focusTab = (id: string) => {
                onActivateWorksheet(id);
                document.getElementById(`ws-tab-${id}`)?.focus();
              };
              if (e.key === "ArrowRight") {
                e.preventDefault();
                focusTab(tabs[(currentIndex + 1) % tabs.length]!);
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                focusTab(tabs[(currentIndex - 1 + tabs.length) % tabs.length]!);
              } else if (e.key === "Home") {
                e.preventDefault();
                focusTab(tabs[0]!);
              } else if (e.key === "End") {
                e.preventDefault();
                focusTab(tabs[tabs.length - 1]!);
              } else if (e.key === "Delete") {
                e.preventDefault();
                onCloseWorksheet(ws.id);
              } else if (e.key === "F2") {
                e.preventDefault();
                if (ws.id !== activeWorksheetId) {
                  onActivateWorksheet(ws.id);
                }
                onStartRename(ws.id, ws.name);
              }
            }}
            onDoubleClick={() => {
              if (ws.id !== activeWorksheetId) {
                onActivateWorksheet(ws.id);
              }
              onStartRename(ws.id, ws.name);
            }}
          >
            {ws.name}
            {showTargetPills ? (
              <WorksheetTargetPill worksheet={ws} targetsById={targetsById} />
            ) : null}
            {ws.isDirty && (
              <span
                role="img"
                className="ml-1 text-muted-foreground"
                aria-label={t("editor.unsavedChanges")}
              >
                •
              </span>
            )}
            {worksheets.length > 1 && (
              <span
                data-close-worksheet
                aria-hidden="true"
                className="ml-1 rounded px-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                ×
              </span>
            )}
          </button>
          );
        })}
      </div>
      <button
        type="button"
        onClick={onAddWorksheet}
        className="ch-interactive ml-1 shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        aria-label={t("editor.addWorksheet")}
      >
        +
      </button>
      <WorksheetTabActionsMenu
        worksheets={worksheets}
        activeWorksheetId={activeWorksheetId}
        onDuplicateActive={onDuplicateWorksheet}
        onCloseOtherTabs={onCloseOtherTabs}
        onCloseTabsToRight={onCloseTabsToRight}
      />
      {onToggleSplit ? (
        <Button
          type="button"
          variant={splitOpen ? "secondary" : "ghost"}
          size="sm"
          className="shrink-0"
          aria-pressed={splitOpen}
          aria-label={t("split.toggle")}
          title={t("split.toggle")}
          data-testid="toggle-split-pane"
          onClick={onToggleSplit}
        >
          <Columns2 aria-hidden="true" />
          <span className="hidden md:inline">{t("split.toggle")}</span>
        </Button>
      ) : null}
      {showSqlFilePicker && (
        <TeamSnippetsDrawer
          open={teamSnippetsOpen}
          onOpenChange={onTeamSnippetsOpenChange}
          activeEngine={worksheetEngine}
          activeStatement={activeWorksheet.statement}
          canInsertSql={isSqlInsertTarget}
          onInsertAtCursor={onInsertTeamSnippet}
          onOpenInNewTab={onOpenTeamSnippetInNewTab}
        />
      )}
      {showSqlFilePicker && (
        <>
          <span id={sqlFileHintId} className="sr-only">
            {t("sqlFile.hint")}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="shrink-0"
            aria-label={t("sqlFile.open")}
            aria-describedby={sqlFileHintId}
            title={t("sqlFile.hint")}
            disabled={!canOpenSqlFile || isReadingSqlFile}
            onClick={onChooseSqlFile}
          >
            {isReadingSqlFile ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <FileUp aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{t("sqlFile.open")}</span>
          </Button>
          <input
            ref={sqlFileInputRef}
            type="file"
            accept=".sql"
            hidden
            data-testid="worksheet-sql-file"
            onChange={(event) => {
              const file =
                event.currentTarget.files?.length === 1 ? event.currentTarget.files[0] : null;
              event.currentTarget.value = "";
              onSqlFileInputChange(file);
            }}
          />
        </>
      )}
      {showSqlDraftDownload && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="shrink-0"
          aria-label={t("sqlFile.download")}
          title={t("sqlFile.downloadHint")}
          disabled={!canDownloadWorksheetSql(activeWorksheet.statement)}
          onClick={onDownloadSqlDraft}
        >
          <Download aria-hidden="true" />
          <span className="hidden sm:inline">{t("sqlFile.download")}</span>
        </Button>
      )}
      {worksheetTarget ? (
        <ByoaTriggerButton
          action="query_assist"
          compact
          localQueryBinding={
            isSqlInsertTarget
              ? {
                  targetId: activeWorksheet.targetResourceId,
                  engine: worksheetEngine,
                  database: activeWorksheet.activeDatabase,
                  schema: resolvedSchema,
                }
              : undefined
          }
          buildEnvelope={() =>
            buildQueryErrorContext({
              targetId: activeWorksheet.targetResourceId,
              engine: worksheetEngine,
              database: activeWorksheet.activeDatabase,
              schema: resolvedSchema,
            })
          }
          data-testid="query-workbench-byoa-trigger"
        />
      ) : null}
      {renamingWorksheetId === null ? (
        <>
          <button
            type="button"
            onClick={() => {
              if (activeWorksheet) onStartRename(activeWorksheet.id, activeWorksheet.name);
            }}
            className="ch-interactive shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={t("editor.renameWorksheet", { name: activeWorksheet?.name ?? "" })}
          >
            ✎
          </button>
          {worksheets.length > 1 && (
            <button
              type="button"
              onClick={() => onCloseWorksheet(activeWorksheetId)}
              className="ch-interactive shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={t("editor.closeWorksheet", { name: activeWorksheet?.name ?? "" })}
            >
              ×
            </button>
          )}
        </>
      ) : (
        <input
          type="text"
          value={renameValue}
          onChange={(e) => onRenameValueChange(e.target.value)}
          onBlur={() => onCommitRename(renamingWorksheetId, renameValue)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              onCommitRename(renamingWorksheetId, renameValue);
            } else if (e.key === "Escape") {
              onCancelRename();
            }
          }}
          aria-label={t("editor.renameWorksheetInput", {
            name: worksheets.find((w) => w.id === renamingWorksheetId)?.name ?? "",
          })}
          className="w-28 shrink-0 bg-transparent px-2 py-1 text-sm outline-none"
          autoFocus
        />
      )}
    </div>
  );
}
