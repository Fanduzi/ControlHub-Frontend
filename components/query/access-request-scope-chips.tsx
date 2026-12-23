"use client";

import { useTranslations } from "use-intl";

import { cn } from "@/lib/utils";
import { getAccessRequestScopeSegments } from "@/types/query-access-request";

export type AccessRequestScopeChipsProps = {
  readonly databaseName?: string;
  readonly schemaName?: string;
  readonly objectName?: string;
  readonly columnName?: string;
  readonly tone?: "neutral" | "amber";
  readonly testId?: string;
  readonly className?: string;
};

/**
 * Renders database/schema/table/column scope identifiers as visually delimited
 * chips preserving exact verbatim whitespace and punctuation so ambiguous
 * identifiers such as `"a.b"."c"` vs `"a"."b.c"` or `" phone "` remain clear
 * to requesters and reviewers.
 */
export function AccessRequestScopeChips({
  databaseName,
  schemaName,
  objectName,
  columnName,
  tone = "neutral",
  testId,
  className,
}: AccessRequestScopeChipsProps) {
  const t = useTranslations("queryApprovals");
  const segments = getAccessRequestScopeSegments({
    databaseName,
    schemaName,
    objectName,
    columnName,
  });

  if (segments.length === 0) {
    return (
      <span
        data-testid={testId}
        className={cn(
          "inline-flex items-center rounded border px-1.5 py-0.5 text-[11px]",
          tone === "amber"
            ? "border-amber-500/35 bg-amber-500/10 text-amber-900 dark:text-amber-200"
            : "border-border bg-muted/40 text-muted-foreground",
          className,
        )}
      >
        {t("fields.allDatabases")}
      </span>
    );
  }

  return (
    <span
      data-testid={testId}
      className={cn("inline-flex flex-wrap items-center gap-1", className)}
    >
      {segments.map((segment) => (
        <span
          key={segment.kind}
          data-scope-segment={segment.kind}
          className={cn(
            "inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-[11px]",
            tone === "amber"
              ? "border-amber-500/35 bg-amber-500/10 text-amber-900 dark:text-amber-200"
              : "border-border bg-muted/40 text-muted-foreground",
          )}
        >
          <span className="shrink-0 text-[10px] font-medium opacity-75">
            {t(`scopeSegments.${segment.kind}`)}
          </span>
          <code className="whitespace-pre break-all font-mono text-foreground">
            {segment.value}
          </code>
        </span>
      ))}
    </span>
  );
}
