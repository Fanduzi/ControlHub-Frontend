"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, Loader2 } from "lucide-react";

import type { QueryTarget } from "@/types/query-target";
import type { QueryCredentialWritableEnvironmentPolicy } from "@/types/query-credential";
import { deleteQueryCredential, saveQueryCredential } from "@/services/query-credentials";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { credentialRuntimeStatusLabel } from "@/lib/query-target-display";
import {
  buildCredentialPutBody,
  type TargetOperationResult,
} from "@/lib/query-credential-operations";

// ---------------------------------------------------------------------------
// Bulk Apply Dialog
// ---------------------------------------------------------------------------

export function BulkApplyDialog({
  selectedTargets,
  onClose,
  onResults,
}: {
  selectedTargets: QueryTarget[];
  onClose: () => void;
  onResults: (results: TargetOperationResult[]) => void;
}) {
  const t = useTranslations("queryCredentialSettings");
  const [credentialRef, setCredentialRef] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [environmentPolicy, setEnvironmentPolicy] =
    useState<QueryCredentialWritableEnvironmentPolicy>("non_prod_only");
  const [confirmAllEnvironments, setConfirmAllEnvironments] = useState(false);
  const [applying, setApplying] = useState(false);

  const isAllEnvironments = environmentPolicy === "all_environments";
  const canApply =
    credentialRef.trim() !== "" && (!isAllEnvironments || confirmAllEnvironments);

  // P4: detect cross-environment/cluster/host:port selection
  const crossTargetWarning = useMemo(() => {
    const envs = new Set(selectedTargets.map((t) => t.connectionContext.environment));
    const clusters = new Set(
      selectedTargets.map((t) => t.connectionContext.clusterName ?? ""),
    );
    const hostPorts = new Set(
      selectedTargets.map(
        (t) => `${t.connectionContext.host}:${t.connectionContext.port}`,
      ),
    );
    if (envs.size > 1 || clusters.size > 1 || hostPorts.size > 1) {
      return t("bulkApply.crossTargetWarning");
    }
    return null;
  }, [selectedTargets, t]);

  async function handleApply() {
    if (!canApply) return;
    setApplying(true);

    const body = buildCredentialPutBody({
      credentialRef: credentialRef.trim(),
      enabled,
      environmentPolicy,
      confirmAllEnvironments: isAllEnvironments ? true : undefined,
    });

    const results: TargetOperationResult[] = [];

    for (const target of selectedTargets) {
      try {
        const response = await saveQueryCredential(target.resourceId, body);
        results.push({
          resourceId: target.resourceId,
          displayName: target.displayName,
          status: "success",
          error: null,
          runtimeStatusAfter: response.runtimeStatus,
        });
      } catch {
        results.push({
          resourceId: target.resourceId,
          displayName: target.displayName,
          status: "failure",
          error: t("errors.saveFailed"),
          runtimeStatusAfter: null,
        });
      }
    }

    onResults(results);
    setApplying(false);
    onClose();
  }

  return (
    <div className="ch-arrival space-y-4 rounded-xl border border-border bg-card p-4">
      <h3 className="text-sm font-semibold text-foreground">
        {t("bulkApply.title")}
      </h3>
      <p className="text-xs text-muted-foreground">
        {t("bulkApply.description")}
      </p>
      <p className="text-xs font-medium tabular-nums text-foreground">
        {t("bulkApply.targetCount", { count: selectedTargets.length })}
      </p>

      {/* P4: Cross-environment/cluster/host:port warning */}
      {crossTargetWarning && (
        <div
          role="alert"
          className="ch-arrival rounded-lg border border-amber-500/40 bg-amber-500/10 p-3"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
              aria-hidden
            />
            <p className="text-xs leading-relaxed text-amber-800 dark:text-amber-200">
              {crossTargetWarning}
            </p>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {/* Credential ref */}
        <div>
          <label
            htmlFor="bulk-credential-ref"
            className="block text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground"
          >
            {t("bulkApply.credentialRef")}
          </label>
          <Input
            id="bulk-credential-ref"
            value={credentialRef}
            onChange={(e) => setCredentialRef(e.target.value)}
            placeholder={t("bulkApply.credentialRefPlaceholder")}
            className="mt-1"
          />
        </div>

        {/* Enabled */}
        <div className="flex items-center gap-2">
          <input
            id="bulk-enabled"
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="size-4 rounded border-border"
          />
          <label htmlFor="bulk-enabled" className="text-sm text-foreground">
            {t("bulkApply.enabled")}
          </label>
        </div>

        {/* Environment policy */}
        <div>
          <label
            htmlFor="bulk-environment-policy"
            className="block text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground"
          >
            {t("bulkApply.environmentPolicy")}
          </label>
          <Select
            value={environmentPolicy}
            onValueChange={(v) => {
              setEnvironmentPolicy(
                v as QueryCredentialWritableEnvironmentPolicy,
              );
              if (v !== "all_environments") {
                setConfirmAllEnvironments(false);
              }
            }}
          >
            <SelectTrigger id="bulk-environment-policy" className="mt-1">
              <span>
                {t(`environmentPolicies.${environmentPolicy}`)}
              </span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="non_prod_only">
                {t("environmentPolicies.non_prod_only")}
              </SelectItem>
              <SelectItem value="all_environments">
                {t("environmentPolicies.all_environments")}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* All-environments confirmation */}
        {isAllEnvironments && (
          <div className="ch-arrival rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
            <div className="flex items-start gap-2">
              <input
                id="bulk-confirm-all-environments"
                type="checkbox"
                checked={confirmAllEnvironments}
                onChange={(e) => setConfirmAllEnvironments(e.target.checked)}
                className="mt-0.5 size-4 rounded border-border"
              />
              <label
                htmlFor="bulk-confirm-all-environments"
                className="text-xs leading-relaxed text-amber-800 dark:text-amber-200"
              >
                {t("bulkApply.confirmAllEnvironments")}
              </label>
            </div>
            {!confirmAllEnvironments && (
              <p className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-300">
                {t("bulkApply.confirmAllEnvironmentsRequired")}
              </p>
            )}
          </div>
        )}

        {/* Dry summary */}
        <p className="text-xs text-muted-foreground">
          {t("bulkApply.drySummary")}
        </p>
      </div>

      {/* Action buttons */}
      <div className="flex items-center gap-2">
        <Button
          type="button"
          disabled={!canApply || applying}
          onClick={() => void handleApply()}
        >
          <StablePendingLabel
            pending={applying}
            idle={t("bulkApply.applyButton")}
            pendingLabel={t("bulkApply.applying")}
          />
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          {t("bulkApply.cancel")}
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bulk Remove Dialog
// ---------------------------------------------------------------------------

export function BulkRemoveDialog({
  selectedTargets,
  onClose,
  onResults,
}: {
  selectedTargets: QueryTarget[];
  onClose: () => void;
  onResults: (results: TargetOperationResult[]) => void;
}) {
  const t = useTranslations("queryCredentialSettings");
  const [confirmed, setConfirmed] = useState(false);
  const [removing, setRemoving] = useState(false);

  async function handleRemove() {
    if (!confirmed) return;
    setRemoving(true);

    const results: TargetOperationResult[] = [];

    for (const target of selectedTargets) {
      try {
        await deleteQueryCredential(target.resourceId);
        results.push({
          resourceId: target.resourceId,
          displayName: target.displayName,
          status: "success",
          error: null,
          runtimeStatusAfter: null,
        });
      } catch {
        results.push({
          resourceId: target.resourceId,
          displayName: target.displayName,
          status: "failure",
          error: t("errors.removeFailed"),
          runtimeStatusAfter: null,
        });
      }
    }

    onResults(results);
    setRemoving(false);
    onClose();
  }

  return (
    <div className="ch-arrival space-y-4 rounded-xl border border-rose-500/40 bg-rose-500/5 p-4">
      <h3 className="text-sm font-semibold text-foreground">
        {t("bulkRemove.title")}
      </h3>
      <p className="text-xs text-muted-foreground">
        {t("bulkRemove.description")}
      </p>
      <p className="text-xs font-medium tabular-nums text-foreground">
        {t("bulkRemove.targetCount", { count: selectedTargets.length })}
      </p>

      {/* Target sample */}
      <ul className="max-h-32 space-y-1 overflow-y-auto text-xs text-muted-foreground">
        {selectedTargets.slice(0, 10).map((target) => (
          <li key={target.resourceId}>· {target.displayName}</li>
        ))}
        {selectedTargets.length > 10 && (
          <li>… {selectedTargets.length - 10} more</li>
        )}
      </ul>

      <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
        {t("bulkRemove.warning")}
      </p>

      {/* Confirmation */}
      <div className="flex items-start gap-2">
        <input
          id="bulk-remove-confirm"
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
          className="mt-0.5 size-4 rounded border-border"
        />
        <label
          htmlFor="bulk-remove-confirm"
          className="text-xs leading-relaxed text-foreground"
        >
          {t("detail.removeConfirmDescription")}
        </label>
      </div>

      {/* Action buttons */}
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="destructive"
          disabled={!confirmed || removing}
          onClick={() => void handleRemove()}
        >
          <StablePendingLabel
            pending={removing}
            idle={t("bulkRemove.confirmButton")}
            pendingLabel={t("bulkRemove.removing")}
          />
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          {t("bulkRemove.cancel")}
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Operation Results Panel
// ---------------------------------------------------------------------------

export function OperationResultsPanel({
  results,
  onClear,
}: {
  results: TargetOperationResult[];
  onClear: () => void;
}) {
  const t = useTranslations("queryCredentialSettings");

  const successCount = results.filter((r) => r.status === "success").length;
  const failureCount = results.filter((r) => r.status === "failure").length;
  const pendingCount = results.filter((r) => r.status === "pending").length;

  const summaryText =
    failureCount === 0 && pendingCount === 0
      ? t("bulkApply.allSuccess")
      : successCount === 0 && pendingCount === 0
        ? t("bulkApply.allFailure")
        : t("bulkApply.partialFailure");

  return (
    <div className="ch-arrival space-y-2 rounded-xl border border-border bg-card p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-foreground">
          {t("operationResults.title")} — {summaryText}
        </h3>
        <Button type="button" variant="ghost" size="sm" onClick={onClear}>
          {t("operationResults.clearResults")}
        </Button>
      </div>

      <div className="flex gap-3 text-xs tabular-nums">
        {successCount > 0 && (
          <span className="text-emerald-600 dark:text-emerald-400">
            {successCount} {t("operationResults.success")}
          </span>
        )}
        {failureCount > 0 && (
          <span className="text-rose-600 dark:text-rose-400">
            {failureCount} {t("operationResults.failure")}
          </span>
        )}
        {pendingCount > 0 && (
          <span className="text-muted-foreground">
            {pendingCount} {t("operationResults.pending")}
          </span>
        )}
      </div>

      {/* Per-target results */}
      <ul className="divide-y divide-border rounded-lg border border-border">
        {results.map((result) => (
          <li
            key={result.resourceId}
            className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
          >
            <span className="truncate text-foreground">
              {result.displayName}
            </span>
            <span className="shrink-0">
              {result.status === "success" ? (
                <Badge
                  variant="outline"
                  className="border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-400"
                >
                  {t("operationResults.success")}
                  {result.runtimeStatusAfter
                    ? ` · ${credentialRuntimeStatusLabel(t, result.runtimeStatusAfter)}`
                    : ""}
                </Badge>
              ) : result.status === "failure" ? (
                <Badge
                  variant="outline"
                  className="border-rose-500/30 text-xs text-rose-600 dark:text-rose-400"
                >
                  {t("operationResults.failure")}
                  {result.error ? ` · ${result.error}` : ""}
                </Badge>
              ) : (
                <Badge variant="outline" className="text-xs">
                  <Loader2 className="mr-1 size-3 animate-spin" aria-hidden />
                  {t("operationResults.pending")}
                </Badge>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
