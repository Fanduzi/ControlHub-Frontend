import type {
  QuerySavedStatementParameterDefinition,
  QuerySavedStatementRecord,
} from "@/types/query-saved-statement";

import {
  buildContextResetPatch,
  createHistoryState,
  defaultStatementForEngine,
  invalidateExplainState,
} from "./state";
import type { SessionRuntime, Worksheet } from "./types";

export function editWorksheetStatement(rt: SessionRuntime, statement: string): void {
  editWorksheetStatementById(rt, rt.getActive().id, statement);
}

export function editWorksheetStatementById(
  rt: SessionRuntime,
  worksheetId: string,
  statement: string,
): void {
  const worksheet = rt.getWorksheet(worksheetId);
  if (!worksheet || statement === worksheet.statement) return;

  const exitingTemplate =
    worksheet.templateStatementId !== null || worksheet.parameters.length > 0;
  const dropInFlight = worksheet.isExecuting;
  if (dropInFlight) rt.abortInflight(worksheet.id);
  const invalidateDerived =
    exitingTemplate ||
    dropInFlight ||
    worksheet.previewProvenance !== null ||
    worksheet.relatedRecords.status !== "idle" ||
    worksheet.explain.status !== "idle" ||
    worksheet.formatError !== null;
  if (invalidateDerived && !dropInFlight) rt.abortNavAttempt(worksheet.id);

  rt.patch(worksheet.id, {
    statement,
    isDirty: true,
    formatError: null,
    ...(worksheet.resultGeneration
      ? { resultPagination: null, resultGeneration: undefined, currentPage: 1 }
      : {}),
    ...(exitingTemplate
      ? {
          parameters: [],
          parameterValues: {},
          templateStatementId: null,
          templateFieldErrors: {},
          result: null,
          executedClickHouseGeneration: undefined,
          error: null,
          errorScope: null,
        }
      : {}),
    ...(dropInFlight || exitingTemplate
      ? {
          requestId: rt.createId(),
          isExecuting: false,
        }
      : {}),
    ...(invalidateDerived
      ? {
          previewProvenance: null,
          relatedRecords: {
            status: "idle" as const,
            generation: worksheet.relatedRecords.generation + 1,
          },
          explain: invalidateExplainState(worksheet.explain),
        }
      : {}),
  });
}

export function replaceWorksheetStatement(
  rt: SessionRuntime,
  statement: string,
  parameters: readonly QuerySavedStatementParameterDefinition[] = [],
  formatError: string | null = null,
): void {
  const worksheet = rt.getActive();
  rt.abortNavAttempt(worksheet.id);
  rt.patch(worksheet.id, {
    statement,
    executedStatement: null,
    parameters: [...parameters],
    parameterValues: {},
    templateStatementId: null,
    templateFieldErrors: {},
    formatError,
    result: null,
    executedClickHouseGeneration: undefined,
    error: null,
    errorScope: null,
    isDirty: true,
    isExecuting: false,
    requestId: rt.createId(),
    previewProvenance: null,
    relatedRecords: {
      status: "idle",
      generation: worksheet.relatedRecords.generation + 1,
    },
    explain: invalidateExplainState(worksheet.explain),
    currentPage: 1,
    resultPagination: null,
  });
}

export function loadWorksheetSavedStatement(
  rt: SessionRuntime,
  item: QuerySavedStatementRecord,
): void {
  const worksheet = rt.getActive();
  // PostgreSQL-bound statements carry their authorized (database, schema)
  // scope; adopt it first so execution posts under the same connection pin.
  // The scope is revalidated against the live connection list by the shell.
  if (item.database && item.database !== worksheet.activeDatabase) {
    selectWorksheetConnection(rt, worksheet.id, item.database);
    if (item.schema) selectWorksheetSchema(rt, worksheet.id, item.schema);
  } else if (item.schema && item.schema !== worksheet.activeSchema) {
    selectWorksheetSchema(rt, worksheet.id, item.schema);
  }
  replaceWorksheetStatement(rt, item.statement, item.parameters);
  if (item.parameters.length > 0) {
    rt.patch(worksheet.id, { templateStatementId: item.id });
  }
}

export function setWorksheetParameterValue(
  rt: SessionRuntime,
  name: string,
  value: string,
): void {
  const ws = rt.getActive();
  const templateFieldErrors = { ...ws.templateFieldErrors };
  delete templateFieldErrors[name];
  if (ws.templateStatementId === null) {
    rt.patch(ws.id, {
      parameterValues: { ...ws.parameterValues, [name]: value },
      templateFieldErrors,
    });
    return;
  }
  const clickHouse = rt.engineFor(ws.targetResourceId) === "clickhouse";
  if (clickHouse) rt.abortInflight(ws.id);
  rt.patch(ws.id, {
    ...(clickHouse
      ? {
          result: null,
          resultPagination: null,
          currentPage: 1,
          resultGeneration: undefined,
          executedClickHouseGeneration: undefined,
        }
      : {}),
    parameterValues: { ...ws.parameterValues, [name]: value },
    templateFieldErrors,
    requestId: rt.createId(),
    isExecuting: false,
    error: null,
    errorScope: null,
  });
}

