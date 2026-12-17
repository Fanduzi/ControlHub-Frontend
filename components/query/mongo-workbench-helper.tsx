"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Braces,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Filter,
  Table as TableIcon,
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
  formatJsonPathSegment,
  parseResultJsonTree,
  searchJsonTree,
  type JsonTreeParseResult,
} from "@/lib/query-result-json-tree";
import type { QueryExecuteResponse } from "@/types/query-execution";

export type MongoTemplateId =
  | "filterByField"
  | "projectFields"
  | "sortLatest"
  | "countDocs";

const MONGO_COLLECTION_RE = /^db\.([A-Za-z0-9_-]{1,64})\.(?:find|aggregate)\s*\(/;

export function extractMongoCollectionFromStatement(
  statement: string,
): string | null {
  const match = MONGO_COLLECTION_RE.exec(statement.trim());
  const candidate = match?.[1]?.trim();
  if (!candidate || candidate === "<collection>") return null;
  return candidate;
}

export function buildMongoTemplateStatement(
  id: MongoTemplateId,
  existingCollection: string | null,
): string {
  const col = existingCollection?.trim() || "<collection>";
  switch (id) {
    case "filterByField":
      return `db.${col}.find({"<field>": "<value>"})`;
    case "projectFields":
      return `db.${col}.find({"<field>": "<value>"}, {"<field>": 1, "created_at": 1})`;
    case "sortLatest":
      return `db.${col}.find({"<field>": "<value>"}).sort({"created_at": -1})`;
    case "countDocs":
      return `db.${col}.aggregate([{"$match": {"<field>": {"$eq": "<value>"}}}, {"$group": {"_id": null, "count": {"$sum": 1}}}, {"$limit": 1}])`;
  }
}

export const MONGO_TEMPLATE_IDS: readonly MongoTemplateId[] = [
  "filterByField",
  "projectFields",
  "sortLatest",
  "countDocs",
];

export interface MongoDocumentRow {
  index: number;
  idPreview: string | null;
  jsonText: string;
  tree: JsonTreeParseResult | null;
  copyAllowed: boolean;
  hasTruncatedCell: boolean;
  truncatedFields: readonly string[];
  truncatedPaths: ReadonlySet<string>;
  copyDisabledReason: "restricted" | "truncated" | null;
}

function maybeParseNestedJson(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed || (trimmed[0] !== "{" && trimmed[0] !== "[")) return value;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed !== null && typeof parsed === "object") {
      return parsed;
    }
    return value;
  } catch {
    return value;
  }
}

export function buildMongoResultDocuments(
  result: NormalizedExecuteResponse | null | undefined,
): MongoDocumentRow[] {
  if (!result || result.rows.length === 0) return [];

  const allCopyAllowed =
    result.columns.length > 0 &&
    result.columns.every((col) => col.copyAllowed === true);

  return result.rows.map((row, rowIndex) => {
    const doc: Record<string, unknown> = {};
    const truncatedFields: string[] = [];
    const truncatedPaths = new Set<string>();
    const rowTruncatedFlags = result.cellTruncated[rowIndex];

    for (let colIdx = 0; colIdx < result.columns.length; colIdx += 1) {
      const col = result.columns[colIdx]!;
      const isTruncated = rowTruncatedFlags?.[colIdx] === true;
      if (isTruncated) {
        truncatedFields.push(col.name);
        truncatedPaths.add(formatJsonPathSegment("$", col.name));
        doc[col.name] = null;
      } else {
        doc[col.name] = maybeParseNestedJson(row[colIdx] ?? null);
      }
    }

    const idTruncated =
      truncatedFields.includes("_id") || truncatedFields.includes("id");
    const rawId = idTruncated ? undefined : (doc._id ?? doc.id);
    const idPreview =
      rawId !== undefined && rawId !== null
        ? typeof rawId === "object"
          ? JSON.stringify(rawId)
          : String(rawId)
        : null;

    const jsonText = JSON.stringify(doc, null, 2);
    const tree = parseResultJsonTree(jsonText);
    const hasTruncatedCell = truncatedFields.length > 0;
    const copyDisabledReason: "restricted" | "truncated" | null = !allCopyAllowed
      ? "restricted"
      : hasTruncatedCell
        ? "truncated"
        : null;

    return {
      index: rowIndex,
      idPreview,
      jsonText,
      tree,
      copyAllowed: allCopyAllowed && !hasTruncatedCell,
      hasTruncatedCell,
      truncatedFields,
      truncatedPaths,
      copyDisabledReason,
    };
  });
}

