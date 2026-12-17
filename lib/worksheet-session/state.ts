import { DEFAULT_QUERY_MAX_ROWS } from "@/lib/query-editor-preferences";
import {
  executeQueryTarget,
  explainQueryTarget,
  listQueryExecutions,
  navigateRelatedRecords,
} from "@/services/query-executions";
import { executeSavedStatementTemplate } from "@/services/query-saved-statements";
import type { QuerySavedStatementParameterValue } from "@/types/query-saved-statement";
import type { QueryWorkspaceWorksheet } from "@/types/query-workspace";

import {
  DEFAULT_STATEMENT,
  INITIAL_WORKSHEET_ID,
  type ExplainState,
  type HistoryState,
  type Worksheet,
  type WorksheetSessionPorts,
} from "./types";

export const defaultPorts: WorksheetSessionPorts = {
  execute: executeQueryTarget,
  executeTemplate: executeSavedStatementTemplate,
  explain: explainQueryTarget,
  navigateRelated: navigateRelatedRecords,
  listExecutions: listQueryExecutions,
};

export function createHistoryState(
  targetId: number,
  boundDatabase: string | null = null,
): HistoryState {
  return {
    replaceStatus: "idle",
    items: [],
    appendStatus: "idle",
    nextCursor: null,
    filters: {},
    pendingFilters: {},
    selectedRecordId: null,
    boundTargetId: targetId,
    boundDatabase,
    generation: 0,
  };
}

export function createExplainState(): ExplainState {
  return {
    status: "idle",
    requestGeneration: 0,
    statementIdentity: null,
    targetId: null,
    response: null,
    errorCode: null,
  };
}

export function invalidateExplainState(explain: ExplainState): ExplainState {
  return {
    status: "idle",
    requestGeneration: explain.requestGeneration + 1,
    statementIdentity: null,
    targetId: null,
    response: null,
    errorCode: null,
  };
}

const GENERATED_NAME_SENTINEL_A = 111111;
const GENERATED_NAME_SENTINEL_B = 222222;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildLocalizedNameMatcher(
  worksheetName?: (index: number) => string,
): RegExp | null {
  if (!worksheetName) return null;
  const sampleA = worksheetName(GENERATED_NAME_SENTINEL_A).trim();
  const sampleB = worksheetName(GENERATED_NAME_SENTINEL_B).trim();
  const markerA = String(GENERATED_NAME_SENTINEL_A);
  const markerB = String(GENERATED_NAME_SENTINEL_B);
  const indexA = sampleA.indexOf(markerA);
  const indexB = sampleB.indexOf(markerB);
  if (indexA === -1 || indexA !== indexB) return null;
  const prefix = sampleA.slice(0, indexA);
  const suffix = sampleA.slice(indexA + markerA.length);
  if (sampleB.slice(0, indexB) !== prefix || sampleB.slice(indexB + markerB.length) !== suffix) {
    return null;
  }
  const normalizedPrefix = prefix.trimEnd();
  const normalizedSuffix = suffix.trimStart();
  const spaceBefore = prefix.length > normalizedPrefix.length ? "\\s*" : "";
  const spaceAfter = suffix.length > normalizedSuffix.length ? "\\s*" : "";
  return new RegExp(
    `^${escapeRegExp(normalizedPrefix)}${spaceBefore}(\\d+)${spaceAfter}${escapeRegExp(normalizedSuffix)}$`,
    "i",
  );
}

export function maxGeneratedNameSuffix(
  items: readonly { id: string; name: string }[],
  worksheetName?: (index: number) => string,
): number {
  const customMatcher = buildLocalizedNameMatcher(worksheetName);
  let max = 0;
  for (const item of items) {
    for (const candidate of [item.name, item.id]) {
      const trimmed = candidate.trim();
      const match =
        /^(?:Worksheet|工作表)\s*(\d+)$/i.exec(trimmed) ??
        customMatcher?.exec(trimmed) ??
        /^worksheet-(\d+)(?:-|$)/i.exec(trimmed);
      if (match) {
        const suffix = Number(match[1]);
        if (Number.isSafeInteger(suffix) && suffix > 0) {
          max = Math.max(max, suffix);
        }
      }
    }
  }
  return max;
}

export function createWorksheetRecord(
  id: string,
  name: string,
  targetResourceId: number,
  requestId: string,
  maxRows: number,
  pageSize: number,
  statement = DEFAULT_STATEMENT,
): Worksheet {
  return {
    id,
    name,
    targetResourceId,
    statement,
    executedStatement: null,
    parameters: [],
    parameterValues: {},
    templateStatementId: null,
    templateFieldErrors: {},
    maxRows,
    isExecuting: false,
    result: null,
    error: null,
    errorScope: null,
    formatError: null,
    history: createHistoryState(targetResourceId),
    requestId,
    activeDatabase: null,
    activeSchema: null,
    cancellation: { phase: "idle" },
    isDirty: false,
    previewProvenance: null,
    relatedRecords: { status: "idle", generation: 0 },
    explain: createExplainState(),
    currentPage: 1,
    pageSize,
    resultPagination: null,
    executedClickHouseGeneration: undefined,
  };
}

export function defaultStatementForEngine(engine: string | undefined): string {
  return engine === "redis" || engine === "mongodb" ? "" : DEFAULT_STATEMENT;
}

export function toPersistedWorksheet(worksheet: Worksheet): QueryWorkspaceWorksheet {
  const { id, name, targetResourceId, statement, activeDatabase, activeSchema } = worksheet;
  return { id, name, targetResourceId, statement, activeDatabase, activeSchema };
}

