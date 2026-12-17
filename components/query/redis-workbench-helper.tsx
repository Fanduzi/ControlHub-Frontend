"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Braces,
  Check,
  Clock,
  Copy,
  KeyRound,
  Layers,
  Table as TableIcon,
  Terminal,
  TriangleAlert,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { QueryResultJsonTree } from "@/components/query/query-result-json-tree";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { copyToClipboard } from "@/lib/clipboard";
import {
  normalizeExecuteResponse,
  type NormalizedExecuteResponse,
} from "@/lib/query-result-envelope";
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

/** Matches backend `redisKeyPattern` (`internal/service/redis_worksheet.go:24`). */
const REDIS_VALID_KEY_RE = /^[A-Za-z0-9:_-]{1,128}$/;
const REDIS_CMD_WITH_KEY_RE =
  /^(?:GET|HGET|HGETALL|HMGET|LRANGE|SMEMBERS|ZRANGE|TTL|TYPE)\s+([^\s]+)/i;
const MAX_REDIS_OBSERVATIONS = 200;

export type RedisKeyObservation = {
  valueType?: RedisValueType;
  ttlSeconds?: number;
  observedAt?: string;
};

/**
 * Extracts a backend-valid Redis key name from a worksheet statement so clicking
 * a read-only command chip preserves valid keys and falls back cleanly for
 * unsupported tokens (e.g. dotted keys such as `order.1`).
 */
export function extractRedisKeyFromStatement(statement: string): string | null {
  const trimmed = statement.trim();
  if (!trimmed) return null;

  const cmdMatch = REDIS_CMD_WITH_KEY_RE.exec(trimmed);
  if (cmdMatch?.[1]) {
    const candidate = cmdMatch[1].trim();
    if (REDIS_VALID_KEY_RE.test(candidate)) {
      return candidate;
    }
    return null;
  }

  if (
    REDIS_VALID_KEY_RE.test(trimmed) &&
    !REDIS_COMMAND_KEYWORDS.has(trimmed.toUpperCase())
  ) {
    return trimmed;
  }

  return null;
}

export function extractRedisCommandVerb(statement: string): string | null {
  const match = /^([A-Za-z]+)/.exec(statement.trim());
  return match?.[1] ? match[1].toUpperCase() : null;
}

/**
 * Builds a strictly read-only Redis command template preserving `existingKey`
 * if valid under the backend Redis key alphabet, or falling back to `<key>`.
 */
