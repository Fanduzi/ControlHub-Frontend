"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  CheckCircle2,
  Database,
  ExternalLink,
  FileCode2,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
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
} from "@/types/v110-schema-diff";

function isSQLSchemaDiffTarget(target: QueryTarget): boolean {
  const engine = target.connectionContext.engine.toLowerCase();
  return (
    engine === "mysql" ||
    engine === "mariadb" ||
    engine === "percona" ||
    engine === "tidb" ||
    engine === "postgresql"
  );
}

function defaultDatabaseForTarget(target?: QueryTarget): string {
  if (!target) return "";
  const firstNamed = target.connections?.find((c) => c.database.trim() !== "");
  if (firstNamed) return firstNamed.database;
  return "";
}

function defaultSchemaForTarget(target?: QueryTarget): string {
  if (!target) return "";
  if (target.connectionContext.engine.toLowerCase() !== "postgresql") return "";
  const first = target.connections?.find((c) => c.defaultSchema.trim() !== "");
  return first?.defaultSchema || "public";
}

export function SchemaDiffWorkbench() {
  const t = useTranslations("schemaDiff");
  const tErrors = useTranslations("errors");
  const session = useOperatorSession();
  const role = session.loading ? null : (session.identity?.role ?? null);
  const canCreateDraft = role === "admin" || role === "editor";

  const [targets, setTargets] = useState<QueryTarget[]>([]);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [bootLoading, setBootLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);

  const [sourceTargetId, setSourceTargetId] = useState<number>(0);
  const [sourceDatabase, setSourceDatabase] = useState("");
  const [sourceSchema, setSourceSchema] = useState("");
  const [targetTargetId, setTargetTargetId] = useState<number>(0);
  const [targetDatabase, setTargetDatabase] = useState("");
  const [targetSchema, setTargetSchema] = useState("");
  const [tablePrefix, setTablePrefix] = useState("");
  const [includeDestructive, setIncludeDestructive] = useState(false);

  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [diffResult, setDiffResult] = useState<SchemaDiffResponse | null>(null);
  const [staleHint, setStaleHint] = useState(false);

  const [selectedStatement, setSelectedStatement] =
    useState<SchemaDiffSynthesizedStatement | null>(null);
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

  useEffect(() => {
    let active = true;
    setBootLoading(true);
    setBootError(null);
    void Promise.all([
      getQueryTargets({ page: 1, pageSize: 100 }),
      listPublicTeams().catch(() => ({ items: [] as TeamSummary[] })),
    ])
      .then(([targetsRes, teamsRes]) => {
        if (!active) return;
        const sqlTargets = targetsRes.items.filter(isSQLSchemaDiffTarget);
        setTargets(sqlTargets);
        setTeams(teamsRes.items);
        if (sqlTargets.length > 0) {
          const src = sqlTargets[0];
          const dst = sqlTargets.length > 1 ? sqlTargets[1] : sqlTargets[0];
          setSourceTargetId(src.resourceId);
          setSourceDatabase(defaultDatabaseForTarget(src));
          setSourceSchema(defaultSchemaForTarget(src));
          setTargetTargetId(dst.resourceId);
          setTargetDatabase(defaultDatabaseForTarget(dst));
          setTargetSchema(defaultSchemaForTarget(dst));
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setBootError(
          err instanceof ApiError
            ? controlledErrorCopy(tErrors, err)
            : tErrors("unavailable"),
        );
      })
      .finally(() => {
        if (active) setBootLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tErrors]);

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

  function handleSourceTargetChange(nextId: number) {
    setSourceTargetId(nextId);
    const chosen = targets.find((item) => item.resourceId === nextId);
    setSourceDatabase(defaultDatabaseForTarget(chosen));
    setSourceSchema(defaultSchemaForTarget(chosen));
    setDiffResult(null);
    setStaleHint(false);
  }

  function handleTargetTargetChange(nextId: number) {
    setTargetTargetId(nextId);
    const chosen = targets.find((item) => item.resourceId === nextId);
    setTargetDatabase(defaultDatabaseForTarget(chosen));
    setTargetSchema(defaultSchemaForTarget(chosen));
    setDiffResult(null);
    setStaleHint(false);
  }

  async function handleRunDiff() {
    if (
      !sourceTargetId ||
      !targetTargetId ||
      !sourceDatabase.trim() ||
      !targetDatabase.trim()
    ) {
      return;
    }
    const attempt = ++diffAttemptRef.current;
    setDiffLoading(true);
    setDiffError(null);
    setStaleHint(false);
    setCreatedDraft(null);
    setSelectedStatement(null);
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
        ...(tablePrefix.trim() ? { tablePrefix: tablePrefix.trim() } : {}),
      });
      if (attempt !== diffAttemptRef.current) return;
      setDiffResult(result);
    } catch (err: unknown) {
      if (attempt !== diffAttemptRef.current) return;
      setDiffResult(null);
      setDiffError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      if (attempt === diffAttemptRef.current) {
        setDiffLoading(false);
      }
    }
  }

  function openCreateDraftModal(stmt: SchemaDiffSynthesizedStatement) {
    setSelectedStatement(stmt);
    setDraftError(null);
    setDraftTitle(
      `Schema diff: ${stmt.operationKind} on ${stmt.tableName}`.slice(0, 240),
    );
    setDraftDescription(
      `Synthesized from live Schema Diff (${diffResult?.source.database ?? sourceDatabase} -> ${diffResult?.target.database ?? targetDatabase}).`,
    );
    setDraftRollbackPlan("");
    setDraftRiskLevel(stmt.risky ? "high" : "medium");
    setDraftTeamId(teams[0] ? String(teams[0].id) : "");
  }

  async function handleCreateDraft() {
    if (!diffResult || !selectedStatement || draftSubmitting) return;
    setDraftSubmitting(true);
    setDraftError(null);
    try {
      const response = await createChangeFromSchemaDiff({
        sourceTargetId: diffResult.source.targetResourceId,
        sourceDatabase: diffResult.source.database,
        ...(diffResult.source.schema
          ? { sourceSchema: diffResult.source.schema }
          : {}),
        targetTargetId: diffResult.target.targetResourceId,
        targetDatabase: diffResult.target.database,
        ...(diffResult.target.schema
          ? { targetSchema: diffResult.target.schema }
          : {}),
        includeDestructive: diffResult.includeDestructive,
        expectedDiffSha256: diffResult.diffSha256,
        selectedStatementOrdinal: selectedStatement.ordinal,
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
      setCreatedDraft(response);
      setSelectedStatement(null);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === "schema_diff_stale") {
        setStaleHint(true);
      }
      setDraftError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setDraftSubmitting(false);
    }
  }

  return (
    <div className="space-y-6" data-testid="schema-diff-workbench">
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

      {bootError ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {bootError}
        </div>
      ) : null}

      {createdDraft ? (
        <div
          role="status"
          data-testid="schema-diff-draft-created"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden />
            {t("draftCreated", { key: createdDraft.change.changeKey })}
          </span>
          <Link
            href={`/changes/${createdDraft.change.id}`}
            data-testid="schema-diff-open-change-link"
            className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent"
          >
            {t("openChange")}
            <ExternalLink className="size-3" aria-hidden />
          </Link>
        </div>
      ) : null}

      {bootLoading ? (
        <div className="flex h-48 items-center justify-center rounded-xl border border-border bg-card">
          <Loader2
            className="size-5 animate-spin text-muted-foreground"
            aria-hidden
          />
        </div>
      ) : targets.length === 0 ? (
        <EmptyState title={t("noTargets")} description={t("emptyDescription")} />
      ) : (
        <div className="rounded-xl border border-border bg-card p-5 space-y-5">
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="space-y-3 rounded-lg border border-border bg-background p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Database className="size-4 text-primary" aria-hidden />
                {t("sourceTitle")}
              </div>
              <label className="block space-y-1 text-xs font-medium text-foreground">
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
                      {item.displayName} ({item.connectionContext.engine} ·{" "}
                      {item.connectionContext.environment})
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-xs font-medium text-foreground">
                  <span>{t("databaseLabel")}</span>
                  <Input
                    data-testid="schema-diff-source-db"
                    value={sourceDatabase}
                    onChange={(e) => {
                      setSourceDatabase(e.target.value);
                      setStaleHint(false);
                    }}
                    placeholder={t("databasePlaceholder")}
                  />
                </label>
                {sourceIsPG ? (
                  <label className="block space-y-1 text-xs font-medium text-foreground">
                    <span>{t("schemaLabel")}</span>
                    <Input
                      data-testid="schema-diff-source-schema"
                      value={sourceSchema}
                      onChange={(e) => setSourceSchema(e.target.value)}
                      placeholder={t("schemaPlaceholder")}
                    />
                  </label>
                ) : null}
              </div>
            </div>

            <div className="space-y-3 rounded-lg border border-border bg-background p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <ArrowRightLeft className="size-4 text-primary" aria-hidden />
                {t("targetTitle")}
              </div>
              <label className="block space-y-1 text-xs font-medium text-foreground">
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
                      {item.displayName} ({item.connectionContext.engine} ·{" "}
                      {item.connectionContext.environment})
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-xs font-medium text-foreground">
                  <span>{t("databaseLabel")}</span>
                  <Input
                    data-testid="schema-diff-target-db"
                    value={targetDatabase}
                    onChange={(e) => {
                      setTargetDatabase(e.target.value);
                      setStaleHint(false);
                    }}
                    placeholder={t("databasePlaceholder")}
                  />
                </label>
                {targetIsPG ? (
                  <label className="block space-y-1 text-xs font-medium text-foreground">
                    <span>{t("schemaLabel")}</span>
                    <Input
                      data-testid="schema-diff-target-schema"
                      value={targetSchema}
                      onChange={(e) => setTargetSchema(e.target.value)}
                      placeholder={t("schemaPlaceholder")}
                    />
                  </label>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4 border-t border-border pt-4">
            <div className="flex flex-wrap items-end gap-4">
              <label className="block space-y-1 text-xs font-medium text-foreground">
                <span>{t("tablePrefixLabel")}</span>
                <Input
                  data-testid="schema-diff-table-prefix"
                  value={tablePrefix}
                  onChange={(e) => setTablePrefix(e.target.value)}
                  placeholder={t("tablePrefixPlaceholder")}
                  className="w-56"
                />
              </label>
              <label className="inline-flex items-center gap-2 pb-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  data-testid="schema-diff-include-destructive"
                  checked={includeDestructive}
                  onChange={(e) => setIncludeDestructive(e.target.checked)}
                  className="accent-primary"
                />
                <span>{t("includeDestructive")}</span>
              </label>
            </div>
            <Button
              type="button"
              data-testid="schema-diff-run-button"
              disabled={
                diffLoading ||
                !sourceTargetId ||
                !targetTargetId ||
                !sourceDatabase.trim() ||
                !targetDatabase.trim()
              }
              onClick={() => void handleRunDiff()}
            >
              {diffLoading ? (
                <>
                  <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden />
                  {t("runningDiff")}
                </>
              ) : (
                t("runDiff")
              )}
            </Button>
          </div>
        </div>
      )}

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

      {!diffLoading && !diffResult && !diffError && targets.length > 0 ? (
        <EmptyState title={t("emptyTitle")} description={t("emptyDescription")} />
      ) : null}

      {diffResult ? (
        <div className="space-y-5" data-testid="schema-diff-result">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-border bg-card px-4 py-3">
              <p className="text-xs text-muted-foreground">
                {t("summaryMissing")}
              </p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {diffResult.tablesMissingInTarget}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-card px-4 py-3">
              <p className="text-xs text-muted-foreground">
                {t("summaryModified")}
              </p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {diffResult.tablesModified}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-card px-4 py-3">
              <p className="text-xs text-muted-foreground">
                {t("summaryExtra")}
              </p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">
                {diffResult.tablesExtraInTarget}
              </p>
            </div>
            <div className="rounded-lg border border-border bg-card px-4 py-3">
              <p className="text-xs text-muted-foreground">
                {t("summaryDigest")}
              </p>
              <p
                className="mt-1 truncate font-mono text-xs text-foreground"
                title={diffResult.diffSha256}
                data-testid="schema-diff-sha"
              >
                {diffResult.diffSha256.slice(0, 16)}…
              </p>
            </div>
          </div>

          {diffResult.truncated ? (
            <div
              role="alert"
              data-testid="schema-diff-truncated-banner"
              className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200"
            >
              <AlertTriangle className="size-4 shrink-0" aria-hidden />
              <span>{t("truncatedWarning")}</span>
            </div>
          ) : null}

          {diffResult.visibilityFiltered ? (
            <p className="text-xs text-muted-foreground">
              {t("visibilityNotice")}
            </p>
          ) : null}

          {diffResult.tableDiffs.length === 0 &&
          diffResult.statements.length === 0 ? (
            <EmptyState
              title={t("noDriftTitle")}
              description={t("noDriftDescription")}
            />
          ) : (
            <>
              <section className="rounded-xl border border-border bg-card p-5 space-y-3">
                <h2 className="text-sm font-semibold text-foreground">
                  {t("tableDiffsTitle")} ({diffResult.tableDiffs.length})
                </h2>
                <div className="space-y-3">
                  {diffResult.tableDiffs.map((table) => (
                    <div
                      key={table.tableName}
                      data-testid={`schema-diff-table-${table.tableName}`}
                      className="rounded-lg border border-border bg-background p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-sm font-semibold text-foreground">
                          {table.tableName}
                        </span>
                        <Badge
                          variant={
                            table.status === "extra_in_target"
                              ? "destructive"
                              : "secondary"
                          }
                        >
                          {table.status === "missing_in_target"
                            ? t("statusMissingInTarget")
                            : table.status === "modified"
                              ? t("statusModified")
                              : t("statusExtraInTarget")}
                        </Badge>
                      </div>
                      {table.columnDiffs && table.columnDiffs.length > 0 ? (
                        <div className="space-y-1">
                          <p className="text-xs font-medium text-muted-foreground">
                            {t("columnsLabel")}
                          </p>
                          <ul className="space-y-1 text-xs font-mono">
                            {table.columnDiffs.map((col) => (
                              <li
                                key={`${table.tableName}-${col.columnName}`}
                                className="flex flex-wrap items-center gap-2 text-foreground"
                              >
                                <span className="font-semibold">
                                  {col.columnName}
                                </span>
                                <span className="text-muted-foreground">
                                  [{col.status}]
                                </span>
                                {col.sourceType ? (
                                  <span>src: {col.sourceType}</span>
                                ) : null}
                                {col.targetType ? (
                                  <span>dst: {col.targetType}</span>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      {table.indexDiffs && table.indexDiffs.length > 0 ? (
                        <div className="space-y-1">
                          <p className="text-xs font-medium text-muted-foreground">
                            {t("indexesLabel")}
                          </p>
                          <ul className="space-y-1 text-xs font-mono">
                            {table.indexDiffs.map((idx) => (
                              <li
                                key={`${table.tableName}-${idx.indexName}`}
                                className="text-foreground"
                              >
                                {idx.indexName} [{idx.status}]
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-xl border border-border bg-card p-5 space-y-3">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <FileCode2 className="size-4 text-primary" aria-hidden />
                    {t("statementsTitle")} ({diffResult.statements.length})
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("statementsDescription")}
                  </p>
                </div>
                {!canCreateDraft ? (
                  <p className="text-xs text-muted-foreground">
                    {t("viewerReadOnly")}
                  </p>
                ) : null}
                <div className="space-y-3">
                  {diffResult.statements.map((stmt) => {
                    const draftDisabled =
                      !canCreateDraft ||
                      !stmt.compileEligible ||
                      diffResult.truncated;
                    return (
                      <div
                        key={stmt.ordinal}
                        data-testid={`schema-diff-stmt-${stmt.ordinal}`}
                        className="rounded-lg border border-border bg-background p-4 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-muted-foreground">
                              #{stmt.ordinal}
                            </span>
                            <span className="font-mono text-xs font-semibold text-foreground">
                              {stmt.tableName}
                            </span>
                            <Badge variant="outline">
                              {stmt.operationKind}
                            </Badge>
                            {stmt.compileEligible ? (
                              <Badge variant="secondary">
                                {t("badgeCompileEligible")}
                              </Badge>
                            ) : (
                              <Badge variant="outline">
                                {t("badgePreviewOnly")}
                              </Badge>
                            )}
                            {stmt.destructive ? (
                              <Badge variant="destructive">
                                {t("badgeDestructive")}
                              </Badge>
                            ) : null}
                            {stmt.risky ? (
                              <Badge variant="destructive">
                                {t("badgeRisky")}
                              </Badge>
                            ) : null}
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            data-testid={`schema-diff-create-draft-${stmt.ordinal}`}
                            disabled={draftDisabled}
                            onClick={() => openCreateDraftModal(stmt)}
                          >
                            {t("createDraftButton")}
                          </Button>
                        </div>
                        <pre className="overflow-x-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs text-foreground">
                          <code>{stmt.sql}</code>
                        </pre>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                          <span>
                            {t("modeLabel")}:{" "}
                            <strong className="font-mono text-foreground">
                              {stmt.suggestedExecutionMode}
                            </strong>
                          </span>
                          {stmt.previewOnlyReason ? (
                            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                              <ShieldAlert className="size-3.5" aria-hidden />
                              {stmt.previewOnlyReason}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          )}
        </div>
      ) : null}

      <Dialog
        open={selectedStatement !== null}
        onOpenChange={(open) => {
          if (!open && !draftSubmitting) {
            setSelectedStatement(null);
            setDraftError(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("dialogTitle")}</DialogTitle>
            <DialogDescription>{t("dialogDescription")}</DialogDescription>
          </DialogHeader>
          {selectedStatement ? (
            <div className="space-y-3">
              {draftError ? (
                <div
                  role="alert"
                  className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  {draftError}
                </div>
              ) : null}
              <pre className="max-h-32 overflow-auto rounded-md border border-border bg-muted/40 p-2.5 font-mono text-xs">
                <code>{selectedStatement.sql}</code>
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
                <Input
                  value={draftRollbackPlan}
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
                    <option value="low">low</option>
                    <option value="medium">medium</option>
                    <option value="high">high</option>
                    <option value="critical">critical</option>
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
              onClick={() => setSelectedStatement(null)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              data-testid="schema-diff-draft-submit"
              disabled={draftSubmitting || !selectedStatement}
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
