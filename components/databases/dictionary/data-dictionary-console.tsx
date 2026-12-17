"use client";

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  AlertTriangle,
  BookMarked,
  Check,
  Columns3,
  Copy,
  Database,
  ExternalLink,
  GitFork,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Star,
  Table2,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
import { PageHeader } from "@/components/blocks/page-header";
import { SlidingSegmentedControl } from "@/components/motion/sliding-segmented-control";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { deriveOperatorStorageScope } from "@/lib/ai-assistant-prefs";
import { savePendingQuerySql } from "@/lib/byoa-sql-handoff";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { parsePositiveDecimalInteger } from "@/lib/list-page-search-params";
import { useRouter, useSearchParams } from "@/lib/router";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import {
  addFavoriteTable,
  deleteCatalogNote,
  getDatabaseERGraph,
  listCatalogNotes,
  listFavoriteTables,
  removeFavoriteTable,
  searchDataDictionary,
  upsertCatalogNote,
} from "@/services/data-dictionary";
import {
  getSchemaDatabases,
  getSchemaSchemas,
} from "@/services/query-schema";
import { getQueryTargets } from "@/services/query-targets";
import {
  CATALOG_NOTE_MAX_LENGTH,
  CATALOG_NOTE_MAX_TAG_LENGTH,
  CATALOG_NOTE_MAX_TAGS,
  makeNoteIdentityKey,
  makeTableIdentityKey,
  type DatabaseEREdge,
  type DatabaseERGraphResponse,
  type FavoriteTable,
  type SchemaCatalogNote,
} from "@/types/data-dictionary";
import type { SchemaCatalogSearchResponse } from "@/types/query-schema";
import type { QueryTarget } from "@/types/query-target";

const LazyDatabaseERCanvas = lazy(() => import("./database-er-canvas"));

type DictionaryTab = "search" | "er";

type SelectedDictionaryItem = {
  targetId: number;
  displayName: string;
  engine: string;
  environment: string;
  database: string;
  schema: string;
  table: string;
  column: string;
  kind: "table" | "view";
  comment: string;
  businessNote: string;
  tags: string[];
  noteId: number | null;
  updatedBy?: string;
  updatedAt?: string;
};

type ErrorDescriptor =
  | { kind: "api"; code?: string; status: number }
  | { kind: "generic" };

const ENGINE_LABELS: Record<string, string> = {
  mysql: "MySQL",
  mariadb: "MariaDB",
  percona: "Percona",
  tidb: "TiDB",
  postgresql: "PostgreSQL",
  postgres: "PostgreSQL",
};

function formatEngineLabel(engine?: string | null): string {
  if (!engine) return "";
  const normalized = engine.trim().toLowerCase();
  return ENGINE_LABELS[normalized] ?? engine.trim();
}

function isEREligibleTarget(target: QueryTarget): boolean {
  if (target.capability.queryKind !== "sql") return false;
  const engine = target.connectionContext.engine.toLowerCase();
  return (
    engine === "mysql" ||
    engine === "mariadb" ||
    engine === "percona" ||
    engine === "tidb" ||
    engine === "postgresql"
  );
}

function isPostgresEngine(engine?: string | null): boolean {
  const normalized = (engine ?? "").trim().toLowerCase();
  return normalized === "postgresql" || normalized === "postgres";
}

function defaultDatabaseForTarget(target?: QueryTarget): string {
  if (!target) return "";
  const firstNamed = target.connections?.find((c) => c.database.trim() !== "");
  return firstNamed?.database ?? "";
}

function defaultSchemaForTarget(
  target?: QueryTarget,
  dbName?: string,
): string {
  if (!target || !isPostgresEngine(target.connectionContext.engine)) return "";
  const trimmedDb = dbName?.trim() ?? "";
  if (trimmedDb) {
    const matched = target.connections?.find(
      (c) => c.database.trim() === trimmedDb && c.defaultSchema.trim() !== "",
    );
    if (matched) return matched.defaultSchema;
  }
  const first = target.connections?.find((c) => c.defaultSchema.trim() !== "");
  return first?.defaultSchema || "public";
}

function buildQueryWorkbenchHref(
  targetId: number,
  database?: string | null,
): string {
  const params = new URLSearchParams({ targetId: String(targetId) });
  if (database?.trim()) {
    params.set("database", database.trim());
  }
  return `/query?${params.toString()}`;
}

function formatQualifiedTablePath(
  database: string,
  schema: string | undefined,
  table: string,
  column?: string,
): string {
  return [database, schema || undefined, table, column || undefined]
    .filter(Boolean)
    .join(".");
}

function toErrorDescriptor(err: unknown): ErrorDescriptor {
  if (err instanceof ApiError) {
    return { kind: "api", code: err.code, status: err.status };
  }
  return { kind: "generic" };
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof DOMException
      ? err.name === "AbortError"
      : err instanceof Error && err.name === "AbortError"
  );
}

function renderDescriptorMessage(
  desc: ErrorDescriptor | null,
  fallback: string,
  tErrors: ReturnType<typeof useTranslations>,
): string | null {
  if (!desc) return null;
  if (desc.kind === "api" && desc.code) {
    return controlledErrorCopy(tErrors, {
      code: desc.code,
      status: desc.status,
    });
  }
  return fallback;
}

