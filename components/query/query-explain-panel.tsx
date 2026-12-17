"use client";

import type * as React from "react";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { useTranslations } from "use-intl";
import { AlertOctagon, ChevronRight, Info, Loader2, TriangleAlert } from "lucide-react";

import { ByoaTriggerButton } from "@/components/byoa/byoa-trigger-button";
import { CopyAgentContextButton } from "@/components/motion/copy-agent-context-button";
import { SlidingSegmentedControl } from "@/components/motion/sliding-segmented-control";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ExplainVisualTree } from "@/components/query/explain-visual-tree";
import { buildQueryExplainContext } from "@/lib/agent-context";
import { cn } from "@/lib/utils";
import type { ExplainState } from "@/lib/worksheet-session";
import { isRetryableControlledErrorCode } from "@/services/query-executions";
import type { ExplainResponse } from "@/types/query-execution";

const EXPLAIN_ERROR_COPY_CODES = new Set([
  "validation_failed",
  "query_not_allowed",
  "query_target_not_found",
  "schema_validation_failed",
  "query_connection_not_found",
  "query_connection_disabled",
  "execution_already_exists",
  "dsn_binding_mismatch",
  "query_explain_not_supported",
  "query_result_disclosure_blocked",
  "query_timeout",
  "query_backend_error",
  "internal_error",
  "service_unavailable",
]);

function explainErrorCopyCode(code: string | null): string {
  if (code && EXPLAIN_ERROR_COPY_CODES.has(code)) {
    return code;
  }
  return "unavailable";
}

