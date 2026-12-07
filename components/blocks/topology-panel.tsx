"use client";

import dynamic from "next/dynamic";

import { Skeleton } from "@/components/ui/skeleton";
import type { TopologyPanelProps } from "@/components/blocks/topology-panel-client";

const TopologyPanelDynamic = dynamic(
  () =>
    import("@/components/blocks/topology-panel-client").then(
      (mod) => mod.TopologyPanelClient,
    ),
  {
    ssr: false,
    loading: () => <Skeleton className="h-[500px] w-full rounded-lg" />,
  },
);

/** Lazy-loaded wrapper that code-splits `@xyflow/react` out of non-topology routes. */
export function TopologyPanel(props: TopologyPanelProps) {
  return <TopologyPanelDynamic {...props} />;
}

export type { TopologyPanelProps };
