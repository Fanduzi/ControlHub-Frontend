import { lazy, Suspense } from "react";
import { useTranslations } from "use-intl";

import { Skeleton } from "@/components/ui/skeleton";
import type { SqlCodeEditorProps } from "@/components/query/sql-code-editor-client";

function SqlCodeEditorLoading() {
  const t = useTranslations("queryWorkbench.editor");
  return (
    <div
      role="status"
      aria-live="polite"
      className="min-h-[220px] space-y-2.5 bg-muted/15 p-3 font-mono text-xs text-muted-foreground"
    >
      <span className="sr-only">{t("loadingEditor")}</span>
      <Skeleton className="h-4 w-2/5 rounded-sm" />
      <Skeleton className="h-4 w-3/4 rounded-sm" />
      <Skeleton className="h-4 w-1/2 rounded-sm" />
      <Skeleton className="h-4 w-2/3 rounded-sm" />
    </div>
  );
}

const SqlCodeEditorClientLazy = lazy(() =>
  import("@/components/query/sql-code-editor-client").then((mod) => ({
    default: mod.SqlCodeEditorClient,
  })),
);

export function SqlCodeEditor(props: SqlCodeEditorProps) {
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <Suspense fallback={<SqlCodeEditorLoading />}>
        <SqlCodeEditorClientLazy {...props} />
      </Suspense>
    </div>
  );
}

export type { SqlCodeEditorProps };
