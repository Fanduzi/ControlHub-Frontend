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
  History,
  Loader2,
  Lock,
  Plus,
  Radar,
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
  CATALOG_NOTES_LIST_LIMIT,
  makeNoteIdentityKey,
  makeTableIdentityKey,
  type DatabaseEREdge,
  type DatabaseERGraphResponse,
  type DatabaseERNode,
  type FavoriteTable,
  type SchemaCatalogNote,
} from "@/types/data-dictionary";
import type {
  SchemaCatalogMatch,
  SchemaCatalogSearchResponse,
} from "@/types/query-schema";
import type { QueryTarget } from "@/types/query-target";

const LazyDatabaseERCanvas = lazy(() => import("./database-er-canvas"));
const LazyDataDictionaryPiiTab = lazy(
  () => import("./data-dictionary-pii-tab"),
);
const LazyDataDictionaryLifecyclePanel = lazy(
  () => import("./data-dictionary-lifecycle-panel"),
);

type DictionaryTab = "search" | "er" | "pii";
type InspectorPanelTab = "overview" | "lifecycle";

type TargetResolutionStatus =
  | "idle"
  | "resolving"
  | "resolved"
  | "unavailable"
  | "error";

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
  isFavorite?: boolean;
  updatedBy?: string;
  updatedAt?: string;
  provisionalScope?: boolean;
};

type PostgresScopeResolution =
  | {
      status: "resolved";
      normalized: SelectedDictionaryItem;
      identityChanged: boolean;
      changed: boolean;
    }
  | {
      status: "waiting_notes";
      normalized: SelectedDictionaryItem;
      changed: boolean;
    }
  | {
      status: "ambiguous";
      normalized: SelectedDictionaryItem;
      changed: boolean;
      candidateDatabases: string[];
      schemaName: string;
    }
  | {
      status: "no_enabled_connection";
      normalized: SelectedDictionaryItem;
      changed: boolean;
    };

type InspectorScopeState =
  | { status: "resolved" }
  | { status: "resolving" }
  | { status: "ambiguous"; candidateDatabases: string[]; schemaName: string }
  | { status: "no_enabled_connection" }
  | { status: "error" }
  | { status: "unavailable" };

type FavoriteMutationEntry =
  | { epoch: number; action: "add"; item: FavoriteTable }
  | { epoch: number; action: "remove" };

type NoteMutationEntry =
  | { epoch: number; action: "upsert"; item: SchemaCatalogNote }
  | { epoch: number; action: "delete"; noteId: number };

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

function enabledPostgresConnections(target?: QueryTarget) {
  if (!target || !isPostgresEngine(target.connectionContext.engine)) return [];
  return (target.connections ?? []).filter(
    (c) => c.enabled !== false && c.database.trim() !== "",
  );
}

function defaultDatabaseForTarget(target?: QueryTarget): string {
  if (!target) return "";
  if (isPostgresEngine(target.connectionContext.engine)) {
    const enabled = enabledPostgresConnections(target);
    return enabled[0]?.database.trim() ?? "";
  }
  const firstNamed = target.connections?.find(
    (c) => c.enabled !== false && c.database.trim() !== "",
  );
  return firstNamed?.database.trim() ?? "";
}

function defaultSchemaForTarget(
  target?: QueryTarget,
  dbName?: string,
): string {
  if (!target || !isPostgresEngine(target.connectionContext.engine)) return "";
  const trimmedDb = dbName?.trim() ?? "";
  const enabled = enabledPostgresConnections(target);
  if (trimmedDb) {
    const matched = enabled.find((c) => c.database.trim() === trimmedDb);
    if (matched) return matched.defaultSchema.trim() || "public";
  }
  const first = enabled.find((c) => c.defaultSchema.trim() !== "");
  return first?.defaultSchema.trim() || "public";
}

function sortTargets(list: QueryTarget[]): QueryTarget[] {
  return [...list].sort((a, b) => {
    const aReady = a.readiness === "ready" ? 0 : 1;
    const bReady = b.readiness === "ready" ? 0 : 1;
    if (aReady !== bReady) return aReady - bReady;
    return a.displayName.localeCompare(b.displayName);
  });
}

function mergeTargetIntoList(
  list: QueryTarget[],
  target: QueryTarget,
): QueryTarget[] {
  const existingIdx = list.findIndex((t) => t.resourceId === target.resourceId);
  if (existingIdx >= 0) {
    const next = [...list];
    next[existingIdx] = target;
    return sortTargets(next);
  }
  return sortTargets([...list, target]);
}

function buildQueryWorkbenchHref(
  targetId: number,
  database?: string | null,
  schema?: string | null,
): string {
  const params = new URLSearchParams({ targetId: String(targetId) });
  if (database?.trim()) {
    params.set("database", database.trim());
  }
  if (schema?.trim()) {
    params.set("schema", schema.trim());
  }
  return `/query?${params.toString()}`;
}

function buildTablePreviewSql(
  engine: string | null | undefined,
  database: string | null | undefined,
  schema: string | null | undefined,
  table: string,
): string {
  const cleanTable = table.trim();
  if (!cleanTable) return "";
  if (isPostgresEngine(engine)) {
    const q = (id: string) => `"${id.replaceAll('"', '""')}"`;
    const qualified = schema?.trim()
      ? `${q(schema.trim())}.${q(cleanTable)}`
      : q(cleanTable);
    return `SELECT * FROM ${qualified} LIMIT 50;`;
  }
  const q = (id: string) => `\`${id.replaceAll("`", "``")}\``;
  const qualified = database?.trim()
    ? `${q(database.trim())}.${q(cleanTable)}`
    : q(cleanTable);
  return `SELECT * FROM ${qualified} LIMIT 50;`;
}

