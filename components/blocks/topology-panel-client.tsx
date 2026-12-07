"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Loader2 } from "lucide-react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ReactFlow,
  Background,
  Controls,
  useNodesState,
  useEdgesState,
  type NodeMouseHandler,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { ByoaTriggerButton } from "@/components/byoa/byoa-trigger-button";
import { useByoaCopilotStatus } from "@/components/byoa/byoa-copilot-provider";
import { CopyAgentContextButton } from "@/components/motion/copy-agent-context-button";
import { Button } from "@/components/ui/button";
import { DbTypeIcon } from "@/components/blocks/db-type-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { useLatchedValue } from "@/hooks/use-latched-value";
import { buildTopologyContext } from "@/lib/agent-context";
import { mapTopologyToFlow, type TopologyNodeData, type LayerBand } from "@/lib/topology-mapper";
import { getEnvironmentTopology, getResourceTopology, TopologyNotAvailableError } from "@/services/topology";
import { cn } from "@/lib/utils";
import { parsePositiveDecimalInteger } from "@/lib/list-page-search-params";
import type { TopologyParams, TopologyResponse } from "@/types/resource";

import { NODE_TYPES } from "./topology/topology-nodes";
import { TopologyNodePopup } from "./topology/topology-node-popup";
import { TopologyProblemsPanel } from "./topology/topology-problems-panel";
import {
  TOPOLOGY_RELATION_TYPES,
  TopologyControls,
} from "./topology/topology-controls";

export type TopologyPanelProps = {
  resourceId?: number;
  environmentId?: number;
  className?: string;
  compact?: boolean;
  urlSync?: boolean;
  initialTopology?: TopologyResponse | null;
  onBeforeOpenByoa?: () => void;
};

type TopologyLoadedSnapshot = {
  loadKey: string;
  rootResourceId: number;
  environmentId?: number;
  depth: number;
  direction?: TopologyParams["direction"];
  relationType?: string;
  routeScope: "resource" | "environment";
};

function parseTopologyDirectionParam(
  raw: string | null,
): NonNullable<TopologyParams["direction"]> {
  if (raw === "upstream" || raw === "downstream") return raw;
  return "both";
}

