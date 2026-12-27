"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { ChevronRight, Folder, KeyRound, Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatRedisTtl } from "@/components/query/redis-workbench-helper";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import {
  browseRedisKeyTree,
  buildSmartRedisDraft,
  type RedisKeyTreeResponse,
  type RedisTreeDelimiter,
  type RedisTreeFolder,
  type RedisTreeLeaf,
} from "@/services/query-explorers";

const DELIMITERS: readonly RedisTreeDelimiter[] = [":", "_", "-"];

function redisTypeBadgeClass(type: string): string {
  switch (type.toLowerCase()) {
    case "string":
      return "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300";
    case "hash":
      return "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300";
    case "list":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "set":
      return "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "zset":
      return "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300";
    case "stream":
      return "border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300";
    default:
      return "border-border bg-muted/60 text-muted-foreground";
  }
}

export function splitBreadcrumbSegments(
  prefix: string,
  delimiter: RedisTreeDelimiter,
): Array<{ label: string; prefix: string }> {
  if (!prefix) return [];
  const crumbs: Array<{ label: string; prefix: string }> = [];
  let start = 0;
  while (start < prefix.length) {
    const delimIdx = prefix.indexOf(delimiter, start);
    if (delimIdx === -1) {
      // Preserve exact virtual/partial prefixes without appending a synthetic delimiter
      // (e.g., virtual scope "demo:" while browsing with delimiter "_").
      crumbs.push({
        label: prefix.slice(start),
        prefix,
      });
      break;
    }
    const seg = prefix.slice(start, delimIdx);
    const end = delimIdx + delimiter.length;
    crumbs.push({
      label: seg.length > 0 ? seg : delimiter,
      prefix: prefix.slice(0, end),
    });
    start = end;
  }
  return crumbs;
}