export function DataDictionaryConsole() {
  const t = useTranslations("dataDictionary");
  const tErrors = useTranslations("errors");
  const router = useRouter();
  const searchParams = useSearchParams();
  const session = useOperatorSession();

  const role = session.loading ? null : (session.identity?.role ?? null);
  const canEditNotes = role === "admin" || role === "editor";
  const operatorScope = deriveOperatorStorageScope(session.identity);

  // Parse URL deep-link parameters as primitive values to keep effect deps stable.
  const urlTab = searchParams.get("tab") === "er" ? "er" : "search";
  const urlQ = searchParams.get("q")?.trim() ?? "";
  const urlTargetId = parsePositiveDecimalInteger(
    searchParams.get("targetId") ?? undefined,
  );
  const urlDatabase = searchParams.get("database")?.trim() ?? "";
  const urlSchema = searchParams.get("schema")?.trim() ?? "";
  const urlTable = searchParams.get("table")?.trim() ?? "";
  const urlColumn = searchParams.get("column")?.trim() ?? "";

  const [activeTab, setActiveTab] = useState<DictionaryTab>(urlTab);

  // Favorites state
  const [favorites, setFavorites] = useState<FavoriteTable[]>([]);
  const [favoritesLoading, setFavoritesLoading] = useState(true);
  const [favoritesError, setFavoritesError] = useState<ErrorDescriptor | null>(
    null,
  );
  const [favoriteMutationError, setFavoriteMutationError] =
    useState<ErrorDescriptor | null>(null);
  const [pendingFavoriteKeys, setPendingFavoriteKeys] = useState<Set<string>>(
    () => new Set(),
  );

  // Tab 1: Search & recent team notes state
  const [searchQuery, setSearchQuery] = useState(urlQ);
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<ErrorDescriptor | null>(null);
  const [searchResult, setSearchResult] =
    useState<SchemaCatalogSearchResponse | null>(null);

  const [recentNotes, setRecentNotes] = useState<SchemaCatalogNote[]>([]);
  const [recentNotesLoading, setRecentNotesLoading] = useState(true);
  const [recentNotesError, setRecentNotesError] =
    useState<ErrorDescriptor | null>(null);

  // Tab 1: Selected item & note editor state
  const [selectedItem, setSelectedItem] =
    useState<SelectedDictionaryItem | null>(null);
  const [noteLoading, setNoteLoading] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [tagsDraft, setTagsDraft] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [noteBusy, setNoteBusy] = useState<"saving" | "deleting" | null>(null);
  const [noteFeedback, setNoteFeedback] = useState<"saved" | "deleted" | null>(
    null,
  );
  const [noteValidationError, setNoteValidationError] = useState<
    "empty" | "tooLong" | null
  >(null);
  const [noteError, setNoteError] = useState<{
    action: "save" | "delete";
    desc: ErrorDescriptor;
  } | null>(null);

  // Tab 2: ER Diagram state
  const [targets, setTargets] = useState<QueryTarget[]>([]);
  const [targetsLoading, setTargetsLoading] = useState(true);
  const [erTargetId, setErTargetId] = useState<number>(urlTargetId ?? 0);
  const [erDatabase, setErDatabase] = useState<string>(urlDatabase);
  const [erSchema, setErSchema] = useState<string>(urlSchema);
  const [erDbOptions, setErDbOptions] = useState<string[]>([]);
  const [erSchemaOptions, setErSchemaOptions] = useState<string[]>([]);
  const [showInferred, setShowInferred] = useState(true);
  const [erLoading, setErLoading] = useState(false);
  const [erError, setErError] = useState<ErrorDescriptor | null>(null);
  const [erGraph, setErGraph] = useState<DatabaseERGraphResponse | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [highlightedTable, setHighlightedTable] = useState<string | null>(
    urlTab === "er" && urlTable ? urlTable : null,
  );
  const [erReloadNonce, setErReloadNonce] = useState(0);
  const [erHandoffError, setErHandoffError] = useState(false);
  const [copiedJoinSql, setCopiedJoinSql] = useState(false);

  // Refs for cancellation & race protection
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchGenRef = useRef(0);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastExecutedQueryRef = useRef<string>("");

  const noteFetchAbortRef = useRef<AbortController | null>(null);
  const noteFetchGenRef = useRef(0);
  const draftDirtyRef = useRef(false);

  const erGraphAbortRef = useRef<AbortController | null>(null);
  const erGraphGenRef = useRef(0);
  const pinnedErSelectionRef = useRef<{
    targetId: number;
    database: string;
    schema: string;
  } | null>(
    urlTargetId
      ? { targetId: urlTargetId, database: urlDatabase, schema: urlSchema }
      : null,
  );
  const autoSelectUrlItemRef = useRef<{
    targetId: number;
    database: string;
    schema: string;
    table: string;
    column: string;
  } | null>(
    urlTargetId && urlDatabase && urlTable
      ? {
          targetId: urlTargetId,
          database: urlDatabase,
          schema: urlSchema,
          table: urlTable,
          column: urlColumn,
        }
      : null,
  );

  // Cleanup all timers and AbortControllers on unmount
  useEffect(() => {
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
      searchAbortRef.current?.abort();
      noteFetchAbortRef.current?.abort();
      erGraphAbortRef.current?.abort();
    };
  }, []);

  const favoriteKeySet = useMemo(() => {
    const keys = new Set<string>();
    for (const fav of favorites) {
      keys.add(
        makeTableIdentityKey({
          resourceId: fav.resourceId,
          database: fav.database,
          schema: fav.schema,
          table: fav.table,
        }),
      );
    }
    return keys;
  }, [favorites]);

  const targetById = useMemo(() => {
    const map = new Map<number, QueryTarget>();
    for (const target of targets) {
      map.set(target.resourceId, target);
    }
    return map;
  }, [targets]);

  const activeErTarget = useMemo(
    () => (erTargetId > 0 ? targetById.get(erTargetId) : undefined),
    [erTargetId, targetById],
  );
  const activeErIsPostgres = isPostgresEngine(
    activeErTarget?.connectionContext.engine,
  );

  // Load favorites, recent team notes, and SQL query targets on mount
  useEffect(() => {
    const controller = new AbortController();
    setFavoritesLoading(true);
    setFavoritesError(null);
    void listFavoriteTables({ signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setFavorites(res.items);
      })
      .catch((err) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        setFavoritesError(toErrorDescriptor(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setFavoritesLoading(false);
      });

    setRecentNotesLoading(true);
    setRecentNotesError(null);
    void listCatalogNotes({}, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setRecentNotes(res.items);
      })
      .catch((err) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        setRecentNotesError(toErrorDescriptor(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setRecentNotesLoading(false);
      });

    setTargetsLoading(true);
    void getQueryTargets(
      { page: 1, pageSize: 100 },
      { signal: controller.signal },
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        const sqlTargets = (res.items ?? [])
          .filter(isEREligibleTarget)
          .sort((a, b) => {
            const aReady = a.readiness === "ready" ? 0 : 1;
            const bReady = b.readiness === "ready" ? 0 : 1;
            if (aReady !== bReady) return aReady - bReady;
            return a.displayName.localeCompare(b.displayName);
          });
        setTargets(sqlTargets);
        setErTargetId((prev) => {
          if (prev > 0 && sqlTargets.some((t) => t.resourceId === prev)) {
            return prev;
          }
          if (sqlTargets.length > 0) {
            const first = sqlTargets[0];
            const defDb = defaultDatabaseForTarget(first);
            if (defDb) {
              setErDatabase((curDb) => curDb || defDb);
            }
            if (isPostgresEngine(first.connectionContext.engine)) {
              setErSchema(
                (curSchema) =>
                  curSchema || defaultSchemaForTarget(first, defDb),
              );
            }
            return first.resourceId;
          }
          return 0;
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setTargets([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setTargetsLoading(false);
      });

    return () => controller.abort();
  }, []);

  // Select a dictionary entry and load its authoritative persisted note
  const selectDictionaryItem = useCallback(
    (item: SelectedDictionaryItem) => {
      noteFetchAbortRef.current?.abort();
      const controller = new AbortController();
      noteFetchAbortRef.current = controller;
      const gen = ++noteFetchGenRef.current;

      draftDirtyRef.current = false;
      setSelectedItem(item);
      setNoteDraft(item.businessNote);
      setTagsDraft(item.tags);
      setTagInput("");
      setNoteFeedback(null);
      setNoteValidationError(null);
      setNoteError(null);
      setNoteLoading(true);

      const expectedKey = makeNoteIdentityKey({
        resourceId: item.targetId,
        database: item.database,
        schema: item.schema,
        table: item.table,
        column: item.column,
      });

      void listCatalogNotes(
        {
          resourceId: item.targetId,
          database: item.database,
          ...(item.schema ? { schema: item.schema } : {}),
          table: item.table,
        },
        { signal: controller.signal },
      )
        .then((res) => {
          if (controller.signal.aborted || gen !== noteFetchGenRef.current) {
            return;
          }
          const exact = res.items.find(
            (n) =>
              makeNoteIdentityKey({
                resourceId: n.resourceId,
                database: n.database,
                schema: n.schema,
                table: n.table,
                column: n.column,
              }) === expectedKey,
          );
          if (exact) {
            setSelectedItem((prev) =>
              prev &&
              makeNoteIdentityKey({
                resourceId: prev.targetId,
                database: prev.database,
                schema: prev.schema,
                table: prev.table,
                column: prev.column,
              }) === expectedKey
                ? {
                    ...prev,
                    noteId: exact.id,
                    businessNote: exact.businessNote,
                    tags: exact.tags,
                    updatedBy: exact.updatedByName || exact.updatedBy,
                    updatedAt: exact.updatedAt,
                  }
                : prev,
            );
            if (!draftDirtyRef.current) {
              setNoteDraft(exact.businessNote);
              setTagsDraft(exact.tags);
            }
          } else {
            setSelectedItem((prev) =>
              prev &&
              makeNoteIdentityKey({
                resourceId: prev.targetId,
                database: prev.database,
                schema: prev.schema,
                table: prev.table,
                column: prev.column,
              }) === expectedKey
                ? { ...prev, noteId: null }
                : prev,
            );
          }
        })
        .catch(() => {
          // Non-fatal: keep item metadata from search/glossary preview.
        })
        .finally(() => {
          if (!controller.signal.aborted && gen === noteFetchGenRef.current) {
            setNoteLoading(false);
          }
        });
    },
    [],
  );

  // Cancelable dictionary search executor
  const executeSearch = useCallback(
    (rawTerm: string) => {
      const trimmed = rawTerm.trim();
      if (searchDebounceRef.current) {
        clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = null;
      }
      searchAbortRef.current?.abort();

      if (!trimmed) {
        lastExecutedQueryRef.current = "";
        setSubmittedQuery("");
        setSearchResult(null);
        setSearchError(null);
        setSearchLoading(false);
        return;
      }

      const controller = new AbortController();
      searchAbortRef.current = controller;
      const gen = ++searchGenRef.current;
      lastExecutedQueryRef.current = trimmed;
      setSubmittedQuery(trimmed);
      setSearchError(null);
      setSearchLoading(true);

      void searchDataDictionary(trimmed, { signal: controller.signal })
        .then((response) => {
          if (controller.signal.aborted || gen !== searchGenRef.current) return;
          setSearchResult(response);
          const pendingAutoSelect = autoSelectUrlItemRef.current;
          if (pendingAutoSelect) {
            const matched = response.items.find(
              (m) =>
                m.targetId === pendingAutoSelect.targetId &&
                m.database === pendingAutoSelect.database &&
                (m.schema ?? "") === pendingAutoSelect.schema &&
                m.object === pendingAutoSelect.table &&
                (m.column ?? "") === pendingAutoSelect.column,
            );
            if (matched) {
              autoSelectUrlItemRef.current = null;
              selectDictionaryItem({
                targetId: matched.targetId,
                displayName: matched.displayName,
                engine: matched.engine,
                environment: matched.environment,
                database: matched.database,
                schema: matched.schema ?? "",
                table: matched.object,
                column: matched.column ?? "",
                kind: matched.kind,
                comment: matched.comment ?? "",
                businessNote: matched.businessNote ?? "",
                tags: matched.tags ?? [],
                noteId: null,
              });
            }
          }
        })
        .catch((err) => {
          if (controller.signal.aborted || isAbortError(err)) return;
          if (gen !== searchGenRef.current) return;
          setSearchError(toErrorDescriptor(err));
        })
        .finally(() => {
          if (!controller.signal.aborted && gen === searchGenRef.current) {
            setSearchLoading(false);
          }
        });
    },
    [selectDictionaryItem],
  );

  // Sync URL query param `?q=...` and auto-search on initial load or deep-link navigation
  useEffect(() => {
    if (urlQ) {
      setSearchQuery(urlQ);
      if (lastExecutedQueryRef.current !== urlQ) {
        executeSearch(urlQ);
      }
    }
  }, [urlQ, executeSearch]);

  // Debounced live search when typing >= 2 chars
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }

    if (!trimmed) {
      searchAbortRef.current?.abort();
      lastExecutedQueryRef.current = "";
      setSubmittedQuery("");
      setSearchResult(null);
      setSearchError(null);
      setSearchLoading(false);
      return;
    }

    if (trimmed.length < 2 || trimmed === lastExecutedQueryRef.current) {
      return;
    }

    searchDebounceRef.current = setTimeout(() => {
      executeSearch(trimmed);
    }, 250);

    return () => {
      if (searchDebounceRef.current) {
        clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = null;
      }
    };
  }, [searchQuery, executeSearch]);

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    executeSearch(searchQuery);
  }

  // Favorite star/unstar handler shared across strip, search rows, inspector, and ER canvas
  const handleToggleFavorite = useCallback(
    async (input: {
      resourceId: number;
      database: string;
      schema?: string;
      table: string;
      displayName?: string;
      engine?: string;
      environment?: string;
      currentlyFavorite?: boolean;
    }) => {
      const normalizedSchema = (input.schema ?? "").trim();
      const key = makeTableIdentityKey({
        resourceId: input.resourceId,
        database: input.database,
        schema: normalizedSchema,
        table: input.table,
      });
      if (pendingFavoriteKeys.has(key)) return;

      const currentlyFavorite =
        input.currentlyFavorite ?? favoriteKeySet.has(key);
      setFavoriteMutationError(null);
      setPendingFavoriteKeys((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });

      try {
        if (currentlyFavorite) {
          await removeFavoriteTable({
            resourceId: input.resourceId,
            database: input.database,
            schema: normalizedSchema,
            table: input.table,
          });
          setFavorites((prev) =>
            prev.filter(
              (f) =>
                makeTableIdentityKey({
                  resourceId: f.resourceId,
                  database: f.database,
                  schema: f.schema,
                  table: f.table,
                }) !== key,
            ),
          );
          setSearchResult((prev) =>
            prev
              ? {
                  ...prev,
                  items: prev.items.map((item) =>
                    makeTableIdentityKey({
                      resourceId: item.targetId,
                      database: item.database,
                      schema: item.schema,
                      table: item.object,
                    }) === key
                      ? { ...item, isFavorite: false }
                      : item,
                  ),
                }
              : prev,
          );
          setErGraph((prev) =>
            prev &&
            prev.targetId === input.resourceId &&
            prev.database === input.database &&
            (prev.schema ?? "") === normalizedSchema
              ? {
                  ...prev,
                  nodes: prev.nodes.map((node) =>
                    node.table === input.table
                      ? { ...node, isFavorite: false }
                      : node,
                  ),
                }
              : prev,
          );
        } else {
          const added = await addFavoriteTable({
            resourceId: input.resourceId,
            database: input.database,
            schema: normalizedSchema,
            table: input.table,
          });
          const enriched: FavoriteTable = {
            ...added,
            resourceDisplayName:
              added.resourceDisplayName ||
              input.displayName ||
              targetById.get(input.resourceId)?.displayName,
            engine:
              added.engine ||
              input.engine ||
              targetById.get(input.resourceId)?.connectionContext.engine,
            environment:
              added.environment ||
              input.environment ||
              targetById.get(input.resourceId)?.connectionContext.environment,
          };
          setFavorites((prev) => {
            const exists = prev.some(
              (f) =>
                makeTableIdentityKey({
                  resourceId: f.resourceId,
                  database: f.database,
                  schema: f.schema,
                  table: f.table,
                }) === key,
            );
            return exists
              ? prev.map((f) =>
                  makeTableIdentityKey({
                    resourceId: f.resourceId,
                    database: f.database,
                    schema: f.schema,
                    table: f.table,
                  }) === key
                    ? enriched
                    : f,
                )
              : [enriched, ...prev];
          });
          setSearchResult((prev) =>
            prev
              ? {
                  ...prev,
                  items: prev.items.map((item) =>
                    makeTableIdentityKey({
                      resourceId: item.targetId,
                      database: item.database,
                      schema: item.schema,
                      table: item.object,
                    }) === key
                      ? { ...item, isFavorite: true }
                      : item,
                  ),
                }
              : prev,
          );
          setErGraph((prev) =>
            prev &&
            prev.targetId === input.resourceId &&
            prev.database === input.database &&
            (prev.schema ?? "") === normalizedSchema
              ? {
                  ...prev,
                  nodes: prev.nodes.map((node) =>
                    node.table === input.table
                      ? { ...node, isFavorite: true }
                      : node,
                  ),
                }
              : prev,
          );
        }
      } catch (err) {
        setFavoriteMutationError(toErrorDescriptor(err));
      } finally {
        setPendingFavoriteKeys((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    },
    [favoriteKeySet, pendingFavoriteKeys, targetById],
  );

  // Jump from Favorite or Search Inspector into Tab 2 ER Diagram
  const jumpToERGraph = useCallback(
    (input: {
      targetId: number;
      database: string;
      schema?: string;
      table?: string;
    }) => {
      const target = targetById.get(input.targetId);
      const nextSchema =
        input.schema?.trim() ||
        (target && isPostgresEngine(target.connectionContext.engine)
          ? defaultSchemaForTarget(target, input.database)
          : "");
      pinnedErSelectionRef.current = {
        targetId: input.targetId,
        database: input.database,
        schema: nextSchema,
      };
      setErTargetId(input.targetId);
      setErDatabase(input.database);
      setErSchema(nextSchema);
      setHighlightedTable(input.table ?? null);
      setActiveTab("er");
    },
    [targetById],
  );

  // Business note tags helpers
  function handleAddTag() {
    const cleaned = tagInput.trim();
    if (!cleaned) return;
    if (tagsDraft.length >= CATALOG_NOTE_MAX_TAGS) return;
    const bounded = Array.from(cleaned)
      .slice(0, CATALOG_NOTE_MAX_TAG_LENGTH)
      .join("");
    if (
      tagsDraft.some((existing) => existing.toLowerCase() === bounded.toLowerCase())
    ) {
      setTagInput("");
      return;
    }
    draftDirtyRef.current = true;
    setTagsDraft((prev) => [...prev, bounded]);
    setTagInput("");
    setNoteFeedback(null);
  }

  function handleRemoveTag(tagToRemove: string) {
    draftDirtyRef.current = true;
    setTagsDraft((prev) => prev.filter((tag) => tag !== tagToRemove));
    setNoteFeedback(null);
  }

  async function handleSaveNote() {
    if (!selectedItem || !canEditNotes || noteBusy) return;
    const trimmed = noteDraft.trim();
    if (!trimmed) {
      setNoteValidationError("empty");
      return;
    }
    if (Array.from(trimmed).length > CATALOG_NOTE_MAX_LENGTH) {
      setNoteValidationError("tooLong");
      return;
    }

    noteFetchAbortRef.current?.abort();
    noteFetchGenRef.current += 1;
    setNoteValidationError(null);
    setNoteError(null);
    setNoteFeedback(null);
    setNoteBusy("saving");

    const itemSnapshot = selectedItem;
    const itemNoteKey = makeNoteIdentityKey({
      resourceId: itemSnapshot.targetId,
      database: itemSnapshot.database,
      schema: itemSnapshot.schema,
      table: itemSnapshot.table,
      column: itemSnapshot.column,
    });

    try {
      const saved = await upsertCatalogNote({
        resourceId: itemSnapshot.targetId,
        database: itemSnapshot.database,
        schema: itemSnapshot.schema,
        table: itemSnapshot.table,
        column: itemSnapshot.column,
        businessNote: trimmed,
        tags: tagsDraft,
      });
      draftDirtyRef.current = false;
      setSelectedItem((prev) =>
        prev &&
        makeNoteIdentityKey({
          resourceId: prev.targetId,
          database: prev.database,
          schema: prev.schema,
          table: prev.table,
          column: prev.column,
        }) === itemNoteKey
          ? {
              ...prev,
              noteId: saved.id,
              businessNote: saved.businessNote,
              tags: saved.tags,
              updatedBy: saved.updatedByName || saved.updatedBy,
              updatedAt: saved.updatedAt,
            }
          : prev,
      );
      setNoteDraft(saved.businessNote);
      setTagsDraft(saved.tags);
      setRecentNotes((prev) => {
        const idx = prev.findIndex(
          (n) =>
            n.id === saved.id ||
            makeNoteIdentityKey({
              resourceId: n.resourceId,
              database: n.database,
              schema: n.schema,
              table: n.table,
              column: n.column,
            }) === itemNoteKey,
        );
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = saved;
          return next;
        }
        return [saved, ...prev];
      });
      setSearchResult((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((match) =>
                makeNoteIdentityKey({
                  resourceId: match.targetId,
                  database: match.database,
                  schema: match.schema,
                  table: match.object,
                  column: match.column,
                }) === itemNoteKey
                  ? {
                      ...match,
                      businessNote: saved.businessNote,
                      tags: saved.tags,
                    }
                  : match,
              ),
            }
          : prev,
      );
      setErGraph((prev) => {
        if (
          !prev ||
          prev.targetId !== itemSnapshot.targetId ||
          prev.database !== itemSnapshot.database ||
          (prev.schema ?? "") !== itemSnapshot.schema
        ) {
          return prev;
        }
        return {
          ...prev,
          nodes: prev.nodes.map((node) => {
            if (node.table !== itemSnapshot.table) return node;
            if (!itemSnapshot.column) {
              return {
                ...node,
                businessNote: saved.businessNote,
                tags: saved.tags,
              };
            }
            return {
              ...node,
              columns: node.columns.map((col) =>
                col.name === itemSnapshot.column
                  ? { ...col, businessNote: saved.businessNote }
                  : col,
              ),
            };
          }),
        };
      });
      setNoteFeedback("saved");
    } catch (err) {
      setNoteError({ action: "save", desc: toErrorDescriptor(err) });
    } finally {
      setNoteBusy(null);
    }
  }

  async function handleDeleteNote() {
    if (!selectedItem || !selectedItem.noteId || !canEditNotes || noteBusy) {
      return;
    }

    noteFetchAbortRef.current?.abort();
    noteFetchGenRef.current += 1;
    setNoteError(null);
    setNoteFeedback(null);
    setNoteBusy("deleting");

    const deletingId = selectedItem.noteId;
    const itemSnapshot = selectedItem;
    const itemNoteKey = makeNoteIdentityKey({
      resourceId: itemSnapshot.targetId,
      database: itemSnapshot.database,
      schema: itemSnapshot.schema,
      table: itemSnapshot.table,
      column: itemSnapshot.column,
    });

    try {
      await deleteCatalogNote(deletingId);
      draftDirtyRef.current = false;
      setSelectedItem((prev) =>
        prev &&
        makeNoteIdentityKey({
          resourceId: prev.targetId,
          database: prev.database,
          schema: prev.schema,
          table: prev.table,
          column: prev.column,
        }) === itemNoteKey
          ? {
              ...prev,
              noteId: null,
              businessNote: "",
              tags: [],
              updatedBy: undefined,
              updatedAt: undefined,
            }
          : prev,
      );
      setNoteDraft("");
      setTagsDraft([]);
      setRecentNotes((prev) => prev.filter((n) => n.id !== deletingId));
      setSearchResult((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((match) =>
                makeNoteIdentityKey({
                  resourceId: match.targetId,
                  database: match.database,
                  schema: match.schema,
                  table: match.object,
                  column: match.column,
                }) === itemNoteKey
                  ? { ...match, businessNote: undefined, tags: [] }
                  : match,
              ),
            }
          : prev,
      );
      setErGraph((prev) => {
        if (
          !prev ||
          prev.targetId !== itemSnapshot.targetId ||
          prev.database !== itemSnapshot.database ||
          (prev.schema ?? "") !== itemSnapshot.schema
        ) {
          return prev;
        }
        return {
          ...prev,
          nodes: prev.nodes.map((node) => {
            if (node.table !== itemSnapshot.table) return node;
            if (!itemSnapshot.column) {
              return { ...node, businessNote: "", tags: [] };
            }
            return {
              ...node,
              columns: node.columns.map((col) =>
                col.name === itemSnapshot.column
                  ? { ...col, businessNote: "" }
                  : col,
              ),
            };
          }),
        };
      });
      setNoteFeedback("deleted");
    } catch (err) {
      setNoteError({ action: "delete", desc: toErrorDescriptor(err) });
    } finally {
      setNoteBusy(null);
    }
  }

  // Load database options when ER target changes
  useEffect(() => {
    if (erTargetId <= 0) {
      setErDbOptions([]);
      return;
    }
    const controller = new AbortController();
    const target = targetById.get(erTargetId);

    void getSchemaDatabases(erTargetId, {
      page: 1,
      pageSize: 100,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        const names = (res.items ?? []).map((item) => item.name);
        setErDbOptions(names);
        const pinned = pinnedErSelectionRef.current;
        if (pinned && pinned.targetId === erTargetId && pinned.database) {
          return;
        }
        setErDatabase((cur) => {
          if (cur && names.includes(cur)) return cur;
          return (
            res.defaultDatabase ||
            names[0] ||
            defaultDatabaseForTarget(target) ||
            cur
          );
        });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        const fallback = defaultDatabaseForTarget(target);
        setErDbOptions(fallback ? [fallback] : []);
      });

    return () => controller.abort();
  }, [erTargetId, targetById]);

  // Load PostgreSQL schemas when ER target + database changes
  useEffect(() => {
    if (erTargetId <= 0 || !activeErIsPostgres || !erDatabase.trim()) {
      setErSchemaOptions([]);
      return;
    }
    const controller = new AbortController();
    const target = targetById.get(erTargetId);

    void getSchemaSchemas(erTargetId, {
      database: erDatabase.trim(),
      page: 1,
      pageSize: 100,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        const names = (res.items ?? []).map((item) => item.name);
        setErSchemaOptions(names);
        const pinned = pinnedErSelectionRef.current;
        if (pinned && pinned.targetId === erTargetId && pinned.schema) {
          return;
        }
        setErSchema((cur) => {
          if (cur && names.includes(cur)) return cur;
          return (
            defaultSchemaForTarget(target, erDatabase) || names[0] || "public"
          );
        });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setErSchemaOptions(["public"]);
      });

    return () => controller.abort();
  }, [erTargetId, activeErIsPostgres, erDatabase, targetById]);

  // Fetch ER graph whenever Tab 2 is active and target/database/schema are ready
  useEffect(() => {
    if (activeTab !== "er" || erTargetId <= 0) return;
    const trimmedDb = erDatabase.trim();
    const trimmedSchema = activeErIsPostgres ? erSchema.trim() || "public" : "";
    if (!trimmedDb && !activeErIsPostgres) return;

    erGraphAbortRef.current?.abort();
    const controller = new AbortController();
    erGraphAbortRef.current = controller;
    const gen = ++erGraphGenRef.current;

    setErLoading(true);
    setErError(null);
    setErHandoffError(false);

    void getDatabaseERGraph(
      erTargetId,
      {
        ...(trimmedDb ? { database: trimmedDb } : {}),
        ...(activeErIsPostgres ? { schema: trimmedSchema } : {}),
      },
      { signal: controller.signal },
    )
      .then((response) => {
        if (controller.signal.aborted || gen !== erGraphGenRef.current) return;
        setErGraph(response);
        setSelectedEdgeId((prev) =>
          prev && response.edges.some((e) => e.id === prev)
            ? prev
            : (response.edges[0]?.id ?? null),
        );
        if (
          pinnedErSelectionRef.current &&
          pinnedErSelectionRef.current.targetId === erTargetId
        ) {
          pinnedErSelectionRef.current = null;
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        if (gen !== erGraphGenRef.current) return;
        setErError(toErrorDescriptor(err));
      })
      .finally(() => {
        if (!controller.signal.aborted && gen === erGraphGenRef.current) {
          setErLoading(false);
        }
      });

    return () => controller.abort();
  }, [
    activeTab,
    erTargetId,
    erDatabase,
    erSchema,
    activeErIsPostgres,
    erReloadNonce,
  ]);

  const visibleErEdges = useMemo(() => {
    if (!erGraph) return [];
    return erGraph.edges.filter(
      (edge) => showInferred || edge.relationType === "foreign_key",
    );
  }, [erGraph, showInferred]);

  const erEdgeCounts = useMemo(() => {
    let fk = 0;
    let inferred = 0;
    for (const edge of erGraph?.edges ?? []) {
      if (edge.relationType === "foreign_key") fk += 1;
      else inferred += 1;
    }
    return { fk, inferred };
  }, [erGraph]);

  const selectedEdge: DatabaseEREdge | null = useMemo(() => {
    if (visibleErEdges.length === 0) return null;
    if (selectedEdgeId) {
      const exact = visibleErEdges.find((edge) => edge.id === selectedEdgeId);
      if (exact) return exact;
    }
    return visibleErEdges[0] ?? null;
  }, [visibleErEdges, selectedEdgeId]);

  const isErTableFavorite = useCallback(
    (table: string) => {
      if (!erGraph) return false;
      const key = makeTableIdentityKey({
        resourceId: erGraph.targetId,
        database: erGraph.database,
        schema: erGraph.schema,
        table,
      });
      if (favoriteKeySet.has(key)) return true;
      return Boolean(
        erGraph.nodes.find((n) => n.table === table)?.isFavorite,
      );
    },
    [erGraph, favoriteKeySet],
  );

  const isErTableFavoritePending = useCallback(
    (table: string) => {
      if (!erGraph) return false;
      return pendingFavoriteKeys.has(
        makeTableIdentityKey({
          resourceId: erGraph.targetId,
          database: erGraph.database,
          schema: erGraph.schema,
          table,
        }),
      );
    },
    [erGraph, pendingFavoriteKeys],
  );

  const handleErNodeToggleFavorite = useCallback(
    (table: string) => {
      if (!erGraph) return;
      const target = targetById.get(erGraph.targetId);
      void handleToggleFavorite({
        resourceId: erGraph.targetId,
        database: erGraph.database,
        schema: erGraph.schema,
        table,
        displayName: target?.displayName,
        engine: erGraph.engine || target?.connectionContext.engine,
        environment: target?.connectionContext.environment,
        currentlyFavorite: isErTableFavorite(table),
      });
    },
    [erGraph, targetById, handleToggleFavorite, isErTableFavorite],
  );

  function handleOpenJoinInWorkbench(edge: DatabaseEREdge) {
    if (!erGraph) return;
    const saved = savePendingQuerySql(edge.joinSqlSnippet, operatorScope, {
      targetId: erGraph.targetId,
      engine: erGraph.engine || null,
      database: erGraph.database || null,
      schema: erGraph.schema || null,
    });
    if (!saved) {
      setErHandoffError(true);
      return;
    }
    setErHandoffError(false);
    router.push(buildQueryWorkbenchHref(erGraph.targetId, erGraph.database));
  }

  async function handleCopyJoinSql(sql: string) {
    try {
      await navigator.clipboard.writeText(sql);
      setCopiedJoinSql(true);
      setTimeout(() => setCopiedJoinSql(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts.
    }
  }

  function handleTargetSelectChange(nextId: number) {
    const target = targetById.get(nextId);
    pinnedErSelectionRef.current = null;
    setErTargetId(nextId);
    const nextDb = defaultDatabaseForTarget(target);
    setErDatabase(nextDb);
    setErSchema(
      target && isPostgresEngine(target.connectionContext.engine)
        ? defaultSchemaForTarget(target, nextDb)
        : "",
    );
    setHighlightedTable(null);
    setErGraph(null);
    setSelectedEdgeId(null);
  }

  const noteCharCount = Array.from(noteDraft).length;
  const selectedItemFavoriteKey = selectedItem
    ? makeTableIdentityKey({
        resourceId: selectedItem.targetId,
        database: selectedItem.database,
        schema: selectedItem.schema,
        table: selectedItem.table,
      })
    : null;
  const isSelectedItemFavorite = selectedItemFavoriteKey
    ? favoriteKeySet.has(selectedItemFavoriteKey)
    : false;

  return (
    <div
      data-testid="data-dictionary-console"
      className="space-y-6 pb-8"
    >
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
      />

      {/* Favorite Tables Strip */}
      <section
        data-testid="favorite-tables-strip"
        aria-label={t("favorites.title")}
        className="rounded-xl border border-border bg-card p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Star
              className="size-4 fill-amber-400 text-amber-500"
              aria-hidden
            />
            <h2 className="text-sm font-semibold text-foreground">
              {t("favorites.title")}
            </h2>
            <Badge variant="secondary" className="text-[11px] tabular-nums">
              {t("favorites.count", { count: favorites.length })}
            </Badge>
          </div>
          {favoritesLoading ? (
            <Loader2
              className="size-3.5 animate-spin text-muted-foreground"
              aria-hidden
            />
          ) : null}
        </div>

        {favoritesError ? (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {renderDescriptorMessage(
              favoritesError,
              t("favorites.loadError"),
              tErrors,
            )}
          </p>
        ) : null}

        {favoriteMutationError ? (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {renderDescriptorMessage(
              favoriteMutationError,
              t("favorites.mutationError"),
              tErrors,
            )}
          </p>
        ) : null}

        {!favoritesLoading && favorites.length === 0 ? (
          <p className="mt-2 text-xs text-muted-foreground">
            {t("favorites.empty")}
          </p>
        ) : null}

        {favorites.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {favorites.map((fav) => {
              const key = makeTableIdentityKey({
                resourceId: fav.resourceId,
                database: fav.database,
                schema: fav.schema,
                table: fav.table,
              });
              const pending = pendingFavoriteKeys.has(key);
              const qualName = formatQualifiedTablePath(
                fav.database,
                fav.schema,
                fav.table,
              );
              const engineLabel = formatEngineLabel(fav.engine);
              return (
                <div
                  key={key}
                  data-testid={`favorite-chip-${fav.table}`}
                  className="flex items-center gap-2 rounded-lg border border-border bg-background/80 px-2.5 py-1.5 text-xs shadow-2xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Table2
                        className="size-3.5 shrink-0 text-primary"
                        aria-hidden
                      />
                      <span className="max-w-52 truncate font-mono font-semibold text-foreground">
                        {qualName}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 text-[10px] text-muted-foreground">
                      {fav.resourceDisplayName ? (
                        <span className="truncate">
                          {fav.resourceDisplayName}
                        </span>
                      ) : null}
                      {engineLabel ? (
                        <Badge
                          variant="outline"
                          className="h-4 px-1 py-0 text-[9px]"
                        >
                          {engineLabel}
                        </Badge>
                      ) : null}
                      {fav.environment ? <span>{fav.environment}</span> : null}
                    </div>
                  </div>
                  <div className="ml-1 flex items-center gap-1 border-l border-border/70 pl-2">
                    <Link
                      href={buildQueryWorkbenchHref(
                        fav.resourceId,
                        fav.database,
                      )}
                      data-testid={`favorite-open-query-${fav.table}`}
                      className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10"
                    >
                      <ExternalLink className="size-3" aria-hidden />
                      {t("favorites.openQuery")}
                    </Link>
                    <button
                      type="button"
                      data-testid={`favorite-open-er-${fav.table}`}
                      onClick={() =>
                        jumpToERGraph({
                          targetId: fav.resourceId,
                          database: fav.database,
                          schema: fav.schema,
                          table: fav.table,
                        })
                      }
                      className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <GitFork className="size-3" aria-hidden />
                      {t("favorites.openEr")}
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      data-testid={`favorite-unstar-${fav.table}`}
                      aria-label={t("favorites.unstar")}
                      onClick={() =>
                        void handleToggleFavorite({
                          resourceId: fav.resourceId,
                          database: fav.database,
                          schema: fav.schema,
                          table: fav.table,
                        })
                      }
                      className="inline-flex size-6 items-center justify-center rounded text-amber-500 transition-colors hover:bg-muted disabled:opacity-50"
                    >
                      <Star className="size-3.5 fill-current" aria-hidden />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </section>

      {/* Primary View Switcher Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SlidingSegmentedControl
          activeKey={activeTab}
          role="tablist"
          aria-label={t("tabs.ariaLabel")}
          data-testid="dictionary-tabs"
        >
          <button
            type="button"
            role="tab"
            data-segment-key="search"
            data-testid="dictionary-tab-search"
            aria-selected={activeTab === "search"}
            onClick={() => setActiveTab("search")}
            className={cn(
              "relative z-10 inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === "search"
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Search className="size-3.5" aria-hidden />
            {t("tabs.search")}
          </button>
          <button
            type="button"
            role="tab"
            data-segment-key="er"
            data-testid="dictionary-tab-er"
            aria-selected={activeTab === "er"}
            onClick={() => setActiveTab("er")}
            className={cn(
              "relative z-10 inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === "er"
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <GitFork className="size-3.5" aria-hidden />
            {t("tabs.erGraph")}
          </button>
        </SlidingSegmentedControl>
      </div>

      {/* TAB 1: GLOBAL DATA DICTIONARY SEARCH */}
      {activeTab === "search" ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(320px,1fr)]">
          {/* Left column: search bar + results / team glossary */}
          <div className="space-y-4">
            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3"
            >
              <div className="relative min-w-0 flex-1">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <Input
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder={t("search.placeholder")}
                  aria-label={t("tabs.search")}
                  data-testid="dictionary-search-input"
                  className="pl-9 pr-8"
                  maxLength={128}
                />
                {searchQuery ? (
                  <button
                    type="button"
                    aria-label={t("search.clear")}
                    data-testid="dictionary-search-clear"
                    onClick={() => setSearchQuery("")}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                ) : null}
              </div>
              <Button
                type="submit"
                size="sm"
                disabled={!searchQuery.trim() || searchLoading}
                data-testid="dictionary-search-submit"
              >
                {searchLoading ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden />
                ) : null}
                {t("search.submit")}
              </Button>
            </form>

            {searchQuery.trim().length === 1 && !submittedQuery ? (
              <p className="text-xs text-muted-foreground">
                {t("search.minHint")}
              </p>
            ) : null}

            {searchLoading ? (
              <div
                role="status"
                className="flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-6 text-sm text-muted-foreground"
              >
                <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
                {t("search.searching")}
              </div>
            ) : null}

            {searchError ? (
              <div
                role="alert"
                className="flex items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive"
              >
                <span>
                  {renderDescriptorMessage(
                    searchError,
                    t("search.error"),
                    tErrors,
                  )}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => executeSearch(searchQuery)}
                >
                  {t("search.retry")}
                </Button>
              </div>
            ) : null}

            {/* Live Search Results */}
            {!searchLoading && searchResult ? (
              <div
                data-testid="dictionary-search-results"
                className="space-y-3 rounded-xl border border-border bg-card p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5">
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">
                    {t("search.resultsCount", {
                      count: searchResult.items.length,
                    })}
                  </span>
                  {searchResult.truncated ? (
                    <span
                      role="status"
                      className="text-xs text-amber-700 dark:text-amber-300 tabular-nums"
                    >
                      {t("search.truncated", {
                        checked: searchResult.targetsChecked,
                        limit: searchResult.targetLimit,
                      })}
                    </span>
                  ) : null}
                </div>

                {searchResult.items.length === 0 ? (
                  <EmptyState
                    icon={<Search className="size-6" aria-hidden />}
                    title={t("search.noMatchesTitle")}
                    description={t("search.noMatchesDescription", {
                      query: submittedQuery,
                    })}
                  />
                ) : (
                  <ul className="divide-y divide-border/70">
                    {searchResult.items.map((match) => {
                      const rowKey = makeNoteIdentityKey({
                        resourceId: match.targetId,
                        database: match.database,
                        schema: match.schema,
                        table: match.object,
                        column: match.column,
                      });
                      const tableKey = makeTableIdentityKey({
                        resourceId: match.targetId,
                        database: match.database,
                        schema: match.schema,
                        table: match.object,
                      });
                      const isFav =
                        favoriteKeySet.has(tableKey) ||
                        Boolean(match.isFavorite);
                      const isFavPending = pendingFavoriteKeys.has(tableKey);
                      const isSelected =
                        selectedItem !== null &&
                        makeNoteIdentityKey({
                          resourceId: selectedItem.targetId,
                          database: selectedItem.database,
                          schema: selectedItem.schema,
                          table: selectedItem.table,
                          column: selectedItem.column,
                        }) === rowKey;
                      const qualified = formatQualifiedTablePath(
                        match.database,
                        match.schema,
                        match.object,
                        match.column,
                      );

                      return (
                        <li key={rowKey} className="py-2 first:pt-0 last:pb-0">
                          <div
                            data-testid={`dictionary-result-${match.object}${match.column ? `-${match.column}` : ""}`}
                            className={cn(
                              "flex items-start justify-between gap-3 rounded-lg border px-3 py-2.5 transition-colors",
                              isSelected
                                ? "border-primary bg-primary/5"
                                : "border-transparent hover:border-border hover:bg-muted/40",
                            )}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                selectDictionaryItem({
                                  targetId: match.targetId,
                                  displayName: match.displayName,
                                  engine: match.engine,
                                  environment: match.environment,
                                  database: match.database,
                                  schema: match.schema ?? "",
                                  table: match.object,
                                  column: match.column ?? "",
                                  kind: match.kind,
                                  comment: match.comment ?? "",
                                  businessNote: match.businessNote ?? "",
                                  tags: match.tags ?? [],
                                  noteId: null,
                                })
                              }
                              className="min-w-0 flex-1 text-left focus-visible:outline-none"
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                {match.column ? (
                                  <Columns3
                                    className="size-3.5 shrink-0 text-violet-600 dark:text-violet-400"
                                    aria-hidden
                                  />
                                ) : (
                                  <Table2
                                    className="size-3.5 shrink-0 text-primary"
                                    aria-hidden
                                  />
                                )}
                                <span className="break-all font-mono text-sm font-semibold text-foreground">
                                  {qualified}
                                </span>
                                <Badge
                                  variant="outline"
                                  className="h-4 px-1.5 text-[10px]"
                                >
                                  {match.column
                                    ? t("search.kindColumn")
                                    : match.kind === "view"
                                      ? t("search.kindView")
                                      : t("search.kindTable")}
                                </Badge>
                              </div>

                              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                                <span>{match.displayName}</span>
                                <span>·</span>
                                <span>{formatEngineLabel(match.engine)}</span>
                                {match.environment ? (
                                  <>
                                    <span>·</span>
                                    <span>{match.environment}</span>
                                  </>
                                ) : null}
                              </div>

                              {match.businessNote ? (
                                <p className="mt-1.5 text-xs text-foreground">
                                  <span className="mr-1.5 rounded bg-primary/10 px-1 py-0.5 text-[10px] font-medium text-primary">
                                    {t("search.businessNoteLabel")}
                                  </span>
                                  {match.businessNote}
                                </p>
                              ) : null}

                              {match.comment ? (
                                <p className="mt-1 text-xs text-muted-foreground">
                                  <span className="mr-1.5 rounded bg-muted px-1 py-0.5 text-[10px] font-medium">
                                    {t("search.sqlCommentLabel")}
                                  </span>
                                  {match.comment}
                                </p>
                              ) : null}

                              {match.tags && match.tags.length > 0 ? (
                                <div className="mt-1.5 flex flex-wrap gap-1">
                                  {match.tags.map((tag) => (
                                    <Badge
                                      key={tag}
                                      variant="secondary"
                                      className="h-4 px-1.5 text-[10px] font-normal"
                                    >
                                      {tag}
                                    </Badge>
                                  ))}
                                </div>
                              ) : null}
                            </button>

                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                disabled={isFavPending}
                                data-testid={`result-star-${match.object}${match.column ? `-${match.column}` : ""}`}
                                aria-label={
                                  isFav
                                    ? t("favorites.unstar")
                                    : t("favorites.star")
                                }
                                aria-pressed={isFav}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void handleToggleFavorite({
                                    resourceId: match.targetId,
                                    database: match.database,
                                    schema: match.schema,
                                    table: match.object,
                                    displayName: match.displayName,
                                    engine: match.engine,
                                    environment: match.environment,
                                    currentlyFavorite: isFav,
                                  });
                                }}
                                className={cn(
                                  "inline-flex size-7 items-center justify-center rounded-md border border-transparent transition-colors hover:bg-muted disabled:opacity-50",
                                  isFav
                                    ? "text-amber-500"
                                    : "text-muted-foreground hover:text-amber-500",
                                )}
                              >
                                <Star
                                  className={cn(
                                    "size-4",
                                    isFav && "fill-current",
                                  )}
                                  aria-hidden
                                />
                              </button>
                              <Link
                                href={buildQueryWorkbenchHref(
                                  match.targetId,
                                  match.database,
                                )}
                                onClick={(event) => event.stopPropagation()}
                                title={t("search.openInWorkbench")}
                                aria-label={t("search.openInWorkbench")}
                                className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-primary"
                              >
                                <ExternalLink className="size-3.5" aria-hidden />
                              </Link>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {searchResult.skipped.length > 0 ? (
                  <details className="border-t border-border/70 pt-2 text-xs text-muted-foreground">
                    <summary className="cursor-pointer tabular-nums hover:text-foreground">
                      {t("search.skippedSummary", {
                        count: searchResult.skipped.length,
                      })}
                    </summary>
                    <ul className="mt-1.5 space-y-1 pl-3">
                      {searchResult.skipped.map((item) => (
                        <li
                          key={JSON.stringify([item.targetId, item.database])}
                        >
                          {[
                            item.displayName,
                            item.database,
                            t(`search.skipReasons.${item.reason}`),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </div>
            ) : null}

            {/* Recent Team Business Glossary when search is empty */}
            {!searchLoading && !searchResult && !searchError ? (
              <div
                data-testid="dictionary-recent-notes"
                className="space-y-3 rounded-xl border border-border bg-card p-4"
              >
                <div className="space-y-0.5 border-b border-border/70 pb-3">
                  <div className="flex items-center gap-2">
                    <BookMarked
                      className="size-4 text-primary"
                      aria-hidden
                    />
                    <h3 className="text-sm font-semibold text-foreground">
                      {t("search.recentNotesTitle")}
                    </h3>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t("search.recentNotesSubtitle")}
                  </p>
                </div>

                {recentNotesLoading ? (
                  <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" aria-hidden />
                    {t("inspector.loadingNote")}
                  </div>
                ) : recentNotesError ? (
                  <p role="alert" className="text-xs text-destructive">
                    {renderDescriptorMessage(
                      recentNotesError,
                      t("search.recentNotesLoadError"),
                      tErrors,
                    )}
                  </p>
                ) : recentNotes.length === 0 ? (
                  <EmptyState
                    icon={<BookMarked className="size-6" aria-hidden />}
                    title={t("search.recentNotesEmptyTitle")}
                    description={t("search.recentNotesEmptyDescription")}
                  />
                ) : (
                  <ul className="divide-y divide-border/70">
                    {recentNotes.map((note) => {
                      const target = targetById.get(note.resourceId);
                      const qualified = formatQualifiedTablePath(
                        note.database,
                        note.schema,
                        note.table,
                        note.column,
                      );
                      const noteKey = makeNoteIdentityKey({
                        resourceId: note.resourceId,
                        database: note.database,
                        schema: note.schema,
                        table: note.table,
                        column: note.column,
                      });
                      const isSelected =
                        selectedItem !== null &&
                        makeNoteIdentityKey({
                          resourceId: selectedItem.targetId,
                          database: selectedItem.database,
                          schema: selectedItem.schema,
                          table: selectedItem.table,
                          column: selectedItem.column,
                        }) === noteKey;

                      return (
                        <li key={note.id} className="py-2 first:pt-0 last:pb-0">
                          <button
                            type="button"
                            data-testid={`recent-note-${note.id}`}
                            onClick={() =>
                              selectDictionaryItem({
                                targetId: note.resourceId,
                                displayName:
                                  note.resourceDisplayName ||
                                  target?.displayName ||
                                  `#${note.resourceId}`,
                                engine:
                                  note.engine ||
                                  target?.connectionContext.engine ||
                                  "mysql",
                                environment:
                                  note.environment ||
                                  target?.connectionContext.environment ||
                                  "",
                                database: note.database,
                                schema: note.schema,
                                table: note.table,
                                column: note.column,
                                kind: "table",
                                comment: "",
                                businessNote: note.businessNote,
                                tags: note.tags,
                                noteId: note.id,
                                updatedBy: note.updatedByName || note.updatedBy,
                                updatedAt: note.updatedAt,
                              })
                            }
                            className={cn(
                              "block w-full rounded-lg border px-3 py-2 text-left transition-colors",
                              isSelected
                                ? "border-primary bg-primary/5"
                                : "border-transparent hover:border-border hover:bg-muted/40",
                            )}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-mono text-xs font-semibold text-foreground">
                                {qualified}
                              </span>
                              <span className="text-[11px] text-muted-foreground">
                                {note.resourceDisplayName ||
                                  target?.displayName ||
                                  `#${note.resourceId}`}
                              </span>
                            </div>
                            <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                              {note.businessNote}
                            </p>
                            {note.tags.length > 0 ? (
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {note.tags.map((tag) => (
                                  <Badge
                                    key={tag}
                                    variant="secondary"
                                    className="h-4 px-1.5 text-[10px] font-normal"
                                  >
                                    {tag}
                                  </Badge>
                                ))}
                              </div>
                            ) : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : null}
          </div>

          {/* Right column: Dictionary Inspector & Business Note Editor */}
          <aside
            data-testid="dictionary-inspector"
            className="h-fit rounded-xl border border-border bg-card p-4"
          >
            {!selectedItem ? (
              <EmptyState
                icon={<BookMarked className="size-6" aria-hidden />}
                title={t("inspector.emptyTitle")}
                description={t("inspector.emptyDescription")}
              />
            ) : (
              <div className="space-y-4">
                <div className="space-y-2 border-b border-border/70 pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                        {t("inspector.title")}
                      </p>
                      <h3 className="mt-0.5 break-all font-mono text-sm font-semibold text-foreground">
                        {formatQualifiedTablePath(
                          selectedItem.database,
                          selectedItem.schema,
                          selectedItem.table,
                          selectedItem.column,
                        )}
                      </h3>
                    </div>
                    <button
                      type="button"
                      disabled={
                        selectedItemFavoriteKey
                          ? pendingFavoriteKeys.has(selectedItemFavoriteKey)
                          : false
                      }
                      data-testid="inspector-star-button"
                      aria-label={
                        isSelectedItemFavorite
                          ? t("favorites.unstar")
                          : t("favorites.star")
                      }
                      aria-pressed={isSelectedItemFavorite}
                      onClick={() =>
                        void handleToggleFavorite({
                          resourceId: selectedItem.targetId,
                          database: selectedItem.database,
                          schema: selectedItem.schema,
                          table: selectedItem.table,
                          displayName: selectedItem.displayName,
                          engine: selectedItem.engine,
                          environment: selectedItem.environment,
                        })
                      }
                      className={cn(
                        "inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-border transition-colors hover:bg-muted",
                        isSelectedItemFavorite
                          ? "text-amber-500"
                          : "text-muted-foreground hover:text-amber-500",
                      )}
                    >
                      <Star
                        className={cn(
                          "size-4",
                          isSelectedItemFavorite && "fill-current",
                        )}
                        aria-hidden
                      />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    <Badge variant="outline" className="text-[10px]">
                      {selectedItem.column
                        ? t("inspector.scopeColumn", {
                            column: selectedItem.column,
                          })
                        : t("inspector.scopeTable")}
                    </Badge>
                    <span>{selectedItem.displayName}</span>
                    {selectedItem.engine ? (
                      <Badge variant="secondary" className="text-[10px]">
                        {formatEngineLabel(selectedItem.engine)}
                      </Badge>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <Link
                      href={buildQueryWorkbenchHref(
                        selectedItem.targetId,
                        selectedItem.database,
                      )}
                      data-testid="inspector-open-query"
                      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
                    >
                      <ExternalLink className="size-3.5" aria-hidden />
                      {t("search.openInWorkbench")}
                    </Link>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 px-2.5 text-xs"
                      data-testid="inspector-open-er"
                      onClick={() =>
                        jumpToERGraph({
                          targetId: selectedItem.targetId,
                          database: selectedItem.database,
                          schema: selectedItem.schema,
                          table: selectedItem.table,
                        })
                      }
                    >
                      <GitFork className="mr-1.5 size-3.5" aria-hidden />
                      {t("search.viewInEr")}
                    </Button>
                  </div>
                </div>

                {selectedItem.comment ? (
                  <div className="rounded-lg border border-border/70 bg-muted/30 p-2.5 text-xs">
                    <p className="font-medium text-muted-foreground">
                      {t("search.sqlCommentLabel")}
                    </p>
                    <p className="mt-1 text-foreground">
                      {selectedItem.comment}
                    </p>
                  </div>
                ) : null}

                {noteLoading ? (
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" aria-hidden />
                    {t("inspector.loadingNote")}
                  </p>
                ) : null}

                {!canEditNotes ? (
                  <div className="space-y-3">
                    <div
                      data-testid="inspector-viewer-readonly"
                      className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
                    >
                      <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                      <span>{t("inspector.viewerReadOnly")}</span>
                    </div>
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-muted-foreground">
                        {t("inspector.noteLabel")}
                      </p>
                      <p className="rounded-lg border border-border bg-background/60 p-3 text-sm text-foreground whitespace-pre-wrap">
                        {selectedItem.businessNote || t("search.noNoteYet")}
                      </p>
                    </div>
                    {selectedItem.tags.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedItem.tags.map((tag) => (
                          <Badge key={tag} variant="secondary">
                            {tag}
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="dictionary-business-note"
                          className="text-xs font-medium text-foreground"
                        >
                          {t("inspector.noteLabel")}
                        </label>
                        <span
                          className={cn(
                            "text-[11px] tabular-nums",
                            noteCharCount > CATALOG_NOTE_MAX_LENGTH
                              ? "text-destructive"
                              : "text-muted-foreground",
                          )}
                        >
                          {t("inspector.charCount", {
                            current: noteCharCount,
                            max: CATALOG_NOTE_MAX_LENGTH,
                          })}
                        </span>
                      </div>
                      <Textarea
                        id="dictionary-business-note"
                        data-testid="inspector-note-textarea"
                        value={noteDraft}
                        onChange={(event) => {
                          draftDirtyRef.current = true;
                          setNoteDraft(event.target.value);
                          setNoteValidationError(null);
                          setNoteFeedback(null);
                        }}
                        placeholder={t("inspector.notePlaceholder")}
                        rows={4}
                        disabled={noteBusy !== null}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="dictionary-tag-input"
                        className="flex items-center gap-1.5 text-xs font-medium text-foreground"
                      >
                        <Tag className="size-3.5 text-muted-foreground" aria-hidden />
                        {t("inspector.tagsLabel")}
                      </label>
                      <div className="flex items-center gap-2">
                        <Input
                          id="dictionary-tag-input"
                          data-testid="inspector-tag-input"
                          value={tagInput}
                          onChange={(event) => setTagInput(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === ",") {
                              event.preventDefault();
                              handleAddTag();
                            }
                          }}
                          placeholder={t("inspector.tagPlaceholder", {
                            max: CATALOG_NOTE_MAX_TAGS,
                          })}
                          maxLength={CATALOG_NOTE_MAX_TAG_LENGTH}
                          disabled={
                            noteBusy !== null ||
                            tagsDraft.length >= CATALOG_NOTE_MAX_TAGS
                          }
                          className="h-8 text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          data-testid="inspector-add-tag"
                          onClick={handleAddTag}
                          disabled={
                            !tagInput.trim() ||
                            noteBusy !== null ||
                            tagsDraft.length >= CATALOG_NOTE_MAX_TAGS
                          }
                          className="h-8 shrink-0 px-2.5 text-xs"
                        >
                          <Plus className="mr-1 size-3.5" aria-hidden />
                          {t("inspector.addTag")}
                        </Button>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {t("inspector.tagsLimit", {
                          max: CATALOG_NOTE_MAX_TAGS,
                          len: CATALOG_NOTE_MAX_TAG_LENGTH,
                        })}
                      </p>
                      {tagsDraft.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {tagsDraft.map((tag) => (
                            <Badge
                              key={tag}
                              variant="secondary"
                              className="gap-1 pr-1 text-xs"
                            >
                              <span>{tag}</span>
                              <button
                                type="button"
                                aria-label={t("inspector.removeTag", { tag })}
                                disabled={noteBusy !== null}
                                onClick={() => handleRemoveTag(tag)}
                                className="rounded-full p-0.5 hover:bg-background/80"
                              >
                                <X className="size-3" aria-hidden />
                              </button>
                            </Badge>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    {noteValidationError ? (
                      <p role="alert" className="text-xs text-destructive">
                        {noteValidationError === "empty"
                          ? t("inspector.validationEmptyNote")
                          : t("inspector.validationTooLong", {
                              max: CATALOG_NOTE_MAX_LENGTH,
                            })}
                      </p>
                    ) : null}

                    {noteError ? (
                      <p role="alert" className="text-xs text-destructive">
                        {renderDescriptorMessage(
                          noteError.desc,
                          noteError.action === "save"
                            ? t("inspector.saveError")
                            : t("inspector.deleteError"),
                          tErrors,
                        )}
                      </p>
                    ) : null}

                    {noteFeedback ? (
                      <p
                        role="status"
                        data-testid="inspector-note-feedback"
                        className="text-xs font-medium text-emerald-700 dark:text-emerald-300"
                      >
                        {noteFeedback === "saved"
                          ? t("inspector.savedNotice")
                          : t("inspector.deletedNotice")}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        data-testid="inspector-save-note"
                        disabled={noteBusy !== null}
                        onClick={() => void handleSaveNote()}
                      >
                        {noteBusy === "saving" ? (
                          <Loader2
                            className="mr-1.5 size-3.5 animate-spin"
                            aria-hidden
                          />
                        ) : (
                          <Save className="mr-1.5 size-3.5" aria-hidden />
                        )}
                        {noteBusy === "saving"
                          ? t("inspector.saving")
                          : t("inspector.save")}
                      </Button>

                      {selectedItem.noteId ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          data-testid="inspector-delete-note"
                          disabled={noteBusy !== null}
                          onClick={() => void handleDeleteNote()}
                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          {noteBusy === "deleting" ? (
                            <Loader2
                              className="mr-1.5 size-3.5 animate-spin"
                              aria-hidden
                            />
                          ) : (
                            <Trash2 className="mr-1.5 size-3.5" aria-hidden />
                          )}
                          {noteBusy === "deleting"
                            ? t("inspector.deleting")
                            : t("inspector.delete")}
                        </Button>
                      ) : null}
                    </div>

                    {selectedItem.updatedBy ? (
                      <p className="text-[11px] text-muted-foreground">
                        {t("inspector.updatedBy", {
                          actor: selectedItem.updatedBy,
                        })}
                      </p>
                    ) : null}
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>
      ) : null}

      {/* TAB 2: DATABASE-WIDE ER DIAGRAM */}
      {activeTab === "er" ? (
        <div data-testid="dictionary-er-panel" className="space-y-4">
          {/* Controls bar */}
          <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4">
            <label className="min-w-52 flex-1 space-y-1 text-xs">
              <span className="font-medium text-muted-foreground">
                {t("er.targetLabel")}
              </span>
              <select
                data-testid="er-target-select"
                value={erTargetId > 0 ? String(erTargetId) : ""}
                disabled={targetsLoading || targets.length === 0}
                onChange={(event) => {
                  const nextId = Number(event.target.value);
                  if (Number.isSafeInteger(nextId) && nextId > 0) {
                    handleTargetSelectChange(nextId);
                  }
                }}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {targets.length === 0 ? (
                  <option value="">{t("er.selectTargetPlaceholder")}</option>
                ) : null}
                {targets.map((target) => (
                  <option
                    key={target.resourceId}
                    value={String(target.resourceId)}
                  >
                    {`${target.displayName} (${formatEngineLabel(target.connectionContext.engine)} · ${target.connectionContext.environment})`}
                  </option>
                ))}
              </select>
            </label>

            <label className="min-w-44 flex-1 space-y-1 text-xs">
              <span className="font-medium text-muted-foreground">
                {t("er.databaseLabel")}
              </span>
              {erDbOptions.length > 0 ? (
                <select
                  data-testid="er-database-select"
                  value={erDatabase}
                  onChange={(event) => {
                    pinnedErSelectionRef.current = null;
                    setErDatabase(event.target.value);
                    setHighlightedTable(null);
                  }}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 font-mono text-sm text-foreground shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {erDatabase && !erDbOptions.includes(erDatabase) ? (
                    <option value={erDatabase}>{erDatabase}</option>
                  ) : null}
                  {erDbOptions.map((db) => (
                    <option key={db} value={db}>
                      {db}
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  data-testid="er-database-input"
                  value={erDatabase}
                  onChange={(event) => {
                    pinnedErSelectionRef.current = null;
                    setErDatabase(event.target.value);
                  }}
                  placeholder={t("er.databasePlaceholder")}
                  className="h-9 font-mono text-sm"
                />
              )}
            </label>

            {activeErIsPostgres ? (
              <label className="min-w-36 space-y-1 text-xs">
                <span className="font-medium text-muted-foreground">
                  {t("er.schemaLabel")}
                </span>
                {erSchemaOptions.length > 0 ? (
                  <select
                    data-testid="er-schema-select"
                    value={erSchema || "public"}
                    onChange={(event) => {
                      pinnedErSelectionRef.current = null;
                      setErSchema(event.target.value);
                    }}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 font-mono text-sm text-foreground shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {erSchema && !erSchemaOptions.includes(erSchema) ? (
                      <option value={erSchema}>{erSchema}</option>
                    ) : null}
                    {erSchemaOptions.map((sc) => (
                      <option key={sc} value={sc}>
                        {sc}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    data-testid="er-schema-input"
                    value={erSchema}
                    onChange={(event) => {
                      pinnedErSelectionRef.current = null;
                      setErSchema(event.target.value);
                    }}
                    placeholder={t("er.schemaPlaceholder")}
                    className="h-9 font-mono text-sm"
                  />
                )}
              </label>
            ) : null}

            <div className="flex flex-wrap items-center gap-3 pb-1">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground select-none">
                <input
                  type="checkbox"
                  data-testid="er-toggle-inferred"
                  checked={showInferred}
                  onChange={(event) => setShowInferred(event.target.checked)}
                  className="size-3.5 accent-primary"
                />
                <span>{t("er.showInferred")}</span>
              </label>

              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="er-reload-button"
                disabled={erTargetId <= 0 || erLoading}
                onClick={() => setErReloadNonce((n) => n + 1)}
              >
                <RefreshCw
                  className={cn(
                    "mr-1.5 size-3.5",
                    erLoading && "animate-spin",
                  )}
                  aria-hidden
                />
                {t("er.reload")}
              </Button>
            </div>
          </div>

          {/* ER Graph Stats & Legend Bar */}
          {erGraph && !erLoading ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-muted/20 px-3.5 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary" className="tabular-nums">
                  {erGraph.truncated
                    ? t("er.statsTruncated", {
                        shown: erGraph.nodes.length,
                        total: erGraph.totalTables,
                      })
                    : t("er.statsTables", { shown: erGraph.nodes.length })}
                </Badge>
                <Badge
                  variant="outline"
                  className="border-blue-500/40 text-blue-700 dark:text-blue-300 tabular-nums"
                >
                  {t("er.statsFk", { count: erEdgeCounts.fk })}
                </Badge>
                <Badge
                  variant="outline"
                  className="border-amber-500/40 text-amber-700 dark:text-amber-300 tabular-nums"
                >
                  {t("er.statsInferred", { count: erEdgeCounts.inferred })}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-5 bg-blue-600 dark:bg-blue-400" />
                  {t("er.legendFk")}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-5 border-t-2 border-dashed border-amber-600 dark:border-amber-400" />
                  {t("er.legendInferred")}
                </span>
              </div>
            </div>
          ) : null}

          {/* ER States */}
          {targetsLoading ? (
            <div className="flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
              {t("er.loadingTargets")}
            </div>
          ) : targets.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-6">
              <EmptyState
                icon={<Database className="size-6" aria-hidden />}
                title={t("er.noTargetsTitle")}
                description={t("er.noTargetsDescription")}
              />
            </div>
          ) : !erDatabase.trim() && !activeErIsPostgres ? (
            <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
              {t("er.selectDatabasePrompt")}
            </div>
          ) : erLoading ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-10 text-sm text-muted-foreground"
            >
              <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
              {t("er.loadingGraph")}
            </div>
          ) : erError ? (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-4 text-sm text-destructive"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="size-4 shrink-0" aria-hidden />
                <span>
                  {renderDescriptorMessage(erError, t("er.loadError"), tErrors)}
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setErReloadNonce((n) => n + 1)}
              >
                {t("er.retry")}
              </Button>
            </div>
          ) : erGraph && erGraph.nodes.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-6">
              <EmptyState
                icon={<Table2 className="size-6" aria-hidden />}
                title={t("er.emptyGraphTitle")}
                description={t("er.emptyGraphDescription")}
              />
            </div>
          ) : erGraph ? (
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(320px,1fr)]">
              <Suspense
                fallback={
                  <div className="flex h-[520px] items-center justify-center gap-2 rounded-xl border border-border bg-muted/10 text-sm text-muted-foreground">
                    <Loader2
                      className="size-4 animate-spin text-primary"
                      aria-hidden
                    />
                    {t("er.loadingCanvas")}
                  </div>
                }
              >
                <LazyDatabaseERCanvas
                  graph={erGraph}
                  visibleEdges={visibleErEdges}
                  selectedEdgeId={selectedEdge?.id ?? null}
                  highlightedTable={highlightedTable}
                  isTableFavorite={isErTableFavorite}
                  isFavoritePending={isErTableFavoritePending}
                  onToggleFavorite={handleErNodeToggleFavorite}
                  onSelectEdge={(edge) => {
                    setSelectedEdgeId(edge.id);
                    setErHandoffError(false);
                  }}
                />
              </Suspense>

              {/* Relationships list + JOIN SQL handoff side panel */}
              <aside
                data-testid="er-edges-panel"
                className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4"
              >
                <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2.5">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <Sparkles className="size-4 text-primary" aria-hidden />
                    {t("er.edgesPanelTitle")}
                  </h3>
                  <Badge variant="secondary" className="text-[11px] tabular-nums">
                    {visibleErEdges.length}
                  </Badge>
                </div>

                {visibleErEdges.length === 0 ? (
                  <p
                    data-testid="er-no-edges"
                    className="py-4 text-xs text-muted-foreground"
                  >
                    {t("er.noEdges")}
                  </p>
                ) : (
                  <>
                    <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                      {visibleErEdges.map((edge) => {
                        const isSelected = selectedEdge?.id === edge.id;
                        const isInferred = edge.relationType === "inferred";
                        return (
                          <li key={edge.id}>
                            <button
                              type="button"
                              data-testid={`er-edge-item-${edge.id}`}
                              onClick={() => {
                                setSelectedEdgeId(edge.id);
                                setErHandoffError(false);
                              }}
                              className={cn(
                                "flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors",
                                isSelected
                                  ? "border-primary bg-primary/8"
                                  : "border-border/70 hover:border-border hover:bg-muted/40",
                              )}
                            >
                              <span className="min-w-0 truncate font-mono text-[11px] text-foreground">
                                {`${edge.sourceTable}.${edge.sourceColumn} → ${edge.targetTable}.${edge.targetColumn}`}
                              </span>
                              <Badge
                                variant="outline"
                                className={cn(
                                  "shrink-0 px-1.5 py-0 text-[10px]",
                                  isInferred
                                    ? "border-dashed border-amber-500/60 text-amber-700 dark:text-amber-300"
                                    : "border-blue-500/50 text-blue-700 dark:text-blue-300",
                                )}
                              >
                                {isInferred
                                  ? t("er.relationInferred")
                                  : t("er.relationFk")}
                              </Badge>
                            </button>
                          </li>
                        );
                      })}
                    </ul>

                    {selectedEdge ? (
                      <div
                        data-testid="er-join-preview"
                        className="space-y-2.5 border-t border-border/70 pt-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-foreground">
                            {t("er.joinPreviewTitle")}
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 px-2 text-[11px]"
                            onClick={() =>
                              void handleCopyJoinSql(
                                selectedEdge.joinSqlSnippet,
                              )
                            }
                          >
                            {copiedJoinSql ? (
                              <Check
                                className="mr-1 size-3 text-emerald-600"
                                aria-hidden
                              />
                            ) : (
                              <Copy className="mr-1 size-3" aria-hidden />
                            )}
                            {copiedJoinSql
                              ? t("er.copiedJoinSql")
                              : t("er.copyJoinSql")}
                          </Button>
                        </div>

                        <pre
                          data-testid="er-join-sql-snippet"
                          className="max-h-40 overflow-auto rounded-lg border border-border bg-muted/40 p-2.5 font-mono text-[11px] leading-relaxed text-foreground whitespace-pre-wrap"
                        >
                          {selectedEdge.joinSqlSnippet}
                        </pre>

                        {erHandoffError ? (
                          <p role="alert" className="text-xs text-destructive">
                            {t("er.handoffError")}
                          </p>
                        ) : null}

                        <Button
                          type="button"
                          size="sm"
                          data-testid="er-open-join-workbench"
                          className="w-full"
                          onClick={() =>
                            handleOpenJoinInWorkbench(selectedEdge)
                          }
                        >
                          <ExternalLink
                            className="mr-1.5 size-3.5"
                            aria-hidden
                          />
                          {t("er.openJoinInWorkbench")}
                        </Button>
                      </div>
                    ) : null}
                  </>
                )}
              </aside>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
