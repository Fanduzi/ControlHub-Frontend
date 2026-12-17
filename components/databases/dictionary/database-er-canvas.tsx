"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTheme } from "next-themes";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type OnNodesChange,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { KeyRound, Link2, Star, Table2 } from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type {
  DatabaseERColumn,
  DatabaseEREdge,
  DatabaseERGraphResponse,
  DatabaseERNode,
} from "@/types/data-dictionary";

const MAX_VISIBLE_COLUMNS = 8;

type ERDatabaseNodeData = {
  node: DatabaseERNode;
  isFavorite: boolean;
  isFocused: boolean;
  isHighlighted: boolean;
  favoritePending: boolean;
  onToggleFavorite?: (table: string) => void;
  onSelectTable?: (node: DatabaseERNode) => void;
};

type ERDatabaseNodeType = Node<ERDatabaseNodeData, "erDatabaseTable">;

function prioritizeColumns(
  columns: readonly DatabaseERColumn[],
): DatabaseERColumn[] {
  return [...columns].sort((a, b) => {
    const scoreA = (a.isPrimaryKey ? 2 : 0) + (a.isForeignKey ? 1 : 0);
    const scoreB = (b.isPrimaryKey ? 2 : 0) + (b.isForeignKey ? 1 : 0);
    if (scoreA !== scoreB) return scoreB - scoreA;
    return 0;
  });
}

