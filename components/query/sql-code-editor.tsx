"use client";

import dynamic from "next/dynamic";

import { Skeleton } from "@/components/ui/skeleton";
import type { SqlCodeEditorProps } from "@/components/query/sql-code-editor-client";

const SqlCodeEditorClient = dynamic(
  () =>
    import("@/components/query/sql-code-editor-client").then(
      (mod) => mod.SqlCodeEditorClient,
    ),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        aria-live="polite"
        className="min-h-[220px] space-y-2.5 bg-muted/15 p-3 font-mono text-xs text-muted-foreground"
      >
        <span className="sr-only">Loading SQL editor…</span>
        <Skeleton className="h-4 w-2/5 rounded-sm" />
        <Skeleton className="h-4 w-3/4 rounded-sm" />
        <Skeleton className="h-4 w-1/2 rounded-sm" />
        <Skeleton className="h-4 w-2/3 rounded-sm" />
      </div>
    ),
  },
);

export function SqlCodeEditor(props: SqlCodeEditorProps) {
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <SqlCodeEditorClient {...props} />
    </div>
  );
}

export type { SqlCodeEditorProps };
