"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BookMarked,
  CheckCircle2,
  Loader2,
  Radar,
  RefreshCw,
  ShieldCheck,
  ShieldPlus,
  Tag,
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

const MAX_DISCOVERY_APPLY_ITEMS = 200;

export type DisclosureDiscoveryPanelProps = {
  target: QueryTarget;
  initialDatabase?: string;
  initialSchema?: string;
  onTightened: (targetResourceId: number) => void;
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

function isPostgresTarget(target: QueryTarget): boolean {
  const engine = target.connectionContext.engine.toLowerCase();
  return engine === "postgresql" || engine === "postgres";
}

function enabledConnections(target: QueryTarget) {
  return (target.connections ?? []).filter(
    (c) => c.enabled !== false && c.database.trim() !== "",
  );
}

function defaultDatabase(target: QueryTarget): string {
  const conn = enabledConnections(target)[0];
  return conn?.database.trim() ?? "";
}

function defaultSchema(target: QueryTarget, dbName?: string): string {
  if (!isPostgresTarget(target)) return "";
  const enabled = enabledConnections(target);
  const trimmedDb = dbName?.trim() ?? "";
  if (trimmedDb) {
    const matched = enabled.find((c) => c.database.trim() === trimmedDb);
    if (matched) return matched.defaultSchema.trim() || "public";
    return "public";
  }
  const first = enabled.find((c) => c.defaultSchema.trim() !== "");
  return first?.defaultSchema.trim() || "public";
}

function itemKey(item: DisclosureDiscoveryItem): string {
  return JSON.stringify([
    item.objectName,
    item.columnName,
    item.currentPolicyId ?? 0,
  ]);
}

function isExposedRawActionable(item: DisclosureDiscoveryItem): boolean {
  return (
    item.policyState === "exposed_raw" &&
    item.actionable &&
    typeof item.currentPolicyId === "number" &&
    item.currentPolicyId > 0
  );
}

function isUnconfiguredActionable(item: DisclosureDiscoveryItem): boolean {
  return item.policyState === "unconfigured_blocked" && item.actionable;
}

function isItemActionable(item: DisclosureDiscoveryItem): boolean {
  return isExposedRawActionable(item) || isUnconfiguredActionable(item);
}

function resolveDefaultAction(
  item: DisclosureDiscoveryItem,
): DisclosureDiscoveryApplyAction {
  const allowed = item.allowedActions ?? [];
  if (item.policyState === "exposed_raw") {
    if (allowed.includes("tighten_to_masked")) return "tighten_to_masked";
    if (allowed.includes("mask")) return "mask";
    if (allowed.includes("delete_policy")) return "delete_policy";
    return "tighten_to_masked";
  }
  if (allowed.includes("mask")) return "mask";
  if (allowed.includes("tighten_to_masked")) return "tighten_to_masked";
  if (
    item.recommendedAction === "mask" ||
    item.recommendedAction === "tighten_to_masked"
  ) {
    return item.recommendedAction;
  }
  return "mask";
}

function getBusinessNoteText(item: DisclosureDiscoveryItem): string {
  return (item.businessNote ?? "").trim();
}

function resolveProvenanceSource(
  item: DisclosureDiscoveryItem,
): "business_note" | "tag" | null {
  if (item.matchSource === "business_note") return "business_note";
  if (item.matchSource === "tag") return "tag";
  return null;
}

export function DisclosureDiscoveryPanel({
  target,
  initialDatabase,
  initialSchema,
  onTightened,
}: DisclosureDiscoveryPanelProps) {
  const t = useTranslations("disclosureDiscovery");
  const tErrors = useTranslations("errors");
  const isPG = isPostgresTarget(target);

  const [databaseName, setDatabaseName] = useState(
    () => initialDatabase?.trim() || defaultDatabase(target),
  );
  const [schemaName, setSchemaName] = useState(() => {
    const resolvedDb = initialDatabase?.trim() || defaultDatabase(target);
    return initialSchema?.trim() || defaultSchema(target, resolvedDb);
  });
  const [scanning, setScanning] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [staleConflict, setStaleConflict] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [scanResult, setScanResult] =
    useState<DisclosureDiscoveryResponse | null>(null);
  const [selectedActions, setSelectedActions] = useState<
    Record<string, DisclosureDiscoveryApplyAction>
  >({});

  const mountedRef = useRef(true);
  const scopeEpochRef = useRef(0);
  const scanAttemptRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      scopeEpochRef.current += 1;
      scanAttemptRef.current += 1;
    };
  }, []);

  useEffect(() => {
    scopeEpochRef.current += 1;
    scanAttemptRef.current += 1;
    const resolvedDb = initialDatabase?.trim() || defaultDatabase(target);
    setDatabaseName(resolvedDb);
    setSchemaName(initialSchema?.trim() || defaultSchema(target, resolvedDb));
    setScanResult(null);
    setSelectedActions({});
    setError(null);
    setStaleConflict(false);
    setSuccessMessage(null);
    setScanning(false);
    setApplying(false);
  }, [target, initialDatabase, initialSchema]);

  function invalidateScope() {
    scopeEpochRef.current += 1;
    scanAttemptRef.current += 1;
    setScanning(false);
    setScanResult(null);
    setSelectedActions({});
    setError(null);
    setStaleConflict(false);
    setSuccessMessage(null);
  }

  async function runScan(options?: {
    preserveSuccess?: boolean;
    bypassApplying?: boolean;
    expectedEpoch?: number;
    dbOverride?: string;
    schemaOverride?: string;
  }) {
    const db = (options?.dbOverride ?? databaseName).trim();
    const schema = (options?.schemaOverride ?? schemaName).trim();
    if (!db || scanning || (!options?.bypassApplying && applying)) {
      return;
    }
    const epoch = options?.expectedEpoch ?? scopeEpochRef.current;
    const attempt = ++scanAttemptRef.current;
    setScanning(true);
    setError(null);
    setStaleConflict(false);
    if (!options?.preserveSuccess) {
      setSuccessMessage(null);
    }
    setSelectedActions({});
    try {
      const response = await discoverSensitiveDisclosureColumns({
        targetResourceId: target.resourceId,
        databaseName: db,
        ...(isPG && schema ? { schemaName: schema } : {}),
      });
      if (
        !mountedRef.current ||
        epoch !== scopeEpochRef.current ||
        attempt !== scanAttemptRef.current
      ) {
        return;
      }
      setScanResult(response);
      const initial: Record<string, DisclosureDiscoveryApplyAction> = {};
      let count = 0;
      for (const item of response.items) {
        if (count >= MAX_DISCOVERY_APPLY_ITEMS) break;
        if (isExposedRawActionable(item)) {
          initial[itemKey(item)] = resolveDefaultAction(item);
          count += 1;
        }
      }
      setSelectedActions(initial);
    } catch (err: unknown) {
      if (
        !mountedRef.current ||
        epoch !== scopeEpochRef.current ||
        attempt !== scanAttemptRef.current
      ) {
        return;
      }
      setScanResult(null);
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      if (
        mountedRef.current &&
        epoch === scopeEpochRef.current &&
        attempt === scanAttemptRef.current
      ) {
        setScanning(false);
      }
    }
  }

  function handleScan() {
    return runScan();
  }

  function toggleItem(item: DisclosureDiscoveryItem) {
    if (scanning || applying || !isItemActionable(item)) return;
    const key = itemKey(item);
    setSelectedActions((prev) => {
      const next = { ...prev };
      if (key in next) {
        delete next[key];
      } else {
        if (Object.keys(next).length >= MAX_DISCOVERY_APPLY_ITEMS) {
          return prev;
        }
        next[key] = resolveDefaultAction(item);
      }
      return next;
    });
  }

  function changeItemAction(
    item: DisclosureDiscoveryItem,
    action: DisclosureDiscoveryApplyAction,
  ) {
    if (scanning || applying) return;
    const key = itemKey(item);
    setSelectedActions((prev) => ({ ...prev, [key]: action }));
  }

  const actionableItems = (scanResult?.items ?? []).filter(isItemActionable);
  const actionableUnconfiguredItems = actionableItems.filter(
    isUnconfiguredActionable,
  );
  const selectedEntries = actionableItems
    .filter((item) => itemKey(item) in selectedActions)
    .slice(0, MAX_DISCOVERY_APPLY_ITEMS);
  const selectedExposedCount = selectedEntries.filter(
    isExposedRawActionable,
  ).length;
  const selectedUnconfiguredCount = selectedEntries.filter(
    isUnconfiguredActionable,
  ).length;

  const remainingCapacity = Math.max(
    0,
    MAX_DISCOVERY_APPLY_ITEMS - selectedEntries.length,
  );
  const unselectedUnconfiguredCount =
    actionableUnconfiguredItems.length - selectedUnconfiguredCount;
  const addableUnconfiguredCount = Math.min(
    unselectedUnconfiguredCount,
    remainingCapacity,
  );
  const maxSelectableUnconfigured = Math.min(
    actionableUnconfiguredItems.length,
    Math.max(0, MAX_DISCOVERY_APPLY_ITEMS - selectedExposedCount),
  );
  const shouldClearUnconfigured =
    selectedUnconfiguredCount > 0 && addableUnconfiguredCount === 0;

  function handleToggleAllUnconfigured() {
    if (scanning || applying || actionableUnconfiguredItems.length === 0) return;
    setSelectedActions((prev) => {
      const next = { ...prev };
      const currentSelectedUnconfigured = actionableUnconfiguredItems.filter(
        (item) => itemKey(item) in prev,
      ).length;
      const currentRemaining = Math.max(
        0,
        MAX_DISCOVERY_APPLY_ITEMS - Object.keys(prev).length,
      );
      const currentAddable = Math.min(
        actionableUnconfiguredItems.length - currentSelectedUnconfigured,
        currentRemaining,
      );
      if (currentSelectedUnconfigured > 0 && currentAddable === 0) {
        for (const item of actionableUnconfiguredItems) {
          delete next[itemKey(item)];
        }
        return next;
      }
      for (const item of actionableUnconfiguredItems) {
        if (Object.keys(next).length >= MAX_DISCOVERY_APPLY_ITEMS) break;
        const key = itemKey(item);
        if (!(key in next)) {
          next[key] = resolveDefaultAction(item);
        }
      }
      return next;
    });
  }

  async function handleApplyTightening() {
    if (
      !scanResult ||
      selectedEntries.length === 0 ||
      applying ||
      scanning ||
      staleConflict
    ) {
      return;
    }
    const epoch = scopeEpochRef.current;
    const targetId = scanResult.targetResourceId;
    const db = scanResult.databaseName;
    const schema = scanResult.schemaName ?? "";
    setApplying(true);
    setError(null);
    setStaleConflict(false);
    setSuccessMessage(null);
    try {
      const result = await applyDisclosureDiscoveryTightening({
        targetResourceId: targetId,
        databaseName: db,
        ...(schema ? { schemaName: schema } : {}),
        expectedScanSha256: scanResult.scanSha256,
        items: selectedEntries.map((item) => ({
          ...(typeof item.currentPolicyId === "number" &&
          item.currentPolicyId > 0
            ? { policyId: item.currentPolicyId }
            : {}),
          objectName: item.objectName,
          columnName: item.columnName,
          action: selectedActions[itemKey(item)],
        })),
      });
      if (!mountedRef.current || epoch !== scopeEpochRef.current) return;
      const createdMasked = result.createdMaskedCount ?? 0;
      const total = result.totalTightenedCount;
      setSuccessMessage(
        createdMasked > 0
          ? t("applySuccessWithCreated", {
              total,
              masked: result.updatedToMaskedCount,
              created: createdMasked,
              deleted: result.deletedPolicyCount,
            })
          : t("applySuccess", {
              total,
              masked: result.updatedToMaskedCount,
              deleted: result.deletedPolicyCount,
            }),
      );
      setSelectedActions({});
      onTightened(targetId);
      void runScan({
        preserveSuccess: true,
        bypassApplying: true,
        expectedEpoch: epoch,
        dbOverride: db,
        schemaOverride: schema,
      });
    } catch (err: unknown) {
      if (!mountedRef.current || epoch !== scopeEpochRef.current) return;
      const isStale =
        err instanceof ApiError &&
        (err.status === 409 || err.code === "disclosure_discovery_stale");
      setStaleConflict(isStale);
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unavailable"),
      );
    } finally {
      if (mountedRef.current && epoch === scopeEpochRef.current) {
        setApplying(false);
      }
    }
  }

  const applyButtonLabel = applying
    ? t("applying")
    : selectedExposedCount > 0 && selectedUnconfiguredCount > 0
      ? t("applyMixedButton", {
          tightened: selectedExposedCount,
          created: selectedUnconfiguredCount,
        })
      : selectedUnconfiguredCount > 0
        ? t("applyCreateMaskedButton", { count: selectedUnconfiguredCount })
        : t("applyButton", { count: selectedEntries.length });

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
            disabled={applying}
            onChange={(e) => {
              invalidateScope();
              setDatabaseName(e.target.value);
            }}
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
              disabled={applying}
              onChange={(e) => {
                invalidateScope();
                setSchemaName(e.target.value);
              }}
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
        <ShieldCheck
          className="mt-0.5 size-3.5 shrink-0 text-primary"
          aria-hidden
        />
        <span>{t("invariantNote")}</span>
      </p>

      {error ? (
        <div
          role="alert"
          data-testid="disclosure-discovery-error"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <span>{error}</span>
          {staleConflict ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              data-testid="disclosure-discovery-rescan-button"
              disabled={scanning}
              onClick={() => void handleScan()}
            >
              <RefreshCw className="mr-1 size-3" aria-hidden />
              {t("rescanButton")}
            </Button>
          ) : null}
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

          {actionableItems.length > MAX_DISCOVERY_APPLY_ITEMS ? (
            <div className="flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
              {t("batchCapNotice")}
            </div>
          ) : null}

          {scanResult.summary.unconfiguredBlockedCount > 0 ? (
            <div
              data-testid="discovery-unconfigured-blocked-notice"
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle
                  className="mt-0.5 size-3.5 shrink-0"
                  aria-hidden
                />
                <span>
                  {actionableUnconfiguredItems.length > 0
                    ? t("unconfiguredActionableHint", {
                        count: actionableUnconfiguredItems.length,
                      })
                    : t("unconfiguredBlockedHint", {
                        count: scanResult.summary.unconfiguredBlockedCount,
                      })}
                </span>
              </div>
              {actionableUnconfiguredItems.length > 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  data-testid="discovery-select-all-unconfigured"
                  disabled={
                    scanning ||
                    applying ||
                    (addableUnconfiguredCount === 0 &&
                      selectedUnconfiguredCount === 0)
                  }
                  onClick={handleToggleAllUnconfigured}
                >
                  <ShieldPlus className="mr-1 size-3" aria-hidden />
                  {shouldClearUnconfigured
                    ? t("deselectAllUnconfigured")
                    : maxSelectableUnconfigured <
                        actionableUnconfiguredItems.length
                      ? t("selectBlockedUpToCap", {
                          count: maxSelectableUnconfigured,
                          total: actionableUnconfiguredItems.length,
                        })
                      : t("selectAllUnconfigured", {
                          count: actionableUnconfiguredItems.length,
                        })}
                </Button>
              ) : null}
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
                    const exposedActionable = isExposedRawActionable(item);
                    const unconfiguredActionable =
                      isUnconfiguredActionable(item);
                    const canAct = exposedActionable || unconfiguredActionable;
                    const checked = canAct && key in selectedActions;
                    const atCap =
                      !checked &&
                      Object.keys(selectedActions).length >=
                        MAX_DISCOVERY_APPLY_ITEMS;
                    const provenanceSource = resolveProvenanceSource(item);
                    const noteText = getBusinessNoteText(item);
                    const tags = item.tags ?? [];

                    return (
                      <tr
                        key={key}
                        data-testid={`discovery-row-${item.objectName}-${item.columnName}`}
                      >
                        <td className="px-3 py-2 font-mono font-medium text-foreground">
                          <label className="inline-flex items-center gap-2">
                            {canAct ? (
                              <input
                                type="checkbox"
                                data-testid={`discovery-check-${item.objectName}-${item.columnName}`}
                                checked={checked}
                                disabled={scanning || applying || atCap}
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
                        <td className="px-3 py-2 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-foreground">
                              {item.ruleId}
                            </span>
                            <span className="text-muted-foreground">
                              ({item.category} · {item.confidence})
                            </span>
                            {provenanceSource === "business_note" ? (
                              <Badge
                                variant="outline"
                                data-testid={`discovery-business-note-badge-${item.objectName}-${item.columnName}`}
                                className="inline-flex items-center gap-1 border-indigo-500/40 bg-indigo-500/10 px-1.5 py-0 text-[10px] font-medium text-indigo-700 dark:text-indigo-300"
                              >
                                <BookMarked
                                  className="size-2.5 shrink-0"
                                  aria-hidden
                                />
                                {t("businessNoteBadge")}
                              </Badge>
                            ) : provenanceSource === "tag" ? (
                              <Badge
                                variant="outline"
                                data-testid={`discovery-tag-badge-${item.objectName}-${item.columnName}`}
                                className="inline-flex items-center gap-1 border-indigo-500/40 bg-indigo-500/10 px-1.5 py-0 text-[10px] font-medium text-indigo-700 dark:text-indigo-300"
                              >
                                <Tag
                                  className="size-2.5 shrink-0"
                                  aria-hidden
                                />
                                {t("tagMatchBadge")}
                              </Badge>
                            ) : null}
                          </div>
                          {noteText ? (
                            <p
                              data-testid={`discovery-business-note-text-${item.objectName}-${item.columnName}`}
                              className="line-clamp-1 max-w-xs text-[11px] text-muted-foreground"
                              title={noteText}
                            >
                              {noteText}
                            </p>
                          ) : null}
                          {tags.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
                                >
                                  #{tag}
                                </span>
                              ))}
                            </div>
                          ) : null}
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
                            className={
                              item.policyState === "unconfigured_blocked"
                                ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                                : undefined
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
                          {exposedActionable ? (
                            <select
                              disabled={!checked || scanning || applying}
                              data-testid={`discovery-action-${item.objectName}-${item.columnName}`}
                              value={
                                selectedActions[key] ??
                                resolveDefaultAction(item)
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
                          ) : unconfiguredActionable ? (
                            <Badge
                              variant="outline"
                              data-testid={`discovery-action-${item.objectName}-${item.columnName}`}
                              className={
                                checked
                                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                                  : "border-sky-500/35 bg-sky-500/5 text-sky-800 dark:text-sky-200"
                              }
                            >
                              <ShieldPlus
                                className="mr-1 size-3 shrink-0"
                                aria-hidden
                              />
                              {t("actionCreateMasked")}
                            </Badge>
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {selectedEntries.length > 0
                  ? t("selectionSummary", {
                      tightened: selectedExposedCount,
                      created: selectedUnconfiguredCount,
                    })
                  : t("selectionEmptyHint")}
              </p>
              <Button
                type="button"
                variant={selectedExposedCount > 0 ? "destructive" : "default"}
                data-testid="disclosure-discovery-apply-button"
                disabled={
                  selectedEntries.length === 0 ||
                  applying ||
                  scanning ||
                  staleConflict
                }
                onClick={() => void handleApplyTightening()}
              >
                {applyButtonLabel}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
