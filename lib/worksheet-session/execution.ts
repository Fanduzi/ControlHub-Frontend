import { QUERY_RESULT_PAGE_SIZES } from "@/lib/query-editor-preferences";
import { isAbortError, QueryExecuteError } from "@/services/query-executions";
import type { QueryExecuteResponse } from "@/types/query-execution";

import { buildTemplateValues, invalidateExplainState } from "./state";
import type { SessionRuntime, Worksheet } from "./types";

export async function executeWorksheetPage(
  rt: SessionRuntime,
  worksheet: Worksheet,
  targetId: number,
  page: number,
  pageSize: number,
  maxRows: number,
  signal: AbortSignal,
  clientExecutionId: string | undefined,
  clickHouseGeneration: string | undefined,
  includePagination: boolean,
  statement: string,
  mongoSnapshot?: string,
): Promise<QueryExecuteResponse | null> {
  const engine = rt.engineFor(targetId);
  const pg = engine === "postgresql";
  const database = pg ? (worksheet.activeDatabase ?? undefined) : undefined;
  const schema = pg ? (worksheet.activeSchema ?? undefined) : undefined;
  if (worksheet.templateStatementId !== null) {
    const values = buildTemplateValues(worksheet, engine === "clickhouse");
    if (!values) return null;
    return rt.ports.executeTemplate(
      targetId,
      worksheet.templateStatementId,
      {
        values,
        ...(clickHouseGeneration ? { clickHouseGeneration } : {}),
        ...(clientExecutionId !== undefined ? { clientExecutionId } : {}),
        maxRows,
        pagination: { page, pageSize },
      },
      { ...(database !== undefined ? { database } : {}), signal },
    );
  }
  return rt.ports.execute(
    targetId,
    {
      statement,
      ...(clickHouseGeneration ? { clickHouseGeneration } : {}),
      ...(includePagination ? { pagination: { page, pageSize } } : {}),
      ...(mongoSnapshot ? { mongoSnapshot } : {}),
      ...(database !== undefined ? { database } : {}),
      ...(schema !== undefined ? { schema } : {}),
      ...(clientExecutionId !== undefined ? { clientExecutionId } : {}),
      ...(engine === "redis" ? {} : { maxRows }),
    },
    { signal },
  );
}

export async function applyWorksheetPage(
  rt: SessionRuntime,
  worksheetId: string,
  requestId: string,
  targetId: number,
  page: number,
  pageSize: number,
  maxRows: number,
  templateStatementId: number | null,
  pageGeneration?: string,
  statementOverride?: string,
  startMongoSnapshot = false,
): Promise<void> {
  const worksheet = rt.getWorksheet(worksheetId);
  if (!worksheet || worksheet.requestId !== requestId) return;
  const attemptDatabase = worksheet.activeDatabase;
  const attemptSchema = worksheet.activeSchema;
  // Paging re-sends the statement bound to the delivered result, not the
  // live draft — edits or a cancelled later Run never change paged requests.
  const statement = statementOverride ?? worksheet.executedStatement ?? worksheet.statement;
  const pg = rt.isPostgres(targetId);
  const effectiveAttemptSchema =
    attemptSchema ?? (pg ? rt.defaultSchemaFor(targetId, attemptDatabase) : null);
  const errorScope = { database: attemptDatabase, schema: effectiveAttemptSchema };
  const clientExecutionId = pg ? rt.createId() : undefined;
  const controller = new AbortController();
  rt.inflight.set(worksheetId, {
    worksheetId,
    requestId,
    key: clientExecutionId ?? null,
    targetId,
    database: pg ? attemptDatabase : null,
    controller,
  });
  try {
    const engine = rt.engineFor(targetId);
    const mongoSnapshot = engine === "mongodb" ? worksheet.result?.mongoSnapshot : undefined;
    const generation =
      pageGeneration ?? (engine === "clickhouse" ? rt.generationFor(targetId) : undefined);
    const paged =
      engine === "mongodb"
        ? startMongoSnapshot || Boolean(mongoSnapshot)
        : engine !== "redis" &&
          (!generation || pageGeneration !== undefined || rt.clickHousePagingFor(targetId));
    const response = await executeWorksheetPage(
      rt,
      worksheet,
      targetId,
      page,
      pageSize,
      maxRows,
      controller.signal,
      clientExecutionId,
      generation,
      paged,
      statement,
      worksheet.resultPagination?.pageSize === pageSize ? mongoSnapshot : undefined,
    );
    if (!response) return;
    // Fail closed on a context echo that mismatches the request binding —
    // rows from another database/schema are never rendered. PostgreSQL
    // executions always echo context; its absence is itself a mismatch.
    if (
      pg &&
      (!response.context ||
        response.context.database !== (attemptDatabase ?? "") ||
        (attemptSchema !== null && response.context.schema !== attemptSchema))
    ) {
      rt.guardedPatch(worksheetId, requestId, {
        result: null,
        executedClickHouseGeneration: undefined,
        error: new QueryExecuteError(
          0,
          "internal_error",
          "Execution context echo did not match the requested database/schema",
        ),
        errorScope,
      });
      return;
    }
    rt.guardedPatch(worksheetId, requestId, {
      result: response,
      currentPage: response.pagination?.page ?? page,
      resultPagination: response.pagination ?? null,
      resultGeneration: response.pagination ? generation : undefined,
      executedClickHouseGeneration: engine === "clickhouse" ? generation : undefined,
      // The statement bound to a delivered result — only now does it become
      // what paging re-sends. Template runs leave no ad-hoc statement.
      executedStatement: templateStatementId === null ? statement : null,
    });
  } catch (caught) {
    if (isAbortError(caught) || controller.signal.aborted) {
      // User/context-switch abort: cancellation state already tracks the
      // outcome via the bounded probe; do not synthesize an error row.
      return;
    }
    const templateError = caught instanceof QueryExecuteError ? caught : null;
    if (
      templateError?.code === "execution_already_exists" &&
      clientExecutionId !== undefined
    ) {
      // The backend already holds this exact keyed request: convert the
      // rejection into a keyed state read under the pinned identity —
      // never a re-POST, never a fresh key. A client_execution_id_conflict
      // instead falls through to the explicit error below.
      rt.guardedPatch(worksheetId, requestId, {
        isExecuting: false,
        cancellation: {
          phase: "requested",
          key: clientExecutionId,
          database: attemptDatabase,
          reason: "duplicate_submission",
        },
      });
      void rt.probeExecutionState(
        worksheetId,
        requestId,
        targetId,
        attemptDatabase,
        clientExecutionId,
      );
      return;
    }
    rt.guardedPatch(worksheetId, requestId, {
      result: null,
      resultPagination: null,
      executedClickHouseGeneration: undefined,
      error: templateError,
      errorScope: templateError ? errorScope : null,
      ...(templateStatementId !== null ? { templateFieldErrors: templateError?.details ?? {} } : {}),
    });
  } finally {
    if (rt.inflight.get(worksheetId)?.requestId === requestId) {
      rt.inflight.delete(worksheetId);
    }
    rt.guardedPatch(worksheetId, requestId, { isExecuting: false });
  }
}

