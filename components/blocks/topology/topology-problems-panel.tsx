"use client";

import { useTranslations } from "next-intl";
import { AlertTriangle, ChevronDown } from "lucide-react";

import { CollapsibleMotion } from "@/components/motion/collapsible-motion";
import { cn } from "@/lib/utils";
import type { TopologyProblemSummary } from "@/types/resource";

type TopologyProblemsPanelProps = {
  problems: TopologyProblemSummary[];
  expanded: boolean;
  onToggle: () => void;
  onHighlightNode: (nodeId: number) => void;
};

export function TopologyProblemsPanel({
  problems,
  expanded,
  onToggle,
  onHighlightNode,
}: TopologyProblemsPanelProps) {
  const t = useTranslations();

  return (
    <div className="rounded-lg border border-border bg-card">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs transition-colors duration-[var(--motion-tactile)] ease-[var(--ease-tactile)] hover:bg-muted/40"
        data-testid="topology-problems-toggle"
      >
        <span className="flex items-center gap-2 font-medium text-foreground">
          <AlertTriangle className="size-3.5 text-amber-500" />
          <span className="tabular-nums">
            {t("topology.problemsTitle")} ({problems.length})
          </span>
        </span>
        <ChevronDown
          className={cn(
            "size-3.5 text-muted-foreground transition-[rotate] duration-[var(--motion-micro)] ease-[var(--ease-in-out-spatial)] motion-reduce:transition-none",
            expanded && "rotate-180",
          )}
        />
      </button>
      <CollapsibleMotion open={expanded}>
        <div className="space-y-1 border-t border-border px-3 py-2">
          {problems.map((p: TopologyProblemSummary) => (
            <button
              key={p.resourceId}
              type="button"
              className="flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1 text-left text-xs transition-colors duration-[var(--motion-tactile)] ease-[var(--ease-tactile)] hover:bg-muted/50"
              onClick={() => onHighlightNode(p.resourceId)}
              data-testid={`topology-problem-${p.resourceId}`}
            >
              <span
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  p.severity === "critical" ? "bg-red-500" : "bg-amber-500",
                )}
                aria-label={
                  p.severity === "critical"
                    ? t("topology.severityCritical")
                    : t("topology.severityWarning")
                }
                role="img"
              />
              <span className="font-medium text-foreground">{p.resourceName}</span>
              <span className="truncate text-muted-foreground">
                {p.problems
                  .map((pr) => {
                    const key = `topology.problemCodes.${pr.code}`;
                    return t.has(key) ? t(key) : t("topology.problemUnknown");
                  })
                  .join(", ")}
              </span>
            </button>
          ))}
        </div>
      </CollapsibleMotion>
    </div>
  );
}
