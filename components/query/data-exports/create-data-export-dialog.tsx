"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import { createDataExport } from "@/services/data-exports";
import type {
  DataExportFormat,
  DataExportTicket,
  DataExportWorkbenchDraft,
} from "@/types/data-export";
import type { QueryTarget } from "@/types/query-target";

const SUPPORTED_EXPORT_ENGINES = new Set(["mysql", "tidb", "postgresql"]);

export function isDataExportTargetEligible(target: QueryTarget): boolean {
  const engine = target.connectionContext.engine.toLowerCase();
  return SUPPORTED_EXPORT_ENGINES.has(engine) && target.readiness === "ready";
}

function isProductionTarget(target: QueryTarget | undefined): boolean {
  if (!target) return false;
  const env = target.connectionContext.environment.trim().toLowerCase();
  return env === "production" || env === "prod";
}

function defaultScopeForTarget(target: QueryTarget | undefined): {
  databaseName: string;
  schemaName: string;
  defaultMaxRows: string;
} {
  const defaultMaxRows = isProductionTarget(target) ? "5000" : "10000";
  if (!target) {
    return { databaseName: "", schemaName: "", defaultMaxRows };
  }
  const engine = target.connectionContext.engine.toLowerCase();
  if (engine === "postgresql") {
    const firstConn =
      target.connections?.find((c) => c.enabled && c.database) ??
      target.connections?.find((c) => c.database);
    return {
      databaseName: firstConn?.database ?? "",
      schemaName: firstConn?.defaultSchema || "public",
      defaultMaxRows,
    };
  }
  return { databaseName: "", schemaName: "", defaultMaxRows };
}

type CreateDataExportDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targets: readonly QueryTarget[];
  initialDraft?: DataExportWorkbenchDraft | null;
  onCreated: (ticket: DataExportTicket) => void;
};