export function hydrateWorksheets(options: {
  readonly items: readonly QueryWorkspaceWorksheet[];
  readonly fallbackTargetId: number;
  readonly preferFallbackTarget: boolean;
  readonly maxRows: number;
  readonly pageSize: number;
  readonly worksheetName: (index: number) => string;
  readonly defaultStatementFor: (targetId: number) => string;
  readonly isPostgres: (targetId: number) => boolean;
}): {
  readonly worksheets: Worksheet[];
  readonly activeWorksheetId: string;
  readonly nextIndex: number;
} {
  const {
    items,
    fallbackTargetId,
    preferFallbackTarget,
    maxRows,
    pageSize,
    worksheetName,
    defaultStatementFor,
    isPostgres,
  } = options;
  if (items.length === 0) {
    return {
      worksheets: [
        createWorksheetRecord(
          INITIAL_WORKSHEET_ID,
          worksheetName(1),
          fallbackTargetId,
          "req-initial",
          maxRows,
          pageSize,
          defaultStatementFor(fallbackTargetId),
        ),
      ],
      activeWorksheetId: INITIAL_WORKSHEET_ID,
      nextIndex: 1,
    };
  }
  const worksheets = items.map((item) => ({
    ...createWorksheetRecord(
      item.id,
      item.name,
      item.targetResourceId,
      `req-${item.id}`,
      maxRows,
      pageSize,
    ),
    // Restored PostgreSQL worksheets keep history scoped to their persisted
    // connection; reconcileConnection re-binds when the engine map was not
    // populated yet at hydrate time.
    ...(isPostgres(item.targetResourceId) && item.activeDatabase !== null
      ? { history: createHistoryState(item.targetResourceId, item.activeDatabase) }
      : {}),
    statement: item.statement,
    activeDatabase: item.activeDatabase,
    activeSchema: item.activeSchema ?? null,
  }));
  // An explicit pinned target (deep link) wins over restore order: activate
  // the first worksheet bound to it instead of blindly taking items[0].
  const activeWorksheetId = (
    preferFallbackTarget
      ? (worksheets.find((ws) => ws.targetResourceId === fallbackTargetId) ?? worksheets[0]!)
      : worksheets[0]!
  ).id;
  return {
    worksheets,
    activeWorksheetId,
    nextIndex: Math.max(worksheets.length, maxGeneratedNameSuffix(items, worksheetName)),
  };
}

export function toRFC3339From(dateStr: string): string {
  return `${dateStr}T00:00:00Z`;
}

export function toRFC3339To(dateStr: string): string {
  const date = new Date(`${dateStr}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function buildTemplateValues(
  worksheet: Worksheet,
  clickHouse = false,
): Readonly<Record<string, QuerySavedStatementParameterValue>> | null {
  const values: Record<string, QuerySavedStatementParameterValue> = {};
  for (const parameter of worksheet.parameters) {
    const raw = (worksheet.parameterValues[parameter.name] ?? "").trim();
    if (raw === "") {
      if (clickHouse) continue;
      return null;
    }
    switch (parameter.type) {
      case "integer": {
        const integer = Number(raw);
        // NaN serializes as null so the server returns the usual invalid-value error.
        values[parameter.name] =
          clickHouse && (!/^\d+$/.test(raw) || !Number.isSafeInteger(integer))
            ? NaN
            : integer;
        break;
      }
      case "boolean":
        values[parameter.name] = raw === "true";
        break;
      case "string":
        values[parameter.name] = clickHouse ? worksheet.parameterValues[parameter.name] : raw;
        break;
      case "decimal":
        values[parameter.name] = raw;
        break;
    }
  }
  return values;
}

/**
 * Fields every execution-context change resets: in-flight outputs, error
 * state, navigation provenance, template binding, and pagination. Callers
 * layer their scope-specific fields (connection/schema/history/target) on
 * top. The draft statement text is never touched here.
 */
export function buildContextResetPatch(
  worksheet: Worksheet,
  requestId: string,
): Partial<Worksheet> {
  return {
    cancellation: { phase: "idle" },
    executedStatement: null,
    result: null,
    error: null,
    errorScope: null,
    isExecuting: false,
    requestId,
    previewProvenance: null,
    relatedRecords: {
      status: "idle",
      generation: worksheet.relatedRecords.generation + 1,
    },
    explain: invalidateExplainState(worksheet.explain),
    currentPage: 1,
    resultPagination: null,
    executedClickHouseGeneration: undefined,
    parameters: [],
    parameterValues: {},
    templateStatementId: null,
    templateFieldErrors: {},
  };
}

export function buildPreviewStatement(input: {
  readonly isPostgres: boolean;
  readonly database: string;
  readonly schema?: string;
  readonly table: string;
}): string {
  return input.isPostgres
    ? `SELECT * FROM ${input.schema ? `"${input.schema.replace(/"/g, '""')}".` : ""}"${input.table.replace(/"/g, '""')}" LIMIT ${DEFAULT_QUERY_MAX_ROWS}`
    : `SELECT * FROM \`${input.database.replace(/`/g, "``")}\`.\`${input.table.replace(/`/g, "``")}\` LIMIT ${DEFAULT_QUERY_MAX_ROWS}`;
}

/** setTimeout that rejects when the owning signal aborts mid-wait. */
export function sleepOrAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abortError = () =>
      signal.reason instanceof Error
        ? signal.reason
        : new DOMException("The operation was aborted.", "AbortError");
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
