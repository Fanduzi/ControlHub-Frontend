"use client";

import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Database,
  History,
  Info,
  Layers,
  ShieldCheck,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
  ChangeSQLPrecheck,
  SQLPrecheckFinding,
  SQLPrecheckImpact,
  SQLPrecheckLiveCheckStatus,
  SQLPrecheckRiskLevel,
} from "@/types/change-sql-precheck";
import type { PageInfo } from "@/types/resource";

const RISK_STYLE: Record<SQLPrecheckRiskLevel, string> = {
  low: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  medium: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  high: "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300",
  critical:
    "border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300",
};

const LIVE_STATUS_STYLE: Record<SQLPrecheckLiveCheckStatus, string> = {
  not_requested: "border-border bg-muted text-muted-foreground",
  succeeded:
    "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  skipped_unsupported:
    "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  failed_target:
    "border-rose-500/45 bg-rose-500/12 text-rose-700 dark:text-rose-300",
};

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
}

export function SqlPrecheckRiskBadge({
  riskLevel,
  className,
}: {
  riskLevel: SQLPrecheckRiskLevel;
  className?: string;
}) {
  const t = useTranslations("changes.detail.sqlPrecheck.riskLevels");
  return (
    <Badge
      variant="outline"
      data-testid="sql-precheck-risk-badge"
      data-risk={riskLevel}
      className={cn("font-mono text-[11px]", RISK_STYLE[riskLevel], className)}
    >
      {riskLevel === "critical" ? (
        <AlertOctagon className="mr-1 size-3 shrink-0" aria-hidden />
      ) : riskLevel === "high" ? (
        <AlertTriangle className="mr-1 size-3 shrink-0" aria-hidden />
      ) : riskLevel === "low" ? (
        <CheckCircle2 className="mr-1 size-3 shrink-0" aria-hidden />
      ) : (
        <Info className="mr-1 size-3 shrink-0" aria-hidden />
      )}
      {t(riskLevel)}
    </Badge>
  );
}

export function SqlPrecheckLiveStatusBadge({
  status,
  className,
}: {
  status: SQLPrecheckLiveCheckStatus;
  className?: string;
}) {
  const t = useTranslations("changes.detail.sqlPrecheck.liveStatuses");
  return (
    <Badge
      variant="outline"
      className={cn("text-[11px]", LIVE_STATUS_STYLE[status], className)}
    >
      {t(status)}
    </Badge>
  );
}

