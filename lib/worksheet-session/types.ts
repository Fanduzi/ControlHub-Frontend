import type {
  executeQueryTarget,
  explainQueryTarget,
  listQueryExecutions,
  navigateRelatedRecords,
} from "@/services/query-executions";
import type { QueryExecuteError } from "@/services/query-executions";
import type { executeSavedStatementTemplate } from "@/services/query-saved-statements";
import type {
  ExecutionHistoryId,
  ExplainResponse,
  QueryExecutePaginationResponse,
  QueryExecuteResponse,
  QueryExecutionFilter,
  QueryExecutionRecord,
  QueryExecutionRemoteState,
  QueryExecutionStatus,
  RelatedRecordNavigationResponse,
} from "@/types/query-execution";
import type { ForeignKeyDetail } from "@/types/query-schema";
import type { QuerySavedStatementParameterDefinition } from "@/types/query-saved-statement";

export const DEFAULT_STATEMENT = "select 1";
export const INITIAL_WORKSHEET_ID = "worksheet-1";
export const MAX_WORKSHEETS = 32;

/**
 * Total wall-clock budget of one cancellation probe: backoff waits, the
 * in-flight GET and the finalization share this single deadline — a hanging
 * read consumes the window instead of holding a fresh per-poll budget.
 */
export const PROBE_TOTAL_BUDGET_MS = 11_000;
export const PROBE_BACKOFF_MS = [0, 400, 800, 1600, 3200, 5000] as const;

export type HistoryState = {
  replaceStatus: "idle" | "loading" | "ready" | "error";
  items: QueryExecutionRecord[];
  replaceError?: string;
  appendStatus: "idle" | "loading" | "error";
  appendError?: string;
  nextCursor: string | null;
  filters: QueryExecutionFilter;
  pendingFilters: QueryExecutionFilter;
  selectedRecordId: ExecutionHistoryId | null;
  boundTargetId: number;
  /** PostgreSQL connection scope; null keeps unscoped MySQL/TiDB history. */
  boundDatabase: string | null;
  generation: number;
};

/**
 * Post-cancel evidence about one keyed attempt, obtained by reading execution
 * history back with the attempt's `clientExecutionId`. `terminal` carries the
 * persisted status and remote-cancel evidence; `running` means a claim is
 * still occupied; `unknown` means no claim/record was observed inside the
 * bounded probe window. Never means "database stopped" by itself.
 */
export type CancellationOutcome =
  | {
      readonly kind: "terminal";
      readonly status: QueryExecutionStatus;
      readonly remoteState: QueryExecutionRemoteState | null;
    }
  | { readonly kind: "running" }
  | { readonly kind: "unknown" };

/**
 * Cancellation lifecycle of the in-flight keyed attempt. `idle` when nothing
 * was cancelled; `requested` from the user's cancel intent until the bounded
 * history probe resolves; `resolved` carries the observed outcome.
 */
export type CancellationReason = "cancel" | "duplicate_submission";

export type CancellationState =
  | { readonly phase: "idle" }
  | {
      readonly phase: "requested";
      readonly key: string;
      readonly database: string | null;
      readonly reason?: CancellationReason;
    }
  | {
      readonly phase: "resolved";
      readonly key: string;
      readonly database: string | null;
      /**
       * Owning execute attempt identity; null for navigation attempts, whose
       * ownership is the unique key alone. An explicit refresh re-probes only
       * while this identity still owns the worksheet.
       */
      readonly requestId: string | null;
      readonly outcome: CancellationOutcome;
      readonly reason?: CancellationReason;
    };

export type PreviewProvenance = {
  readonly targetId: number;
  readonly database: string;
  /** PostgreSQL namespace of the previewed table; absent for MySQL/TiDB. */
  readonly schema?: string;
  readonly table: string;
  readonly kind: "table";
  readonly statement: string;
  readonly foreignKeys: readonly ForeignKeyDetail[];
  readonly foreignKeysTruncated: boolean;
};

export type RelatedRecordsState =
  | { readonly status: "idle"; readonly generation: number }
  | { readonly status: "loading"; readonly generation: number; readonly foreignKey: string }
  | { readonly status: "ready"; readonly generation: number; readonly response: RelatedRecordNavigationResponse }
  | { readonly status: "error"; readonly generation: number; readonly code: string };

export type ExplainState = {
  status: "idle" | "loading" | "ready" | "error";
  requestGeneration: number;
  statementIdentity: string | null;
  targetId: number | null;
  response: ExplainResponse | null;
  errorCode: string | null;
};

export type WorksheetBatchResult = {
  readonly id: string;
  readonly phase: "running" | "complete" | "failed" | "cancelled";
  readonly total: number;
  readonly results: readonly QueryExecuteResponse[];
  readonly errorCode?: string;
};