function ERDatabaseTableNode({ data }: NodeProps<ERDatabaseNodeType>) {
  const t = useTranslations("dataDictionary");
  const orderedCols = useMemo(
    () => prioritizeColumns(data.node.columns),
    [data.node.columns],
  );
  const visibleCols = orderedCols.slice(0, MAX_VISIBLE_COLUMNS);
  const hiddenCount = Math.max(0, orderedCols.length - visibleCols.length);
  const previewText =
    data.node.businessNote?.trim() || data.node.comment?.trim() || "";
  const tags = data.node.tags ?? [];

  return (
    <div
      data-testid={`er-table-node-${data.node.table}`}
      data-focused={data.isFocused ? "true" : "false"}
      data-highlighted={data.isHighlighted ? "true" : "false"}
      className={cn(
        "w-72 rounded-xl border bg-card text-card-foreground shadow-sm transition-colors",
        data.isFocused
          ? "border-primary ring-2 ring-primary/35"
          : data.isHighlighted
            ? "border-primary ring-2 ring-primary/20"
            : "border-border hover:border-primary/60",
      )}
      onClick={() => data.onSelectTable?.(data.node)}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!size-2.5 !border-background !bg-primary"
      />
      <div
        className={cn(
          "flex items-center justify-between gap-2 rounded-t-xl border-b px-3 py-2",
          data.isHighlighted ? "bg-primary/10" : "bg-muted/40",
        )}
      >
        <button
          type="button"
          data-testid={`er-table-select-${data.node.table}`}
          aria-label={t("er.selectTableAriaLabel", { table: data.node.table })}
          aria-pressed={data.isFocused}
          onClick={(event) => {
            event.stopPropagation();
            data.onSelectTable?.(data.node);
          }}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <Table2 className="size-3.5 shrink-0 text-primary" aria-hidden />
          <span className="truncate font-mono text-xs font-semibold text-foreground">
            {data.node.table}
          </span>
        </button>
        {data.onToggleFavorite ? (
          <button
            type="button"
            disabled={data.favoritePending}
            data-testid={`er-node-star-${data.node.table}`}
            aria-label={
              data.isFavorite ? t("favorites.unstar") : t("favorites.star")
            }
            aria-pressed={data.isFavorite}
            onClick={(event) => {
              event.stopPropagation();
              data.onToggleFavorite?.(data.node.table);
            }}
            className={cn(
              "inline-flex size-6 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-background/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
              data.isFavorite
                ? "text-amber-500"
                : "text-muted-foreground hover:text-amber-500",
            )}
          >
            <Star
              className={cn("size-3.5", data.isFavorite && "fill-current")}
              aria-hidden
            />
          </button>
        ) : null}
      </div>

      {(previewText || tags.length > 0) && (
        <div className="space-y-1.5 border-b border-border/60 px-3 py-2">
          {previewText ? (
            <p className="line-clamp-2 text-[11px] leading-snug text-muted-foreground">
              {previewText}
            </p>
          ) : null}
          {tags.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {tags.slice(0, 3).map((tag) => (
                <Badge
                  key={tag}
                  variant="secondary"
                  className="h-4 px-1.5 text-[10px] font-normal"
                >
                  {tag}
                </Badge>
              ))}
            </div>
          ) : null}
        </div>
      )}

      <div className="px-3 py-2">
        {visibleCols.length > 0 ? (
          <ul className="space-y-1">
            {visibleCols.map((col) => (
              <li
                key={col.name}
                className="flex items-center justify-between gap-2 font-mono text-[11px]"
                title={col.businessNote || col.comment || col.dataType}
              >
                <span className="flex min-w-0 items-center gap-1.5 truncate text-foreground">
                  {col.isPrimaryKey ? (
                    <KeyRound
                      className="size-3 shrink-0 text-amber-600 dark:text-amber-400"
                      aria-hidden
                    />
                  ) : col.isForeignKey ? (
                    <Link2
                      className="size-3 shrink-0 text-violet-600 dark:text-violet-400"
                      aria-hidden
                    />
                  ) : (
                    <span
                      className="inline-block size-1.5 shrink-0 rounded-full bg-muted-foreground/40"
                      aria-hidden
                    />
                  )}
                  <span className="truncate">{col.name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  {col.isPrimaryKey ? (
                    <span className="rounded bg-amber-500/15 px-1 text-[9px] font-semibold text-amber-700 dark:text-amber-300">
                      PK
                    </span>
                  ) : null}
                  {col.isForeignKey ? (
                    <span className="rounded bg-violet-500/15 px-1 text-[9px] font-semibold text-violet-700 dark:text-violet-300">
                      FK
                    </span>
                  ) : null}
                  <span className="max-w-24 truncate text-[10px] text-muted-foreground">
                    {col.dataType}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[11px] text-muted-foreground">—</p>
        )}
        {hiddenCount > 0 ? (
          <p className="mt-1.5 border-t border-border/50 pt-1 text-[10px] text-muted-foreground">
            {t("er.nodeMoreColumns", { count: hiddenCount })}
          </p>
        ) : null}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!size-2.5 !border-background !bg-primary"
      />
    </div>
  );
}

const NODE_TYPES = { erDatabaseTable: ERDatabaseTableNode };

export type DatabaseERCanvasProps = {
  readonly graph: DatabaseERGraphResponse;
  readonly visibleEdges: readonly DatabaseEREdge[];
  readonly selectedEdgeId: string | null;
  readonly focusedTables?: readonly string[];
  readonly highlightedTable?: string | null;
  readonly isTableFavorite: (table: string) => boolean;
  readonly isFavoritePending: (table: string) => boolean;
  readonly onToggleFavorite?: (table: string) => void;
  readonly onSelectEdge?: (edge: DatabaseEREdge) => void;
  readonly onSelectNode?: (node: DatabaseERNode) => void;
};

function estimateCardHeight(node: DatabaseERNode): number {
  const colRows = Math.min(node.columns.length, MAX_VISIBLE_COLUMNS);
  const hasSummary =
    Boolean(node.businessNote?.trim() || node.comment?.trim()) ||
    (node.tags?.length ?? 0) > 0;
  const hasFooter = node.columns.length > MAX_VISIBLE_COLUMNS;
  return (
    64 +
    (hasSummary ? 44 : 0) +
    Math.max(1, colRows) * 20 +
    (hasFooter ? 24 : 0)
  );
}

export default function DatabaseERCanvas({
  graph,
  visibleEdges,
  selectedEdgeId,
  focusedTables = [],
  highlightedTable,
  isTableFavorite,
  isFavoritePending,
  onToggleFavorite,
  onSelectEdge,
  onSelectNode,
}: DatabaseERCanvasProps) {
  const t = useTranslations("dataDictionary");
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  const graphLayoutKey = useMemo(
    () =>
      `${graph.targetId}:${graph.database}:${graph.schema}:${graph.nodes.map((n) => n.table).join(",")}`,
    [graph.targetId, graph.database, graph.schema, graph.nodes],
  );

  const [positionOverrides, setPositionOverrides] = useState<
    Record<string, { x: number; y: number }>
  >({});

  useEffect(() => {
    setPositionOverrides({});
  }, [graphLayoutKey]);

  const handleNodesChange: OnNodesChange<ERDatabaseNodeType> = useCallback(
    (changes) => {
      setPositionOverrides((prev) => {
        let next: Record<string, { x: number; y: number }> | null = null;
        for (const change of changes) {
          if (change.type === "position" && change.position) {
            if (!next) next = { ...prev };
            next[change.id] = change.position;
          }
        }
        return next ?? prev;
      });
    },
    [],
  );

  const edgeById = useMemo(() => {
    const map = new Map<string, DatabaseEREdge>();
    for (const edge of visibleEdges) {
      map.set(edge.id, edge);
    }
    return map;
  }, [visibleEdges]);

  const focusedTableSet = useMemo(() => new Set(focusedTables), [focusedTables]);

  const ariaLabelConfig = useMemo(
    () => ({
      "controls.ariaLabel": t("er.controlsAriaLabel"),
      "controls.zoomIn.ariaLabel": t("er.zoomIn"),
      "controls.zoomOut.ariaLabel": t("er.zoomOut"),
      "controls.fitView.ariaLabel": t("er.fitView"),
    }),
    [t],
  );

  const { nodes, edges } = useMemo(() => {
    const degree = new Map<string, number>();
    for (const edge of visibleEdges) {
      degree.set(edge.sourceTable, (degree.get(edge.sourceTable) ?? 0) + 1);
      degree.set(edge.targetTable, (degree.get(edge.targetTable) ?? 0) + 1);
    }

    const sortedNodes = [...graph.nodes].sort((a, b) => {
      const degDiff = (degree.get(b.table) ?? 0) - (degree.get(a.table) ?? 0);
      if (degDiff !== 0) return degDiff;
      return a.table.localeCompare(b.table);
    });

    const nodeSet = new Set(sortedNodes.map((item) => item.table));
    const colCount =
      sortedNodes.length <= 2
        ? Math.max(1, sortedNodes.length)
        : sortedNodes.length <= 6
          ? 3
          : 4;
    const colGap = 350;
    const rowPadding = 56;

    const rowMaxHeights: number[] = [];
    sortedNodes.forEach((node, idx) => {
      const row = Math.floor(idx / colCount);
      const height = estimateCardHeight(node);
      rowMaxHeights[row] = Math.max(rowMaxHeights[row] ?? 0, height);
    });

    const rowTopY: number[] = [];
    let currentY = 30;
    for (let r = 0; r < rowMaxHeights.length; r += 1) {
      rowTopY[r] = currentY;
      currentY += (rowMaxHeights[r] ?? 220) + rowPadding;
    }

    const selectedEdge = selectedEdgeId ? edgeById.get(selectedEdgeId) : undefined;

    const flowNodes: ERDatabaseNodeType[] = sortedNodes.map((node, idx) => {
      const col = idx % colCount;
      const row = Math.floor(idx / colCount);
      const isFocused = focusedTableSet.has(node.table);
      const isHighlighted =
        isFocused ||
        highlightedTable === node.table ||
        selectedEdge?.sourceTable === node.table ||
        selectedEdge?.targetTable === node.table;
      const basePos = {
        x: 30 + col * colGap,
        y: rowTopY[row] ?? 30,
      };
      return {
        id: node.table,
        type: "erDatabaseTable",
        position: positionOverrides[node.table] ?? basePos,
        data: {
          node,
          isFavorite: isTableFavorite(node.table),
          isFocused,
          isHighlighted,
          favoritePending: isFavoritePending(node.table),
          onToggleFavorite,
          onSelectTable: onSelectNode,
        },
      };
    });

    const hasFocusedTables = focusedTables.length > 0;
    const singleFocused = focusedTables.length === 1 ? focusedTables[0] : null;
    const pairA = focusedTables.length === 2 ? focusedTables[0] : null;
    const pairB = focusedTables.length === 2 ? focusedTables[1] : null;

    const flowEdges: Edge[] = visibleEdges
      .filter((e) => nodeSet.has(e.sourceTable) && nodeSet.has(e.targetTable))
      .map((e) => {
        const isInferred = e.relationType === "inferred";
        const isSelected = selectedEdgeId === e.id;
        const isIncident =
          singleFocused !== null &&
          (e.sourceTable === singleFocused || e.targetTable === singleFocused);
        const isPairEdge =
          pairA !== null &&
          pairB !== null &&
          ((e.sourceTable === pairA && e.targetTable === pairB) ||
            (e.sourceTable === pairB && e.targetTable === pairA));
        const isEmphasized = isSelected || isIncident || isPairEdge;
        const isDimmed = hasFocusedTables && !isEmphasized;

        const baseColor = isInferred
          ? "var(--chart-3, #d97706)"
          : "var(--chart-1, #2563eb)";
        const strokeColor = isSelected
          ? isInferred
            ? "#b45309"
            : "var(--primary, #1d4ed8)"
          : baseColor;
        const strokeWidth = isSelected ? 3 : isIncident || isPairEdge ? 2.25 : 1.75;

        return {
          id: e.id,
          source: e.sourceTable,
          target: e.targetTable,
          type: "smoothstep",
          animated: false,
          ariaLabel: t("er.edgeAriaLabel", {
            source: `${e.sourceTable}.${e.sourceColumn}`,
            target: `${e.targetTable}.${e.targetColumn}`,
            kind: isInferred ? t("er.relationInferred") : t("er.relationFk"),
          }),
          label: `${e.sourceColumn} → ${e.targetColumn}`,
          labelShowBg: true,
          labelBgPadding: [6, 3] as [number, number],
          labelBgBorderRadius: 4,
          labelBgStyle: {
            fill: isDark
              ? "oklch(0.24 0.012 257.42)"
              : "oklch(0.99 0.002 247.86)",
            stroke: isEmphasized
              ? strokeColor
              : isDark
                ? "oklch(1 0 0 / 18%)"
                : "oklch(0.86 0.008 255.34)",
            strokeWidth: isSelected ? 1.75 : isEmphasized ? 1.25 : 1,
            opacity: isDimmed ? 0.45 : 1,
          },
          labelStyle: {
            fontSize: 10,
            fontFamily: "ui-monospace, monospace",
            fill: isDark
              ? "oklch(0.93 0.004 247.86)"
              : "oklch(0.25 0.017 262.17)",
            fontWeight: isEmphasized ? 600 : 500,
            opacity: isDimmed ? 0.55 : 1,
          },
          style: {
            stroke: strokeColor,
            strokeWidth,
            opacity: isDimmed ? 0.35 : 1,
            ...(isInferred ? { strokeDasharray: "6 4" } : {}),
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: strokeColor,
            width: 14,
            height: 14,
          },
        };
      });

    return { nodes: flowNodes, edges: flowEdges };
  }, [
    graph.nodes,
    visibleEdges,
    selectedEdgeId,
    focusedTables,
    focusedTableSet,
    highlightedTable,
    positionOverrides,
    edgeById,
    isDark,
    isTableFavorite,
    isFavoritePending,
    onToggleFavorite,
    onSelectNode,
    t,
  ]);

  return (
    <div
      data-testid="database-er-canvas"
      className="h-[520px] w-full overflow-hidden rounded-xl border border-border bg-muted/10"
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        onNodesChange={handleNodesChange}
        colorMode={isDark ? "dark" : "light"}
        ariaLabelConfig={ariaLabelConfig}
        fitView
        fitViewOptions={{ padding: 0.16 }}
        nodesDraggable
        nodesFocusable={false}
        edgesFocusable={false}
        nodesConnectable={false}
        onEdgeClick={(_event, flowEdge) => {
          const matched = edgeById.get(flowEdge.id);
          if (matched && onSelectEdge) {
            onSelectEdge(matched);
          }
        }}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={18} size={1} />
        <Controls
          showInteractive={false}
          aria-label={t("er.controlsAriaLabel")}
        />
      </ReactFlow>
    </div>
  );
}
