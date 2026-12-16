import { useSyncExternalStore } from "react";
import type { EditorState } from "@codemirror/state";
import {
  DEFAULT_PAGE_SIZE,
  DEFAULT_QUERY_MAX_ROWS,
} from "@/lib/query-editor-preferences";
import { workspaceSnapshotFits } from "@/lib/worksheet-sql-file";
import type {
  ExecutionHistoryId,
  QueryExecutionFilter,
} from "@/types/query-execution";
import type { ForeignKeyDetail } from "@/types/query-schema";
import type {
  QuerySavedStatementParameterDefinition,
  QuerySavedStatementRecord,
} from "@/types/query-saved-statement";
import type { QueryWorkspaceWorksheet } from "@/types/query-workspace";

import { runSelectedWorksheetSqlBatch } from "./batch";
import {
  abortWorksheetInflight,
  abortWorksheetNavAttempt,
  cancelActiveWorksheet,
  discardWorksheetBatch,
  disposeSessionRequests,
  probeWorksheetExecutionState,
  refreshActiveCancellation,
} from "./cancellation";
import {
  applyWorksheetFormat,
  editWorksheetStatement,
  editWorksheetStatementById,
  loadWorksheetSavedStatement,
  reconcileWorksheetConnection,
  replaceWorksheetStatement,
  retargetWorksheet,
  selectWorksheetConnection,
  selectWorksheetSchema,
  setWorksheetActiveDatabase,
  setWorksheetParameterValue,
} from "./draft";
import {
  changeWorksheetPageSize,
  explainActiveWorksheet,
  nextWorksheetPage,
  previousWorksheetPage,
  runActiveWorksheet,
} from "./execution";
import {
  closeWorksheetRelatedRecords,
  loadMoreWorksheetHistory,
  navigateWorksheetRelated,
  refreshWorksheetHistory,
} from "./history-and-navigation";
import {
  buildPreviewStatement,
  createHistoryState,
  createWorksheetRecord,
  defaultPorts,
  defaultStatementForEngine,
  hydrateWorksheets,
  invalidateExplainState,
  maxGeneratedNameSuffix,
  toPersistedWorksheet,
} from "./state";
import {
  INITIAL_WORKSHEET_ID,
  MAX_WORKSHEETS,
  type ActiveBatch,
  type InflightAttempt,
  type NavAttempt,
  type ProbeAttempt,
  type SessionRuntime,
  type Worksheet,
  type WorksheetBatchResult,
  type WorksheetSessionOptions,
  type WorksheetSessionPorts,
} from "./types";

export class WorksheetSession {
  private worksheets: Worksheet[];
  private activeWorksheetId: string;
  private readonly listeners = new Set<() => void>();
  private version = 0;
  private readonly ports: WorksheetSessionPorts;
  private readonly createId: () => string;
  private readonly clickHousePagingFor: (targetId: number) => boolean;
  private readonly generationFor: (targetId: number) => string | undefined;
  private readonly engineFor: (targetId: number) => string | undefined;
  private readonly defaultSchemaFor: (targetId: number, database: string | null) => string | null;
  private readonly inflight = new Map<string, InflightAttempt>();
  private batch: ActiveBatch | null = null;
  private readonly navInflight = new Map<string, NavAttempt>();
  private readonly probes = new Map<string, ProbeAttempt>();
  private nextIndex: number;
  private readonly worksheetName: (index: number) => string;
  private readonly previewName: (table: string) => string;
  private readonly runtime: SessionRuntime;

