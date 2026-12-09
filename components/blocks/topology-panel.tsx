import { lazy, Suspense } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import type { TopologyPanelProps } from "@/components/blocks/topology-panel-client";

const TopologyPanelLazy = lazy(() =>
  import("@/components/blocks/topology-panel-client").then((mod) => ({
    default: mod.TopologyPanelClient,
  })),
);

/** Lazy-loaded wrapper that code-splits `@xyflow/react` out of non-topology routes. */
export function TopologyPanel(props: TopologyPanelProps) {
  return (
    <Suspense fallback={<Skeleton className="h-[500px] w-full rounded-lg" />}>
      <TopologyPanelLazy {...props} />
    </Suspense>
  );
}

export type { TopologyPanelProps };
