"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { Check, ChevronDown, ChevronRight, Code, Copy } from "lucide-react";

import { Button } from "@/components/ui/button";
import { copyToClipboard } from "@/lib/clipboard";
import { splitCellViewerMatches } from "@/lib/query-result-cell-json";
import {
  getJsonTreeNodeCopyText,
  isJsonTreeContainer,
  JSON_TREE_SIBLING_PAGE_SIZE,
  type JsonTreeNode,
  type JsonTreeParseResult,
  type JsonTreeSearchResult,
} from "@/lib/query-result-json-tree";
import { cn } from "@/lib/utils";

function HighlightedText({ text, query }: { text: string; query: string }) {
  if (query.length === 0 || text.length === 0) {
    return <>{text}</>;
  }
  const { segments, matchCount } = splitCellViewerMatches(text, query);
  if (matchCount === 0) {
    return <>{text}</>;
  }
  return (
    <>
      {segments.map((segment, index) =>
        segment.match ? (
          <mark
            key={index}
            className="rounded-xs bg-amber-300/60 text-inherit dark:bg-amber-400/35"
          >
            {segment.text}
          </mark>
        ) : (
          segment.text
        ),
      )}
    </>
  );
}

type CopiedAction = {
  readonly path: string;
  readonly kind: "path" | "value";
};