function TopologyPanelInner({
  resourceId,
  environmentId,
  className,
  compact = false,
  urlSync = false,
  initialTopology,
  onBeforeOpenByoa,
}: TopologyPanelProps) {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const urlParams = useSearchParams();
  const { open: byoaOpen, setOpen: setByoaOpen } = useByoaCopilotStatus();
  const isEnvironmentTopology = environmentId !== undefined;

  // --- State: URL-synced or local ---
  const defaultDepth = isEnvironmentTopology ? 2 : 1;
  const urlDepthCandidate = parsePositiveDecimalInteger(urlParams.get("topologyDepth") ?? undefined);
  const urlDepth = urlDepthCandidate && urlDepthCandidate <= (isEnvironmentTopology ? 4 : 2)
    ? urlDepthCandidate
    : defaultDepth;
  const urlDirection = parseTopologyDirectionParam(urlParams.get("topologyDirection"));
  const urlRelationType = urlParams.get("topologyRelationType");
  const parsedUrlRelationType = TOPOLOGY_RELATION_TYPES.includes(
    urlRelationType as (typeof TOPOLOGY_RELATION_TYPES)[number],
  ) ? urlRelationType as (typeof TOPOLOGY_RELATION_TYPES)[number] : undefined;
  const urlExpanded = urlParams.get("topologyExpanded") === "1";
  const urlRootResourceId = parsePositiveDecimalInteger(urlParams.get("rootId") ?? undefined);

  const [localDepth, setLocalDepth] = useState(defaultDepth);
  const [localDirection, setLocalDirection] = useState<TopologyParams["direction"]>("both");
  const [localRelationType, setLocalRelationType] = useState<string>();
  const [localExpanded, setLocalExpanded] = useState(false);
  const [byoaClosingExpanded, setByoaClosingExpanded] = useState(false);
  const [optimisticExpanded, setOptimisticExpanded] = useState(false);
  const pendingExpandedRef = useRef<boolean | null>(null);
  const prevUrlExpandedRef = useRef(urlExpanded);

  useEffect(() => {
    if (prevUrlExpandedRef.current !== urlExpanded) {
      prevUrlExpandedRef.current = urlExpanded;
      pendingExpandedRef.current = null;
    }
  }, [urlExpanded]);

  const depth = urlSync ? urlDepth : localDepth;
  const direction = urlSync ? urlDirection : localDirection;
  const relationType = urlSync ? parsedUrlRelationType : localRelationType;
  if (byoaClosingExpanded && urlSync && !urlExpanded) setByoaClosingExpanded(false);
  if (optimisticExpanded && urlSync && urlExpanded) setOptimisticExpanded(false);
  const expanded = (urlSync ? urlExpanded || optimisticExpanded : localExpanded) && !byoaClosingExpanded;
  // Browser Back can restore `topologyExpanded=1` behind an open BYOA drawer; two focus
  // traps must never stack, so the dialog stays closed until the drawer closes.
  const dialogExpanded = expanded && !byoaOpen;
  const rootResourceId = urlRootResourceId;
  const topologyScope = environmentId !== undefined
    ? `environment:${environmentId}`
    : `resource:${resourceId ?? ""}`;

  const [topology, setTopology] = useState<TopologyResponse | null>(initialTopology ?? null);
  const [loadedSnapshot, setLoadedSnapshot] = useState<TopologyLoadedSnapshot | null>(() =>
    initialTopology
      ? {
          loadKey: `${topologyScope}::${defaultDepth}:both:`,
          rootResourceId: initialTopology.rootResourceId,
          environmentId:
            environmentId ??
            initialTopology.nodes.find((node) => node.isRoot)?.environmentId ??
            initialTopology.nodes[0]?.environmentId,
          depth: defaultDepth,
          direction: isEnvironmentTopology ? undefined : "both",
          relationType: undefined,
          routeScope: isEnvironmentTopology ? "environment" : "resource",
        }
      : null,
  );
  const [loading, setLoading] = useState(!initialTopology);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  // Track params that current topology data was loaded with,
  // so we can skip re-fetching when params haven't changed.
  const loadedParamsRef = useRef<string | null>(
    initialTopology ? `${topologyScope}::${defaultDepth}:both:` : null,
  );
  const topologyRequestGeneration = useRef(0);
  const topologyRequestController = useRef<AbortController | null>(null);
  const topologyRequestInFlightRef = useRef(false);
  const panelFocusFallbackRef = useRef<HTMLSpanElement>(null);
  const expandButtonRef = useRef<HTMLButtonElement>(null);
  const exitExpandedRef = useRef<HTMLButtonElement>(null);
  const byoaHandoffRef = useRef(false);
  const nodePopupReturnFocusRef = useRef<HTMLElement | null>(null);
  const [selectedNodePopup, setSelectedNodePopup] = useState<{
    data: TopologyNodeData;
    position: { x: number; y: number };
    snapshotKey: string;
  } | null>(null);
  const activeNodePopup =
    selectedNodePopup &&
    loadedSnapshot &&
    selectedNodePopup.snapshotKey === loadedSnapshot.loadKey &&
    topology?.nodes.some((node) => node.id === selectedNodePopup.data.id)
      ? selectedNodePopup
      : null;
  const [latchedNodePopup, clearLatchedNodePopup] = useLatchedValue(
    activeNodePopup,
    Boolean(activeNodePopup),
  );
  const [problemsExpanded, setProblemsExpanded] = useState(true);

  useEffect(() => {
    if (dialogExpanded) byoaHandoffRef.current = false;
  }, [dialogExpanded]);

  // URL update helper
  const updateUrlParams = useCallback(
    (updates: Record<string, string | null>) => {
      if (!urlSync) return;
      const params = new URLSearchParams(urlParams.toString());
      // A pending expand/collapse push may not have committed to searchParams yet.
      if (!("topologyExpanded" in updates)) {
        if (pendingExpandedRef.current === true) params.set("topologyExpanded", "1");
        else if (pendingExpandedRef.current === false) params.delete("topologyExpanded");
      }
      for (const [key, value] of Object.entries(updates)) {
        if (value) {
          params.set(key, value);
        } else {
          params.delete(key);
        }
      }
      const qs = params.toString();
      router.push(qs ? `${pathname}?${qs}` : pathname);
    },
    [urlSync, urlParams, router, pathname],
  );

  const setDepthValue = useCallback(
    (v: number) => {
      if (urlSync) {
        updateUrlParams({ topologyDepth: String(v) });
      } else {
        setLocalDepth(v);
      }
    },
    [urlSync, updateUrlParams],
  );

  const setDirectionValue = useCallback(
    (v: string) => {
      if (urlSync) {
        updateUrlParams({ topologyDirection: v === "both" ? null : v });
      } else {
        setLocalDirection(v as TopologyParams["direction"]);
      }
    },
    [urlSync, updateUrlParams],
  );

  const setRelationTypeValue = useCallback(
    (v: string) => {
      const value = v && v !== "all" ? v : null;
      if (urlSync) {
        updateUrlParams({ topologyRelationType: value });
      } else {
        setLocalRelationType(value ?? undefined);
      }
    },
    [urlSync, updateUrlParams],
  );

  const setExpandedValue = useCallback(
    (v: boolean) => {
      if (v) {
        setByoaClosingExpanded(false);
        // Expanding is an explicit request for the fullscreen view; never queue it behind BYOA.
        if (byoaOpen) setByoaOpen(false);
      }
      setOptimisticExpanded(urlSync && v);
      if (urlSync) {
        pendingExpandedRef.current = v === urlExpanded ? null : v;
        updateUrlParams({ topologyExpanded: v ? "1" : null });
      } else {
        setLocalExpanded(v);
      }
    },
    [byoaOpen, urlSync, urlExpanded, updateUrlParams, setByoaOpen],
  );

  function closeForByoa() {
    onBeforeOpenByoa?.();
    if (!dialogExpanded) return;
    byoaHandoffRef.current = true;
    // Close synchronously before BYOA opens; URL-synced collapse would otherwise
    // leave this focus trap active across the Next.js navigation.
    setByoaClosingExpanded(true);
    setExpandedValue(false);
  }

  const setRootResourceId = useCallback(
    (value: number | undefined) => {
      updateUrlParams({ rootId: value ? String(value) : null });
    },
    [updateUrlParams],
  );

  const fetchTopology = useCallback(
    async (d: number, dir: TopologyParams["direction"], rel?: string) => {
      const generation = topologyRequestGeneration.current + 1;
      topologyRequestGeneration.current = generation;
      topologyRequestController.current?.abort();
      const controller = new AbortController();
      topologyRequestController.current = controller;
      topologyRequestInFlightRef.current = true;
      setLoading(true);
      setError(null);
      setUnavailable(false);

      try {
        const result = environmentId !== undefined
          ? await getEnvironmentTopology(environmentId, {
              ...(rootResourceId ? { rootResourceId } : {}),
              depth: d,
            }, { signal: controller.signal })
          : await getResourceTopology(resourceId!, {
              depth: d as 1 | 2,
              ...(dir && dir !== "both" ? { direction: dir } : {}),
              ...(rel ? { relationType: rel } : {}),
            }, { signal: controller.signal });
        if (controller.signal.aborted || generation !== topologyRequestGeneration.current) return;
        const resolvedLoadKey = `${topologyScope}:${rootResourceId ?? ""}:${d}:${dir ?? "both"}:${rel ?? ""}`;
        setTopology(result);
        setSelectedNodePopup(null);
        setLoadedSnapshot(
          result
            ? {
                loadKey: resolvedLoadKey,
                rootResourceId: isEnvironmentTopology
                  ? (rootResourceId ?? result.rootResourceId)
                  : result.rootResourceId,
                environmentId:
                  environmentId ??
                  result.nodes.find((node) => node.isRoot)?.environmentId ??
                  result.nodes[0]?.environmentId,
                depth: d,
                direction: isEnvironmentTopology ? undefined : dir,
                relationType: isEnvironmentTopology ? undefined : rel,
                routeScope: isEnvironmentTopology ? "environment" : "resource",
              }
            : null,
        );
        loadedParamsRef.current = resolvedLoadKey;
      } catch (err) {
        if (controller.signal.aborted || generation !== topologyRequestGeneration.current) return;
        setSelectedNodePopup(null);
        loadedParamsRef.current = null;
        if (err instanceof TopologyNotAvailableError) {
          setUnavailable(true);
          setTopology(null);
          setLoadedSnapshot(null);
        } else {
          setError(t(isEnvironmentTopology ? "topology.environmentErrorTitle" : "topology.errorTitle"));
          setTopology(null);
          setLoadedSnapshot(null);
        }
      } finally {
        if (generation === topologyRequestGeneration.current) {
          topologyRequestInFlightRef.current = false;
          if (!controller.signal.aborted) {
            setLoading(false);
          }
        }
      }
    },
    [environmentId, isEnvironmentTopology, resourceId, rootResourceId, t, topologyScope],
  );

  useEffect(() => {
    const loadKey = `${topologyScope}:${rootResourceId ?? ""}:${depth}:${direction ?? "both"}:${relationType ?? ""}`;
    if (loadedParamsRef.current === loadKey) {
      if (topologyRequestInFlightRef.current) {
        topologyRequestGeneration.current += 1;
        topologyRequestController.current?.abort();
        topologyRequestInFlightRef.current = false;
        setLoading(false);
      }
      return;
    }
    fetchTopology(depth, direction, relationType);
  }, [depth, direction, fetchTopology, relationType, rootResourceId, topologyScope]);

  useEffect(() => () => topologyRequestController.current?.abort(), []);

  const isCandidateWorkspace = isEnvironmentTopology && !rootResourceId;
  const workspaceCandidates = useMemo(() => {
    if (!topology) return [];
    if (topology.candidates && topology.candidates.length > 0) {
      return topology.candidates;
    }
    return topology.nodes;
  }, [topology]);

  // Candidates arrive in one response; page them locally so large
  // environments do not render a wall of flat rows.
  const CANDIDATE_PAGE_SIZE = 10;
  const [candidatePage, setCandidatePage] = useState(0);
  const candidatePageCount = Math.ceil(workspaceCandidates.length / CANDIDATE_PAGE_SIZE);
  const activeCandidatePage = Math.min(candidatePage, Math.max(0, candidatePageCount - 1));
  const visibleCandidates = workspaceCandidates.slice(
    activeCandidatePage * CANDIDATE_PAGE_SIZE,
    (activeCandidatePage + 1) * CANDIDATE_PAGE_SIZE,
  );

  const flowData = useMemo(() => {
    if (!topology || isCandidateWorkspace) return null;
    return mapTopologyToFlow(topology);
  }, [isCandidateWorkspace, topology]);

  const [nodes, setNodes, onNodesChange] = useNodesState(flowData?.nodes ?? []);
  const [edges, setEdges, onEdgesChange] = useEdgesState(flowData?.edges ?? []);
  const [layerBands, setLayerBands] = useState<LayerBand[]>([]);

  useEffect(() => {
    if (flowData) {
      setNodes(flowData.nodes);
      setEdges(flowData.edges);
      setLayerBands(flowData.layerBands);
    }
  }, [flowData, setNodes, setEdges]);

  // Node click opens anchored detail popup
  const handleNodeClick: NodeMouseHandler = useCallback(
    (event, node) => {
      if (isEnvironmentTopology) {
        setRootResourceId(Number((node.data as TopologyNodeData).id));
      }
      const targetEl = event.currentTarget as HTMLElement;
      nodePopupReturnFocusRef.current = targetEl;
      const rect = targetEl.getBoundingClientRect();
      setSelectedNodePopup({
        data: node.data as TopologyNodeData,
        position: { x: rect.right + 12, y: rect.top },
        snapshotKey: loadedSnapshot?.loadKey ?? "",
      });
    },
    [isEnvironmentTopology, loadedSnapshot, setRootResourceId],
  );

  const handleRetry = useCallback(() => {
    fetchTopology(depth, direction, relationType);
  }, [depth, direction, fetchTopology, relationType]);

  const hasEdges = !!topology && topology.edges.length > 0;
  const hasNodes = !!topology && topology.nodes.length > 0;
  const hasGraphContent = !isCandidateWorkspace && (hasNodes || hasEdges);
  const isInitialLoading = loading && topology === null;
  const isRefetching = loading && topology !== null;
  const isDatabase = topology?.isDatabaseTopology ?? false;
  const currentLoadKey = `${topologyScope}:${rootResourceId ?? ""}:${depth}:${direction ?? "both"}:${relationType ?? ""}`;
  const effectiveRootResourceId = isEnvironmentTopology
    ? (rootResourceId ?? (isCandidateWorkspace ? undefined : loadedSnapshot?.rootResourceId))
    : (loadedSnapshot?.rootResourceId ?? resourceId);

  const isTopologySnapshotReady = Boolean(
    !loading &&
    !error &&
    !unavailable &&
    !isCandidateWorkspace &&
    topology &&
    loadedSnapshot &&
    loadedSnapshot.rootResourceId > 0 &&
    loadedSnapshot.loadKey === currentLoadKey,
  );

  const buildTopologyEnvelope = useCallback(
    (focusedNodeId?: number) => {
      const snapshot = loadedSnapshot;
      const rootId = snapshot?.rootResourceId ?? 0;
      const problemCount = topology?.problems ? topology.problems.length : undefined;
      return buildTopologyContext({
        routeScope: snapshot?.routeScope ?? (isEnvironmentTopology ? "environment" : "resource"),
        rootResourceId: rootId,
        environmentId: snapshot?.environmentId,
        depth: snapshot?.depth ?? depth,
        direction: snapshot?.direction,
        relationType: snapshot?.relationType,
        focusedNodeId,
        truncated: topology?.truncated,
        problemCount,
      });
    },
    [depth, isEnvironmentTopology, loadedSnapshot, topology],
  );

  const canShowTopologyAgentContext = Boolean(
    effectiveRootResourceId && !isCandidateWorkspace && !unavailable,
  );

  const getTypeLabel = useCallback(
    (resourceType: string): string => {
      const key = `topology.types.${resourceType}`;
      return t.has(key) ? t(key) : resourceType.replace(/_/g, " ");
    },
    [t],
  );

  const getRoleLabel = useCallback(
    (role: string): string | null => {
      const key = `topology.roles.${role}`;
      return t.has(key) ? t(key) : null;
    },
    [t],
  );

  const getEdgeTypeLabel = useCallback(
    (semanticType: string | undefined): string | null => {
      if (!semanticType) return null;
      const key = `topology.edgeTypes.${semanticType}`;
      return t.has(key) ? t(key) : null;
    },
    [t],
  );

  const highlightNode = useCallback(
    (nodeId: number) => {
      const normalizedNodeId = String(nodeId);
      setNodes((nds) =>
        nds.map((n) => ({
          ...n,
          className: n.id === normalizedNodeId ? "ring-2 ring-primary/50" : undefined,
        })),
      );
    },
    [setNodes],
  );

  // Build edges with localized semantic labels
  const displayEdges = useMemo(
    () =>
      edges.map((edge) => {
        const semanticType = (
          edge.data as { semanticType?: string } | undefined
        )?.semanticType;
        const semanticLabel = getEdgeTypeLabel(semanticType);
        if (semanticLabel && isDatabase) {
          return { ...edge, label: semanticLabel };
        }
        return edge;
      }),
    [edges, getEdgeTypeLabel, isDatabase],
  );

  // Layer band labels
  const renderLayerBands = () => {
    if (!isDatabase || layerBands.length === 0) return null;
    return (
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
    );
  };

  // ReactFlow graph renderer
  const renderGraph = (graphClassName?: string) => (
    <div
      data-testid="topology-graph"
      aria-busy={isRefetching || undefined}
      className={cn(
        "relative flex flex-col overflow-hidden rounded-lg border border-border bg-card",
        dialogExpanded ? "h-full rounded-none border-0" : compact ? "h-64" : "h-[500px]",
        graphClassName,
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
          edges={displayEdges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={handleNodeClick}
          nodeTypes={NODE_TYPES}
          fitView
          fitViewOptions={{ padding: 0.3 }}
          proOptions={{ hideAttribution: true }}
          minZoom={0.3}
          maxZoom={2}
        >
          <Background gap={16} size={1} className="!bg-background" />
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
      {renderLayerBands()}
    </div>
  );

  const renderEnvironmentControls = (inExpanded = false) => (
    <div className="flex flex-wrap items-center gap-3">
      {workspaceCandidates.length > 0 && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          {t("topology.rootLabel")}
          <select
            data-testid="topology-root-select"
            value={rootResourceId ?? ""}
            onChange={(event) => setRootResourceId(event.target.value ? Number(event.target.value) : undefined)}
            className="h-8 rounded-md border border-input bg-background px-2 text-sm text-foreground"
          >
            <option value="">{t("topology.allRoots")}</option>
            {workspaceCandidates.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>{candidate.displayName || candidate.name}</option>
            ))}
          </select>
        </label>
      )}
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        {t("topology.depthLabel")}
        <select
          data-testid="topology-environment-depth-select"
          value={depth}
          onChange={(event) => setDepthValue(Number(event.target.value))}
          className="h-8 rounded-md border border-input bg-background px-2 text-sm text-foreground"
        >
          {[1, 2, 3, 4].map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      {canShowTopologyAgentContext && (
        <>
          <CopyAgentContextButton
            buildEnvelope={() => buildTopologyEnvelope()}
            contextKey={loadedSnapshot?.loadKey}
            compact
            disabled={!isTopologySnapshotReady}
            data-testid="topology-copy-agent-context"
          />
          <ByoaTriggerButton
            action="topology_qa"
            buildEnvelope={() => buildTopologyEnvelope()}
            compact
            disabled={!isTopologySnapshotReady}
            onBeforeOpen={closeForByoa}
            data-testid={inExpanded ? "topology-expanded-byoa-trigger" : "topology-byoa-trigger"}
          />
        </>
      )}
      {!inExpanded && hasEdges && (
        <Button ref={expandButtonRef} variant="outline" size="sm" onClick={() => setExpandedValue(true)} data-testid="topology-expand-button">
          {t("topology.expandButton")}
        </Button>
      )}
    </div>
  );

  const renderStatusAndGraph = (inExpanded: boolean) => (
    <>
      {!isInitialLoading && !error && topology?.truncated && (
        <p data-testid="topology-truncated" className="ch-arrival rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-subtle)] px-3 py-2 text-sm text-foreground">
          {t("topology.truncated")}
        </p>
      )}

      {isInitialLoading && (
        <div data-testid="topology-loading" className="space-y-3">
          <Skeleton className={cn("w-full rounded-lg", inExpanded ? "h-[500px]" : compact ? "h-64" : "h-[500px]")} />
        </div>
      )}

      {error && !isInitialLoading && (
        <div
          role="alert"
          data-testid="topology-error"
          className="ch-arrival flex flex-col items-center justify-center gap-3 rounded-lg border border-border bg-card py-12"
        >
          <p className="text-sm text-muted-foreground">{error}</p>
          <Button variant="outline" size="sm" onClick={handleRetry}>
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
        <div
          data-testid="topology-candidate-workspace"
          className={cn(
            "rounded-lg border border-dashed border-border bg-card px-4 py-6 transition-opacity duration-[var(--motion-micro)]",
            isRefetching && "opacity-65",
          )}
        >
          <p className="text-sm font-medium text-foreground">
            {t("topology.candidateTitle")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("topology.candidateDescription")}
          </p>
          {workspaceCandidates.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">{t("topology.candidateEmpty")}</p>
          ) : (
            <>
              <ul className="mt-4 space-y-1">
                {visibleCandidates.map((candidate) => {
                  const isDbCandidate =
                    candidate.resourceType === "database_instance" ||
                    candidate.resourceType === "database_cluster" ||
                    candidate.resourceType === "database_proxy";
                  return (
                    <li key={candidate.id}>
                      <button
                        type="button"
                        data-testid={`topology-candidate-${candidate.id}`}
                        onClick={() => setRootResourceId(candidate.id)}
                        className="ch-interactive flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted"
                      >
                        {isDbCandidate && (
                          <DbTypeIcon subtype={candidate.resourceSubtype} className="size-4 shrink-0" />
                        )}
                        <span className="truncate">{candidate.displayName || candidate.name}</span>
                        <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                          {getTypeLabel(candidate.resourceType)}
                          {candidate.resourceSubtype ? ` · ${candidate.resourceSubtype}` : ""}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {candidatePageCount > 1 && (
                <div className="mt-3 flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={activeCandidatePage === 0}
                    aria-label={t("pagination.previous")}
                    onClick={() => setCandidatePage(activeCandidatePage - 1)}
                  >
                    {t("pagination.previousShort")}
                  </Button>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {t("pagination.page", { page: `${activeCandidatePage + 1} / ${candidatePageCount}` })}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={activeCandidatePage >= candidatePageCount - 1}
                    aria-label={t("pagination.next")}
                    onClick={() => setCandidatePage(activeCandidatePage + 1)}
                  >
                    {t("pagination.nextShort")}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {!isInitialLoading && !error && !unavailable && topology && !isCandidateWorkspace && !hasGraphContent && (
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

      {!isInitialLoading && !error && !unavailable && topology && topology.problems && topology.problems.length > 0 && (
        <TopologyProblemsPanel
          problems={topology.problems}
          expanded={problemsExpanded}
          onToggle={() => setProblemsExpanded(!problemsExpanded)}
          onHighlightNode={highlightNode}
        />
      )}

      {!isInitialLoading && !error && !unavailable && hasGraphContent && (
        inExpanded ? <div className="min-h-0 flex-1">{renderGraph()}</div> : renderGraph()
      )}
    </>
  );

  return (
    <div className={cn("space-y-3", className)}>
      <span ref={panelFocusFallbackRef} tabIndex={-1} className="sr-only">
        {t("topology.title")}
      </span>
      {!dialogExpanded && (
        <>
          {isEnvironmentTopology ? renderEnvironmentControls() : <TopologyControls
              depth={depth as 1 | 2}
              direction={direction ?? "both"}
              relationType={relationType}
              expanded={false}
              hasEdges={!!hasEdges}
              onDepthChange={setDepthValue}
              onDirectionChange={setDirectionValue}
              onRelationTypeChange={setRelationTypeValue}
              onExpandedChange={setExpandedValue}
              expandButtonRef={expandButtonRef}
              onByoaBeforeOpen={closeForByoa}
              buildAgentContext={canShowTopologyAgentContext ? () => buildTopologyEnvelope() : undefined}
              agentContextKey={loadedSnapshot?.loadKey}
              agentContextDisabled={!isTopologySnapshotReady}
            />}
          {renderStatusAndGraph(false)}
        </>
      )}

      {/* Expanded fullscreen dialog (portaled with focus trap & return focus; stays mounted across refetch/error/empty) */}
      <DialogPrimitive.Root
        open={dialogExpanded}
        onOpenChange={(nextOpen) => setExpandedValue(nextOpen)}
      >
        {!byoaClosingExpanded && !byoaOpen && <DialogPrimitive.Portal>
          <DialogPrimitive.Backdrop className="ch-overlay-backdrop fixed inset-0 z-50 bg-background/80 backdrop-blur-xs" />
          <DialogPrimitive.Popup
            initialFocus={exitExpandedRef}
            finalFocus={() => byoaHandoffRef.current
              ? document.getElementById("byoa-drawer-close") ?? false
              : expandButtonRef.current ?? panelFocusFallbackRef.current}
            inert={!dialogExpanded || undefined}
            aria-label={t("topology.title")}
            data-testid="topology-expanded-overlay"
            className="ch-overlay-backdrop fixed inset-0 z-50 flex flex-col bg-background/95 outline-none backdrop-blur-xs"
          >
            <div className="flex flex-col gap-2 border-b border-border px-4 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <DialogPrimitive.Title className="truncate text-sm font-medium text-foreground">
                  {t("topology.title")}
                </DialogPrimitive.Title>
                <Button
                  ref={exitExpandedRef}
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={() => setExpandedValue(false)}
                  data-testid="topology-exit-expanded"
                >
                  {t("topology.collapseButton")}
                </Button>
              </div>
              <div className="min-w-0">
                {isEnvironmentTopology ? renderEnvironmentControls(true) : <TopologyControls
                    depth={depth as 1 | 2}
                    direction={direction ?? "both"}
                    relationType={relationType}
                    expanded={true}
                    hasEdges={!!hasEdges}
                    onDepthChange={setDepthValue}
                    onDirectionChange={setDirectionValue}
                    onRelationTypeChange={setRelationTypeValue}
                    onExpandedChange={setExpandedValue}
                    onByoaBeforeOpen={closeForByoa}
                    buildAgentContext={canShowTopologyAgentContext ? () => buildTopologyEnvelope() : undefined}
                    agentContextKey={loadedSnapshot?.loadKey}
                    agentContextDisabled={!isTopologySnapshotReady}
                  />}
              </div>
            </div>
            <div className={cn("flex min-h-0 flex-1 flex-col gap-2", hasGraphContent && !error && !unavailable && !isInitialLoading ? "px-4 pt-2" : "overflow-y-auto p-4")}>
              {renderStatusAndGraph(true)}
            </div>
          </DialogPrimitive.Popup>
        </DialogPrimitive.Portal>}
      </DialogPrimitive.Root>

      {/* Node detail popup (portaled modal with focus trap & return focus) */}
      {latchedNodePopup && (
        <TopologyNodePopup
          open={Boolean(activeNodePopup)}
          data={latchedNodePopup.data}
          position={latchedNodePopup.position}
          returnFocusRef={nodePopupReturnFocusRef}
          onClose={() => setSelectedNodePopup(null)}
          onByoaTriggered={closeForByoa}
          onCloseComplete={clearLatchedNodePopup}
          onNavigate={(path) => router.push(path)}
          getRoleLabel={getRoleLabel}
          getTypeLabel={getTypeLabel}
          buildAgentContext={
            canShowTopologyAgentContext
              ? () => buildTopologyEnvelope(latchedNodePopup.data.id)
              : undefined
          }
          agentContextKey={`${latchedNodePopup.snapshotKey}:node:${latchedNodePopup.data.id}`}
          agentContextDisabled={!isTopologySnapshotReady || !activeNodePopup}
        />
      )}
    </div>
  );
}

/** TopologyPanelClient renders a resource topology graph with optional URL-synced controls. */
export function TopologyPanelClient(props: TopologyPanelProps) {
  return (
    <Suspense
      fallback={
        <Skeleton
          className={cn("w-full rounded-lg", props.compact ? "h-64" : "h-[500px]")}
        />
      }
    >
      <TopologyPanelInner {...props} />
    </Suspense>
  );
}
