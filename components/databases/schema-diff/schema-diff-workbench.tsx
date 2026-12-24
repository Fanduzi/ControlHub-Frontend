"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  ExternalLink,
  Layers,
  ListFilter,
  Loader2,
  Search,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import {
  SqlCodeDiffView,
  type SqlDiffDisplayMode,
} from "@/components/databases/schema-diff/sql-code-diff-view";
import { TableRepairDdlPanel } from "@/components/databases/schema-diff/table-repair-ddl-panel";
import { TableScopePicker } from "@/components/databases/schema-diff/table-scope-picker";
import { buildTableLifecycleHref } from "@/components/db-diagnostics/db-health-utils";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import {
  getSchemaDatabases,
  getSchemaSchemas,
} from "@/services/query-schema";
import { getQueryTargets } from "@/services/query-targets";
import { listPublicTeams } from "@/services/teams";
import {
  computeSchemaDiff,
  createChangeFromSchemaDiff,
} from "@/services/v110-schema-diff";
import type { ChangeRiskLevel } from "@/types/change";
import type { QueryTarget } from "@/types/query-target";
import type { TeamSummary } from "@/types/team";
import type {
  SchemaDiffCreateChangeResponse,
  SchemaDiffResponse,
  SchemaDiffSynthesizedStatement,
  SchemaDiffTableDiff,
} from "@/types/v110-schema-diff";

const MAX_TARGET_PAGES = 10;

type DraftSnapshot =
  | {
      kind: "atomic";
      diff: SchemaDiffResponse;
      statement: SchemaDiffSynthesizedStatement;
      tablePrefix: string;
      tableNames: string[];
    }
  | {
      kind: "combined";
      diff: SchemaDiffResponse;
      tableDiff: SchemaDiffTableDiff;
      sql: string;
      risky: boolean;
      tablePrefix: string;
      tableNames: string[];
    };

function isSQLSchemaDiffTarget(target: QueryTarget): boolean {
  if (target.capability.queryKind !== "sql") {
    return false;
  }
  const engine = target.connectionContext.engine.toLowerCase();
  return (
    engine === "mysql" ||
    engine === "mariadb" ||
    engine === "percona" ||
    engine === "tidb" ||
    engine === "postgresql"
  );
}

function pgConnectionDatabasesForTarget(target?: QueryTarget): string[] {
  if (!target) return [];
  const list: string[] = [];
  const seen = new Set<string>();
  for (const conn of target.connections ?? []) {
    const db = conn.database.trim();
    if (db && !seen.has(db)) {
      seen.add(db);
      list.push(db);
    }
  }
  const ctxDb = target.connectionContext.database?.trim();
  if (ctxDb && !seen.has(ctxDb)) {
    seen.add(ctxDb);
    list.push(ctxDb);
  }
  return list;
}

function defaultDatabaseForTarget(target?: QueryTarget): string {
  if (!target) return "";
  const defaultConn = target.connections?.find(
    (c) => c.isDefault && c.database.trim() !== "",
  );
  if (defaultConn) return defaultConn.database.trim();
  const firstNamed = target.connections?.find((c) => c.database.trim() !== "");
  if (firstNamed) return firstNamed.database.trim();
  const ctxDb = target.connectionContext.database?.trim();
  if (ctxDb) return ctxDb;
  return "";
}

function formatSchemaDiffApiError(
  tErrors: ReturnType<typeof useTranslations>,
  err: unknown,
): string {
  if (!(err instanceof ApiError)) {
    return tErrors("unavailable");
  }
  const base = controlledErrorCopy(tErrors, err);
  const rawDetail = (err.message ?? "").trim();
  const isGenericDetail =
    !rawDetail ||
    rawDetail.toLowerCase() === "validation failed" ||
    rawDetail.toLowerCase() === "schema validation failed" ||
    rawDetail.toLowerCase() === "bad request" ||
    rawDetail === base;
  if (
    (err.code === "validation_failed" ||
      err.code === "schema_validation_failed" ||
      err.code === "schema_diff_engine_mismatch") &&
    !isGenericDetail
  ) {
    return `${base} (${rawDetail})`;
  }
  return base;
}

function defaultSchemaForTarget(target?: QueryTarget, dbName?: string): string {
  if (!target) return "";
  if (target.connectionContext.engine.toLowerCase() !== "postgresql") return "";
  const trimmedDb = dbName?.trim() ?? "";
  if (trimmedDb) {
    const matched = target.connections?.find(
      (c) => c.database.trim() === trimmedDb && c.defaultSchema.trim() !== "",
    );
    if (matched) return matched.defaultSchema;
  }
  const first = target.connections?.find((c) => c.defaultSchema.trim() !== "");
  return first?.defaultSchema || "public";
}

async function listAllSQLTargets(): Promise<QueryTarget[]> {
  const first = await getQueryTargets({ page: 1, pageSize: 100 });
  const collected = [...first.items];
  const totalPages = Math.min(first.pageInfo.totalPages || 1, MAX_TARGET_PAGES);
  for (let page = 2; page <= totalPages; page += 1) {
    const next = await getQueryTargets({
      page,
      pageSize: first.pageInfo.pageSize || 100,
    });
    collected.push(...next.items);
  }
  return collected.filter(isSQLSchemaDiffTarget);
}

function isInteractiveInputFocused(): boolean {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  return (
    tag === "input" ||
    tag === "textarea" ||
    tag === "select" ||
    (el as HTMLElement).isContentEditable
  );
}

