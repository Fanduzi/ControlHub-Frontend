const QUERY_HANDOFF_STORAGE_KEY = "controlhub.queryWorkbenchHandoff";

export type QueryWorkbenchHandoff = {
  targetId: number;
  database?: string;
  schema?: string;
  sql: string;
  createdAt: number;
};

const HANDOFF_MAX_AGE_MS = 5 * 60 * 1000;

export function saveQueryWorkbenchHandoff(
  handoff: Omit<QueryWorkbenchHandoff, "createdAt">,
): void {
  if (typeof window === "undefined") return;
  try {
    const payload: QueryWorkbenchHandoff = {
      ...handoff,
      createdAt: Date.now(),
    };
    window.sessionStorage.setItem(
      QUERY_HANDOFF_STORAGE_KEY,
      JSON.stringify(payload),
    );
  } catch {
    // Ignore sessionStorage quota/security errors.
  }
}

export function consumeQueryWorkbenchHandoff(
  targetId?: number | null,
): QueryWorkbenchHandoff | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(QUERY_HANDOFF_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<QueryWorkbenchHandoff>;
    if (
      typeof parsed.targetId !== "number" ||
      typeof parsed.sql !== "string" ||
      parsed.sql.trim() === ""
    ) {
      window.sessionStorage.removeItem(QUERY_HANDOFF_STORAGE_KEY);
      return null;
    }
    if (
      typeof parsed.createdAt === "number" &&
      Date.now() - parsed.createdAt > HANDOFF_MAX_AGE_MS
    ) {
      window.sessionStorage.removeItem(QUERY_HANDOFF_STORAGE_KEY);
      return null;
    }
    if (targetId !== undefined && targetId !== null && parsed.targetId !== targetId) {
      return null;
    }
    window.sessionStorage.removeItem(QUERY_HANDOFF_STORAGE_KEY);
    return {
      targetId: parsed.targetId,
      database:
        typeof parsed.database === "string" && parsed.database.trim()
          ? parsed.database.trim()
          : undefined,
      schema:
        typeof parsed.schema === "string" && parsed.schema.trim()
          ? parsed.schema.trim()
          : undefined,
      sql: parsed.sql,
      createdAt: parsed.createdAt ?? Date.now(),
    };
  } catch {
    return null;
  }
}
