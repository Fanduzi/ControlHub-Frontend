"use client";

import { useState } from "react";
import { Check, Copy, FileCode2, ShieldAlert } from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type {
  SchemaDiffSynthesizedStatement,
  SchemaDiffTableDiff,
} from "@/types/v110-schema-diff";

type TableRepairDdlPanelProps = {
  tableDiff: SchemaDiffTableDiff;
  statements: SchemaDiffSynthesizedStatement[];
  canCreateDraft: boolean;
  truncated: boolean;
  onCreateAtomicDraft: (stmt: SchemaDiffSynthesizedStatement) => void;
  onCreateCombinedDraft: (tableDiff: SchemaDiffTableDiff) => void;
};

export function TableRepairDdlPanel({
  tableDiff,
  statements,
  canCreateDraft,
  truncated,
  onCreateAtomicDraft,
  onCreateCombinedDraft,
}: TableRepairDdlPanelProps) {
  const t = useTranslations("schemaDiff");
  const hasCombined = Boolean(tableDiff.combinedAlter?.sql);
  const [ddlView, setDdlView] = useState<"combined" | "atomic">(
    hasCombined ? "combined" : "atomic",
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const effectiveView = hasCombined ? ddlView : "atomic";
  const combined = tableDiff.combinedAlter;

  const fullCopySql =
    effectiveView === "combined" && combined
      ? combined.sql.endsWith(";")
        ? combined.sql
        : `${combined.sql};`
      : statements
          .map((s) => (s.sql.trim().endsWith(";") ? s.sql.trim() : `${s.sql.trim()};`))
          .join("\n\n");

  async function handleCopy(key: string, sql: string) {
    if (!sql) return;
    try {
      await navigator.clipboard.writeText(sql);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1500);
    } catch {
      // Clipboard may be unavailable in restricted contexts; ignore silently.
    }
  }

  if (!combined && statements.length === 0) {
    return null;
  }

  return (
    <div
      data-testid={`schema-diff-repair-panel-${tableDiff.tableName}`}
      className="space-y-3 rounded-lg border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <FileCode2 className="size-4 text-muted-foreground" aria-hidden />
          <h4 className="text-sm font-semibold text-foreground">
            {t("repairDdlTitle")}
          </h4>
          {hasCombined && combined ? (
            <Badge variant="secondary" className="text-[11px]">
              {t("combinedAlterClauseCount", { count: combined.clauseCount })}
            </Badge>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasCombined && statements.length > 0 ? (
            <div className="inline-flex rounded-md border border-border bg-muted/60 p-0.5 text-xs">
              <button
                type="button"
                data-testid={`schema-diff-ddl-mode-combined-${tableDiff.tableName}`}
                aria-pressed={effectiveView === "combined"}
                onClick={() => setDdlView("combined")}
                className={`rounded px-2.5 py-1 font-medium transition-colors ${
                  effectiveView === "combined"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t("ddlViewCombined")}
              </button>
              <button
                type="button"
                data-testid={`schema-diff-ddl-mode-atomic-${tableDiff.tableName}`}
                aria-pressed={effectiveView === "atomic"}
                onClick={() => setDdlView("atomic")}
                className={`rounded px-2.5 py-1 font-medium transition-colors ${
                  effectiveView === "atomic"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t("ddlViewAtomic", { count: statements.length })}
              </button>
            </div>
          ) : null}

          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid={`schema-diff-copy-ddl-${tableDiff.tableName}`}
            onClick={() => void handleCopy("panel", fullCopySql)}
          >
            {copiedKey === "panel" ? (
              <Check className="size-3.5 text-emerald-600" aria-hidden />
            ) : (
              <Copy className="size-3.5" aria-hidden />
            )}
            {copiedKey === "panel" ? t("copiedDdl") : t("copyDdl")}
          </Button>
        </div>
      </div>

      {effectiveView === "combined" && combined ? (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {combined.compileEligible ? (
                <Badge variant="secondary">{t("badgeCompileEligible")}</Badge>
              ) : (
                <Badge variant="outline">{t("badgePreviewOnly")}</Badge>
              )}
              {combined.destructive ? (
                <Badge variant="destructive">{t("badgeDestructive")}</Badge>
              ) : null}
              {combined.risky ? (
                <Badge variant="outline">{t("badgeRisky")}</Badge>
              ) : null}
              {combined.suggestedExecutionMode ? (
                <span className="text-xs text-muted-foreground">
                  {t("modeLabel")}:{" "}
                  <code className="font-mono text-foreground">
                    {combined.suggestedExecutionMode}
                  </code>
                </span>
              ) : null}
            </div>

            <Button
              type="button"
              size="sm"
              data-testid={`schema-diff-create-combined-${tableDiff.tableName}`}
              disabled={!canCreateDraft || truncated || !combined.compileEligible}
              onClick={() => onCreateCombinedDraft(tableDiff)}
            >
              {t("createCombinedDraftButton")}
            </Button>
          </div>

          <pre className="overflow-x-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs leading-6 text-foreground">
            {combined.sql.endsWith(";") ? combined.sql : `${combined.sql};`}
          </pre>

          {!combined.compileEligible && combined.previewOnlyReason ? (
            <p className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
              <ShieldAlert className="size-3.5 shrink-0" aria-hidden />
              {combined.previewOnlyReason}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2.5">
          {statements.map((stmt) => (
            <div
              key={stmt.ordinal}
              data-testid={`schema-diff-statement-${stmt.ordinal}`}
              className="space-y-2 rounded-md border border-border bg-background p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-muted-foreground">
                    #{stmt.ordinal}
                  </span>
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {stmt.operationKind}
                  </Badge>
                  {stmt.compileEligible ? (
                    <Badge variant="secondary">
                      {t("badgeCompileEligible")}
                    </Badge>
                  ) : (
                    <Badge variant="outline">{t("badgePreviewOnly")}</Badge>
                  )}
                  {stmt.destructive ? (
                    <Badge variant="destructive">{t("badgeDestructive")}</Badge>
                  ) : null}
                  {stmt.risky ? (
                    <Badge variant="outline">{t("badgeRisky")}</Badge>
                  ) : null}
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      void handleCopy(
                        `stmt-${stmt.ordinal}`,
                        stmt.sql.endsWith(";") ? stmt.sql : `${stmt.sql};`,
                      )
                    }
                  >
                    {copiedKey === `stmt-${stmt.ordinal}` ? (
                      <Check className="size-3.5 text-emerald-600" aria-hidden />
                    ) : (
                      <Copy className="size-3.5" aria-hidden />
                    )}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    data-testid={`schema-diff-create-draft-${stmt.ordinal}`}
                    disabled={
                      !canCreateDraft || truncated || !stmt.compileEligible
                    }
                    onClick={() => onCreateAtomicDraft(stmt)}
                  >
                    {t("createDraftButton")}
                  </Button>
                </div>
              </div>

              <pre className="overflow-x-auto rounded-md border border-border bg-muted/40 p-2.5 font-mono text-xs text-foreground">
                {stmt.sql}
              </pre>

              {stmt.suggestedExecutionMode ? (
                <p className="text-xs text-muted-foreground">
                  {t("modeLabel")}:{" "}
                  <code className="font-mono text-foreground">
                    {stmt.suggestedExecutionMode}
                  </code>
                </p>
              ) : null}
              {!stmt.compileEligible && stmt.previewOnlyReason ? (
                <p className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                  <ShieldAlert className="size-3.5 shrink-0" aria-hidden />
                  {stmt.previewOnlyReason}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