function matchToSelectedItem(match: SchemaCatalogMatch): SelectedDictionaryItem {
  return {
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
    isFavorite: match.isFavorite,
  };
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

function resolveNormalizedPostgresSelection(
  item: SelectedDictionaryItem,
  target: QueryTarget | undefined,
  recentNotes: readonly SchemaCatalogNote[],
  recentNotesLoading: boolean,
): PostgresScopeResolution | null {
  if (!target) return null;
  const nextEngine = item.engine || target.connectionContext.engine || "";
  const nextEnvironment =
    item.environment || target.connectionContext.environment || "";
  const nextDisplayName =
    item.displayName === `#${item.targetId}` && target.displayName
      ? target.displayName
      : item.displayName;
  const metaChanged =
    nextEngine !== item.engine ||
    nextEnvironment !== item.environment ||
    nextDisplayName !== item.displayName;

  const schemaOnlyName =
    item.schema === "" && item.database !== ""
      ? item.database
      : item.database === "" && item.schema !== ""
        ? item.schema
        : null;

  if (
    schemaOnlyName !== null &&
    isPostgresEngine(target.connectionContext.engine)
  ) {
    const enabledConns = enabledPostgresConnections(target);
    const enabledDbByLower = new Map<string, string>();
    const enabledDbList: string[] = [];
    for (const conn of enabledConns) {
      const db = conn.database.trim();
      const lower = db.toLowerCase();
      if (db && !enabledDbByLower.has(lower)) {
        enabledDbByLower.set(lower, db);
        enabledDbList.push(db);
      }
    }

    if (enabledDbList.length === 0) {
      return {
        status: "no_enabled_connection",
        normalized: {
          ...item,
          displayName: target.displayName || nextDisplayName,
          engine: target.connectionContext.engine || nextEngine,
          environment: target.connectionContext.environment || nextEnvironment,
          provisionalScope: true,
        },
        changed: metaChanged || !item.provisionalScope,
      };
    }

    // Strictly restrict candidate recent notes to currently enabled PG connections.
    const matchingEnabledNotes = recentNotes.filter(
      (n) =>
        n.resourceId === item.targetId &&
        n.schema === schemaOnlyName &&
        n.table === item.table &&
        n.column === item.column &&
        enabledDbByLower.has(n.database.trim().toLowerCase()),
    );

    if (enabledDbList.length === 1) {
      const soleDb = enabledDbList[0];
      const matchedNote = matchingEnabledNotes.find(
        (n) => n.database.trim().toLowerCase() === soleDb.toLowerCase(),
      );
      return {
        status: "resolved",
        normalized: {
          ...item,
          displayName: target.displayName || nextDisplayName,
          engine: target.connectionContext.engine || nextEngine,
          environment: target.connectionContext.environment || nextEnvironment,
          database: soleDb,
          schema: schemaOnlyName,
          provisionalScope: false,
          ...(matchedNote
            ? {
                noteId: matchedNote.id,
                businessNote: matchedNote.businessNote,
                tags: matchedNote.tags,
                updatedBy: matchedNote.updatedByName,
                updatedAt: matchedNote.updatedAt,
              }
            : {}),
        },
        identityChanged: true,
        changed: true,
      };
    }

    if (recentNotesLoading) {
      return {
        status: "waiting_notes",
        normalized: {
          ...item,
          displayName: target.displayName || nextDisplayName,
          engine: target.connectionContext.engine || nextEngine,
          environment: target.connectionContext.environment || nextEnvironment,
          provisionalScope: true,
        },
        changed: metaChanged || !item.provisionalScope,
      };
    }

    const uniqueEnabledDbs = Array.from(
      new Set(
        matchingEnabledNotes.map(
          (n) => enabledDbByLower.get(n.database.trim().toLowerCase())!,
        ),
      ),
    );

    if (
      uniqueEnabledDbs.length === 1 &&
      recentNotes.length < CATALOG_NOTES_LIST_LIMIT
    ) {
      const resolvedDb = uniqueEnabledDbs[0];
      const matchedNote = matchingEnabledNotes[0];
      return {
        status: "resolved",
        normalized: {
          ...item,
          displayName: target.displayName || nextDisplayName,
          engine: target.connectionContext.engine || nextEngine,
          environment: target.connectionContext.environment || nextEnvironment,
          database: resolvedDb,
          schema: schemaOnlyName,
          provisionalScope: false,
          ...(matchedNote
            ? {
                noteId: matchedNote.id,
                businessNote: matchedNote.businessNote,
                tags: matchedNote.tags,
                updatedBy: matchedNote.updatedByName,
                updatedAt: matchedNote.updatedAt,
              }
            : {}),
        },
        identityChanged: true,
        changed: true,
      };
    }

    return {
      status: "ambiguous",
      normalized: {
        ...item,
        displayName: target.displayName || nextDisplayName,
        engine: target.connectionContext.engine || nextEngine,
        environment: target.connectionContext.environment || nextEnvironment,
        provisionalScope: true,
      },
      changed: metaChanged || !item.provisionalScope,
      candidateDatabases: enabledDbList,
      schemaName: schemaOnlyName,
    };
  }

  const clearingProvisional = Boolean(item.provisionalScope);
  if (!metaChanged && !clearingProvisional) {
    return {
      status: "resolved",
      normalized: item,
      identityChanged: false,
      changed: false,
    };
  }
  return {
    status: "resolved",
    normalized: {
      ...item,
      engine: nextEngine,
      environment: nextEnvironment,
      displayName: nextDisplayName,
      provisionalScope: false,
    },
    identityChanged: clearingProvisional,
    changed: true,
  };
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
  const urlNavKey = searchParams.toString();
  const rawUrlTab = searchParams.get("tab");
  const urlTab: DictionaryTab =
    rawUrlTab === "er" ? "er" : rawUrlTab === "pii" ? "pii" : "search";
  const urlQ = searchParams.get("q")?.trim() ?? "";
  const urlTargetId = parsePositiveDecimalInteger(
    searchParams.get("targetId") ?? undefined,
  );
  const urlDatabase = searchParams.get("database")?.trim() ?? "";
  const urlSchema = searchParams.get("schema")?.trim() ?? "";
  const urlTable = searchParams.get("table")?.trim() ?? "";
  const urlColumn = searchParams.get("column")?.trim() ?? "";
  const urlPanel: InspectorPanelTab =
    searchParams.get("panel") === "lifecycle" ? "lifecycle" : "overview";

  const [activeTab, setActiveTab] = useState<DictionaryTab>(urlTab);
  const [inspectorPanel, setInspectorPanel] =
    useState<InspectorPanelTab>(urlPanel);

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
  const [searchResultQuery, setSearchResultQuery] = useState("");
  const [urlSelectionNotFound, setUrlSelectionNotFound] = useState<
    string | null
  >(null);

  const [recentNotes, setRecentNotes] = useState<SchemaCatalogNote[]>([]);
  const [recentNotesLoading, setRecentNotesLoading] = useState(true);
  const [recentNotesError, setRecentNotesError] =
    useState<ErrorDescriptor | null>(null);

  // Tab 1: Selected item & note editor state
  const [selectedItem, setSelectedItem] =
    useState<SelectedDictionaryItem | null>(null);
  const [noteLoading, setNoteLoading] = useState(false);
  const [noteLoadError, setNoteLoadError] = useState<ErrorDescriptor | null>(
    null,
  );
  const [noteReadCapped, setNoteReadCapped] = useState(false);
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
  const [targetsError, setTargetsError] = useState<ErrorDescriptor | null>(
    null,
  );
  const [targetsReloadNonce, setTargetsReloadNonce] = useState(0);
  const [pinnedTargetId, setPinnedTargetId] = useState<number | null>(
    (urlTab === "er" || urlTab === "pii") && urlTargetId ? urlTargetId : null,
  );
  const [piiPinnedTargetId, setPiiPinnedTargetId] = useState<number | null>(
    urlTab === "pii" && urlTargetId ? urlTargetId : null,
  );
  const [targetResolutionStatus, setTargetResolutionStatus] =
    useState<TargetResolutionStatus>(
      (urlTab === "er" || urlTab === "pii") && urlTargetId
        ? "resolving"
        : "idle",
    );
  const [targetResolutionTargetId, setTargetResolutionTargetId] =
    useState<number>(
      (urlTab === "er" || urlTab === "pii") && urlTargetId ? urlTargetId : 0,
    );
  const [targetResolutionError, setTargetResolutionError] =
    useState<ErrorDescriptor | null>(null);
  const [targetResolutionNonce, setTargetResolutionNonce] = useState(0);
  const [nonErTargetById, setNonErTargetById] = useState<
    Map<number, QueryTarget>
  >(() => new Map());

  const [erTargetId, setErTargetId] = useState<number>(
    urlTab === "er" && urlTargetId ? urlTargetId : 0,
  );
  const [erDatabase, setErDatabase] = useState<string>(
    urlTab === "er" ? urlDatabase : "",
  );
  const [erSchema, setErSchema] = useState<string>(
    urlTab === "er" ? urlSchema : "",
  );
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
  const [focusedTables, setFocusedTables] = useState<string[]>(
    urlTab === "er" && urlTable ? [urlTable] : [],
  );
  const [erReloadNonce, setErReloadNonce] = useState(0);
  const [erHandoffError, setErHandoffError] = useState(false);
  const [copiedJoinSql, setCopiedJoinSql] = useState(false);

  // Refs for cancellation & race protection
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchGenRef = useRef(0);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastExecutedQueryRef = useRef<string>("");
  const searchResultRef = useRef<SchemaCatalogSearchResponse | null>(null);
  searchResultRef.current = searchResult;
  const searchResultQueryRef = useRef<string>("");
  searchResultQueryRef.current = searchResultQuery;
  const selectedItemRef = useRef<SelectedDictionaryItem | null>(null);
  selectedItemRef.current = selectedItem;

  const selectionGenRef = useRef(0);
  const noteFetchAbortRef = useRef<AbortController | null>(null);
  const noteFetchGenRef = useRef(0);
  const draftDirtyRef = useRef(false);

  const favoriteEpochRef = useRef(0);
  const favoriteMutationRef = useRef<Map<string, FavoriteMutationEntry>>(
    new Map(),
  );
  const noteMutationEpochRef = useRef(0);
  const noteMutationRef = useRef<Map<string, NoteMutationEntry>>(new Map());

  const erGraphAbortRef = useRef<AbortController | null>(null);
  const erGraphGenRef = useRef(0);
  const erManualInputDirtyRef = useRef(false);
  const showInferredRef = useRef(showInferred);
  showInferredRef.current = showInferred;
  const highlightedTableRef = useRef(highlightedTable);
  highlightedTableRef.current = highlightedTable;
  const pinnedTargetIdRef = useRef<number | null>(pinnedTargetId);
  pinnedTargetIdRef.current = pinnedTargetId;
  const pinnedErSelectionRef = useRef<{
    targetId: number;
    database: string;
    schema: string;
  } | null>(
    urlTab === "er" && urlTargetId
      ? { targetId: urlTargetId, database: urlDatabase, schema: urlSchema }
      : null,
  );
  const autoSelectUrlItemRef = useRef<{
    targetId: number;
    database: string;
    schema: string;
    table: string;
    column: string;
  } | null>(null);
  const prevUrlNavKeyRef = useRef<string | null>(null);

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

  const resolveTableIsFavorite = useCallback(
    (tableKey: string, itemFallbackFlag?: boolean): boolean => {
      const localMutation = favoriteMutationRef.current.get(tableKey);
      if (localMutation) {
        return localMutation.action === "add";
      }
      if (!favoritesLoading && !favoritesError) {
        return favoriteKeySet.has(tableKey);
      }
      return favoriteKeySet.has(tableKey) || Boolean(itemFallbackFlag);
    },
    [favoriteKeySet, favoritesLoading, favoritesError],
  );

  const targetById = useMemo(() => {
    const map = new Map<number, QueryTarget>();
    for (const target of targets) {
      map.set(target.resourceId, target);
    }
    return map;
  }, [targets]);
  const targetByIdRef = useRef(targetById);
  targetByIdRef.current = targetById;
  const nonErTargetByIdRef = useRef(nonErTargetById);
  nonErTargetByIdRef.current = nonErTargetById;
  const recentNotesRef = useRef(recentNotes);
  recentNotesRef.current = recentNotes;
  const recentNotesLoadingRef = useRef(recentNotesLoading);
  recentNotesLoadingRef.current = recentNotesLoading;

  const activeErTarget = useMemo(
    () => (erTargetId > 0 ? targetById.get(erTargetId) : undefined),
    [erTargetId, targetById],
  );
  const activeErIsPostgres = isPostgresEngine(
    activeErTarget?.connectionContext.engine,
  );

  // Load favorites and recent team notes on mount with mutation-epoch reconciliation
  useEffect(() => {
    const controller = new AbortController();

    const favStartEpoch = favoriteEpochRef.current;
    setFavoritesLoading(true);
    setFavoritesError(null);
    void listFavoriteTables({ signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        const byKey = new Map<string, FavoriteTable>();
        for (const fav of res.items) {
          byKey.set(
            makeTableIdentityKey({
              resourceId: fav.resourceId,
              database: fav.database,
              schema: fav.schema,
              table: fav.table,
            }),
            fav,
          );
        }
        const addedAfter: FavoriteTable[] = [];
        for (const [key, entry] of favoriteMutationRef.current.entries()) {
          if (entry.epoch <= favStartEpoch) continue;
          if (entry.action === "remove") {
            byKey.delete(key);
          } else {
            byKey.delete(key);
            addedAfter.push(entry.item);
          }
        }
        setFavorites([...addedAfter.reverse(), ...byKey.values()]);
      })
      .catch((err) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        setFavoritesError(toErrorDescriptor(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setFavoritesLoading(false);
      });

    const notesStartEpoch = noteMutationEpochRef.current;
    setRecentNotesLoading(true);
    setRecentNotesError(null);
    void listCatalogNotes({}, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        const byKey = new Map<string, SchemaCatalogNote>();
        for (const note of res.items) {
          byKey.set(
            makeNoteIdentityKey({
              resourceId: note.resourceId,
              database: note.database,
              schema: note.schema,
              table: note.table,
              column: note.column,
            }),
            note,
          );
        }
        const upsertedAfter: SchemaCatalogNote[] = [];
        for (const [key, entry] of noteMutationRef.current.entries()) {
          if (entry.epoch <= notesStartEpoch) continue;
          if (entry.action === "delete") {
            byKey.delete(key);
            for (const [k, v] of byKey.entries()) {
              if (v.id === entry.noteId) byKey.delete(k);
            }
          } else {
            byKey.delete(key);
            upsertedAfter.push(entry.item);
          }
        }
        setRecentNotes([...upsertedAfter.reverse(), ...byKey.values()]);
      })
      .catch((err) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        setRecentNotesError(toErrorDescriptor(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setRecentNotesLoading(false);
      });

    return () => controller.abort();
  }, []);

  // Load SQL query targets (supports retry; never silently replaces a pinned targetId)
  useEffect(() => {
    const controller = new AbortController();
    setTargetsLoading(true);
    setTargetsError(null);
    void getQueryTargets(
      { page: 1, pageSize: 100 },
      { signal: controller.signal },
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        const allPageItems = res.items ?? [];
        const nonErItems = allPageItems.filter(
          (item) => !isEREligibleTarget(item),
        );
        if (nonErItems.length > 0) {
          setNonErTargetById((prev) => {
            const next = new Map(prev);
            for (const item of nonErItems) {
              next.set(item.resourceId, item);
            }
            return next;
          });
        }
        const sqlTargets = sortTargets(allPageItems.filter(isEREligibleTarget));
        setTargets((prev) => {
          const merged = new Map<number, QueryTarget>();
          for (const item of sqlTargets) {
            merged.set(item.resourceId, item);
          }
          // Preserve explicitly resolved pinned or inspector targets from a later page.
          for (const keepId of [
            pinnedTargetIdRef.current,
            selectedItemRef.current?.targetId ?? null,
          ]) {
            if (keepId && !merged.has(keepId)) {
              const existingPinned = prev.find(
                (item) => item.resourceId === keepId,
              );
              if (existingPinned) {
                merged.set(existingPinned.resourceId, existingPinned);
              }
            }
          }
          return sortTargets(Array.from(merged.values()));
        });

        // Only default to the first eligible target on an unpinned visit.
        setErTargetId((prev) => {
          if (pinnedTargetIdRef.current !== null) {
            return prev > 0 ? prev : pinnedTargetIdRef.current;
          }
          if (prev > 0 && sqlTargets.some((item) => item.resourceId === prev)) {
            return prev;
          }
          if (sqlTargets.length > 0) {
            const first = sqlTargets[0];
            const defDb = defaultDatabaseForTarget(first);
            setErDatabase((curDb) => curDb || defDb);
            if (isPostgresEngine(first.connectionContext.engine)) {
              setErSchema(
                (curSchema) =>
                  curSchema || defaultSchemaForTarget(first, defDb),
              );
            } else {
              setErSchema("");
            }
            return first.resourceId;
          }
          return 0;
        });
      })
      .catch((err) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        setTargetsError(toErrorDescriptor(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setTargetsLoading(false);
      });

    return () => controller.abort();
  }, [targetsReloadNonce]);

  const selectedTargetId = selectedItem?.targetId ?? 0;

  // Resolve an explicitly pinned ER, PII, or Search inspector targetId (URL,
  // favorite, or inspector jump) via getQueryTargets({ targetId }) whenever it
  // is absent from the first page.
  useEffect(() => {
    const targetIdToResolve =
      activeTab === "er"
        ? erTargetId
        : activeTab === "pii" && role === "admin"
          ? (piiPinnedTargetId ?? 0)
          : activeTab === "search" && selectedTargetId > 0
            ? selectedTargetId
            : 0;
    if (targetIdToResolve <= 0) {
      setTargetResolutionTargetId(0);
      setTargetResolutionStatus("idle");
      setTargetResolutionError(null);
      return;
    }
    const existing = targetById.get(targetIdToResolve);
    if (existing) {
      setTargetResolutionTargetId(targetIdToResolve);
      setTargetResolutionStatus(
        isEREligibleTarget(existing) ? "resolved" : "unavailable",
      );
      setTargetResolutionError(null);
      if (activeTab === "er") {
        const pinned = pinnedErSelectionRef.current;
        if (pinned && pinned.targetId === targetIdToResolve) {
          const nextDb =
            pinned.database || defaultDatabaseForTarget(existing);
          if (nextDb) {
            setErDatabase((cur) => cur || nextDb);
          }
          if (isPostgresEngine(existing.connectionContext.engine)) {
            const nextSchema =
              pinned.schema || defaultSchemaForTarget(existing, nextDb);
            if (nextSchema) {
              setErSchema((cur) => cur || nextSchema);
            }
          } else {
            setErSchema("");
          }
        }
      }
      return;
    }
    if (activeTab === "search" && nonErTargetByIdRef.current.has(targetIdToResolve)) {
      setTargetResolutionTargetId(targetIdToResolve);
      setTargetResolutionStatus("resolved");
      setTargetResolutionError(null);
      return;
    }
    if (targetsLoading) {
      setTargetResolutionTargetId(targetIdToResolve);
      setTargetResolutionStatus("resolving");
      setTargetResolutionError(null);
      return;
    }

    const controller = new AbortController();
    setTargetResolutionTargetId(targetIdToResolve);
    setTargetResolutionStatus("resolving");
    setTargetResolutionError(null);
    void getQueryTargets(
      { targetId: targetIdToResolve },
      { signal: controller.signal },
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        const found = (res.items ?? []).find(
          (item) => item.resourceId === targetIdToResolve,
        );
        if (found && isEREligibleTarget(found)) {
          setTargets((prev) => mergeTargetIntoList(prev, found));
          if (activeTab === "er") {
            const pinned = pinnedErSelectionRef.current;
            const nextDb =
              (pinned?.targetId === targetIdToResolve ? pinned.database : "") ||
              defaultDatabaseForTarget(found);
            if (nextDb) {
              setErDatabase((cur) => cur || nextDb);
            }
            if (isPostgresEngine(found.connectionContext.engine)) {
              const nextSchema =
                (pinned?.targetId === targetIdToResolve ? pinned.schema : "") ||
                defaultSchemaForTarget(found, nextDb);
              if (nextSchema) {
                setErSchema((cur) => cur || nextSchema);
              }
            } else {
              setErSchema("");
            }
          }
          setTargetResolutionStatus("resolved");
        } else if (found && activeTab === "search") {
          setNonErTargetById((prev) => {
            const next = new Map(prev);
            next.set(found.resourceId, found);
            return next;
          });
          setTargetResolutionStatus("resolved");
        } else {
          setTargetResolutionStatus("unavailable");
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        setTargetResolutionStatus("error");
        setTargetResolutionError(toErrorDescriptor(err));
      });

    return () => controller.abort();
  }, [
    activeTab,
    erTargetId,
    piiPinnedTargetId,
    selectedTargetId,
    role,
    targetById,
    targetsLoading,
    targetResolutionNonce,
  ]);

  const clearSelectedItem = useCallback(() => {
    selectionGenRef.current += 1;
    noteFetchAbortRef.current?.abort();
    noteFetchGenRef.current += 1;
    draftDirtyRef.current = false;
    setSelectedItem(null);
    setNoteDraft("");
    setTagsDraft([]);
    setTagInput("");
    setNoteBusy(null);
    setNoteFeedback(null);
    setNoteValidationError(null);
    setNoteError(null);
    setNoteLoading(false);
    setNoteLoadError(null);
    setNoteReadCapped(false);
  }, []);

  // Select a dictionary entry and load its authoritative persisted note
  const selectDictionaryItem = useCallback(
    (
      item: SelectedDictionaryItem,
      options?: { preserveDirtyDraft?: boolean; deferNoteFetch?: boolean },
    ) => {
      const selGen = ++selectionGenRef.current;
      noteFetchAbortRef.current?.abort();
      const gen = ++noteFetchGenRef.current;

      const keepDraft = Boolean(
        options?.preserveDirtyDraft && draftDirtyRef.current,
      );
      if (!keepDraft) {
        draftDirtyRef.current = false;
        setNoteDraft(item.businessNote);
        setTagsDraft(item.tags);
        setTagInput("");
      }
      setSelectedItem(item);
      setNoteBusy(null);
      setNoteFeedback(null);
      setNoteValidationError(null);
      setNoteError(null);
      setNoteLoadError(null);
      setNoteReadCapped(false);

      if (options?.deferNoteFetch) {
        setNoteLoading(false);
        return;
      }

      const controller = new AbortController();
      noteFetchAbortRef.current = controller;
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
        if (
          controller.signal.aborted ||
          gen !== noteFetchGenRef.current ||
          selGen !== selectionGenRef.current
        ) {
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
          setNoteReadCapped(false);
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
                  updatedBy: exact.updatedByName,
                  updatedAt: exact.updatedAt,
                }
              : prev,
          );
          if (!draftDirtyRef.current) {
            setNoteDraft(exact.businessNote);
            setTagsDraft(exact.tags);
          }
        } else if (res.items.length >= CATALOG_NOTES_LIST_LIMIT) {
          // Response hit the 200-note cap without matching this entry; do not
          // falsely treat the note as missing or overwrite unverified state.
          setNoteReadCapped(true);
        } else {
          // Authoritative non-capped lookup returned no note (missing or externally deleted).
          setNoteReadCapped(false);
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
                  noteId: null,
                  businessNote: "",
                  tags: [],
                  updatedBy: undefined,
                  updatedAt: undefined,
                }
              : prev,
          );
          if (!draftDirtyRef.current) {
            setNoteDraft("");
            setTagsDraft([]);
          }
          setRecentNotes((prev) =>
            prev.filter(
              (n) =>
                makeNoteIdentityKey({
                  resourceId: n.resourceId,
                  database: n.database,
                  schema: n.schema,
                  table: n.table,
                  column: n.column,
                }) !== expectedKey,
            ),
          );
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
                    }) === expectedKey
                      ? { ...match, businessNote: undefined, tags: [] }
                      : match,
                  ),
                }
              : prev,
          );
        }
      })
      .catch((err) => {
        if (
          controller.signal.aborted ||
          isAbortError(err) ||
          gen !== noteFetchGenRef.current ||
          selGen !== selectionGenRef.current
        ) {
          return;
        }
        setNoteLoadError(toErrorDescriptor(err));
      })
      .finally(() => {
        if (
          !controller.signal.aborted &&
          gen === noteFetchGenRef.current &&
          selGen === selectionGenRef.current
        ) {
          setNoteLoading(false);
        }
      });
  }, []);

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
        searchGenRef.current += 1;
        lastExecutedQueryRef.current = "";
        setSubmittedQuery("");
        setSearchResult(null);
        setSearchResultQuery("");
        setSearchError(null);
        setSearchLoading(false);
        return;
      }

      const controller = new AbortController();
      searchAbortRef.current = controller;
      const gen = ++searchGenRef.current;
      lastExecutedQueryRef.current = trimmed;
      setSubmittedQuery(trimmed);
      setSearchResult(null);
      setSearchResultQuery("");
      setSearchError(null);
      setSearchLoading(true);

      void searchDataDictionary(trimmed, { signal: controller.signal })
        .then((response) => {
          if (controller.signal.aborted || gen !== searchGenRef.current) return;
          setSearchResult(response);
          setSearchResultQuery(trimmed);
          const pendingAutoSelect = autoSelectUrlItemRef.current;
          if (pendingAutoSelect) {
            autoSelectUrlItemRef.current = null;
            const matched = response.items.find(
              (m) =>
                m.targetId === pendingAutoSelect.targetId &&
                m.database === pendingAutoSelect.database &&
                (m.schema ?? "") === pendingAutoSelect.schema &&
                m.object === pendingAutoSelect.table &&
                (m.column ?? "") === pendingAutoSelect.column,
            );
            if (matched) {
              setUrlSelectionNotFound(null);
              selectDictionaryItem(matchToSelectedItem(matched));
            } else {
              clearSelectedItem();
              setUrlSelectionNotFound(
                formatQualifiedTablePath(
                  pendingAutoSelect.database,
                  pendingAutoSelect.schema,
                  pendingAutoSelect.table,
                  pendingAutoSelect.column,
                ),
              );
            }
          }
        })
        .catch((err) => {
          if (controller.signal.aborted || isAbortError(err)) return;
          if (gen !== searchGenRef.current) return;
          setSearchResult(null);
          setSearchResultQuery("");
          setSearchError(toErrorDescriptor(err));
        })
        .finally(() => {
          if (!controller.signal.aborted && gen === searchGenRef.current) {
            setSearchLoading(false);
          }
        });
    },
    [clearSelectedItem, selectDictionaryItem],
  );

  // Sync full URL deep-link intent (tab, q, targetId, database, schema, table, column)
  // on initial load and every subsequent navigation (Cmd+K, back/forward).
  useEffect(() => {
    if (prevUrlNavKeyRef.current === urlNavKey) return;
    const isInitialMount = prevUrlNavKeyRef.current === null;
    prevUrlNavKeyRef.current = urlNavKey;

    setActiveTab(urlTab);
    setUrlSelectionNotFound(null);

    if (urlTab === "pii") {
      autoSelectUrlItemRef.current = null;
      if (urlTargetId) {
        pinnedTargetIdRef.current = urlTargetId;
        setPinnedTargetId(urlTargetId);
        setPiiPinnedTargetId(urlTargetId);
        if (!targetByIdRef.current.has(urlTargetId)) {
          setTargetResolutionStatus("resolving");
          setTargetResolutionError(null);
        }
      } else {
        pinnedTargetIdRef.current = null;
        setPinnedTargetId(null);
        setPiiPinnedTargetId(null);
      }
      return;
    }

    if (urlTab === "er") {
      autoSelectUrlItemRef.current = null;
      setPiiPinnedTargetId(null);
      if (urlTargetId) {
        const target = targetByIdRef.current.get(urlTargetId);
        const nextDb = urlDatabase || defaultDatabaseForTarget(target);
        const nextSchema =
          urlSchema ||
          (target && isPostgresEngine(target.connectionContext.engine)
            ? defaultSchemaForTarget(target, nextDb)
            : "");
        pinnedTargetIdRef.current = urlTargetId;
        setPinnedTargetId(urlTargetId);
        pinnedErSelectionRef.current = {
          targetId: urlTargetId,
          database: urlDatabase,
          schema: urlSchema,
        };
        setErTargetId(urlTargetId);
        setErDatabase(nextDb);
        setErSchema(nextSchema);
        setHighlightedTable(urlTable || null);
        setFocusedTables(urlTable ? [urlTable] : []);
        setSelectedEdgeId(null);
        setErGraph(null);
        setErError(null);
      } else {
        pinnedTargetIdRef.current = null;
        setPinnedTargetId(null);
        pinnedErSelectionRef.current = null;
        setHighlightedTable(urlTable || null);
        setFocusedTables(urlTable ? [urlTable] : []);
        if (!isInitialMount) {
          setSelectedEdgeId(null);
        }
      }
      return;
    }

    // Tab === "search"
    setPiiPinnedTargetId(null);
    setInspectorPanel(urlPanel);
    const desiredSelection =
      urlTargetId && (urlDatabase || urlSchema) && urlTable
        ? {
            targetId: urlTargetId,
            database: urlDatabase,
            schema: urlSchema,
            table: urlTable,
            column: urlColumn,
          }
        : null;

    if (urlQ) {
      setSearchQuery(urlQ);
      const currentResult = searchResultRef.current;
      const alreadyLoadedForTerm =
        lastExecutedQueryRef.current === urlQ &&
        currentResult !== null &&
        searchResultQueryRef.current === urlQ;

      if (alreadyLoadedForTerm) {
        if (desiredSelection) {
          const matched = currentResult.items.find(
            (m) =>
              m.targetId === desiredSelection.targetId &&
              m.database === desiredSelection.database &&
              (m.schema ?? "") === desiredSelection.schema &&
              m.object === desiredSelection.table &&
              (m.column ?? "") === desiredSelection.column,
          );
          if (matched) {
            autoSelectUrlItemRef.current = null;
            selectDictionaryItem(matchToSelectedItem(matched));
          } else {
            clearSelectedItem();
            autoSelectUrlItemRef.current = desiredSelection;
            executeSearch(urlQ);
          }
        } else {
          autoSelectUrlItemRef.current = null;
        }
      } else {
        autoSelectUrlItemRef.current = desiredSelection;
        if (desiredSelection) {
          const cur = selectedItemRef.current;
          const matchesCurrent =
            cur !== null &&
            cur.targetId === desiredSelection.targetId &&
            cur.database === desiredSelection.database &&
            cur.schema === desiredSelection.schema &&
            cur.table === desiredSelection.table &&
            cur.column === desiredSelection.column;
          if (!matchesCurrent) {
            clearSelectedItem();
          }
        }
        executeSearch(urlQ);
      }
    } else {
      autoSelectUrlItemRef.current = null;
      if (!isInitialMount) {
        setSearchQuery("");
      }
      if (desiredSelection) {
        const target =
          targetByIdRef.current.get(desiredSelection.targetId) ??
          nonErTargetByIdRef.current.get(desiredSelection.targetId);
        const isProvisionalLink =
          desiredSelection.schema === "" || desiredSelection.database === "";
        const initialItem: SelectedDictionaryItem = {
          targetId: desiredSelection.targetId,
          displayName: target?.displayName ?? `#${desiredSelection.targetId}`,
          engine: target?.connectionContext.engine ?? "",
          environment: target?.connectionContext.environment ?? "",
          database: desiredSelection.database,
          schema: desiredSelection.schema,
          table: desiredSelection.table,
          column: desiredSelection.column,
          kind: "table",
          comment: "",
          businessNote: "",
          tags: [],
          noteId: null,
          provisionalScope: isProvisionalLink,
        };
        const resolved = resolveNormalizedPostgresSelection(
          initialItem,
          target,
          recentNotesRef.current,
          recentNotesLoadingRef.current,
        );
        if (resolved && resolved.status === "resolved") {
          selectDictionaryItem(resolved.normalized);
        } else {
          selectDictionaryItem(resolved?.normalized ?? initialItem, {
            deferNoteFetch: isProvisionalLink,
          });
        }
      }
    }
  }, [
    urlNavKey,
    urlTab,
    urlQ,
    urlTargetId,
    urlDatabase,
    urlSchema,
    urlTable,
    urlColumn,
    urlPanel,
    clearSelectedItem,
    executeSearch,
    selectDictionaryItem,
  ]);

  // Enrich deep-linked selection once async target discovery & recent notes complete
  // so engine, display name, and PostgreSQL (database, schema) identity align with
  // left-list rows and hydrate persisted business notes cleanly without discarding
  // any dirty draft or guessing among ambiguous PostgreSQL connections.
  useEffect(() => {
    if (!selectedItem) return;
    const target =
      targetById.get(selectedItem.targetId) ??
      nonErTargetById.get(selectedItem.targetId);
    if (!target) return;
    const resolved = resolveNormalizedPostgresSelection(
      selectedItem,
      target,
      recentNotes,
      recentNotesLoading,
    );
    if (!resolved || !resolved.changed) return;
    if (resolved.status === "resolved" && resolved.identityChanged) {
      selectDictionaryItem(resolved.normalized, { preserveDirtyDraft: true });
      return;
    }
    setSelectedItem(resolved.normalized);
  }, [
    selectedItem,
    targetById,
    nonErTargetById,
    recentNotes,
    recentNotesLoading,
    selectDictionaryItem,
  ]);

  // Debounced live search when typing >= 2 chars; invalidate in-flight searches
  // and clear stale rows whenever the term changes or drops below 2 chars.
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }

    if (!trimmed) {
      searchAbortRef.current?.abort();
      searchGenRef.current += 1;
      lastExecutedQueryRef.current = "";
      setSubmittedQuery("");
      setSearchResult(null);
      setSearchResultQuery("");
      setSearchError(null);
      setSearchLoading(false);
      return;
    }

    if (trimmed === lastExecutedQueryRef.current) {
      return;
    }

    // Term changed: cancel any in-flight search for the previous term immediately.
    searchAbortRef.current?.abort();
    searchGenRef.current += 1;
    setSearchLoading(false);

    if (trimmed.length < 2) {
      lastExecutedQueryRef.current = "";
      setSubmittedQuery("");
      setSearchResult(null);
      setSearchResultQuery("");
      setSearchError(null);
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

  const handleTabChange = useCallback(
    (nextTab: DictionaryTab) => {
      if (nextTab === "pii" && pinnedTargetIdRef.current) {
        setPiiPinnedTargetId(pinnedTargetIdRef.current);
      } else if (
        nextTab === "er" &&
        pinnedTargetIdRef.current &&
        erTargetId <= 0
      ) {
        setErTargetId(pinnedTargetIdRef.current);
      }
      setActiveTab(nextTab);
      const params = new URLSearchParams(searchParams.toString());
      params.set("tab", nextTab);
      const nextQs = params.toString();
      prevUrlNavKeyRef.current = nextQs;
      router.replace(`/databases/dictionary?${nextQs}`);
    },
    [erTargetId, router, searchParams],
  );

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
        input.currentlyFavorite ?? resolveTableIsFavorite(key);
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
          const epoch = ++favoriteEpochRef.current;
          favoriteMutationRef.current.set(key, { epoch, action: "remove" });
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
          setSelectedItem((prev) =>
            prev &&
            makeTableIdentityKey({
              resourceId: prev.targetId,
              database: prev.database,
              schema: prev.schema,
              table: prev.table,
            }) === key
              ? { ...prev, isFavorite: false }
              : prev,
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
              targetById.get(input.resourceId)?.displayName ||
              "",
            engine:
              added.engine ||
              input.engine ||
              targetById.get(input.resourceId)?.connectionContext.engine ||
              "",
            environment:
              added.environment ||
              input.environment ||
              targetById.get(input.resourceId)?.connectionContext.environment ||
              "",
            createdAt: added.createdAt || "",
          };
          const epoch = ++favoriteEpochRef.current;
          favoriteMutationRef.current.set(key, {
            epoch,
            action: "add",
            item: enriched,
          });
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
          setSelectedItem((prev) =>
            prev &&
            makeTableIdentityKey({
              resourceId: prev.targetId,
              database: prev.database,
              schema: prev.schema,
              table: prev.table,
            }) === key
              ? { ...prev, isFavorite: true }
              : prev,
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
    [pendingFavoriteKeys, resolveTableIsFavorite, targetById],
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
      const trimmedDatabase = input.database.trim();
      const nextSchema =
        input.schema?.trim() ||
        (target && isPostgresEngine(target.connectionContext.engine)
          ? defaultSchemaForTarget(target, trimmedDatabase)
          : "");
      const trimmedTable = input.table?.trim() ?? "";
      pinnedTargetIdRef.current = input.targetId;
      setPinnedTargetId(input.targetId);
      setPiiPinnedTargetId(null);
      pinnedErSelectionRef.current = {
        targetId: input.targetId,
        database: trimmedDatabase,
        schema: nextSchema,
      };
      setErTargetId(input.targetId);
      setErDatabase(trimmedDatabase);
      setErSchema(nextSchema);
      setHighlightedTable(trimmedTable || null);
      setFocusedTables(trimmedTable ? [trimmedTable] : []);
      setSelectedEdgeId(null);
      setErGraph(null);
      setErError(null);
      setErHandoffError(false);
      setActiveTab("er");

      const params = new URLSearchParams(searchParams.toString());
      params.set("tab", "er");
      params.set("targetId", String(input.targetId));
      if (trimmedDatabase) {
        params.set("database", trimmedDatabase);
      } else {
        params.delete("database");
      }
      if (nextSchema) {
        params.set("schema", nextSchema);
      } else {
        params.delete("schema");
      }
      if (trimmedTable) {
        params.set("table", trimmedTable);
      } else {
        params.delete("table");
      }
      params.delete("column");
      const nextQs = params.toString();
      prevUrlNavKeyRef.current = nextQs;
      router.replace(`/databases/dictionary?${nextQs}`);
    },
    [router, searchParams, targetById],
  );

  const inspectorScopeState = useMemo<InspectorScopeState>(() => {
    if (!selectedItem || !selectedItem.provisionalScope) {
      return { status: "resolved" };
    }
    const target =
      targetById.get(selectedItem.targetId) ??
      nonErTargetById.get(selectedItem.targetId);
    if (!target) {
      const directLookupSettled =
        !targetsLoading &&
        targetResolutionTargetId === selectedItem.targetId &&
        (targetResolutionStatus === "resolved" ||
          targetResolutionStatus === "unavailable" ||
          targetResolutionStatus === "error");
      if (!directLookupSettled) {
        return { status: "resolving" };
      }
      if (targetResolutionStatus === "error" || targetsError !== null) {
        return { status: "error" };
      }
      return { status: "unavailable" };
    }
    const resolved = resolveNormalizedPostgresSelection(
      selectedItem,
      target,
      recentNotes,
      recentNotesLoading,
    );
    if (!resolved) return { status: "resolving" };
    if (resolved.status === "waiting_notes") {
      return { status: "resolving" };
    }
    if (resolved.status === "ambiguous") {
      return {
        status: "ambiguous",
        candidateDatabases: resolved.candidateDatabases,
        schemaName: resolved.schemaName,
      };
    }
    if (resolved.status === "no_enabled_connection") {
      return { status: "no_enabled_connection" };
    }
    // Resolved, awaiting enrichment effect commit to clear provisionalScope.
    return { status: "resolving" };
  }, [
    selectedItem,
    targetById,
    nonErTargetById,
    targetsLoading,
    targetsError,
    targetResolutionTargetId,
    targetResolutionStatus,
    recentNotes,
    recentNotesLoading,
  ]);
  const noteScopeBlocked = inspectorScopeState.status !== "resolved";

  function handleSelectDisambiguatedDatabase(
    databaseName: string,
    schemaName: string,
  ) {
    if (!selectedItem) return;
    const matchedNote = recentNotes.find(
      (n) =>
        n.resourceId === selectedItem.targetId &&
        n.database.trim().toLowerCase() === databaseName.trim().toLowerCase() &&
        n.schema === schemaName &&
        n.table === selectedItem.table &&
        n.column === selectedItem.column,
    );
    selectDictionaryItem(
      {
        ...selectedItem,
        database: databaseName,
        schema: schemaName,
        provisionalScope: false,
        ...(matchedNote
          ? {
              noteId: matchedNote.id,
              businessNote: matchedNote.businessNote,
              tags: matchedNote.tags,
              updatedBy: matchedNote.updatedByName,
              updatedAt: matchedNote.updatedAt,
            }
          : {}),
      },
      { preserveDirtyDraft: true },
    );
  }

  // Business note tags helpers
  function handleAddTag() {
    if (noteScopeBlocked || noteLoadError || noteReadCapped) return;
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
    if (noteScopeBlocked || noteLoadError || noteReadCapped) return;
    draftDirtyRef.current = true;
    setTagsDraft((prev) => prev.filter((tag) => tag !== tagToRemove));
    setNoteFeedback(null);
  }

  async function handleSaveNote() {
    if (
      !selectedItem ||
      !canEditNotes ||
      noteScopeBlocked ||
      noteBusy ||
      noteLoadError ||
      noteReadCapped
    ) {
      return;
    }
    const trimmed = noteDraft.trim();
    if (!trimmed) {
      setNoteValidationError("empty");
      return;
    }
    if (Array.from(trimmed).length > CATALOG_NOTE_MAX_LENGTH) {
      setNoteValidationError("tooLong");
      return;
    }

    const capturedGen = selectionGenRef.current;
    noteFetchAbortRef.current?.abort();
    noteFetchGenRef.current += 1;
    setNoteLoading(false);
    setNoteLoadError(null);
    setNoteReadCapped(false);
    setNoteValidationError(null);
    setNoteError(null);
    setNoteFeedback(null);
    setNoteBusy("saving");

    const itemSnapshot = selectedItem;
    const tagsSnapshot = [...tagsDraft];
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
        tags: tagsSnapshot,
      });
      const mutEpoch = ++noteMutationEpochRef.current;
      noteMutationRef.current.set(itemNoteKey, {
        epoch: mutEpoch,
        action: "upsert",
        item: saved,
      });

      // Always update background stores by full object key so saved data is
      // never lost even if the operator switched selections while PUT was in flight.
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

      // Guard ALL inspector fields against stale selection generation (including A -> B -> A).
      if (selectionGenRef.current === capturedGen) {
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
                updatedBy: saved.updatedByName,
                updatedAt: saved.updatedAt,
              }
            : prev,
        );
        setNoteDraft(saved.businessNote);
        setTagsDraft(saved.tags);
        setNoteFeedback("saved");
      }
    } catch (err) {
      if (selectionGenRef.current === capturedGen) {
        setNoteError({ action: "save", desc: toErrorDescriptor(err) });
      }
    } finally {
      if (selectionGenRef.current === capturedGen) {
        setNoteBusy(null);
      }
    }
  }

  async function handleDeleteNote() {
    if (
      !selectedItem ||
      !selectedItem.noteId ||
      !canEditNotes ||
      noteScopeBlocked ||
      noteBusy ||
      noteLoadError ||
      noteReadCapped
    ) {
      return;
    }

    const capturedGen = selectionGenRef.current;
    noteFetchAbortRef.current?.abort();
    noteFetchGenRef.current += 1;
    setNoteLoading(false);
    setNoteLoadError(null);
    setNoteReadCapped(false);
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
      const mutEpoch = ++noteMutationEpochRef.current;
      noteMutationRef.current.set(itemNoteKey, {
        epoch: mutEpoch,
        action: "delete",
        noteId: deletingId,
      });

      setRecentNotes((prev) =>
        prev.filter(
          (n) =>
            n.id !== deletingId &&
            makeNoteIdentityKey({
              resourceId: n.resourceId,
              database: n.database,
              schema: n.schema,
              table: n.table,
              column: n.column,
            }) !== itemNoteKey,
        ),
      );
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

      if (selectionGenRef.current === capturedGen) {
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
        setNoteFeedback("deleted");
      }
    } catch (err) {
      if (selectionGenRef.current === capturedGen) {
        setNoteError({ action: "delete", desc: toErrorDescriptor(err) });
      }
    } finally {
      if (selectionGenRef.current === capturedGen) {
        setNoteBusy(null);
      }
    }
  }

  // Load database options ONLY when ER tab is active and target metadata is known.
  // PostgreSQL uses enabled target.connections; MySQL/TiDB use /schema/databases.
  useEffect(() => {
    if (activeTab !== "er" || erTargetId <= 0 || !activeErTarget) {
      if (erTargetId <= 0 || !activeErTarget) {
        setErDbOptions([]);
      }
      return;
    }

    if (isPostgresEngine(activeErTarget.connectionContext.engine)) {
      const pgConns = enabledPostgresConnections(activeErTarget);
      const pgDbs = Array.from(new Set(pgConns.map((c) => c.database.trim())));
      setErDbOptions(pgDbs);
      const pinned = pinnedErSelectionRef.current;
      if (pinned && pinned.targetId === erTargetId && pinned.database) {
        if (pgDbs.length === 0 || pgDbs.includes(pinned.database)) {
          return;
        }
      }
      setErDatabase((cur) => {
        if (cur && pgDbs.includes(cur)) return cur;
        const nextDb = pgDbs[0] ?? "";
        if (nextDb !== cur) {
          setErSchema(
            nextDb ? defaultSchemaForTarget(activeErTarget, nextDb) : "",
          );
        }
        return nextDb;
      });
      return;
    }

    const controller = new AbortController();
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
            defaultDatabaseForTarget(activeErTarget) ||
            cur
          );
        });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        const fallback = defaultDatabaseForTarget(activeErTarget);
        setErDbOptions(fallback ? [fallback] : []);
      });

    return () => controller.abort();
  }, [activeTab, erTargetId, activeErTarget]);

  // Load PostgreSQL schemas ONLY when ER tab is active and PG target + database are ready
  useEffect(() => {
    if (
      activeTab !== "er" ||
      erTargetId <= 0 ||
      !activeErTarget ||
      !activeErIsPostgres ||
      !erDatabase.trim()
    ) {
      if (!activeErIsPostgres || !erDatabase.trim()) {
        setErSchemaOptions([]);
      }
      return;
    }
    const controller = new AbortController();
    const target = activeErTarget;
    const trimmedDb = erDatabase.trim();

    void getSchemaSchemas(erTargetId, {
      database: trimmedDb,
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
          const defSchema = defaultSchemaForTarget(target, trimmedDb);
          if (defSchema && (names.length === 0 || names.includes(defSchema))) {
            return defSchema;
          }
          return names[0] || defSchema || "public";
        });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        const fallbackSchema = defaultSchemaForTarget(target, trimmedDb) || "public";
        setErSchemaOptions([fallbackSchema]);
      });

    return () => controller.abort();
  }, [activeTab, erTargetId, activeErTarget, activeErIsPostgres, erDatabase]);

  const activeErHasDisabledPgConnectionsOnly =
    activeErIsPostgres &&
    (activeErTarget?.connections?.length ?? 0) > 0 &&
    enabledPostgresConnections(activeErTarget).length === 0;

  // Fetch ER graph ONLY when Tab 2 is active and matching target metadata is resolved
  useEffect(() => {
    if (activeTab !== "er" || erTargetId <= 0 || !activeErTarget) return;
    const trimmedDb = erDatabase.trim();
    if (activeErHasDisabledPgConnectionsOnly && !trimmedDb) return;
    if (!trimmedDb && !activeErIsPostgres) return;
    const trimmedSchema = activeErIsPostgres
      ? erSchema.trim() ||
        defaultSchemaForTarget(activeErTarget, trimmedDb) ||
        "public"
      : "";

    erGraphAbortRef.current?.abort();
    const controller = new AbortController();
    erGraphAbortRef.current = controller;
    const gen = ++erGraphGenRef.current;

    const shouldDebounce = erManualInputDirtyRef.current;
    erManualInputDirtyRef.current = false;

    const runFetch = () => {
      if (controller.signal.aborted || gen !== erGraphGenRef.current) return;
      setErLoading(true);
      setErError(null);
      setErGraph(null);
      setSelectedEdgeId(null);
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
          const pinnedTable = highlightedTableRef.current;
          if (
            pinnedTable &&
            response.nodes.some((n) => n.table === pinnedTable)
          ) {
            setFocusedTables([pinnedTable]);
            setSelectedEdgeId(null);
          } else {
            setFocusedTables([]);
            const initialVisible = response.edges.filter(
              (e) =>
                showInferredRef.current || e.relationType === "foreign_key",
            );
            setSelectedEdgeId(initialVisible[0]?.id ?? null);
          }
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
          setErGraph(null);
          setSelectedEdgeId(null);
          setErError(toErrorDescriptor(err));
        })
        .finally(() => {
          if (!controller.signal.aborted && gen === erGraphGenRef.current) {
            setErLoading(false);
          }
        });
    };

    if (shouldDebounce) {
      const timer = setTimeout(runFetch, 300);
      return () => {
        clearTimeout(timer);
        controller.abort();
      };
    }

    runFetch();
    return () => controller.abort();
  }, [
    activeTab,
    erTargetId,
    activeErTarget,
    erDatabase,
    erSchema,
    activeErIsPostgres,
    activeErHasDisabledPgConnectionsOnly,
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

  const erGraphMatchesActiveSelection = useMemo(() => {
    if (!erGraph || erTargetId <= 0) return false;
    if (erGraph.targetId !== erTargetId) return false;
    const trimmedDb = erDatabase.trim();
    if (trimmedDb && erGraph.database !== trimmedDb) return false;
    if (activeErIsPostgres) {
      const trimmedSchema = erSchema.trim();
      if (trimmedSchema && erGraph.schema !== trimmedSchema) return false;
    }
    return true;
  }, [erGraph, erTargetId, erDatabase, erSchema, activeErIsPostgres]);

  // Never silently fall back to an unrelated default edge when selection is cleared
  // or a disconnected table / hidden inferred edge was active.
  const selectedEdge: DatabaseEREdge | null = useMemo(() => {
    if (!selectedEdgeId) return null;
    return visibleErEdges.find((edge) => edge.id === selectedEdgeId) ?? null;
  }, [visibleErEdges, selectedEdgeId]);

  const pairMatchingEdges = useMemo(() => {
    if (focusedTables.length !== 2) return [];
    const [first, second] = focusedTables;
    return visibleErEdges.filter(
      (edge) =>
        (edge.sourceTable === first && edge.targetTable === second) ||
        (edge.sourceTable === second && edge.targetTable === first),
    );
  }, [focusedTables, visibleErEdges]);

  const focusedTableIncidentEdges = useMemo(() => {
    if (focusedTables.length !== 1) return [];
    const table = focusedTables[0];
    return visibleErEdges.filter(
      (edge) => edge.sourceTable === table || edge.targetTable === table,
    );
  }, [focusedTables, visibleErEdges]);

  const handleSelectErNode = useCallback(
    (node: DatabaseERNode) => {
      const table = node.table;
      setErHandoffError(false);

      const findConnecting = (a: string, b: string) =>
        visibleErEdges.filter(
          (edge) =>
            (edge.sourceTable === a && edge.targetTable === b) ||
            (edge.sourceTable === b && edge.targetTable === a),
        );

      if (focusedTables.length === 1) {
        const current = focusedTables[0];
        if (current === table) {
          setFocusedTables([]);
          setHighlightedTable(null);
          setSelectedEdgeId(null);
          return;
        }
        const connecting = findConnecting(current, table);
        if (connecting.length > 0) {
          setFocusedTables([current, table]);
          setHighlightedTable(null);
          setSelectedEdgeId(connecting[0].id);
          return;
        }
        // Disconnected table: switch focus cleanly with NO unrelated default edge.
        setFocusedTables([table]);
        setHighlightedTable(table);
        setSelectedEdgeId(null);
        return;
      }

      if (focusedTables.length === 2) {
        const [first, second] = focusedTables;
        if (table === first || table === second) {
          setFocusedTables([table]);
          setHighlightedTable(table);
          setSelectedEdgeId(null);
          return;
        }
        const connectingFromSecond = findConnecting(second, table);
        if (connectingFromSecond.length > 0) {
          setFocusedTables([second, table]);
          setHighlightedTable(null);
          setSelectedEdgeId(connectingFromSecond[0].id);
          return;
        }
        setFocusedTables([table]);
        setHighlightedTable(table);
        setSelectedEdgeId(null);
        return;
      }

      setFocusedTables([table]);
      setHighlightedTable(table);
      setSelectedEdgeId(null);
    },
    [focusedTables, visibleErEdges],
  );

  const handleSelectErEdge = useCallback((edge: DatabaseEREdge) => {
    setSelectedEdgeId(edge.id);
    setFocusedTables([edge.sourceTable, edge.targetTable]);
    setHighlightedTable(null);
    setErHandoffError(false);
  }, []);

  const handleClearErSelection = useCallback(() => {
    setFocusedTables([]);
    setHighlightedTable(null);
    setSelectedEdgeId(null);
    setErHandoffError(false);
  }, []);

  const isErTableFavorite = useCallback(
    (table: string) => {
      if (!erGraph) return false;
      const key = makeTableIdentityKey({
        resourceId: erGraph.targetId,
        database: erGraph.database,
        schema: erGraph.schema,
        table,
      });
      const nodeFlag = erGraph.nodes.find((n) => n.table === table)?.isFavorite;
      return resolveTableIsFavorite(key, nodeFlag);
    },
    [erGraph, resolveTableIsFavorite],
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
    if (!visibleErEdges.some((e) => e.id === edge.id)) return;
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
    router.push(
      buildQueryWorkbenchHref(erGraph.targetId, erGraph.database, erGraph.schema),
    );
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
    pinnedTargetIdRef.current = null;
    setPinnedTargetId(null);
    pinnedErSelectionRef.current = null;
    setTargetResolutionStatus("resolved");
    setTargetResolutionError(null);
    setErTargetId(nextId);
    const nextDb = defaultDatabaseForTarget(target);
    setErDatabase(nextDb);
    setErSchema(
      target && isPostgresEngine(target.connectionContext.engine)
        ? defaultSchemaForTarget(target, nextDb)
        : "",
    );
    setHighlightedTable(null);
    setFocusedTables([]);
    setErGraph(null);
    setErError(null);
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
    ? resolveTableIsFavorite(selectedItemFavoriteKey, selectedItem?.isFavorite)
    : false;
  const noteEditingBlocked =
    noteScopeBlocked ||
    noteBusy !== null ||
    noteLoadError !== null ||
    noteReadCapped;
  const hasCurrentSearchResult =
    !searchLoading &&
    !searchError &&
    searchResult !== null &&
    submittedQuery !== "" &&
    searchResultQuery === submittedQuery;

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
                        fav.schema,
                      )}
                      data-testid={`favorite-open-query-${fav.table}`}
                      onClick={() => {
                        const previewSql = buildTablePreviewSql(
                          fav.engine,
                          fav.database,
                          fav.schema,
                          fav.table,
                        );
                        if (previewSql) {
                          savePendingQuerySql(previewSql, operatorScope, {
                            targetId: fav.resourceId,
                            engine: fav.engine || null,
                            database: fav.database || null,
                            schema: fav.schema || null,
                          });
                        }
                      }}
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
            onClick={() => handleTabChange("search")}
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
            onClick={() => handleTabChange("er")}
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
          <button
            type="button"
            role="tab"
            data-segment-key="pii"
            data-testid="dictionary-tab-pii"
            aria-selected={activeTab === "pii"}
            onClick={() => handleTabChange("pii")}
            className={cn(
              "relative z-10 inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
              activeTab === "pii"
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Radar className="size-3.5" aria-hidden />
            {t("tabs.piiDiscovery")}
          </button>
        </SlidingSegmentedControl>
      </div>

      {/* TAB 1: GLOBAL DATA DICTIONARY SEARCH */}
      {activeTab === "search" ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(320px,1fr)]">
          {/* Left column: search bar + results / team glossary */}
          <div className="min-w-0 space-y-4">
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

            {urlSelectionNotFound ? (
              <div
                role="status"
                data-testid="dictionary-deeplink-not-found"
                className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200"
              >
                <span>
                  {t("search.deepLinkNotFound", {
                    target: urlSelectionNotFound,
                  })}
                </span>
                <button
                  type="button"
                  aria-label={t("search.clear")}
                  onClick={() => setUrlSelectionNotFound(null)}
                  className="rounded p-0.5 hover:bg-background/60"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              </div>
            ) : null}

            {/* Live Search Results */}
            {hasCurrentSearchResult && searchResult ? (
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
                      const isFav = resolveTableIsFavorite(
                        tableKey,
                        match.isFavorite,
                      );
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
                                selectDictionaryItem(matchToSelectedItem(match))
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
                                  match.schema,
                                )}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  const previewSql = buildTablePreviewSql(
                                    match.engine,
                                    match.database,
                                    match.schema,
                                    match.object,
                                  );
                                  if (previewSql) {
                                    savePendingQuerySql(
                                      previewSql,
                                      operatorScope,
                                      {
                                        targetId: match.targetId,
                                        engine: match.engine || null,
                                        database: match.database || null,
                                        schema: match.schema || null,
                                      },
                                    );
                                  }
                                }}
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
            {!searchLoading && !hasCurrentSearchResult && !searchError ? (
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
                                updatedBy: note.updatedByName,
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
            className="h-fit min-w-0 rounded-xl border border-border bg-card p-4"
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
                        noteScopeBlocked ||
                        (selectedItemFavoriteKey
                          ? pendingFavoriteKeys.has(selectedItemFavoriteKey)
                          : false)
                      }
                      data-testid="inspector-star-button"
                      aria-label={
                        isSelectedItemFavorite
                          ? t("favorites.unstar")
                          : t("favorites.star")
                      }
                      aria-pressed={isSelectedItemFavorite}
                      onClick={() => {
                        if (noteScopeBlocked) return;
                        void handleToggleFavorite({
                          resourceId: selectedItem.targetId,
                          database: selectedItem.database,
                          schema: selectedItem.schema,
                          table: selectedItem.table,
                          displayName: selectedItem.displayName,
                          engine: selectedItem.engine,
                          environment: selectedItem.environment,
                        });
                      }}
                      className={cn(
                        "inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-border transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50",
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
                    {noteScopeBlocked ? (
                      <button
                        type="button"
                        disabled
                        data-testid="inspector-open-query"
                        className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground opacity-50"
                      >
                        <ExternalLink className="size-3.5" aria-hidden />
                        {t("search.openInWorkbench")}
                      </button>
                    ) : (
                      <Link
                        href={buildQueryWorkbenchHref(
                          selectedItem.targetId,
                          selectedItem.database,
                          selectedItem.schema,
                        )}
                        data-testid="inspector-open-query"
                        onClick={() => {
                          const previewSql = buildTablePreviewSql(
                            selectedItem.engine,
                            selectedItem.database,
                            selectedItem.schema,
                            selectedItem.table,
                          );
                          if (previewSql) {
                            savePendingQuerySql(previewSql, operatorScope, {
                              targetId: selectedItem.targetId,
                              engine: selectedItem.engine || null,
                              database: selectedItem.database || null,
                              schema: selectedItem.schema || null,
                            });
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent"
                      >
                        <ExternalLink className="size-3.5" aria-hidden />
                        {t("search.openInWorkbench")}
                      </Link>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={noteScopeBlocked}
                      className="h-7 px-2.5 text-xs"
                      data-testid="inspector-open-er"
                      onClick={() => {
                        if (noteScopeBlocked) return;
                        jumpToERGraph({
                          targetId: selectedItem.targetId,
                          database: selectedItem.database,
                          schema: selectedItem.schema,
                          table: selectedItem.table,
                        });
                      }}
                    >
                      <GitFork className="mr-1.5 size-3.5" aria-hidden />
                      {t("search.viewInEr")}
                    </Button>
                  </div>

                  {/* Inspector Sub-Tab Toggle: Overview & Notes | Lifecycle Timeline */}
                  <div
                    role="tablist"
                    aria-label={t("inspector.title")}
                    data-testid="dictionary-inspector-tabs"
                    className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-muted/40 p-1 pt-1"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={inspectorPanel === "overview"}
                      data-testid="dictionary-inspector-tab-overview"
                      onClick={() => setInspectorPanel("overview")}
                      className={cn(
                        "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors",
                        inspectorPanel === "overview"
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <BookMarked className="size-3.5" aria-hidden />
                      {t("inspector.tabs.overview")}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={inspectorPanel === "lifecycle"}
                      data-testid="dictionary-inspector-tab-lifecycle"
                      onClick={() => setInspectorPanel("lifecycle")}
                      className={cn(
                        "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors",
                        inspectorPanel === "lifecycle"
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <History className="size-3.5" aria-hidden />
                      {t("inspector.tabs.lifecycle")}
                    </button>
                  </div>
                </div>

                {inspectorPanel === "lifecycle" ? (
                  <Suspense
                    fallback={
                      <div
                        data-testid="dictionary-lifecycle-suspense"
                        className="flex items-center gap-2 py-6 text-xs text-muted-foreground"
                      >
                        <Loader2 className="size-3.5 animate-spin" aria-hidden />
                        {t("inspector.loadingNote")}
                      </div>
                    }
                  >
                    <LazyDataDictionaryLifecyclePanel
                      key={`${selectedItem.targetId}:${
                        (isPostgresEngine(selectedItem.engine) ||
                          !selectedItem.engine.trim()) &&
                        selectedItem.schema.trim()
                          ? selectedItem.schema.trim()
                          : selectedItem.database.trim() ||
                            selectedItem.schema.trim()
                      }:${selectedItem.table}`}
                      resourceId={selectedItem.targetId}
                      database={selectedItem.database}
                      schema={selectedItem.schema}
                      table={selectedItem.table}
                      engine={selectedItem.engine}
                    />
                  </Suspense>
                ) : (
                  <>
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

                {inspectorScopeState.status === "resolving" ? (
                  <p
                    role="status"
                    data-testid="inspector-scope-resolving"
                    className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
                  >
                    <Loader2 className="size-3.5 animate-spin shrink-0" aria-hidden />
                    <span>{t("inspector.resolvingScope")}</span>
                  </p>
                ) : inspectorScopeState.status === "ambiguous" ? (
                  <div
                    role="status"
                    data-testid="inspector-scope-ambiguous"
                    className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-900 dark:text-amber-200"
                  >
                    <p className="font-semibold">
                      {t("inspector.pgAmbiguousTitle")}
                    </p>
                    <p>
                      {t("inspector.pgAmbiguousDescription", {
                        schema: inspectorScopeState.schemaName,
                      })}
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {inspectorScopeState.candidateDatabases.map((dbName) => (
                        <Button
                          key={dbName}
                          type="button"
                          size="sm"
                          variant="outline"
                          data-testid={`inspector-pg-db-option-${dbName}`}
                          className="h-7 border-amber-500/40 bg-background px-2.5 font-mono text-xs text-foreground hover:bg-accent"
                          onClick={() =>
                            handleSelectDisambiguatedDatabase(
                              dbName,
                              inspectorScopeState.schemaName,
                            )
                          }
                        >
                          <Database className="mr-1.5 size-3" aria-hidden />
                          {dbName}
                        </Button>
                      ))}
                    </div>
                  </div>
                ) : inspectorScopeState.status === "no_enabled_connection" ? (
                  <div
                    role="status"
                    data-testid="inspector-scope-no-connection"
                    className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"
                  >
                    {t("inspector.pgNoEnabledConnection")}
                  </div>
                ) : inspectorScopeState.status === "error" ? (
                  <div
                    role="alert"
                    data-testid="inspector-scope-error"
                    className="flex items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
                  >
                    <span>
                      {renderDescriptorMessage(
                        targetResolutionError ?? targetsError,
                        t("inspector.scopeResolveError"),
                        tErrors,
                      )}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid="inspector-scope-retry"
                      className="h-7 shrink-0 px-2 text-xs"
                      onClick={() => {
                        setTargetsReloadNonce((n) => n + 1);
                        setTargetResolutionNonce((n) => n + 1);
                      }}
                    >
                      {t("inspector.retryLoad")}
                    </Button>
                  </div>
                ) : inspectorScopeState.status === "unavailable" ? (
                  <div
                    role="status"
                    data-testid="inspector-scope-unavailable"
                    className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"
                  >
                    {t("inspector.scopeUnavailable")}
                  </div>
                ) : null}

                {noteLoading ? (
                  <p
                    data-testid="inspector-note-loading"
                    className="flex items-center gap-2 text-xs text-muted-foreground"
                  >
                    <Loader2 className="size-3.5 animate-spin" aria-hidden />
                    {t("inspector.loadingNote")}
                  </p>
                ) : null}

                {noteLoadError ? (
                  <div
                    role="alert"
                    data-testid="inspector-note-load-error"
                    className="flex items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
                  >
                    <span>
                      {renderDescriptorMessage(
                        noteLoadError,
                        t("inspector.loadError"),
                        tErrors,
                      )}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid="inspector-note-retry"
                      className="h-7 shrink-0 px-2 text-xs"
                      onClick={() => selectDictionaryItem(selectedItem)}
                    >
                      {t("inspector.retryLoad")}
                    </Button>
                  </div>
                ) : null}

                {noteReadCapped ? (
                  <div
                    role="status"
                    data-testid="inspector-note-capped"
                    className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
                  >
                    {t("inspector.cappedWarning", {
                      limit: CATALOG_NOTES_LIST_LIMIT,
                    })}
                  </div>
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
                    {!noteLoadError && !noteScopeBlocked ? (
                      <>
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
                      </>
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
                        disabled={noteEditingBlocked}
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
                            noteEditingBlocked ||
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
                            noteEditingBlocked ||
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
                                disabled={noteEditingBlocked}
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
                        disabled={noteEditingBlocked}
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
                          disabled={noteEditingBlocked}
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
                  </>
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
                disabled={targetsLoading || (targets.length === 0 && erTargetId <= 0)}
                onChange={(event) => {
                  const nextId = Number(event.target.value);
                  if (Number.isSafeInteger(nextId) && nextId > 0) {
                    handleTargetSelectChange(nextId);
                  }
                }}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {targets.length === 0 && erTargetId <= 0 ? (
                  <option value="">{t("er.selectTargetPlaceholder")}</option>
                ) : null}
                {erTargetId > 0 && !targetById.has(erTargetId) ? (
                  <option value={String(erTargetId)} disabled>
                    {`#${erTargetId}`}
                  </option>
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
                    const nextDb = event.target.value;
                    pinnedErSelectionRef.current = null;
                    setErDatabase(nextDb);
                    if (activeErIsPostgres) {
                      setErSchema(defaultSchemaForTarget(activeErTarget, nextDb));
                    }
                    setHighlightedTable(null);
                    setFocusedTables([]);
                    setSelectedEdgeId(null);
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
                  disabled={activeErHasDisabledPgConnectionsOnly}
                  onChange={(event) => {
                    pinnedErSelectionRef.current = null;
                    erManualInputDirtyRef.current = true;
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
                    value={
                      erSchema ||
                      defaultSchemaForTarget(activeErTarget, erDatabase) ||
                      "public"
                    }
                    onChange={(event) => {
                      pinnedErSelectionRef.current = null;
                      setErSchema(event.target.value);
                      setHighlightedTable(null);
                      setFocusedTables([]);
                      setSelectedEdgeId(null);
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
                    disabled={activeErHasDisabledPgConnectionsOnly}
                    onChange={(event) => {
                      pinnedErSelectionRef.current = null;
                      erManualInputDirtyRef.current = true;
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
                  onChange={(event) => {
                    const nextShowInferred = event.target.checked;
                    setShowInferred(nextShowInferred);
                    if (!nextShowInferred && erGraph) {
                      if (selectedEdgeId) {
                        const cur = erGraph.edges.find(
                          (e) => e.id === selectedEdgeId,
                        );
                        if (cur && cur.relationType === "inferred") {
                          setSelectedEdgeId(null);
                          setErHandoffError(false);
                        }
                      }
                      if (focusedTables.length === 2) {
                        const [a, b] = focusedTables;
                        const stillConnected = erGraph.edges.some(
                          (e) =>
                            e.relationType === "foreign_key" &&
                            ((e.sourceTable === a && e.targetTable === b) ||
                              (e.sourceTable === b && e.targetTable === a)),
                        );
                        if (!stillConnected) {
                          setFocusedTables([]);
                          setHighlightedTable(null);
                        }
                      }
                    }
                  }}
                  className="size-3.5 accent-primary"
                />
                <span>{t("er.showInferred")}</span>
              </label>

              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="er-reload-button"
                disabled={!activeErTarget || erLoading}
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

          {/* ER Graph Stats & Legend Bar — strictly requires a fresh, successful graph for active selection */}
          {erGraph && !erLoading && !erError && erGraphMatchesActiveSelection ? (
            <div
              data-testid="er-stats-bar"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-muted/20 px-3.5 py-2 text-xs"
            >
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
          {targetsLoading || targetResolutionStatus === "resolving" ? (
            <div className="flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin text-primary" aria-hidden />
              {t("er.loadingTargets")}
            </div>
          ) : targetResolutionStatus === "error" && targetResolutionError ? (
            <div
              role="alert"
              data-testid="er-pinned-target-error"
              className="flex items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-4 text-sm text-destructive"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="size-4 shrink-0" aria-hidden />
                <span>
                  {renderDescriptorMessage(
                    targetResolutionError,
                    t("er.pinnedTargetLoadError", { targetId: erTargetId }),
                    tErrors,
                  )}
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="er-pinned-target-retry"
                onClick={() => setTargetResolutionNonce((n) => n + 1)}
              >
                {t("er.retry")}
              </Button>
            </div>
          ) : targetResolutionStatus === "unavailable" && erTargetId > 0 ? (
            <div
              data-testid="er-pinned-target-unavailable"
              className="rounded-xl border border-border bg-card p-6"
            >
              <EmptyState
                icon={<Database className="size-6" aria-hidden />}
                title={t("er.pinnedTargetUnavailableTitle")}
                description={t("er.pinnedTargetUnavailableDescription", {
                  targetId: erTargetId,
                })}
              />
            </div>
          ) : targetsError && targets.length === 0 ? (
            <div
              role="alert"
              data-testid="er-targets-load-error"
              className="flex items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-4 text-sm text-destructive"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="size-4 shrink-0" aria-hidden />
                <span>
                  {renderDescriptorMessage(
                    targetsError,
                    t("er.targetsLoadError"),
                    tErrors,
                  )}
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="er-targets-retry"
                onClick={() => setTargetsReloadNonce((n) => n + 1)}
              >
                {t("er.retry")}
              </Button>
            </div>
          ) : targets.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-6">
              <EmptyState
                icon={<Database className="size-6" aria-hidden />}
                title={t("er.noTargetsTitle")}
                description={t("er.noTargetsDescription")}
              />
            </div>
          ) : activeErHasDisabledPgConnectionsOnly && !erDatabase.trim() ? (
            <div
              data-testid="er-no-enabled-pg-connections"
              className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground"
            >
              {t("er.noEnabledConnectionsPrompt")}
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
                  focusedTables={focusedTables}
                  highlightedTable={highlightedTable}
                  isTableFavorite={isErTableFavorite}
                  isFavoritePending={isErTableFavoritePending}
                  onToggleFavorite={handleErNodeToggleFavorite}
                  onSelectEdge={handleSelectErEdge}
                  onSelectNode={handleSelectErNode}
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

                {focusedTables.length > 0 ? (
                  <div
                    data-testid="er-selection-status"
                    className="flex items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-2 text-xs"
                  >
                    <span className="min-w-0 truncate font-medium text-foreground">
                      {focusedTables.length === 2
                        ? t("er.selectedPairBanner", {
                            source: focusedTables[0],
                            target: focusedTables[1],
                          })
                        : focusedTables[0]}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      data-testid="er-clear-selection"
                      className="h-6 shrink-0 px-2 text-[11px]"
                      onClick={handleClearErSelection}
                    >
                      {t("er.clearSelection")}
                    </Button>
                  </div>
                ) : null}

                {pairMatchingEdges.length > 1 ? (
                  <div
                    role="status"
                    data-testid="er-pair-disambiguation"
                    className="space-y-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs"
                  >
                    <p className="font-medium text-amber-800 dark:text-amber-200">
                      {t("er.multiplePairEdgesPrompt", {
                        count: pairMatchingEdges.length,
                        source: focusedTables[0],
                        target: focusedTables[1],
                      })}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {pairMatchingEdges.map((edge) => {
                        const isChosen = selectedEdge?.id === edge.id;
                        return (
                          <button
                            key={edge.id}
                            type="button"
                            data-testid={`er-pair-edge-option-${edge.id}`}
                            aria-pressed={isChosen}
                            onClick={() => handleSelectErEdge(edge)}
                            className={cn(
                              "rounded border px-2 py-1 font-mono text-[11px] transition-colors",
                              isChosen
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-background text-foreground hover:bg-muted",
                            )}
                          >
                            {`${edge.sourceColumn} → ${edge.targetColumn}`}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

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
                              aria-pressed={isSelected}
                              onClick={() => handleSelectErEdge(edge)}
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
                    ) : (
                      <p
                        data-testid="er-selection-prompt"
                        className="border-t border-border/70 pt-3 text-xs text-muted-foreground"
                      >
                        {focusedTables.length === 1
                          ? focusedTableIncidentEdges.length > 0
                            ? t("er.focusedTablePrompt", {
                                table: focusedTables[0],
                              })
                            : t("er.disconnectedTablePrompt", {
                                table: focusedTables[0],
                              })
                          : t("er.selectEdgePrompt")}
                      </p>
                    )}
                  </>
                )}
              </aside>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* TAB 3: SENSITIVE COLUMN (PII) AUTO-DISCOVERY */}
      {activeTab === "pii" ? (
        <Suspense
          fallback={
            <div
              data-testid="dictionary-pii-suspense-fallback"
              className="flex items-center gap-2 rounded-xl border border-border bg-card p-6 text-xs text-muted-foreground"
            >
              <Loader2 className="size-4 animate-spin" aria-hidden />
              <span>{t("pii.loadingTab")}</span>
            </div>
          }
        >
          <LazyDataDictionaryPiiTab
            role={role}
            sessionLoading={session.loading}
            targets={targets}
            targetsLoading={targetsLoading}
            targetsErrorMessage={renderDescriptorMessage(
              targetsError,
              t("er.targetsLoadError"),
              tErrors,
            )}
            onRetryTargets={() => setTargetsReloadNonce((n) => n + 1)}
            initialTargetId={
              urlTab === "pii" && urlTargetId
                ? urlTargetId
                : erTargetId > 0
                  ? erTargetId
                  : undefined
            }
            pinnedTargetId={piiPinnedTargetId}
            pinnedTargetStatus={targetResolutionStatus}
            pinnedTargetErrorMessage={renderDescriptorMessage(
              targetResolutionError,
              piiPinnedTargetId
                ? t("pii.pinnedTargetLoadError", {
                    targetId: piiPinnedTargetId,
                  })
                : t("er.targetsLoadError"),
              tErrors,
            )}
            onRetryPinnedTarget={() => setTargetResolutionNonce((n) => n + 1)}
            onClearPinnedTarget={() => {
              pinnedTargetIdRef.current = null;
              setPinnedTargetId(null);
              setPiiPinnedTargetId(null);
              setTargetResolutionStatus("idle");
              setTargetResolutionError(null);
            }}
            initialDatabase={
              urlTab === "pii"
                ? urlDatabase || erDatabase.trim() || undefined
                : erDatabase.trim() || undefined
            }
            initialSchema={
              urlTab === "pii"
                ? urlSchema || erSchema.trim() || undefined
                : erSchema.trim() || undefined
            }
          />
        </Suspense>
      ) : null}
    </div>
  );
}
