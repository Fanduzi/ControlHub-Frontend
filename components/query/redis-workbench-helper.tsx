"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Braces,
  Check,
  Clock,
  Copy,
  KeyRound,
  Layers,
  Table as TableIcon,
  Terminal,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { QueryResultJsonTree } from "@/components/query/query-result-json-tree";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { copyToClipboard } from "@/lib/clipboard";
import {
  parseResultJsonTree,
  searchJsonTree,
} from "@/lib/query-result-json-tree";
import { cn } from "@/lib/utils";
import type { QueryExecuteResponse } from "@/types/query-execution";

export const REDIS_READONLY_COMMANDS = [
  "GET",
  "HGETALL",
  "LRANGE",
  "SMEMBERS",
  "ZRANGE",
  "TTL",
  "TYPE",
] as const;

export type RedisReadOnlyCommand = (typeof REDIS_READONLY_COMMANDS)[number];

const REDIS_COMMAND_KEYWORDS = new Set([
  "GET",
  "HGET",
  "HGETALL",
  "LRANGE",
  "SMEMBERS",
  "ZRANGE",
  "TTL",
  "TYPE",
  "SLOWLOG",
]);

const REDIS_CMD_WITH_KEY_RE =
  /^(?:GET|HGET|HGETALL|LRANGE|SMEMBERS|ZRANGE|TTL|TYPE)\s+([^\s]+)/i;
const REDIS_BARE_KEY_RE = /^[A-Za-z0-9:._-]{1,128}$/;

/**
 * Extracts a key name from an existing Redis worksheet statement so clicking a
 * read-only command chip preserves the key the operator is already inspecting.
 */
export function extractRedisKeyFromStatement(statement: string): string | null {
  const trimmed = statement.trim();
  if (!trimmed) return null;

  const cmdMatch = REDIS_CMD_WITH_KEY_RE.exec(trimmed);
  if (cmdMatch?.[1]) {
    const candidate = cmdMatch[1].trim();
    if (candidate && candidate !== "<key>") {
      return candidate;
    }
    return null;
  }

  if (
    REDIS_BARE_KEY_RE.test(trimmed) &&
    !REDIS_COMMAND_KEYWORDS.has(trimmed.toUpperCase())
  ) {
    return trimmed;
  }

  return null;
}

/**
 * Builds a strictly read-only Redis command template preserving `existingKey`
 * if available, or falling back to `<key>`.
 */
export function buildRedisCommandTemplate(
  command: RedisReadOnlyCommand,
  existingKey: string | null,
): string {
  const key = existingKey?.trim() || "<key>";
  switch (command) {
    case "GET":
      return `GET ${key}`;
    case "HGETALL":
      return `HGETALL ${key}`;
    case "LRANGE":
      return `LRANGE ${key} 0 19`;
    case "SMEMBERS":
      return `SMEMBERS ${key}`;
    case "ZRANGE":
      return `ZRANGE ${key} 0 19 WITHSCORES`;
    case "TTL":
      return `TTL ${key}`;
    case "TYPE":
      return `TYPE ${key}`;
  }
}

export type RedisTtlLabels = {
  neverExpires: string;
  missing: string;
  unknown?: string;
};

/**
 * Formats a Redis TTL integer into human-readable form:
 * - `-1` -> never expires
 * - `-2` -> missing key
 * - positive seconds -> e.g. `45s`, `12m 30s`, `2h 15m`, `3d 4h`
 */