export type Worksheet = {
  id: string;
  name: string;
  targetResourceId: number;
  statement: string;
  /**
   * The resolved text of the last delivered result (editor selection or the
   * cursor's statement — may differ from the draft). Ephemeral: never
   * persisted to the workspace draft. Paging re-sends this, not the live
   * editor text; null until a result is delivered.
   */
  executedStatement: string | null;
  parameters: readonly QuerySavedStatementParameterDefinition[];
  parameterValues: Record<string, string>;
  templateStatementId: number | null;
  templateFieldErrors: Record<string, string>;
  maxRows: number;
  isExecuting: boolean;
  result: QueryExecuteResponse | null;
  error: QueryExecuteError | null;
  errorScope: { database: string | null; schema: string | null } | null;
  formatError: string | null;
  history: HistoryState;
  requestId: string;
  /**
   * Browse database for MySQL/TiDB; the selected composite connection
   * database for PostgreSQL (required before any PG execution).
   */
  activeDatabase: string | null;
  /** PostgreSQL namespace pin; null defers to the connection defaultSchema. */
  activeSchema: string | null;
  cancellation: CancellationState;
  isDirty: boolean;
  previewProvenance: PreviewProvenance | null;
  relatedRecords: RelatedRecordsState;
  explain: ExplainState;
  currentPage: number;
  pageSize: number;
  resultPagination: QueryExecutePaginationResponse | null;
  /** Approval under which this result was obtained. Page navigation stays on that generation. */
  resultGeneration?: string;
  /** ClickHouse approval generation captured when the current result was executed. */
  executedClickHouseGeneration?: string;
};

export type WorksheetSessionPorts = {
  execute: typeof executeQueryTarget;
  executeTemplate: typeof executeSavedStatementTemplate;
  explain: typeof explainQueryTarget;
  navigateRelated: typeof navigateRelatedRecords;
  listExecutions: typeof listQueryExecutions;
};

export type WorksheetSessionOptions = {
  readonly initialTargetId: number;
  readonly ports?: Partial<WorksheetSessionPorts>;
  readonly createId?: () => string;
  /**
   * Resolves a worksheet's target engine. Unknown/absent resolves to the
   * non-PostgreSQL path: no connection fields, no idempotency key.
   */
  readonly clickHousePagingFor?: (targetId: number) => boolean;
  readonly generationFor?: (targetId: number) => string | undefined;
  readonly engineFor?: (targetId: number) => string | undefined;
  readonly defaultSchemaFor?: (targetId: number, database: string | null) => string | null;
  readonly initialMaxRows?: number;
  readonly initialPageSize?: number;
  readonly worksheetName?: (index: number) => string;
  readonly previewName?: (table: string) => string;
};

/** Owned in-flight request: one intent, one controller, one pinned scope. */
export type OwnedAttempt = {
  readonly worksheetId: string;
  /** clientExecutionId for keyed attempts; null for keyless. */
  readonly key: string | null;
  readonly targetId: number;
  readonly database: string | null;
  readonly controller: AbortController;
};

/** In-flight keyed attempt control state — never persisted or rendered. */
export type InflightAttempt = OwnedAttempt & {
  readonly requestId: string;
};

/** In-flight related-records navigation attempt — never persisted. */
export type NavAttempt = OwnedAttempt & {
  readonly navId: string;
  /** Canonical intent identity: target + source scope + FK + ordered values. */
  readonly identity: string;
};

/**
 * In-flight keyed state probe owned by one attempt — registered under the
 * worksheet so context switches, close and dispose can reach its pending
 * read; never persisted or rendered.
 */
export type ProbeAttempt = {
  readonly worksheetId: string;
  /** Owning execute requestId; null for navigation attempts (key-owned). */
  readonly requestId: string | null;
  readonly key: string;
  readonly controller: AbortController;
};

export type ActiveBatch = {
  worksheetId: string;
  controller: AbortController;
  state: WorksheetBatchResult;
};

export type SessionRuntime = {
  readonly ports: WorksheetSessionPorts;
  readonly createId: () => string;
  readonly clickHousePagingFor: (targetId: number) => boolean;
  readonly generationFor: (targetId: number) => string | undefined;
  readonly engineFor: (targetId: number) => string | undefined;
  readonly defaultSchemaFor: (targetId: number, database: string | null) => string | null;
  readonly inflight: Map<string, InflightAttempt>;
  readonly navInflight: Map<string, NavAttempt>;
  readonly probes: Map<string, ProbeAttempt>;
  isPostgres(targetId: number): boolean;
  getWorksheet(worksheetId: string): Worksheet | undefined;
  getActive(): Worksheet;
  getActiveId(): string;
  getBatch(): ActiveBatch | null;
  setBatch(batch: ActiveBatch | null): void;
  patch(worksheetId: string, patch: Partial<Worksheet>): void;
  guardedPatch(worksheetId: string, requestId: string, patch: Partial<Worksheet>): void;
  notify(): void;
  discardBatch(worksheetId: string): boolean;
  abortInflight(worksheetId: string): void;
  abortNavAttempt(worksheetId: string, readBack?: boolean): void;
  probeExecutionState(
    worksheetId: string,
    requestId: string | null,
    targetId: number,
    database: string | null,
    key: string,
  ): Promise<void>;
};
