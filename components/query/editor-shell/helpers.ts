import type { Worksheet } from "@/lib/worksheet-session";
import {
  normalizeWorkspaceWorksheetsForPersistence,
  type SqlFileError,
} from "@/lib/worksheet-sql-file";
import type { QueryExecutionStatus } from "@/types/query-execution";
import type { QueryWorkspaceWorksheet } from "@/types/query-workspace";

export type SqlFileNotice =
  | SqlFileError
  | "context"
  | "capacity"
  | "targetMismatch"
  | "opened"
  | "downloadUnavailable";

export type WorksheetTab = "worksheet" | "history" | "savedStatements";

export const WORKSHEET_TABS: { id: WorksheetTab; labelKey: string }[] = [
  { id: "worksheet", labelKey: "editor.worksheetTab" },
  { id: "history", labelKey: "editor.historyTab" },
  { id: "savedStatements", labelKey: "editor.savedSheetsTab" },
];

export const HISTORY_STATUS_OPTIONS: readonly QueryExecutionStatus[] = [
  "success",
  "rejected",
  "failed",
  "timeout",
  "cancelled",
];

export function focusHistoryPanel(panel: HTMLElement) {
  (panel.querySelector<HTMLElement>("[data-history-focus-target]") ?? panel).focus();
}

export function isOrdinarySqlDraft(worksheet: Worksheet): boolean {
  return (
    worksheet.templateStatementId === null &&
    worksheet.parameters.length === 0 &&
    worksheet.previewProvenance === null
  );
}

export function sqlFileScope(worksheet: Worksheet): string {
  const { id, targetResourceId, activeDatabase, activeSchema } = worksheet;
  return JSON.stringify([id, targetResourceId, activeDatabase, activeSchema]);
}

export function serializeWorkspaceWorksheets(
  worksheets: readonly QueryWorkspaceWorksheet[],
): string {
  // Match the server's U+FFFD round-trip byte-for-byte, or every save looks foreign.
  return JSON.stringify(normalizeWorkspaceWorksheetsForPersistence(worksheets));
}
