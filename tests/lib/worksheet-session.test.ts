import { describe, expect, it, vi } from "vitest";

import { QueryExecuteError } from "@/services/query-executions";
import { MAX_WORKSHEETS, WorksheetSession } from "@/lib/worksheet-session";
import { sqlWorksheetState } from "@/lib/sql-run-scope";
import type { QueryExecuteResponse } from "@/types/query-execution";
import type { QuerySavedStatementRecord } from "@/types/query-saved-statement";

function emptyResult(overrides: Partial<QueryExecuteResponse> = {}): QueryExecuteResponse {
  return {
    executionId: 1,
    status: "success",
    targetResourceId: 1,
    engine: "mysql",
    columns: [],
    rows: [],
    rowCount: 0,
    truncated: false,
    durationMs: 1,
    limitApplied: 100,
    executedAt: "2026-08-01T00:00:00Z",
    ...overrides,
  };
}

function savedStatement(
  overrides: Partial<QuerySavedStatementRecord> = {},
): QuerySavedStatementRecord {
  return {
    id: 42,
    targetResourceId: 1,
    name: "orders by status",
    statement: "SELECT * FROM orders WHERE status = :status",
    database: "",
    schema: "",
    scope: "personal",
    parameters: [{ name: "status", type: "string" }],
    createdAt: "2026-08-01T00:00:00Z",
    updatedAt: "2026-08-01T00:00:00Z",
    ...overrides,
  };
}

function createSession(ports: ConstructorParameters<typeof WorksheetSession>[0]["ports"] = {}) {
  let n = 0;
  return new WorksheetSession({
    initialTargetId: 1,
    createId: () => `id-${++n}`,
    ports,
  });
}

describe("WorksheetSession MySQL batch", () => {
  const sql = "SELECT 1; SELECT 2; SELECT 3;";
  function setup(execute: WorksheetSessionPortsForTest, engine = "mysql") {
    const session = new WorksheetSession({ initialTargetId: 1, engineFor: () => engine, ports: { execute } });
    session.editStatement(sql);
    const state = sqlWorksheetState(sql, "mysql").update({ selection: { anchor: 0, head: sql.length } }).state;
    return { session, state };
  }
  type WorksheetSessionPortsForTest = NonNullable<ConstructorParameters<typeof WorksheetSession>[0]["ports"]>["execute"];

  it("waits for each response and stops at the first governed rejection", async () => {
    let deliver!: (result: QueryExecuteResponse) => void;
    const execute = vi.fn().mockImplementationOnce(() => new Promise<QueryExecuteResponse>((resolve) => { deliver = resolve; }))
      .mockRejectedValueOnce(new QueryExecuteError(403, "validation_failed", "not allowed"));
    const { session, state } = setup(execute);
    const running = session.runSelectedSqlBatch(state);
    expect(execute).toHaveBeenCalledTimes(1);
    await session.run();
    expect(execute).toHaveBeenCalledTimes(1);
    deliver(emptyResult());
    await expect(running).resolves.toBe(true);
    expect(execute.mock.calls.map((call) => call[1].statement)).toEqual(["SELECT 1;", "SELECT 2;"]);
    expect(session.activeBatch).toMatchObject({ phase: "failed", total: 3, results: [{ executionId: 1 }], errorCode: "validation_failed" });
    expect(session.active.isExecuting).toBe(false);
    expect(session.active.resultPagination).toBeNull();
  });

  it.each(["cancel", "edit", "switch", "database", "retarget", "dispose"] as const)("does not dispatch after %s, even when an aborted request resolves late", async (action) => {
    let deliver!: (result: QueryExecuteResponse) => void;
    const execute = vi.fn().mockResolvedValueOnce(emptyResult()).mockImplementationOnce(() => new Promise<QueryExecuteResponse>((resolve) => { deliver = resolve; }));
    const { session, state } = setup(execute);
    const worksheetId = session.activeId;
    const running = session.runSelectedSqlBatch(state);
    const batchId = session.activeBatch?.id;
    expect(batchId).toBeDefined();
    await vi.waitFor(() => expect(execute).toHaveBeenCalledTimes(2));
    const signal = execute.mock.calls[1]![2].signal as AbortSignal;
    if (action === "cancel") session.cancel();
    if (action === "edit") session.editStatement("SELECT 4;");
    if (action === "switch") session.add(1);
    if (action === "database") session.setActiveDatabase("other");
    if (action === "retarget") session.retarget(session.activeId, 2);
    if (action === "dispose") session.dispose();
    expect(signal.aborted).toBe(true);
    deliver(emptyResult({ executionId: 2 }));
    await running;
    expect(execute).toHaveBeenCalledTimes(2);
    if (action === "cancel") expect(session.activeBatch).toMatchObject({ id: batchId, phase: "cancelled", results: [{ executionId: 1 }] });
    else expect(session.activeBatch).toBeNull();
    if (action === "retarget") {
      // The shell must key its history refresh to the batch, not the reused worksheet ID.
      expect(session.activeId).toBe(worksheetId);
      expect(session.active.targetResourceId).toBe(2);
      expect(session.activeBatch?.id).not.toBe(batchId);
    }
  });

  it("retains all successful first pages and rejects other engines", async () => {
    const execute = vi.fn().mockResolvedValueOnce(emptyResult()).mockResolvedValueOnce(emptyResult({ executionId: 2 })).mockResolvedValueOnce(emptyResult({ executionId: 3 }));
    const { session, state } = setup(execute);
    await session.runSelectedSqlBatch(state);
    expect(session.activeBatch).toMatchObject({ phase: "complete", results: [{ executionId: 1 }, { executionId: 2 }, { executionId: 3 }] });
    expect(execute.mock.calls.map((call) => call[1].pagination.page)).toEqual([1, 1, 1]);
    const other = setup(execute, "redis");
    await expect(other.session.runSelectedSqlBatch(other.state)).resolves.toBe(false);
    expect(execute).toHaveBeenCalledTimes(3);
  });
});

describe("WorksheetSession TiDB batch", () => {
  it("uses fresh keys without PostgreSQL scope and reads back a cancellation without claiming a database stop", async () => {
    const sql = "SELECT 1; SELECT 2; SELECT 3;";
    let finish!: (result: QueryExecuteResponse) => void;
    const execute = vi.fn().mockResolvedValueOnce(emptyResult({ engine: "tidb" }))
      .mockImplementationOnce(() => new Promise<QueryExecuteResponse>((resolve) => { finish = resolve; }));
    const listExecutions = vi.fn().mockImplementation(async (_, options) => ({ items: [{
      kind: "execution", clientExecutionId: options.clientExecutionId, status: "failed", errorCode: "query_canceled",
    }], nextCursor: null }));
    let count = 0;
    const session = new WorksheetSession({ initialTargetId: 1, engineFor: () => "tidb", createId: () => `key-${++count}`, ports: { execute, listExecutions } });
    session.editStatement(sql);
    const editor = sqlWorksheetState(sql, "tidb").update({ selection: { anchor: 0, head: sql.length } }).state;
    const running = session.runSelectedSqlBatch(editor);
    await vi.waitFor(() => expect(execute).toHaveBeenCalledTimes(2));
    const [first, second] = execute.mock.calls.map((call) => call[1]);
    expect(first).toMatchObject({ clientExecutionId: expect.any(String), pagination: { page: 1 } });
    expect(second).toMatchObject({ clientExecutionId: expect.any(String), pagination: { page: 1 } });
    expect(first.clientExecutionId).not.toBe(second.clientExecutionId);
    expect(second).not.toHaveProperty("database");
    expect(second).not.toHaveProperty("schema");
    session.cancel();
    expect(execute.mock.calls[1][2].signal.aborted).toBe(true);
    finish(emptyResult({ engine: "tidb", executionId: 2 }));
    await running;
    expect(execute).toHaveBeenCalledTimes(2);
    const [, probe] = listExecutions.mock.calls[0];
    expect(probe).toMatchObject({ clientExecutionId: second.clientExecutionId });
    expect(probe).not.toHaveProperty("database");
    expect(session.active.cancellation).toMatchObject({ phase: "resolved", outcome: { kind: "terminal", status: "failed", remoteState: null } });
    expect(session.activeBatch).toMatchObject({ phase: "cancelled", results: [{ executionId: 1 }] });
  });
});

