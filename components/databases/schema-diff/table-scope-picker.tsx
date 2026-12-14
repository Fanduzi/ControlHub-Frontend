"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Search,
  Table2,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getSchemaObjects } from "@/services/query-schema";

const MAX_SELECTED_TABLES = 200;
const SCHEMA_OBJECT_PAGE_SIZE = 100;

type TableScopePickerProps = {
  sourceTargetId: number;
  sourceDatabase: string;
  sourceSchema?: string;
  sourceIsPG: boolean;
  disabled: boolean;
  selectedTables: string[];
  onSelectedTablesChange: (next: string[]) => void;
};

export function TableScopePicker({
  sourceTargetId,
  sourceDatabase,
  sourceSchema,
  sourceIsPG,
  disabled,
  selectedTables,
  onSelectedTablesChange,
}: TableScopePickerProps) {
  const t = useTranslations("schemaDiff");
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [availableTables, setAvailableTables] = useState<string[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const scopeKey = `${sourceTargetId}|${sourceDatabase.trim()}|${sourceIsPG ? (sourceSchema?.trim() ?? "") : ""}`;

  // Reset search, pagination, and loaded items whenever source scope changes.
  useEffect(() => {
    setSearch("");
    setPage(1);
    setTotalPages(1);
    setAvailableTables([]);
    setLoadFailed(false);
  }, [scopeKey]);

  const canBrowse =
    !disabled &&
    sourceTargetId > 0 &&
    sourceDatabase.trim() !== "" &&
    (!sourceIsPG || Boolean(sourceSchema?.trim()));

  const trimmedSearch = search.trim();

  useEffect(() => {
    if (!expanded || !canBrowse) {
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setLoadFailed(false);
    void getSchemaObjects(sourceTargetId, {
      database: sourceDatabase.trim(),
      ...(sourceIsPG && sourceSchema?.trim()
        ? { schema: sourceSchema.trim() }
        : {}),
      kind: "table",
      ...(trimmedSearch ? { q: trimmedSearch } : {}),
      page,
      pageSize: SCHEMA_OBJECT_PAGE_SIZE,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        const names = (res.items ?? [])
          .filter((item) => item.kind === "table")
          .map((item) => item.name)
          .sort((a, b) => a.localeCompare(b));
        setAvailableTables(names);
        const reportedPages = res.pageInfo?.totalPages ?? 1;
        setTotalPages(Math.max(1, reportedPages));
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setAvailableTables([]);
        setTotalPages(1);
        setLoadFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [
    expanded,
    canBrowse,
    sourceTargetId,
    sourceDatabase,
    sourceSchema,
    sourceIsPG,
    page,
    trimmedSearch,
  ]);

  const selectedSet = useMemo(() => new Set(selectedTables), [selectedTables]);

  const filteredTables = useMemo(() => {
    const q = trimmedSearch.toLowerCase();
    if (!q) return availableTables;
    return availableTables.filter((name) => name.toLowerCase().includes(q));
  }, [availableTables, trimmedSearch]);

  function toggleTable(name: string) {
    const next = new Set(selectedSet);
    if (next.has(name)) {
      next.delete(name);
    } else if (next.size < MAX_SELECTED_TABLES) {
      next.add(name);
    }
    onSelectedTablesChange(Array.from(next).sort((a, b) => a.localeCompare(b)));
  }

  function selectAllFiltered() {
    const next = new Set(selectedSet);
    for (const name of filteredTables) {
      if (next.size >= MAX_SELECTED_TABLES) break;
      next.add(name);
    }
    onSelectedTablesChange(Array.from(next).sort((a, b) => a.localeCompare(b)));
  }

  return (
    <div
      data-testid="schema-diff-table-picker"
      className="rounded-md border border-border bg-muted/20"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          data-testid="schema-diff-table-picker-toggle"
          disabled={!canBrowse}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground disabled:cursor-not-allowed disabled:opacity-50"
        >
          {expanded ? (
            <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
          ) : (
            <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />
          )}
          <Table2 className="size-3.5 text-muted-foreground" aria-hidden />
          {t("tablePickerTitle")}
        </button>

        <div className="flex items-center gap-2">
          {selectedTables.length > 0 ? (
            <>
              <Badge
                variant="secondary"
                data-testid="schema-diff-selected-tables-count"
                className="text-[11px]"
              >
                {t("tablePickerSelectedCount", {
                  count: selectedTables.length,
                })}
              </Badge>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="schema-diff-clear-tables"
                className="h-6 px-2 text-xs"
                onClick={() => onSelectedTablesChange([])}
              >
                {t("tablePickerClear")}
              </Button>
            </>
          ) : (
            <span className="text-xs text-muted-foreground">
              {t("tablePickerAllHint")}
            </span>
          )}
        </div>
      </div>

      {expanded && canBrowse ? (
        <div className="space-y-2.5 border-t border-border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search
                className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground"
                aria-hidden
              />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder={t("tablePickerSearchPlaceholder")}
                data-testid="schema-diff-table-picker-search"
                className="h-8 pl-8 text-xs"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              disabled={loading || filteredTables.length === 0}
              onClick={selectAllFiltered}
            >
              {t("tablePickerSelectVisible")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              disabled={selectedTables.length === 0}
              onClick={() => onSelectedTablesChange([])}
            >
              {t("tablePickerClear")}
            </Button>
          </div>

          {loading ? (
            <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
              {t("tablePickerLoading")}
            </div>
          ) : loadFailed ? (
            <p className="text-xs text-muted-foreground">
              {t("tablePickerUnavailable")}
            </p>
          ) : filteredTables.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t("tablePickerEmpty")}
            </p>
          ) : (
            <>
              <div className="grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
                {filteredTables.map((name) => {
                  const checked = selectedSet.has(name);
                  return (
                    <label
                      key={name}
                      className={`flex cursor-pointer items-center gap-2 rounded border px-2.5 py-1.5 font-mono text-xs transition-colors ${
                        checked
                          ? "border-primary/50 bg-primary/5 text-foreground"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTable(name)}
                        data-testid={`schema-diff-pick-table-${name}`}
                        className="size-3.5 rounded border-input accent-primary"
                      />
                      <span className="truncate">{name}</span>
                    </label>
                  );
                })}
              </div>

              {totalPages > 1 ? (
                <div className="flex items-center justify-between border-t border-border pt-2 text-xs text-muted-foreground">
                  <span data-testid="schema-diff-table-picker-page-info">
                    {t("tablePickerPageInfo", { page, totalPages })}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="schema-diff-table-picker-prev"
                      className="h-7 px-2 text-xs"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft className="size-3.5" aria-hidden />
                      {t("tablePickerPrevPage")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="schema-diff-table-picker-next"
                      className="h-7 px-2 text-xs"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      {t("tablePickerNextPage")}
                      <ChevronRight className="size-3.5" aria-hidden />
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