export function formatRedisTtl(
  ttlSeconds: number | null | undefined,
  labels: RedisTtlLabels,
): string {
  if (
    ttlSeconds === null ||
    ttlSeconds === undefined ||
    !Number.isFinite(ttlSeconds)
  ) {
    return labels.unknown ?? "—";
  }
  const rounded = Math.trunc(ttlSeconds);
  if (rounded === -1) return labels.neverExpires;
  if (rounded === -2) return labels.missing;
  if (rounded < 0) return labels.unknown ?? "—";
  if (rounded === 0) return "0s";

  const days = Math.floor(rounded / 86_400);
  const hours = Math.floor((rounded % 86_400) / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;

  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  return `${seconds}s`;
}

export type RedisValueType =
  | "string"
  | "hash"
  | "list"
  | "set"
  | "zset"
  | "none"
  | "slowlog";

export type RedisStructuredKind =
  | "json"
  | "string"
  | "hash"
  | "list"
  | "set"
  | "zset";

export interface RedisInferredContext {
  keyName: string | null;
  valueType: RedisValueType | null;
  ttlSeconds: number | null;
  structuredKind: RedisStructuredKind | null;
}

function normalizeRedisTypeName(raw: string): RedisValueType | null {
  const lower = raw.trim().toLowerCase();
  if (
    lower === "string" ||
    lower === "hash" ||
    lower === "list" ||
    lower === "set" ||
    lower === "zset" ||
    lower === "none"
  ) {
    return lower;
  }
  return null;
}

function tryPrettyJson(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || (trimmed[0] !== "{" && trimmed[0] !== "[")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed !== null && typeof parsed === "object") {
      return JSON.stringify(parsed, null, 2);
    }
    return null;
  } catch {
    return null;
  }
}

export function inferRedisInspectorContext(
  statement: string,
  result: QueryExecuteResponse | null | undefined,
): RedisInferredContext {
  const keyName = extractRedisKeyFromStatement(statement);
  if (!result) {
    return {
      keyName,
      valueType: null,
      ttlSeconds: null,
      structuredKind: null,
    };
  }

  const colNames = result.columns.map((c) => c.name.toLowerCase());
  const firstRow = result.rows[0];

  let ttlSeconds: number | null = null;
  const ttlIdx = colNames.findIndex(
    (name) => name === "ttl_seconds" || name === "ttl",
  );
  if (ttlIdx >= 0 && firstRow && firstRow[ttlIdx] !== null) {
    const num = Number(firstRow[ttlIdx]);
    if (Number.isFinite(num)) {
      ttlSeconds = Math.trunc(num);
    }
  }

  let valueType: RedisValueType | null = null;
  const typeIdx = colNames.indexOf("type");
  if (typeIdx >= 0 && firstRow && typeof firstRow[typeIdx] === "string") {
    valueType = normalizeRedisTypeName(firstRow[typeIdx]);
  }

  let structuredKind: RedisStructuredKind | null = null;

  if (colNames.includes("field") && colNames.includes("value")) {
    valueType ??= "hash";
    structuredKind = "hash";
  } else if (colNames.includes("index") && colNames.includes("value")) {
    valueType ??= "list";
    structuredKind = "list";
  } else if (colNames.includes("rank") && colNames.includes("member")) {
    valueType ??= "zset";
    structuredKind = "zset";
  } else if (colNames.length === 1 && colNames[0] === "member") {
    valueType ??= "set";
    structuredKind = "set";
  } else if (colNames.includes("duration_us") && colNames.includes("command_name")) {
    valueType ??= "slowlog";
  } else if (colNames.includes("value")) {
    valueType ??= "string";
    const valIdx = colNames.indexOf("value");
    const cell = firstRow?.[valIdx];
    if (typeof cell === "string" && parseResultJsonTree(cell) !== null) {
      structuredKind = "json";
    } else {
      structuredKind = "string";
    }
  }

  return {
    keyName,
    valueType,
    ttlSeconds,
    structuredKind,
  };
}

function redisTypeToneClass(type: RedisValueType): string {
  switch (type) {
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
    default:
      return "border-border bg-muted/60 text-muted-foreground";
  }
}

export type RedisWorkbenchHelperProps = {
  statement: string;
  onStatementChange: (nextStatement: string) => void;
  result?: QueryExecuteResponse | null;
  disabled?: boolean;
  targetId?: number;
  keyTypeHint?: RedisValueType | null;
  keyTtlHint?: number | null;
  section?: "full" | "toolbar" | "result";
  structuredViewOpen?: boolean;
  onStructuredViewOpenChange?: (open: boolean) => void;
};

