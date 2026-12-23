"use client";

import { useEffect } from "react";
import { useTranslations } from "use-intl";
import { Loader2 } from "lucide-react";
import {
  Background,
  Controls,
  ReactFlow,
  useReactFlow,
  type Edge,
  type Node,
  type NodeMouseHandler,
  type OnEdgesChange,
  type OnNodesChange,
} from "@xyflow/react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { GroupBoxData, LayerBand, TopologyNodeData } from "@/lib/topology-mapper";
import { cn } from "@/lib/utils";
import type { TopologyNode, TopologyResponse } from "@/types/resource";
import { NODE_TYPES } from "../topology/topology-nodes";
import { TopologyProblemsPanel } from "../topology/topology-problems-panel";
import { TopologyCandidateWorkspace } from "./topology-candidate-workspace";

type TopologyFlowNode = Node<TopologyNodeData | GroupBoxData>;

function TopologyAutoFit({ nodeSignature }: { nodeSignature: string }) {
  const { fitView } = useReactFlow();
  useEffect(() => {
    if (!nodeSignature) return;
    const frame = window.requestAnimationFrame(() => {
      void fitView({ padding: 0.25, duration: 150 });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [fitView, nodeSignature]);
  return null;
}

export function TopologyGraphCanvas({
  nodes,
  edges,
  layerBands,
  isDatabase,
  isRefetching,
  dialogExpanded,
  compact,
  onNodesChange,
  onEdgesChange,
  onNodeClick,
}: {
  nodes: TopologyFlowNode[];
  edges: Edge[];
  layerBands: readonly LayerBand[];
  isDatabase: boolean;
  isRefetching: boolean;
  dialogExpanded: boolean;
  compact: boolean;
  onNodesChange: OnNodesChange<TopologyFlowNode>;
  onEdgesChange: OnEdgesChange;
  onNodeClick: NodeMouseHandler;
}) {
  const t = useTranslations();
  const nodeSignature = nodes.map((n) => n.id).join(",");

  return (
    <div
      data-testid="topology-graph"
      aria-busy={isRefetching || undefined}
      className={cn(
        "relative flex flex-col overflow-hidden rounded-lg border border-border bg-card",
        dialogExpanded ? "h-full rounded-none border-0" : compact ? "h-64" : "h-[500px]",
      )}
    >
      <div
        className={cn(
          "relative min-h-0 flex-1 transition-opacity duration-[var(--motion-micro)] ease-[var(--ease-tactile)]",
          isRefetching && "opacity-65",
        )}
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={onNodeClick}
          nodeTypes={NODE_TYPES}
          fitView
          fitViewOptions={{ padding: 0.3 }}
          proOptions={{ hideAttribution: true }}
          minZoom={0.3}
          maxZoom={2}
        >
          <Background gap={16} size={1} className="!bg-background" />
          <TopologyAutoFit nodeSignature={nodeSignature} />
          <Controls
            showInteractive={false}
            className="!border-border !bg-card !shadow-sm [&>button]:!border-border [&>button]:!bg-card [&>button]:!fill-foreground [&>button]:!transition-colors [&>button:hover]:!bg-accent"
          />
        </ReactFlow>
        {isRefetching && (
          <div
            role="status"
            aria-live="polite"
            className="ch-arrival pointer-events-none absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 rounded-full border border-border bg-background/85 px-2.5 py-1 text-xs text-muted-foreground shadow-xs backdrop-blur-xs"
          >
            <Loader2 className="size-3 animate-spin" aria-hidden="true" />
            <span>{t("topology.updating")}</span>
          </div>
        )}
      </div>
      {isDatabase && layerBands.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t border-border px-3 py-2">
          {layerBands.map((band) => {
            const label = t.has(band.labelKey) ? t(band.labelKey) : band.layerKey;
            return (
              <span
                key={band.layerKey}
                className="rounded bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground"
              >
                {label}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function TopologyStatusAndGraph({
  inExpanded,
  compact,
  dialogExpanded,
  topology,
  isInitialLoading,
  isRefetching,
  error,
  unavailable,
  isCandidateWorkspace,
  hasGraphContent,
  workspaceCandidates,
  problemsExpanded,
  nodes,
  edges,
  layerBands,
  isDatabase,
  getTypeLabel,
  onRetry,
  onSelectRoot,
  onToggleProblems,
  onHighlightNode,
  onNodesChange,
  onEdgesChange,
  onNodeClick,
}: {
  inExpanded: boolean;
  compact: boolean;
  dialogExpanded: boolean;
  topology: TopologyResponse | null;
  isInitialLoading: boolean;
  isRefetching: boolean;
  error: string | null;
  unavailable: boolean;
  isCandidateWorkspace: boolean;
  hasGraphContent: boolean;
  workspaceCandidates: readonly TopologyNode[];
  problemsExpanded: boolean;
  nodes: TopologyFlowNode[];
  edges: Edge[];
  layerBands: readonly LayerBand[];
  isDatabase: boolean;
  getTypeLabel: (resourceType: string) => string;
  onRetry: () => void;
  onSelectRoot: (resourceId: number) => void;
  onToggleProblems: () => void;
  onHighlightNode: (nodeId: number) => void;
  onNodesChange: OnNodesChange<TopologyFlowNode>;
  onEdgesChange: OnEdgesChange;
  onNodeClick: NodeMouseHandler;
}) {
  const t = useTranslations();
  const graph = (
    <TopologyGraphCanvas
      nodes={nodes}
      edges={edges}
      layerBands={layerBands}
      isDatabase={isDatabase}
      isRefetching={isRefetching}
      dialogExpanded={dialogExpanded}
      compact={compact}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onNodeClick={onNodeClick}
    />
  );

  return (
    <>
      {!isInitialLoading && !error && topology?.truncated && (
        <p
          data-testid="topology-truncated"
          className="ch-arrival rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-subtle)] px-3 py-2 text-sm text-foreground"
        >
          {t("topology.truncated")}
        </p>
      )}

      {isInitialLoading && (
        <div data-testid="topology-loading" className="space-y-3">
          <Skeleton
            className={cn(
              "w-full rounded-lg",
              inExpanded ? "h-[500px]" : compact ? "h-64" : "h-[500px]",
            )}
          />
        </div>
      )}

      {error && !isInitialLoading && (
        <div
          role="alert"
          data-testid="topology-error"
          className="ch-arrival flex flex-col items-center justify-center gap-3 rounded-lg border border-border bg-card py-12"
        >
          <p className="text-sm text-muted-foreground">{error}</p>
          <Button variant="outline" size="sm" onClick={onRetry}>
            {t("common.actions.tryAgain")}
          </Button>
        </div>
      )}

      {unavailable && !isInitialLoading && (
        <div
          data-testid="topology-unavailable"
          className="ch-arrival flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-card py-12"
        >
          <p className="text-sm font-medium text-muted-foreground">
            {t("topology.unavailableTitle")}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("topology.unavailableDescription")}
          </p>
        </div>
      )}

      {!isInitialLoading && !error && !unavailable && topology && isCandidateWorkspace && (
        <TopologyCandidateWorkspace
          candidates={workspaceCandidates}
          isRefetching={isRefetching}
          getTypeLabel={getTypeLabel}
          onSelectRoot={onSelectRoot}
        />
      )}

      {!isInitialLoading &&
        !error &&
        !unavailable &&
        topology &&
        !isCandidateWorkspace &&
        !hasGraphContent && (
          <div
            data-testid="topology-empty"
            className="ch-arrival flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-card py-12"
          >
            <p className="text-sm font-medium text-muted-foreground">
              {t("topology.emptyTitle")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("topology.emptyDescription")}
            </p>
          </div>
        )}

      {!isInitialLoading &&
        !error &&
        !unavailable &&
        topology &&
        topology.problems &&
        topology.problems.length > 0 && (
          <TopologyProblemsPanel
            problems={topology.problems}
            expanded={problemsExpanded}
            onToggle={onToggleProblems}
            onHighlightNode={onHighlightNode}
          />
        )}

      {!isInitialLoading && !error && !unavailable && hasGraphContent && (
        inExpanded ? <div className="min-h-0 flex-1">{graph}</div> : graph
      )}
    </>
  );
}