export type MongoWorkbenchHelperProps = {
  statement: string;
  onStatementChange: (nextStatement: string) => void;
  result?: QueryExecuteResponse | null;
  disabled?: boolean;
  section?: "full" | "toolbar" | "result";
  viewMode?: "table" | "tree";
  onViewModeChange?: (mode: "table" | "tree") => void;
};

export function MongoWorkbenchHelper({
  statement,
  onStatementChange,
  result = null,
  disabled = false,
  section = "full",
  viewMode,
  onViewModeChange,
}: MongoWorkbenchHelperProps) {
  const t = useTranslations("queryWorkbench.mongoHelper");
  const tResult = useTranslations("queryWorkbench.result");
  const tError = useTranslations("queryWorkbench.error");
  const [internalViewMode, setInternalViewMode] = useState<"table" | "tree">(
    "table",
  );
  const [collapsedDocIndices, setCollapsedDocIndices] = useState<
    ReadonlySet<number>
  >(() => new Set());
  const [expandSignal, setExpandSignal] = useState<{
    mode: "expand" | "collapse";
    seq: number;
  } | null>(null);
  const [copiedDocIdx, setCopiedDocIdx] = useState<number | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const normalizedEnvelope = useMemo(
    () => (result ? normalizeExecuteResponse(result) : null),
    [result],
  );
  const safeResult = normalizedEnvelope?.ok
    ? normalizedEnvelope.response
    : null;

  const executionKey = safeResult
    ? `${safeResult.executionId}:${safeResult.executedAt}`
    : "none";
  const [prevExecKey, setPrevExecKey] = useState(executionKey);
  if (prevExecKey !== executionKey) {
    setPrevExecKey(executionKey);
    setCollapsedDocIndices(new Set());
    setExpandSignal(null);
  }

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const activeViewMode = viewMode ?? internalViewMode;
  function setActiveViewMode(next: "table" | "tree") {
    if (onViewModeChange) {
      onViewModeChange(next);
    } else {
      setInternalViewMode(next);
    }
  }

  const existingCollection = extractMongoCollectionFromStatement(statement);
  const documents = useMemo(
    () => buildMongoResultDocuments(safeResult),
    [safeResult],
  );
  const hasPageTruncation = Boolean(safeResult?.truncated);
  const hasCellTruncation = Boolean(
    safeResult?.cellTruncated.some((row) => row.some(Boolean)),
  );

  function handleExpandAll() {
    setCollapsedDocIndices(new Set());
    setExpandSignal((prev) => ({
      mode: "expand",
      seq: (prev?.seq ?? 0) + 1,
    }));
  }

  function handleCollapseAll() {
    setCollapsedDocIndices(new Set(documents.map((d) => d.index)));
    setExpandSignal((prev) => ({
      mode: "collapse",
      seq: (prev?.seq ?? 0) + 1,
    }));
  }

  function toggleDocumentCard(index: number) {
    const openingCollapsed = collapsedDocIndices.has(index);
    if (openingCollapsed && expandSignal?.mode === "collapse") {
      setExpandSignal(null);
    }
    setCollapsedDocIndices((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  }

  async function handleCopyDocument(doc: MongoDocumentRow) {
    if (!doc.copyAllowed) return;
    const ok = await copyToClipboard(doc.jsonText);
    if (!ok) return;
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    setCopiedDocIdx(doc.index);
    copyTimerRef.current = setTimeout(() => {
      setCopiedDocIdx(null);
      copyTimerRef.current = null;
    }, 1500);
  }

  const showToolbar = section === "full" || section === "toolbar";
  const showResult = section === "full" || section === "result";

  return (
    <div className="space-y-2">
      {showToolbar ? (
        <div
          data-testid="mongo-filter-helper"
          role="group"
          aria-label={t("filterHelperLabel")}
          className="flex flex-wrap items-center gap-1.5 rounded-md border border-border/80 bg-background/80 px-2.5 py-1.5"
        >
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
            <Filter className="size-3 text-primary" aria-hidden />
            {t("filterHelperLabel")}:
          </span>
          {MONGO_TEMPLATE_IDS.map((tplId) => {
            const templateSql = buildMongoTemplateStatement(
              tplId,
              existingCollection,
            );
            const label = t(`templates.${tplId}`);
            return (
              <button
                key={tplId}
                type="button"
                disabled={disabled}
                data-testid={`mongo-template-${tplId}`}
                aria-label={t("templateAria", { name: label })}
                title={templateSql}
                onClick={() => onStatementChange(templateSql)}
                className="ch-interactive rounded border border-border bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:border-primary/40 hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
              >
                {label}
              </button>
            );
          })}
          <span
            data-testid="mongo-max-rows-hint"
            className="ml-auto text-[11px] text-muted-foreground"
          >
            {t("maxRowsHint")}
          </span>
        </div>
      ) : null}

      {showResult && result && normalizedEnvelope && !normalizedEnvelope.ok ? (
        <div
          role="alert"
          data-testid="mongo-result-envelope-error"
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
      ) : showResult && safeResult ? (
        <div data-testid="mongo-result-helper" className="space-y-2">
          <div
            data-testid="mongo-result-toolbar"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3 py-1.5"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="outline" className="font-mono text-[11px]">
                {t("documentCount", { count: safeResult.rowCount })}
              </Badge>
              <span className="tabular-nums">{safeResult.durationMs} ms</span>
              {hasPageTruncation ? (
                <Badge
                  variant="outline"
                  data-testid="mongo-meta-truncated"
                  className="gap-1 border-amber-500/40 bg-amber-500/10 text-[11px] font-medium text-amber-800 dark:text-amber-300"
                >
                  <TriangleAlert className="size-3" aria-hidden />
                  {tResult("truncated")}
                </Badge>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeViewMode === "tree" && documents.length > 0 ? (
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    data-testid="mongo-tree-expand-all"
                    onClick={handleExpandAll}
                    className="h-6 px-2 text-xs"
                  >
                    {t("expandAll")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    data-testid="mongo-tree-collapse-all"
                    onClick={handleCollapseAll}
                    className="h-6 px-2 text-xs"
                  >
                    {t("collapseAll")}
                  </Button>
                </div>
              ) : null}

              <div
                role="group"
                aria-label={t("viewToggleLabel")}
                className="inline-flex items-center rounded-md border border-border bg-background p-0.5"
              >
                <Button
                  type="button"
                  size="sm"
                  variant={activeViewMode === "table" ? "secondary" : "ghost"}
                  data-testid="mongo-view-table-btn"
                  aria-pressed={activeViewMode === "table"}
                  onClick={() => setActiveViewMode("table")}
                  className="h-6 gap-1 px-2 text-xs"
                >
                  <TableIcon className="size-3" aria-hidden />
                  {t("tableView")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={activeViewMode === "tree" ? "secondary" : "ghost"}
                  data-testid="mongo-view-tree-btn"
                  aria-pressed={activeViewMode === "tree"}
                  onClick={() => setActiveViewMode("tree")}
                  className="h-6 gap-1 px-2 text-xs"
                >
                  <Braces className="size-3" aria-hidden />
                  {t("treeView")}
                </Button>
              </div>
            </div>
          </div>

          {activeViewMode === "tree" ? (
            <div
              data-testid="mongo-document-tree-view"
              className="space-y-2.5"
            >
              {hasPageTruncation ? (
                <p
                  role="status"
                  data-testid="mongo-tree-truncated-notice"
                  className="flex items-center gap-1.5 rounded-lg border border-amber-600/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300"
                >
                  <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
                  {t("truncatedResultNotice", {
                    limit: safeResult.limitApplied,
                  })}
                </p>
              ) : null}
              {hasCellTruncation ? (
                <p
                  role="status"
                  data-testid="mongo-tree-cell-truncated-notice"
                  className="flex items-center gap-1.5 rounded-lg border border-amber-600/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300"
                >
                  <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
                  {tResult("truncatedPageNotice")}
                </p>
              ) : null}
              {documents.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border bg-muted/15 px-4 py-6 text-center text-xs text-muted-foreground">
                  {t("emptyDocuments")}
                </div>
              ) : (
                documents.map((doc) => {
                  const cardKey = `${executionKey}:${doc.index}`;
                  const expanded = !collapsedDocIndices.has(doc.index);
                  const emptySearch = doc.tree
                    ? searchJsonTree(doc.tree.root, "")
                    : null;
                  const copyTitle =
                    doc.copyDisabledReason === "truncated"
                      ? t("copyDisabledTruncated")
                      : doc.copyDisabledReason === "restricted"
                        ? t("copyDisallowed")
                        : t("copyDocument");
                  return (
                    <div
                      key={cardKey}
                      data-testid={`mongo-doc-card-${doc.index}`}
                      className="rounded-lg border border-border bg-background"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/20 px-3 py-1.5">
                        <button
                          type="button"
                          data-testid={`mongo-doc-toggle-${doc.index}`}
                          aria-expanded={expanded}
                          onClick={() => toggleDocumentCard(doc.index)}
                          className="inline-flex min-w-0 items-center gap-1.5 text-left text-xs font-medium text-foreground hover:text-primary"
                        >
                          {expanded ? (
                            <ChevronDown
                              className="size-3.5 shrink-0 text-muted-foreground"
                              aria-hidden
                            />
                          ) : (
                            <ChevronRight
                              className="size-3.5 shrink-0 text-muted-foreground"
                              aria-hidden
                            />
                          )}
                          <span>
                            {t("documentLabel", { number: doc.index + 1 })}
                          </span>
                          {doc.idPreview ? (
                            <Badge
                              variant="outline"
                              className="max-w-[260px] truncate font-mono text-[11px] font-normal"
                            >
                              _id: {doc.idPreview}
                            </Badge>
                          ) : null}
                          {doc.hasTruncatedCell ? (
                            <Badge
                              variant="outline"
                              data-testid={`mongo-doc-truncated-${doc.index}`}
                              className="gap-1 border-amber-500/40 bg-amber-500/10 text-[11px] font-medium text-amber-800 dark:text-amber-300"
                            >
                              <TriangleAlert className="size-3" aria-hidden />
                              {tResult("cellTruncated")}
                            </Badge>
                          ) : null}
                        </button>

                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          data-testid={`mongo-copy-doc-${doc.index}`}
                          disabled={!doc.copyAllowed}
                          title={copyTitle}
                          onClick={() => void handleCopyDocument(doc)}
                          className="h-6 px-2 text-xs"
                        >
                          {copiedDocIdx === doc.index ? (
                            <Check
                              className="mr-1 size-3 text-emerald-600"
                              aria-hidden
                            />
                          ) : (
                            <Copy className="mr-1 size-3" aria-hidden />
                          )}
                          {copiedDocIdx === doc.index
                            ? t("copied")
                            : t("copyDocument")}
                        </Button>
                      </div>

                      {expanded ? (
                        <div className="p-2.5">
                          {doc.tree && emptySearch ? (
                            <QueryResultJsonTree
                              key={cardKey}
                              tree={doc.tree}
                              searchQuery=""
                              searchResult={emptySearch}
                              copyAllowed={doc.copyAllowed}
                              expandSignal={expandSignal}
                              truncatedPaths={doc.truncatedPaths}
                              truncatedLabel={`[${tResult("cellTruncated")}]`}
                              hideControls
                            />
                          ) : (
                            <div className="space-y-1.5">
                              {doc.hasTruncatedCell ? (
                                <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                                  [{tResult("cellTruncated")}]{" "}
                                  {doc.truncatedFields.join(", ")}
                                </p>
                              ) : null}
                              <pre
                                className={`overflow-x-auto whitespace-pre-wrap break-all rounded bg-muted/30 p-2 font-mono text-xs text-foreground${!doc.copyAllowed ? " select-none" : ""}`}
                              >
                                {doc.jsonText}
                              </pre>
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export default MongoWorkbenchHelper;