export async function runActiveWorksheet(
  rt: SessionRuntime,
  scopedStatement?: string,
  mongoPaging = false,
): Promise<void> {
  const worksheet = rt.getActive();
  if (worksheet.isExecuting || worksheet.statement.trim() === "") return;
  const engine = rt.engineFor(worksheet.targetResourceId);
  if (
    worksheet.templateStatementId !== null &&
    !buildTemplateValues(worksheet, engine === "clickhouse")
  ) {
    return;
  }
  // PostgreSQL requires a selected composite connection; refuse to send a
  // contextless request (the UI gates the same condition on the Run button).
  if (rt.isPostgres(worksheet.targetResourceId) && !worksheet.activeDatabase) return;

  // The shell resolves the editor run scope (selection or cursor statement)
  // and passes it in; template/parameterized runs and callers without an
  // editor fall back to the draft, matching the previous behavior exactly.
  const executedStatement =
    worksheet.templateStatementId !== null
      ? worksheet.statement
      : (scopedStatement ?? worksheet.statement);
  if (executedStatement.trim() === "") return;
  const requestId = rt.createId();
  const provenance = worksheet.previewProvenance;
  const statementChanged = provenance !== null && executedStatement !== provenance.statement;
  // A new execution is a context change for the related-records panel: an
  // in-flight navigation is superseded, so its request is released too.
  rt.abortNavAttempt(worksheet.id);
  rt.patch(worksheet.id, {
    isExecuting: true,
    error: null,
    errorScope: null,
    cancellation: { phase: "idle" },
    templateFieldErrors: {},
    requestId,
    isDirty: false,
    relatedRecords: {
      status: "idle",
      generation: worksheet.relatedRecords.generation + 1,
    },
    explain: invalidateExplainState(worksheet.explain),
    ...(statementChanged ? { previewProvenance: null } : {}),
    ...(engine === "redis" || engine === "mongodb"
      ? { result: null, resultPagination: null }
      : {}),
  });
  await applyWorksheetPage(
    rt,
    worksheet.id,
    requestId,
    worksheet.targetResourceId,
    1,
    worksheet.pageSize,
    worksheet.maxRows,
    worksheet.templateStatementId,
    undefined,
    executedStatement,
    mongoPaging,
  );
}