export function ExplainPanel({
  state,
  onClose,
  onRetry,
  triggerRef,
  fallbackFocusRef,
  targetId,
  targetEngine,
  isSqlInsertTarget,
  database,
  schema,
}: {
  state: ExplainState;
  onClose: () => void;
  onRetry: () => void;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
  fallbackFocusRef?: React.RefObject<HTMLButtonElement | null>;
  targetId: number;
  targetEngine?: string;
  isSqlInsertTarget: boolean;
  database: string | null;
  schema: string | null;
}) {
  const t = useTranslations("queryWorkbench");
  const closeRef = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState<"cards" | "tree" | "text" | "summary">("cards");
  const supportsSummary = state.response?.engine === "mysql" || state.response?.engine === "postgresql";
  const activeView = view === "summary" && !supportsSummary ? "cards" : view;
  const [branches, setBranches] = useState(() => ({ plan: state.response, collapsed: new Set<string>() }));
  const collapsed = branches.plan === state.response ? branches.collapsed : new Set<string>();

  function toggleBranch(id: string) {
    const next = new Set(collapsed);
    if (!next.delete(id)) next.add(id);
    setBranches({ plan: state.response, collapsed: next });
  }

  useEffect(() => {
    if (state.status === "ready" || state.status === "error") {
      closeRef.current?.focus();
    }
  }, [state.status]);

  function handleClose() {
    onClose();
    requestAnimationFrame(() => {
      const trigger = triggerRef?.current;
      if (trigger?.isConnected) {
        trigger.focus();
        return;
      }
      fallbackFocusRef?.current?.focus();
    });
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      handleClose();
    }
  }

  return (
    <div
      className="mt-3 rounded-lg border border-border bg-muted/20 p-3"
      role="region"
      aria-label={t("explain.title")}
      data-testid="explain-panel"
      onKeyDown={handleKeyDown}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-medium text-foreground">
            {t("explain.title")}
            {state.status === "ready" && state.response ? (
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                {state.response.engine}
              </span>
            ) : null}
          </h3>
          {state.status === "ready" && state.response ? (
            <SlidingSegmentedControl
              activeKey={activeView}
              role="group"
              aria-label={t("explain.viewSwitch")}
              className="rounded-md text-xs"
            >
              <button
                type="button"
                data-segment-key="cards"
                className={cn(
                  "ch-interactive relative z-10 rounded-sm px-2 py-0.5",
                  activeView === "cards"
                    ? "font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
                aria-pressed={activeView === "cards"}
                onClick={() => setView("cards")}
              >
                {t("explain.viewCards")}
              </button>
              <button
                type="button"
                data-segment-key="tree"
                data-testid="explain-view-tree"
                className={cn(
                  "ch-interactive relative z-10 rounded-sm px-2 py-0.5",
                  activeView === "tree"
                    ? "font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
                aria-pressed={activeView === "tree"}
                onClick={() => setView("tree")}
              >
                {t("explain.viewTree")}
              </button>
              <button
                type="button"
                data-segment-key="text"
                className={cn(
                  "ch-interactive relative z-10 rounded-sm px-2 py-0.5",
                  activeView === "text"
                    ? "font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
                aria-pressed={activeView === "text"}
                onClick={() => setView("text")}
              >
                {t("explain.viewText")}
              </button>
              {supportsSummary && (
                <button
                  type="button"
                  data-segment-key="summary"
                  className={cn(
                    "ch-interactive relative z-10 rounded-sm px-2 py-0.5",
                    activeView === "summary"
                      ? "font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                  aria-pressed={activeView === "summary"}
                  onClick={() => setView("summary")}
                >
                  {t("explain.viewSummary")}
                </button>
              )}
            </SlidingSegmentedControl>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {state.status === "ready" && state.response ? (
            <>
              <CopyAgentContextButton
                compact
                contextKey={`query_explain:${state.response.targetResourceId || targetId}:${state.response.engine}:${database ?? ""}:${schema ?? ""}:${state.response.nodes.length}:${state.response.truncated ? "1" : "0"}:${state.response.risks.map((r) => r.code).join(",")}`}
                buildEnvelope={() =>
                  buildQueryExplainContext({
                    targetId: state.response!.targetResourceId || targetId,
                    engine: state.response!.engine || targetEngine,
                    database,
                    schema,
                    risks: state.response!.risks,
                    nodeCount: state.response!.nodes.length,
                    truncated: state.response!.truncated,
                  })
                }
                data-testid="explain-copy-agent-context"
              />
              <ByoaTriggerButton
                action="query_assist"
                compact
                localQueryBinding={isSqlInsertTarget ? {
                  targetId: state.response!.targetResourceId || targetId,
                  engine: state.response!.engine || targetEngine,
                  database,
                  schema,
                } : undefined}
                buildEnvelope={() =>
                  buildQueryExplainContext({
                    targetId: state.response!.targetResourceId || targetId,
                    engine: state.response!.engine || targetEngine,
                    database,
                    schema,
                    risks: state.response!.risks,
                    nodeCount: state.response!.nodes.length,
                    truncated: state.response!.truncated,
                  })
                }
                data-testid="explain-byoa-trigger"
              />
            </>
          ) : null}
          <Button
            ref={closeRef}
            type="button"
            size="sm"
            variant="ghost"
            onClick={handleClose}
            aria-label={t("explain.close")}
            data-testid="explain-close"
          >
            {t("explain.close")}
          </Button>
        </div>
      </div>

      {state.status === "loading" && (
        <div className="space-y-2" data-testid="explain-loading">
          <p className="inline-flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            {t("explain.loading")}
          </p>
          <Skeleton className="h-10 w-full rounded-md" />
          <Skeleton className="h-10 w-5/6 rounded-md" />
        </div>
      )}

      {state.status === "error" && (
        <div role="alert" className="space-y-2" data-testid="explain-error">
          <p className="text-sm font-medium text-rose-800 dark:text-rose-300">
            {t("explain.error.title")}
          </p>
          <p className="text-sm text-rose-800 dark:text-rose-300">
            {t(`explain.error.${explainErrorCopyCode(state.errorCode)}`)}
          </p>
          {isRetryableControlledErrorCode(state.errorCode ?? "service_unavailable") ? (
            <Button type="button" size="sm" variant="outline" onClick={onRetry}>
              {t("explain.retry")}
            </Button>
          ) : null}
        </div>
      )}

      {state.status === "ready" && state.response && (
        <div className="space-y-3" data-testid="explain-ready">
          {state.response.truncated ? (
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 dark:text-amber-300">
              <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
              {t("explain.truncated")}
            </p>
          ) : null}

          {state.response.risks.length > 0 ? (
            <ul className="flex flex-wrap gap-2" data-testid="explain-risks">
              {state.response.risks.map((risk) => (
                <li key={risk.code}>
                  <Badge
                    variant="outline"
                    className={cn(
                      "gap-1",
                      risk.severity === "warning" &&
                        "border-amber-600/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
                      risk.severity === "critical" &&
                        "border-rose-600/40 bg-rose-500/10 text-rose-800 dark:text-rose-300",
                      risk.severity === "info" &&
                        "border-sky-600/40 bg-sky-500/10 text-sky-800 dark:text-sky-300",
                    )}
                    data-risk-code={risk.code}
                    data-risk-severity={risk.severity}
                  >
                    {risk.severity === "critical" ? (
                      <AlertOctagon className="size-3 shrink-0" aria-hidden="true" />
                    ) : risk.severity === "warning" ? (
                      <TriangleAlert className="size-3 shrink-0" aria-hidden="true" />
                    ) : (
                      <Info className="size-3 shrink-0" aria-hidden="true" />
                    )}
                    {t(`explain.risks.${risk.code}.label`)}
                    <span className="sr-only">
                      {t(`explain.severities.${risk.severity}`)}
                    </span>
                  </Badge>
                </li>
              ))}
            </ul>
          ) : null}

          {state.response.nodes.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("explain.emptyNodes")}</p>
          ) : activeView === "tree" ? (
            <ExplainVisualTree response={state.response} />
          ) : activeView === "summary" ? (
            <ExplainSummaryTable nodes={state.response.nodes} />
          ) : (() => {
            // Nodes arrive depth-first with monotonic ids; parents always
            // precede children, so one pass resolves every depth.
            const depthById = new Map<string, number>();
            for (const n of state.response.nodes) {
              depthById.set(
                n.id,
                n.parentId != null ? (depthById.get(n.parentId) ?? 0) + 1 : 0,
              );
            }
            if (activeView === "text") {
              const lines = state.response.nodes.map((node) => {
                const depth = depthById.get(node.id) ?? 0;
                const name = node.label ?? t(`explain.operations.${node.operation}`);
                // Planner-vocabulary labels read "Index Scan on t using i";
                // translated operations read "索引访问 t (i)".
                const ref = node.label
                  ? `${node.relation ? ` on ${node.relation}` : ""}${node.index ? ` using ${node.index}` : ""}`
                  : `${node.relation ? ` ${node.relation}` : ""}${node.index ? ` (${node.index})` : ""}`;
                const meta = [
                  node.totalCost != null
                    ? `cost=${(node.startupCost ?? node.totalCost).toFixed(2)}..${node.totalCost.toFixed(2)}`
                    : null,
                  node.primaryKeyGranules ? t("explain.primaryKeyGranules", node.primaryKeyGranules) : null,
                  node.estimatedRows != null ? `rows=${node.estimatedRows}` : null,
                ].filter(Boolean).join(" ");
                return `${"  ".repeat(depth)}${name}${ref}${meta ? `  (${meta})` : ""}`;
              });
              return (
                <pre
                  className="overflow-x-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs leading-6 text-foreground"
                  data-testid="explain-text"
                ><code>{lines.join("\n")}</code></pre>
              );
            }
            const parents = new Set(state.response.nodes.map((node) => node.parentId));
            const hidden = new Set<string>();
            return (
            <ul className="space-y-2" data-testid="explain-nodes">
              {state.response.nodes.map((node) => {
                  if (node.parentId != null && (hidden.has(node.parentId) || collapsed.has(node.parentId))) {
                    hidden.add(node.id);
                    return null;
                  }
                  const depth = depthById.get(node.id) ?? 0;
                  return (
                    <li
                      key={node.id}
                      className={cn(
                        "rounded-md border border-border bg-background/60 px-3 py-2 text-sm",
                        depth > 0 && "border-l-2 border-l-primary/30",
                      )}
                      style={{ marginLeft: depth * 20 }}
                      aria-label={t("explain.nodeAriaLabel", {
                        id: node.id,
                        operation: node.label ?? t(`explain.operations.${node.operation}`),
                      })}
                      data-node-id={node.id}
                      data-node-operation={node.operation}
                      data-node-access={node.access}
                      data-node-depth={depth}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {parents.has(node.id) && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t("explain.toggleBranch", {
                              id: node.id,
                              operation: node.label ?? t(`explain.operations.${node.operation}`),
                            })}
                            aria-expanded={!collapsed.has(node.id)}
                            onClick={() => toggleBranch(node.id)}
                          >
                            <ChevronRight
                              className={cn(
                                "size-4 transition-[rotate] duration-[var(--motion-micro)] ease-[var(--ease-in-out-spatial)] motion-reduce:transition-none",
                                !collapsed.has(node.id) && "rotate-90",
                              )}
                              aria-hidden
                            />
                          </Button>
                        )}
                        <span className="font-medium text-foreground">
                          {node.label ?? t(`explain.operations.${node.operation}`)}
                        </span>
                        {node.label ? (
                          <span className="text-xs text-muted-foreground">
                            {t(`explain.operations.${node.operation}`)}
                          </span>
                        ) : null}
                        {node.relation ? (
                          <span className="font-mono text-xs text-foreground">
                            {node.relation}
                          </span>
                        ) : null}
                        {node.index ? (
                          <span className="font-mono text-xs text-muted-foreground">
                            {node.index}
                          </span>
                        ) : null}
                        {node.access !== "unknown" ||
                        node.operation === "table_access" ||
                        node.operation === "index_access" ? (
                          <Badge variant="secondary">{t(`explain.access.${node.access}`)}</Badge>
                        ) : null}
                        {node.totalCost != null ? (
                          <span className="text-xs tabular-nums text-muted-foreground">
                            cost={(node.startupCost ?? node.totalCost).toFixed(2)}..{node.totalCost.toFixed(2)}
                          </span>
                        ) : null}
                        {node.primaryKeyGranules && (
                          <span className="text-xs tabular-nums text-muted-foreground">{t("explain.primaryKeyGranules", node.primaryKeyGranules)}</span>
                        )}
                        {node.estimatedRows != null ? (
                          <span className="text-xs tabular-nums text-muted-foreground">
                            {t("explain.estimatedRowsLabel")}: {node.estimatedRows}
                          </span>
                        ) : null}
                        {node.usesIndex != null ? (
                          <span className="text-xs text-muted-foreground">
                            {t("explain.usesIndexLabel")}:{" "}
                            {node.usesIndex
                              ? t("explain.usesIndexTrue")
                              : t("explain.usesIndexFalse")}
                          </span>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
            </ul>
            );
          })()}
        </div>
      )}
    </div>
  );
}

export function ExplainSummaryTable({ nodes }: { nodes: ExplainResponse["nodes"] }) {
  const t = useTranslations("queryWorkbench");
  const costNoteId = useId();
  const missing = <span className="text-muted-foreground">{t("explain.summary.notReported")}</span>;

  return (
    <div className="min-w-0 space-y-2">
      <p id={costNoteId} className="text-xs text-muted-foreground">{t("explain.summary.costNote")}</p>
      <Table aria-label={t("explain.summary.title")} aria-describedby={costNoteId} tabIndex={0}
        className="text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
        <TableHeader>
          <TableRow>
            <TableHead scope="col">{t("explain.summary.operation")}</TableHead>
            <TableHead scope="col">{t("explain.summary.relation")}</TableHead>
            <TableHead scope="col">{t("explain.summary.index")}</TableHead>
            <TableHead scope="col">{t("explain.estimatedRowsLabel")}</TableHead>
            <TableHead scope="col">{t("explain.summary.startupCost")}</TableHead>
            <TableHead scope="col">{t("explain.summary.totalCost")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {nodes.map((node) => (
            <TableRow key={node.id}>
              <TableCell>{node.label ?? t(`explain.operations.${node.operation}`)}</TableCell>
              <TableCell className="font-mono">{node.relation ?? missing}</TableCell>
              <TableCell className="font-mono">{node.index ?? missing}</TableCell>
              <TableCell className="tabular-nums">{node.estimatedRows ?? missing}</TableCell>
              <TableCell className="tabular-nums">{node.startupCost ?? missing}</TableCell>
              <TableCell className="tabular-nums">{node.totalCost ?? missing}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
