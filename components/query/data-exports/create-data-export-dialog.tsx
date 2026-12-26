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
import { getQueryTargets } from "@/services/query-targets";
import type {
  DataExportFormat,
  DataExportTicket,
  DataExportWorkbenchDraft,
} from "@/types/data-export";
import type { QueryTarget } from "@/types/query-target";

const SUPPORTED_EXPORT_ENGINES = new Set([
  "mysql",
  "mariadb",
  "percona",
  "tidb",
  "postgresql",
]);

export function isSqlExportSupportedEngine(
  engine: string | null | undefined,
): boolean {
  return SUPPORTED_EXPORT_ENGINES.has((engine ?? "").trim().toLowerCase());
}

export function isDataExportTargetEligible(target: QueryTarget): boolean {
  return (
    isSqlExportSupportedEngine(target.connectionContext.engine) &&
    target.readiness === "ready"
  );
}

export function formatTargetOptionLabel(target: QueryTarget): string {
  return `${target.resourceName} (${target.connectionContext.engine.toUpperCase()} · ${target.connectionContext.environment})`;
}

function defaultScopeForTarget(target: QueryTarget | undefined): {
  databaseName: string;
  schemaName: string;
} {
  if (!target) {
    return { databaseName: "", schemaName: "" };
  }
  const engine = target.connectionContext.engine.toLowerCase();
  if (engine === "postgresql") {
    const firstConn =
      target.connections?.find((c) => c.enabled && c.database) ??
      target.connections?.find((c) => c.database);
    return {
      databaseName: firstConn?.database ?? "",
      schemaName: firstConn?.defaultSchema || "public",
    };
  }
  return { databaseName: "", schemaName: "" };
}

type CreateDataExportDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targets: readonly QueryTarget[];
  targetsLoaded?: boolean;
  initialDraft?: DataExportWorkbenchDraft | null;
  draftSessionId?: number | string;
  onCreated: (ticket: DataExportTicket) => void;
  onStaleCreated?: (ticket: DataExportTicket) => void;
};

