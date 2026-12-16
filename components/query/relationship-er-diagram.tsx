"use client";

import { useMemo } from "react";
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
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { KeyRound, Table2 } from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type {
  RelationshipMapNode,
  RelationshipMapResponse,
} from "@/types/query-schema";

type ERNodeData = {
  table: RelationshipMapNode;
  isRoot: boolean;
  keyColumns: Array<{ name: string; kind: "fk" | "ref" }>;
  onSelect?: (node: RelationshipMapNode) => void;
};

type ERNodeType = Node<ERNodeData, "erTable">;

function ERTableNode({ data }: NodeProps<ERNodeType>) {
  const t = useTranslations("queryWorkbench");
  const qualPrefix = data.table.schema
    ? `${data.table.database}.${data.table.schema}`
    : data.table.database;

  return (
    <div
      data-testid={`er-node-${data.table.name}`}
      className={cn(
        "w-60 rounded-lg border bg-card text-card-foreground shadow-sm transition-colors",
        data.isRoot
          ? "border-primary ring-2 ring-primary/25"
          : "cursor-pointer border-border hover:border-primary/60",
      )}
      onClick={() => {
        if (!data.isRoot && data.onSelect) {
          data.onSelect(data.table);
        }
      }}
      role={data.isRoot ? undefined : "button"}
      tabIndex={data.isRoot ? undefined : 0}
      onKeyDown={(e) => {
        if (
          !data.isRoot &&
          data.onSelect &&
          (e.key === "Enter" || e.key === " ")
        ) {
          e.preventDefault();
          data.onSelect(data.table);
        }
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!size-2 !bg-primary"
      />
      <div
        className={cn(
          "flex items-center justify-between gap-1.5 rounded-t-lg border-b px-2.5 py-1.5",
          data.isRoot ? "bg-primary/10" : "bg-muted/40",
        )}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <Table2 className="size-3.5 shrink-0 text-primary" aria-hidden />
          <span className="truncate font-mono text-xs font-semibold text-foreground">
            {data.table.name}
          </span>
        </div>
        {data.isRoot ? (
          <Badge variant="default" className="h-4 px-1.5 text-[10px]">
            {t("schema.erRootBadge")}
          </Badge>
        ) : (
          <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
            {t("schema.erInspectHint")}
          </Badge>
        )}
      </div>
      <div className="px-2.5 py-1.5 text-[11px] text-muted-foreground">
        <div className="truncate font-mono text-[10px]">{qualPrefix}</div>
        {data.keyColumns.length > 0 ? (
          <ul className="mt-1.5 space-y-1 border-t border-border/60 pt-1.5">
            {data.keyColumns.slice(0, 6).map((col) => (
              <li
                key={`${col.kind}:${col.name}`}
                className="flex items-center justify-between gap-1 font-mono text-[11px] text-foreground"
              >
                <span className="flex min-w-0 items-center gap-1 truncate">
                  <KeyRound
                    className={cn(
                      "size-3 shrink-0",
                      col.kind === "fk"
                        ? "text-violet-600 dark:text-violet-400"
                        : "text-blue-600 dark:text-blue-400",
                    )}
                    aria-hidden
                  />
                  <span className="truncate">{col.name}</span>
                </span>
                <span className="shrink-0 rounded bg-muted px-1 text-[9px] uppercase text-muted-foreground">
                  {col.kind === "fk" ? "FK" : "PK/REF"}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="!size-2 !bg-primary"
      />
    </div>
  );
}

const NODE_TYPES = { erTable: ERTableNode };

export type RelationshipERDiagramProps = {
  readonly response: RelationshipMapResponse;
  readonly onSelectTable?: (node: RelationshipMapNode) => void;
};

export default function RelationshipERDiagram({
  response,
  onSelectTable,
}: RelationshipERDiagramProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  const { nodes, edges } = useMemo(() => {
    const byId = new Map<string, RelationshipMapNode>();
    byId.set(response.root.id, response.root);
    for (const n of response.nodes) {
      byId.set(n.id, n);
    }

    const inboundIds = new Set<string>();
    const outboundIds = new Set<string>();
    const colsByNode = new Map<
      string,
      Map<string, { name: string; kind: "fk" | "ref" }>
    >();

    const recordCol = (nodeId: string, name: string, kind: "fk" | "ref") => {
      let bag = colsByNode.get(nodeId);
      if (!bag) {
        bag = new Map();
        colsByNode.set(nodeId, bag);
      }
      const key = `${kind}:${name}`;
      if (!bag.has(key)) {
        bag.set(key, { name, kind });
      }
    };

    for (const edge of response.edges) {
      if (edge.direction === "inbound") {
        if (edge.sourceId !== response.root.id) inboundIds.add(edge.sourceId);
        edge.columns.forEach((c) => recordCol(edge.sourceId, c, "fk"));
        edge.referencedColumns.forEach((c) => recordCol(edge.targetId, c, "ref"));
      } else {
        if (edge.targetId !== response.root.id) outboundIds.add(edge.targetId);
        edge.columns.forEach((c) => recordCol(edge.sourceId, c, "fk"));
        edge.referencedColumns.forEach((c) => recordCol(edge.targetId, c, "ref"));
      }
    }

    const leftNodes = [...inboundIds].filter((id) => byId.has(id));
    const rightNodes = [...outboundIds].filter(
      (id) => byId.has(id) && !inboundIds.has(id),
    );
    const maxRows = Math.max(1, leftNodes.length, rightNodes.length);
    const rowGap = 175;
    const centerY = ((maxRows - 1) * rowGap) / 2;

    const flowNodes: ERNodeType[] = [
      {
        id: response.root.id,
        type: "erTable",
        position: { x: 430, y: Math.max(20, centerY + 20) },
        data: {
          table: response.root,
          isRoot: true,
          keyColumns: [...(colsByNode.get(response.root.id)?.values() ?? [])],
        },
      },
    ];

    leftNodes.forEach((id, idx) => {
      const table = byId.get(id)!;
      flowNodes.push({
        id,
        type: "erTable",
        position: { x: 20, y: 20 + idx * rowGap },
        data: {
          table,
          isRoot: false,
          keyColumns: [...(colsByNode.get(id)?.values() ?? [])],
          onSelect: onSelectTable,
        },
      });
    });

    rightNodes.forEach((id, idx) => {
      const table = byId.get(id)!;
      flowNodes.push({
        id,
        type: "erTable",
        position: { x: 840, y: 20 + idx * rowGap },
        data: {
          table,
          isRoot: false,
          keyColumns: [...(colsByNode.get(id)?.values() ?? [])],
          onSelect: onSelectTable,
        },
      });
    });

    const flowEdges: Edge[] = response.edges
      .filter((e) => byId.has(e.sourceId) && byId.has(e.targetId))
      .map((e) => {
        const label = e.columns
          .map((col, idx) => `${col} → ${e.referencedColumns[idx] ?? ""}`)
          .join(", ");
        const isInbound = e.direction === "inbound";
        return {
          id: e.id,
          source: e.sourceId,
          target: e.targetId,
          type: "smoothstep",
          label,
          labelShowBg: true,
          labelBgPadding: [6, 3] as [number, number],
          labelBgBorderRadius: 4,
          labelBgStyle: {
            fill: isDark ? "oklch(0.24 0.012 257.42)" : "oklch(0.99 0.002 247.86)",
            stroke: isDark ? "oklch(1 0 0 / 18%)" : "oklch(0.86 0.008 255.34)",
            strokeWidth: 1,
          },
          labelStyle: {
            fontSize: 10,
            fontFamily: "ui-monospace, monospace",
            fill: isDark ? "oklch(0.93 0.004 247.86)" : "oklch(0.25 0.017 262.17)",
            fontWeight: 500,
          },
          style: {
            stroke: isInbound ? "var(--chart-1, #2563eb)" : "var(--chart-2, #7c3aed)",
            strokeWidth: 1.5,
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            width: 14,
            height: 14,
          },
        };
      });

    return { nodes: flowNodes, edges: flowEdges };
  }, [response, onSelectTable, isDark]);

  return (
    <div
      data-testid="relationship-er-diagram"
      className="h-[400px] w-full overflow-hidden rounded-lg border border-border bg-muted/10"
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        colorMode={isDark ? "dark" : "light"}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        nodesDraggable
        nodesConnectable={false}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={16} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
