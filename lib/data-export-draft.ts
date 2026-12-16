import type { DataExportWorkbenchDraft } from "@/types/data-export";

const DRAFT_STORAGE_KEY = "controlhub.dataExportDraft.v1";

/**
 * Persists a one-shot export handoff draft in sessionStorage so SQL text never
 * enters URL query strings or browser history.
 */
export function saveDataExportDraft(draft: DataExportWorkbenchDraft): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Best-effort handoff; ignore storage quota/privacy mode failures.
  }
}

/**
 * Reads and immediately clears any pending export handoff draft from the Query Workbench.
 */
export function consumeDataExportDraft(): DataExportWorkbenchDraft | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    window.sessionStorage.removeItem(DRAFT_STORAGE_KEY);
    const parsed = JSON.parse(raw) as Partial<DataExportWorkbenchDraft>;
    if (
      typeof parsed.targetResourceId !== "number" ||
      !Number.isSafeInteger(parsed.targetResourceId) ||
      parsed.targetResourceId <= 0 ||
      typeof parsed.statement !== "string"
    ) {
      return null;
    }
    return {
      targetResourceId: parsed.targetResourceId,
      databaseName:
        typeof parsed.databaseName === "string" ? parsed.databaseName : undefined,
      schemaName:
        typeof parsed.schemaName === "string" ? parsed.schemaName : undefined,
      statement: parsed.statement,
    };
  } catch {
    try {
      window.sessionStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // ignore
    }
    return null;
  }
}
