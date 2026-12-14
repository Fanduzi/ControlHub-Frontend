"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Radar,
  ShieldCheck,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import {
  applyDisclosureDiscoveryTightening,
  discoverSensitiveDisclosureColumns,
} from "@/services/v110-schema-diff";
import type { QueryTarget } from "@/types/query-target";
import type {
  DisclosureDiscoveryApplyAction,
  DisclosureDiscoveryItem,
  DisclosureDiscoveryResponse,
} from "@/types/v110-schema-diff";

type DisclosureDiscoveryPanelProps = {
  target: QueryTarget;
  onTightened: () => void;
};

export function canDiscoverSensitiveColumns(target: QueryTarget): boolean {
  const engine = target.connectionContext.engine.toLowerCase();
  return (
    engine === "mysql" ||
    engine === "mariadb" ||
    engine === "percona" ||
    engine === "tidb" ||
    engine === "postgresql"
  );
}

function defaultDatabase(target: QueryTarget): string {
  const conn = target.connections?.find((c) => c.database.trim() !== "");
  return conn?.database ?? "";
}

function defaultSchema(target: QueryTarget): string {
  if (target.connectionContext.engine.toLowerCase() !== "postgresql") return "";
  const conn = target.connections?.find((c) => c.defaultSchema.trim() !== "");
  return conn?.defaultSchema || "public";
}

function itemKey(item: DisclosureDiscoveryItem): string {
  return `${item.objectName}::${item.columnName}::${item.currentPolicyId ?? 0}`;
}