describe("WorksheetSession PostgreSQL batch", () => {
  const sql = "SELECT 1; SELECT 2; SELECT 3;";
  function start(ports: ConstructorParameters<typeof WorksheetSession>[0]["ports"], schema: string | null = null) {
    let count = 0;
    const session = new WorksheetSession({ initialTargetId: 1, engineFor: () => "postgresql", createId: () => `key-${++count}`, ports });
    session.selectConnection(session.activeId, "labdb");
    session.selectSchema(session.activeId, schema);
    session.editStatement(sql);
    const editor = sqlWorksheetState(sql, "postgresql").update({ selection: { anchor: 0, head: sql.length } }).state;
    return { session, running: session.runSelectedSqlBatch(editor) };
  }
  function pgResult(schema: string, executionId: number) {
    return emptyResult({ engine: "postgresql", context: { database: "labdb", schema }, executionId });
  }

  it("pins the first resolved schema, uses separate keys and refuses a mismatched echo", async () => {
    const execute = vi.fn().mockResolvedValueOnce(pgResult("resolved", 1)).mockResolvedValueOnce(pgResult("other", 2));
    const { session, running } = start({ execute });
    await running;
    expect(execute).toHaveBeenCalledTimes(2);
    const [first, second] = execute.mock.calls.map((call) => call[1]);
    expect(first).toMatchObject({ database: "labdb", clientExecutionId: expect.any(String), pagination: { page: 1 } });
    expect(first).not.toHaveProperty("schema");
    expect(second).toMatchObject({ database: "labdb", schema: "resolved", clientExecutionId: expect.any(String), pagination: { page: 1 } });
    expect(second.clientExecutionId).not.toBe(first.clientExecutionId);
    expect(session.activeBatch).toMatchObject({ phase: "failed", errorCode: "internal_error", results: [{ executionId: 1 }] });
  });

  it.each(["cancel", "schema change", "connection change", "timeout"] as const)("prevents the third request after %s", async (action) => {
    let settle!: (result: QueryExecuteResponse) => void;
    let reject!: (error: unknown) => void;
    const execute = vi.fn().mockResolvedValueOnce(pgResult("analytics", 1)).mockImplementationOnce(() => new Promise<QueryExecuteResponse>((resolve, fail) => { settle = resolve; reject = fail; }));
    const listExecutions = vi.fn().mockImplementation(async (_, options) => ({ items: [{
      kind: "execution", clientExecutionId: options.clientExecutionId, status: "cancelled", remoteState: "stopped",
    }], nextCursor: null }));
    const { session, running } = start({ execute, listExecutions }, "analytics");
    await vi.waitFor(() => expect(execute).toHaveBeenCalledTimes(2));
    const [, second, options] = execute.mock.calls[1]!;
    expect(second.schema).toBe("analytics");
    if (action === "cancel") session.cancel();
    if (action === "schema change") session.selectSchema(session.activeId, "other");
    if (action === "connection change") session.selectConnection(session.activeId, "other");
    if (action === "timeout") reject(new QueryExecuteError(504, "query_timeout", "timed out"));
    else {
      expect(options.signal.aborted).toBe(true);
      settle(pgResult("analytics", 2));
    }
    await running;
    expect(execute).toHaveBeenCalledTimes(2);
    if (action === "cancel") {
      expect(listExecutions).toHaveBeenCalledWith(1, expect.objectContaining({ database: "labdb", clientExecutionId: second.clientExecutionId }));
      expect(session.active.cancellation).toMatchObject({ phase: "resolved", outcome: { kind: "terminal", remoteState: "stopped" } });
      expect(session.activeBatch).toMatchObject({ phase: "cancelled", results: [{ executionId: 1 }] });
    } else {
      expect(listExecutions).not.toHaveBeenCalled();
      if (action === "timeout") expect(session.activeBatch).toMatchObject({ phase: "failed", errorCode: "query_timeout", results: [{ executionId: 1 }] });
      else expect(session.activeBatch).toBeNull();
    }
  });
});

describe("WorksheetSession ClickHouse batch", () => {
  const sql = "SELECT request_id FROM events LIMIT 1; SELECT request_id FROM events LIMIT 2; SELECT request_id FROM events LIMIT 3;";
  const editor = sqlWorksheetState(sql, "clickhouse").update({ selection: { anchor: 0, head: sql.length } }).state;

  it("pins the admitted approval, uses no execution key and stops on a server refusal", async () => {
    const execute = vi.fn().mockResolvedValueOnce(emptyResult({ engine: "clickhouse" }))
      .mockRejectedValueOnce(new QueryExecuteError(403, "query_not_allowed", "approval changed"));
    const session = new WorksheetSession({ initialTargetId: 1, engineFor: () => "clickhouse", generationFor: () => "approved", clickHousePagingFor: () => true, ports: { execute } });
    session.editStatement(sql);
    expect(await session.runSelectedSqlBatch(editor)).toBe(true);
    const bodies = execute.mock.calls.map(([, body]) => body);
    expect(bodies.map((body) => body.statement)).toEqual(sql.match(/[^;]+;/g)?.slice(0, 2).map((s) => s.trim()));
    for (const body of bodies) {
      expect(body).toMatchObject({ clickHouseGeneration: "approved", pagination: { page: 1 } });
      expect(body).not.toHaveProperty("clientExecutionId");
    }
    expect(session.activeBatch).toMatchObject({ phase: "failed", errorCode: "query_not_allowed", results: [{ executionId: 1 }] });
  });

  it.each(["approval changed", "cancelled"] as const)("drops a late result when %s without sending the next statement", async (change) => {
    let generation: string | undefined;
    let deliver!: (result: QueryExecuteResponse) => void;
    const execute = vi.fn(() => new Promise<QueryExecuteResponse>((resolve) => { deliver = resolve; }));
    const listExecutions = vi.fn();
    const session = new WorksheetSession({ initialTargetId: 1, engineFor: () => "clickhouse", generationFor: () => generation, ports: { execute, listExecutions } });
    session.editStatement(sql);
    expect(await session.runSelectedSqlBatch(editor)).toBe(false);
    expect(execute).not.toHaveBeenCalled();
    generation = "approved";
    const running = session.runSelectedSqlBatch(editor);
    expect(execute).toHaveBeenCalledTimes(1);
    if (change === "approval changed") generation = "other";
    else session.cancel();
    deliver(emptyResult({ engine: "clickhouse" }));
    await running;
    expect(execute).toHaveBeenCalledTimes(1);
    expect(listExecutions).not.toHaveBeenCalled();
    expect(session.activeBatch).toMatchObject({ phase: change === "approval changed" ? "failed" : "cancelled", results: [] });
  });
});

describe("ClickHouse worksheet paging", () => {
  it("keeps the original approval generation for navigation and picks up a new one on Run", async () => {
    let generation = "first";
    const execute = vi.fn().mockResolvedValue(emptyResult({ engine: "clickhouse", pagination: { page: 1, pageSize: 5, hasNextPage: true, hasPreviousPage: false } }));
    const session = new WorksheetSession({initialTargetId: 1, initialPageSize: 5, engineFor: () => "clickhouse", generationFor: () => generation, clickHousePagingFor: () => true, ports: {execute}});
    session.editStatement("SELECT request_id FROM events ORDER BY request_id LIMIT 12");
    await session.run();
    generation = "second";
    await session.nextPage();
    expect(execute.mock.calls[1][1]).toMatchObject({clickHouseGeneration: "first",pagination:{page:2,pageSize:5}});
    session.editStatement("SELECT request_id FROM events ORDER BY request_id LIMIT 3");
    expect(session.active.resultPagination).toBeNull();
    await session.run();
    expect(execute.mock.calls[2][1]).toMatchObject({clickHouseGeneration: "second",pagination:{page:1,pageSize:5}});
  });
  it("uses a single response for a ClickHouse backend without the paging capability",async()=>{
    const execute=vi.fn().mockResolvedValue(emptyResult({engine:"clickhouse"}));
    const session=new WorksheetSession({initialTargetId:1,engineFor:()=>"clickhouse",generationFor:()=>"old",ports:{execute}});
    session.editStatement("SELECT request_id FROM events");await session.run();
    expect(execute.mock.calls[0][1]).not.toHaveProperty("pagination");
  });
});

describe("WorksheetSession openForTarget", () => {
  it("is a no-op when the active worksheet already binds the target", () => {
    const session = createSession();
    const opened = session.openForTarget(1);
    // Re-selecting the active target must not grow another worksheet.
    expect(opened).toBe(session.active);
    expect(session.list).toHaveLength(1);
  });

  it("activates the existing worksheet bound to the target instead of adding", () => {
    const session = createSession();
    session.add(31); // worksheet 2 on target 31 becomes active
    expect(session.list).toHaveLength(2);
    const opened = session.openForTarget(1);
    expect(opened?.targetResourceId).toBe(1);
    expect(session.active.targetResourceId).toBe(1);
    expect(session.list).toHaveLength(2);
  });
});

describe("WorksheetSession template mode", () => {
  it("enters template mode only when the loaded statement has parameters", () => {
    const session = createSession();
    session.loadSavedStatement(savedStatement());
    expect(session.active.templateStatementId).toBe(42);
    expect(session.active.parameters).toEqual([{ name: "status", type: "string" }]);

    session.loadSavedStatement(savedStatement({ id: 7, parameters: [], statement: "select 1" }));
    expect(session.active.templateStatementId).toBeNull();
  });

  it("exits template mode when the SQL text is replaced", () => {
    const session = createSession();
    session.loadSavedStatement(savedStatement());
    session.replaceStatement("select 2");
    expect(session.active.templateStatementId).toBeNull();
    expect(session.active.parameters).toEqual([]);
  });

  it("exits template mode on a typed SQL edit and drops the template result", async () => {
    const executeTemplate = vi.fn().mockResolvedValue(emptyResult({ rowCount: 2 }));
    const session = createSession({ executeTemplate });
    session.loadSavedStatement(savedStatement());
    session.setParameterValue("status", "open");
    await session.run();
    expect(session.active.result?.rowCount).toBe(2);

    session.editStatement(`${session.active.statement} AND 1 = 1`);
    expect(session.active.templateStatementId).toBeNull();
    expect(session.active.parameters).toEqual([]);
    expect(session.active.parameterValues).toEqual({});
    expect(session.active.result).toBeNull();
  });

  it("exits template mode on retarget", () => {
    const session = createSession();
    session.loadSavedStatement(savedStatement());
    session.retarget(session.active.id, 99);
    expect(session.active.templateStatementId).toBeNull();
    expect(session.active.targetResourceId).toBe(99);
    expect(session.active.activeDatabase).toBeNull();
  });

  it("does not explain while in template mode", async () => {
    const explain = vi.fn();
    const session = createSession({ explain });
    session.loadSavedStatement(savedStatement());
    await session.explain();
    expect(explain).not.toHaveBeenCalled();
  });
});