export function RedisWorkbenchHelper({
  statement,
  onStatementChange,
  result = null,
  disabled = false,
  targetId,
  keyTypeHint = null,
  keyTtlHint = null,
  section = "full",
  structuredViewOpen,
  onStructuredViewOpenChange,
}: RedisWorkbenchHelperProps) {
  const t = useTranslations("queryWorkbench.redisHelper");
  const [internalStructuredOpen, setInternalStructuredOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Remember TYPE / TTL metadata observed for a key on the current target so
  // inspecting TYPE -> TTL -> GET keeps the metadata strip rich and accurate.
  const keyMetaCacheRef = useRef<
    Map<string, { valueType?: RedisValueType; ttlSeconds?: number }>
  >(new Map());
  const prevTargetIdRef = useRef(targetId);
  if (prevTargetIdRef.current !== targetId) {
    prevTargetIdRef.current = targetId;
    keyMetaCacheRef.current = new Map();
  }

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const inferred = useMemo(
    () => inferRedisInspectorContext(statement, result),
    [statement, result],
  );

  if (inferred.keyName && (inferred.valueType || inferred.ttlSeconds !== null)) {
    const prev = keyMetaCacheRef.current.get(inferred.keyName) ?? {};
    keyMetaCacheRef.current.set(inferred.keyName, {
      valueType: inferred.valueType ?? prev.valueType,
      ttlSeconds:
        inferred.ttlSeconds !== null ? inferred.ttlSeconds : prev.ttlSeconds,
    });
  }

  const cachedMeta = inferred.keyName
    ? keyMetaCacheRef.current.get(inferred.keyName)
    : undefined;
  const resolvedType =
    inferred.valueType ?? keyTypeHint ?? cachedMeta?.valueType ?? null;
  const resolvedTtl =
    inferred.ttlSeconds ?? keyTtlHint ?? cachedMeta?.ttlSeconds ?? null;

  const isStructuredOpen = structuredViewOpen ?? internalStructuredOpen;
  function setStructuredOpen(next: boolean) {
    if (onStructuredViewOpenChange) {
      onStructuredViewOpenChange(next);
    } else {
      setInternalStructuredOpen(next);
    }
  }

  async function handleCopyText(id: string, text: string) {
    const ok = await copyToClipboard(text);
    if (!ok) return;
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    setCopiedId(id);
    copyTimerRef.current = setTimeout(() => {
      setCopiedId(null);
      copyTimerRef.current = null;
    }, 1500);
  }

  const showToolbar = section === "full" || section === "toolbar";
  const showResult = section === "full" || section === "result";
  const existingKey = inferred.keyName;

  const formattedTtl =
    resolvedTtl !== null
      ? formatRedisTtl(resolvedTtl, {
          neverExpires: t("ttlNeverExpires"),
          missing: t("ttlMissing"),
          unknown: "—",
        })
      : null;

  const canRenderStructured = Boolean(
    result && inferred.structuredKind !== null,
  );

  const jsonTree = useMemo(() => {
    if (!result || inferred.structuredKind !== "json") return null;
    const valIdx = result.columns.findIndex(
      (col) => col.name.toLowerCase() === "value",
    );
    if (valIdx < 0) return null;
    const raw = result.rows[0]?.[valIdx];
    if (typeof raw !== "string") return null;
    return parseResultJsonTree(raw);
  }, [result, inferred.structuredKind]);

  const emptySearch = useMemo(
    () =>
      jsonTree
        ? searchJsonTree(jsonTree.root, "")
        : {
            matchingPaths: new Set<string>(),
            autoExpandPaths: new Set<string>(),
            totalMatchCount: 0,
          },
    [jsonTree],
  );

  function renderStructuredBody() {
    if (!result || !inferred.structuredKind) return null;
    const colNames = result.columns.map((c) => c.name.toLowerCase());

    if (inferred.structuredKind === "json" && jsonTree) {
      const valIdx = colNames.indexOf("value");
      const copyAllowed = result.columns[valIdx]?.copyAllowed === true;
      const rawValue = result.rows[0]?.[valIdx];
      const pretty =
        typeof rawValue === "string"
          ? (tryPrettyJson(rawValue) ?? rawValue)
          : "";
      return (
        <div
          data-testid="redis-structured-viewer"
          className="space-y-2 rounded-lg border border-border bg-background p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              {t("structuredJsonTitle")}
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!copyAllowed}
              data-testid="redis-copy-structured-btn"
              onClick={() => void handleCopyText("json", pretty)}
              className="h-6 px-2 text-xs"
            >
              {copiedId === "json" ? (
                <Check className="mr-1 size-3 text-emerald-600" aria-hidden />
              ) : (
                <Copy className="mr-1 size-3" aria-hidden />
              )}
              {copiedId === "json" ? t("copied") : t("copyValue")}
            </Button>
          </div>
          <QueryResultJsonTree
            tree={jsonTree}
            searchQuery=""
            searchResult={emptySearch}
            copyAllowed={copyAllowed}
          />
        </div>
      );
    }

    if (inferred.structuredKind === "hash") {
      const fieldIdx = colNames.indexOf("field");
      const valIdx = colNames.indexOf("value");
      const valCopyAllowed = result.columns[valIdx]?.copyAllowed === true;
      return (
        <div
          data-testid="redis-structured-viewer"
          className="space-y-2 rounded-lg border border-border bg-background p-3"
        >
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{t("structuredHashTitle", { count: result.rows.length })}</span>
          </div>
          {result.rows.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("emptyResult")}</p>
          ) : (
            <div className="divide-y divide-border rounded-md border border-border">
              {result.rows.map((row, idx) => {
                const fieldName = String(row[fieldIdx] ?? "");
                const rawVal = row[valIdx];
                const strVal = rawVal === null ? "NULL" : String(rawVal);
                const prettyVal =
                  typeof rawVal === "string" ? tryPrettyJson(rawVal) : null;
                const copyKey = `hash:${idx}`;
                return (
                  <div
                    key={`${fieldName}-${idx}`}
                    className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <span className="font-mono text-xs font-semibold text-foreground">
                        {fieldName}
                      </span>
                      <pre
                        className={cn(
                          "overflow-x-auto whitespace-pre-wrap break-all rounded bg-muted/40 px-2 py-1 font-mono text-xs text-foreground",
                          !valCopyAllowed && "select-none",
                        )}
                      >
                        {prettyVal ?? strVal}
                      </pre>
                    </div>
                    {valCopyAllowed ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void handleCopyText(copyKey, prettyVal ?? strVal)
                        }
                        className="h-6 shrink-0 px-2 text-xs"
                      >
                        {copiedId === copyKey ? (
                          <Check
                            className="mr-1 size-3 text-emerald-600"
                            aria-hidden
                          />
                        ) : (
                          <Copy className="mr-1 size-3" aria-hidden />
                        )}
                        {copiedId === copyKey ? t("copied") : t("copyValue")}
                      </Button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    if (inferred.structuredKind === "list") {
      const idxCol = colNames.indexOf("index");
      const valCol = colNames.indexOf("value");
      const valCopyAllowed = result.columns[valCol]?.copyAllowed === true;
      return (
        <div
          data-testid="redis-structured-viewer"
          className="space-y-2 rounded-lg border border-border bg-background p-3"
        >
          <span className="text-xs text-muted-foreground">
            {t("structuredListTitle", { count: result.rows.length })}
          </span>
          {result.rows.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("emptyResult")}</p>
          ) : (
            <ol className="space-y-1.5">
              {result.rows.map((row, idx) => {
                const pos = row[idxCol] ?? idx;
                const rawVal = row[valCol];
                const strVal = rawVal === null ? "NULL" : String(rawVal);
                const prettyVal =
                  typeof rawVal === "string" ? tryPrettyJson(rawVal) : null;
                return (
                  <li
                    key={idx}
                    className="flex items-start gap-2 rounded-md border border-border bg-muted/20 px-2.5 py-1.5"
                  >
                    <Badge
                      variant="outline"
                      className="shrink-0 font-mono text-[11px] tabular-nums"
                    >
                      #{String(pos)}
                    </Badge>
                    <pre
                      className={cn(
                        "min-w-0 flex-1 overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs text-foreground",
                        !valCopyAllowed && "select-none",
                      )}
                    >
                      {prettyVal ?? strVal}
                    </pre>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      );
    }

    if (inferred.structuredKind === "zset") {
      const rankCol = colNames.indexOf("rank");
      const memberCol = colNames.indexOf("member");
      const scoreCol = colNames.indexOf("score");
      const memberCopyAllowed = result.columns[memberCol]?.copyAllowed === true;
      return (
        <div
          data-testid="redis-structured-viewer"
          className="space-y-2 rounded-lg border border-border bg-background p-3"
        >
          <span className="text-xs text-muted-foreground">
            {t("structuredZSetTitle", { count: result.rows.length })}
          </span>
          {result.rows.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("emptyResult")}</p>
          ) : (
            <div className="divide-y divide-border rounded-md border border-border">
              {result.rows.map((row, idx) => (
                <div
                  key={idx}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Badge
                      variant="outline"
                      className="font-mono text-[11px] tabular-nums"
                    >
                      #{String(row[rankCol] ?? idx)}
                    </Badge>
                    <span
                      className={cn(
                        "truncate font-mono text-foreground",
                        !memberCopyAllowed && "select-none",
                      )}
                    >
                      {row[memberCol] === null
                        ? "NULL"
                        : String(row[memberCol])}
                    </span>
                  </div>
                  {scoreCol >= 0 ? (
                    <Badge
                      variant="secondary"
                      className="font-mono text-[11px] tabular-nums"
                    >
                      {t("scoreLabel")}: {String(row[scoreCol] ?? "—")}
                    </Badge>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    if (inferred.structuredKind === "set") {
      const memberCol = colNames.indexOf("member");
      const memberCopyAllowed = result.columns[memberCol]?.copyAllowed === true;
      return (
        <div
          data-testid="redis-structured-viewer"
          className="space-y-2 rounded-lg border border-border bg-background p-3"
        >
          <span className="text-xs text-muted-foreground">
            {t("structuredSetTitle", { count: result.rows.length })}
          </span>
          {result.rows.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("emptyResult")}</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {result.rows.map((row, idx) => (
                <Badge
                  key={idx}
                  variant="secondary"
                  className={cn(
                    "font-mono text-xs",
                    !memberCopyAllowed && "select-none",
                  )}
                >
                  {row[memberCol] === null ? "NULL" : String(row[memberCol])}
                </Badge>
              ))}
            </div>
          )}
        </div>
      );
    }

    // Plain string value
    const valCol = colNames.indexOf("value");
    const raw = valCol >= 0 ? result.rows[0]?.[valCol] : null;
    const copyAllowed = valCol >= 0 && result.columns[valCol]?.copyAllowed === true;
    const strVal = raw === null || raw === undefined ? "NULL" : String(raw);
    return (
      <div
        data-testid="redis-structured-viewer"
        className="space-y-2 rounded-lg border border-border bg-background p-3"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            {t("structuredStringTitle")}
          </span>
          {copyAllowed ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              data-testid="redis-copy-structured-btn"
              onClick={() => void handleCopyText("string", strVal)}
              className="h-6 px-2 text-xs"
            >
              {copiedId === "string" ? (
                <Check className="mr-1 size-3 text-emerald-600" aria-hidden />
              ) : (
                <Copy className="mr-1 size-3" aria-hidden />
              )}
              {copiedId === "string" ? t("copied") : t("copyValue")}
            </Button>
          ) : null}
        </div>
        <pre
          className={cn(
            "overflow-x-auto whitespace-pre-wrap break-all rounded bg-muted/40 p-2.5 font-mono text-xs text-foreground",
            !copyAllowed && "select-none",
          )}
        >
          {strVal}
        </pre>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {showToolbar ? (
        <div
          data-testid="redis-command-helper"
          role="group"
          aria-label={t("commandBarLabel")}
          className="flex flex-wrap items-center gap-1.5 rounded-md border border-border/80 bg-background/80 px-2.5 py-1.5"
        >
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
            <Terminal className="size-3 text-primary" aria-hidden />
            {t("commandBarLabel")}:
          </span>
          {REDIS_READONLY_COMMANDS.map((cmd) => {
            const template = buildRedisCommandTemplate(cmd, existingKey);
            return (
              <button
                key={cmd}
                type="button"
                disabled={disabled}
                data-testid={`redis-cmd-chip-${cmd}`}
                aria-label={t("commandChipAria", { command: cmd })}
                title={template}
                onClick={() => onStatementChange(template)}
                className="ch-interactive rounded border border-border bg-muted/40 px-2 py-0.5 font-mono text-[11px] font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
              >
                {cmd}
              </button>
            );
          })}
          {existingKey ? (
            <span
              data-testid="redis-preserved-key-hint"
              className="ml-auto inline-flex items-center gap-1 truncate font-mono text-[11px] text-muted-foreground"
            >
              <KeyRound className="size-3 shrink-0" aria-hidden />
              {existingKey}
            </span>
          ) : null}
        </div>
      ) : null}

      {showResult && (result || resolvedType || formattedTtl) ? (
        <div
          data-testid="redis-result-inspector"
          className="space-y-2"
        >
          <div
            data-testid="redis-key-metadata-strip"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {existingKey ? (
                <Badge
                  variant="outline"
                  data-testid="redis-meta-key"
                  className="gap-1 font-mono"
                >
                  <KeyRound className="size-3" aria-hidden />
                  {existingKey}
                </Badge>
              ) : null}
              {resolvedType ? (
                <Badge
                  variant="outline"
                  data-testid="redis-meta-type"
                  data-redis-type={resolvedType}
                  className={cn(
                    "gap-1 font-mono uppercase",
                    redisTypeToneClass(resolvedType),
                  )}
                >
                  <Layers className="size-3" aria-hidden />
                  {t("typeLabel")}: {resolvedType}
                </Badge>
              ) : null}
              {formattedTtl ? (
                <Badge
                  variant="outline"
                  data-testid="redis-meta-ttl"
                  className={cn(
                    "gap-1 font-mono",
                    resolvedTtl === -2
                      ? "border-destructive/40 bg-destructive/10 text-destructive"
                      : resolvedTtl === -1
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300",
                  )}
                >
                  <Clock className="size-3" aria-hidden />
                  {t("ttlLabel")}: {formattedTtl}
                </Badge>
              ) : null}
              {result ? (
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {t("itemsSummary", {
                    count: result.rowCount,
                    ms: result.durationMs,
                  })}
                </span>
              ) : null}
            </div>

            {canRenderStructured ? (
              <div
                role="group"
                aria-label={t("viewToggleLabel")}
                className="inline-flex items-center rounded-md border border-border bg-background p-0.5"
              >
                <Button
                  type="button"
                  size="sm"
                  variant={!isStructuredOpen ? "secondary" : "ghost"}
                  data-testid="redis-view-table-btn"
                  aria-pressed={!isStructuredOpen}
                  onClick={() => setStructuredOpen(false)}
                  className="h-6 gap-1 px-2 text-xs"
                >
                  <TableIcon className="size-3" aria-hidden />
                  {t("tableView")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={isStructuredOpen ? "secondary" : "ghost"}
                  data-testid="redis-structured-toggle"
                  aria-pressed={isStructuredOpen}
                  onClick={() => setStructuredOpen(true)}
                  className="h-6 gap-1 px-2 text-xs"
                >
                  <Braces className="size-3" aria-hidden />
                  {t("structuredView")}
                </Button>
              </div>
            ) : null}
          </div>

          {isStructuredOpen ? renderStructuredBody() : null}
        </div>
      ) : null}
    </div>
  );
}

export default RedisWorkbenchHelper;
