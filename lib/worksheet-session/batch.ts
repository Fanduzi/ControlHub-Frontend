import type { EditorState } from "@codemirror/state";
import { normalizeExecuteResponse } from "@/lib/query-result-envelope";
import { selectedSqlBatchStatements } from "@/lib/sql-run-scope";
import { QueryExecuteError } from "@/services/query-executions";
import type { QueryExecuteResponse } from "@/types/query-execution";

import { executeWorksheetPage } from "./execution";
import { invalidateExplainState } from "./state";
import type {
  ActiveBatch,
  InflightAttempt,
  SessionRuntime,
  WorksheetBatchResult,
} from "./types";

export async function runSelectedWorksheetSqlBatch(
  rt: SessionRuntime,
  editor: EditorState,
): Promise<boolean> {
  const worksheet = rt.getActive();
  const engine = rt.engineFor(worksheet.targetResourceId);
  const pg = engine === "postgresql";
  const ch = engine === "clickhouse";
  if (
    worksheet.isExecuting ||
    worksheet.templateStatementId !== null ||
    worksheet.parameters.length > 0 ||
    worksheet.previewProvenance !== null ||
    (engine !== "mysql" && engine !== "tidb" && !pg && !ch) ||
    (pg && !worksheet.activeDatabase) ||
    editor.doc.toString() !== worksheet.statement
  ) {
    return false;
  }
  const generation = ch ? rt.generationFor(worksheet.targetResourceId) : undefined;
  if (ch && !generation) return false;
  const statements = selectedSqlBatchStatements(editor, engine === "tidb" ? "mysql" : engine);
  if (!statements) return false;

  const id = rt.createId();
  const controller = new AbortController();
  const batch: ActiveBatch = {
    worksheetId: worksheet.id,
    controller,
    state: {
      id,
      phase: "running",
      total: statements.length,
      results: [],
    },
  };
  rt.abortInflight(worksheet.id);
  rt.setBatch(batch);
  rt.patch(worksheet.id, {
    requestId: id,
    isExecuting: true,
    isDirty: false,
    result: null,
    resultPagination: null,
    resultGeneration: undefined,
    executedClickHouseGeneration: undefined,
    currentPage: 1,
    executedStatement: null,
    error: null,
    errorScope: null,
    cancellation: { phase: "idle" },
    explain: invalidateExplainState(worksheet.explain),
    relatedRecords: { status: "idle", generation: worksheet.relatedRecords.generation + 1 },
  });
  let terminal: Pick<WorksheetBatchResult, "phase" | "errorCode"> = { phase: "complete" };
  let boundWorksheet = worksheet;
  const stillApproved = () => !ch || rt.generationFor(worksheet.targetResourceId) === generation;
  const includePagination = !ch || rt.clickHousePagingFor(worksheet.targetResourceId);
  try {
    for (const statement of statements) {
      if (rt.getBatch() !== batch || controller.signal.aborted) break;
      if (!stillApproved()) {
        terminal = { phase: "failed", errorCode: "query_not_allowed" };
        break;
      }
      const clientExecutionId = pg || engine === "tidb" ? rt.createId() : undefined;
      const attempt: InflightAttempt = {
        worksheetId: worksheet.id,
        requestId: id,
        targetId: worksheet.targetResourceId,
        key: clientExecutionId ?? null,
        database: pg ? worksheet.activeDatabase : null,
        controller,
      };
      rt.inflight.set(worksheet.id, attempt);
      let response: QueryExecuteResponse | null;
      try {
        response = await executeWorksheetPage(
          rt,
          boundWorksheet,
          worksheet.targetResourceId,
          1,
          worksheet.pageSize,
          worksheet.maxRows,
          controller.signal,
          clientExecutionId,
          generation,
          includePagination,
          statement,
        );
      } finally {
        if (rt.inflight.get(worksheet.id) === attempt) rt.inflight.delete(worksheet.id);
      }
      if (rt.getBatch() !== batch || controller.signal.aborted) break;
      if (!stillApproved()) {
        terminal = { phase: "failed", errorCode: "query_not_allowed" };
        break;
      }
      const normalized = response && normalizeExecuteResponse(response);
      const context = response?.context;
      if (
        !response ||
        response.status !== "success" ||
        response.targetResourceId !== worksheet.targetResourceId ||
        response.engine !== engine ||
        !normalized ||
        !normalized.ok ||
        (pg &&
          (!context ||
            context.database !== worksheet.activeDatabase ||
            !context.schema ||
            (boundWorksheet.activeSchema !== null &&
              context.schema !== boundWorksheet.activeSchema)))
      ) {
        terminal = { phase: "failed", errorCode: "internal_error" };
        break;
      }
      // Keep the same namespace if the first statement resolved a default.
      if (pg && boundWorksheet.activeSchema === null && context) {
        boundWorksheet = { ...boundWorksheet, activeSchema: context.schema };
      }
      batch.state = { ...batch.state, results: [...batch.state.results, normalized.response] };
      rt.notify();
    }
  } catch (error) {
    terminal = {
      phase: "failed",
      errorCode: error instanceof QueryExecuteError ? error.code : "internal_error",
    };
  } finally {
    if (rt.getBatch() === batch) {
      batch.state = {
        ...batch.state,
        ...(controller.signal.aborted ? ({ phase: "cancelled" } as const) : terminal),
      };
      rt.patch(worksheet.id, { isExecuting: false });
    }
  }
  return true;
}