export async function nextWorksheetPage(rt: SessionRuntime): Promise<void> {
  const worksheet = rt.getActive();
  const pagination = worksheet.resultPagination;
  if (!worksheet.result || !pagination?.hasNextPage || worksheet.isExecuting) return;
  const requestId = rt.createId();
  rt.patch(worksheet.id, {
    isExecuting: true,
    error: null,
    errorScope: null,
    cancellation: { phase: "idle" },
    templateFieldErrors: {},
    requestId,
  });
  await applyWorksheetPage(
    rt,
    worksheet.id,
    requestId,
    worksheet.targetResourceId,
    worksheet.currentPage + 1,
    worksheet.pageSize,
    worksheet.maxRows,
    worksheet.templateStatementId,
    worksheet.resultGeneration,
  );
}

export async function previousWorksheetPage(rt: SessionRuntime): Promise<void> {
  const worksheet = rt.getActive();
  const pagination = worksheet.resultPagination;
  if (
    !pagination ||
    worksheet.currentPage <= 1 ||
    !pagination.hasPreviousPage ||
    worksheet.isExecuting
  ) {
    return;
  }
  const requestId = rt.createId();
  rt.patch(worksheet.id, {
    isExecuting: true,
    error: null,
    errorScope: null,
    cancellation: { phase: "idle" },
    templateFieldErrors: {},
    requestId,
  });
  await applyWorksheetPage(
    rt,
    worksheet.id,
    requestId,
    worksheet.targetResourceId,
    worksheet.currentPage - 1,
    worksheet.pageSize,
    worksheet.maxRows,
    worksheet.templateStatementId,
    worksheet.resultGeneration,
  );
}

export async function changeWorksheetPageSize(
  rt: SessionRuntime,
  pageSize: number,
): Promise<void> {
  const worksheet = rt.getActive();
  if (worksheet.isExecuting) return;
  if (!(QUERY_RESULT_PAGE_SIZES as readonly number[]).includes(pageSize)) return;
  const requestId = rt.createId();
  rt.patch(worksheet.id, {
    isExecuting: true,
    error: null,
    errorScope: null,
    cancellation: { phase: "idle" },
    templateFieldErrors: {},
    requestId,
    currentPage: 1,
    pageSize,
    resultPagination: null,
  });
  await applyWorksheetPage(
    rt,
    worksheet.id,
    requestId,
    worksheet.targetResourceId,
    1,
    pageSize,
    worksheet.maxRows,
    worksheet.templateStatementId,
    worksheet.resultGeneration,
  );
}

export async function explainActiveWorksheet(
  rt: SessionRuntime,
  scopedStatement?: string,
): Promise<void> {
  const worksheet = rt.getActive();
  // Same scope resolution as Run: the plan explains what would execute.
  const statement = (scopedStatement ?? worksheet.statement).trim();
  if (
    worksheet.templateStatementId !== null ||
    statement === "" ||
    worksheet.isExecuting ||
    worksheet.explain.status === "loading"
  ) {
    return;
  }
  const requestGeneration = worksheet.explain.requestGeneration + 1;
  const requestId = rt.createId();
  const targetId = worksheet.targetResourceId;
  rt.patch(worksheet.id, {
    requestId,
    isExecuting: false,
    explain: {
      status: "loading",
      requestGeneration,
      statementIdentity: statement,
      targetId,
      response: null,
      errorCode: null,
    },
  });
  try {
    const generation =
      rt.engineFor(targetId) === "clickhouse" ? rt.generationFor(targetId) : undefined;
    const response = await rt.ports.explain(targetId, {
      statement,
      ...(generation ? { clickHouseGeneration: generation, maxRows: worksheet.maxRows } : {}),
      ...(generation && rt.clickHousePagingFor(targetId)
        ? { pagination: { page: 1, pageSize: worksheet.pageSize } }
        : {}),
      ...(!generation && worksheet.activeDatabase !== null
        ? { database: worksheet.activeDatabase }
        : {}),
      ...(!generation && worksheet.activeSchema !== null ? { schema: worksheet.activeSchema } : {}),
    });
    const current = rt.getWorksheet(worksheet.id);
    if (
      !current ||
      current.explain.requestGeneration !== requestGeneration ||
      current.targetResourceId !== targetId ||
      current.explain.statementIdentity !== statement
    ) {
      return;
    }
    rt.patch(worksheet.id, {
      explain: {
        status: "ready",
        requestGeneration,
        statementIdentity: statement,
        targetId,
        response,
        errorCode: null,
      },
    });
  } catch (caught) {
    const code = caught instanceof QueryExecuteError ? caught.code : ("internal_error" as const);
    const current = rt.getWorksheet(worksheet.id);
    if (
      !current ||
      current.explain.requestGeneration !== requestGeneration ||
      current.targetResourceId !== targetId ||
      current.explain.statementIdentity !== statement
    ) {
      return;
    }
    rt.patch(worksheet.id, {
      explain: {
        status: "error",
        requestGeneration,
        statementIdentity: statement,
        targetId,
        response: null,
        errorCode: code,
      },
    });
  }
}
