"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { CheckCircle2, ExternalLink, ShieldAlert, Wrench } from "lucide-react";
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
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import { createDatabaseSlowQueryIndexDraft } from "@/services/db-slow-queries";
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
};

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
}: DBDiagIndexDraftDialogProps) {
  const t = useTranslations("dbDiagnostics.insights.slowDigests.draftDialog");
  const tErrors = useTranslations("errors");
  const isPG = engine === "postgresql";

  const [databaseName, setDatabaseName] = useState("");
  const [schemaName, setSchemaName] = useState("");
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
    setDatabaseName(isPG ? "" : rawSchema);
    setSchemaName(isPG ? rawSchema || "public" : "");
    setTitle("");
    setSql("");
    setRollbackPlan("");
    setSubmitting(false);
    setErrorMessage(null);
    setResult(null);
  }, [effectiveOpen, resourceId, targetGeneration, engine, isPG, itemKey, item]);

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
      const resp = await createDatabaseSlowQueryIndexDraft(resourceId, {
        databaseName: trimmedDB,
        ...(isPG ? { schemaName: trimmedSchema } : {}),
        ...(item.digest ? { digest: item.digest } : {}),
        ...(title.trim() ? { title: title.trim() } : {}),
        sql: trimmedSQL,
        ...(rollbackPlan.trim() ? { rollbackPlan: rollbackPlan.trim() } : {}),
      });
      if (sessionGenRef.current !== myGen) return;
      setResult(resp);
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

  const suggestedModeLabel =
    engine === "postgresql"
      ? "pg_safe_ddl"
      : engine === "tidb"
        ? "tidb_native_ddl"
        : "mysql_inplace";
  const rawSchema = item?.schemaName?.trim() ?? "";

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
                <Badge variant="outline" className="font-mono text-[11px]">
                  {engine}
                </Badge>
                <Badge variant="secondary" className="font-mono text-[11px]">
                  {suggestedModeLabel}
                </Badge>
                <span className="break-all font-mono text-[11px] text-muted-foreground">
                  {item.digest}
                </span>
              </div>
              {item.digestText ? (
                <p className="line-clamp-2 break-words font-mono text-[11px] text-muted-foreground">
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
                  <span>{t("createdHeading", { id: result.change.id })}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="outline">{result.change.status}</Badge>
                  <Badge variant="secondary" className="font-mono">
                    {result.suggestedExecutionMode}
                  </Badge>
                  <Badge variant="outline">
                    {t("precheckRisk", { risk: result.precheck.riskLevel })}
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
                        value={schemaName}
                        onChange={(e) => setSchemaName(e.target.value)}
                        placeholder="public"
                        disabled={submitting}
                      />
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
                    placeholder={exampleIndexDDL(engine, rawSchema)}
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
                    placeholder={exampleRollbackDDL(engine, rawSchema)}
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