export function CreateDataExportDialog({
  open,
  onOpenChange,
  targets,
  targetsLoaded = true,
  initialDraft,
  draftSessionId,
  onCreated,
  onStaleCreated,
}: CreateDataExportDialogProps) {
  const t = useTranslations("dataExports");
  const tErrors = useTranslations("errors");

  const [resolvedDraftTarget, setResolvedDraftTarget] =
    useState<QueryTarget | null>(null);
  const [resolvingDraftTarget, setResolvingDraftTarget] = useState(false);
  const [draftTargetUnavailable, setDraftTargetUnavailable] = useState(false);

  const eligibleTargets = useMemo(() => {
    const map = new Map<number, QueryTarget>();
    const seenInTargets = new Set<number>();
    for (const item of targets) {
      seenInTargets.add(item.resourceId);
      if (isDataExportTargetEligible(item)) {
        map.set(item.resourceId, item);
      }
    }
    if (
      resolvedDraftTarget &&
      !seenInTargets.has(resolvedDraftTarget.resourceId) &&
      isDataExportTargetEligible(resolvedDraftTarget)
    ) {
      map.set(resolvedDraftTarget.resourceId, resolvedDraftTarget);
    }
    return Array.from(map.values());
  }, [targets, resolvedDraftTarget]);

  const [targetResourceId, setTargetResourceId] = useState<string>("");
  const [databaseName, setDatabaseName] = useState<string>("");
  const [schemaName, setSchemaName] = useState<string>("");
  const [format, setFormat] = useState<DataExportFormat>("csv");
  const [maxRows, setMaxRows] = useState<string>("");
  const [maxDownloads, setMaxDownloads] = useState<string>("1");
  const [ttlHours, setTtlHours] = useState<string>("24");
  const [statement, setStatement] = useState<string>("");
  const [reason, setReason] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isMountedRef = useRef(false);
  const submitGenRef = useRef(0);
  const initializedSessionKeyRef = useRef<string | null>(null);
  const boundSessionKeyRef = useRef<string | null>(null);

  const sessionKey = open ? String(draftSessionId ?? "open") : null;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      submitGenRef.current += 1;
    };
  }, []);

  const selectedTarget = useMemo(
    () =>
      eligibleTargets.find(
        (item) => String(item.resourceId) === targetResourceId,
      ),
    [eligibleTargets, targetResourceId],
  );
  const isPostgres =
    selectedTarget?.connectionContext.engine.toLowerCase() === "postgresql";

  // Reset form state cleanly ONCE per open session (keyed by open transition / draftSessionId),
  // never clobbering user edits when the `targets` array reference refreshes.
  useEffect(() => {
    if (!open || sessionKey === null) {
      initializedSessionKeyRef.current = null;
      boundSessionKeyRef.current = null;
      submitGenRef.current += 1;
      setSubmitting(false);
      setErrorMessage(null);
      setResolvedDraftTarget(null);
      setResolvingDraftTarget(false);
      setDraftTargetUnavailable(false);
      return;
    }

    if (initializedSessionKeyRef.current !== sessionKey) {
      if (initializedSessionKeyRef.current !== null) {
        submitGenRef.current += 1;
        setSubmitting(false);
      }
      initializedSessionKeyRef.current = sessionKey;
      boundSessionKeyRef.current = null;
      setErrorMessage(null);
      setFormat("csv");
      setMaxRows("");
      setMaxDownloads("1");
      setTtlHours("24");
      setStatement(initialDraft?.statement ?? "");
      setReason("");
      setResolvedDraftTarget(null);
      setResolvingDraftTarget(false);
      setDraftTargetUnavailable(false);

      if (!initialDraft) {
        const first = targets.find(isDataExportTargetEligible);
        if (first) {
          const defaults = defaultScopeForTarget(first);
          setTargetResourceId(String(first.resourceId));
          setDatabaseName(defaults.databaseName);
          setSchemaName(defaults.schemaName);
          boundSessionKeyRef.current = sessionKey;
        } else {
          setTargetResourceId("");
          setDatabaseName("");
          setSchemaName("");
        }
        return;
      }

      // Draft handoff: bind ONLY if exact target is eligible; never redirect to another target!
      setTargetResourceId("");
      setDatabaseName("");
      setSchemaName("");
    }
  }, [open, sessionKey, initialDraft, targets]);

  // For blank new tickets opened before targets finish loading, populate first eligible target once.
  useEffect(() => {
    if (
      !open ||
      sessionKey === null ||
      initialDraft ||
      boundSessionKeyRef.current === sessionKey ||
      targetResourceId !== ""
    ) {
      return;
    }
    const first = eligibleTargets[0];
    if (!first) return;
    const defaults = defaultScopeForTarget(first);
    boundSessionKeyRef.current = sessionKey;
    setTargetResourceId(String(first.resourceId));
    setDatabaseName(defaults.databaseName);
    setSchemaName(defaults.schemaName);
  }, [open, sessionKey, initialDraft, targetResourceId, eligibleTargets]);

  // Bind or look up the exact target requested by a Query Workbench draft ONCE per open session.
  useEffect(() => {
    if (
      !open ||
      sessionKey === null ||
      !initialDraft ||
      boundSessionKeyRef.current === sessionKey
    ) {
      return;
    }
    const wantedId = initialDraft.targetResourceId;

    const applyDraftMatch = (matched: QueryTarget) => {
      const defaults = defaultScopeForTarget(matched);
      const isPg = matched.connectionContext.engine.toLowerCase() === "postgresql";
      if (isPg && initialDraft.databaseName) {
        const hasEnabledConn = matched.connections?.some(
          (c) => c.enabled && c.database === initialDraft.databaseName,
        );
        if (matched.connections && matched.connections.length > 0 && !hasEnabledConn) {
          setTargetResourceId("");
          setDatabaseName("");
          setSchemaName("");
          setDraftTargetUnavailable(true);
          return;
        }
      }
      setDraftTargetUnavailable(false);
      setTargetResourceId(String(matched.resourceId));
      setDatabaseName(initialDraft.databaseName || defaults.databaseName);
      setSchemaName(
        isPg ? initialDraft.schemaName || defaults.schemaName : "",
      );
    };

    const existing = targets.find((item) => item.resourceId === wantedId);
    if (existing) {
      boundSessionKeyRef.current = sessionKey;
      if (isDataExportTargetEligible(existing)) {
        setResolvingDraftTarget(false);
        applyDraftMatch(existing);
      } else {
        setResolvingDraftTarget(false);
        setTargetResourceId("");
        setDatabaseName("");
        setSchemaName("");
        setDraftTargetUnavailable(true);
      }
      return;
    }

    if (!targetsLoaded) {
      setResolvingDraftTarget(true);
      return;
    }

    const controller = new AbortController();
    setResolvingDraftTarget(true);
    setDraftTargetUnavailable(false);
    void getQueryTargets({ targetId: wantedId }, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        boundSessionKeyRef.current = sessionKey;
        const found = res.items.find((item) => item.resourceId === wantedId);
        if (found && isDataExportTargetEligible(found)) {
          setResolvedDraftTarget(found);
          applyDraftMatch(found);
        } else {
          setTargetResourceId("");
          setDatabaseName("");
          setSchemaName("");
          setDraftTargetUnavailable(true);
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        boundSessionKeyRef.current = sessionKey;
        setTargetResourceId("");
        setDatabaseName("");
        setSchemaName("");
        setDraftTargetUnavailable(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setResolvingDraftTarget(false);
        }
      });

    return () => controller.abort();
  }, [open, sessionKey, initialDraft, targets, targetsLoaded]);

  // Revalidate the currently selected target when `targets` refreshes while open,
  // preserving all user edits whenever the selected target remains eligible.
  useEffect(() => {
    if (!open || resolvingDraftTarget || targetResourceId === "") return;
    const currentTarget = eligibleTargets.find(
      (item) => String(item.resourceId) === targetResourceId,
    );
    if (!currentTarget) {
      setTargetResourceId("");
      setDatabaseName("");
      setSchemaName("");
      if (
        initialDraft &&
        String(initialDraft.targetResourceId) === targetResourceId
      ) {
        setDraftTargetUnavailable(true);
      }
      return;
    }
    if (
      currentTarget.connectionContext.engine.toLowerCase() === "postgresql" &&
      databaseName !== "" &&
      currentTarget.connections &&
      currentTarget.connections.length > 0
    ) {
      const dbStillEnabled = currentTarget.connections.some(
        (c) => c.enabled && c.database === databaseName,
      );
      if (!dbStillEnabled) {
        setDatabaseName("");
        setSchemaName("");
      }
    }
  }, [
    open,
    resolvingDraftTarget,
    targetResourceId,
    databaseName,
    eligibleTargets,
    initialDraft,
  ]);

  function handleTargetChange(nextId: string) {
    setTargetResourceId(nextId);
    setDraftTargetUnavailable(false);
    setErrorMessage(null);
    const next = eligibleTargets.find(
      (item) => String(item.resourceId) === nextId,
    );
    const defaults = defaultScopeForTarget(next);
    setDatabaseName(defaults.databaseName);
    setSchemaName(defaults.schemaName);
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
    if (submitting || resolvingDraftTarget) return;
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

    const trimmedMaxRows = maxRows.trim();
    let parsedMaxRows: number | undefined;
    if (trimmedMaxRows !== "") {
      const n = Number(trimmedMaxRows);
      if (!Number.isInteger(n) || n < 1 || n > 50000) {
        setErrorMessage(t("create.maxRowsHintBoth"));
        return;
      }
      parsedMaxRows = n;
    }

    const parsedMaxDownloads = Number(maxDownloads);
    const parsedTtlHours = Number(ttlHours);
    if (
      !Number.isInteger(parsedMaxDownloads) ||
      parsedMaxDownloads < 1 ||
      parsedMaxDownloads > 5
    ) {
      setErrorMessage(t("create.validationMaxDownloadsRange"));
      return;
    }
    if (
      !Number.isInteger(parsedTtlHours) ||
      parsedTtlHours < 1 ||
      parsedTtlHours > 72
    ) {
      setErrorMessage(t("create.validationTtlHoursRange"));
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
        ...(parsedMaxRows !== undefined ? { maxRows: parsedMaxRows } : {}),
        maxDownloads: parsedMaxDownloads,
        ttlHours: parsedTtlHours,
        reason: trimmedReason,
      });
      if (submitGenRef.current !== gen || !isMountedRef.current) {
        onStaleCreated?.(created);
        return;
      }
      onCreated(created);
      onOpenChange(false);
    } catch (err) {
      if (submitGenRef.current !== gen || !isMountedRef.current) return;
      setErrorMessage(
        controlledErrorCopy(tErrors, err instanceof ApiError ? err : {}),
      );
    } finally {
      if (submitGenRef.current === gen && isMountedRef.current) {
        setSubmitting(false);
      }
    }
  }

  const pgConnections =
    isPostgres && selectedTarget?.connections
      ? selectedTarget.connections.filter((c) => c.enabled && c.database)
      : [];

  const formatDisplayLabel =
    format === "xlsx"
      ? t("create.formatXlsx")
      : format === "json"
        ? t("create.formatJson")
        : t("create.formatCsv");
  const targetDisplayLabel = selectedTarget
    ? formatTargetOptionLabel(selectedTarget)
    : t("create.targetPlaceholder");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("create.title")}</DialogTitle>
          <DialogDescription>{t("create.description")}</DialogDescription>
        </DialogHeader>

        {eligibleTargets.length === 0 && !resolvingDraftTarget ? (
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
            {resolvingDraftTarget ? (
              <div
                role="status"
                className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
              >
                {t("create.resolvingDraftTarget")}
              </div>
            ) : null}

            {draftTargetUnavailable ? (
              <div
                role="alert"
                data-testid="draft-target-unavailable"
                className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200"
              >
                {t("create.draftTargetUnavailable")}
              </div>
            ) : null}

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
                  disabled={submitting || resolvingDraftTarget}
                >
                  <SelectTrigger
                    id="data-export-target"
                    aria-label={t("create.targetLabel")}
                    className="w-full"
                  >
                    <SelectValue placeholder={t("create.targetPlaceholder")}>
                      {targetDisplayLabel}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {eligibleTargets.map((target) => (
                      <SelectItem
                        key={target.resourceId}
                        value={String(target.resourceId)}
                      >
                        {formatTargetOptionLabel(target)}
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
                      className="w-full"
                    >
                      <SelectValue
                        placeholder={t("create.databasePlaceholder")}
                      >
                        {databaseName || t("create.databasePlaceholder")}
                      </SelectValue>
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
                      if (value === "csv" || value === "json" || value === "xlsx") {
                        setFormat(value);
                      }
                    }}
                    disabled={submitting}
                  >
                    <SelectTrigger
                      id="data-export-format"
                      aria-label={t("create.formatLabel")}
                      className="w-full"
                    >
                      <SelectValue>{formatDisplayLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="csv">
                        {t("create.formatCsv")}
                      </SelectItem>
                      <SelectItem value="json">
                        {t("create.formatJson")}
                      </SelectItem>
                      <SelectItem value="xlsx">
                        {t("create.formatXlsx")}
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
                    if (value === "csv" || value === "json" || value === "xlsx") {
                      setFormat(value);
                    }
                  }}
                  disabled={submitting}
                >
                  <SelectTrigger
                    id="data-export-format-pg"
                    aria-label={t("create.formatLabel")}
                    className="w-full"
                  >
                    <SelectValue>{formatDisplayLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="csv">
                      {t("create.formatCsv")}
                    </SelectItem>
                    <SelectItem value="json">
                      {t("create.formatJson")}
                    </SelectItem>
                    <SelectItem value="xlsx">
                      {t("create.formatXlsx")}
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
                  max={50000}
                  step={1}
                  value={maxRows}
                  onChange={(e) => setMaxRows(e.target.value)}
                  placeholder="5000 / 10000"
                  disabled={submitting}
                  className="tabular-nums"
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
              {t("create.maxRowsHintBoth")}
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
                disabled={submitting || resolvingDraftTarget}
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