function mergeFolders(
  existing: readonly RedisTreeFolder[],
  incoming: readonly RedisTreeFolder[],
): RedisTreeFolder[] {
  const map = new Map<string, RedisTreeFolder>();
  for (const folder of existing) {
    map.set(folder.prefix, folder);
  }
  for (const folder of incoming) {
    const prev = map.get(folder.prefix);
    if (prev && prev.keyCount !== null && folder.keyCount !== null) {
      map.set(folder.prefix, {
        ...folder,
        keyCount: prev.keyCount + folder.keyCount,
      });
    } else {
      map.set(folder.prefix, folder);
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    a.prefix.localeCompare(b.prefix),
  );
}

function mergeLeaves(
  existing: readonly RedisTreeLeaf[],
  incoming: readonly RedisTreeLeaf[],
): RedisTreeLeaf[] {
  const map = new Map<string, RedisTreeLeaf>();
  for (const leaf of existing) {
    map.set(leaf.key, leaf);
  }
  for (const leaf of incoming) {
    map.set(leaf.key, leaf);
  }
  return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
}

export type RedisPrefixTreeProps = {
  targetId: number;
  active?: boolean;
  compact?: boolean;
  allowedCommands?: readonly string[];
  onSelectLeaf: (key: string, command: string, leaf: RedisTreeLeaf) => void;
};

/**
 * Pure `role="tree"` Redis prefix folder & leaf key explorer (zero `<ul>` tags
 * so sidebar embedding never disturbs `<ul aria-label="Approved Redis keys">`).
 */
export function RedisPrefixTree({
  targetId,
  active = true,
  compact = false,
  allowedCommands,
  onSelectLeaf,
}: RedisPrefixTreeProps) {
  const t = useTranslations("queryWorkbench.redisKeySearch");
  const tHelper = useTranslations("queryWorkbench.redisHelper");
  const tErrors = useTranslations("errors");

  const [delimiter, setDelimiter] = useState<RedisTreeDelimiter>(":");
  const [prefix, setPrefix] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appendError, setAppendError] = useState<string | null>(null);
  const [tree, setTree] = useState<RedisKeyTreeResponse | null>(null);

  const controllerRef = useRef<AbortController | null>(null);

  const loadPrefix = useCallback(
    async (
      nextPrefix: string,
      nextDelimiter: RedisTreeDelimiter,
      options?: { cursor?: string; append?: boolean },
    ) => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;

      const append = options?.append === true;
      if (append) {
        setLoadingMore(true);
        setAppendError(null);
      } else {
        setLoading(true);
        setError(null);
        setAppendError(null);
      }

      try {
        const res = await browseRedisKeyTree(
          targetId,
          {
            prefix: nextPrefix,
            delimiter: nextDelimiter,
            cursor: options?.cursor,
            maxKeys: compact ? 30 : 50,
          },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setTree((prev) => {
          if (append && prev && prev.prefix === res.prefix) {
            return {
              ...res,
              folders: mergeFolders(prev.folders, res.folders),
              leaves: mergeLeaves(prev.leaves, res.leaves),
              keys: Array.from(new Set([...prev.keys, ...res.keys])),
            };
          }
          return res;
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        const message =
          err instanceof ApiError
            ? controlledErrorCopy(tErrors, err)
            : t("failure");
        if (append) {
          setAppendError(message);
        } else {
          setError(message);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [compact, t, tErrors, targetId],
  );

  useEffect(() => {
    if (!active) return;
    void loadPrefix(prefix, delimiter);
    return () => {
      controllerRef.current?.abort();
    };
  }, [active, delimiter, loadPrefix, prefix]);

  const crumbs = splitBreadcrumbSegments(prefix, delimiter);
  const canLoadMore = Boolean(
    tree && tree.truncated && tree.nextCursor && tree.nextCursor !== "0",
  );

  function formatLeafTtl(ttlSeconds: number | null): string {
    if (ttlSeconds === null) return t("ttlRestricted");
    return formatRedisTtl(ttlSeconds, {
      neverExpires: tHelper("ttlNeverExpires"),
      missing: t("ttlExpired"),
      unknown: t("ttlRestricted"),
    });
  }

  return (
    <div
      data-testid={compact ? "redis-sidebar-tree-body" : "redis-key-tree-view"}
      className="space-y-2"
    >
      {/* Delimiter switcher + Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <nav
          aria-label={t("breadcrumbLabel")}
          data-testid="redis-tree-breadcrumb"
          className="flex min-w-0 flex-wrap items-center gap-1 font-mono text-[11px]"
        >
          <button
            type="button"
            data-testid="redis-tree-crumb-root"
            onClick={() => setPrefix("")}
            className={cn(
              "rounded px-1.5 py-0.5 transition-colors hover:bg-muted",
              prefix === ""
                ? "font-semibold text-foreground"
                : "text-muted-foreground",
            )}
          >
            {t("rootPrefix")}
          </button>
          {crumbs.map((crumb) => (
            <span
              key={crumb.prefix}
              className="inline-flex items-center gap-0.5"
            >
              <ChevronRight
                className="size-3 text-muted-foreground"
                aria-hidden
              />
              <button
                type="button"
                onClick={() => setPrefix(crumb.prefix)}
                className={cn(
                  "rounded px-1 py-0.5 transition-colors hover:bg-muted",
                  crumb.prefix === prefix
                    ? "font-semibold text-foreground"
                    : "text-muted-foreground",
                )}
              >
                {crumb.label}
              </button>
            </span>
          ))}
        </nav>

        <div
          role="group"
          aria-label={t("delimiterLabel")}
          className="inline-flex items-center gap-0.5 rounded border border-border bg-muted/25 p-0.5"
        >
          {DELIMITERS.map((delim) => (
            <button
              key={delim}
              type="button"
              aria-pressed={delimiter === delim}
              data-testid={`redis-tree-delim-${delim}`}
              onClick={() => {
                setDelimiter(delim);
                setPrefix("");
              }}
              className={cn(
                "rounded px-1.5 py-0.5 font-mono text-[11px] transition-colors",
                delimiter === delim
                  ? "bg-background font-semibold text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {delim}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <p
          role="status"
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
        >
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
          {t("pending")}
        </p>
      ) : error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : tree ? (
        <div className="space-y-1.5">
          {tree.folders.length === 0 && tree.leaves.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("empty")}</p>
          ) : (
            <div
              role="tree"
              aria-label={t("treeAriaLabel")}
              className="divide-y divide-border rounded-md border border-border bg-background"
            >
              {tree.folders.map((folder) => (
                <div key={folder.prefix} role="treeitem" aria-selected={false}>
                  <button
                    type="button"
                    data-testid={`redis-tree-folder-${folder.prefix}`}
                    onClick={() => setPrefix(folder.prefix)}
                    className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left font-mono text-xs transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Folder
                        className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                        aria-hidden
                      />
                      <span className="truncate font-medium text-foreground">
                        {folder.name}
                        {folder.prefix.endsWith(tree.delimiter) &&
                        !folder.name.endsWith(tree.delimiter)
                          ? tree.delimiter
                          : ""}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      {folder.virtual ? (
                        <Badge
                          variant="outline"
                          className="h-4 px-1 text-[10px] font-normal text-muted-foreground"
                        >
                          {t("virtualScopeBadge")}
                        </Badge>
                      ) : folder.keyCount !== null ? (
                        <Badge
                          variant="secondary"
                          className="h-4 px-1.5 font-mono text-[10px] tabular-nums"
                        >
                          {folder.keyCount}
                        </Badge>
                      ) : null}
                      <ChevronRight
                        className="size-3 text-muted-foreground"
                        aria-hidden
                      />
                    </span>
                  </button>
                </div>
              ))}

              {tree.leaves.map((leaf) => {
                const effectiveAllowed =
                  leaf.allowedCommands !== undefined
                    ? leaf.allowedCommands
                    : allowedCommands;
                const command = buildSmartRedisDraft(
                  leaf.key,
                  leaf.type,
                  effectiveAllowed,
                  leaf.defaultHashField,
                );
                const ttlText = formatLeafTtl(leaf.ttlSeconds);
                return (
                  <div key={leaf.key} role="treeitem" aria-selected={false}>
                    <button
                      type="button"
                      data-testid={`redis-tree-leaf-${leaf.key}`}
                      title={command}
                      aria-label={t("draftCommand", {
                        command,
                        key: leaf.key,
                      })}
                      onClick={() => onSelectLeaf(leaf.key, command, leaf)}
                      className="flex w-full flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 text-left font-mono text-xs transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <KeyRound
                          className="size-3 shrink-0 text-muted-foreground"
                          aria-hidden
                        />
                        <span className="truncate text-foreground">
                          {leaf.name || leaf.key}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        <Badge
                          variant="outline"
                          data-testid={`redis-leaf-type-${leaf.key}`}
                          className={cn(
                            "h-4 px-1.5 font-mono text-[10px] uppercase",
                            redisTypeBadgeClass(leaf.type),
                          )}
                        >
                          {leaf.type}
                        </Badge>
                        <Badge
                          variant="outline"
                          data-testid={`redis-leaf-ttl-${leaf.key}`}
                          className="h-4 px-1.5 font-mono text-[10px] font-normal text-muted-foreground"
                        >
                          {ttlText}
                        </Badge>
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {appendError ? (
            <div
              role="alert"
              data-testid="redis-tree-append-error"
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive"
            >
              <span>{appendError}</span>
              {canLoadMore ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={loadingMore}
                  data-testid="redis-tree-load-more-retry"
                  onClick={() =>
                    void loadPrefix(prefix, delimiter, {
                      cursor: tree.nextCursor,
                      append: true,
                    })
                  }
                  className="h-6 px-2 text-xs text-foreground"
                >
                  {t("retryLoadMore")}
                </Button>
              ) : null}
            </div>
          ) : null}

          {tree.truncated ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span role="status">{t("truncated")}</span>
              {canLoadMore ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={loadingMore}
                  data-testid="redis-tree-load-more"
                  onClick={() =>
                    void loadPrefix(prefix, delimiter, {
                      cursor: tree.nextCursor,
                      append: true,
                    })
                  }
                  className="h-6 px-2 text-xs"
                >
                  {loadingMore ? (
                    <Loader2
                      className="mr-1 size-3 animate-spin"
                      aria-hidden
                    />
                  ) : null}
                  {t("loadMore")}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
