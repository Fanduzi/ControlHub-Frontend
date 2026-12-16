"use client";

import { useMemo, useState } from "react";
import {
  AlertOctagon,
  CheckCircle2,
  ChevronRight,
  Database,
  Layers,
  TriangleAlert,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { ExplainNode, ExplainResponse } from "@/types/query-execution";

type TreeNode = {
  node: ExplainNode;
  children: TreeNode[];
};

function buildExplainTree(nodes: readonly ExplainNode[]): TreeNode[] {
  const map = new Map<string, TreeNode>();
  const parentById = new Map<string, string | null>();
  const roots: TreeNode[] = [];
  for (const node of nodes) {
    if (!map.has(node.id)) {
      map.set(node.id, { node, children: [] });
      parentById.set(node.id, node.parentId ?? null);
    }
  }
  const createsCycle = (childId: string, candidateParentId: string): boolean => {
    let cursor: string | null | undefined = candidateParentId;
    const seen = new Set<string>([childId]);
    while (cursor != null) {
      if (seen.has(cursor)) return true;
      seen.add(cursor);
      cursor = parentById.get(cursor) ?? null;
    }
    return false;
  };
  for (const entry of map.values()) {
    const parentId = entry.node.parentId;
    if (
      parentId != null &&
      map.has(parentId) &&
      !createsCycle(entry.node.id, parentId)
    ) {
      map.get(parentId)!.children.push(entry);
    } else {
      parentById.set(entry.node.id, null);
      roots.push(entry);
    }
  }
  return roots;
}

type NodeSeverity = "critical" | "warning" | "good" | "neutral";

function classifyNodeSeverity(node: ExplainNode): NodeSeverity {
  if (
    node.access === "full_scan" ||
    (node.estimatedRows != null && node.estimatedRows >= 100_000)
  ) {
    return "critical";
  }
  if (
    node.operation === "sort" ||
    node.operation === "unknown" ||
    node.usesIndex === false
  ) {
    return "warning";
  }
  if (
    node.usesIndex === true ||
    node.operation === "index_access" ||
    node.access === "unique_row" ||
    node.access === "index" ||
    node.access === "range"
  ) {
    return "good";
  }
  return "neutral";
}

function severityCardClass(severity: NodeSeverity, selected: boolean): string {
  const ring = selected ? "ring-2 ring-primary ring-offset-1 ring-offset-background" : "";
  switch (severity) {
    case "critical":
      return cn(
        "border-rose-500/45 bg-rose-500/5 hover:border-rose-500/70",
        ring,
      );
    case "warning":
      return cn(
        "border-amber-500/45 bg-amber-500/5 hover:border-amber-500/70",
        ring,
      );
    case "good":
      return cn(
        "border-emerald-500/40 bg-emerald-500/5 hover:border-emerald-500/65",
        ring,
      );
    default:
      return cn(
        "border-border bg-background/80 hover:border-primary/40",
        ring,
      );
  }
}

function heatBarClass(severity: NodeSeverity): string {
  switch (severity) {
    case "critical":
      return "bg-rose-500";
    case "warning":
      return "bg-amber-500";
    case "good":
      return "bg-emerald-500";
    default:
      return "bg-primary";
  }
}

function VisualTreeBranch({
  item,
  depth,
  maxWeight,
  metricMode,
  selectedId,
  collapsed,
  onSelect,
  onToggleCollapse,
  t,
}: {
  item: TreeNode;
  depth: number;
  maxWeight: number;
  metricMode: "cost" | "rows";
  selectedId: string | null;
  collapsed: ReadonlySet<string>;
  onSelect: (id: string) => void;
  onToggleCollapse: (id: string) => void;
  t: (key: string, values?: Record<string, string | number>) => string;
}) {
  const { node, children } = item;
  const severity = classifyNodeSeverity(node);
  const selected = selectedId === node.id;
  const isCollapsed = collapsed.has(node.id);
  const weight =
    metricMode === "cost"
      ? (node.totalCost ?? 0)
      : (node.estimatedRows ?? 0);
  const weightPct =
    maxWeight > 0 && weight > 0
      ? Math.min(100, Math.max(4, Math.round((weight / maxWeight) * 100)))
      : 0;
  const title = node.label ?? t(`explain.operations.${node.operation}`);

  return (
    <li className="relative" data-testid={`explain-tree-node-${node.id}`}>
      <div className="flex items-start gap-1.5">
        {children.length > 0 ? (
          <button
            type="button"
            onClick={() => onToggleCollapse(node.id)}
            aria-expanded={!isCollapsed}
            aria-label={t("explain.toggleBranch", {
              id: node.id,
              operation: title,
            })}
            className="mt-2 flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ChevronRight
              className={cn(
                "size-3.5 transition-transform",
                !isCollapsed && "rotate-90",
              )}
              aria-hidden
            />
          </button>
        ) : (
          <span className="mt-3.5 h-px w-4 shrink-0 bg-border" aria-hidden />
        )}

        <button
          type="button"
          onClick={() => onSelect(node.id)}
          aria-pressed={selected}
          data-node-severity={severity}
          className={cn(
            "min-w-0 flex-1 rounded-lg border px-3 py-2 text-left transition-colors",
            severityCardClass(severity, selected),
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {severity === "critical" ? (
                <AlertOctagon
                  className="size-3.5 shrink-0 text-rose-600 dark:text-rose-400"
                  aria-hidden
                />
              ) : severity === "warning" ? (
                <TriangleAlert
                  className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                  aria-hidden
                />
              ) : severity === "good" ? (
                <CheckCircle2
                  className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden
                />
              ) : (
                <Layers
                  className="size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden
                />
              )}
              <span className="text-xs font-semibold text-foreground">
                {title}
              </span>
              {node.relation ? (
                <Badge
                  variant="outline"
                  className="gap-1 font-mono text-[11px] font-normal"
                >
                  <Database className="size-2.5" aria-hidden />
                  {node.relation}
                </Badge>
              ) : null}
              {node.index ? (
                <Badge
                  variant="secondary"
                  className="font-mono text-[11px] font-normal"
                >
                  {node.index}
                </Badge>
              ) : null}
              {node.access !== "unknown" ? (
                <Badge
                  variant="outline"
                  className={cn(
                    "text-[10px]",
                    node.access === "full_scan" &&
                      "border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300",
                  )}
                >
                  {t(`explain.access.${node.access}`)}
                </Badge>
              ) : null}
            </div>

            <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-muted-foreground">
              {node.totalCost != null ? (
                <span>cost {node.totalCost.toFixed(1)}</span>
              ) : null}
              {node.estimatedRows != null ? (
                <span>
                  {t("explain.estimatedRowsLabel")}:{" "}
                  {node.estimatedRows.toLocaleString()}
                </span>
              ) : null}
            </div>
          </div>

          {weightPct > 0 ? (
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted/80">
                <div
                  className={cn(
                    "h-full rounded-full transition-all",
                    heatBarClass(severity),
                  )}
                  style={{ width: `${weightPct}%` }}
                />
              </div>
              <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                {weightPct}%
              </span>
            </div>
          ) : null}
        </button>
      </div>

      {children.length > 0 && !isCollapsed ? (
        <ul className="mt-2 ml-4 space-y-2 border-l-2 border-border/70 pl-3">
          {children.map((child) => (
            <VisualTreeBranch
              key={child.node.id}
              item={child}
              depth={depth + 1}
              maxWeight={maxWeight}
              metricMode={metricMode}
              selectedId={selectedId}
              collapsed={collapsed}
              onSelect={onSelect}
              onToggleCollapse={onToggleCollapse}
              t={t}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function ExplainVisualTree({
  response,
}: {
  response: ExplainResponse;
}) {
  const t = useTranslations("queryWorkbench");
  const roots = useMemo(
    () => buildExplainTree(response.nodes),
    [response.nodes],
  );
  const [selectionState, setSelectionState] = useState<{
    plan: ExplainResponse;
    nodeId: string | null;
    collapsed: Set<string>;
  }>(() => ({
    plan: response,
    nodeId: response.nodes[0]?.id ?? null,
    collapsed: new Set<string>(),
  }));

  const selectedId =
    selectionState.plan === response
      ? selectionState.nodeId
      : (response.nodes[0]?.id ?? null);
  const collapsed =
    selectionState.plan === response
      ? selectionState.collapsed
      : new Set<string>();

  const { maxWeight, metricMode } = useMemo(() => {
    let maxCost = 0;
    let maxRows = 0;
    for (const n of response.nodes) {
      if (n.totalCost != null && n.totalCost > maxCost) {
        maxCost = n.totalCost;
      }
      if (n.estimatedRows != null && n.estimatedRows > maxRows) {
        maxRows = n.estimatedRows;
      }
    }
    if (maxCost > 0) {
      return { maxWeight: maxCost, metricMode: "cost" as const };
    }
    return { maxWeight: maxRows, metricMode: "rows" as const };
  }, [response.nodes]);

  const selectedNode =
    response.nodes.find((n) => n.id === selectedId) ??
    response.nodes[0] ??
    null;

  const handleSelect = (id: string) => {
    setSelectionState({
      plan: response,
      nodeId: id,
      collapsed,
    });
  };

  const handleToggleCollapse = (id: string) => {
    const next = new Set(collapsed);
    if (!next.delete(id)) next.add(id);
    setSelectionState({
      plan: response,
      nodeId: selectedId,
      collapsed: next,
    });
  };

  return (
    <div className="space-y-3" data-testid="explain-visual-tree">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          {metricMode === "cost"
            ? t("explain.tree.heatByCost")
            : t("explain.tree.heatByRows")}
        </span>
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-rose-500" aria-hidden />
            {t("explain.tree.legendCritical")}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-amber-500" aria-hidden />
            {t("explain.tree.legendWarning")}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-2 rounded-full bg-emerald-500" aria-hidden />
            {t("explain.tree.legendIndexed")}
          </span>
        </div>
      </div>

      <ul className="space-y-2">
        {roots.map((root) => (
          <VisualTreeBranch
            key={root.node.id}
            item={root}
            depth={0}
            maxWeight={maxWeight}
            metricMode={metricMode}
            selectedId={selectedId}
            collapsed={collapsed}
            onSelect={handleSelect}
            onToggleCollapse={handleToggleCollapse}
            t={t}
          />
        ))}
      </ul>

      {selectedNode ? (
        <div
          data-testid="explain-tree-inspector"
          className="rounded-lg border border-border bg-background/80 p-3 text-xs"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-foreground">
              {t("explain.tree.inspectorTitle")}:{" "}
              {selectedNode.label ??
                t(`explain.operations.${selectedNode.operation}`)}
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              #{selectedNode.id}
            </span>
          </div>
          <dl className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <div>
              <dt className="text-muted-foreground">
                {t("explain.summary.operation")}
              </dt>
              <dd className="font-mono text-foreground">
                {t(`explain.operations.${selectedNode.operation}`)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                {t("explain.summary.relation")}
              </dt>
              <dd className="font-mono text-foreground">
                {selectedNode.relation ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                {t("explain.summary.index")}
              </dt>
              <dd className="font-mono text-foreground">
                {selectedNode.index ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                {t("explain.tree.accessLabel")}
              </dt>
              <dd className="font-mono text-foreground">
                {selectedNode.operation !== "table_access" &&
                selectedNode.operation !== "index_access" &&
                selectedNode.access === "unknown"
                  ? "—"
                  : t(`explain.access.${selectedNode.access}`)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                {t("explain.estimatedRowsLabel")}
              </dt>
              <dd className="font-mono tabular-nums text-foreground">
                {selectedNode.estimatedRows != null
                  ? selectedNode.estimatedRows.toLocaleString()
                  : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                {t("explain.summary.totalCost")}
              </dt>
              <dd className="font-mono tabular-nums text-foreground">
                {selectedNode.totalCost != null
                  ? `${(selectedNode.startupCost ?? selectedNode.totalCost).toFixed(2)}..${selectedNode.totalCost.toFixed(2)}`
                  : "—"}
              </dd>
            </div>
          </dl>
        </div>
      ) : null}
    </div>
  );
}
