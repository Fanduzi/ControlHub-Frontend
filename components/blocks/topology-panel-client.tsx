"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, usePathname, useSearchParams } from "@/lib/router";
import { useTranslations } from "use-intl";
import {
  useNodesState,
  useEdgesState,
  type NodeMouseHandler,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { useByoaCopilotStatus } from "@/components/byoa/byoa-copilot-provider";
import { BlastRadiusSheet } from "@/components/resources/blast-radius-sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useLatchedValue } from "@/hooks/use-latched-value";
import { buildTopologyContext } from "@/lib/agent-context";
import { mapTopologyToFlow, type TopologyNodeData } from "@/lib/topology-mapper";
import {
  getEnvironmentTopology,
  getResourceTopology,
  TopologyNotAvailableError,
} from "@/services/topology";
import { cn } from "@/lib/utils";
import { parsePositiveDecimalInteger } from "@/lib/list-page-search-params";
import type { TopologyParams, TopologyResponse } from "@/types/resource";

import { TopologyNodePopup } from "./topology/topology-node-popup";
import {
  TOPOLOGY_RELATION_TYPES,
  TopologyControls,
} from "./topology/topology-controls";
import { TopologyEnvironmentControls } from "./topology-panel/topology-environment-controls";
import { TopologyExpandedDialog } from "./topology-panel/topology-expanded-dialog";
import { TopologyStatusAndGraph } from "./topology-panel/topology-graph-canvas";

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
  const urlDepth =
    urlDepthCandidate && urlDepthCandidate <= (isEnvironmentTopology ? 4 : 2)
      ? urlDepthCandidate
      : defaultDepth;
  const urlDirection = parseTopologyDirectionParam(urlParams.get("topologyDirection"));
  const urlRelationType = urlParams.get("topologyRelationType");
  const parsedUrlRelationType = TOPOLOGY_RELATION_TYPES.includes(
    urlRelationType as (typeof TOPOLOGY_RELATION_TYPES)[number],
  )
    ? (urlRelationType as (typeof TOPOLOGY_RELATION_TYPES)[number])
    : undefined;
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
  const expanded =
    (urlSync ? urlExpanded || optimisticExpanded : localExpanded) && !byoaClosingExpanded;
  // Browser Back can restore `topologyExpanded=1` behind an open BYOA drawer; two focus
  // traps must never stack, so the dialog stays closed until the drawer closes.
  const dialogExpanded = expanded && !byoaOpen;
  const rootResourceId = urlRootResourceId;
  const topologyScope =
    environmentId !== undefined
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
  const [blastRadiusTarget, setBlastRadiusTarget] = useState<{
    id: number;
    label: string;
  } | null>(null);

  useEffect(() => {
    if (dialogExpanded) byoaHandoffRef.current = false;
  }, [dialogExpanded]);

  const updateUrlParams = useCallback(
    (updates: Record<string, string | null>) => {
      if (!urlSync) return;
      const params = new URLSearchParams(urlParams.toString());
      if (!("topologyExpanded" in updates)) {
        if (pendingExpandedRef.current === true) params.set("topologyExpanded", "1");
        else if (pendingExpandedRef.current === false) params.delete("topologyExpanded");
      }
      for (const [key, value] of Object.entries(updates)) {
        if (value) params.set(key, value);
        else params.delete(key);
      }
      const qs = params.toString();
      router.push(qs ? `${pathname}?${qs}` : pathname);
    },
    [urlSync, urlParams, router, pathname],
  );

  const setDepthValue = useCallback(
    (v: number) => {
      if (urlSync) updateUrlParams({ topologyDepth: String(v) });
      else setLocalDepth(v);
    },
    [urlSync, updateUrlParams],
  );

  const setDirectionValue = useCallback(
    (v: string) => {
      if (urlSync) updateUrlParams({ topologyDirection: v === "both" ? null : v });
      else setLocalDirection(v as TopologyParams["direction"]);
    },
    [urlSync, updateUrlParams],
  );

  const setRelationTypeValue = useCallback(
    (v: string) => {
      const value = v && v !== "all" ? v : null;
      if (urlSync) updateUrlParams({ topologyRelationType: value });
      else setLocalRelationType(value ?? undefined);
    },
    [urlSync, updateUrlParams],
  );

  const setExpandedValue = useCallback(
    (v: boolean) => {
      if (v) {
        setByoaClosingExpanded(false);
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
        const result =
          environmentId !== undefined
            ? await getEnvironmentTopology(
                environmentId,
                {
                  ...(rootResourceId ? { rootResourceId } : {}),
                  depth: d,
                },
                { signal: controller.signal },
              )
            : await getResourceTopology(
                resourceId!,
                {
                  depth: d as 1 | 2,
                  ...(dir && dir !== "both" ? { direction: dir } : {}),
                  ...(rel ? { relationType: rel } : {}),
                },
                { signal: controller.signal },
              );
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

  const flowData = useMemo(() => {
    if (!topology || isCandidateWorkspace) return null;
    return mapTopologyToFlow(topology);
  }, [isCandidateWorkspace, topology]);

  const [nodes, setNodes, onNodesChange] = useNodesState(flowData?.nodes ?? []);
  const [edges, setEdges, onEdgesChange] = useEdgesState(flowData?.edges ?? []);
  const layerBands = flowData?.layerBands ?? [];

  useEffect(() => {
    if (flowData) {
      setNodes(flowData.nodes);
      setEdges(flowData.edges);
    }
  }, [flowData, setNodes, setEdges]);

  const handleNodeClick: NodeMouseHandler = useCallback(
    (event, node) => {
      const nodeData = node.data as TopologyNodeData;
      if (isEnvironmentTopology && !nodeData.restricted) {
        setRootResourceId(Number(nodeData.id));
      }
      const targetEl = event.currentTarget as HTMLElement;
      nodePopupReturnFocusRef.current = targetEl;
      const rect = targetEl.getBoundingClientRect();
      setSelectedNodePopup({
        data: nodeData,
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

  const displayEdges = useMemo(
    () =>
      edges.map((edge) => {
        const semanticType = (edge.data as { semanticType?: string } | undefined)?.semanticType;
        const semanticLabel = getEdgeTypeLabel(semanticType);
        if (semanticLabel && isDatabase) {
          return { ...edge, label: semanticLabel };
        }
        return edge;
      }),
    [edges, getEdgeTypeLabel, isDatabase],
  );

  const renderControls = (inExpanded: boolean) =>
    isEnvironmentTopology ? (
      <TopologyEnvironmentControls
        workspaceCandidates={workspaceCandidates}
        rootResourceId={rootResourceId}
        depth={depth}
        inExpanded={inExpanded}
        hasEdges={hasEdges}
        canShowAgentContext={canShowTopologyAgentContext}
        isSnapshotReady={isTopologySnapshotReady}
        agentContextKey={loadedSnapshot?.loadKey}
        expandButtonRef={inExpanded ? undefined : expandButtonRef}
        onSelectRoot={setRootResourceId}
        onDepthChange={setDepthValue}
        onExpand={() => setExpandedValue(true)}
        onBeforeOpenByoa={closeForByoa}
        buildAgentContext={() => buildTopologyEnvelope()}
      />
    ) : (
      <TopologyControls
        depth={depth as 1 | 2}
        direction={direction ?? "both"}
        relationType={relationType}
        expanded={inExpanded}
        hasEdges={hasEdges}
        onDepthChange={setDepthValue}
        onDirectionChange={setDirectionValue}
        onRelationTypeChange={setRelationTypeValue}
        onExpandedChange={setExpandedValue}
        expandButtonRef={inExpanded ? undefined : expandButtonRef}
        onByoaBeforeOpen={closeForByoa}
        buildAgentContext={canShowTopologyAgentContext ? () => buildTopologyEnvelope() : undefined}
        agentContextKey={loadedSnapshot?.loadKey}
        agentContextDisabled={!isTopologySnapshotReady}
      />
    );

  const renderSurface = (inExpanded: boolean) => (
    <TopologyStatusAndGraph
      inExpanded={inExpanded}
      compact={compact}
      dialogExpanded={dialogExpanded}
      topology={topology}
      isInitialLoading={isInitialLoading}
      isRefetching={isRefetching}
      error={error}
      unavailable={unavailable}
      isCandidateWorkspace={isCandidateWorkspace}
      hasGraphContent={hasGraphContent}
      workspaceCandidates={workspaceCandidates}
      problemsExpanded={problemsExpanded}
      nodes={nodes}
      edges={displayEdges}
      layerBands={layerBands}
      isDatabase={isDatabase}
      getTypeLabel={getTypeLabel}
      onRetry={handleRetry}
      onSelectRoot={(id) => setRootResourceId(id)}
      onToggleProblems={() => setProblemsExpanded((prev) => !prev)}
      onHighlightNode={highlightNode}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onNodeClick={handleNodeClick}
    />
  );

  return (
    <div className={cn("space-y-3", className)}>
      <span ref={panelFocusFallbackRef} tabIndex={-1} className="sr-only">
        {t("topology.title")}
      </span>
      {!dialogExpanded && (
        <>
          {renderControls(false)}
          {renderSurface(false)}
        </>
      )}

      <TopologyExpandedDialog
        open={dialogExpanded}
        byoaClosingExpanded={byoaClosingExpanded}
        byoaOpen={byoaOpen}
        byoaHandoffRef={byoaHandoffRef}
        exitExpandedRef={exitExpandedRef}
        expandButtonRef={expandButtonRef}
        panelFocusFallbackRef={panelFocusFallbackRef}
        hasGraphSurface={hasGraphContent && !error && !unavailable && !isInitialLoading}
        controls={renderControls(true)}
        content={renderSurface(true)}
        onOpenChange={setExpandedValue}
      />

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
          onInspectBlastRadius={(id, label) => {
            if (dialogExpanded) setExpandedValue(false);
            setBlastRadiusTarget({ id, label });
          }}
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
      <BlastRadiusSheet
        open={blastRadiusTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setBlastRadiusTarget(null);
        }}
        resourceId={blastRadiusTarget?.id ?? null}
        resourceLabel={blastRadiusTarget?.label}
      />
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
