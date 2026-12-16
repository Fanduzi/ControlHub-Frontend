"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CheckCircle2,
  Columns3,
  ExternalLink,
  KeyRound,
  Loader2,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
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
import { formatLabel } from "@/lib/format";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import { createDatabaseSlowQueryIndexDraft } from "@/services/db-slow-queries";
import { getObjectDetails, getSchemaSchemas } from "@/services/query-schema";
import type { DBDiagEngine } from "@/types/db-diagnostics";
import type {
  DBSlowQueryDraftIndexResponse,
  DBSlowQueryTopItem,
} from "@/types/db-slow-queries";

export type DBDiagIndexDraftDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resourceId: number;
  targetGeneration: number;
  resourceName: string;
  engine: DBDiagEngine;
  canDraftIndex: boolean;
  item: DBSlowQueryTopItem | null;
  onCreated?: (resp: DBSlowQueryDraftIndexResponse) => void;
};

function inferTableNameFromDigest(sqlText?: string | null): string {
  if (!sqlText) return "";
  const match = sqlText.match(
    /\b(?:FROM|UPDATE|INTO|JOIN)\s+[`"]?(?:[a-zA-Z0-9_$]+[`"]?\.[`"]?)?([a-zA-Z0-9_$]+)[`"]?/i,
  );
  return match?.[1] ?? "";
}

function exampleIndexDDL(engine: DBDiagEngine, schemaName: string): string {
  if (engine === "postgresql") {
    const safeSchema = schemaName.trim() || "public";
    return `CREATE INDEX CONCURRENTLY idx_orders_customer ON ${safeSchema}.orders (customer_id);`;
  }
  return "ALTER TABLE orders ADD INDEX idx_orders_customer (customer_id);";
}

function exampleRollbackDDL(engine: DBDiagEngine, schemaName: string): string {
  if (engine === "postgresql") {
    const safeSchema = schemaName.trim() || "public";
    return `DROP INDEX CONCURRENTLY IF EXISTS ${safeSchema}.idx_orders_customer;`;
  }
  return "ALTER TABLE orders DROP INDEX idx_orders_customer;";
}

export function DBDiagIndexDraftDialog({
  open,
  onOpenChange,
  resourceId,
  targetGeneration,
  resourceName,
  engine,
  canDraftIndex,
  item,
  onCreated,
}: DBDiagIndexDraftDialogProps) {
  const t = useTranslations("dbDiagnostics.insights.slowDigests.draftDialog");
  const tSqlModes = useTranslations("sqlExecution.modes");
  const tChanges = useTranslations("changes");
  const tErrors = useTranslations("errors");
  const isPG = engine === "postgresql";

  const [databaseName, setDatabaseName] = useState("");
  const [schemaName, setSchemaName] = useState("");
  const [tableName, setTableName] = useState("");
  const [title, setTitle] = useState("");
  const [sql, setSql] = useState("");
  const [rollbackPlan, setRollbackPlan] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<DBSlowQueryDraftIndexResponse | null>(
    null,
  );

  const sessionGenRef = useRef(0);
  const itemKey = item ? `${item.schemaName}:${item.digest}` : "";
  const effectiveOpen = open && canDraftIndex && item !== null;

  useEffect(() => {
    sessionGenRef.current += 1;
    if (!effectiveOpen || !item) {
      setSubmitting(false);
      setResult(null);
      setErrorMessage(null);
      return;
    }
    const rawSchema = item.schemaName?.trim() ?? "";
    const inferredTable = inferTableNameFromDigest(item.digestText);
    // PostgreSQL slow-query collector populates `schemaName` with `pg_database.datname`,
    // so prefill the database field with `rawSchema` and default the namespace to `public`.
    setDatabaseName(rawSchema);
    setSchemaName(isPG ? "public" : "");
    setTableName(inferredTable);
    setTitle("");
    setSql("");
    setRollbackPlan("");
    setSubmitting(false);
    setErrorMessage(null);
    setResult(null);
  }, [effectiveOpen, resourceId, targetGeneration, engine, isPG, itemKey, item]);

  const trimmedDb = databaseName.trim();
  const trimmedSchemaForLookup = schemaName.trim();
  const trimmedTable = tableName.trim();

  const pgSchemasQuery = useQuery({
    queryKey: [
      "slow-query-index-draft",
      "pg-schemas",
      resourceId,
      trimmedDb,
    ],
    enabled: effectiveOpen && !result && isPG && Boolean(trimmedDb),
    retry: false,
    staleTime: 60_000,
    queryFn: ({ signal }) =>
      getSchemaSchemas(resourceId, {
        database: trimmedDb,
        pageSize: 100,
        signal,
      }),
  });
  const availablePgSchemas = (pgSchemasQuery.data?.items ?? []).map(
    (s) => s.name,
  );

  const tableSchemaQuery = useQuery({
    queryKey: [
      "slow-query-index-draft",
      "table-schema",
      resourceId,
      trimmedDb,
      isPG ? trimmedSchemaForLookup : "",
      trimmedTable,
    ],
    enabled:
      effectiveOpen &&
      !result &&
      Boolean(trimmedDb) &&
      Boolean(trimmedTable) &&
      (!isPG || Boolean(trimmedSchemaForLookup)),
    retry: false,
    staleTime: 60_000,
    queryFn: ({ signal }) =>
      getObjectDetails(resourceId, {
        database: trimmedDb,
        ...(isPG && trimmedSchemaForLookup
          ? { schema: trimmedSchemaForLookup }
          : {}),
        name: trimmedTable,
        kind: "table",
        signal,
      }),
  });

  const handleOpenChange = (next: boolean) => {
    if (!next && submitting) {
      return;
    }
    onOpenChange(next);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!item || !canDraftIndex || submitting) return;

    const trimmedDB = databaseName.trim();
    const trimmedSchema = schemaName.trim();
    const trimmedSQL = sql.trim();

    if (!trimmedDB) {
      setErrorMessage(t("databaseRequired"));
      return;
    }
    if (isPG && !trimmedSchema) {
      setErrorMessage(t("schemaRequired"));
      return;
    }
    if (!trimmedSQL) {
      setErrorMessage(t("sqlRequired"));
      return;
    }

    const myGen = sessionGenRef.current;
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const effectiveTitle =
        title.trim() ||
        t("autoTitle", {
          table: trimmedTable || trimmedDB,
          digest: item.digest.slice(0, 10),
        });
      const effectiveDescription = t("autoDescription", {
        resource: resourceName,
        database: trimmedDB,
        digest: item.digest.slice(0, 12),
      });
      const resp = await createDatabaseSlowQueryIndexDraft(resourceId, {
        databaseName: trimmedDB,
        ...(isPG ? { schemaName: trimmedSchema } : {}),
        ...(item.digest ? { digest: item.digest } : {}),
        title: effectiveTitle,
        description: effectiveDescription,
        sql: trimmedSQL,
        ...(rollbackPlan.trim() ? { rollbackPlan: rollbackPlan.trim() } : {}),
      });
      if (sessionGenRef.current !== myGen) return;
      setResult(resp);
      onCreated?.(resp);
    } catch (err) {
      if (sessionGenRef.current !== myGen) return;
      setErrorMessage(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (sessionGenRef.current === myGen) {
        setSubmitting(false);
      }
    }
  };

  const suggestedModeKey =
    engine === "postgresql"
      ? "pg_safe_ddl"
      : engine === "tidb"
        ? "tidb_native_ddl"
        : "mysql_inplace";
  const localizeMode = (mode: string) =>
    tSqlModes.has(mode) ? tSqlModes(mode) : mode;
  const localizeChangeStatus = (status: string) =>
    tChanges.has(`statuses.${status}`) ? tChanges(`statuses.${status}`) : status;
  const localizeRisk = (risk: string) =>
    tChanges.has(`riskLevels.${risk}`) ? tChanges(`riskLevels.${risk}`) : risk;

  return (
    <Dialog open={effectiveOpen} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
        data-testid="db-diag-index-draft-dialog"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wrench className="size-4 text-primary" aria-hidden />
            {t("title")}
          </DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        {item ? (
          <div className="min-w-0 space-y-4">
            <div className="min-w-0 space-y-1.5 rounded-lg border border-border bg-muted/20 p-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-foreground">
                  {resourceName}
                </span>
                <Badge variant="outline" className="text-[11px]">
                  {formatLabel(engine)}
                </Badge>
                <Badge variant="secondary" className="text-[11px]">
                  {localizeMode(suggestedModeKey)}
                </Badge>
                <span
                  className="font-mono text-[11px] text-muted-foreground"
                  title={item.digest}
                >
                  {item.digest.length > 12
                    ? `${item.digest.slice(0, 12)}…`
                    : item.digest}
                </span>
              </div>
              {item.digestText ? (
                <p className="line-clamp-3 break-words font-mono text-[11px] text-muted-foreground">
                  {item.digestText}
                </p>
              ) : null}
            </div>

            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-foreground">
              <ShieldAlert
                className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
                aria-hidden
              />
              <span>{t("governanceNote")}</span>
            </div>

            {result ? (
              <div
                data-testid="db-diag-index-draft-success"
                className="space-y-3 rounded-lg border border-emerald-500/35 bg-emerald-500/5 p-4 text-sm"
              >
                <div className="flex items-center gap-2 font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="size-4 shrink-0" aria-hidden />
                  <span>
                    {t("createdHeading", {
                      id: result.change.changeKey || `#${result.change.id}`,
                    })}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="outline">
                    {localizeChangeStatus(result.change.status)}
                  </Badge>
                  <Badge variant="secondary">
                    {localizeMode(result.suggestedExecutionMode)}
                  </Badge>
                  <Badge variant="outline">
                    {t("precheckRisk", {
                      risk: localizeRisk(result.precheck.riskLevel),
                    })}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t("createdNextStep")}
                </p>
                <DialogFooter className="gap-2 sm:justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleOpenChange(false)}
                  >
                    {t("close")}
                  </Button>
                  <Link
                    href={result.reviewPath}
                    className={buttonVariants({ size: "default" })}
                    data-testid="db-diag-index-draft-review-link"
                  >
                    {t("openChangeDetail")}
                    <ExternalLink className="ml-1.5 size-3.5" aria-hidden />
                  </Link>
                </DialogFooter>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="min-w-0 space-y-3">
                <div
                  className={`grid gap-3 ${isPG ? "sm:grid-cols-2" : "grid-cols-1"}`}
                >
                  <div className="min-w-0 space-y-1">
                    <label
                      htmlFor="slow-idx-db-name"
                      className="text-xs font-medium text-foreground"
                    >
                      {t("databaseLabel")}
                    </label>
                    <Input
                      id="slow-idx-db-name"
                      data-testid="slow-idx-db-input"
                      value={databaseName}
                      onChange={(e) => setDatabaseName(e.target.value)}
                      placeholder={t("databasePlaceholder")}
                      disabled={submitting}
                    />
                  </div>
                  {isPG ? (
                    <div className="min-w-0 space-y-1">
                      <label
                        htmlFor="slow-idx-schema-name"
                        className="text-xs font-medium text-foreground"
                      >
                        {t("schemaLabel")}
                      </label>
                      <Input
                        id="slow-idx-schema-name"
                        data-testid="slow-idx-schema-input"
                        list={
                          availablePgSchemas.length > 0
                            ? "slow-idx-pg-schemas"
                            : undefined
                        }
                        value={schemaName}
                        onChange={(e) => setSchemaName(e.target.value)}
                        placeholder="public"
                        disabled={submitting}
                      />
                      {availablePgSchemas.length > 0 ? (
                        <datalist id="slow-idx-pg-schemas">
                          {availablePgSchemas.map((name) => (
                            <option key={name} value={name} />
                          ))}
                        </datalist>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="min-w-0 space-y-2 rounded-lg border border-border bg-muted/15 p-3">
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <label
                        htmlFor="slow-idx-table-name"
                        className="text-xs font-medium text-foreground"
                      >
                        {t("tablePreviewLabel")}
                      </label>
                      <Input
                        id="slow-idx-table-name"
                        data-testid="slow-idx-table-input"
                        value={tableName}
                        onChange={(e) => setTableName(e.target.value)}
                        placeholder={t("tablePreviewPlaceholder")}
                        className="h-8 font-mono text-xs"
                        disabled={submitting}
                      />
                    </div>
                  </div>
                  {tableSchemaQuery.isFetching ? (
                    <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Loader2 className="size-3 animate-spin" aria-hidden />
                      {t("tablePreviewLoading")}
                    </p>
                  ) : tableSchemaQuery.data ? (
                    <div
                      data-testid="slow-idx-table-schema-preview"
                      className="space-y-2 text-[11px]"
                    >
                      <div className="space-y-1">
                        <p className="flex items-center gap-1 font-medium text-foreground">
                          <Columns3 className="size-3 text-primary" aria-hidden />
                          {t("tablePreviewColumns", {
                            count: tableSchemaQuery.data.columns.length,
                          })}
                        </p>
                        <div className="flex flex-wrap gap-1">
                          {tableSchemaQuery.data.columns.slice(0, 24).map((col) => (
                            <span
                              key={col.name}
                              className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-foreground"
                            >
                              {col.name}{" "}
                              <span className="text-muted-foreground">
                                ({col.databaseType})
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="space-y-1">
                        <p className="flex items-center gap-1 font-medium text-foreground">
                          <KeyRound className="size-3 text-primary" aria-hidden />
                          {t("tablePreviewIndexes", {
                            count: tableSchemaQuery.data.indexes.length,
                          })}
                        </p>
                        {tableSchemaQuery.data.indexes.length === 0 ? (
                          <p className="text-muted-foreground">
                            {t("tablePreviewNoIndexes")}
                          </p>
                        ) : (
                          <ul className="space-y-0.5 font-mono text-[10px] text-muted-foreground">
                            {tableSchemaQuery.data.indexes.map((idx) => (
                              <li key={idx.name}>
                                <span className="text-foreground">
                                  {idx.name}
                                </span>{" "}
                                ({idx.columns.join(", ")})
                                {idx.unique ? " [UNIQUE]" : ""}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="min-w-0 space-y-1">
                  <label
                    htmlFor="slow-idx-title"
                    className="text-xs font-medium text-foreground"
                  >
                    {t("titleLabel")}
                  </label>
                  <Input
                    id="slow-idx-title"
                    data-testid="slow-idx-title-input"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={t("titlePlaceholder")}
                    disabled={submitting}
                  />
                </div>

                <div className="min-w-0 space-y-1">
                  <label
                    htmlFor="slow-idx-sql"
                    className="text-xs font-medium text-foreground"
                  >
                    {t("sqlLabel")}
                  </label>
                  <Textarea
                    id="slow-idx-sql"
                    data-testid="slow-idx-sql-input"
                    rows={4}
                    className="font-mono text-xs"
                    value={sql}
                    placeholder={exampleIndexDDL(engine, schemaName)}
                    onChange={(e) => setSql(e.target.value)}
                    disabled={submitting}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {isPG ? t("sqlHintPG") : t("sqlHintMySQL")}
                  </p>
                </div>

                <div className="min-w-0 space-y-1">
                  <label
                    htmlFor="slow-idx-rollback"
                    className="text-xs font-medium text-foreground"
                  >
                    {t("rollbackLabel")}
                  </label>
                  <Textarea
                    id="slow-idx-rollback"
                    data-testid="slow-idx-rollback-input"
                    rows={2}
                    className="font-mono text-xs"
                    value={rollbackPlan}
                    placeholder={exampleRollbackDDL(engine, schemaName)}
                    onChange={(e) => setRollbackPlan(e.target.value)}
                    disabled={submitting}
                  />
                </div>

                {errorMessage ? (
                  <p
                    role="alert"
                    data-testid="db-diag-index-draft-error"
                    className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
                  >
                    {errorMessage}
                  </p>
                ) : null}

                <DialogFooter className="gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleOpenChange(false)}
                    disabled={submitting}
                  >
                    {t("cancel")}
                  </Button>
                  <Button
                    type="submit"
                    disabled={submitting}
                    data-testid="db-diag-index-draft-submit"
                  >
                    <StablePendingLabel
                      pending={submitting}
                      idle={t("submit")}
                      pendingLabel={t("submitting")}
                    />
                  </Button>
                </DialogFooter>
              </form>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