  constructor(options: WorksheetSessionOptions) {
    this.ports = { ...defaultPorts, ...options.ports };
    this.createId = options.createId ?? (() => crypto.randomUUID());
    this.clickHousePagingFor = options.clickHousePagingFor ?? (() => false);
    this.generationFor = options.generationFor ?? (() => undefined);
    this.engineFor = options.engineFor ?? (() => undefined);
    this.defaultSchemaFor = options.defaultSchemaFor ?? (() => null);
    this.worksheetName = options.worksheetName ?? ((index) => `Worksheet ${index}`);
    this.previewName = options.previewName ?? ((table) => `Preview: ${table}`);
    this.nextIndex = 1;
    this.activeWorksheetId = INITIAL_WORKSHEET_ID;
    this.worksheets = [
      createWorksheetRecord(
        INITIAL_WORKSHEET_ID,
        this.worksheetName(1),
        options.initialTargetId,
        "req-initial",
        options.initialMaxRows ?? DEFAULT_QUERY_MAX_ROWS,
        options.initialPageSize ?? DEFAULT_PAGE_SIZE,
        this.defaultStatementFor(options.initialTargetId),
      ),
    ];
    this.runtime = {
      ports: this.ports,
      createId: this.createId,
      clickHousePagingFor: this.clickHousePagingFor,
      generationFor: this.generationFor,
      engineFor: this.engineFor,
      defaultSchemaFor: this.defaultSchemaFor,
      inflight: this.inflight,
      navInflight: this.navInflight,
      probes: this.probes,
      isPostgres: (targetId) => this.isPostgres(targetId),
      getWorksheet: (worksheetId) => this.worksheets.find((ws) => ws.id === worksheetId),
      getActive: () => this.active,
      getActiveId: () => this.activeWorksheetId,
      getBatch: () => this.batch,
      setBatch: (batch) => {
        this.batch = batch;
      },
      patch: (worksheetId, patch) => this.patch(worksheetId, patch),
      guardedPatch: (worksheetId, requestId, patch) =>
        this.guardedPatch(worksheetId, requestId, patch),
      notify: () => this.notify(),
      discardBatch: (worksheetId) => discardWorksheetBatch(this.runtime, worksheetId),
      abortInflight: (worksheetId) => abortWorksheetInflight(this.runtime, worksheetId),
      abortNavAttempt: (worksheetId, readBack) =>
        abortWorksheetNavAttempt(this.runtime, worksheetId, readBack),
      probeExecutionState: (worksheetId, requestId, targetId, database, key) =>
        probeWorksheetExecutionState(this.runtime, worksheetId, requestId, targetId, database, key),
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): number {
    return this.version;
  }

  get list(): readonly Worksheet[] {
    return this.worksheets;
  }

  get activeId(): string {
    return this.activeWorksheetId;
  }

  get active(): Worksheet {
    return this.worksheets.find((ws) => ws.id === this.activeWorksheetId) ?? this.worksheets[0]!;
  }

  get activeBatch(): WorksheetBatchResult | null {
    return this.batch?.worksheetId === this.activeWorksheetId ? this.batch.state : null;
  }

  activate(worksheetId: string): void {
    if (worksheetId === this.activeWorksheetId) return;
    const discardedBatch = this.runtime.discardBatch(this.activeWorksheetId);
    this.worksheets = this.worksheets.map((ws) =>
      ws.id === this.activeWorksheetId
        ? {
            ...ws,
            parameterValues: {},
            templateFieldErrors: {},
            ...(discardedBatch ? { isExecuting: false, cancellation: { phase: "idle" } } : {}),
          }
        : ws,
    );
    this.activeWorksheetId = worksheetId;
    this.notify();
  }

  add(targetResourceId: number): Worksheet | null {
    const next = this.newWorksheet(targetResourceId);
    return next ? this.appendWorksheet(next.worksheet, next.index) : null;
  }

  /**
   * Append a new worksheet without activating it or discarding the active
   * worksheet's in-flight batch, template inputs, or field errors.
   */
  addBackground(targetResourceId: number): Worksheet | null {
    const next = this.newWorksheet(targetResourceId);
    if (!next) return null;
    this.nextIndex = next.index;
    this.worksheets = [...this.worksheets, next.worksheet];
    this.notify();
    return next.worksheet;
  }

  private hasWorksheetName(candidate: string, excludeId?: string): boolean {
    const normalized = candidate.trim().toLowerCase();
    return this.worksheets.some(
      (ws) => ws.id !== excludeId && ws.name.trim().toLowerCase() === normalized,
    );
  }

  private newWorksheet(
    targetResourceId: number,
  ): { worksheet: Worksheet; index: number } | null {
    if (this.worksheets.length >= MAX_WORKSHEETS) return null;
    let index = Math.max(
      this.nextIndex,
      maxGeneratedNameSuffix(this.worksheets, this.worksheetName),
    );
    let name: string;
    do {
      index += 1;
      if (!Number.isSafeInteger(index)) index = 1;
      name = this.worksheetName(index);
    } while (this.hasWorksheetName(name));
    const unique = this.createId();
    const worksheet = createWorksheetRecord(
      `worksheet-${index}-${unique}`,
      name,
      targetResourceId,
      `req-${unique}`,
      this.active.maxRows,
      this.active.pageSize,
      this.defaultStatementFor(targetResourceId),
    );
    return { worksheet, index };
  }

  private appendWorksheet(worksheet: Worksheet, index: number): Worksheet {
    this.nextIndex = index;
    this.worksheets = [...this.worksheets, worksheet];
    this.activate(worksheet.id);
    return worksheet;
  }

  persistedSnapshot(): readonly QueryWorkspaceWorksheet[] {
    return this.worksheets.map(toPersistedWorksheet);
  }

  hydrate(
    items: readonly QueryWorkspaceWorksheet[],
    fallbackTargetId: number,
    preferFallbackTarget = false,
  ): void {
    this.runtime.discardBatch(this.activeWorksheetId);
    const hydrated = hydrateWorksheets({
      items,
      fallbackTargetId,
      preferFallbackTarget,
      maxRows: this.active.maxRows,
      pageSize: this.active.pageSize,
      worksheetName: this.worksheetName,
      defaultStatementFor: (targetId) => this.defaultStatementFor(targetId),
      isPostgres: (targetId) => this.isPostgres(targetId),
    });
    this.worksheets = hydrated.worksheets;
    this.activeWorksheetId = hydrated.activeWorksheetId;
    this.nextIndex = hydrated.nextIndex;
    this.notify();
  }

  private normalizeWorksheetName(raw: string): string | null {
    const trimmed = raw.trim();
    if (trimmed.length === 0) return null;
    const codePoints = Array.from(trimmed);
    const bounded =
      codePoints.length > 120 ? codePoints.slice(0, 120).join("").trim() : trimmed;
    return bounded.length > 0 ? bounded : null;
  }

  restoreDraft(
    input: {
      readonly targetId: number;
      readonly statement: string;
      readonly name?: string;
      readonly activeDatabase: string | null;
      readonly activeSchema?: string | null;
    },
    options?: { readonly enforceWorkspaceBudget: boolean },
  ): Worksheet | null {
    const next = this.newWorksheet(input.targetId);
    if (!next) return null;
    const normalizedName =
      input.name !== undefined ? this.normalizeWorksheetName(input.name) : null;
    const worksheet: Worksheet = {
      ...next.worksheet,
      name: normalizedName ?? next.worksheet.name,
      statement: input.statement,
      activeDatabase: input.activeDatabase,
      activeSchema: input.activeSchema ?? null,
      ...(this.isPostgres(input.targetId) && input.activeDatabase !== null
        ? { history: createHistoryState(input.targetId, input.activeDatabase) }
        : {}),
      isDirty: true,
    };
    if (
      options?.enforceWorkspaceBudget &&
      !workspaceSnapshotFits([...this.persistedSnapshot(), toPersistedWorksheet(worksheet)])
    ) {
      return null;
    }
    return this.appendWorksheet(worksheet, next.index);
  }

  close(id: string): void {
    if (this.worksheets.length <= 1) return;
    this.runtime.discardBatch(id);
    this.runtime.abortInflight(id);
    const closedIndex = this.worksheets.findIndex((ws) => ws.id === id);
    const filtered = this.worksheets.filter((ws) => ws.id !== id);
    if (this.activeWorksheetId === id) {
      this.activeWorksheetId = filtered[Math.min(closedIndex, filtered.length - 1)]!.id;
    }
    this.worksheets = filtered;
    this.notify();
  }

  closeMany(ids: readonly string[]): void {
    if (ids.length === 0 || this.worksheets.length <= 1) return;
    const targetSet = new Set(ids);
    const surviving = this.worksheets.filter((ws) => !targetSet.has(ws.id));
    if (surviving.length === 0) return;
    for (const ws of this.worksheets) {
      if (targetSet.has(ws.id)) {
        this.runtime.discardBatch(ws.id);
        this.runtime.abortInflight(ws.id);
      }
    }
    if (targetSet.has(this.activeWorksheetId)) {
      this.activeWorksheetId = surviving[surviving.length - 1]!.id;
    }
    this.worksheets = surviving;
    this.notify();
  }

  duplicate(
    id: string,
    options?: { readonly enforceWorkspaceBudget?: boolean },
  ): Worksheet | null {
    if (this.worksheets.length >= MAX_WORKSHEETS) return null;
    const sourceIndex = this.worksheets.findIndex((ws) => ws.id === id);
    if (sourceIndex === -1) return null;
    const source = this.worksheets[sourceIndex]!;
    const base = this.newWorksheet(source.targetResourceId);
    if (!base) return null;

    const buildBoundedCopyName = (suffixText: string): string => {
      const maxBaseCodePoints = Math.max(
        1,
        120 - Array.from(suffixText).length,
      );
      const baseChars = Array.from(source.name);
      const truncatedBase =
        baseChars.length > maxBaseCodePoints
          ? baseChars.slice(0, maxBaseCodePoints).join("").trimEnd()
          : source.name;
      return `${truncatedBase || "Worksheet"}${suffixText}`;
    };

    let copyName = buildBoundedCopyName(" (copy)");
    let suffix = 2;
    while (this.hasWorksheetName(copyName)) {
      copyName = buildBoundedCopyName(` (copy ${suffix})`);
      suffix += 1;
    }

    const duplicated: Worksheet = {
      ...base.worksheet,
      name: copyName,
      statement: source.statement,
      activeDatabase: source.activeDatabase,
      activeSchema: source.activeSchema,
      maxRows: source.maxRows,
      pageSize: source.pageSize,
      isDirty:
        source.isDirty ||
        source.statement.trim() !== this.defaultStatementFor(source.targetResourceId),
      ...(this.isPostgres(source.targetResourceId) && source.activeDatabase !== null
        ? { history: createHistoryState(source.targetResourceId, source.activeDatabase) }
        : {}),
    };

    if (
      options?.enforceWorkspaceBudget &&
      !workspaceSnapshotFits([
        ...this.persistedSnapshot(),
        toPersistedWorksheet(duplicated),
      ])
    ) {
      return null;
    }

    this.nextIndex = base.index;
    const nextList = [...this.worksheets];
    nextList.splice(sourceIndex + 1, 0, duplicated);
    this.worksheets = nextList;
    this.activate(duplicated.id);
    return duplicated;
  }

  rename(id: string, newName: string): void {
    const bounded = this.normalizeWorksheetName(newName);
    if (!bounded) return;
    this.patch(id, { name: bounded });
  }

  editStatement(statement: string): void {
    editWorksheetStatement(this.runtime, statement);
  }

  editStatementFor(worksheetId: string, statement: string): void {
    editWorksheetStatementById(this.runtime, worksheetId, statement);
  }

  replaceStatement(
    statement: string,
    parameters: readonly QuerySavedStatementParameterDefinition[] = [],
    formatError: string | null = null,
  ): void {
    replaceWorksheetStatement(this.runtime, statement, parameters, formatError);
  }

  loadSavedStatement(item: QuerySavedStatementRecord): void {
    loadWorksheetSavedStatement(this.runtime, item);
  }

  setParameterValue(name: string, value: string): void {
    setWorksheetParameterValue(this.runtime, name, value);
  }

  retarget(worksheetId: string, newTargetId: number): void {
    retargetWorksheet(this.runtime, worksheetId, newTargetId);
  }

  setActiveDatabase(database: string | null): void {
    setWorksheetActiveDatabase(this.runtime, database);
  }

  selectConnection(worksheetId: string, database: string): void {
    selectWorksheetConnection(this.runtime, worksheetId, database);
  }

  selectSchema(worksheetId: string, schema: string | null): void {
    selectWorksheetSchema(this.runtime, worksheetId, schema);
  }

  reconcileConnection(worksheetId: string, databases: readonly string[]): void {
    reconcileWorksheetConnection(this.runtime, worksheetId, databases);
  }

  applyDefaultDatabase(targetId: number, defaultDb: string | null): void {
    if (!defaultDb) return;
    let changed = false;
    this.worksheets = this.worksheets.map((worksheet) => {
      if (worksheet.targetResourceId === targetId && worksheet.activeDatabase === null) {
        changed = true;
        const discardedBatch = this.runtime.discardBatch(worksheet.id);
        return {
          ...worksheet,
          activeDatabase: defaultDb,
          ...(discardedBatch ? { isExecuting: false, cancellation: { phase: "idle" } } : {}),
        };
      }
      return worksheet;
    });
    if (changed) this.notify();
  }

  setMaxRows(worksheetId: string, maxRows: number): void {
    this.patch(worksheetId, {
      maxRows,
      requestId: this.createId(),
      isExecuting: false,
      currentPage: 1,
      resultPagination: null,
    });
  }

  setMaxRowsAll(maxRows: number): void {
    this.worksheets = this.worksheets.map((ws) => ({ ...ws, maxRows }));
    this.notify();
  }

  setPageSizeAll(pageSize: number): void {
    this.worksheets = this.worksheets.map((ws) => ({ ...ws, pageSize }));
    this.notify();
  }

  applyFormat(formatted: string, error: string | null): void {
    applyWorksheetFormat(this.runtime, formatted, error);
  }

  openForTarget(targetId: number): Worksheet | null {
    // Re-selecting the bound target is a no-op; a different worksheet already
    // bound to it is activated instead of growing another tab.
    if (this.active.targetResourceId === targetId) return this.active;
    const previousActiveId = this.activeWorksheetId;
    this.worksheets = this.worksheets.map((ws) =>
      ws.id === previousActiveId ? { ...ws, explain: invalidateExplainState(ws.explain) } : ws,
    );
    const existing = this.worksheets.find((ws) => ws.targetResourceId === targetId);
    if (existing) {
      this.activate(existing.id);
      return existing;
    }
    return this.add(targetId);
  }

  openPreview(input: {
    readonly targetId: number;
    readonly database: string;
    readonly schema?: string;
    readonly table: string;
    readonly foreignKeys: readonly ForeignKeyDetail[];
    readonly foreignKeysTruncated: boolean;
  }): void {
    const pg = this.isPostgres(input.targetId);
    const statement = buildPreviewStatement({
      isPostgres: pg,
      database: input.database,
      schema: input.schema,
      table: input.table,
    });
    const worksheet = this.add(input.targetId);
    if (!worksheet) return;
    const basePreviewName = this.previewName(input.table);
    let previewTitle = basePreviewName;
    if (this.hasWorksheetName(previewTitle, worksheet.id)) {
      let suffix = 2;
      while (this.hasWorksheetName(`${basePreviewName} (${suffix})`, worksheet.id)) {
        suffix += 1;
      }
      previewTitle = `${basePreviewName} (${suffix})`;
    }
    this.patch(worksheet.id, {
      name: previewTitle,
      statement,
      ...(pg
        ? {
            activeDatabase: input.database,
            activeSchema: input.schema ?? null,
            history: createHistoryState(input.targetId, input.database),
          }
        : {}),
      previewProvenance: {
        targetId: input.targetId,
        database: input.database,
        ...(input.schema !== undefined ? { schema: input.schema } : {}),
        table: input.table,
        kind: "table",
        statement,
        foreignKeys: input.foreignKeys,
        foreignKeysTruncated: input.foreignKeysTruncated,
      },
    });
  }

  run(scopedStatement?: string, mongoPaging = false): Promise<void> {
    return runActiveWorksheet(this.runtime, scopedStatement, mongoPaging);
  }

  runSelectedSqlBatch(editor: EditorState): Promise<boolean> {
    return runSelectedWorksheetSqlBatch(this.runtime, editor);
  }

  nextPage(): Promise<void> {
    return nextWorksheetPage(this.runtime);
  }

  previousPage(): Promise<void> {
    return previousWorksheetPage(this.runtime);
  }

  changePageSize(pageSize: number): Promise<void> {
    return changeWorksheetPageSize(this.runtime, pageSize);
  }

  explain(scopedStatement?: string): Promise<void> {
    return explainActiveWorksheet(this.runtime, scopedStatement);
  }

  closeExplain(): void {
    this.patch(this.active.id, { explain: invalidateExplainState(this.active.explain) });
  }

  navigateRelated(foreignKey: string, localValues: readonly string[]): void {
    navigateWorksheetRelated(this.runtime, foreignKey, localValues);
  }

  closeRelatedRecords(): void {
    closeWorksheetRelatedRecords(this.runtime);
  }

  refreshHistory(worksheetId?: string, requestedFilters?: QueryExecutionFilter): Promise<void> {
    return refreshWorksheetHistory(this.runtime, worksheetId, requestedFilters);
  }

  loadMoreHistory(worksheetId?: string): Promise<void> {
    return loadMoreWorksheetHistory(this.runtime, worksheetId);
  }

  applyFilters(filters: QueryExecutionFilter): void {
    void this.refreshHistory(this.activeWorksheetId, filters);
  }

  openHistoryDetail(recordId: ExecutionHistoryId): void {
    this.patch(this.active.id, { history: { ...this.active.history, selectedRecordId: recordId } });
  }

  closeHistoryDetail(): void {
    this.patch(this.active.id, { history: { ...this.active.history, selectedRecordId: null } });
  }

  patchActive(patch: Partial<Worksheet>): void {
    this.patch(this.active.id, patch);
  }

  cancel(): void {
    cancelActiveWorksheet(this.runtime);
  }

  dispose(): void {
    disposeSessionRequests(this.runtime);
  }

  refreshCancellation(): void {
    refreshActiveCancellation(this.runtime);
  }

  private defaultStatementFor(targetId: number): string {
    return defaultStatementForEngine(this.engineFor(targetId));
  }

  private isPostgres(targetId: number): boolean {
    return this.engineFor(targetId) === "postgresql";
  }

  private guardedPatch(worksheetId: string, requestId: string, patch: Partial<Worksheet>): void {
    const ws = this.worksheets.find((item) => item.id === worksheetId);
    if (!ws || ws.requestId !== requestId) return;
    this.patch(worksheetId, patch);
  }

  private patch(worksheetId: string, patch: Partial<Worksheet>): void {
    this.worksheets = this.worksheets.map((ws) => {
      if (ws.id !== worksheetId) return ws;
      const batch = this.batch;
      const contextChanged =
        batch?.worksheetId === worksheetId &&
        ((patch.requestId !== undefined && patch.requestId !== batch.state.id) ||
          (patch.statement !== undefined && patch.statement !== ws.statement) ||
          (patch.activeDatabase !== undefined && patch.activeDatabase !== ws.activeDatabase));
      const discardedBatch = contextChanged && this.runtime.discardBatch(worksheetId);
      return {
        ...ws,
        ...(discardedBatch ? { isExecuting: false, cancellation: { phase: "idle" } as const } : {}),
        ...patch,
      };
    });
    this.notify();
  }

  private notify(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }
}

export function useWorksheetSessionVersion(session: WorksheetSession): number {
  return useSyncExternalStore(
    (listener) => session.subscribe(listener),
    () => session.getSnapshot(),
    () => session.getSnapshot(),
  );
}