export function SchemaDiffWorkbench() {
  const t = useTranslations("schemaDiff");
  const tRisks = useTranslations("changes.riskLevels");
  const tErrors = useTranslations("errors");
  const session = useOperatorSession();
  const role = session.loading ? null : (session.identity?.role ?? null);
  const canRunDiff = role === "admin" || role === "editor";

  const [targets, setTargets] = useState<QueryTarget[]>([]);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [bootLoading, setBootLoading] = useState(true);
  const [bootRawError, setBootRawError] = useState<unknown>(null);

  const [sourceTargetId, setSourceTargetId] = useState<number>(0);
  const [sourceDatabase, setSourceDatabase] = useState("");
  const [sourceSchema, setSourceSchema] = useState("");
  const [sourceDbState, setSourceDbState] = useState<{
    targetId: number;
    items: string[];
  }>({ targetId: 0, items: [] });
  const [sourceSchemaState, setSourceSchemaState] = useState<{
    key: string;
    items: string[];
  }>({ key: "", items: [] });
  const [sourceDbManual, setSourceDbManual] = useState(false);
  const [sourceSchemaManual, setSourceSchemaManual] = useState(false);

  const [targetTargetId, setTargetTargetId] = useState<number>(0);
  const [targetDatabase, setTargetDatabase] = useState("");
  const [targetSchema, setTargetSchema] = useState("");
  const [targetDbState, setTargetDbState] = useState<{
    targetId: number;
    items: string[];
  }>({ targetId: 0, items: [] });
  const [targetSchemaState, setTargetSchemaState] = useState<{
    key: string;
    items: string[];
  }>({ key: "", items: [] });
  const [targetDbManual, setTargetDbManual] = useState(false);
  const [targetSchemaManual, setTargetSchemaManual] = useState(false);

  const [tablePrefix, setTablePrefix] = useState("");
  const [selectedTableNames, setSelectedTableNames] = useState<string[]>([]);
  const [includeDestructive, setIncludeDestructive] = useState(false);

  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [diffResult, setDiffResult] = useState<SchemaDiffResponse | null>(null);
  const [diffScopePrefix, setDiffScopePrefix] = useState("");
  const [diffScopeTables, setDiffScopeTables] = useState<string[]>([]);
  const [staleHint, setStaleHint] = useState(false);

  // GitHub PR Diff browsing state
  const [viewMode, setViewMode] = useState<"single" | "all">("single");
  const [displayMode, setDisplayMode] = useState<SqlDiffDisplayMode>("split");
  const [onlyChanges, setOnlyChanges] = useState(false);
  const [tableFilterQuery, setTableFilterQuery] = useState("");
  const [activeTableName, setActiveTableName] = useState<string>("");

  // Governed Draft modal state
  const [draftSnapshot, setDraftSnapshot] = useState<DraftSnapshot | null>(
    null,
  );
  const [draftTitle, setDraftTitle] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [draftRollbackPlan, setDraftRollbackPlan] = useState("");
  const [draftRiskLevel, setDraftRiskLevel] =
    useState<ChangeRiskLevel>("medium");
  const [draftTeamId, setDraftTeamId] = useState<string>("");
  const [draftSubmitting, setDraftSubmitting] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [createdDraft, setCreatedDraft] =
    useState<SchemaDiffCreateChangeResponse | null>(null);

  const diffAttemptRef = useRef(0);
  const mountedRef = useRef(true);
  const createdDraftRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (createdDraft) {
      createdDraftRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [createdDraft]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      diffAttemptRef.current += 1;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setBootLoading(true);
    setBootRawError(null);
    void Promise.all([
      listAllSQLTargets(),
      listPublicTeams().catch(() => ({ items: [] as TeamSummary[] })),
    ])
      .then(([sqlTargets, teamsRes]) => {
        if (!active) return;
        const sortedTargets = [...sqlTargets].sort((a, b) => {
          const aReady = a.readiness === "ready" ? 0 : 1;
          const bReady = b.readiness === "ready" ? 0 : 1;
          if (aReady !== bReady) return aReady - bReady;
          return a.displayName.localeCompare(b.displayName);
        });
        setTargets(sortedTargets);
        setTeams(teamsRes.items);
        if (sortedTargets.length > 0) {
          // Prefer a ready same-engine pair (avoid cross-engine defaults like PG vs TiDB).
          let src = sortedTargets[0];
          let dst = sortedTargets[0];
          let foundPeer = false;
          for (const candidateSrc of sortedTargets) {
            const peer = sortedTargets.find(
              (candidateDst) =>
                candidateDst.resourceId !== candidateSrc.resourceId &&
                candidateDst.connectionContext.engine.toLowerCase() ===
                  candidateSrc.connectionContext.engine.toLowerCase(),
            );
            if (peer) {
              src = candidateSrc;
              dst = peer;
              foundPeer = true;
              break;
            }
          }
          if (!foundPeer) {
            src = sortedTargets[0];
            dst = sortedTargets[0];
          }
          const srcDb = defaultDatabaseForTarget(src);
          const dstDb = defaultDatabaseForTarget(dst);
          setSourceTargetId(src.resourceId);
          setSourceDatabase(srcDb);
          setSourceSchema(defaultSchemaForTarget(src, srcDb));
          setTargetTargetId(dst.resourceId);
          setTargetDatabase(dstDb);
          setTargetSchema(defaultSchemaForTarget(dst, dstDb));
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setBootRawError(err ?? true);
      })
      .finally(() => {
        if (active) setBootLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const bootError = useMemo(() => {
    if (!bootRawError) return null;
    return bootRawError instanceof ApiError
      ? controlledErrorCopy(tErrors, bootRawError)
      : tErrors("unavailable");
  }, [bootRawError, tErrors]);

  const sourceTarget = useMemo(
    () => targets.find((item) => item.resourceId === sourceTargetId),
    [targets, sourceTargetId],
  );
  const targetTarget = useMemo(
    () => targets.find((item) => item.resourceId === targetTargetId),
    [targets, targetTargetId],
  );

  const sourceIsPG =
    sourceTarget?.connectionContext.engine.toLowerCase() === "postgresql";
  const targetIsPG =
    targetTarget?.connectionContext.engine.toLowerCase() === "postgresql";

  const sourceSchemaKey = `${sourceTargetId}:${sourceDatabase.trim()}`;
  const targetSchemaKey = `${targetTargetId}:${targetDatabase.trim()}`;

  const sourceDbOptions = useMemo(
    () => (sourceDbState.targetId === sourceTargetId ? sourceDbState.items : []),
    [sourceDbState, sourceTargetId],
  );
  const targetDbOptions = useMemo(
    () => (targetDbState.targetId === targetTargetId ? targetDbState.items : []),
    [targetDbState, targetTargetId],
  );
  const sourceSchemaOptions = useMemo(
    () =>
      sourceSchemaState.key === sourceSchemaKey ? sourceSchemaState.items : [],
    [sourceSchemaState, sourceSchemaKey],
  );
  const targetSchemaOptions = useMemo(
    () =>
      targetSchemaState.key === targetSchemaKey ? targetSchemaState.items : [],
    [targetSchemaState, targetSchemaKey],
  );

  // Live database dropdown suggestions for Source target (keyed by targetId).
  // PostgreSQL targets enumerate databases via target.connections / connectionContext
  // rather than calling /schema/databases without a database selector.
  useEffect(() => {
    if (!canRunDiff || !sourceTargetId) {
      setSourceDbState({ targetId: 0, items: [] });
      return;
    }
    if (sourceIsPG) {
      const pgDbs = pgConnectionDatabasesForTarget(sourceTarget);
      setSourceDbState({ targetId: sourceTargetId, items: pgDbs });
      const preferredPgDb = defaultDatabaseForTarget(sourceTarget) || pgDbs[0] || "";
      if (preferredPgDb) {
        setSourceDatabase((cur) => (cur.trim() ? cur : preferredPgDb));
      }
      return;
    }
    setSourceDbState({ targetId: sourceTargetId, items: [] });
    const controller = new AbortController();
    void getSchemaDatabases(sourceTargetId, {
      page: 1,
      pageSize: 50,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        const rawItems = res.items ?? [];
        const names = rawItems.map((item) => item.name);
        const preferred =
          rawItems.find((item) => item.isDefault)?.name ?? names[0] ?? "";
        setSourceDbState({ targetId: sourceTargetId, items: names });
        setSourceDatabase((cur) => (cur.trim() ? cur : preferred));
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSourceDbState({ targetId: sourceTargetId, items: [] });
        }
      });
    return () => controller.abort();
  }, [canRunDiff, sourceTargetId, sourceIsPG, sourceTarget]);

  // Live database dropdown suggestions for Target target (keyed by targetId).
  useEffect(() => {
    if (!canRunDiff || !targetTargetId) {
      setTargetDbState({ targetId: 0, items: [] });
      return;
    }
    if (targetIsPG) {
      const pgDbs = pgConnectionDatabasesForTarget(targetTarget);
      setTargetDbState({ targetId: targetTargetId, items: pgDbs });
      const preferredPgDb = defaultDatabaseForTarget(targetTarget) || pgDbs[0] || "";
      if (preferredPgDb) {
        setTargetDatabase((cur) => (cur.trim() ? cur : preferredPgDb));
      }
      return;
    }
    setTargetDbState({ targetId: targetTargetId, items: [] });
    const controller = new AbortController();
    void getSchemaDatabases(targetTargetId, {
      page: 1,
      pageSize: 50,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        const rawItems = res.items ?? [];
        const names = rawItems.map((item) => item.name);
        const preferred =
          rawItems.find((item) => item.isDefault)?.name ?? names[0] ?? "";
        setTargetDbState({ targetId: targetTargetId, items: names });
        setTargetDatabase((cur) => (cur.trim() ? cur : preferred));
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setTargetDbState({ targetId: targetTargetId, items: [] });
        }
      });
    return () => controller.abort();
  }, [canRunDiff, targetTargetId, targetIsPG, targetTarget]);

  // Live PG schema suggestions for Source (keyed by targetId:database)
  useEffect(() => {
    if (!canRunDiff || !sourceTargetId || !sourceIsPG || !sourceDatabase.trim()) {
      setSourceSchemaState({ key: "", items: [] });
      return;
    }
    const key = `${sourceTargetId}:${sourceDatabase.trim()}`;
    setSourceSchemaState({ key, items: [] });
    const controller = new AbortController();
    void getSchemaSchemas(sourceTargetId, {
      database: sourceDatabase.trim(),
      page: 1,
      pageSize: 100,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        const names = (res.items ?? []).map((item) => item.name);
        setSourceSchemaState({ key, items: names });
        setSourceSchema((cur) => (cur.trim() ? cur : (names[0] ?? "")));
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSourceSchemaState({ key, items: [] });
        }
      });
    return () => controller.abort();
  }, [canRunDiff, sourceTargetId, sourceIsPG, sourceDatabase]);

  // Live PG schema suggestions for Target (keyed by targetId:database)
  useEffect(() => {
    if (!canRunDiff || !targetTargetId || !targetIsPG || !targetDatabase.trim()) {
      setTargetSchemaState({ key: "", items: [] });
      return;
    }
    const key = `${targetTargetId}:${targetDatabase.trim()}`;
    setTargetSchemaState({ key, items: [] });
    const controller = new AbortController();
    void getSchemaSchemas(targetTargetId, {
      database: targetDatabase.trim(),
      page: 1,
      pageSize: 100,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        const names = (res.items ?? []).map((item) => item.name);
        setTargetSchemaState({ key, items: names });
        setTargetSchema((cur) => (cur.trim() ? cur : (names[0] ?? "")));
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setTargetSchemaState({ key, items: [] });
        }
      });
    return () => controller.abort();
  }, [canRunDiff, targetTargetId, targetIsPG, targetDatabase]);

  const filteredTableDiffs = useMemo(() => {
    const all = diffResult?.tableDiffs ?? [];
    const q = tableFilterQuery.trim().toLowerCase();
    if (!q) return all;
    return all.filter((td) => td.tableName.toLowerCase().includes(q));
  }, [diffResult, tableFilterQuery]);

  const activeTableIndex = useMemo(() => {
    if (filteredTableDiffs.length === 0) return -1;
    const found = filteredTableDiffs.findIndex(
      (td) => td.tableName === activeTableName,
    );
    return found >= 0 ? found : 0;
  }, [filteredTableDiffs, activeTableName]);

  const activeTableDiff =
    activeTableIndex >= 0 ? filteredTableDiffs[activeTableIndex] : null;

  const statementsByTable = useMemo(() => {
    const map = new Map<string, SchemaDiffSynthesizedStatement[]>();
    for (const stmt of diffResult?.statements ?? []) {
      const list = map.get(stmt.tableName) ?? [];
      list.push(stmt);
      map.set(stmt.tableName, list);
    }
    return map;
  }, [diffResult]);

  // Keyboard ↑ / ↓ navigation across diffed tables (GitHub PR / reference UX)
  useEffect(() => {
    if (
      !diffResult ||
      filteredTableDiffs.length <= 1 ||
      viewMode !== "single" ||
      draftSnapshot !== null
    ) {
      return;
    }
    function onKeyDown(ev: KeyboardEvent) {
      if (isInteractiveInputFocused()) return;
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
        ev.preventDefault();
        const delta = ev.key === "ArrowDown" ? 1 : -1;
        const nextIdx =
          (activeTableIndex + delta + filteredTableDiffs.length) %
          filteredTableDiffs.length;
        setActiveTableName(filteredTableDiffs[nextIdx].tableName);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [diffResult, filteredTableDiffs, activeTableIndex, viewMode, draftSnapshot]);

  function invalidateDiffState() {
    diffAttemptRef.current += 1;
    setDiffLoading(false);
    setDiffError(null);
    setDiffResult(null);
    setDiffScopePrefix("");
    setDiffScopeTables([]);
    setActiveTableName("");
    setTableFilterQuery("");
    setStaleHint(false);
    setCreatedDraft(null);
    setDraftSnapshot(null);
    setDraftError(null);
  }

  function handleSourceTargetChange(nextId: number) {
    invalidateDiffState();
    setSourceTargetId(nextId);
    const chosen = targets.find((item) => item.resourceId === nextId);
    const nextDb = defaultDatabaseForTarget(chosen);
    setSourceDatabase(nextDb);
    setSourceSchema(defaultSchemaForTarget(chosen, nextDb));
    setSourceDbManual(false);
    setSourceSchemaManual(false);
    setSelectedTableNames([]);
  }

  function handleTargetTargetChange(nextId: number) {
    invalidateDiffState();
    setTargetTargetId(nextId);
    const chosen = targets.find((item) => item.resourceId === nextId);
    const nextDb = defaultDatabaseForTarget(chosen);
    setTargetDatabase(nextDb);
    setTargetSchema(defaultSchemaForTarget(chosen, nextDb));
    setTargetDbManual(false);
    setTargetSchemaManual(false);
  }

  function handleSourceDatabaseChange(nextDb: string) {
    invalidateDiffState();
    setSourceDatabase(nextDb);
    if (sourceIsPG) {
      setSourceSchema(defaultSchemaForTarget(sourceTarget, nextDb));
      setSourceSchemaManual(false);
    }
    setSelectedTableNames([]);
  }

  function handleTargetDatabaseChange(nextDb: string) {
    invalidateDiffState();
    setTargetDatabase(nextDb);
    if (targetIsPG) {
      setTargetSchema(defaultSchemaForTarget(targetTarget, nextDb));
      setTargetSchemaManual(false);
    }
  }

  function handleSwapEndpoints() {
    invalidateDiffState();
    const prevSrcId = sourceTargetId;
    const prevSrcDb = sourceDatabase;
    const prevSrcSc = sourceSchema;
    const prevSrcDbManual = sourceDbManual;
    const prevSrcScManual = sourceSchemaManual;
    setSourceTargetId(targetTargetId);
    setSourceDatabase(targetDatabase);
    setSourceSchema(targetSchema);
    setSourceDbManual(targetDbManual);
    setSourceSchemaManual(targetSchemaManual);
    setTargetTargetId(prevSrcId);
    setTargetDatabase(prevSrcDb);
    setTargetSchema(prevSrcSc);
    setTargetDbManual(prevSrcDbManual);
    setTargetSchemaManual(prevSrcScManual);
    setSelectedTableNames([]);
  }

  async function handleRunDiff() {
    if (
      !canRunDiff ||
      !sourceTargetId ||
      !targetTargetId ||
      !sourceDatabase.trim() ||
      !targetDatabase.trim()
    ) {
      return;
    }
    const attempt = ++diffAttemptRef.current;
    const trimmedPrefix = tablePrefix.trim();
    const pickedTables = [...selectedTableNames];
    setDiffLoading(true);
    setDiffError(null);
    setDiffResult(null);
    setDiffScopePrefix("");
    setDiffScopeTables([]);
    setActiveTableName("");
    setTableFilterQuery("");
    setStaleHint(false);
    setCreatedDraft(null);
    setDraftSnapshot(null);
    setDraftError(null);
    try {
      const result = await computeSchemaDiff({
        sourceTargetId,
        sourceDatabase: sourceDatabase.trim(),
        ...(sourceIsPG && sourceSchema.trim()
          ? { sourceSchema: sourceSchema.trim() }
          : {}),
        targetTargetId,
        targetDatabase: targetDatabase.trim(),
        ...(targetIsPG && targetSchema.trim()
          ? { targetSchema: targetSchema.trim() }
          : {}),
        includeDestructive,
        ...(trimmedPrefix ? { tablePrefix: trimmedPrefix } : {}),
        ...(pickedTables.length > 0 ? { tableNames: pickedTables } : {}),
      });
      if (!mountedRef.current || attempt !== diffAttemptRef.current) return;
      setDiffResult(result);
      setDiffScopePrefix(trimmedPrefix);
      setDiffScopeTables(pickedTables);
      setActiveTableName(result.tableDiffs[0]?.tableName ?? "");
    } catch (err: unknown) {
      if (!mountedRef.current || attempt !== diffAttemptRef.current) return;
      setDiffResult(null);
      setDiffScopePrefix("");
      setDiffScopeTables([]);
      setDiffError(formatSchemaDiffApiError(tErrors, err));
    } finally {
      if (mountedRef.current && attempt === diffAttemptRef.current) {
        setDiffLoading(false);
      }
    }
  }

  function openAtomicDraftModal(stmt: SchemaDiffSynthesizedStatement) {
    if (
      !canRunDiff ||
      !diffResult ||
      diffLoading ||
      diffResult.truncated ||
      !stmt.compileEligible
    ) {
      return;
    }
    setDraftSnapshot({
      kind: "atomic",
      diff: diffResult,
      statement: stmt,
      tablePrefix: diffScopePrefix,
      tableNames: diffScopeTables,
    });
    setDraftError(null);
    setDraftTitle(
      t("draftAtomicTitle", {
        operation: stmt.operationKind,
        table: stmt.tableName,
      }).slice(0, 240),
    );
    setDraftDescription(
      t("draftAtomicDescription", {
        source: diffResult.source.database,
        target: diffResult.target.database,
      }),
    );
    setDraftRollbackPlan("");
    setDraftRiskLevel(stmt.risky ? "high" : "medium");
    setDraftTeamId(teams[0] ? String(teams[0].id) : "");
  }

  function openCombinedDraftModal(td: SchemaDiffTableDiff) {
    if (
      !canRunDiff ||
      !diffResult ||
      diffLoading ||
      diffResult.truncated ||
      !td.combinedAlter ||
      !td.combinedAlter.compileEligible
    ) {
      return;
    }
    setDraftSnapshot({
      kind: "combined",
      diff: diffResult,
      tableDiff: td,
      sql: td.combinedAlter.sql,
      risky: td.combinedAlter.risky,
      tablePrefix: diffScopePrefix,
      tableNames: diffScopeTables,
    });
    setDraftError(null);
    setDraftTitle(
      t("draftCombinedTitle", {
        table: td.tableName,
      }).slice(0, 240),
    );
    setDraftDescription(
      t("draftCombinedDescription", {
        source: diffResult.source.database,
        target: diffResult.target.database,
      }),
    );
    setDraftRollbackPlan("");
    setDraftRiskLevel(
      td.combinedAlter.destructive || td.combinedAlter.risky ? "high" : "medium",
    );
    setDraftTeamId(teams[0] ? String(teams[0].id) : "");
  }

  async function handleCreateDraft() {
    if (!draftSnapshot || draftSubmitting) return;
    const { diff, tablePrefix: snapPrefix, tableNames: snapTables } =
      draftSnapshot;
    if (diff.truncated) return;
    if (
      draftSnapshot.kind === "atomic" &&
      !draftSnapshot.statement.compileEligible
    ) {
      return;
    }
    if (
      draftSnapshot.kind === "combined" &&
      !draftSnapshot.tableDiff.combinedAlter?.compileEligible
    ) {
      return;
    }
    setDraftSubmitting(true);
    setDraftError(null);
    setCreatedDraft(null);
    try {
      const response = await createChangeFromSchemaDiff({
        sourceTargetId: diff.source.targetResourceId,
        sourceDatabase: diff.source.database,
        ...(diff.source.schema ? { sourceSchema: diff.source.schema } : {}),
        targetTargetId: diff.target.targetResourceId,
        targetDatabase: diff.target.database,
        ...(diff.target.schema ? { targetSchema: diff.target.schema } : {}),
        includeDestructive: diff.includeDestructive,
        ...(snapPrefix ? { tablePrefix: snapPrefix } : {}),
        ...(snapTables.length > 0 ? { tableNames: snapTables } : {}),
        expectedDiffSha256: diff.diffSha256,
        ...(draftSnapshot.kind === "combined"
          ? { selectedCombinedTable: draftSnapshot.tableDiff.tableName }
          : { selectedStatementOrdinal: draftSnapshot.statement.ordinal }),
        ...(draftTitle.trim() ? { title: draftTitle.trim() } : {}),
        ...(draftDescription.trim()
          ? { description: draftDescription.trim() }
          : {}),
        ...(draftRollbackPlan.trim()
          ? { rollbackPlan: draftRollbackPlan.trim() }
          : {}),
        riskLevel: draftRiskLevel,
        ...(draftTeamId ? { owningTeamId: Number(draftTeamId) } : {}),
      });
      if (!mountedRef.current) return;
      setCreatedDraft(response);
      setDraftSnapshot(null);
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      if (err instanceof ApiError && err.code === "schema_diff_stale") {
        setDiffResult(null);
        setDiffScopePrefix("");
        setDiffScopeTables([]);
        setActiveTableName("");
        setDraftSnapshot(null);
        setStaleHint(true);
      }
      setDraftError(formatSchemaDiffApiError(tErrors, err));
    } finally {
      if (mountedRef.current) {
        setDraftSubmitting(false);
      }
    }
  }

  function stepTable(delta: number) {
    if (filteredTableDiffs.length === 0) return;
    const nextIdx =
      (activeTableIndex + delta + filteredTableDiffs.length) %
      filteredTableDiffs.length;
    setActiveTableName(filteredTableDiffs[nextIdx].tableName);
  }

  const sourceLabel = diffResult
    ? `${diffResult.source.displayName || `#${diffResult.source.targetResourceId}`} · ${diffResult.source.database}${diffResult.source.schema ? `.${diffResult.source.schema}` : ""}`
    : "";
  const targetLabel = diffResult
    ? `${diffResult.target.displayName || `#${diffResult.target.targetResourceId}`} · ${diffResult.target.database}${diffResult.target.schema ? `.${diffResult.target.schema}` : ""}`
    : "";

  const sourceSelectOptions = useMemo(() => {
    const merged = new Set(sourceDbOptions);
    if (sourceDatabase.trim()) merged.add(sourceDatabase.trim());
    return Array.from(merged);
  }, [sourceDbOptions, sourceDatabase]);

  const targetSelectOptions = useMemo(() => {
    const merged = new Set(targetDbOptions);
    if (targetDatabase.trim()) merged.add(targetDatabase.trim());
    return Array.from(merged);
  }, [targetDbOptions, targetDatabase]);

  return (
    <div className="space-y-5" data-testid="schema-diff-workbench">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          eyebrow={t("eyebrow")}
          title={t("title")}
          description={t("description")}
        />
        <Link
          href="/databases"
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          {t("backToDatabases")}
        </Link>
      </div>

      {!canRunDiff && role !== null ? (
        <div
          role="status"
          data-testid="schema-diff-viewer-readonly"
          className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
        >
          {t("viewerReadOnly")}
        </div>
      ) : null}

      {bootError ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {bootError}
        </div>
      ) : null}

      {/* Endpoint & Table Scope Selector Card */}
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        {bootLoading ? (
          <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            {t("loadingTargets")}
          </div>
        ) : targets.length === 0 ? (
          <EmptyState
            icon={<Database className="size-5" aria-hidden />}
            title={t("noTargets")}
            description={t("emptyDescription")}
          />
        ) : (
          <>
            <div className="grid gap-4 lg:grid-cols-[1fr_auto_1fr] lg:items-stretch">
              {/* Source Endpoint */}
              <div className="space-y-3 rounded-lg border border-border bg-background/60 p-4">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Database className="size-4 text-primary" aria-hidden />
                  {t("sourceTitle")}
                </h2>
                <label className="block space-y-1 text-xs font-medium text-muted-foreground">
                  <span>{t("targetLabel")}</span>
                  <select
                    data-testid="schema-diff-source-target"
                    value={sourceTargetId}
                    onChange={(e) =>
                      handleSourceTargetChange(Number(e.target.value))
                    }
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
                  >
                    {targets.map((item) => (
                      <option key={item.resourceId} value={item.resourceId}>
                        {item.displayName || item.resourceName} (
                        {item.connectionContext.engine} ·{" "}
                        {item.connectionContext.environment})
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                      <label htmlFor="schema-diff-source-database">
                        {t("databaseLabel")}
                      </label>
                      {sourceDbOptions.length > 0 ? (
                        <button
                          type="button"
                          data-testid="schema-diff-source-database-manual-toggle"
                          onClick={() => setSourceDbManual((v) => !v)}
                          className="text-[11px] font-normal text-primary hover:underline"
                        >
                          {sourceDbManual
                            ? t("selectFromListToggle")
                            : t("manualInputToggle")}
                        </button>
                      ) : null}
                    </div>
                    {sourceDbOptions.length > 0 && !sourceDbManual ? (
                      <select
                        id="schema-diff-source-database"
                        data-testid="schema-diff-source-database"
                        value={sourceDatabase}
                        onChange={(e) =>
                          handleSourceDatabaseChange(e.target.value)
                        }
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
                      >
                        {sourceSelectOptions.map((db) => (
                          <option key={db} value={db}>
                            {db}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <Input
                        id="schema-diff-source-database"
                        data-testid="schema-diff-source-database"
                        value={sourceDatabase}
                        placeholder={t("databasePlaceholder")}
                        onChange={(e) =>
                          handleSourceDatabaseChange(e.target.value)
                        }
                      />
                    )}
                  </div>

                  {sourceIsPG ? (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                        <label htmlFor="schema-diff-source-schema">
                          {t("schemaLabel")}
                        </label>
                        {sourceSchemaOptions.length > 0 ? (
                          <button
                            type="button"
                            data-testid="schema-diff-source-schema-manual-toggle"
                            onClick={() => setSourceSchemaManual((v) => !v)}
                            className="text-[11px] font-normal text-primary hover:underline"
                          >
                            {sourceSchemaManual
                              ? t("selectFromListToggle")
                              : t("manualInputToggle")}
                          </button>
                        ) : null}
                      </div>
                      {sourceSchemaOptions.length > 0 && !sourceSchemaManual ? (
                        <select
                          id="schema-diff-source-schema"
                          data-testid="schema-diff-source-schema"
                          value={sourceSchema}
                          onChange={(e) => {
                            invalidateDiffState();
                            setSourceSchema(e.target.value);
                            setSelectedTableNames([]);
                          }}
                          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
                        >
                          {Array.from(
                            new Set([
                              ...sourceSchemaOptions,
                              ...(sourceSchema.trim() ? [sourceSchema.trim()] : []),
                            ]),
                          ).map((sc) => (
                            <option key={sc} value={sc}>
                              {sc}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <Input
                          id="schema-diff-source-schema"
                          data-testid="schema-diff-source-schema"
                          value={sourceSchema}
                          placeholder={t("schemaPlaceholder")}
                          onChange={(e) => {
                            invalidateDiffState();
                            setSourceSchema(e.target.value);
                            setSelectedTableNames([]);
                          }}
                        />
                      )}
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Swap Direction Button */}
              <div className="flex items-center justify-center">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  title={t("swapEndpoints")}
                  aria-label={t("swapEndpoints")}
                  data-testid="schema-diff-swap-endpoints"
                  onClick={handleSwapEndpoints}
                >
                  <ArrowRightLeft className="size-4" aria-hidden />
                </Button>
              </div>

              {/* Target Endpoint */}
              <div className="space-y-3 rounded-lg border border-border bg-background/60 p-4">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Database className="size-4 text-muted-foreground" aria-hidden />
                  {t("targetTitle")}
                </h2>
                <label className="block space-y-1 text-xs font-medium text-muted-foreground">
                  <span>{t("targetLabel")}</span>
                  <select
                    data-testid="schema-diff-target-target"
                    value={targetTargetId}
                    onChange={(e) =>
                      handleTargetTargetChange(Number(e.target.value))
                    }
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
                  >
                    {targets.map((item) => (
                      <option key={item.resourceId} value={item.resourceId}>
                        {item.displayName || item.resourceName} (
                        {item.connectionContext.engine} ·{" "}
                        {item.connectionContext.environment})
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                      <label htmlFor="schema-diff-target-database">
                        {t("databaseLabel")}
                      </label>
                      {targetDbOptions.length > 0 ? (
                        <button
                          type="button"
                          data-testid="schema-diff-target-database-manual-toggle"
                          onClick={() => setTargetDbManual((v) => !v)}
                          className="text-[11px] font-normal text-primary hover:underline"
                        >
                          {targetDbManual
                            ? t("selectFromListToggle")
                            : t("manualInputToggle")}
                        </button>
                      ) : null}
                    </div>
                    {targetDbOptions.length > 0 && !targetDbManual ? (
                      <select
                        id="schema-diff-target-database"
                        data-testid="schema-diff-target-database"
                        value={targetDatabase}
                        onChange={(e) =>
                          handleTargetDatabaseChange(e.target.value)
                        }
                        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
                      >
                        {targetSelectOptions.map((db) => (
                          <option key={db} value={db}>
                            {db}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <Input
                        id="schema-diff-target-database"
                        data-testid="schema-diff-target-database"
                        value={targetDatabase}
                        placeholder={t("databasePlaceholder")}
                        onChange={(e) =>
                          handleTargetDatabaseChange(e.target.value)
                        }
                      />
                    )}
                  </div>

                  {targetIsPG ? (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                        <label htmlFor="schema-diff-target-schema">
                          {t("schemaLabel")}
                        </label>
                        {targetSchemaOptions.length > 0 ? (
                          <button
                            type="button"
                            data-testid="schema-diff-target-schema-manual-toggle"
                            onClick={() => setTargetSchemaManual((v) => !v)}
                            className="text-[11px] font-normal text-primary hover:underline"
                          >
                            {targetSchemaManual
                              ? t("selectFromListToggle")
                              : t("manualInputToggle")}
                          </button>
                        ) : null}
                      </div>
                      {targetSchemaOptions.length > 0 && !targetSchemaManual ? (
                        <select
                          id="schema-diff-target-schema"
                          data-testid="schema-diff-target-schema"
                          value={targetSchema}
                          onChange={(e) => {
                            invalidateDiffState();
                            setTargetSchema(e.target.value);
                          }}
                          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
                        >
                          {Array.from(
                            new Set([
                              ...targetSchemaOptions,
                              ...(targetSchema.trim() ? [targetSchema.trim()] : []),
                            ]),
                          ).map((sc) => (
                            <option key={sc} value={sc}>
                              {sc}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <Input
                          id="schema-diff-target-schema"
                          data-testid="schema-diff-target-schema"
                          value={targetSchema}
                          placeholder={t("schemaPlaceholder")}
                          onChange={(e) => {
                            invalidateDiffState();
                            setTargetSchema(e.target.value);
                          }}
                        />
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Table Picker (optional multi-table selection pushed into catalog SQL) */}
            <TableScopePicker
              sourceTargetId={sourceTargetId}
              sourceDatabase={sourceDatabase}
              sourceSchema={sourceSchema}
              sourceIsPG={sourceIsPG}
              disabled={!canRunDiff}
              selectedTables={selectedTableNames}
              onSelectedTablesChange={(next) => {
                invalidateDiffState();
                setSelectedTableNames(next);
              }}
            />

            {/* Filter & Run Row */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <span>{t("tablePrefixLabel")}</span>
                  <Input
                    data-testid="schema-diff-table-prefix"
                    value={tablePrefix}
                    placeholder={t("tablePrefixPlaceholder")}
                    className="h-8 w-44 text-xs"
                    onChange={(e) => {
                      invalidateDiffState();
                      setTablePrefix(e.target.value);
                    }}
                  />
                </label>

                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground select-none">
                  <input
                    type="checkbox"
                    data-testid="schema-diff-include-destructive"
                    checked={includeDestructive}
                    onChange={(e) => {
                      invalidateDiffState();
                      setIncludeDestructive(e.target.checked);
                    }}
                    className="size-3.5 rounded border-input accent-primary"
                  />
                  <span>{t("includeDestructive")}</span>
                </label>
              </div>

              <Button
                type="button"
                data-testid="schema-diff-run-button"
                disabled={
                  !canRunDiff ||
                  diffLoading ||
                  !sourceTargetId ||
                  !targetTargetId ||
                  !sourceDatabase.trim() ||
                  !targetDatabase.trim() ||
                  (sourceIsPG && !sourceSchema.trim()) ||
                  (targetIsPG && !targetSchema.trim())
                }
                onClick={() => void handleRunDiff()}
              >
                {diffLoading ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : null}
                {diffLoading ? t("runningDiff") : t("runDiff")}
              </Button>
            </div>
          </>
        )}
      </section>

      {diffError ? (
        <div
          role="alert"
          data-testid="schema-diff-error"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {diffError}
        </div>
      ) : null}

      {staleHint ? (
        <div
          role="alert"
          data-testid="schema-diff-stale-banner"
          className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200"
        >
          <AlertTriangle className="size-4 shrink-0" aria-hidden />
          {t("staleRefreshHint")}
        </div>
      ) : null}

      {createdDraft ? (
        <div
          ref={createdDraftRef}
          role="status"
          data-testid="schema-diff-draft-created"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-emerald-500/50 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 shadow-xs dark:text-emerald-200"
        >
          <div className="flex flex-wrap items-center gap-2">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden />
            <span className="font-medium">
              {t("draftCreated", { key: createdDraft.change.changeKey })}
            </span>
            {createdDraft.precheck?.riskLevel ? (
              <span className="rounded border border-emerald-600/35 bg-background/80 px-1.5 py-0.5 text-xs font-medium text-foreground">
                {t("draftRiskLabel")}: {tRisks(createdDraft.precheck.riskLevel)}
              </span>
            ) : null}
            {createdDraft.suggestedExecutionMode ? (
              <span className="rounded border border-emerald-600/35 bg-background/80 px-1.5 py-0.5 font-mono text-xs text-foreground">
                {createdDraft.suggestedExecutionMode}
              </span>
            ) : null}
          </div>
          <Link
            href={`/changes/${createdDraft.change.id}`}
            className="inline-flex items-center gap-1 rounded-md border border-emerald-600/40 bg-background px-3 py-1 text-xs font-medium text-foreground hover:bg-accent"
          >
            {t("openChange")}
            <ExternalLink className="size-3" aria-hidden />
          </Link>
        </div>
      ) : null}

      {!diffResult && !diffLoading && !diffError && !bootLoading && targets.length > 0 ? (
        <EmptyState
          icon={<ArrowRightLeft className="size-5" aria-hidden />}
          title={t("emptyTitle")}
          description={t("emptyDescription")}
        />
      ) : null}

      {/* Comparison Results — GitHub PR Files Changed Layout */}
      {diffResult ? (
        <div className="space-y-4" data-testid="schema-diff-result">
          {/* Summary Strip + View Mode Toggle */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-lg border border-border bg-card px-4 py-3">
              <div className="text-xs text-muted-foreground">
                {t("summaryMissing")}
              </div>
              <div className="mt-1 font-mono text-lg font-semibold text-emerald-700 dark:text-emerald-400">
                {diffResult.tablesMissingInTarget}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-card px-4 py-3">
              <div className="text-xs text-muted-foreground">
                {t("summaryModified")}
              </div>
              <div className="mt-1 font-mono text-lg font-semibold text-amber-700 dark:text-amber-400">
                {diffResult.tablesModified}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-card px-4 py-3">
              <div className="text-xs text-muted-foreground">
                {t("summaryExtra")}
              </div>
              <div className="mt-1 font-mono text-lg font-semibold text-rose-700 dark:text-rose-400">
                {diffResult.tablesExtraInTarget}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-card px-4 py-3">
              <div className="text-xs text-muted-foreground">
                {t("summaryDigest")}
              </div>
              <div
                className="mt-1 truncate font-mono text-xs font-medium text-foreground"
                title={diffResult.diffSha256}
              >
                {diffResult.diffSha256.slice(0, 16)}…
              </div>
            </div>
            <div className="flex flex-col justify-between rounded-lg border border-border bg-card px-4 py-3">
              <div className="text-xs text-muted-foreground">
                {t("browseModeLabel")}
              </div>
              <div className="mt-1 inline-flex rounded-md border border-border bg-muted/60 p-0.5 text-xs">
                <button
                  type="button"
                  data-testid="schema-diff-view-single"
                  aria-pressed={viewMode === "single"}
                  onClick={() => setViewMode("single")}
                  className={`flex-1 inline-flex items-center justify-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                    viewMode === "single"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <ListFilter className="size-3" aria-hidden />
                  {t("viewModeSingle")}
                </button>
                <button
                  type="button"
                  data-testid="schema-diff-view-all"
                  aria-pressed={viewMode === "all"}
                  onClick={() => setViewMode("all")}
                  className={`flex-1 inline-flex items-center justify-center gap-1 rounded px-2 py-1 font-medium transition-colors ${
                    viewMode === "all"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Layers className="size-3" aria-hidden />
                  {t("viewModeAll")}
                </button>
              </div>
            </div>
          </div>

          {diffResult.truncated ? (
            <div
              role="alert"
              data-testid="schema-diff-truncated-warning"
              className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                {t("truncatedWarning")}
                {diffResult.truncationReason
                  ? ` (${diffResult.truncationReason})`
                  : ""}
              </span>
            </div>
          ) : null}

          {diffResult.visibilityFiltered ? (
            <p className="text-xs text-muted-foreground">
              {t("visibilityNotice")}
            </p>
          ) : null}

          {diffResult.tableDiffs.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="size-5" aria-hidden />}
              title={t("noDriftTitle")}
              description={t("noDriftDescription")}
            />
          ) : (
            <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start">
              {/* Left Diffed-Tables Navigation Sidebar */}
              <aside
                aria-label={t("tableDiffsTitle")}
                className="space-y-3 rounded-lg border border-border bg-card p-3 lg:sticky lg:top-4"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-foreground">
                    {t("tableNavTitle", {
                      count: diffResult.tableDiffs.length,
                    })}
                  </span>
                  {viewMode === "single" && filteredTableDiffs.length > 1 ? (
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {activeTableIndex + 1} / {filteredTableDiffs.length}
                    </span>
                  ) : null}
                </div>

                <div className="relative">
                  <Search
                    className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground"
                    aria-hidden
                  />
                  <Input
                    value={tableFilterQuery}
                    onChange={(e) => setTableFilterQuery(e.target.value)}
                    placeholder={t("tableNavSearchPlaceholder")}
                    data-testid="schema-diff-nav-search"
                    className="h-8 pl-8 text-xs"
                  />
                </div>

                <div className="max-h-[420px] space-y-1 overflow-y-auto pr-0.5">
                  {filteredTableDiffs.map((td) => {
                    const isActive =
                      viewMode === "single" &&
                      activeTableDiff?.tableName === td.tableName;
                    const dotColor =
                      td.status === "missing_in_target"
                        ? "bg-emerald-500"
                        : td.status === "extra_in_target"
                          ? "bg-rose-500"
                          : "bg-amber-500";
                    return (
                      <button
                        key={td.tableName}
                        type="button"
                        data-testid={`schema-diff-nav-item-${td.tableName}`}
                        onClick={() => {
                          setActiveTableName(td.tableName);
                          if (viewMode === "all") {
                            document
                              .querySelector(
                                `[data-testid="schema-diff-table-${CSS.escape(td.tableName)}"]`,
                              )
                              ?.scrollIntoView({ behavior: "smooth", block: "start" });
                          }
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors ${
                          isActive
                            ? "border-primary/40 bg-primary/10 font-semibold text-foreground"
                            : "border-transparent text-muted-foreground hover:bg-accent hover:text-foreground"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className={`size-2 shrink-0 rounded-full ${dotColor}`}
                            aria-hidden
                          />
                          <span className="truncate font-mono">
                            {td.tableName}
                          </span>
                        </span>
                        <span className="shrink-0 text-[10px] text-muted-foreground">
                          {td.status === "missing_in_target"
                            ? "A"
                            : td.status === "extra_in_target"
                              ? "D"
                              : "M"}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {viewMode === "single" && filteredTableDiffs.length > 1 ? (
                  <div className="flex items-center gap-1.5 border-t border-border pt-2.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="schema-diff-prev-table"
                      className="h-7 flex-1 text-xs"
                      onClick={() => stepTable(-1)}
                    >
                      <ChevronLeft className="size-3.5" aria-hidden />
                      {t("prevTable")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="schema-diff-next-table"
                      className="h-7 flex-1 text-xs"
                      onClick={() => stepTable(1)}
                    >
                      {t("nextTable")}
                      <ChevronRight className="size-3.5" aria-hidden />
                    </Button>
                  </div>
                ) : null}
              </aside>

              {/* Right Main Diff + Per-Table Repair ALTER Area */}
              <div className="min-w-0 space-y-5">
                {viewMode === "single" ? (
                  activeTableDiff ? (
                    <div className="space-y-4">
                      <SqlCodeDiffView
                        tableDiff={activeTableDiff}
                        sourceLabel={sourceLabel}
                        targetLabel={targetLabel}
                        displayMode={displayMode}
                        onlyChanges={onlyChanges}
                        lifecycleHref={buildTableLifecycleHref({
                          targetId:
                            activeTableDiff.status === "missing_in_target"
                              ? diffResult.source.targetResourceId
                              : diffResult.target.targetResourceId,
                          database:
                            activeTableDiff.status === "missing_in_target"
                              ? diffResult.source.database
                              : diffResult.target.database,
                          schema:
                            activeTableDiff.status === "missing_in_target"
                              ? diffResult.source.schema
                              : diffResult.target.schema,
                          table: activeTableDiff.tableName,
                        })}
                        onDisplayModeChange={setDisplayMode}
                        onOnlyChangesChange={setOnlyChanges}
                      />
                      <TableRepairDdlPanel
                        key={`repair-${activeTableDiff.tableName}-${diffResult.diffSha256}`}
                        tableDiff={activeTableDiff}
                        statements={
                          statementsByTable.get(activeTableDiff.tableName) ?? []
                        }
                        includeDestructive={diffResult.includeDestructive}
                        canCreateDraft={canRunDiff && !diffLoading}
                        truncated={diffResult.truncated}
                        onCreateAtomicDraft={openAtomicDraftModal}
                        onCreateCombinedDraft={openCombinedDraftModal}
                      />
                    </div>
                  ) : null
                ) : (
                  filteredTableDiffs.map((td) => (
                    <div key={td.tableName} className="space-y-3">
                      <SqlCodeDiffView
                        tableDiff={td}
                        sourceLabel={sourceLabel}
                        targetLabel={targetLabel}
                        displayMode={displayMode}
                        onlyChanges={onlyChanges}
                        lifecycleHref={buildTableLifecycleHref({
                          targetId:
                            td.status === "missing_in_target"
                              ? diffResult.source.targetResourceId
                              : diffResult.target.targetResourceId,
                          database:
                            td.status === "missing_in_target"
                              ? diffResult.source.database
                              : diffResult.target.database,
                          schema:
                            td.status === "missing_in_target"
                              ? diffResult.source.schema
                              : diffResult.target.schema,
                          table: td.tableName,
                        })}
                        onDisplayModeChange={setDisplayMode}
                        onOnlyChangesChange={setOnlyChanges}
                      />
                      <TableRepairDdlPanel
                        key={`repair-all-${td.tableName}-${diffResult.diffSha256}`}
                        tableDiff={td}
                        statements={statementsByTable.get(td.tableName) ?? []}
                        includeDestructive={diffResult.includeDestructive}
                        canCreateDraft={canRunDiff && !diffLoading}
                        truncated={diffResult.truncated}
                        onCreateAtomicDraft={openAtomicDraftModal}
                        onCreateCombinedDraft={openCombinedDraftModal}
                      />
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* Governed SQL Change Draft Dialog (supports both atomic & per-table combined ALTER) */}
      <Dialog
        open={draftSnapshot !== null}
        onOpenChange={(open) => {
          if (!open && !draftSubmitting) {
            setDraftSnapshot(null);
            setDraftError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("dialogTitle")}</DialogTitle>
            <DialogDescription>{t("dialogDescription")}</DialogDescription>
          </DialogHeader>
          {draftSnapshot ? (
            <div className="space-y-3">
              {draftError ? (
                <div
                  role="alert"
                  className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  {draftError}
                </div>
              ) : null}
              <div
                data-testid="schema-diff-draft-target-summary"
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-muted/30 px-3 py-2 text-xs"
              >
                <span className="font-semibold text-foreground">
                  {t("draftTargetSummaryLabel")}:
                </span>
                <span className="font-medium text-foreground">
                  {draftSnapshot.diff.target.displayName ||
                    `#${draftSnapshot.diff.target.targetResourceId}`}
                </span>
                {targetTarget?.connectionContext.environment ? (
                  <span className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px] text-muted-foreground">
                    {targetTarget.connectionContext.environment}
                  </span>
                ) : null}
                <span className="font-mono text-muted-foreground">
                  {draftSnapshot.diff.target.database}
                  {draftSnapshot.diff.target.schema
                    ? `.${draftSnapshot.diff.target.schema}`
                    : ""}
                </span>
              </div>
              <pre className="max-h-40 overflow-auto rounded-md border border-border bg-muted/40 p-2.5 font-mono text-xs">
                <code>
                  {draftSnapshot.kind === "combined"
                    ? draftSnapshot.sql
                    : draftSnapshot.statement.sql}
                </code>
              </pre>
              <label className="block space-y-1 text-xs font-medium">
                <span>{t("draftTitleLabel")}</span>
                <Input
                  data-testid="schema-diff-draft-title"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                />
              </label>
              <label className="block space-y-1 text-xs font-medium">
                <span>{t("draftDescriptionLabel")}</span>
                <Textarea
                  rows={2}
                  value={draftDescription}
                  onChange={(e) => setDraftDescription(e.target.value)}
                />
              </label>
              <label className="block space-y-1 text-xs font-medium">
                <span>{t("draftRollbackLabel")}</span>
                <Textarea
                  rows={2}
                  data-testid="schema-diff-draft-rollback"
                  value={draftRollbackPlan}
                  placeholder={t("draftRollbackPlaceholder")}
                  onChange={(e) => setDraftRollbackPlan(e.target.value)}
                />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-xs font-medium">
                  <span>{t("draftRiskLabel")}</span>
                  <select
                    value={draftRiskLevel}
                    onChange={(e) =>
                      setDraftRiskLevel(e.target.value as ChangeRiskLevel)
                    }
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  >
                    <option value="low">{tRisks("low")}</option>
                    <option value="medium">{tRisks("medium")}</option>
                    <option value="high">{tRisks("high")}</option>
                    <option value="critical">{tRisks("critical")}</option>
                  </select>
                </label>
                {teams.length > 0 ? (
                  <label className="block space-y-1 text-xs font-medium">
                    <span>{t("draftTeamLabel")}</span>
                    <select
                      value={draftTeamId}
                      onChange={(e) => setDraftTeamId(e.target.value)}
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    >
                      <option value="">—</option>
                      {teams.map((team) => (
                        <option key={team.id} value={team.id}>
                          {team.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={draftSubmitting}
              onClick={() => setDraftSnapshot(null)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              data-testid="schema-diff-draft-submit"
              disabled={draftSubmitting || !draftSnapshot}
              onClick={() => void handleCreateDraft()}
            >
              {draftSubmitting ? t("draftSubmitting") : t("draftSubmit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