export function retargetWorksheet(
  rt: SessionRuntime,
  worksheetId: string,
  newTargetId: number,
): void {
  const worksheet = rt.getWorksheet(worksheetId);
  if (!worksheet) return;
  rt.abortInflight(worksheetId);
  const currentDefault = defaultStatementForEngine(rt.engineFor(worksheet.targetResourceId));
  rt.patch(worksheetId, {
    ...buildContextResetPatch(worksheet, rt.createId()),
    targetResourceId: newTargetId,
    ...(worksheet.statement === currentDefault
      ? { statement: defaultStatementForEngine(rt.engineFor(newTargetId)) }
      : {}),
    activeDatabase: null,
    activeSchema: null,
    formatError: null,
    history: createHistoryState(newTargetId),
    isDirty: false,
  });
}

export function setWorksheetActiveDatabase(
  rt: SessionRuntime,
  database: string | null,
): void {
  const worksheet = rt.getActive();
  if (worksheet.activeDatabase === database) return;
  // No explain AbortController: a bumped requestGeneration drops a late plan,
  // the same invalidation selectConnection applies on a scope change.
  rt.patch(worksheet.id, {
    activeDatabase: database,
    explain: invalidateExplainState(worksheet.explain),
  });
}

/**
 * Select a PostgreSQL composite connection (targetId, database). This is an
 * execution-context change: it aborts any in-flight request, clears the
 * schema pin, results, navigation provenance, completion plan, and template
 * binding (saved statements are bound to a specific database), and re-binds
 * history to the new connection scope. The draft statement text is kept.
 */
export function selectWorksheetConnection(
  rt: SessionRuntime,
  worksheetId: string,
  database: string,
): void {
  const worksheet = rt.getWorksheet(worksheetId);
  if (!worksheet) return;
  rt.abortInflight(worksheetId);
  rt.patch(worksheetId, {
    ...buildContextResetPatch(worksheet, rt.createId()),
    activeDatabase: database,
    activeSchema: null,
    history: createHistoryState(worksheet.targetResourceId, database),
  });
}

/**
 * Pin a PostgreSQL namespace for the selected connection. Clears context-
 * derived state (results, provenance, navigation, completion, template
 * binding) without touching history scope or the draft statement.
 */
export function selectWorksheetSchema(
  rt: SessionRuntime,
  worksheetId: string,
  schema: string | null,
): void {
  const worksheet = rt.getWorksheet(worksheetId);
  if (!worksheet || worksheet.activeSchema === schema) return;
  rt.abortInflight(worksheetId);
  rt.patch(worksheetId, {
    ...buildContextResetPatch(worksheet, rt.createId()),
    activeSchema: schema,
  });
}

function clearWorksheetConnection(rt: SessionRuntime, worksheet: Worksheet): void {
  rt.abortInflight(worksheet.id);
  rt.patch(worksheet.id, {
    ...buildContextResetPatch(worksheet, rt.createId()),
    activeDatabase: null,
    activeSchema: null,
    history: createHistoryState(worksheet.targetResourceId),
  });
}

/**
 * Revalidate a persisted/restored PostgreSQL context against the live
 * connection enumeration. When the bound database is no longer visible the
 * worksheet stops: connection and schema are cleared and all context-derived
 * state is dropped — never silently falls back to another connection. When
 * the connection is still valid but history was restored unscoped (engine
 * unknown at hydrate time), re-bind history to the validated connection.
 */
export function reconcileWorksheetConnection(
  rt: SessionRuntime,
  worksheetId: string,
  databases: readonly string[],
): void {
  const worksheet = rt.getWorksheet(worksheetId);
  if (!worksheet || worksheet.activeDatabase === null) return;
  if (!databases.includes(worksheet.activeDatabase)) {
    clearWorksheetConnection(rt, worksheet);
    return;
  }
  // A worksheet restored before the engine map was populated may still carry
  // an unscoped history binding; pin it to the validated connection now.
  if (worksheet.history.boundDatabase !== worksheet.activeDatabase) {
    rt.patch(worksheetId, {
      history: createHistoryState(worksheet.targetResourceId, worksheet.activeDatabase),
    });
  }
}

export function applyWorksheetFormat(
  rt: SessionRuntime,
  formatted: string,
  error: string | null,
): void {
  const worksheet = rt.getActive();
  if (error) {
    rt.patch(worksheet.id, { formatError: error });
    return;
  }
  const statementChanged = formatted !== worksheet.statement;
  if (statementChanged) rt.abortNavAttempt(worksheet.id);
  rt.patch(worksheet.id, {
    statement: formatted,
    formatError: null,
    isDirty: true,
    ...(statementChanged
      ? {
          previewProvenance: null,
          relatedRecords: {
            status: "idle" as const,
            generation: worksheet.relatedRecords.generation + 1,
          },
          explain: invalidateExplainState(worksheet.explain),
          currentPage: 1,
          resultPagination: null,
          parameters: [],
          parameterValues: {},
          templateStatementId: null,
          templateFieldErrors: {},
        }
      : {}),
  });
}
