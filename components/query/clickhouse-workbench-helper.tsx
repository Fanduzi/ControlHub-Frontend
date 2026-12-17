"use client";

import { useMemo } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  HardDrive,
  Layers,
  Sparkles,
  Timer,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type {
  QueryExecutePaginationResponse,
  QueryExecuteResponse,
} from "@/types/query-execution";

/** ClickHouse worksheet responses are capped at 64 KiB on the backend. */
export const CLICKHOUSE_BYTE_BUDGET_BYTES = 64 * 1024;

export type ClickHouseTemplateId =
  | "topPartitions"
  | "hourlyTrend"
  | "systemTablesCheck";

export const CLICKHOUSE_ANALYTICAL_TEMPLATES: ReadonlyArray<{
  readonly id: ClickHouseTemplateId;
  readonly statement: string;
}> = [
  {
    id: "topPartitions",
    statement:
      "SELECT\n  partition,\n  count() AS part_count,\n  sum(rows) AS total_rows,\n  sum(bytes_on_disk) AS bytes_on_disk\nFROM system.parts\nWHERE active = 1\nGROUP BY partition\nORDER BY bytes_on_disk DESC\nLIMIT 20",
  },
  {
    id: "hourlyTrend",
    statement:
      "SELECT\n  toStartOfHour(<time_col>) AS hour_bucket,\n  count() AS row_count\nFROM <table>\nWHERE <time_col> >= now() - INTERVAL 24 HOUR\nGROUP BY hour_bucket\nORDER BY hour_bucket DESC\nLIMIT 48",
  },
  {
    id: "systemTablesCheck",
    statement:
      "SELECT\n  database,\n  name,\n  engine,\n  total_rows,\n  total_bytes\nFROM system.tables\nWHERE database NOT IN ('system', 'INFORMATION_SCHEMA', 'information_schema')\nORDER BY total_bytes DESC\nLIMIT 30",
  },
];

export function estimateClickHousePayloadBytes(
  result: QueryExecuteResponse,
): number {
  try {
    return new TextEncoder().encode(JSON.stringify(result.rows)).byteLength;
  } catch {
    return 0;
  }
}

export function formatClickHouseBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function formatClickHouseDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${Math.round(ms)} ms`;
}

export type ClickHouseWorkbenchHelperProps = {
  onStatementChange: (nextStatement: string) => void;
  result?: QueryExecuteResponse | null;
  resultPagination?: QueryExecutePaginationResponse | null;
  clickHouseGeneration?: string;
  disabled?: boolean;
  section?: "full" | "toolbar" | "profile";
};

export function ClickHouseWorkbenchHelper({
  onStatementChange,
  result = null,
  resultPagination = null,
  clickHouseGeneration,
  disabled = false,
  section = "full",
}: ClickHouseWorkbenchHelperProps) {
  const t = useTranslations("queryWorkbench.clickHouseHelper");

  const payloadBytes = useMemo(
    () => (result ? estimateClickHousePayloadBytes(result) : 0),
    [result],
  );

  const effectivePagination = resultPagination ?? result?.pagination ?? null;
  const hasCellTruncation = Boolean(
    result?.cellTruncated?.some((row) => row.some(Boolean)),
  );
  const isTruncated = Boolean(result?.truncated || hasCellTruncation);
  const shortGeneration = clickHouseGeneration
    ? clickHouseGeneration.length > 10
      ? clickHouseGeneration.slice(0, 10)
      : clickHouseGeneration
    : null;

  const showToolbar = section === "full" || section === "toolbar";
  const showProfile =
    (section === "full" || section === "profile") &&
    Boolean(result || shortGeneration);

  return (
    <div className="space-y-2">
      {showToolbar ? (
        <div
          data-testid="clickhouse-template-helper"
          role="group"
          aria-label={t("templatesLabel")}
          className="flex flex-wrap items-center gap-1.5 rounded-md border border-border/80 bg-background/80 px-2.5 py-1.5"
        >
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
            <Sparkles className="size-3 text-primary" aria-hidden />
            {t("templatesLabel")}:
          </span>
          {CLICKHOUSE_ANALYTICAL_TEMPLATES.map((tpl) => {
            const label = t(`templates.${tpl.id}`);
            return (
              <button
                key={tpl.id}
                type="button"
                disabled={disabled}
                data-testid={`clickhouse-template-${tpl.id}`}
                aria-label={t("templateAria", { name: label })}
                title={tpl.statement}
                onClick={() => onStatementChange(tpl.statement)}
                className="ch-interactive rounded border border-border bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
              >
                {label}
              </button>
            );
          })}
        </div>
      ) : null}

      {showProfile ? (
        <div
          data-testid="clickhouse-profile-card"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2"
        >
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              <Activity className="size-3.5 text-primary" aria-hidden />
              {t("profileTitle")}
            </span>

            {result ? (
              <>
                <Badge
                  variant="outline"
                  data-testid="clickhouse-profile-rows"
                  className="gap-1 font-mono tabular-nums"
                >
                  <Database className="size-3" aria-hidden />
                  {t("rowsPill", {
                    rows: result.rowCount,
                    limit: result.limitApplied,
                  })}
                </Badge>

                <Badge
                  variant="outline"
                  data-testid="clickhouse-profile-elapsed"
                  className="gap-1 font-mono tabular-nums"
                >
                  <Timer className="size-3" aria-hidden />
                  {formatClickHouseDuration(result.durationMs)}
                </Badge>

                <Badge
                  variant="outline"
                  data-testid="clickhouse-profile-budget"
                  className="gap-1 font-mono tabular-nums"
                >
                  <HardDrive className="size-3" aria-hidden />
                  {t("byteBudgetPill", {
                    used: formatClickHouseBytes(payloadBytes),
                    budget: formatClickHouseBytes(CLICKHOUSE_BYTE_BUDGET_BYTES),
                  })}
                </Badge>

                <Badge
                  variant="outline"
                  data-testid="clickhouse-profile-truncation"
                  data-truncated={isTruncated ? "true" : "false"}
                  className={cn(
                    "gap-1 font-medium",
                    isTruncated
                      ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                      : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                  )}
                >
                  {isTruncated ? (
                    <AlertTriangle className="size-3" aria-hidden />
                  ) : (
                    <CheckCircle2 className="size-3" aria-hidden />
                  )}
                  {isTruncated ? t("truncatedBadge") : t("completeBadge")}
                </Badge>
              </>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {effectivePagination ? (
              <Badge
                variant="secondary"
                data-testid="clickhouse-profile-page"
                className="gap-1 font-mono text-[11px] tabular-nums"
              >
                <Layers className="size-3" aria-hidden />
                {t("pagePill", {
                  page: effectivePagination.page,
                  pageSize: effectivePagination.pageSize,
                })}
              </Badge>
            ) : null}

            {shortGeneration ? (
              <Badge
                variant="outline"
                data-testid="clickhouse-profile-generation"
                title={clickHouseGeneration}
                className="font-mono text-[11px]"
              >
                {t("generationPill", { generation: shortGeneration })}
              </Badge>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default ClickHouseWorkbenchHelper;
