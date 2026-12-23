"use client";

import { useTranslations } from "use-intl";
import { ArrowRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/blocks/empty-state";
import Link from "@/lib/link";
import {
  credentialRuntimeStatusLabel,
  credentialRuntimeStatusTone,
  formatHostPortLabel,
} from "@/lib/query-target-display";
import { cn } from "@/lib/utils";
import {
  isWorkbookManagedEngine,
  type CredentialOperationRow,
} from "@/lib/query-credential-operations";
import { useIsMobile } from "./helpers";
import { SecretSourceBadge } from "./secret-source-badge";

// ---------------------------------------------------------------------------
// Operations Table
// ---------------------------------------------------------------------------

export function OperationsTable({
  groups,
  selectedIds,
  onToggleSelect,
  activeRowKey,
  onSelectTarget,
  onOpenDialog,
  onRetryFetch,
}: {
  groups: { key: string; label: string; rows: CredentialOperationRow[] }[];
  selectedIds: Set<number>;
  onToggleSelect: (id: number) => void;
  activeRowKey: string | null;
  onSelectTarget: (row: CredentialOperationRow) => void;
  onOpenDialog: (row: CredentialOperationRow) => void;
  onRetryFetch: (id: number) => void;
}) {
  const t = useTranslations("queryCredentialSettings");
  const isMobile = useIsMobile();

  const allRows = groups.flatMap((g) => g.rows);
  const selectableRows = allRows.filter((r) => r.selectable);
  const allSelected = selectableRows.length > 0 && selectableRows.every((r) => selectedIds.has(r.resourceId));

  function handleToggleAll() {
    if (allSelected) {
      for (const r of selectableRows) {
        if (selectedIds.has(r.resourceId)) onToggleSelect(r.resourceId);
      }
    } else {
      for (const r of selectableRows) {
        if (!selectedIds.has(r.resourceId)) onToggleSelect(r.resourceId);
      }
    }
  }

  if (allRows.length === 0) {
    return (
      <EmptyState
        title={t("operations.noTargets")}
        description=""
      />
    );
  }

  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <div key={group.key}>
          {group.label && (
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {group.label}
            </h3>
          )}
          {isMobile ? (
            <div className="space-y-2">
              {group.rows.map((row) => (
                <MobileOperationCard
                  key={row.rowKey}
                  row={row}
                  selected={selectedIds.has(row.resourceId)}
                  onToggleSelect={onToggleSelect}
                  isActive={activeRowKey === row.rowKey}
                  onSelectTarget={onSelectTarget}
                  onOpenDialog={onOpenDialog}
                  onRetryFetch={onRetryFetch}
                />
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/30">
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground w-10">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={handleToggleAll}
                        aria-label={t("operations.selectAll")}
                        className="size-4 rounded border-border"
                      />
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                      {t("operations.columns.target")}
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                      {t("operations.columns.context")}
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                      {t("operations.columns.runtime")}
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                      {t("operations.columns.binding")}
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                      {t("operations.columns.policy")}
                    </th>
                    <th className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                      {t("operations.columns.action")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {group.rows.map((row) => (
                    <OperationRow
                      key={row.rowKey}
                      row={row}
                      selected={selectedIds.has(row.resourceId)}
                      onToggleSelect={onToggleSelect}
                      isActive={activeRowKey === row.rowKey}
                      onSelectTarget={onSelectTarget}
                      onOpenDialog={onOpenDialog}
                      onRetryFetch={onRetryFetch}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Mobile Operation Card (responsive: visible below sm breakpoint)
// ---------------------------------------------------------------------------

function MobileOperationCard({
  row,
  selected,
  onToggleSelect,
  isActive,
  onSelectTarget,
  onOpenDialog,
  onRetryFetch,
}: {
  row: CredentialOperationRow;
  selected: boolean;
  onToggleSelect: (id: number) => void;
  isActive: boolean;
  onSelectTarget: (row: CredentialOperationRow) => void;
  onOpenDialog: (row: CredentialOperationRow) => void;
  onRetryFetch: (id: number) => void;
}) {
  const t = useTranslations("queryCredentialSettings");
  const isWorkbookManaged = isWorkbookManagedEngine(row.engine);

  const statusLabel = isWorkbookManaged
    ? t("operations.workbookManagedBadge")
    : row.runtimeStatus === "fetch_pending"
      ? t("coverage.fetchPending")
      : row.runtimeStatus === "fetch_error"
        ? t("coverage.fetchError")
        : credentialRuntimeStatusLabel(t, row.runtimeStatus);

  const tone = isWorkbookManaged
    ? "green"
    : row.runtimeStatus === "fetch_pending"
      ? "amber"
      : credentialRuntimeStatusTone(row.runtimeStatus);

  const toneClass = isWorkbookManaged
    ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
    : tone === "green"
      ? "border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
      : tone === "red"
        ? "border-rose-500/30 text-rose-600 dark:text-rose-400"
        : "border-amber-500/30 text-amber-600 dark:text-amber-400";

  const environmentPolicyLabel = row.credential
    ? t(`environmentPolicies.${row.credential.environmentPolicy}`, {
        defaultMessage: row.credential.environmentPolicy.replaceAll("_", " "),
      })
    : "—";

  return (
    <div
      aria-selected={isActive}
      className={cn(
        "rounded-xl border border-border bg-card p-3 space-y-2.5 transition-colors duration-[var(--motion-tactile)] hover:bg-muted/45",
        isActive && "bg-muted/50",
      )}
    >
      {/* Header: checkbox + target name + action button */}
      <div className="flex items-center gap-2">
        {row.selectable ? (
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(row.resourceId)}
            className="size-4 rounded border-border"
          />
        ) : (
          <span
            title={
              row.notSelectableReason
                ? t(`operations.notSelectable.${row.notSelectableReason}`)
                : undefined
            }
          >
            <input
              type="checkbox"
              disabled
              className="size-4 rounded border-border opacity-50"
            />
          </span>
        )}
        <div className="flex-1 min-w-0">
          <button
            type="button"
            onClick={() => onSelectTarget(row)}
            className="text-left text-sm font-medium text-foreground hover:underline truncate block"
          >
            {row.displayName}
            {row.database && (
              <span className="font-normal text-muted-foreground">
                {` · ${row.database}`}
              </span>
            )}
          </button>
          <p className="text-xs text-muted-foreground truncate">
            {formatHostPortLabel(row.host, row.port, "—")}
          </p>
        </div>
        {isWorkbookManaged ? (
          <Link
            href="/settings/workbook-engines"
            data-testid={`query-cred-workbook-link-${row.resourceId}`}
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              "h-6 gap-1 px-2 text-xs shrink-0",
            )}
          >
            {t("operations.goToWorkbookEngines")}
            <ArrowRight className="size-3" aria-hidden />
          </Link>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs shrink-0"
            onClick={() => onOpenDialog(row)}
          >
            {row.credential?.configured
              ? t("detail.editButton")
              : t("detail.configureButton")}
          </Button>
        )}
      </div>

      {/* Context: engine, environment, cluster */}
      <div className="text-xs text-muted-foreground">
        <span>{row.engine}</span>
        <span className="mx-1">·</span>
        <span>{row.environment}</span>
        {row.clusterName && (
          <>
            <span className="mx-1">·</span>
            <span>{row.clusterName}</span>
          </>
        )}
      </div>

      {/* Binding and policy */}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        <div>
          <dt className="text-muted-foreground">
            {t("operations.columns.binding")}
          </dt>
          <dd className="flex flex-wrap items-center gap-1.5 text-foreground">
            <span>
              {row.credential?.configured
                ? row.credential.credentialRef || "—"
                : "—"}
            </span>
            {row.credential?.configured && row.credential.credentialRef ? (
              <SecretSourceBadge source={row.credential.secretSource} />
            ) : null}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            {t("operations.columns.policy")}
          </dt>
          <dd className="text-foreground">{environmentPolicyLabel}</dd>
        </div>
      </dl>

      {/* Runtime status badge */}
      <div className="flex items-center gap-1.5">
        {row.runtimeStatus === "fetch_error" ? (
          <>
            <Badge variant="outline" className={cn("text-xs", toneClass)}>
              {statusLabel}
            </Badge>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-1.5 text-xs"
              onClick={() => onRetryFetch(row.resourceId)}
            >
              {t("operations.retryFetch")}
            </Button>
          </>
        ) : (
          <Badge variant="outline" className={cn("text-xs", toneClass)}>
            {statusLabel}
          </Badge>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Single Operation Row
// ---------------------------------------------------------------------------

function OperationRow({
  row,
  selected,
  onToggleSelect,
  isActive,
  onSelectTarget,
  onOpenDialog,
  onRetryFetch,
}: {
  row: CredentialOperationRow;
  selected: boolean;
  onToggleSelect: (id: number) => void;
  isActive: boolean;
  onSelectTarget: (row: CredentialOperationRow) => void;
  onOpenDialog: (row: CredentialOperationRow) => void;
  onRetryFetch: (id: number) => void;
}) {
  const t = useTranslations("queryCredentialSettings");
  const isWorkbookManaged = isWorkbookManagedEngine(row.engine);

  const statusLabel = isWorkbookManaged
    ? t("operations.workbookManagedBadge")
    : row.runtimeStatus === "fetch_pending"
      ? t("coverage.fetchPending")
      : row.runtimeStatus === "fetch_error"
        ? t("coverage.fetchError")
        : credentialRuntimeStatusLabel(t, row.runtimeStatus);

  const tone = isWorkbookManaged
    ? "green"
    : row.runtimeStatus === "fetch_pending"
      ? "amber"
      : credentialRuntimeStatusTone(row.runtimeStatus);

  const toneClass = isWorkbookManaged
    ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
    : tone === "green"
      ? "border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
      : tone === "red"
        ? "border-rose-500/30 text-rose-600 dark:text-rose-400"
        : "border-amber-500/30 text-amber-600 dark:text-amber-400";

  const environmentPolicyLabel = row.credential
    ? t(`environmentPolicies.${row.credential.environmentPolicy}`, {
        defaultMessage: row.credential.environmentPolicy.replaceAll("_", " "),
      })
    : "—";

  return (
    <tr
      aria-selected={isActive}
      className={cn(
        "transition-colors duration-[var(--motion-tactile)] hover:bg-muted/45",
        isActive && "bg-muted/50",
      )}
    >
      {/* Checkbox */}
      <td className="px-3 py-2 w-10">
        {row.selectable ? (
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(row.resourceId)}
            className="size-4 rounded border-border"
          />
        ) : (
          <span
            title={
              row.notSelectableReason
                ? t(`operations.notSelectable.${row.notSelectableReason}`)
                : undefined
            }
          >
            <input
              type="checkbox"
              disabled
              className="size-4 rounded border-border opacity-50"
            />
          </span>
        )}
      </td>

      {/* Target: name + host:port */}
      <td className="px-3 py-2">
        <div className="flex items-center gap-2">
          <div>
            <button
              type="button"
              onClick={() => onSelectTarget(row)}
              className="text-left text-sm font-medium text-foreground hover:underline"
            >
              {row.displayName}
              {row.database && (
                <span className="font-normal text-muted-foreground">
                  {` · ${row.database}`}
                </span>
              )}
            </button>
            <p className="text-xs text-muted-foreground">
              {formatHostPortLabel(row.host, row.port, "—")}
            </p>
          </div>
        </div>
      </td>

      {/* Context: engine, environment, cluster */}
      <td className="px-3 py-2">
        <div className="text-xs text-muted-foreground">
          <span>{row.engine}</span>
          <span className="mx-1">·</span>
          <span>{row.environment}</span>
          {row.clusterName && (
            <>
              <span className="mx-1">·</span>
              <span>{row.clusterName}</span>
            </>
          )}
        </div>
      </td>

      {/* Runtime: status badge */}
      <td className="px-3 py-2">
        {row.runtimeStatus === "fetch_error" ? (
          <div className="flex items-center gap-1.5">
            <Badge variant="outline" className={cn("text-xs", toneClass)}>
              {statusLabel}
            </Badge>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-1.5 text-xs"
              onClick={() => onRetryFetch(row.resourceId)}
            >
              {t("operations.retryFetch")}
            </Button>
          </div>
        ) : (
          <Badge variant="outline" className={cn("text-xs", toneClass)}>
            {statusLabel}
          </Badge>
        )}
      </td>

      {/* Binding: credential ref + secret source */}
      <td className="px-3 py-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-1.5">
          <span>
            {row.credential?.configured ? row.credential.credentialRef || "—" : "—"}
          </span>
          {row.credential?.configured && row.credential.credentialRef ? (
            <SecretSourceBadge source={row.credential.secretSource} />
          ) : null}
        </div>
      </td>

      {/* Policy: environment policy */}
      <td className="px-3 py-2 text-xs text-muted-foreground">
        {environmentPolicyLabel}
      </td>

      {/* Action: edit button or workbook-engines link */}
      <td className="px-3 py-2">
        {isWorkbookManaged ? (
          <Link
            href="/settings/workbook-engines"
            data-testid={`query-cred-workbook-link-${row.resourceId}`}
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              "h-6 gap-1 px-2 text-xs",
            )}
          >
            {t("operations.goToWorkbookEngines")}
            <ArrowRight className="size-3" aria-hidden />
          </Link>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => onOpenDialog(row)}
          >
            {row.credential?.configured
              ? t("detail.editButton")
              : t("detail.configureButton")}
          </Button>
        )}
      </td>
    </tr>
  );
}