export function DisclosureDiscoveryPanel({
  target,
  onTightened,
}: DisclosureDiscoveryPanelProps) {
  const t = useTranslations("disclosureDiscovery");
  const tErrors = useTranslations("errors");
  const isPG = target.connectionContext.engine.toLowerCase() === "postgresql";

  const [databaseName, setDatabaseName] = useState(() =>
    defaultDatabase(target),
  );
  const [schemaName, setSchemaName] = useState(() => defaultSchema(target));
  const [scanning, setScanning] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [scanResult, setScanResult] =
    useState<DisclosureDiscoveryResponse | null>(null);
  const [selectedActions, setSelectedActions] = useState<
    Record<string, DisclosureDiscoveryApplyAction>
  >({});

  const scanAttemptRef = useRef(0);

  useEffect(() => {
    scanAttemptRef.current += 1;
    setDatabaseName(defaultDatabase(target));
    setSchemaName(defaultSchema(target));
    setScanResult(null);
    setSelectedActions({});
    setError(null);
    setSuccessMessage(null);
    setScanning(false);
    setApplying(false);
  }, [target]);

  async function runScan(options?: {
    preserveSuccess?: boolean;
    bypassApplying?: boolean;
  }) {
    if (
      !databaseName.trim() ||
      scanning ||
      (!options?.bypassApplying && applying)
    ) {
      return;
    }
    const attempt = ++scanAttemptRef.current;
    setScanning(true);
    setError(null);
    if (!options?.preserveSuccess) {
      setSuccessMessage(null);
    }
    setSelectedActions({});
    try {
      const response = await discoverSensitiveDisclosureColumns({
        targetResourceId: target.resourceId,
        databaseName: databaseName.trim(),
        ...(isPG && schemaName.trim() ? { schemaName: schemaName.trim() } : {}),
      });
      if (attempt !== scanAttemptRef.current) return;
      setScanResult(response);
      const initial: Record<string, DisclosureDiscoveryApplyAction> = {};
      for (const item of response.items) {
        if (
          item.policyState === "exposed_raw" &&
          item.actionable &&
          typeof item.currentPolicyId === "number" &&
          item.currentPolicyId > 0
        ) {
          initial[itemKey(item)] = "tighten_to_masked";
        }
      }
      setSelectedActions(initial);
    } catch (err: unknown) {
      if (attempt !== scanAttemptRef.current) return;
      setScanResult(null);
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      if (attempt === scanAttemptRef.current) {
        setScanning(false);
      }
    }
  }

  function handleScan() {
    return runScan();
  }

  function toggleItem(item: DisclosureDiscoveryItem) {
    const key = itemKey(item);
    setSelectedActions((prev) => {
      const next = { ...prev };
      if (key in next) {
        delete next[key];
      } else {
        next[key] = "tighten_to_masked";
      }
      return next;
    });
  }

  function changeItemAction(
    item: DisclosureDiscoveryItem,
    action: DisclosureDiscoveryApplyAction,
  ) {
    const key = itemKey(item);
    setSelectedActions((prev) => ({ ...prev, [key]: action }));
  }

  const actionableItems = (scanResult?.items ?? []).filter(
    (item) =>
      item.policyState === "exposed_raw" &&
      item.actionable &&
      typeof item.currentPolicyId === "number" &&
      item.currentPolicyId > 0,
  );
  const selectedEntries = actionableItems.filter(
    (item) => itemKey(item) in selectedActions,
  );

  async function handleApplyTightening() {
    if (!scanResult || selectedEntries.length === 0 || applying) return;
    setApplying(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const result = await applyDisclosureDiscoveryTightening({
        targetResourceId: scanResult.targetResourceId,
        databaseName: scanResult.databaseName,
        ...(scanResult.schemaName ? { schemaName: scanResult.schemaName } : {}),
        expectedScanSha256: scanResult.scanSha256,
        items: selectedEntries.map((item) => ({
          policyId: item.currentPolicyId!,
          objectName: item.objectName,
          columnName: item.columnName,
          action: selectedActions[itemKey(item)],
        })),
      });
      setSuccessMessage(
        t("applySuccess", {
          total: result.totalTightenedCount,
          masked: result.updatedToMaskedCount,
          deleted: result.deletedPolicyCount,
        }),
      );
      setSelectedActions({});
      onTightened();
      // Re-scan to refresh live posture and scanSha256 while preserving the tightening feedback.
      void runScan({ preserveSuccess: true, bypassApplying: true });
    } catch (err: unknown) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      setApplying(false);
    }
  }

  return (
    <section
      data-testid="disclosure-discovery-panel"
      className="rounded-xl border border-border bg-card p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Radar className="size-4 text-primary" aria-hidden />
            {t("title")}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("description")}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="block space-y-1 text-xs font-medium text-foreground">
          <span>{t("databaseLabel")}</span>
          <Input
            data-testid="disclosure-discovery-db-input"
            value={databaseName}
            onChange={(e) => setDatabaseName(e.target.value)}
            placeholder={t("databasePlaceholder")}
            className="w-56"
          />
        </label>
        {isPG ? (
          <label className="block space-y-1 text-xs font-medium text-foreground">
            <span>{t("schemaLabel")}</span>
            <Input
              data-testid="disclosure-discovery-schema-input"
              value={schemaName}
              onChange={(e) => setSchemaName(e.target.value)}
              placeholder={t("schemaPlaceholder")}
              className="w-44"
            />
          </label>
        ) : null}
        <Button
          type="button"
          data-testid="disclosure-discovery-scan-button"
          disabled={scanning || applying || !databaseName.trim()}
          onClick={() => void handleScan()}
        >
          {scanning ? (
            <>
              <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden />
              {t("scanning")}
            </>
          ) : (
            t("scanButton")
          )}
        </Button>
      </div>

      <p className="flex items-start gap-1.5 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
        <span>{t("invariantNote")}</span>
      </p>

      {error ? (
        <div
          role="alert"
          data-testid="disclosure-discovery-error"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          {error}
        </div>
      ) : null}

      {successMessage ? (
        <div
          role="status"
          data-testid="disclosure-discovery-success"
          className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200"
        >
          <CheckCircle2 className="size-4 shrink-0" aria-hidden />
          {successMessage}
        </div>
      ) : null}

      {!scanResult ? (
        <p className="text-xs text-muted-foreground">{t("emptyHint")}</p>
      ) : (
        <div className="space-y-4" data-testid="disclosure-discovery-results">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-muted-foreground">
              {t("summaryScanned", {
                tables: scanResult.summary.scannedTables,
                columns: scanResult.summary.scannedColumns,
              })}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="destructive" data-testid="discovery-count-exposed">
                {t("summaryExposedRaw")}: {scanResult.summary.exposedRawCount}
              </Badge>
              <Badge variant="secondary" data-testid="discovery-count-masked">
                {t("summaryAlreadyMasked")}:{" "}
                {scanResult.summary.alreadyMaskedCount}
              </Badge>
              <Badge variant="outline" data-testid="discovery-count-blocked">
                {t("summaryUnconfiguredBlocked")}:{" "}
                {scanResult.summary.unconfiguredBlockedCount}
              </Badge>
            </div>
          </div>

          {scanResult.truncated ? (
            <div className="flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
              {t("truncatedWarning")}
            </div>
          ) : null}

          {scanResult.items.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t("noSensitiveFound")}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">{t("colObject")}</th>
                    <th className="px-3 py-2 font-medium">{t("colType")}</th>
                    <th className="px-3 py-2 font-medium">{t("colRule")}</th>
                    <th className="px-3 py-2 font-medium">{t("colState")}</th>
                    <th className="px-3 py-2 font-medium">{t("colAction")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {scanResult.items.map((item) => {
                    const key = itemKey(item);
                    const canTighten =
                      item.policyState === "exposed_raw" &&
                      item.actionable &&
                      typeof item.currentPolicyId === "number" &&
                      item.currentPolicyId > 0;
                    const checked = canTighten && key in selectedActions;
                    return (
                      <tr key={key} data-testid={`discovery-row-${item.objectName}-${item.columnName}`}>
                        <td className="px-3 py-2 font-mono font-medium text-foreground">
                          <label className="inline-flex items-center gap-2">
                            {canTighten ? (
                              <input
                                type="checkbox"
                                data-testid={`discovery-check-${item.objectName}-${item.columnName}`}
                                checked={checked}
                                onChange={() => toggleItem(item)}
                                className="accent-primary"
                              />
                            ) : null}
                            <span>
                              {item.objectName}.{item.columnName}
                            </span>
                          </label>
                        </td>
                        <td className="px-3 py-2 font-mono text-muted-foreground">
                          {item.dataType}
                        </td>
                        <td className="px-3 py-2">
                          <span className="font-mono text-foreground">
                            {item.ruleId}
                          </span>{" "}
                          <span className="text-muted-foreground">
                            ({item.category} · {item.confidence})
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <Badge
                            variant={
                              item.policyState === "exposed_raw"
                                ? "destructive"
                                : item.policyState === "already_masked"
                                  ? "secondary"
                                  : "outline"
                            }
                          >
                            {item.policyState === "exposed_raw"
                              ? t("stateExposedRaw")
                              : item.policyState === "already_masked"
                                ? t("stateAlreadyMasked")
                                : t("stateUnconfiguredBlocked")}
                          </Badge>
                        </td>
                        <td className="px-3 py-2">
                          {canTighten ? (
                            <select
                              disabled={!checked}
                              data-testid={`discovery-action-${item.objectName}-${item.columnName}`}
                              value={
                                selectedActions[key] ?? "tighten_to_masked"
                              }
                              onChange={(e) =>
                                changeItemAction(
                                  item,
                                  e.target
                                    .value as DisclosureDiscoveryApplyAction,
                                )
                              }
                              className="rounded border border-input bg-background px-2 py-1 text-xs"
                            >
                              <option value="tighten_to_masked">
                                {t("actionTightenMasked")}
                              </option>
                              <option value="delete_policy">
                                {t("actionDeletePolicy")}
                              </option>
                            </select>
                          ) : (
                            <span className="text-muted-foreground">
                              {t("noActionNeeded")}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {actionableItems.length > 0 ? (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="destructive"
                data-testid="disclosure-discovery-apply-button"
                disabled={selectedEntries.length === 0 || applying}
                onClick={() => void handleApplyTightening()}
              >
                {applying
                  ? t("applying")
                  : t("applyButton", { count: selectedEntries.length })}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