export function QueryResultJsonTree({
  tree,
  searchQuery,
  searchResult,
  copyAllowed = true,
  onCopyFeedback,
  expandSignal,
  hideControls = false,
  truncatedPaths,
  truncatedLabel,
}: {
  tree: JsonTreeParseResult;
  searchQuery: string;
  searchResult: JsonTreeSearchResult;
  copyAllowed?: boolean;
  onCopyFeedback?: (ok: boolean) => void;
  expandSignal?: { readonly mode: "expand" | "collapse"; readonly seq: number } | null;
  hideControls?: boolean;
  truncatedPaths?: ReadonlySet<string>;
  truncatedLabel?: string;
}) {
  const t = useTranslations("queryWorkbench.result");
  const [expandedPaths, setExpandedPaths] = useState<ReadonlySet<string>>(() => {
    if (expandSignal?.mode === "expand") {
      return new Set(tree.allContainerPaths);
    }
    if (expandSignal?.mode === "collapse") {
      return new Set();
    }
    return new Set(tree.defaultExpandedPaths);
  });
  const [searchCollapsedPaths, setSearchCollapsedPaths] = useState<ReadonlySet<string>>(() => {
    if (
      expandSignal?.mode === "collapse" &&
      searchQuery.length > 0 &&
      searchResult.autoExpandPaths.size > 0
    ) {
      return new Set(searchResult.autoExpandPaths);
    }
    return new Set();
  });
  const [prevSearchQuery, setPrevSearchQuery] = useState(searchQuery);
  if (prevSearchQuery !== searchQuery) {
    setPrevSearchQuery(searchQuery);
    if (searchCollapsedPaths.size > 0) {
      setSearchCollapsedPaths(new Set());
    }
  }

  const [prevExpandSeq, setPrevExpandSeq] = useState(expandSignal?.seq ?? 0);
  if (expandSignal && expandSignal.seq !== prevExpandSeq) {
    setPrevExpandSeq(expandSignal.seq);
    if (expandSignal.mode === "expand") {
      setSearchCollapsedPaths(new Set());
      setExpandedPaths(new Set(tree.allContainerPaths));
    } else {
      setExpandedPaths(new Set());
      setSearchCollapsedPaths(
        searchQuery.length > 0 && searchResult.autoExpandPaths.size > 0
          ? new Set(searchResult.autoExpandPaths)
          : new Set(),
      );
    }
  }

  const [visibleLimits, setVisibleLimits] = useState<ReadonlyMap<string, number>>(
    () => new Map(),
  );
  const [copiedAction, setCopiedAction] = useState<CopiedAction | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  function isNodeExpanded(path: string): boolean {
    if (searchQuery.length > 0 && searchResult.autoExpandPaths.has(path)) {
      return !searchCollapsedPaths.has(path);
    }
    return expandedPaths.has(path);
  }

  function toggleNode(path: string) {
    const currentlyExpanded = isNodeExpanded(path);
    if (searchQuery.length > 0 && searchResult.autoExpandPaths.has(path)) {
      setSearchCollapsedPaths((prev) => {
        const next = new Set(prev);
        if (currentlyExpanded) {
          next.add(path);
        } else {
          next.delete(path);
        }
        return next;
      });
    }
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      if (currentlyExpanded) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }

  function handleExpandAll() {
    setSearchCollapsedPaths(new Set());
    setExpandedPaths(new Set(tree.allContainerPaths));
  }

  function handleCollapseAll() {
    setExpandedPaths(new Set());
    if (searchQuery.length > 0 && searchResult.autoExpandPaths.size > 0) {
      setSearchCollapsedPaths(new Set(searchResult.autoExpandPaths));
    } else {
      setSearchCollapsedPaths(new Set());
    }
  }

  function handleShowMore(path: string) {
    setVisibleLimits((prev) => {
      const next = new Map(prev);
      const current = prev.get(path) ?? JSON_TREE_SIBLING_PAGE_SIZE;
      next.set(path, current + JSON_TREE_SIBLING_PAGE_SIZE);
      return next;
    });
  }

  async function handleCopyNode(node: JsonTreeNode, kind: "path" | "value") {
    if (!copyAllowed) return;
    const text = kind === "path" ? node.path : getJsonTreeNodeCopyText(node);
    const ok = await copyToClipboard(text);
    onCopyFeedback?.(ok);
    if (!ok) return;
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    setCopiedAction({ path: node.path, kind });
    copyTimerRef.current = setTimeout(() => {
      setCopiedAction(null);
      copyTimerRef.current = null;
    }, 1500);
  }

  function renderValue(node: JsonTreeNode) {
    if (truncatedPaths?.has(node.path)) {
      return (
        <span
          data-testid={`json-tree-truncated-${node.path}`}
          data-truncated="true"
          className="inline-flex items-center rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300"
        >
          {truncatedLabel ?? `[${t("cellTruncated")}]`}
        </span>
      );
    }
    switch (node.kind) {
      case "string":
        return (
          <span className="break-all text-emerald-700 dark:text-emerald-300">
            &quot;
            <HighlightedText text={node.displayValue} query={searchQuery} />
            &quot;
          </span>
        );
      case "number":
        return (
          <span className="text-sky-700 dark:text-sky-300">
            <HighlightedText text={node.displayValue} query={searchQuery} />
          </span>
        );
      case "boolean":
        return (
          <span className="text-amber-700 dark:text-amber-300">
            <HighlightedText text={node.displayValue} query={searchQuery} />
          </span>
        );
      case "null":
        return (
          <span className="italic text-muted-foreground">
            <HighlightedText text={node.displayValue} query={searchQuery} />
          </span>
        );
      case "object":
        return (
          <span className="text-muted-foreground">
            {"{"} {t("cellViewerObjectCount", { count: node.childCount })} {"}"}
          </span>
        );
      case "array":
        return (
          <span className="text-muted-foreground">
            {"["} {t("cellViewerArrayCount", { count: node.childCount })} {"]"}
          </span>
        );
    }
  }

  function renderNode(node: JsonTreeNode): React.ReactNode {
    const container = isJsonTreeContainer(node);
    const expanded = container && isNodeExpanded(node.path);
    const isMatched = searchQuery.length > 0 && searchResult.matchingPaths.has(node.path);
    const isTruncatedNode = Boolean(truncatedPaths?.has(node.path));
    const nodeCopyAllowed = copyAllowed && !isTruncatedNode;
    const pathCopied = copiedAction?.path === node.path && copiedAction.kind === "path";
    const valueCopied = copiedAction?.path === node.path && copiedAction.kind === "value";

    let renderedChildren: readonly JsonTreeNode[] = [];
    let hiddenCount = 0;
    if (expanded && node.children.length > 0) {
      const limit = visibleLimits.get(node.path) ?? JSON_TREE_SIBLING_PAGE_SIZE;
      const baseVisible = node.children.slice(0, limit);
      const extraMatched =
        searchQuery.length > 0 && node.children.length > limit
          ? node.children
              .slice(limit)
              .filter(
                (child) =>
                  searchResult.matchingPaths.has(child.path) ||
                  searchResult.autoExpandPaths.has(child.path),
              )
          : [];
      renderedChildren = extraMatched.length > 0 ? [...baseVisible, ...extraMatched] : baseVisible;
      hiddenCount = Math.max(0, node.children.length - renderedChildren.length);
    }

    return (
      <div
        key={node.path}
        role="treeitem"
        aria-expanded={container ? expanded : undefined}
        data-json-path={node.path}
        data-testid={`json-tree-node-${node.path}`}
      >
        <div
          className={cn(
            "group/tree-row flex min-w-0 items-start gap-1 rounded px-1 py-0.5 hover:bg-muted/60",
            isMatched && "bg-amber-300/15 dark:bg-amber-400/10",
          )}
        >
          {container ? (
            <button
              type="button"
              data-testid="json-tree-toggle"
              aria-label={t(expanded ? "cellViewerCollapseNode" : "cellViewerExpandNode", {
                path: node.path,
              })}
              onClick={() => toggleNode(node.path)}
              className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
              {expanded ? (
                <ChevronDown className="size-3.5" aria-hidden />
              ) : (
                <ChevronRight className="size-3.5" aria-hidden />
              )}
            </button>
          ) : (
            <span className="inline-block size-4 shrink-0" aria-hidden />
          )}

          <div className="min-w-0 flex-1 break-all">
            {node.key === null ? (
              <span className="font-medium text-muted-foreground">$ </span>
            ) : typeof node.key === "number" ? (
              <span className="text-muted-foreground">[{node.key}]: </span>
            ) : (
              <span className="font-medium text-foreground">
                <HighlightedText text={node.key} query={searchQuery} />
                <span className="text-muted-foreground">: </span>
              </span>
            )}
            {renderValue(node)}
          </div>

          <div
            className={cn(
              "ml-1 inline-flex shrink-0 items-center gap-0.5 transition-opacity",
              pathCopied || valueCopied
                ? "opacity-100"
                : "opacity-0 group-hover/tree-row:opacity-100 group-focus-within/tree-row:opacity-100",
            )}
          >
            <button
              type="button"
              data-testid="json-tree-copy-path"
              disabled={!nodeCopyAllowed}
              aria-label={t("cellViewerCopyPathAria", { path: node.path })}
              title={t("cellViewerCopyPath")}
              onClick={() => void handleCopyNode(node, "path")}
              className="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40"
            >
              {pathCopied ? (
                <Check className="size-3 text-[var(--status-success)]" aria-hidden />
              ) : (
                <Code className="size-3" aria-hidden />
              )}
            </button>
            <button
              type="button"
              data-testid="json-tree-copy-value"
              disabled={!nodeCopyAllowed}
              aria-label={t("cellViewerCopyNodeValueAria", { path: node.path })}
              title={t("cellViewerCopyNodeValue")}
              onClick={() => void handleCopyNode(node, "value")}
              className="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40"
            >
              {valueCopied ? (
                <Check className="size-3 text-[var(--status-success)]" aria-hidden />
              ) : (
                <Copy className="size-3" aria-hidden />
              )}
            </button>
          </div>
        </div>

        {expanded && renderedChildren.length > 0 ? (
          <div role="group" className="ml-4 border-l border-border/60 pl-2">
            {renderedChildren.map((child) => renderNode(child))}
            {hiddenCount > 0 ? (
              <div className="py-1 pl-5">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  data-testid="json-tree-show-more"
                  className="h-6 px-2 text-xs text-muted-foreground"
                  onClick={() => handleShowMore(node.path)}
                >
                  {t("cellViewerShowMore", {
                    count: Math.min(JSON_TREE_SIBLING_PAGE_SIZE, hiddenCount),
                  })}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-2">
      {!hideControls ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-testid="json-tree-expand-all"
            className="h-6 px-2 text-xs"
            onClick={handleExpandAll}
          >
            {t("cellViewerExpandAll")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-testid="json-tree-collapse-all"
            className="h-6 px-2 text-xs"
            onClick={handleCollapseAll}
          >
            {t("cellViewerCollapseAll")}
          </Button>
        </div>
      ) : null}
      <div
        role="tree"
        aria-label={t("cellViewerJsonTree")}
        data-testid="result-cell-json-tree"
        tabIndex={0}
        className="min-h-0 min-w-0 overflow-auto rounded-md border border-border bg-muted/30 p-2 font-mono text-xs leading-relaxed"
      >
        {renderNode(tree.root)}
      </div>
    </div>
  );
}