export function SqlPrecheckFindingsList({
  findings,
  truncated,
}: {
  findings: readonly SQLPrecheckFinding[];
  truncated: boolean;
}) {
  const t = useTranslations("changes.detail.sqlPrecheck");

  return (
    <div className="space-y-2" data-testid="sql-precheck-findings">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-xs font-semibold text-foreground">
          {t("findingsHeading")} ({findings.length})
        </h5>
        {truncated ? (
          <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
            {t("findingsTruncated")}
          </span>
        ) : null}
      </div>

      {findings.length === 0 ? (
        <p className="flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-2.5 py-2 text-xs text-emerald-800 dark:text-emerald-300">
          <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
          {t("noFindings")}
        </p>
      ) : (
        <ul className="space-y-1.5">
          {findings.map((finding, idx) => {
            const ruleLabel = t.has(`rules.${finding.ruleCode}`)
              ? t(`rules.${finding.ruleCode}`)
              : finding.ruleCode;
            return (
              <li
                key={`${finding.ruleCode}-${finding.statementIndex}-${idx}`}
                data-testid="sql-precheck-finding-item"
                className="rounded-md border border-border bg-card p-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <SqlPrecheckRiskBadge riskLevel={finding.severity} />
                  <Badge variant="secondary" className="font-mono text-[10px]">
                    {finding.statementIndex > 0
                      ? t("statementIndex", { index: finding.statementIndex })
                      : t("scriptLevel")}
                  </Badge>
                  <span className="font-mono text-[11px] font-semibold text-foreground">
                    {finding.ruleCode}
                  </span>
                  <span className="text-muted-foreground">· {ruleLabel}</span>
                </div>
                <p className="mt-1 text-foreground">{finding.message}</p>
                {finding.suggestion ? (
                  <p className="mt-1 text-muted-foreground">
                    {finding.suggestion}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function SqlPrecheckImpactSection({
  impact,
}: {
  impact: SQLPrecheckImpact;
}) {
  const t = useTranslations("changes.detail.sqlPrecheck");

  return (
    <div className="space-y-3" data-testid="sql-precheck-impact">
      {impact.failureCode ? (
        <div
          role="alert"
          className="rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-2 text-xs text-rose-800 dark:text-rose-200"
        >
          {t("liveFailurePrefix", {
            code: impact.failureCode,
            summary: impact.failureSummary ?? impact.failureCode,
          })}
        </div>
      ) : null}

      {impact.tables.length > 0 ? (
        <div className="space-y-1.5">
          <h5 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Database className="size-3.5 text-muted-foreground" aria-hidden />
            {t("tableImpactHeading")}
          </h5>
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-[11px] text-muted-foreground">
                <tr>
                  <th className="px-2 py-1.5 font-medium">{t("tableColName")}</th>
                  <th className="px-2 py-1.5 font-medium">{t("tableColStatus")}</th>
                  <th className="px-2 py-1.5 font-medium">{t("tableColRows")}</th>
                  <th className="px-2 py-1.5 font-medium">{t("tableColDataSize")}</th>
                  <th className="px-2 py-1.5 font-medium">{t("tableColIndexSize")}</th>
                  <th className="px-2 py-1.5 font-medium">{t("tableColIndexes")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {impact.tables.map((tbl) => (
                  <tr key={`${tbl.schema ?? ""}.${tbl.tableName}`}>
                    <td className="px-2 py-1.5 font-mono text-foreground">
                      {tbl.schema ? `${tbl.schema}.${tbl.tableName}` : tbl.tableName}
                    </td>
                    <td className="px-2 py-1.5">
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-[10px]",
                          tbl.exists
                            ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                            : "border-amber-500/40 text-amber-800 dark:text-amber-300",
                        )}
                      >
                        {tbl.exists ? t("tableExists") : t("tableMissing")}
                      </Badge>
                    </td>
                    <td className="px-2 py-1.5 tabular-nums">
                      {tbl.exists ? tbl.estimatedRows.toLocaleString() : "—"}
                    </td>
                    <td className="px-2 py-1.5 tabular-nums">
                      {tbl.exists ? formatByteSize(tbl.dataBytes) : "—"}
                    </td>
                    <td className="px-2 py-1.5 tabular-nums">
                      {tbl.exists ? formatByteSize(tbl.indexBytes) : "—"}
                    </td>
                    <td className="px-2 py-1.5 tabular-nums">
                      {tbl.exists ? tbl.indexCount : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {impact.explains.length > 0 ? (
        <div className="space-y-1.5">
          <h5 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Layers className="size-3.5 text-muted-foreground" aria-hidden />
            {t("explainImpactHeading")}
          </h5>
          <div className="space-y-1.5">
            {impact.explains.map((exp) => (
              <div
                key={exp.statementIndex}
                className="rounded-md border border-border bg-muted/20 p-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="secondary" className="font-mono text-[10px]">
                    {t("statementIndex", { index: exp.statementIndex })}
                  </Badge>
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {exp.kind}
                  </Badge>
                  <Badge variant="outline" className="text-[10px]">
                    {t(`explainStatuses.${exp.status}`)}
                  </Badge>
                  {exp.fullTableScan ? (
                    <Badge
                      variant="outline"
                      className="border-rose-500/45 bg-rose-500/12 text-[10px] text-rose-700 dark:text-rose-300"
                    >
                      {t("fullTableScanBadge")}
                    </Badge>
                  ) : null}
                  {typeof exp.estimatedRows === "number" ? (
                    <span className="tabular-nums text-muted-foreground">
                      {t("estimatedRowsLabel", {
                        rows: exp.estimatedRows.toLocaleString(),
                      })}
                    </span>
                  ) : null}
                  {exp.truncated ? (
                    <span className="text-[11px] text-amber-800 dark:text-amber-300">
                      {t("planTruncatedBadge")}
                    </span>
                  ) : null}
                </div>
                {exp.risks && exp.risks.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {exp.risks.map((risk, riskIdx) => (
                      <Badge
                        key={`${risk.code}-${riskIdx}`}
                        variant="outline"
                        className={cn(
                          "font-mono text-[10px]",
                          risk.severity === "critical"
                            ? "border-rose-500/45 bg-rose-500/12 text-rose-700 dark:text-rose-300"
                            : risk.severity === "warning"
                              ? "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300"
                              : "border-border text-muted-foreground",
                        )}
                      >
                        {risk.code}
                      </Badge>
                    ))}
                  </div>
                ) : null}
                {exp.nodes && exp.nodes.length > 0 ? (
                  <ul className="mt-1.5 space-y-1 border-t border-border/60 pt-1.5 font-mono text-[11px] text-muted-foreground">
                    {exp.nodes.slice(0, 6).map((node) => (
                      <li key={node.id} className="flex flex-wrap gap-2">
                        <span className="text-foreground">
                          {node.label ?? node.operation}
                        </span>
                        <span>access={node.access}</span>
                        {node.relation ? <span>table={node.relation}</span> : null}
                        {node.index ? <span>index={node.index}</span> : null}
                        {typeof node.estimatedRows === "number" ? (
                          <span>rows={node.estimatedRows}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function SqlPrecheckHistoryList({
  items,
  selectedId,
  approvedPrecheckId,
  locale,
  canLoadIntoEditor,
  isLoading,
  isError,
  pageInfo,
  onPageChange,
  onSelect,
  onLoadSql,
}: {
  items: readonly ChangeSQLPrecheck[];
  selectedId: number | null;
  approvedPrecheckId?: number | null;
  locale: AppLocale;
  canLoadIntoEditor: boolean;
  isLoading?: boolean;
  isError?: boolean;
  pageInfo?: PageInfo | null;
  onPageChange?: (nextPage: number) => void;
  onSelect: (item: ChangeSQLPrecheck) => void;
  onLoadSql: (item: ChangeSQLPrecheck) => void;
}) {
  const t = useTranslations("changes.detail.sqlPrecheck");
  const totalCount = pageInfo?.totalItems ?? items.length;

  return (
    <div className="space-y-2" data-testid="sql-precheck-history">
      <h5 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
        <History className="size-3.5 text-muted-foreground" aria-hidden />
        {t("historyHeading")} ({totalCount})
      </h5>
      {isLoading ? (
        <p
          data-testid="sql-precheck-history-loading"
          className="text-xs text-muted-foreground"
        >
          {t("historyLoading")}
        </p>
      ) : isError ? (
        <p
          role="alert"
          data-testid="sql-precheck-history-error"
          className="text-xs text-destructive"
        >
          {t("historyError")}
        </p>
      ) : items.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("historyEmpty")}</p>
      ) : (
        <>
          <ul className="space-y-1.5">
            {items.map((item) => {
              const isSelected = selectedId === item.id;
              const isApproved = approvedPrecheckId === item.id;
              return (
                <li
                  key={item.id}
                  data-testid={`sql-precheck-history-item-${item.id}`}
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors",
                    isSelected
                      ? "border-primary bg-primary/5"
                      : "border-border bg-card hover:bg-muted/30",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(item)}
                    className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-left"
                  >
                    <span className="font-mono font-semibold text-foreground">
                      #{item.id}
                    </span>
                    <SqlPrecheckRiskBadge riskLevel={item.riskLevel} />
                    <SqlPrecheckLiveStatusBadge status={item.liveCheckStatus} />
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {item.engine}
                    </Badge>
                    {isApproved ? (
                      <Badge
                        variant="outline"
                        className="border-indigo-500/45 bg-indigo-500/12 text-[10px] text-indigo-700 dark:text-indigo-300"
                      >
                        {t("approvedBadge")}
                      </Badge>
                    ) : null}
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {item.sqlSha256.slice(0, 10)}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {formatDateTime(item.createdAt, locale)}
                    </span>
                  </button>
                  {canLoadIntoEditor ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-[11px]"
                      onClick={() => onLoadSql(item)}
                    >
                      {t("loadIntoEditor")}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {pageInfo && pageInfo.totalPages > 1 && onPageChange ? (
            <div
              data-testid="sql-precheck-history-pagination"
              className="flex items-center justify-between border-t border-border pt-2 text-xs"
            >
              <span className="tabular-nums text-muted-foreground">
                {t("historyPageStatus", {
                  page: pageInfo.page,
                  totalPages: pageInfo.totalPages,
                  total: pageInfo.totalItems,
                })}
              </span>
              <div className="flex gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="sql-precheck-history-prev"
                  disabled={!pageInfo.hasPreviousPage}
                  onClick={() => onPageChange(Math.max(1, pageInfo.page - 1))}
                >
                  {t("prevPage")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="sql-precheck-history-next"
                  disabled={!pageInfo.hasNextPage}
                  onClick={() => onPageChange(pageInfo.page + 1)}
                >
                  {t("nextPage")}
                </Button>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