describe("WorksheetSession run routing", () => {
  it("runs ordinary SQL through the execute port", async () => {
    const execute = vi.fn().mockResolvedValue(emptyResult());
    const executeTemplate = vi.fn();
    const session = createSession({ execute, executeTemplate });
    session.replaceStatement("select 1");
    await session.run();
    expect(execute).toHaveBeenCalledTimes(1);
    expect(executeTemplate).not.toHaveBeenCalled();
    expect(session.active.result?.rowCount).toBe(0);
    expect(session.active.isExecuting).toBe(false);
  });

  it("runs a parameterized saved statement through the template port", async () => {
    const execute = vi.fn();
    const executeTemplate = vi.fn().mockResolvedValue(emptyResult({ rowCount: 2 }));
    const session = createSession({ execute, executeTemplate });
    session.loadSavedStatement(savedStatement());
    session.setParameterValue("status", "open");
    await session.run();
    expect(executeTemplate).toHaveBeenCalledWith(
      1,
      42,
      expect.objectContaining({
        values: { status: "open" },
      }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it("does not run a template with empty parameter values", async () => {
    const executeTemplate = vi.fn();
    const session = createSession({ executeTemplate });
    session.loadSavedStatement(savedStatement());
    await session.run();
    expect(executeTemplate).not.toHaveBeenCalled();
    expect(session.active.isExecuting).toBe(false);
  });

  it("keeps an ordinary result while typing and skips notify when the text is unchanged", async () => {
    const execute = vi.fn().mockResolvedValue(emptyResult({ rowCount: 4 }));
    const session = createSession({ execute });
    session.replaceStatement("select 1");
    await session.run();
    const generation = session.active.relatedRecords.generation;
    const version = session.getSnapshot();

    session.editStatement("select 1");
    expect(session.getSnapshot()).toBe(version);
    expect(session.active.result?.rowCount).toBe(4);

    session.editStatement("select 1 from dual");
    expect(session.active.statement).toBe("select 1 from dual");
    expect(session.active.isDirty).toBe(true);
    expect(session.active.result?.rowCount).toBe(4);
    expect(session.active.relatedRecords.generation).toBe(generation);

    const afterFirstEdit = session.getSnapshot();
    session.editStatement("select 1 from dual where 1 = 1");
    expect(session.active.result?.rowCount).toBe(4);
    expect(session.active.relatedRecords.generation).toBe(generation);
    expect(session.getSnapshot()).toBeGreaterThan(afterFirstEdit);
  });

  it("ignores a stale page response after SQL is replaced", async () => {
    let resolveFirst: (value: QueryExecuteResponse) => void = () => {};
    const first = new Promise<QueryExecuteResponse>((resolve) => {
      resolveFirst = resolve;
    });
    const execute = vi.fn().mockImplementation(() => first);
    const session = createSession({ execute });
    session.replaceStatement("select 1");
    const pending = session.run();
    session.replaceStatement("select 2");
    resolveFirst(emptyResult({ rowCount: 1 }));
    await pending;
    expect(session.active.result).toBeNull();
    expect(session.active.statement).toBe("select 2");
  });

  it("ignores a stale page response after a typed SQL edit", async () => {
    let resolveFirst: (value: QueryExecuteResponse) => void = () => {};
    const first = new Promise<QueryExecuteResponse>((resolve) => {
      resolveFirst = resolve;
    });
    const execute = vi.fn().mockImplementation(() => first);
    const session = createSession({ execute });
    session.editStatement("select 1");
    const pending = session.run();
    session.editStatement("select 2");
    resolveFirst(emptyResult({ rowCount: 1 }));
    await pending;
    expect(session.active.result).toBeNull();
    expect(session.active.statement).toBe("select 2");
  });

  it("maps template field errors onto the worksheet", async () => {
    const executeTemplate = vi.fn().mockRejectedValue(
      new QueryExecuteError(400, "validation_failed", "invalid", { status: "invalid" }),
    );
    const session = createSession({ executeTemplate });
    session.loadSavedStatement(savedStatement());
    session.setParameterValue("status", "nope");
    await session.run();
    expect(session.active.templateFieldErrors).toEqual({ status: "invalid" });
    expect(session.active.result).toBeNull();
  });
});

describe("WorksheetSession persisted drafts", () => {
  it("hydrates saved drafts without carrying result or template state", () => {
    const session = createSession();
    session.replaceStatement("select 9");
    session.hydrate(
      [
        {
          id: "saved-orders",
          name: "Orders draft",
          targetResourceId: 30,
          statement: "select * from orders",
          activeDatabase: "orders",
        },
      ],
      1,
    );

    expect(session.active.id).toBe("saved-orders");
    expect(session.active.statement).toBe("select * from orders");
    expect(session.active.activeDatabase).toBe("orders");
    expect(session.active.result).toBeNull();
    expect(session.active.templateStatementId).toBeNull();
    expect(session.persistedSnapshot()).toEqual([
      {
        id: "saved-orders",
        name: "Orders draft",
        targetResourceId: 30,
        statement: "select * from orders",
        activeDatabase: "orders",
        activeSchema: null,
      },
    ]);
  });

  it("activates the worksheet bound to an explicit deep-linked target, not items[0]", () => {
    const session = createSession();
    // The pinned target (a ?targetId= deep link) must win over restore order:
    // otherwise the first persisted worksheet silently retargets the pin and
    // the deep link is dropped.
    session.hydrate(
      [
        {
          id: "saved-pg",
          name: "PG draft",
          targetResourceId: 105,
          statement: "select 1",
          activeDatabase: "labdb",
        },
        {
          id: "saved-mysql",
          name: "MySQL draft",
          targetResourceId: 104,
          statement: "select 2",
          activeDatabase: null,
        },
      ],
      104,
      true,
    );

    expect(session.active.id).toBe("saved-mysql");
    expect(session.active.targetResourceId).toBe(104);
  });

  it("falls back to items[0] when no restored worksheet binds the deep-linked target", () => {
    const session = createSession();
    session.hydrate(
      [
        {
          id: "saved-pg",
          name: "PG draft",
          targetResourceId: 105,
          statement: "select 1",
          activeDatabase: "labdb",
        },
      ],
      104,
      true,
    );

    expect(session.active.id).toBe("saved-pg");
  });

  it("keeps items[0] activation when the pin is not explicit", () => {
    const session = createSession();
    session.hydrate(
      [
        {
          id: "saved-pg",
          name: "PG draft",
          targetResourceId: 105,
          statement: "select 1",
          activeDatabase: "labdb",
        },
        {
          id: "saved-mysql",
          name: "MySQL draft",
          targetResourceId: 104,
          statement: "select 2",
          activeDatabase: null,
        },
      ],
      104,
    );

    expect(session.active.id).toBe("saved-pg");
  });

  it("refuses a thirty-third worksheet so persist and restore stay inside the cap", () => {
    const session = createSession();
    for (let index = 0; index < MAX_WORKSHEETS - 1; index += 1) {
      expect(session.add(1)).not.toBeNull();
    }
    expect(session.list).toHaveLength(MAX_WORKSHEETS);
    expect(session.add(1)).toBeNull();
    expect(session.restoreDraft({ targetId: 1, statement: "select 3", activeDatabase: null })).toBeNull();
    expect(session.list).toHaveLength(MAX_WORKSHEETS);
  });
});

describe("WorksheetSession cellTruncated result-contract propagation", () => {
  function truncatedResult(flags: boolean[][]): QueryExecuteResponse {
    const columns = flags[0]?.map((_, index) => ({
      name: `c${index}`,
      databaseType: "VARCHAR",
      nullable: true,
      displayMode: "raw_copy_allowed" as const,
      copyAllowed: true,
    })) ?? [];
    return emptyResult({
      columns,
      rows: flags.map((row) => row.map(() => "v")),
      rowCount: flags.length,
      cellTruncated: flags,
    });
  }

  it("stores the delivered matrix on the worksheet result after run()", async () => {
    const execute = vi.fn().mockResolvedValue(truncatedResult([[false, true], [false, false]]));
    const session = createSession({ execute });
    session.editStatement("select 1");
    await session.run();

    expect(session.active.result?.cellTruncated).toEqual([[false, true], [false, false]]);
    // WHY: the flag must stay bound to its (row, column) position so the grid
    // and CSV gate never misattribute truncation to a neighboring cell.
    expect(session.active.result?.cellTruncated?.[0]?.[1]).toBe(true);
  });

  it("clears the prior result and matrix when a rerun fails (409 contract refusal)", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce(truncatedResult([[true]]))
      .mockRejectedValueOnce(
        new QueryExecuteError(409, "result_contract_upgrade_required", "upgrade required"),
      );
    const session = createSession({ execute });
    session.editStatement("select 1");
    await session.run();
    expect(session.active.result?.cellTruncated).toEqual([[true]]);

    await session.run();
    // WHY: a delivery refusal is terminal for the visible page — the stale
    // truncated result must not remain exportable under the failed request.
    expect(session.active.result).toBeNull();
    expect(session.active.error?.code).toBe("result_contract_upgrade_required");
  });

  it("isolates result matrices between worksheets when switching tabs", async () => {
    const execute = vi.fn().mockResolvedValue(truncatedResult([[true]]));
    const session = createSession({ execute });
    session.editStatement("select 1");
    await session.run();
    const firstId = session.active.id;

    const second = session.add(1);
    expect(second).not.toBeNull();
    expect(session.active.id).not.toBe(firstId);
    expect(session.active.result).toBeNull();

    session.activate(firstId);
    expect(session.active.result?.cellTruncated).toEqual([[true]]);
  });

  it("replaces the page matrix on nextPage rather than merging pages", async () => {
    const execute = vi
      .fn()
      .mockResolvedValueOnce(
        truncatedResult([[true]]),
      )
      .mockResolvedValueOnce(
        {
          ...truncatedResult([[false]]),
          pagination: { page: 2, pageSize: 10, hasPreviousPage: true, hasNextPage: false },
        },
      );
    const session = createSession({ execute });
    session.editStatement("select 1");
    // Seed pagination metadata so nextPage() is legal.
    await session.run();
    session.patchActive({
      resultPagination: { page: 1, pageSize: 10, hasPreviousPage: false, hasNextPage: true },
    });
    await session.nextPage();

    // WHY: page 2's matrix replaces page 1's — concatenating the old page's
    // rows with the new page's matrix would misalign every flag.
    expect(session.active.result?.cellTruncated).toEqual([[false]]);
    expect(session.active.currentPage).toBe(2);
  });

  it("keeps the related-records matrix inside the navigation state", async () => {
    const navigateRelated = vi.fn().mockResolvedValue(
      Object.assign(truncatedResult([[false, true]]), {
        sourceDatabase: "db",
        sourceObject: "orders",
        foreignKey: "fk",
        referencedDatabase: "db",
        referencedObject: "users",
        referencedColumns: ["id"],
      }),
    );
    const session = createSession({ navigateRelated });
    session.openPreview({
      targetId: 1,
      database: "db",
      table: "orders",
      foreignKeys: [{
        name: "fk",
        columns: ["user_id"],
        referencedDatabase: "db",
        referencedObject: "users",
        referencedColumns: ["id"],
        onUpdate: "cascade",
        onDelete: "restrict",
      }],
      foreignKeysTruncated: false,
    });
    session.navigateRelated("fk", ["7"]);

    await vi.waitFor(() => {
      expect(session.active.relatedRecords.status).toBe("ready");
    });
    if (session.active.relatedRecords.status === "ready") {
      expect(session.active.relatedRecords.response.cellTruncated).toEqual([[false, true]]);
    }
  });

  it("never persists result rows, matrices, or parameter values into the workspace snapshot", async () => {
    const execute = vi.fn().mockResolvedValue(truncatedResult([[true]]));
    const session = createSession({ execute });
    session.editStatement("select 1");
    await session.run();
    session.setParameterValue("p", "secret-value");

    const snapshot = session.persistedSnapshot();
    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain("cellTruncated");
    expect(serialized).not.toContain("result");
    expect(serialized).not.toContain("parameterValues");
    expect(serialized).not.toContain("secret-value");
  });
});

describe("WorksheetSession PostgreSQL context", () => {
  function createPgSession(
    ports: ConstructorParameters<typeof WorksheetSession>[0]["ports"] = {},
  ) {
    let n = 0;
    return new WorksheetSession({
      initialTargetId: 7,
      createId: () => `key-${++n}`,
      ports,
      engineFor: () => "postgresql",
    });
  }

  function pgResult(overrides: Partial<QueryExecuteResponse> = {}): QueryExecuteResponse {
    return emptyResult({
      engine: "postgresql",
      context: { database: "orders", schema: "sales" },
      ...overrides,
    });
  }

  function historyExecution(
    overrides: Partial<import("@/types/query-execution").QueryExecutionHistoryExecution> = {},
  ): import("@/types/query-execution").QueryExecutionHistoryExecution {
    return {
      kind: "execution",
      id: 5,
      targetResourceId: 7,
      clientExecutionId: "key-1",
      actor: null,
      engine: "postgresql",
      database: "orders",
      schema: "sales",
      statementDigest: "d",
      statementPreview: "select 1",
      canRestore: false,
      status: "cancelled",
      rowCount: 0,
      durationMs: 3,
      errorCode: "",
      errorMessage: "",
      createdAt: "2026-08-01T00:00:00Z",
      remoteState: "stopped",
      ...overrides,
    };
  }

  it("refuses to run before a composite connection database is selected", async () => {
    const execute = vi.fn();
    const session = createPgSession({ execute });
    session.editStatement("select 1");
    await session.run();
    expect(execute).not.toHaveBeenCalled();
    expect(session.active.isExecuting).toBe(false);
  });

  it("sends database/schema and the pinned key, then trusts only a matching context echo", async () => {
    const execute = vi.fn().mockResolvedValue(pgResult());
    const session = createPgSession({ execute });
    session.selectConnection(session.active.id, "orders");
    session.selectSchema(session.active.id, "sales");
    session.editStatement("select 1");
    await session.run();
    expect(execute).toHaveBeenCalledWith(
      7,
      expect.objectContaining({
        statement: "select 1",
        database: "orders",
        schema: "sales",
        clientExecutionId: expect.any(String),
      }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(session.active.result?.rowCount).toBe(0);
  });

  it("fails closed when the echoed context does not match the request binding", async () => {
    const execute = vi.fn().mockResolvedValue(
      pgResult({ context: { database: "other", schema: "sales" } }),
    );
    const session = createPgSession({ execute });
    session.selectConnection(session.active.id, "orders");
    session.selectSchema(session.active.id, "sales");
    session.editStatement("select 1");
    await session.run();
    expect(session.active.result).toBeNull();
    expect(session.active.error?.code).toBe("internal_error");
    expect(session.active.errorScope).toEqual({ database: "orders", schema: "sales" });

    session.selectSchema(session.active.id, "ops");
    expect(session.active.error).toBeNull();
    expect(session.active.errorScope).toBeNull();
  });

  it.each(["rejection", "context echo mismatch"])("snapshots the PostgreSQL default schema on %s", async (failure) => {
    let defaultSchema = "public";
    const response = Promise.withResolvers<QueryExecuteResponse>();
    const execute = vi.fn().mockReturnValue(response.promise);
    const session = new WorksheetSession({
      initialTargetId: 7,
      engineFor: () => "postgresql",
      defaultSchemaFor: (targetId, database) => targetId === 7 && database === "appdb" ? defaultSchema : null,
      ports: { execute },
    });
    session.selectConnection(session.activeId, "appdb");
    session.editStatement("select 1");
    const running = session.run();
    expect(execute.mock.calls[0]?.[1]).toHaveProperty("database", "appdb");
    expect(execute.mock.calls[0]?.[1]).not.toHaveProperty("schema");

    defaultSchema = "new_default";
    if (failure === "rejection") response.reject(new QueryExecuteError(408, "query_timeout", "Query timed out"));
    else response.resolve(pgResult({ context: { database: "other", schema: "public" } }));
    await running;

    expect(session.active.error).toBeInstanceOf(QueryExecuteError);
    expect(session.active.errorScope).toEqual({ database: "appdb", schema: "public" });
  });

  it("selectConnection clears result/schema and rebinds history scope to the new database", async () => {
    const execute = vi.fn().mockResolvedValue(pgResult());
    const listExecutions = vi.fn().mockResolvedValue({ items: [], nextCursor: null });
    const session = createPgSession({ execute, listExecutions });
    session.selectConnection(session.active.id, "orders");
    session.selectSchema(session.active.id, "sales");
    session.editStatement("select 1");
    await session.run();
    expect(session.active.result).not.toBeNull();

    session.selectConnection(session.active.id, "billing");
    expect(session.active.activeDatabase).toBe("billing");
    expect(session.active.activeSchema).toBeNull();
    expect(session.active.result).toBeNull();
    expect(session.active.statement).toBe("select 1");
    expect(session.active.history.boundDatabase).toBe("billing");

    await session.refreshHistory();
    expect(listExecutions).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ database: "billing" }),
    );
  });

  it("selectSchema clears result and navigation state but keeps the draft statement", async () => {
    const execute = vi.fn().mockResolvedValue(pgResult());
    const session = createPgSession({ execute });
    session.selectConnection(session.active.id, "orders");
    session.selectSchema(session.active.id, "sales");
    session.editStatement("select 1");
    await session.run();
    expect(session.active.result).not.toBeNull();

    session.selectSchema(session.active.id, "ops");
    expect(session.active.activeSchema).toBe("ops");
    expect(session.active.activeDatabase).toBe("orders");
    expect(session.active.result).toBeNull();
    expect(session.active.statement).toBe("select 1");
  });

  it("reconcileConnection stops a worksheet whose connection vanished — no silent fallback", () => {
    const session = createPgSession();
    session.selectConnection(session.active.id, "orders");
    session.selectSchema(session.active.id, "sales");
    session.editStatement("select 1");

    session.reconcileConnection(session.active.id, ["billing"]);
    expect(session.active.activeDatabase).toBeNull();
    expect(session.active.activeSchema).toBeNull();
    expect(session.active.result).toBeNull();

    // still listed → untouched
    session.selectConnection(session.active.id, "orders");
    session.reconcileConnection(session.active.id, ["orders", "billing"]);
    expect(session.active.activeDatabase).toBe("orders");
  });

  it("persists and restores the schema pin alongside the database", () => {
    const session = createPgSession();
    session.selectConnection(session.active.id, "orders");
    session.selectSchema(session.active.id, "sales");
    const snapshot = session.persistedSnapshot();
    expect(snapshot[0]).toMatchObject({ activeDatabase: "orders", activeSchema: "sales" });

    const restored = createPgSession();
    restored.hydrate(snapshot, 0);
    expect(restored.active.activeDatabase).toBe("orders");
    expect(restored.active.activeSchema).toBe("sales");
  });

  it("cancel aborts the request and resolves through a keyed history probe", async () => {
    let abortSignal: AbortSignal | undefined;
    const execute = vi.fn().mockImplementation(
      (_id: number, _req: unknown, opts?: { signal?: AbortSignal }) =>
        new Promise<QueryExecuteResponse>((_resolve, reject) => {
          abortSignal = opts?.signal;
          abortSignal?.addEventListener("abort", () =>
            reject(new DOMException("The operation was aborted.", "AbortError")),
          );
        }),
    );
    const listExecutions = vi.fn().mockImplementation(
      (_id: number, params?: { clientExecutionId?: string }) =>
        Promise.resolve({
          items: [historyExecution({ clientExecutionId: params?.clientExecutionId ?? null })],
          nextCursor: null,
        }),
    );
    const session = createPgSession({ execute, listExecutions });
    session.selectConnection(session.active.id, "orders");
    session.selectSchema(session.active.id, "sales");
    session.editStatement("select 1");

    const running = session.run();
    await vi.waitFor(() => expect(execute).toHaveBeenCalled());
    const sentKey = (execute.mock.calls[0]![1] as { clientExecutionId?: string }).clientExecutionId;
    expect(sentKey).toBeTruthy();
    session.cancel();
    expect(abortSignal?.aborted).toBe(true);
    await running;

    await vi.waitFor(() => {
      expect(session.active.cancellation.phase).toBe("resolved");
    });
    expect(listExecutions).toHaveBeenCalledWith(
      7,
      expect.objectContaining({
        database: "orders",
        clientExecutionId: sentKey,
        // The read-back poll runs on its own fresh signal — never the aborted
        // request's, which is already aborted by the time the probe starts.
        signal: expect.any(AbortSignal),
      }),
    );
    if (session.active.cancellation.phase === "resolved") {
      expect(session.active.cancellation.outcome).toEqual({
        kind: "terminal",
        status: "cancelled",
        remoteState: "stopped",
      });
    }
    // No synthesized failure row on the worksheet.
    expect(session.active.error).toBeNull();
  });

  it("navigateRelated sends the composite source scope and a fresh key", async () => {
    const navigateRelated = vi.fn().mockResolvedValue({ rows: [], columns: [] });
    const session = createPgSession({ navigateRelated });
    session.openPreview({
      targetId: 7,
      database: "orders",
      schema: "sales",
      table: "orders",
      foreignKeys: [{
        name: "fk_tenant",
        columns: ["tenant_id"],
        referencedDatabase: "orders",
        referencedSchema: "core",
        referencedObject: "tenants",
        referencedColumns: ["id"],
        onUpdate: "cascade",
        onDelete: "restrict",
      }],
      foreignKeysTruncated: false,
    });
    session.navigateRelated("fk_tenant", ["7"]);
    await vi.waitFor(() => expect(navigateRelated).toHaveBeenCalled());
    const [targetId, request] = navigateRelated.mock.calls[0]!;
    expect(targetId).toBe(7);
    expect(request).toMatchObject({
      source: { database: "orders", schema: "sales", object: "orders" },
      localValues: ["7"],
      clientExecutionId: expect.any(String),
    });
  });

  it("fails closed when the related-records context echo mismatches the bound scope", async () => {
    const navigateRelated = vi.fn().mockResolvedValue(
      pgResult({ context: { database: "other_db", schema: "sales" } }),
    );
    const session = createPgSession({ navigateRelated });
    session.openPreview({
      targetId: 7,
      database: "orders",
      schema: "sales",
      table: "orders",
      foreignKeys: [{
        name: "fk_tenant",
        columns: ["tenant_id"],
        referencedDatabase: "orders",
        referencedSchema: "core",
        referencedObject: "tenants",
        referencedColumns: ["id"],
        onUpdate: "cascade",
        onDelete: "restrict",
      }],
      foreignKeysTruncated: false,
    });
    session.navigateRelated("fk_tenant", ["7"]);

    await vi.waitFor(() => {
      expect(session.active.relatedRecords.status).toBe("error");
    });
    if (session.active.relatedRecords.status === "error") {
      expect(session.active.relatedRecords.code).toBe("internal_error");
    }
  });

  it("restores history scoped to the persisted connection on hydrate", () => {
    const session = createPgSession();
    session.selectConnection(session.active.id, "orders");
    const snapshot = session.persistedSnapshot();

    const restored = createPgSession();
    restored.hydrate(snapshot, 0);
    expect(restored.active.activeDatabase).toBe("orders");
    expect(restored.active.history.boundDatabase).toBe("orders");
  });

  it("re-binds restored history when the engine map was empty at hydrate time", () => {
    const engines = new Map<number, string>();
    let n = 0;
    const session = new WorksheetSession({
      initialTargetId: 7,
      createId: () => `key-${++n}`,
      engineFor: (id) => engines.get(id),
    });
    session.hydrate(
      [{
        id: "w1",
        name: "W1",
        targetResourceId: 7,
        statement: "select 1",
        activeDatabase: "orders",
        activeSchema: "sales",
      }],
      7,
    );
    // Engine unknown at hydrate → history stays unscoped for now.
    expect(session.active.history.boundDatabase).toBeNull();

    engines.set(7, "postgresql");
    session.reconcileConnection(session.active.id, ["orders"]);
    expect(session.active.history.boundDatabase).toBe("orders");
  });

  function previewInput() {
    return {
      targetId: 7,
      database: "orders",
      schema: "sales",
      table: "orders",
      foreignKeys: [{
        name: "fk_tenant",
        columns: ["tenant_id"],
        referencedDatabase: "orders",
        referencedSchema: "core",
        referencedObject: "tenants",
        referencedColumns: ["id"],
        onUpdate: "cascade",
        onDelete: "restrict",
      }],
      foreignKeysTruncated: false,
    };
  }

  function pgNavResponse(rowCount = 0) {
    return {
      columns: [],
      rows: [],
      rowCount,
      context: { database: "orders", schema: "sales" },
    };
  }

  it("reuses the in-flight navigation attempt for a repeated identical intent — one key, one POST", async () => {
    let resolveNav: ((value: unknown) => void) | undefined;
    const signals: AbortSignal[] = [];
    const navigateRelated = vi.fn().mockImplementation(
      (_id: number, _req: unknown, opts?: { signal?: AbortSignal }) => {
        if (opts?.signal) signals.push(opts.signal);
        return new Promise((resolve) => {
          resolveNav = resolve;
        });
      },
    );
    const session = createPgSession({ navigateRelated });
    session.openPreview(previewInput());

    session.navigateRelated("fk_tenant", ["7"]);
    session.navigateRelated("fk_tenant", ["7"]);
    session.navigateRelated("fk_tenant", ["7"]);
    await vi.waitFor(() => expect(navigateRelated).toHaveBeenCalledTimes(1));

    // The attempt carries a real signal and is not aborted by the dedup.
    expect(signals[0]).toBeInstanceOf(AbortSignal);
    expect(signals[0]?.aborted).toBe(false);
    resolveNav?.(pgNavResponse());
    await vi.waitFor(() =>
      expect(session.active.relatedRecords.status).toBe("ready"),
    );
  });

  it("supersedes a different intent: aborts the old request and reads its keyed state back under the pinned scope", async () => {
    const signals: AbortSignal[] = [];
    const navigateRelated = vi.fn().mockImplementation(
      (_id: number, _req: unknown, opts?: { signal?: AbortSignal }) => {
        if (opts?.signal) signals.push(opts.signal);
        return new Promise(() => {});
      },
    );
    const listExecutions = vi.fn().mockImplementation(
      (_id: number, params?: { clientExecutionId?: string }) =>
        Promise.resolve({
          items: [historyExecution({ clientExecutionId: params?.clientExecutionId ?? null })],
          nextCursor: null,
        }),
    );
    const session = createPgSession({ navigateRelated, listExecutions });
    session.openPreview(previewInput());
    session.navigateRelated("fk_tenant", ["7"]);
    await vi.waitFor(() => expect(navigateRelated).toHaveBeenCalledTimes(1));
    const keyA = navigateRelated.mock.calls[0]![1].clientExecutionId;

    session.navigateRelated("fk_tenant", ["8"]);
    await vi.waitFor(() => expect(navigateRelated).toHaveBeenCalledTimes(2));
    const keyB = navigateRelated.mock.calls[1]![1].clientExecutionId;
    expect(keyB).not.toBe(keyA);
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);

    // The superseded keyed attempt is read back under its own key/database —
    // the old SQL is not pretended never to have run.
    await vi.waitFor(() =>
      expect(listExecutions).toHaveBeenCalledWith(
        7,
        expect.objectContaining({ clientExecutionId: keyA, database: "orders" }),
      ),
    );
    await vi.waitFor(() =>
      expect(session.active.cancellation.phase).toBe("resolved"),
    );
  });

  it("closing the panel aborts the in-flight navigation request", async () => {
    const signals: AbortSignal[] = [];
    const navigateRelated = vi.fn().mockImplementation(
      (_id: number, _req: unknown, opts?: { signal?: AbortSignal }) => {
        if (opts?.signal) signals.push(opts.signal);
        return new Promise(() => {});
      },
    );
    const listExecutions = vi.fn().mockResolvedValue({ items: [], nextCursor: null });
    const session = createPgSession({ navigateRelated, listExecutions });
    session.openPreview(previewInput());
    session.navigateRelated("fk_tenant", ["7"]);
    await vi.waitFor(() => expect(navigateRelated).toHaveBeenCalledTimes(1));

    session.closeRelatedRecords();
    expect(signals[0]?.aborted).toBe(true);
    expect(session.active.relatedRecords.status).toBe("idle");
    await vi.waitFor(() => expect(listExecutions).toHaveBeenCalled());
  });

  it("a context switch aborts a pending navigation without claiming an outcome", async () => {
    const signals: AbortSignal[] = [];
    const navigateRelated = vi.fn().mockImplementation(
      (_id: number, _req: unknown, opts?: { signal?: AbortSignal }) => {
        if (opts?.signal) signals.push(opts.signal);
        return new Promise(() => {});
      },
    );
    const session = createPgSession({ navigateRelated });
    session.openPreview(previewInput());
    session.navigateRelated("fk_tenant", ["7"]);
    await vi.waitFor(() => expect(navigateRelated).toHaveBeenCalledTimes(1));

    session.selectConnection(session.active.id, "billing");
    expect(signals[0]?.aborted).toBe(true);
    expect(session.active.relatedRecords.status).toBe("idle");
    expect(session.active.cancellation.phase).toBe("idle");
  });

  it("converts an execution_already_exists navigation rejection into a keyed state read — no re-POST, no new key", async () => {
    const navigateRelated = vi.fn().mockRejectedValue(
      new QueryExecuteError(409, "execution_already_exists", "already exists"),
    );
    const listExecutions = vi.fn().mockImplementation(
      (_id: number, params?: { clientExecutionId?: string }) =>
        Promise.resolve({
          items: [historyExecution({ clientExecutionId: params?.clientExecutionId ?? null })],
          nextCursor: null,
        }),
    );
    const session = createPgSession({ navigateRelated, listExecutions });
    session.openPreview(previewInput());
    session.navigateRelated("fk_tenant", ["7"]);
    await vi.waitFor(() =>
      expect(session.active.relatedRecords.status).toBe("error"),
    );
    const key = navigateRelated.mock.calls[0]![1].clientExecutionId;
    expect(navigateRelated).toHaveBeenCalledTimes(1);
    await vi.waitFor(() =>
      expect(session.active.cancellation.phase).toBe("resolved"),
    );
    expect(listExecutions).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ clientExecutionId: key, database: "orders" }),
    );
  });

  it("stops explicitly on client_execution_id_conflict — no probe, no retry", async () => {
    const navigateRelated = vi.fn().mockRejectedValue(
      new QueryExecuteError(409, "client_execution_id_conflict", "conflict"),
    );
    const listExecutions = vi.fn();
    const session = createPgSession({ navigateRelated, listExecutions });
    session.openPreview(previewInput());
    session.navigateRelated("fk_tenant", ["7"]);
    await vi.waitFor(() =>
      expect(session.active.relatedRecords.status).toBe("error"),
    );
    expect(navigateRelated).toHaveBeenCalledTimes(1);
    expect(listExecutions).not.toHaveBeenCalled();
    expect(session.active.cancellation.phase).toBe("idle");
  });

  it("drops a late superseded navigation response instead of overwriting the current intent", async () => {
    const resolvers: Array<(value: unknown) => void> = [];
    const navigateRelated = vi.fn().mockImplementation(
      () => new Promise((resolve) => resolvers.push(resolve)),
    );
    const session = createPgSession({ navigateRelated });
    session.openPreview(previewInput());
    session.navigateRelated("fk_tenant", ["7"]);
    await vi.waitFor(() => expect(navigateRelated).toHaveBeenCalledTimes(1));
    session.navigateRelated("fk_tenant", ["8"]);
    await vi.waitFor(() => expect(navigateRelated).toHaveBeenCalledTimes(2));

    resolvers[1]?.(pgNavResponse(2));
    await vi.waitFor(() =>
      expect(session.active.relatedRecords.status).toBe("ready"),
    );
    if (session.active.relatedRecords.status === "ready") {
      expect(session.active.relatedRecords.response.rowCount).toBe(2);
    }
    resolvers[0]?.(pgNavResponse(1));
    await Promise.resolve();
    if (session.active.relatedRecords.status === "ready") {
      expect(session.active.relatedRecords.response.rowCount).toBe(2);
    }
  });

  it("converts an execution_already_exists execute rejection into a keyed state read", async () => {
    const execute = vi.fn().mockRejectedValue(
      new QueryExecuteError(409, "execution_already_exists", "already exists"),
    );
    const listExecutions = vi.fn().mockImplementation(
      (_id: number, params?: { clientExecutionId?: string }) =>
        Promise.resolve({
          items: [historyExecution({ clientExecutionId: params?.clientExecutionId ?? null })],
          nextCursor: null,
        }),
    );
    const session = createPgSession({ execute, listExecutions });
    session.selectConnection(session.active.id, "orders");
    session.selectSchema(session.active.id, "sales");
    session.editStatement("select 1");
    await session.run();

    expect(execute).toHaveBeenCalledTimes(1);
    expect(session.active.error).toBeNull();
    await vi.waitFor(() =>
      expect(session.active.cancellation.phase).toBe("resolved"),
    );
    const key = execute.mock.calls[0]![1].clientExecutionId;
    expect(listExecutions).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ clientExecutionId: key, database: "orders" }),
    );
  });

  it("aborts a pending probe read on context switch and leaves nothing stuck", async () => {
    vi.useFakeTimers();
    try {
      let executeSignal: AbortSignal | undefined;
      const execute = vi.fn().mockImplementation(
        (_id: number, _req: unknown, opts?: { signal?: AbortSignal }) => {
          executeSignal = opts?.signal;
          return new Promise((_resolve, reject) =>
            opts?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          );
        },
      );
      const probeSignals: AbortSignal[] = [];
      const listExecutions = vi.fn().mockImplementation(
        (_id: number, params?: { signal?: AbortSignal }) => {
          if (params?.signal) probeSignals.push(params.signal);
          return new Promise(() => {});
        },
      );
      const session = createPgSession({ execute, listExecutions });
      session.selectConnection(session.active.id, "orders");
      session.selectSchema(session.active.id, "sales");
      session.editStatement("select 1");
      const running = session.run();
      await vi.advanceTimersByTimeAsync(0);
      session.cancel();
      await vi.advanceTimersByTimeAsync(0);
      expect(listExecutions).toHaveBeenCalledTimes(1);

      session.selectConnection(session.active.id, "billing");
      await vi.advanceTimersByTimeAsync(0);
      expect(probeSignals[0]?.aborted).toBe(true);
      expect(session.active.cancellation.phase).toBe("idle");
      expect(executeSignal?.aborted).toBe(true);
      session.dispose();
      await running.catch(() => {});
    } finally {
      vi.useRealTimers();
    }
  });

  it("a hanging GET consumes the shared probe window and resolves unknown", async () => {
    vi.useFakeTimers();
    try {
      const execute = vi.fn().mockImplementation(
        (_id: number, _req: unknown, opts?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            opts?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      );
      const probeSignals: AbortSignal[] = [];
      const listExecutions = vi.fn().mockImplementation(
        (_id: number, params?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            if (params?.signal) probeSignals.push(params.signal);
            params?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
          }),
      );
      const session = createPgSession({ execute, listExecutions });
      session.selectConnection(session.active.id, "orders");
      session.selectSchema(session.active.id, "sales");
      session.editStatement("select 1");
      const running = session.run();
      await vi.advanceTimersByTimeAsync(0);
      session.cancel();
      await running.catch(() => {});

      // One GET holds the whole window: no fresh per-poll budget.
      await vi.advanceTimersByTimeAsync(11_000);
      expect(listExecutions).toHaveBeenCalledTimes(1);
      expect(probeSignals[0]?.aborted).toBe(true);
      await vi.advanceTimersByTimeAsync(0);
      expect(session.active.cancellation.phase).toBe("resolved");
      if (session.active.cancellation.phase === "resolved") {
        expect(session.active.cancellation.outcome).toEqual({ kind: "unknown" });
      }
      session.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a running claim followed by a deadline-interrupted read resolves unknown, not stale running", async () => {
    vi.useFakeTimers();
    try {
      const execute = vi.fn().mockImplementation(
        (_id: number, _req: unknown, opts?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            opts?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      );
      let getCalls = 0;
      const listExecutions = vi.fn().mockImplementation(
        (_id: number, params?: { signal?: AbortSignal; clientExecutionId?: string }) => {
          getCalls += 1;
          if (getCalls === 1) {
            // GET1 completes inside the window: a still-running claim.
            return Promise.resolve({
              items: [{
                kind: "claim" as const,
                clientExecutionId: params?.clientExecutionId ?? null,
                status: "running",
              }],
              nextCursor: null,
            });
          }
          // GET2 never answers — only the shared deadline can abort it.
          return new Promise((_resolve, reject) =>
            params?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          );
        },
      );
      const session = createPgSession({ execute, listExecutions });
      session.selectConnection(session.active.id, "orders");
      session.selectSchema(session.active.id, "sales");
      session.editStatement("select 1");
      const running = session.run();
      await vi.advanceTimersByTimeAsync(0);
      session.cancel();
      await running.catch(() => {});

      await vi.advanceTimersByTimeAsync(0);
      expect(listExecutions).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(400);
      expect(listExecutions).toHaveBeenCalledTimes(2);

      // The second read dies on the shared deadline without producing a
      // current state — the stale GET1 `running` must not be reused as this
      // round's conclusion.
      await vi.advanceTimersByTimeAsync(11_000);
      await vi.advanceTimersByTimeAsync(0);
      expect(session.active.cancellation.phase).toBe("resolved");
      if (session.active.cancellation.phase === "resolved") {
        expect(session.active.cancellation.outcome).toEqual({ kind: "unknown" });
      }
      session.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a deadline-interrupted backoff wait keeps the last completed read (running), unlike a killed in-flight GET", async () => {
    vi.useFakeTimers();
    try {
      const execute = vi.fn().mockImplementation(
        (_id: number, _req: unknown, opts?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            opts?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      );
      const listExecutions = vi.fn().mockImplementation(
        (_id: number, params?: { clientExecutionId?: string }) =>
          Promise.resolve({
            items: [{
              kind: "claim" as const,
              clientExecutionId: params?.clientExecutionId ?? null,
              status: "running",
            }],
            nextCursor: null,
          }),
      );
      const session = createPgSession({ execute, listExecutions });
      session.selectConnection(session.active.id, "orders");
      session.selectSchema(session.active.id, "sales");
      session.editStatement("select 1");
      const running = session.run();
      await vi.advanceTimersByTimeAsync(0);
      session.cancel();
      await running.catch(() => {});

      // GETs keep answering running; the deadline fires while the last
      // backoff wait is in flight. Unlike an interrupted READ, an interrupted
      // wait lost no observation — the last completed read is still the
      // honest conclusion (the normal continuous-running control).
      await vi.advanceTimersByTimeAsync(6_000);
      expect(session.active.cancellation.phase).toBe("requested");
      await vi.advanceTimersByTimeAsync(5_100);
      await vi.advanceTimersByTimeAsync(0);
      expect(session.active.cancellation.phase).toBe("resolved");
      if (session.active.cancellation.phase === "resolved") {
        expect(session.active.cancellation.outcome).toEqual({ kind: "running" });
      }
      session.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a terminal row observed before the deadline is never downgraded by a later read failure", async () => {
    vi.useFakeTimers();
    try {
      const execute = vi.fn().mockImplementation(
        (_id: number, _req: unknown, opts?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            opts?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      );
      let getCalls = 0;
      const listExecutions = vi.fn().mockImplementation(
        (_id: number, params?: { clientExecutionId?: string }) => {
          getCalls += 1;
          if (getCalls === 1) {
            return Promise.resolve({
              items: [{
                kind: "claim" as const,
                clientExecutionId: params?.clientExecutionId ?? null,
                status: "running",
              }],
              nextCursor: null,
            });
          }
          return Promise.resolve({
            items: [historyExecution({ clientExecutionId: params?.clientExecutionId ?? null })],
            nextCursor: null,
          });
        },
      );
      const session = createPgSession({ execute, listExecutions });
      session.selectConnection(session.active.id, "orders");
      session.selectSchema(session.active.id, "sales");
      session.editStatement("select 1");
      const running = session.run();
      await vi.advanceTimersByTimeAsync(0);
      session.cancel();
      await running.catch(() => {});
      await vi.advanceTimersByTimeAsync(400);

      await vi.waitFor(() =>
        expect(session.active.cancellation.phase).toBe("resolved"),
      );
      if (session.active.cancellation.phase === "resolved") {
        expect(session.active.cancellation.outcome).toEqual({
          kind: "terminal",
          status: "cancelled",
          remoteState: "stopped",
        });
      }
      session.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("aborts a backoff wait when the session is disposed mid-probe", async () => {
    vi.useFakeTimers();
    try {
      const execute = vi.fn().mockImplementation(
        (_id: number, _req: unknown, opts?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            opts?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      );
      const listExecutions = vi.fn().mockImplementation(
        (_id: number, params?: { clientExecutionId?: string }) =>
          Promise.resolve({
            items: [{
              kind: "claim" as const,
              clientExecutionId: params?.clientExecutionId ?? null,
              status: "running",
            }],
            nextCursor: null,
          }),
      );
      const session = createPgSession({ execute, listExecutions });
      session.selectConnection(session.active.id, "orders");
      session.selectSchema(session.active.id, "sales");
      session.editStatement("select 1");
      const running = session.run();
      await vi.advanceTimersByTimeAsync(0);
      session.cancel();
      await running.catch(() => {});
      await vi.advanceTimersByTimeAsync(0);
      expect(listExecutions).toHaveBeenCalledTimes(1);

      // Disposal during the 400ms backoff: no further polls ever happen.
      session.dispose();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(listExecutions).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a superseded probe cannot overwrite the newer attempt's outcome", async () => {
    vi.useFakeTimers();
    try {
      const executeSignals: AbortSignal[] = [];
      const execute = vi.fn().mockImplementation(
        (_id: number, _req: unknown, opts?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            if (opts?.signal) executeSignals.push(opts.signal);
            opts?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
          }),
      );
      const probeSignals: AbortSignal[] = [];
      const pendingGet = new Promise<never>(() => {});
      let getCalls = 0;
      const listExecutions = vi.fn().mockImplementation(
        (_id: number, params?: { signal?: AbortSignal; clientExecutionId?: string }) => {
          if (params?.signal) probeSignals.push(params.signal);
          getCalls += 1;
          if (getCalls === 1) return pendingGet;
          return Promise.resolve({
            items: [historyExecution({ clientExecutionId: params?.clientExecutionId ?? null })],
            nextCursor: null,
          });
        },
      );
      const session = createPgSession({ execute, listExecutions });
      session.selectConnection(session.active.id, "orders");
      session.selectSchema(session.active.id, "sales");
      session.editStatement("select 1");

      const first = session.run();
      await vi.advanceTimersByTimeAsync(0);
      session.cancel();
      await first.catch(() => {});
      await vi.advanceTimersByTimeAsync(0);
      expect(listExecutions).toHaveBeenCalledTimes(1);

      // A second run + cancel supersedes the first probe.
      session.editStatement("select 2");
      const second = session.run();
      await vi.advanceTimersByTimeAsync(0);
      session.cancel();
      await second.catch(() => {});
      await vi.advanceTimersByTimeAsync(0);

      // The old probe's pending read was aborted when the new probe took over.
      expect(probeSignals[0]?.aborted).toBe(true);
      const keyB = execute.mock.calls[1]![1].clientExecutionId;
      await vi.waitFor(() =>
        expect(session.active.cancellation.phase).toBe("resolved"),
      );
      if (session.active.cancellation.phase === "resolved") {
        expect(session.active.cancellation.key).toBe(keyB);
        expect(session.active.cancellation.outcome).toEqual({
          kind: "terminal",
          status: "cancelled",
          remoteState: "stopped",
        });
      }
      session.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("refreshCancellation re-reads a resolved non-terminal outcome under the same key", async () => {
    vi.useFakeTimers();
    try {
      const execute = vi.fn().mockImplementation(
        (_id: number, _req: unknown, opts?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            opts?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      );
      let terminal = false;
      const listExecutions = vi.fn().mockImplementation(
        (_id: number, params?: { clientExecutionId?: string }) =>
          Promise.resolve({
            items: [
              terminal
                ? historyExecution({ clientExecutionId: params?.clientExecutionId ?? null })
                : {
                    kind: "claim" as const,
                    clientExecutionId: params?.clientExecutionId ?? null,
                    status: "running",
                  },
            ],
            nextCursor: null,
          }),
      );
      const session = createPgSession({ execute, listExecutions });
      session.selectConnection(session.active.id, "orders");
      session.selectSchema(session.active.id, "sales");
      session.editStatement("select 1");
      const running = session.run();
      await vi.advanceTimersByTimeAsync(0);
      session.cancel();
      await running.catch(() => {});
      await vi.advanceTimersByTimeAsync(11_000);

      expect(session.active.cancellation.phase).toBe("resolved");
      if (session.active.cancellation.phase === "resolved") {
        expect(session.active.cancellation.outcome).toEqual({ kind: "running" });
      }

      terminal = true;
      session.refreshCancellation();
      expect(session.active.cancellation.phase).toBe("requested");
      await vi.advanceTimersByTimeAsync(0);
      expect(session.active.cancellation.phase).toBe("resolved");
      if (session.active.cancellation.phase === "resolved") {
        expect(session.active.cancellation.outcome).toEqual({
          kind: "terminal",
          status: "cancelled",
          remoteState: "stopped",
        });
      }
      session.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("WorksheetSession generated naming", () => {
  it("resumes after the largest generated suffix on sparse hydrate", () => {
    const session = createSession();
    session.hydrate(
      [
        { id: "worksheet-10-a", name: "Worksheet 10", targetResourceId: 1, statement: "select 1", activeDatabase: null },
        { id: "worksheet-12-b", name: "Worksheet 12", targetResourceId: 1, statement: "select 2", activeDatabase: null },
      ],
      1,
    );

    expect(session.add(1)?.name).toBe("Worksheet 13");
  });

  it("does not collide with a custom title that resembles a generated name", () => {
    const session = createSession();
    session.hydrate(
      [
        { id: "saved-abc", name: "Worksheet 13", targetResourceId: 1, statement: "select 1", activeDatabase: null },
      ],
      1,
    );

    expect(session.add(1)?.name).toBe("Worksheet 14");
    expect(new Set(session.list.map((ws) => ws.name)).size).toBe(session.list.length);
  });

  it("does not collide when only the generated id suffix is high", () => {
    const session = createSession();
    session.hydrate(
      [
        { id: "worksheet-13-xyz", name: "Custom draft", targetResourceId: 1, statement: "select 1", activeDatabase: null },
      ],
      1,
    );

    expect(session.add(1)?.name).toBe("Worksheet 14");
  });

  it("keeps the counter monotonic after closing a worksheet", () => {
    const session = createSession();
    const second = session.add(1)!;
    const third = session.add(1)!;
    expect(second.name).toBe("Worksheet 2");
    expect(third.name).toBe("Worksheet 3");

    session.close(third.id);
    expect(session.add(1)?.name).toBe("Worksheet 4");
  });

  it("honors injected localized worksheet and preview name callbacks", () => {
    const session = new WorksheetSession({
      initialTargetId: 1,
      createId: (() => { let n = 0; return () => `id-${++n}`; })(),
      worksheetName: (index) => `工作表 ${index}`,
      previewName: (table) => `预览：${table}`,
    });

    expect(session.active.name).toBe("工作表 1");
    expect(session.add(1)?.name).toBe("工作表 2");

    session.openPreview({
      targetId: 1,
      database: "labdb",
      table: "orders",
      foreignKeys: [],
      foreignKeysTruncated: false,
    });
    expect(session.active.name).toBe("预览：orders");
  });

  it("never rewrites persisted or user-entered names", () => {
    const session = createSession();
    session.hydrate(
      [
        { id: "saved-abc", name: "My custom sheet", targetResourceId: 1, statement: "select 1", activeDatabase: null },
      ],
      1,
    );
    expect(session.active.name).toBe("My custom sheet");

    session.rename(session.active.id, "Renamed sheet");
    expect(session.active.name).toBe("Renamed sheet");
  });

  it("ignores an unsafe-integer custom title when seeding the counter", () => {
    const session = createSession();
    session.hydrate(
      [
        { id: "custom-huge", name: "Worksheet 99999999999999999999", targetResourceId: 1, statement: "select 1", activeDatabase: null },
      ],
      1,
    );
    expect(session.active.name).toBe("Worksheet 99999999999999999999");

    const added = session.add(1);
    expect(added).not.toBeNull();
    expect(added!.name).toBe("Worksheet 2");
    expect(session.list.some((ws) => ws.name === "Worksheet 99999999999999999999")).toBe(true);
  });

  it("keeps names unique across sparse hydrate, add, close, reload, and add again (UX-01)", () => {
    const firstSession = createSession();
    firstSession.hydrate(
      [
        { id: "ws-sparse-a", name: "Worksheet 10", targetResourceId: 1, statement: "select 10", activeDatabase: null },
        { id: "ws-sparse-b", name: "Worksheet 12", targetResourceId: 1, statement: "select 12", activeDatabase: null },
      ],
      1,
    );

    const addedBeforeReload = firstSession.add(1);
    expect(addedBeforeReload?.name).toBe("Worksheet 13");
    firstSession.close("ws-sparse-b");
    expect(firstSession.list.map((ws) => ws.name)).toEqual(["Worksheet 10", "Worksheet 13"]);

    // Simulate reload by hydrating a brand-new session from the persisted snapshot.
    const reloadedSession = createSession();
    reloadedSession.hydrate(firstSession.persistedSnapshot(), 1);
    const addedAfterReload = reloadedSession.add(1);
    expect(addedAfterReload?.name).toBe("Worksheet 14");

    // Closing the newly added tab and adding again stays monotonic and collision-free.
    reloadedSession.close(addedAfterReload!.id);
    const addedAfterClose = reloadedSession.add(1);
    expect(addedAfterClose?.name).toBe("Worksheet 15");
    expect(new Set(reloadedSession.list.map((ws) => ws.name)).size).toBe(reloadedSession.list.length);
  });

  it("never collides when a user manually renames an existing tab to the next generated title", () => {
    const session = createSession();
    session.hydrate(
      [
        { id: "ws-a", name: "Worksheet 10", targetResourceId: 1, statement: "select 10", activeDatabase: null },
        { id: "ws-b", name: "Worksheet 12", targetResourceId: 1, statement: "select 12", activeDatabase: null },
      ],
      1,
    );

    // User manually types "worksheet 13" (even with different casing) before adding.
    session.rename("ws-a", "worksheet 13");
    const next = session.add(1);
    expect(next?.name).toBe("Worksheet 14");
    expect(
      new Set(session.list.map((ws) => ws.name.trim().toLowerCase())).size,
    ).toBe(session.list.length);
  });

  it("handles sparse localized prefixes and preserves user-authored titles across locale switches", () => {
    let locale: "zh-CN" | "en" = "zh-CN";
    let idSeq = 0;
    const session = new WorksheetSession({
      initialTargetId: 1,
      createId: () => `loc-${++idSeq}`,
      worksheetName: (index) => (locale === "zh-CN" ? `工作表 ${index}` : `Worksheet ${index}`),
      previewName: (table) => (locale === "zh-CN" ? `预览：${table}` : `Preview: ${table}`),
    });

    session.hydrate(
      [
        { id: "cn-10", name: "工作表 10", targetResourceId: 1, statement: "select 10", activeDatabase: null },
        { id: "cn-12", name: "工作表 12", targetResourceId: 1, statement: "select 12", activeDatabase: null },
        { id: "custom-1", name: "Orders audit", targetResourceId: 1, statement: "select 1", activeDatabase: null },
      ],
      1,
    );

    expect(session.add(1)?.name).toBe("工作表 13");

    // Switch locale to English: existing Chinese and user-authored titles remain untouched,
    // while new auto-generated tabs continue monotonically beyond the highest suffix.
    locale = "en";
    expect(session.add(1)?.name).toBe("Worksheet 14");
    expect(session.list.map((ws) => ws.name)).toEqual([
      "工作表 10",
      "工作表 12",
      "Orders audit",
      "工作表 13",
      "Worksheet 14",
    ]);

    // Custom non-built-in localized template (e.g. French) is also parsed dynamically.
    const frenchSession = new WorksheetSession({
      initialTargetId: 1,
      createId: () => `fr-${++idSeq}`,
      worksheetName: (index) => `Feuille ${index}`,
    });
    frenchSession.hydrate(
      [
        { id: "fr-a", name: "Feuille 10", targetResourceId: 1, statement: "select 1", activeDatabase: null },
        { id: "fr-b", name: "Feuille 12", targetResourceId: 1, statement: "select 2", activeDatabase: null },
      ],
      1,
    );
    expect(frenchSession.add(1)?.name).toBe("Feuille 13");
  });

  it("deduplicates repeated table preview worksheet titles", () => {
    const session = createSession();
    const previewInput = {
      targetId: 1,
      database: "labdb",
      table: "orders",
      foreignKeys: [],
      foreignKeysTruncated: false,
    };

    session.openPreview(previewInput);
    expect(session.active.name).toBe("Preview: orders");

    session.openPreview(previewInput);
    expect(session.active.name).toBe("Preview: orders (2)");

    session.openPreview(previewInput);
    expect(session.active.name).toBe("Preview: orders (3)");
    expect(new Set(session.list.map((ws) => ws.name)).size).toBe(session.list.length);
  });
});

describe("WorksheetSession run scope", () => {
  it("sends the resolved scope instead of the whole draft", async () => {
    const execute = vi.fn().mockResolvedValue(emptyResult());
    const session = createSession({ execute });
    session.editStatement("SELECT 1;\nSELECT 2;");
    await session.run("SELECT 2;");
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0][1].statement).toBe("SELECT 2;");
    // WHY: executedStatement is the scope Run resolved; the draft is the
    // editor's content and stays untouched.
    expect(session.active.executedStatement).toBe("SELECT 2;");
    expect(session.active.statement).toBe("SELECT 1;\nSELECT 2;");
  });

  it("sends a scope-free run byte-identically to the draft", async () => {
    const execute = vi.fn().mockResolvedValue(emptyResult());
    const session = createSession({ execute });
    session.editStatement("  SELECT 1;  ");
    await session.run();
    expect(execute.mock.calls[0][1].statement).toBe("  SELECT 1;  ");
    expect(session.active.executedStatement).toBe("  SELECT 1;  ");
  });

  it("re-sends the executed statement on nextPage even after the draft is edited", async () => {
    const execute = vi.fn().mockResolvedValue(emptyResult());
    const session = createSession({ execute });
    session.editStatement("SELECT 1;\nSELECT 2;");
    await session.run("SELECT 2;");
    session.patchActive({
      resultPagination: { page: 1, pageSize: 10, hasNextPage: true, hasPreviousPage: false },
    });
    session.editStatement("SELECT 9;\nSELECT 2;");
    await session.nextPage();
    // WHY: paging continues the original execution; the edited draft must not
    // leak into a paged request.
    expect(execute.mock.calls[1][1].statement).toBe("SELECT 2;");
    expect(execute.mock.calls[1][1].pagination).toEqual({ page: 2, pageSize: 10 });
  });

  it("keeps the delivered statement for paging when a newer Run is cancelled", async () => {
    const pageOne = emptyResult({
      executionId: 11,
      pagination: { page: 1, pageSize: 10, hasNextPage: true, hasPreviousPage: false },
    });
    const execute = vi
      .fn()
      .mockResolvedValueOnce(pageOne)
      .mockImplementationOnce(
        (_id: number, _req: unknown, opts?: { signal?: AbortSignal }) =>
          new Promise<QueryExecuteResponse>((_resolve, reject) =>
            opts?.signal?.addEventListener("abort", () =>
              reject(new DOMException("The operation was aborted.", "AbortError")),
            ),
          ),
      )
      .mockResolvedValueOnce(
        emptyResult({
          executionId: 12,
          pagination: { page: 2, pageSize: 10, hasNextPage: false, hasPreviousPage: true },
        }),
      );
    const session = createSession({ execute });
    session.editStatement("SELECT 1;\nSELECT 2;");

    await session.run("SELECT 1;");
    expect(session.active.result?.executionId).toBe(11);

    // Run B resolves a different scope but is cancelled before delivery: its
    // statement must not replace the one bound to the result still on screen.
    const runB = session.run("SELECT 2;");
    await vi.waitFor(() => expect(execute).toHaveBeenCalledTimes(2));
    session.cancel();
    await runB;

    expect(session.active.result?.executionId).toBe(11);
    expect(session.active.executedStatement).toBe("SELECT 1;");

    await session.nextPage();
    expect(execute).toHaveBeenCalledTimes(3);
    expect(execute.mock.calls[2][1].statement).toBe("SELECT 1;");
    expect(execute.mock.calls[2][1].pagination).toEqual({ page: 2, pageSize: 10 });
  });

  it("clears the executed statement when the worksheet content is replaced", async () => {
    const execute = vi.fn().mockResolvedValue(emptyResult());
    const session = createSession({ execute });
    session.editStatement("SELECT 1;\nSELECT 2;");
    await session.run("SELECT 2;");
    session.replaceStatement("SELECT 3");
    expect(session.active.executedStatement).toBeNull();
  });

  it("explains the resolved scope, not the whole draft", async () => {
    const explain = vi.fn().mockResolvedValue({
      targetResourceId: 1,
      engine: "mysql",
      formatVersion: 1,
      nodes: [],
      risks: [],
      truncated: false,
    });
    const session = createSession({ explain });
    session.editStatement("SELECT 1;\nSELECT 2;");
    await session.explain("SELECT 2;");
    expect(explain).toHaveBeenCalledTimes(1);
    expect(explain.mock.calls[0][1].statement).toBe("SELECT 2;");
    expect(session.active.explain.statementIdentity).toBe("SELECT 2;");
  });

  it("routes a template-bound run through the template port regardless of an editor scope", async () => {
    const execute = vi.fn();
    const executeTemplate = vi.fn().mockResolvedValue(emptyResult());
    const session = createSession({ execute, executeTemplate });
    session.loadSavedStatement(savedStatement());
    session.setParameterValue("status", "open");
    // The shell resolves no scope for template-bound worksheets; even if a
    // caller passed one, execution must stay on the template route.
    await session.run("SELECT arbitrary");
    expect(executeTemplate).toHaveBeenCalledTimes(1);
    expect(execute).not.toHaveBeenCalled();
  });
});

describe("WorksheetSession database scope", () => {
  const plan = {
    targetResourceId: 1,
    engine: "mysql",
    formatVersion: 1,
    nodes: [{ id: "n1", operation: "table_access", access: "full_scan", relation: "orders" }],
    risks: [],
    truncated: false,
  };

  it.each(["before", "after"])("keeps the failed run's scope when the database changes %s the failure", async (timing) => {
    const failure = new QueryExecuteError(408, "query_timeout", "Query timed out");
    const attempt = Promise.withResolvers<QueryExecuteResponse>();
    const execute = vi.fn().mockReturnValueOnce(attempt.promise).mockResolvedValueOnce(emptyResult());
    const session = createSession({ execute });
    session.editStatement("SELECT 1");
    session.setActiveDatabase("alpha");

    const running = session.run();
    expect(execute).toHaveBeenCalledTimes(1);
    if (timing === "before") session.setActiveDatabase("beta");
    attempt.reject(failure);
    await running;
    if (timing === "after") session.setActiveDatabase("beta");

    expect(session.active.activeDatabase).toBe("beta");
    expect(session.active.error).toBe(failure);
    expect(session.active.errorScope).toEqual({ database: "alpha", schema: null });

    await session.run();
    expect(session.active.result).toEqual(emptyResult());
    expect(session.active.error).toBeNull();
    expect(session.active.errorScope).toBeNull();
  });

  it("drops a ready Explain plan when the active database changes", async () => {
    const explain = vi.fn().mockResolvedValue(plan);
    const session = createSession({ explain });
    session.editStatement("SELECT 1");
    session.setActiveDatabase("db_a");
    await session.explain();
    expect(session.active.explain.status).toBe("ready");

    session.setActiveDatabase("db_b");

    expect(session.active.activeDatabase).toBe("db_b");
    expect(session.active.explain).toMatchObject({
      status: "idle",
      response: null,
      statementIdentity: null,
      targetId: null,
    });
  });

  it("keeps the plan when the same database is re-selected", async () => {
    const explain = vi.fn().mockResolvedValue(plan);
    const session = createSession({ explain });
    session.editStatement("SELECT 1");
    session.setActiveDatabase("db_a");
    await session.explain();
    const generation = session.active.explain.requestGeneration;

    session.setActiveDatabase("db_a");

    expect(session.active.explain.status).toBe("ready");
    expect(session.active.explain.requestGeneration).toBe(generation);
  });
});