export function buildRedisCommandTemplate(
  command: RedisReadOnlyCommand,
  existingKey: string | null,
): string {
  const candidate = existingKey?.trim() ?? "";
  const key = REDIS_VALID_KEY_RE.test(candidate) ? candidate : "<key>";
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

/**
 * Detects whether a JSON string contains a number literal that IEEE-754
 * `JSON.parse` would round or alter (e.g. 64-bit integer IDs like
 * `9007199254740993`). String literals are properly skipped.
 */
export function hasUnsafeJsonNumber(raw: string): boolean {
  let i = 0;
  const len = raw.length;
  while (i < len) {
    const ch = raw[i]!;
    if (ch === '"') {
      i += 1;
      while (i < len) {
        const sc = raw[i]!;
        if (sc === "\\") {
          i += 2;
          continue;
        }
        i += 1;
        if (sc === '"') break;
      }
      continue;
    }
    if (ch === "-" || (ch >= "0" && ch <= "9")) {
      const start = i;
      if (raw[i] === "-") i += 1;
      while (i < len && raw[i]! >= "0" && raw[i]! <= "9") i += 1;
      let isFloat = false;
      if (i < len && raw[i] === ".") {
        isFloat = true;
        i += 1;
        while (i < len && raw[i]! >= "0" && raw[i]! <= "9") i += 1;
      }
      if (i < len && (raw[i] === "e" || raw[i] === "E")) {
        isFloat = true;
        i += 1;
        if (i < len && (raw[i] === "+" || raw[i] === "-")) i += 1;
        while (i < len && raw[i]! >= "0" && raw[i]! <= "9") i += 1;
      }
      const token = raw.slice(start, i);
      if (token === "-") continue;
      if (!isFloat) {
        const num = Number(token);
        if (!Number.isSafeInteger(num)) return true;
        if (token !== "-0" && String(num) !== token) return true;
      } else {
        const mantissa = token
          .split(/[eE]/)[0]!
          .replace(/^-/, "")
          .replace(".", "")
          .replace(/^0+/, "")
          .replace(/0+$/, "");
        if (mantissa.length > 15) return true;
      }
      continue;
    }
    i += 1;
  }
  return false;
}

function tryPrettyJson(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || (trimmed[0] !== "{" && trimmed[0] !== "[")) return null;
  if (hasUnsafeJsonNumber(trimmed)) return null;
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

function inferTypeFromCommandVerb(verb: string | null): RedisValueType | null {
  switch (verb) {
    case "GET":
      return "string";
    case "HGET":
    case "HGETALL":
    case "HMGET":
      return "hash";
    case "LRANGE":
      return "list";
    case "SMEMBERS":
      return "set";
    case "ZRANGE":
      return "zset";
    case "SLOWLOG":
      return "slowlog";
    default:
      return null;
  }
}

export function inferRedisInspectorContext(
  executedStatement: string,
  result: QueryExecuteResponse | null | undefined,
): RedisInferredContext {
  const keyName = extractRedisKeyFromStatement(executedStatement);
  if (!result) {
    return {
      keyName,
      valueType: null,
      ttlSeconds: null,
      structuredKind: null,
    };
  }

  const commandVerb = extractRedisCommandVerb(executedStatement);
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
  if (!valueType) {
    valueType = inferTypeFromCommandVerb(commandVerb);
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
    const isCellTruncated = result.cellTruncated?.[0]?.[valIdx] === true;
    if (!isCellTruncated && typeof cell === "string" && parseResultJsonTree(cell) !== null) {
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
  /** Current editor draft — used ONLY for toolbar command insertion. */
  statement: string;
  /** Statement that produced `result` — used for key/type/TTL attribution. */
  executedStatement?: string | null;
  onStatementChange: (nextStatement: string) => void;
  result?: QueryExecuteResponse | null;
  disabled?: boolean;
  worksheetId?: string;
  targetId?: number;
  observationStore?: Map<string, RedisKeyObservation>;
  recordedExecutions?: Set<string>;
  keyTypeHint?: RedisValueType | null;
  keyTtlHint?: number | null;
  section?: "full" | "toolbar" | "result";
  structuredViewOpen?: boolean;
  onStructuredViewOpenChange?: (open: boolean) => void;
};

export function RedisWorkbenchHelper({
  statement,
  executedStatement,
  onStatementChange,
  result = null,
  disabled = false,
  worksheetId,
  targetId,
  observationStore,
  recordedExecutions,
  keyTypeHint = null,
  keyTtlHint = null,
  section = "full",
  structuredViewOpen,
  onStructuredViewOpenChange,
}: RedisWorkbenchHelperProps) {
  const t = useTranslations("queryWorkbench.redisHelper");
  const tResult = useTranslations("queryWorkbench.result");
  const tError = useTranslations("queryWorkbench.error");
  const [internalStructuredOpen, setInternalStructuredOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Fallback worksheet/target-scoped observation cache for standalone usage.
  const fallbackStoreRef = useRef<Map<string, RedisKeyObservation>>(new Map());
  const fallbackRecordedRef = useRef<Set<string>>(new Set());
  const activeObservationStore = observationStore ?? fallbackStoreRef.current;
  const activeRecordedExecs = recordedExecutions ?? fallbackRecordedRef.current;

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const normalizedEnvelope = useMemo(
    () => (result ? normalizeExecuteResponse(result) : null),
    [result],
  );
  const safeResult: NormalizedExecuteResponse | null = normalizedEnvelope?.ok
    ? normalizedEnvelope.response
    : null;

  // Draft key is strictly for the toolbar; result attribution uses ONLY the
  // actually executed statement (falling back to `statement` only when the
  // caller omitted `executedStatement` in standalone usage).
  const toolbarKey = extractRedisKeyFromStatement(statement);
  const effectiveExecutedStatement =
    executedStatement !== undefined ? (executedStatement ?? "") : statement;

  const inferred = useMemo(
    () => inferRedisInspectorContext(effectiveExecutedStatement, safeResult),
    [effectiveExecutedStatement, safeResult],
  );

  const scopePrefix = `${worksheetId ?? ""}\u0000${targetId ?? ""}`;
  const observationKey = inferred.keyName
    ? `${scopePrefix}\u0000${inferred.keyName}`
    : null;
  const executionRecordKey = safeResult
    ? `${scopePrefix}\u0000${safeResult.executionId}`
    : null;

  useEffect(() => {
    if (
      !safeResult ||
      !observationKey ||
      !executionRecordKey ||
      activeRecordedExecs.has(executionRecordKey)
    ) {
      return;
    }
    if (inferred.valueType === null && inferred.ttlSeconds === null) {
      return;
    }
    activeRecordedExecs.add(executionRecordKey);
    const prev = activeObservationStore.get(observationKey) ?? {};
    const next: RedisKeyObservation = {
      valueType: inferred.valueType ?? prev.valueType,
      ttlSeconds:
        inferred.ttlSeconds !== null ? inferred.ttlSeconds : prev.ttlSeconds,
      observedAt:
        inferred.ttlSeconds !== null ? safeResult.executedAt : prev.observedAt,
    };
    activeObservationStore.delete(observationKey);
    activeObservationStore.set(observationKey, next);
    if (activeObservationStore.size > MAX_REDIS_OBSERVATIONS) {
      const oldestKey = activeObservationStore.keys().next().value;
      if (oldestKey !== undefined) {
        activeObservationStore.delete(oldestKey);
      }
    }
  }, [
    activeObservationStore,
    activeRecordedExecs,
    executionRecordKey,
    inferred.ttlSeconds,
    inferred.valueType,
    observationKey,
    safeResult,
  ]);

  const cachedMeta = observationKey
    ? activeObservationStore.get(observationKey)
    : undefined;
  const resolvedType =
    inferred.valueType ?? keyTypeHint ?? cachedMeta?.valueType ?? null;
  const resolvedTtl =
    inferred.ttlSeconds ?? keyTtlHint ?? cachedMeta?.ttlSeconds ?? null;
  const resolvedTtlObservedAt =
    inferred.ttlSeconds !== null
      ? (safeResult?.executedAt ?? null)
      : (cachedMeta?.observedAt ?? null);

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
  const executedKey = inferred.keyName;

  const formattedTtl =
    resolvedTtl !== null
      ? formatRedisTtl(resolvedTtl, {
          neverExpires: t("ttlNeverExpires"),
          missing: t("ttlMissing"),
          unknown: "—",
        })
      : null;

  const canRenderStructured = Boolean(
    safeResult && inferred.structuredKind !== null,
  );
  const hasPageTruncation = Boolean(safeResult?.truncated);
  const hasCellTruncation = Boolean(
    safeResult?.cellTruncated.some((row) => row.some(Boolean)),
  );

  const jsonRawValue = useMemo(() => {
    if (!safeResult || inferred.structuredKind !== "json") return null;
    const valIdx = safeResult.columns.findIndex(
      (col) => col.name.toLowerCase() === "value",
    );
    if (valIdx < 0) return null;
    const raw = safeResult.rows[0]?.[valIdx];
    return typeof raw === "string" ? raw : null;
  }, [safeResult, inferred.structuredKind]);

  const jsonHasUnsafeNumber = useMemo(
    () => (jsonRawValue !== null ? hasUnsafeJsonNumber(jsonRawValue) : false),
    [jsonRawValue],
  );

  const jsonTree = useMemo(() => {
    if (!jsonRawValue || jsonHasUnsafeNumber) return null;
    return parseResultJsonTree(jsonRawValue);
  }, [jsonRawValue, jsonHasUnsafeNumber]);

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

  function renderTruncationBanners() {
    if (!hasPageTruncation && !hasCellTruncation) return null;
    return (
      <div className="space-y-1.5">
        {hasPageTruncation ? (
          <p
            role="status"
            data-testid="redis-structured-truncated-notice"
            className="flex items-center gap-1.5 rounded-lg border border-amber-600/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300"
          >
            <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
            {t("truncatedResultNotice", {
              limit: safeResult?.limitApplied ?? 0,
            })}
          </p>
        ) : null}
        {hasCellTruncation ? (
          <p
            role="status"
            data-testid="redis-structured-cell-truncated-notice"
            className="flex items-center gap-1.5 rounded-lg border border-amber-600/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300"
          >
            <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
            {tResult("truncatedPageNotice")}
          </p>
        ) : null}
      </div>
    );
  }

  function renderTruncatedCellTag() {
    return (
      <span
        data-truncated="true"
        className="inline-flex items-center rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] font-medium text-amber-800 dark:text-amber-300"
      >
        [{tResult("cellTruncated")}]
      </span>
    );
  }

  function renderStructuredBody() {
    if (!safeResult || !inferred.structuredKind) return null;
    const colNames = safeResult.columns.map((c) => c.name.toLowerCase());

    if (inferred.structuredKind === "json" && jsonRawValue !== null) {
      const valIdx = colNames.indexOf("value");
      const isCellTruncated = safeResult.cellTruncated[0]?.[valIdx] === true;
      const copyAllowed =
        !isCellTruncated && safeResult.columns[valIdx]?.copyAllowed === true;
      return (
        <div
          data-testid="redis-structured-viewer"
          className="space-y-2 rounded-lg border border-border bg-background p-3"
        >
          {renderTruncationBanners()}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                {t("structuredJsonTitle")}
              </span>
              {jsonHasUnsafeNumber ? (
                <Badge
                  variant="outline"
                  data-testid="redis-json-exact-precision-badge"
                  className="gap-1 border-amber-500/40 bg-amber-500/10 text-[11px] font-normal text-amber-800 dark:text-amber-300"
                >
                  <AlertTriangle className="size-3" aria-hidden />
                  {t("exactRawJsonNotice")}
                </Badge>
              ) : null}
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!copyAllowed}
              data-testid="redis-copy-structured-btn"
              onClick={() => void handleCopyText("json", jsonRawValue)}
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
          {isCellTruncated ? (
            renderTruncatedCellTag()
          ) : jsonTree && !jsonHasUnsafeNumber ? (
            <QueryResultJsonTree
              tree={jsonTree}
              searchQuery=""
              searchResult={emptySearch}
              copyAllowed={copyAllowed}
            />
          ) : (
            <pre
              data-testid="redis-structured-raw-json"
              className={cn(
                "overflow-x-auto whitespace-pre-wrap break-all rounded bg-muted/40 p-2.5 font-mono text-xs text-foreground",
                !copyAllowed && "select-none",
              )}
            >
              {jsonRawValue}
            </pre>
          )}
        </div>
      );
    }

    if (inferred.structuredKind === "hash") {
      const fieldIdx = colNames.indexOf("field");
      const valIdx = colNames.indexOf("value");
      const valCopyAllowed = safeResult.columns[valIdx]?.copyAllowed === true;
      return (
        <div
          data-testid="redis-structured-viewer"
          className="space-y-2 rounded-lg border border-border bg-background p-3"
        >
          {renderTruncationBanners()}
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {t("structuredHashTitle", { count: safeResult.rows.length })}
            </span>
          </div>
          {safeResult.rows.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("emptyResult")}</p>
          ) : (
            <div className="divide-y divide-border rounded-md border border-border">
              {safeResult.rows.map((row, idx) => {
                const fieldName = String(row[fieldIdx] ?? "");
                const rawVal = row[valIdx];
                const isCellTruncated =
                  safeResult.cellTruncated[idx]?.[valIdx] === true;
                const strVal = rawVal === null ? "NULL" : String(rawVal);
                const prettyVal =
                  !isCellTruncated && typeof rawVal === "string"
                    ? tryPrettyJson(rawVal)
                    : null;
                const copyKey = `hash:${idx}`;
                const rowCopyAllowed = valCopyAllowed && !isCellTruncated;
                return (
                  <div
                    key={`${fieldName}-${idx}`}
                    className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <span className="font-mono text-xs font-semibold text-foreground">
                        {fieldName}
                      </span>
                      {isCellTruncated ? (
                        <div>{renderTruncatedCellTag()}</div>
                      ) : (
                        <pre
                          className={cn(
                            "overflow-x-auto whitespace-pre-wrap break-all rounded bg-muted/40 px-2 py-1 font-mono text-xs text-foreground",
                            !valCopyAllowed && "select-none",
                          )}
                        >
                          {prettyVal ?? strVal}
                        </pre>
                      )}
                    </div>
                    {rowCopyAllowed ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        data-testid={`redis-hash-copy-${idx}`}
                        onClick={() => void handleCopyText(copyKey, strVal)}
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
      const valCopyAllowed = safeResult.columns[valCol]?.copyAllowed === true;
      return (
        <div
          data-testid="redis-structured-viewer"
          className="space-y-2 rounded-lg border border-border bg-background p-3"
        >
          {renderTruncationBanners()}
          <span className="text-xs text-muted-foreground">
            {t("structuredListTitle", { count: safeResult.rows.length })}
          </span>
          {safeResult.rows.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("emptyResult")}</p>
          ) : (
            <ol className="space-y-1.5">
              {safeResult.rows.map((row, idx) => {
                const pos = row[idxCol] ?? idx;
                const rawVal = row[valCol];
                const isCellTruncated =
                  safeResult.cellTruncated[idx]?.[valCol] === true;
                const strVal = rawVal === null ? "NULL" : String(rawVal);
                const prettyVal =
                  !isCellTruncated && typeof rawVal === "string"
                    ? tryPrettyJson(rawVal)
                    : null;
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
                    {isCellTruncated ? (
                      renderTruncatedCellTag()
                    ) : (
                      <pre
                        className={cn(
                          "min-w-0 flex-1 overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs text-foreground",
                          !valCopyAllowed && "select-none",
                        )}
                      >
                        {prettyVal ?? strVal}
                      </pre>
                    )}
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
      const memberCopyAllowed =
        safeResult.columns[memberCol]?.copyAllowed === true;
      return (
        <div
          data-testid="redis-structured-viewer"
          className="space-y-2 rounded-lg border border-border bg-background p-3"
        >
          {renderTruncationBanners()}
          <span className="text-xs text-muted-foreground">
            {t("structuredZSetTitle", { count: safeResult.rows.length })}
          </span>
          {safeResult.rows.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("emptyResult")}</p>
          ) : (
            <div className="divide-y divide-border rounded-md border border-border">
              {safeResult.rows.map((row, idx) => {
                const isCellTruncated =
                  safeResult.cellTruncated[idx]?.[memberCol] === true;
                return (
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
                      {isCellTruncated ? (
                        renderTruncatedCellTag()
                      ) : (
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
                      )}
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
                );
              })}
            </div>
          )}
        </div>
      );
    }

    if (inferred.structuredKind === "set") {
      const memberCol = colNames.indexOf("member");
      const memberCopyAllowed =
        safeResult.columns[memberCol]?.copyAllowed === true;
      return (
        <div
          data-testid="redis-structured-viewer"
          className="space-y-2 rounded-lg border border-border bg-background p-3"
        >
          {renderTruncationBanners()}
          <span className="text-xs text-muted-foreground">
            {t("structuredSetTitle", { count: safeResult.rows.length })}
          </span>
          {safeResult.rows.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("emptyResult")}</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {safeResult.rows.map((row, idx) =>
                safeResult.cellTruncated[idx]?.[memberCol] === true ? (
                  <span key={idx}>{renderTruncatedCellTag()}</span>
                ) : (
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
                ),
              )}
            </div>
          )}
        </div>
      );
    }

    // Plain string value
    const valCol = colNames.indexOf("value");
    const isCellTruncated =
      valCol >= 0 && safeResult.cellTruncated[0]?.[valCol] === true;
    const raw = valCol >= 0 ? safeResult.rows[0]?.[valCol] : null;
    const copyAllowed =
      !isCellTruncated &&
      valCol >= 0 &&
      safeResult.columns[valCol]?.copyAllowed === true;
    const strVal = raw === null || raw === undefined ? "NULL" : String(raw);
    return (
      <div
        data-testid="redis-structured-viewer"
        className="space-y-2 rounded-lg border border-border bg-background p-3"
      >
        {renderTruncationBanners()}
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
        {isCellTruncated ? (
          renderTruncatedCellTag()
        ) : (
          <pre
            className={cn(
              "overflow-x-auto whitespace-pre-wrap break-all rounded bg-muted/40 p-2.5 font-mono text-xs text-foreground",
              !copyAllowed && "select-none",
            )}
          >
            {strVal}
          </pre>
        )}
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
            const template = buildRedisCommandTemplate(cmd, toolbarKey);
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
          {toolbarKey ? (
            <span
              data-testid="redis-preserved-key-hint"
              className="ml-auto inline-flex items-center gap-1 truncate font-mono text-[11px] text-muted-foreground"
            >
              <KeyRound className="size-3 shrink-0" aria-hidden />
              {toolbarKey}
            </span>
          ) : null}
        </div>
      ) : null}

      {showResult && result && normalizedEnvelope && !normalizedEnvelope.ok ? (
        <div
          role="alert"
          data-testid="redis-result-envelope-error"
          className="rounded-lg border border-rose-500/40 bg-rose-500/5 p-3"
        >
          <p className="flex items-center gap-2 text-sm font-semibold text-rose-800 dark:text-rose-300">
            <TriangleAlert className="size-4 shrink-0" aria-hidden />
            {tError("internal_error")}
          </p>
          <p className="text-sm text-muted-foreground">
            <span className="font-medium">{tError("detailLabel")}: </span>
            {normalizedEnvelope.error}
          </p>
        </div>
      ) : showResult && (safeResult || resolvedType || formattedTtl) ? (
        <div data-testid="redis-result-inspector" className="space-y-2">
          <div
            data-testid="redis-key-metadata-strip"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {executedKey ? (
                <Badge
                  variant="outline"
                  data-testid="redis-meta-key"
                  className="gap-1 font-mono"
                >
                  <KeyRound className="size-3" aria-hidden />
                  {executedKey}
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
                  title={
                    resolvedTtlObservedAt
                      ? t("ttlObservedAt", { time: resolvedTtlObservedAt })
                      : undefined
                  }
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
              {safeResult ? (
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {t("itemsSummary", {
                    count: safeResult.rowCount,
                    ms: safeResult.durationMs,
                  })}
                </span>
              ) : null}
              {hasPageTruncation ? (
                <Badge
                  variant="outline"
                  data-testid="redis-meta-truncated"
                  className="gap-1 border-amber-500/40 bg-amber-500/10 text-[11px] font-medium text-amber-800 dark:text-amber-300"
                >
                  <TriangleAlert className="size-3" aria-hidden />
                  {tResult("truncated")}
                </Badge>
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

          {isStructuredOpen && canRenderStructured
            ? renderStructuredBody()
            : null}
        </div>
      ) : null}
    </div>
  );
}

export default RedisWorkbenchHelper;
