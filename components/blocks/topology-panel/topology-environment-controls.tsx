"use client";

import type { RefObject } from "react";
import { useTranslations } from "use-intl";

import { ByoaTriggerButton } from "@/components/byoa/byoa-trigger-button";
import { CopyAgentContextButton } from "@/components/motion/copy-agent-context-button";
import { Button } from "@/components/ui/button";
import type { AgentContextEnvelopeV1 } from "@/lib/agent-context";
import type { TopologyNode } from "@/types/resource";

export function TopologyEnvironmentControls({
  workspaceCandidates,
  rootResourceId,
  depth,
  inExpanded = false,
  hasEdges,
  canShowAgentContext,
  isSnapshotReady,
  agentContextKey,
  expandButtonRef,
  onSelectRoot,
  onDepthChange,
  onExpand,
  onBeforeOpenByoa,
  buildAgentContext,
}: {
  workspaceCandidates: readonly TopologyNode[];
  rootResourceId: number | undefined;
  depth: number;
  inExpanded?: boolean;
  hasEdges: boolean;
  canShowAgentContext: boolean;
  isSnapshotReady: boolean;
  agentContextKey?: string;
  expandButtonRef?: RefObject<HTMLButtonElement | null>;
  onSelectRoot: (resourceId: number | undefined) => void;
  onDepthChange: (depth: number) => void;
  onExpand: () => void;
  onBeforeOpenByoa: () => void;
  buildAgentContext: () => AgentContextEnvelopeV1;
}) {
  const t = useTranslations();

  return (
    <div className="flex flex-wrap items-center gap-3">
      {workspaceCandidates.length > 0 && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          {t("topology.rootLabel")}
          <select
            data-testid="topology-root-select"
            value={rootResourceId ?? ""}
            onChange={(event) =>
              onSelectRoot(event.target.value ? Number(event.target.value) : undefined)
            }
            className="h-8 rounded-md border border-input bg-background px-2 text-sm text-foreground"
          >
            <option value="">{t("topology.allRoots")}</option>
            {workspaceCandidates.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.displayName || candidate.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        {t("topology.depthLabel")}
        <select
          data-testid="topology-environment-depth-select"
          value={depth}
          onChange={(event) => onDepthChange(Number(event.target.value))}
          className="h-8 rounded-md border border-input bg-background px-2 text-sm text-foreground"
        >
          {[1, 2, 3, 4].map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </label>
      {canShowAgentContext && (
        <>
          <CopyAgentContextButton
            buildEnvelope={buildAgentContext}
            contextKey={agentContextKey}
            compact
            disabled={!isSnapshotReady}
            data-testid="topology-copy-agent-context"
          />
          <ByoaTriggerButton
            action="topology_qa"
            buildEnvelope={buildAgentContext}
            compact
            disabled={!isSnapshotReady}
            onBeforeOpen={onBeforeOpenByoa}
            data-testid={
              inExpanded ? "topology-expanded-byoa-trigger" : "topology-byoa-trigger"
            }
          />
        </>
      )}
      {!inExpanded && hasEdges && (
        <Button
          ref={expandButtonRef}
          variant="outline"
          size="sm"
          onClick={onExpand}
          data-testid="topology-expand-button"
        >
          {t("topology.expandButton")}
        </Button>
      )}
    </div>
  );
}
