const QUERY_HANDOFF_STORAGE_KEY = "controlhub.queryWorkbenchHandoff";

export type QueryWorkbenchHandoff = {
  targetId: number;
  database?: string;
  schema?: string;
  sql: string;
  token?: string;
  createdAt: number;
};

const HANDOFF_MAX_AGE_MS = 5 * 60 * 1000;

function generateHandoffToken(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export function saveQueryWorkbenchHandoff(
  handoff: Omit<QueryWorkbenchHandoff, "createdAt">,
): string {
  const token = handoff.token?.trim() || generateHandoffToken();
  if (typeof window === "undefined") return token;
  try {
    const payload: QueryWorkbenchHandoff = {
      ...handoff,
      token,
      createdAt: Date.now(),
    };
    window.sessionStorage.setItem(
      QUERY_HANDOFF_STORAGE_KEY,
      JSON.stringify(payload),
    );
  } catch {
    // Ignore sessionStorage quota/security errors.
  }
  return token;
}

export function peekQueryWorkbenchHandoff(options?: {
  targetId?: number | null;
  token?: string | null;
  requireTokenMatch?: boolean;
}): QueryWorkbenchHandoff | null {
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
    const targetId = options?.targetId;
    if (
      targetId !== undefined &&
      targetId !== null &&
      parsed.targetId !== targetId
    ) {
      return null;
    }
    const expectedToken = options?.token?.trim() || null;
    if (options?.requireTokenMatch) {
      if (!expectedToken || !parsed.token || parsed.token !== expectedToken) {
        return null;
      }
    } else if (expectedToken !== null && parsed.token !== expectedToken) {
      return null;
    }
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
      token:
        typeof parsed.token === "string" && parsed.token.trim()
          ? parsed.token.trim()
          : undefined,
      createdAt: parsed.createdAt ?? Date.now(),
    };
  } catch {
    return null;
  }
}

export function clearQueryWorkbenchHandoff(expectedToken?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (expectedToken) {
      const raw = window.sessionStorage.getItem(QUERY_HANDOFF_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<QueryWorkbenchHandoff>;
      if (parsed.token && parsed.token !== expectedToken) {
        return;
      }
    }
    window.sessionStorage.removeItem(QUERY_HANDOFF_STORAGE_KEY);
  } catch {
    // Ignore sessionStorage access errors.
  }
}

export function consumeQueryWorkbenchHandoff(
  targetId?: number | null,
  token?: string | null,
): QueryWorkbenchHandoff | null {
  const handoff = peekQueryWorkbenchHandoff({
    targetId,
    token,
    requireTokenMatch: token !== undefined,
  });
  if (!handoff) return null;
  clearQueryWorkbenchHandoff(handoff.token);
  return handoff;
}