export function CreateDataExportDialog({
  open,
  onOpenChange,
  targets,
  initialDraft,
  onCreated,
}: CreateDataExportDialogProps) {
  const t = useTranslations("dataExports");
  const tErrors = useTranslations("errors");
  const eligibleTargets = useMemo(
    () => targets.filter(isDataExportTargetEligible),
    [targets],
  );

  const [targetResourceId, setTargetResourceId] = useState<string>("");
  const [databaseName, setDatabaseName] = useState<string>("");
  const [schemaName, setSchemaName] = useState<string>("");
  const [format, setFormat] = useState<DataExportFormat>("csv");
  const [maxRows, setMaxRows] = useState<string>("10000");
  const [maxDownloads, setMaxDownloads] = useState<string>("1");
  const [ttlHours, setTtlHours] = useState<string>("24");
  const [statement, setStatement] = useState<string>("");
  const [reason, setReason] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const submitGenRef = useRef(0);

  const selectedTarget = useMemo(
    () =>
      eligibleTargets.find(
        (item) => String(item.resourceId) === targetResourceId,
      ),
    [eligibleTargets, targetResourceId],
  );
  const isPostgres =
    selectedTarget?.connectionContext.engine.toLowerCase() === "postgresql";
  const isProd = isProductionTarget(selectedTarget);
  const maxRowsCeiling = isProd ? 10000 : 50000;

  useEffect(() => {
    if (!open) {
      submitGenRef.current += 1;
      setSubmitting(false);
      setErrorMessage(null);
      return;
    }
    setErrorMessage(null);
    const matched = initialDraft
      ? eligibleTargets.find(
          (item) => item.resourceId === initialDraft.targetResourceId,
        )
      : undefined;
    const chosen = matched ?? eligibleTargets[0];
    const defaults = defaultScopeForTarget(chosen);

    if (chosen) {
      setTargetResourceId(String(chosen.resourceId));
      setDatabaseName(
        matched && initialDraft?.databaseName
          ? initialDraft.databaseName
          : defaults.databaseName,
      );
      setSchemaName(
        chosen.connectionContext.engine.toLowerCase() === "postgresql"
          ? matched && initialDraft?.schemaName
            ? initialDraft.schemaName
            : defaults.schemaName
          : "",
      );
      setMaxRows(defaults.defaultMaxRows);
    } else {
      setTargetResourceId("");
      setDatabaseName("");
      setSchemaName("");
      setMaxRows("10000");
    }
    setFormat("csv");
    setMaxDownloads("1");
    setTtlHours("24");
    setStatement(initialDraft?.statement ?? "");
    setReason("");
  }, [open, initialDraft, eligibleTargets]);

  function handleTargetChange(nextId: string) {
    setTargetResourceId(nextId);
    setErrorMessage(null);
    const next = eligibleTargets.find(
      (item) => String(item.resourceId) === nextId,
    );
    const defaults = defaultScopeForTarget(next);
    setDatabaseName(defaults.databaseName);
    setSchemaName(defaults.schemaName);
    setMaxRows(defaults.defaultMaxRows);
  }

  function handlePostgresDatabaseChange(nextDb: string) {
    setDatabaseName(nextDb);
    const conn = selectedTarget?.connections?.find(
      (c) => c.database === nextDb,
    );
    if (conn?.defaultSchema) {
      setSchemaName(conn.defaultSchema);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setErrorMessage(null);

    const parsedTargetId = Number(targetResourceId);
    if (
      !Number.isInteger(parsedTargetId) ||
      parsedTargetId <= 0 ||
      !selectedTarget
    ) {
      setErrorMessage(t("create.validationMissingTarget"));
      return;
    }
    const trimmedDb = databaseName.trim();
    if (!trimmedDb) {
      setErrorMessage(t("create.validationMissingDatabase"));
      return;
    }
    const trimmedSchema = schemaName.trim();
    if (isPostgres && !trimmedSchema) {
      setErrorMessage(t("create.validationMissingSchema"));
      return;
    }
    const trimmedSql = statement.trim();
    if (!trimmedSql) {
      setErrorMessage(t("create.validationMissingStatement"));
      return;
    }
    const trimmedReason = reason.trim();
    if (Array.from(trimmedReason).length < 5) {
      setErrorMessage(t("create.validationShortReason"));
      return;
    }

    const parsedMaxRows = Number(maxRows);
    const parsedMaxDownloads = Number(maxDownloads);
    const parsedTtlHours = Number(ttlHours);
    if (
      !Number.isInteger(parsedMaxRows) ||
      parsedMaxRows < 1 ||
      parsedMaxRows > maxRowsCeiling
    ) {
      setErrorMessage(
        isProd ? t("create.maxRowsHintProd") : t("create.maxRowsHintNonProd"),
      );
      return;
    }
    if (
      !Number.isInteger(parsedMaxDownloads) ||
      parsedMaxDownloads < 1 ||
      parsedMaxDownloads > 5
    ) {
      setErrorMessage(t("create.maxDownloadsLabel"));
      return;
    }
    if (
      !Number.isInteger(parsedTtlHours) ||
      parsedTtlHours < 1 ||
      parsedTtlHours > 72
    ) {
      setErrorMessage(t("create.ttlLabel"));
      return;
    }

    const gen = ++submitGenRef.current;
    setSubmitting(true);
    try {
      const created = await createDataExport({
        targetResourceId: parsedTargetId,
        databaseName: trimmedDb,
        ...(isPostgres ? { schemaName: trimmedSchema } : {}),
        statement: trimmedSql,
        format,
        maxRows: parsedMaxRows,
        maxDownloads: parsedMaxDownloads,
        ttlHours: parsedTtlHours,
        reason: trimmedReason,
      });
      if (submitGenRef.current !== gen) return;
      onCreated(created);
      onOpenChange(false);
    } catch (err) {
      if (submitGenRef.current !== gen) return;
      setErrorMessage(
        controlledErrorCopy(tErrors, err instanceof ApiError ? err : {}),
      );
    } finally {
      if (submitGenRef.current === gen) {
        setSubmitting(false);
      }
    }
  }

  const pgConnections =
    isPostgres && selectedTarget?.connections
      ? selectedTarget.connections.filter((c) => c.enabled && c.database)
      : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("create.title")}</DialogTitle>
          <DialogDescription>{t("create.description")}</DialogDescription>
        </DialogHeader>

        {eligibleTargets.length === 0 ? (
          <div className="space-y-4 py-2">
            <p className="rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
              {t("create.noTargets")}
            </p>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                {t("actions.close")}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
            {errorMessage ? (
              <div
                role="alert"
                data-testid="create-export-error"
                className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-800 dark:text-rose-200"
              >
                {errorMessage}
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <label
                  htmlFor="data-export-target"
                  className="text-xs font-medium text-foreground"
                >
                  {t("create.targetLabel")}
                </label>
                <Select
                  value={targetResourceId}
                  onValueChange={(value) => {
                    if (value) handleTargetChange(value);
                  }}
                  disabled={submitting}
                >
                  <SelectTrigger
                    id="data-export-target"
                    aria-label={t("create.targetLabel")}
                  >
                    <SelectValue placeholder={t("create.targetPlaceholder")} />
                  </SelectTrigger>
                  <SelectContent>
                    {eligibleTargets.map((target) => (
                      <SelectItem
                        key={target.resourceId}
                        value={String(target.resourceId)}
                      >
                        {target.resourceName} (
                        {target.connectionContext.engine.toUpperCase()} ·{" "}
                        {target.connectionContext.environment})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="data-export-database"
                  className="text-xs font-medium text-foreground"
                >
                  {t("create.databaseLabel")}
                </label>
                {pgConnections.length > 0 ? (
                  <Select
                    value={databaseName}
                    onValueChange={(value) => {
                      if (value) handlePostgresDatabaseChange(value);
                    }}
                    disabled={submitting}
                  >
                    <SelectTrigger
                      id="data-export-database"
                      aria-label={t("create.databaseLabel")}
                    >
                      <SelectValue
                        placeholder={t("create.databasePlaceholder")}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {pgConnections.map((conn) => (
                        <SelectItem key={conn.database} value={conn.database}>
                          {conn.database}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    id="data-export-database"
                    value={databaseName}
                    onChange={(e) => setDatabaseName(e.target.value)}
                    placeholder={t("create.databasePlaceholder")}
                    disabled={submitting}
                    required
                  />
                )}
              </div>

              {isPostgres ? (
                <div className="space-y-1.5">
                  <label
                    htmlFor="data-export-schema"
                    className="text-xs font-medium text-foreground"
                  >
                    {t("create.schemaLabel")}
                  </label>
                  <Input
                    id="data-export-schema"
                    value={schemaName}
                    onChange={(e) => setSchemaName(e.target.value)}
                    placeholder={t("create.schemaPlaceholder")}
                    disabled={submitting}
                    required
                  />
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label
                    htmlFor="data-export-format"
                    className="text-xs font-medium text-foreground"
                  >
                    {t("create.formatLabel")}
                  </label>
                  <Select
                    value={format}
                    onValueChange={(value) => {
                      if (value === "csv" || value === "json") {
                        setFormat(value);
                      }
                    }}
                    disabled={submitting}
                  >
                    <SelectTrigger
                      id="data-export-format"
                      aria-label={t("create.formatLabel")}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="csv">
                        {t("create.formatCsv")}
                      </SelectItem>
                      <SelectItem value="json">
                        {t("create.formatJson")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {isPostgres ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="data-export-format-pg"
                  className="text-xs font-medium text-foreground"
                >
                  {t("create.formatLabel")}
                </label>
                <Select
                  value={format}
                  onValueChange={(value) => {
                    if (value === "csv" || value === "json") {
                      setFormat(value);
                    }
                  }}
                  disabled={submitting}
                >
                  <SelectTrigger
                    id="data-export-format-pg"
                    aria-label={t("create.formatLabel")}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="csv">
                      {t("create.formatCsv")}
                    </SelectItem>
                    <SelectItem value="json">
                      {t("create.formatJson")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="data-export-max-rows"
                  className="text-xs font-medium text-foreground"
                >
                  {t("create.maxRowsLabel")}
                </label>
                <Input
                  id="data-export-max-rows"
                  type="number"
                  min={1}
                  max={maxRowsCeiling}
                  step={1}
                  value={maxRows}
                  onChange={(e) => setMaxRows(e.target.value)}
                  disabled={submitting}
                  className="tabular-nums"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="data-export-max-downloads"
                  className="text-xs font-medium text-foreground"
                >
                  {t("create.maxDownloadsLabel")}
                </label>
                <Input
                  id="data-export-max-downloads"
                  type="number"
                  min={1}
                  max={5}
                  step={1}
                  value={maxDownloads}
                  onChange={(e) => setMaxDownloads(e.target.value)}
                  disabled={submitting}
                  className="tabular-nums"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="data-export-ttl-hours"
                  className="text-xs font-medium text-foreground"
                >
                  {t("create.ttlLabel")}
                </label>
                <Input
                  id="data-export-ttl-hours"
                  type="number"
                  min={1}
                  max={72}
                  step={1}
                  value={ttlHours}
                  onChange={(e) => setTtlHours(e.target.value)}
                  disabled={submitting}
                  className="tabular-nums"
                  required
                />
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              {isProd
                ? t("create.maxRowsHintProd")
                : t("create.maxRowsHintNonProd")}
            </p>

            <div className="space-y-1.5">
              <label
                htmlFor="data-export-statement"
                className="text-xs font-medium text-foreground"
              >
                {t("create.statementLabel")}
              </label>
              <Textarea
                id="data-export-statement"
                rows={5}
                value={statement}
                onChange={(e) => setStatement(e.target.value)}
                placeholder={t("create.statementPlaceholder")}
                disabled={submitting}
                className="font-mono text-xs"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="data-export-reason"
                className="text-xs font-medium text-foreground"
              >
                {t("create.reasonLabel")}
              </label>
              <Textarea
                id="data-export-reason"
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t("create.reasonPlaceholder")}
                disabled={submitting}
                required
              />
            </div>

            <p className="rounded-md border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              {t("create.governanceBanner")}
            </p>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={submitting}
              >
                {t("actions.close")}
              </Button>
              <Button
                type="submit"
                disabled={submitting}
                aria-busy={submitting}
                data-testid="submit-data-export"
              >
                {submitting ? t("actions.submitting") : t("actions.submit")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
