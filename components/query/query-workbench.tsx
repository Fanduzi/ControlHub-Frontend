"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Check, Database, ListTree, TriangleAlert, XCircle } from "lucide-react";

import type { QueryTarget } from "@/types/query-target";
import type { PageInfo } from "@/types/resource";
import type { TablePreviewRequest } from "@/types/query-execution";
import type { ObjectDetailResponse, ObjectSummary } from "@/types/query-schema";
import { EmptyState } from "@/components/blocks/empty-state";
import {
  EMPTY_FILTERS,
  collectEngines,
  isAllFilter,
  readinessLabelKey,
  type WorkbenchFilters,
} from "@/lib/query-target-display";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { useClickHouseWorksheetCatalog } from "@/lib/use-clickhouse-worksheet-catalog";
import { ClickHouseWorksheetObjects } from "@/components/query/clickhouse-worksheet-objects";
import { ClickHousePreview } from "@/components/query/clickhouse-preview";
import { QueryEditorShell } from "@/components/query/query-editor-shell";
import { parseAIExecutionId, PersonalQueryHistory } from "@/components/query/personal-query-history";
import { QueryWorkbenchNavigator } from "@/components/query/query-workbench-navigator";
import { ActiveQueriesSheet } from "@/components/query/active-queries-sheet";
import { QueryCatalogSearch } from "@/components/query/query-catalog-search";
import { QueryObjectExplorer } from "@/components/query/query-object-explorer";
import { QueryObjectInspector } from "@/components/query/query-object-inspector";
import { getQueryTargets } from "@/services/query-targets";
import { SchemaCatalog } from "@/lib/schema-catalog";

/** Schema introspection requires a ready target with run permission. */
function canBrowseSchema(target: QueryTarget): boolean {
  return target.availableActions.run === true && target.capability.queryKind === "sql" && target.connectionContext.engine !== "clickhouse";
}

type QueryWorkbenchProps = {
  targets: QueryTarget[];
  pageInfo: PageInfo;
  initialFilters?: WorkbenchFilters;
  initialActiveTargetId?: number | null;
  environmentId?: number | null;
};

const SEARCH_DEBOUNCE_MS = 275;

type TargetSearchResult = {
  readonly key: string;
  readonly items: QueryTarget[];
  readonly pageInfo: PageInfo;
};

type TargetSearchError = {
  readonly key: string;
};

type ScopedTargetCache = {
  readonly environmentId: number | null | undefined;
  readonly items: Map<number, QueryTarget>;
};

const emptyWorkbenchSubscribe = () => () => {};

function readStoredObjectsOpen(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "true";
  } catch {
    return false;
  }
}

function readStoredObjectsWidth(
  key: string,
  min: number,
  max: number,
  fallback: number,
): number {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw !== null ? Number(raw) : NaN;
    return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
  } catch {
    return fallback;
  }
}

function getInitialActiveTargetId(targets: QueryTarget[]): number | null {
  return (
    targets.find((target) => target.availableActions.run === true)?.resourceId ??
    targets[0]?.resourceId ??
    null
  );
}

export function QueryWorkbench({
  targets,
  pageInfo,
  initialFilters = EMPTY_FILTERS,
  initialActiveTargetId,
  environmentId,
}: QueryWorkbenchProps) {
  const t = useTranslations("queryWorkbench");
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [filters, setFilters] = useState<WorkbenchFilters>(initialFilters);
  const [targetCache, setTargetCache] = useState<ScopedTargetCache>(() => ({
    environmentId,
    items: new Map(),
  }));
  const [loadedTargets, setLoadedTargets] = useState<QueryTarget[]>(targets);
  const [loadedPageInfo, setLoadedPageInfo] = useState<PageInfo>(pageInfo);
  const [searchResult, setSearchResult] = useState<TargetSearchResult | null>(null);
  const [searchError, setSearchError] = useState<TargetSearchError | null>(null);
  const [searchRetryVersion, setSearchRetryVersion] = useState(0);
  const [targetsLoading, setTargetsLoading] = useState(false);
  const [allEngines, setAllEngines] = useState<string[] | null>(null);
  const [enginesLoading, setEnginesLoading] = useState(false);
  const [targetLoadError, setTargetLoadError] = useState<string | null>(null);
  const [navigatorOpenRequest, setNavigatorOpenRequest] = useState(0);
  const [catalogSelection, setCatalogSelection] = useState<{
    targetId: number;
    detail: ObjectDetailResponse;
    trigger: HTMLButtonElement | null;
    opened: boolean;
  } | null>(null);
  const [pendingInsertEvent, setPendingInsertEvent] = useState<{
    id: number;
    object: ObjectSummary;
  } | null>(null);
  const [activeTargetId, setActiveTargetId] = useState<number | null>(
    initialActiveTargetId === undefined
      ? getInitialActiveTargetId(targets)
      : initialActiveTargetId,
  );
  const [targetSelectionVersion, setTargetSelectionVersion] = useState(0);
  const [activeDatabase, setActiveDatabase] = useState<string | null>(null);
  const searchGeneration = useRef(0);
  const exactTargetGeneration = useRef(0);
  const exactTargetController = useRef<AbortController | null>(null);
  const exactTargetAttempt = useRef<{
    readonly environmentId: number | undefined;
    readonly resourceId: number;
  } | null>(null);
  const schemaStore = useMemo(() => new SchemaCatalog(), []);
  const previewGeneration = useRef(0);
  const [pendingPreviewEvent, setPendingPreviewEvent] = useState<{
    id: number;
    request: TablePreviewRequest;
  } | null>(null);

  useEffect(() => () => {
    exactTargetGeneration.current += 1;
    exactTargetController.current?.abort();
    exactTargetController.current = null;
  }, []);

  const OBJECTS_PANE_STORAGE_KEY = "query-objects-pane-open";
  const OBJECTS_WIDTH_STORAGE_KEY = "query-objects-pane-width";
  const MIN_OBJECTS_WIDTH = 260;
  const DEFAULT_OBJECTS_WIDTH = 320;
  const EDITOR_MIN_WIDTH = 480;
  const ABSOLUTE_MAX_OBJECTS_WIDTH = 560;

  function getMaxObjectsWidth(): number {
    if (typeof window === "undefined") return ABSOLUTE_MAX_OBJECTS_WIDTH;
    return Math.min(ABSOLUTE_MAX_OBJECTS_WIDTH, window.innerWidth - EDITOR_MIN_WIDTH);
  }

  const isHydrated = useSyncExternalStore(
    emptyWorkbenchSubscribe,
    () => true,
    () => false,
  );
  const [objectsOpenOverride, setObjectsOpenOverride] = useState<boolean | null>(null);
  const [objectsPaneWidthOverride, setObjectsPaneWidthOverride] = useState<number | null>(null);
  const objectsOpen = objectsOpenOverride ?? (isHydrated ? readStoredObjectsOpen(OBJECTS_PANE_STORAGE_KEY) : false);
  const objectsPaneWidth = objectsPaneWidthOverride ?? (
    isHydrated
      ? readStoredObjectsWidth(OBJECTS_WIDTH_STORAGE_KEY, MIN_OBJECTS_WIDTH, getMaxObjectsWidth(), DEFAULT_OBJECTS_WIDTH)
      : DEFAULT_OBJECTS_WIDTH
  );
  const setObjectsOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setObjectsOpenOverride((prev) => {
        const current = prev ?? readStoredObjectsOpen(OBJECTS_PANE_STORAGE_KEY);
        return typeof next === "function" ? next(current) : next;
      });
    },
    [],
  );
  const setObjectsPaneWidth = useCallback(
    (next: number | ((prev: number) => number)) => {
      setObjectsPaneWidthOverride((prev) => {
        const current =
          prev ??
          readStoredObjectsWidth(
            OBJECTS_WIDTH_STORAGE_KEY,
            MIN_OBJECTS_WIDTH,
            getMaxObjectsWidth(),
            DEFAULT_OBJECTS_WIDTH,
          );
        return typeof next === "function" ? next(current) : next;
      });
    },
    [],
  );
  const [isResizingObjects, setIsResizingObjects] = useState(false);
  const [mobileObjectsOpen, setMobileObjectsOpen] = useState(false);
  const desktopObjectsTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileObjectsTriggerRef = useRef<HTMLButtonElement>(null);
  const objectsPaneWidthRef = useRef(objectsPaneWidth);
  const workbenchRef = useRef<HTMLDivElement>(null);
  const [workbenchWidth, setWorkbenchWidth] = useState<number | null>(null);
  const compactObjectsLayout = workbenchWidth !== null && workbenchWidth < 720;
  const maxInlineObjectsWidth = workbenchWidth === null
    ? getMaxObjectsWidth()
    : Math.max(MIN_OBJECTS_WIDTH, Math.floor(workbenchWidth * 0.4));
  const inlineObjectsWidth = workbenchWidth === null ? objectsPaneWidth : Math.min(objectsPaneWidth, maxInlineObjectsWidth);
  const maxObjectsResizeWidth = Math.min(getMaxObjectsWidth(), maxInlineObjectsWidth);

  useEffect(() => {
    const workbench = workbenchRef.current;
    if (!workbench || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) setWorkbenchWidth(entry.contentRect.width);
    });
    observer.observe(workbench);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    objectsPaneWidthRef.current = objectsPaneWidth;
  }, [objectsPaneWidth]);

  useEffect(() => {
    if (isHydrated && objectsOpenOverride !== null) {
      try {
        window.localStorage.setItem(OBJECTS_PANE_STORAGE_KEY, String(objectsOpen));
      } catch {
        // ignore storage failure
      }
    }
  }, [objectsOpen, objectsOpenOverride, isHydrated]);

  const objectsDragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => {
    objectsDragCleanupRef.current?.();
  }, []);

  const handleObjectsResizeHandleRef = useCallback(
    (node: HTMLButtonElement | null) => {
      if (!node) {
        objectsDragCleanupRef.current?.();
      }
    },
    [],
  );

  function handleObjectsResizePointerDown(
    event: React.PointerEvent<HTMLButtonElement>,
  ) {
    event.preventDefault();
    objectsDragCleanupRef.current?.();
    const handle = event.currentTarget;
    const pointerId = event.pointerId;
    handle.setPointerCapture?.(pointerId);
    setIsResizingObjects(true);
    document.body.classList.add("select-none", "cursor-col-resize");

    const startX = event.clientX;
    const startWidth = inlineObjectsWidth;
    let finished = false;

    function handlePointerMove(moveEvent: PointerEvent) {
      if (moveEvent.pointerId !== pointerId) return;
      const nextWidth = Math.min(
        maxObjectsResizeWidth,
        Math.max(MIN_OBJECTS_WIDTH, startWidth + moveEvent.clientX - startX),
      );
      objectsPaneWidthRef.current = nextWidth;
      setObjectsPaneWidth(nextWidth);
    }

    function cleanup(persist: boolean) {
      if (finished) return;
      finished = true;
      objectsDragCleanupRef.current = null;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("pointercancel", handlePointerEnd);
      handle.removeEventListener("lostpointercapture", handleLostCapture);
      if (handle.hasPointerCapture?.(pointerId)) {
        handle.releasePointerCapture?.(pointerId);
      }
      setIsResizingObjects(false);
      document.body.classList.remove("select-none", "cursor-col-resize");
      if (persist) {
        try {
          window.localStorage.setItem(
            OBJECTS_WIDTH_STORAGE_KEY,
            String(objectsPaneWidthRef.current),
          );
        } catch {
          // ignore storage failure
        }
      }
    }

    function handlePointerEnd(endEvent: PointerEvent) {
      if (endEvent.pointerId !== pointerId) return;
      cleanup(true);
    }

    function handleLostCapture(captureEvent: PointerEvent) {
      if (captureEvent.pointerId !== pointerId) return;
      cleanup(true);
    }

    objectsDragCleanupRef.current = () => cleanup(false);
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("pointercancel", handlePointerEnd);
    handle.addEventListener("lostpointercapture", handleLostCapture);
  }

  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    if (activeTargetId) params.set("targetId", String(activeTargetId));
    if (activeDatabase) {
      params.set("database", activeDatabase);
    } else {
      params.delete("database");
    }

    const desired = `${pathname}?${params.toString()}`;
    const current = `${pathname}?${searchParams.toString()}`;

    if (desired !== current) {
      router.replace(desired);
    }
  }, [activeDatabase, activeTargetId, pathname, router, searchParams]);

  const [prevServerScope, setPrevServerScope] = useState({ targets, pageInfo });
  if (prevServerScope.targets !== targets || prevServerScope.pageInfo !== pageInfo) {
    setPrevServerScope({ targets, pageInfo });
    setLoadedTargets(targets);
    setLoadedPageInfo(pageInfo);
    setSearchResult(null);
    setSearchError(null);
    setAllEngines(null);
  }

  const trimmedFilterQuery = filters.q.trim();
  const normalizedFilterEngine = isAllFilter(filters.engine) ? "" : filters.engine;
  const searchScopeKey = `${environmentId ?? ""}\u0000${trimmedFilterQuery}\u0000${normalizedFilterEngine}`;
  const hasActiveTargetSearch =
    (trimmedFilterQuery.length > 0 || normalizedFilterEngine !== "") &&
    environmentId !== null;
  const searchTriggerKey = `${searchScopeKey}\u0000${searchRetryVersion}`;
  const [prevSearchTriggerKey, setPrevSearchTriggerKey] = useState(searchTriggerKey);
  if (prevSearchTriggerKey !== searchTriggerKey) {
    setPrevSearchTriggerKey(searchTriggerKey);
    setSearchError(null);
    if (!hasActiveTargetSearch) {
      setSearchResult(null);
      setTargetsLoading(false);
    } else if (trimmedFilterQuery.length === 0) {
      setTargetsLoading(true);
    }
  }

  useEffect(() => {
    const generation = searchGeneration.current + 1;
    searchGeneration.current = generation;

    if (!hasActiveTargetSearch) {
      return;
    }

    const controller = new AbortController();
    const runFetch = () => {
      void getQueryTargets(
        {
          page: 1,
          pageSize: 50,
          ...(trimmedFilterQuery && { q: trimmedFilterQuery }),
          ...(typeof environmentId === "number" && { environmentId }),
          ...(normalizedFilterEngine && { engine: normalizedFilterEngine }),
        },
        { signal: controller.signal },
      ).then(
        (response) => {
          if (controller.signal.aborted || generation !== searchGeneration.current) {
            return;
          }
          setSearchResult({ key: searchScopeKey, items: response.items, pageInfo: response.pageInfo });
          setSearchError(null);
          setTargetsLoading(false);
        },
        () => {
          if (controller.signal.aborted || generation !== searchGeneration.current) {
            return;
          }
          setSearchError({ key: searchScopeKey });
          setTargetsLoading(false);
        },
      );
    };

    const timeout = trimmedFilterQuery
      ? window.setTimeout(() => {
          setTargetsLoading(true);
          runFetch();
        }, SEARCH_DEBOUNCE_MS)
      : undefined;
    if (timeout === undefined) runFetch();

    return () => {
      if (timeout !== undefined) window.clearTimeout(timeout);
      controller.abort();
    };
  }, [
    environmentId,
    hasActiveTargetSearch,
    normalizedFilterEngine,
    searchRetryVersion,
    searchScopeKey,
    trimmedFilterQuery,
  ]);

  const cachedTargets = useMemo(() => {
    const combined = new Map(
      targetCache.environmentId === environmentId
        ? targetCache.items
        : undefined,
    );
    for (const target of loadedTargets) {
      combined.set(target.resourceId, target);
    }
    return Array.from(combined.values());
  }, [environmentId, loadedTargets, targetCache]);
  const targetsById = useMemo(
    () => new Map(cachedTargets.map((target) => [target.resourceId, target])),
    [cachedTargets],
  );
  const query = filters.q.trim();
  const engine = isAllFilter(filters.engine) ? "" : filters.engine;
  const targetSearchKey = `${environmentId ?? ""}\u0000${query}\u0000${engine}`;
  const usesServerFilter = query.length > 0 || engine !== "";
  const hasCurrentSearchResult = searchResult?.key === targetSearchKey;
  const hasCurrentSearchError = searchError?.key === targetSearchKey;
  const visibleSearchResult =
    hasCurrentSearchResult || hasCurrentSearchError ? searchResult : null;
  const navigatorTargets = useMemo(() => {
    if (!usesServerFilter) {
      return loadedTargets;
    }
    return visibleSearchResult?.items ?? loadedTargets;
  }, [loadedTargets, usesServerFilter, visibleSearchResult]);
  const navigatorPageInfo =
    usesServerFilter && visibleSearchResult !== null
      ? visibleSearchResult.pageInfo
      : loadedPageInfo;
  const engines = useMemo(() => {
    const knownEngines = allEngines ?? collectEngines(loadedTargets);
    return engine && !knownEngines.includes(engine)
      ? [...knownEngines, engine].sort((left, right) => left.localeCompare(right))
      : knownEngines;
  }, [allEngines, engine, loadedTargets]);

  const activeTarget =
    activeTargetId === null ? null : targetsById.get(activeTargetId) ?? null;
  const chCatalog = useClickHouseWorksheetCatalog(
    activeTarget?.resourceId,
    activeTarget?.availableActions.run ? activeTarget.clickHouseGeneration : undefined,
  );

  function updateFilter(patch: Partial<WorkbenchFilters>) {
    setFilters((previous) => ({ ...previous, ...patch }));
    if (patch.engine === undefined) return;

    const params = new URLSearchParams(searchParams.toString());
    if (isAllFilter(patch.engine)) {
      params.delete("engine");
    } else {
      params.set("engine", patch.engine);
    }
    router.replace(`${pathname}?${params.toString()}`);
  }

  async function loadMoreTargets() {
    if (
      !navigatorPageInfo.hasNextPage ||
      targetsLoading ||
      environmentId === null
    ) {
      return;
    }

    setTargetsLoading(true);
    setTargetLoadError(null);
    try {
      const response = await getQueryTargets({
        page: navigatorPageInfo.page + 1,
        pageSize: navigatorPageInfo.pageSize,
        ...(query && { q: query }),
        ...(typeof environmentId === "number" && { environmentId }),
        ...(engine && { engine }),
      });

      if (usesServerFilter) {
        setSearchResult((previous) =>
          previous?.key === targetSearchKey
            ? {
                key: targetSearchKey,
                items: [...previous.items, ...response.items],
                pageInfo: response.pageInfo,
              }
            : previous,
        );
      } else {
        setLoadedTargets((previous) => [...previous, ...response.items]);
        setLoadedPageInfo(response.pageInfo);
      }
    } catch {
      setTargetLoadError(t("connectionNavigator.targetLoadError"));
    } finally {
      setTargetsLoading(false);
    }
  }

  async function loadAllEngines() {
    if (environmentId === null || enginesLoading) {
      return;
    }

    setEnginesLoading(true);
    setTargetLoadError(null);
    try {
      const allTargets: QueryTarget[] = [];
      let nextPage = 1;
      let hasNextPage = true;

      while (hasNextPage) {
        const response = await getQueryTargets({
          page: nextPage,
          pageSize: 50,
          ...(environmentId !== undefined && { environmentId }),
        });
        allTargets.push(...response.items);
        hasNextPage = response.pageInfo.hasNextPage;
        nextPage += 1;
      }

      setAllEngines(collectEngines(allTargets));
    } catch {
      setTargetLoadError(t("connectionNavigator.targetLoadError"));
    } finally {
      setEnginesLoading(false);
    }
  }

  function retrySearch() {
    setSearchRetryVersion((version) => version + 1);
  }

  function setActiveTargetFromNavigator(resourceId: number) {
    exactTargetGeneration.current += 1;
    exactTargetController.current?.abort();
    exactTargetController.current = null;
    exactTargetAttempt.current = null;
    const selectedTarget =
      targetsById.get(resourceId) ??
      searchResult?.items.find((target) => target.resourceId === resourceId);
    if (selectedTarget === undefined) {
      return;
    }
    if (!targetsById.has(resourceId)) {
      setTargetCache((previous) => {
        const items = new Map(
          previous.environmentId === environmentId
            ? previous.items
            : undefined,
        );
        items.set(resourceId, selectedTarget);
        return { environmentId, items };
      });
    }
    setActiveTargetId(resourceId);
    setTargetSelectionVersion((version) => version + 1);
    const params = new URLSearchParams(searchParams.toString());
    params.set("targetId", String(resourceId));
    params.delete("database");
    router.replace(`${pathname}?${params.toString()}`);
  }

  const fetchExactTarget = useCallback((resourceId: number) => {
    const generation = exactTargetGeneration.current + 1;
    exactTargetGeneration.current = generation;
    exactTargetController.current?.abort();
    exactTargetController.current = null;

    if (environmentId === null) return;
    const previousAttempt = exactTargetAttempt.current;
    if (
      previousAttempt !== null &&
      previousAttempt.environmentId === environmentId &&
      previousAttempt.resourceId === resourceId
    ) {
      return;
    }
    exactTargetAttempt.current = { environmentId, resourceId };

    const controller = new AbortController();
    exactTargetController.current = controller;
    void getQueryTargets(
      {
        targetId: resourceId,
        ...(environmentId !== undefined && { environmentId }),
      },
      { signal: controller.signal },
    ).then(
      (response) => {
        if (
          controller.signal.aborted ||
          generation !== exactTargetGeneration.current
        ) {
          return;
        }
        exactTargetController.current = null;
        const exactTarget = response.items.find(
          (target) => target.resourceId === resourceId,
        );
        if (!exactTarget) return;
        setTargetCache((previous) => {
          const items = new Map(
            previous.environmentId === environmentId
              ? previous.items
              : undefined,
          );
          items.set(resourceId, exactTarget);
          return { environmentId, items };
        });
        setActiveTargetId(resourceId);
      },
      () => {
        if (exactTargetController.current === controller) {
          exactTargetController.current = null;
        }
        // Missing, unauthorized, and failed exact lookups remain unavailable.
      },
    );
  }, [environmentId]);

  const setActiveTargetFromWorksheet = useCallback((resourceId: number) => {
    if (targetsById.has(resourceId)) {
      exactTargetGeneration.current += 1;
      exactTargetController.current?.abort();
      exactTargetController.current = null;
      exactTargetAttempt.current = null;
      setActiveTargetId(resourceId);
      return;
    }
    fetchExactTarget(resourceId);
  }, [fetchExactTarget, targetsById]);

  useEffect(() => {
    if (activeTargetId !== null && !targetsById.has(activeTargetId)) {
      fetchExactTarget(activeTargetId);
    }
  }, [activeTargetId, fetchExactTarget, targetsById]);

  function showAllEnvironments() {
    // The topbar syncs the stored environment preference from the URL, so
    // switching scope is a navigation — same params as the header selector.
    const params = new URLSearchParams(searchParams.toString());
    params.delete("environmentId");
    params.set("environment", "all");
    params.set("page", "1");
    params.delete("targetId");
    params.delete("database");
    router.replace(`${pathname}?${params.toString()}`);
  }

  function handlePreviewRequest(request: TablePreviewRequest) {
    previewGeneration.current += 1;
    setPendingPreviewEvent({ id: previewGeneration.current, request });
  }

  function handleInsertObject(object: ObjectSummary) {
    previewGeneration.current += 1;
    setPendingInsertEvent({ id: previewGeneration.current, object });
  }

  const aiExecutionId = parseAIExecutionId(searchParams.get("aiExecutionId"));
  const hasEditor = activeTarget && !(activeTarget.availableActions.clickHousePreview && !activeTarget.availableActions.run);

  return (
    <div ref={workbenchRef} className="flex min-h-0 min-w-0 flex-col gap-0">
      {!hasEditor && <div className="flex items-center justify-end gap-2 border-b border-border px-3 py-2">
        {loadedTargets.length === 0 && <ActiveQueriesSheet />}
        <PersonalQueryHistory key={aiExecutionId ?? "recent"} initialExecutionId={aiExecutionId} />
      </div>}
      {loadedTargets.length > 0 ? (
        <>
          <QueryContextBar
            target={activeTarget}
            activeDatabase={activeDatabase}
            navigatorTargets={navigatorTargets}
            activeTargetId={activeTargetId}
            filters={filters}
            engines={engines}
            pageInfo={navigatorPageInfo}
            onSelect={setActiveTargetFromNavigator}
            onFilterChange={updateFilter}
            onLoadMore={loadMoreTargets}
            loadingMore={targetsLoading}
            onLoadAllEngines={loadAllEngines}
            loadingEngines={enginesLoading}
            targetLoadError={targetLoadError}
            searchError={hasCurrentSearchError}
            onRetrySearch={retrySearch}
            objectsOpen={objectsOpen}
            compactObjectsLayout={compactObjectsLayout}
            onObjectsToggle={() => setObjectsOpen((prev) => !prev)}
            onMobileObjectsOpenChange={setMobileObjectsOpen}
            desktopObjectsTriggerRef={desktopObjectsTriggerRef}
            mobileObjectsTriggerRef={mobileObjectsTriggerRef}
            environmentScoped={typeof environmentId === "number"}
            onShowAllEnvironments={showAllEnvironments}
            navigatorOpenRequest={navigatorOpenRequest}
            activeQueries={<ActiveQueriesSheet />}
            catalogSearch={environmentId !== null && <QueryCatalogSearch
              environmentId={environmentId}
              onSelect={(target, detail, trigger) => {
                setLoadedTargets((current) => current.map((item) => item.resourceId === target.resourceId ? target : item));
                setTargetCache((current) => {
                  const items = new Map(current.environmentId === environmentId ? current.items : undefined);
                  items.set(target.resourceId, target);
                  return { environmentId, items };
                });
                setCatalogSelection({ targetId: target.resourceId, detail, trigger, opened: false });
              }}
            />}
          />
          {catalogSelection?.opened && catalogSelection.targetId === activeTargetId && (
            <QueryObjectInspector
              open
              onClose={() => {
                const trigger = catalogSelection.trigger;
                setCatalogSelection(null);
                requestAnimationFrame(() => { if (trigger?.isConnected) trigger.focus(); });
              }}
              targetId={catalogSelection.targetId}
              detail={catalogSelection.detail}
              triggerElement={catalogSelection.trigger}
            />
          )}
          {activeTarget?.availableActions.clickHousePreview && !activeTarget.availableActions.run ? (
            <ClickHousePreview key={activeTarget.resourceId} targetId={activeTarget.resourceId} />
          ) : activeTarget ? (
            <div data-testid="query-workbench-grid" className="flex min-h-0 min-w-0 flex-1">
            {/* Desktop objects pane — only mount explorer when open so locked
                targets never issue unsolicited schema requests. */}
            {objectsOpen && !compactObjectsLayout && (
              <>
                <aside
                  className="hidden shrink-0 border-r border-border bg-card overflow-y-auto lg:block"
                  style={{ width: inlineObjectsWidth }}
                  aria-label={t("schema.objectsLabel")}
                >
                  <div className="flex items-center justify-between border-b border-border px-3 py-2">
                    <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                      {t("schema.objectsLabel")}
                    </span>
                    <button
                      type="button"
                      onClick={() => setObjectsOpen(false)}
                      className="ch-interactive rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                      aria-label={t("schema.closeObjects")}
                    >
                      <XCircle className="size-3.5" aria-hidden />
                    </button>
                  </div>
                  <div className="p-2">
                    {activeTarget.clickHouseGeneration ? (
                      <ClickHouseWorksheetObjects catalog={chCatalog} />
                    ) : activeTarget.capability.queryKind === "redis" && activeTarget.availableActions.run ? (
                      <RedisObjects target={activeTarget} label={t("schema.redisKeys")} />
                    ) : activeTarget.capability.queryKind === "mongo" && activeTarget.availableActions.run ? (
                      <MongoObjects target={activeTarget} label={t("schema.mongoCollections")} />
                    ) : canBrowseSchema(activeTarget) ? (
                      <QueryObjectExplorer
                        key={activeTarget.resourceId}
                        targetId={activeTarget.resourceId}
                        store={schemaStore}
                        connections={activeTarget.connectionContext.engine === "postgresql" ? activeTarget.connections : undefined}
                        onPreviewRequest={handlePreviewRequest}
                        onInsertObject={handleInsertObject}
                      />
                    ) : (
                      <p className="p-2 text-sm text-muted-foreground">{t("schema.locked")}</p>
                    )}
                  </div>
                </aside>

                <button
                  ref={handleObjectsResizeHandleRef}
                  type="button"
                  role="separator"
                  aria-orientation="vertical"
                  aria-valuemin={MIN_OBJECTS_WIDTH}
                  aria-valuemax={maxObjectsResizeWidth}
                  aria-valuenow={inlineObjectsWidth}
                  aria-label={t("schema.resizeObjects")}
                  tabIndex={0}
                  onPointerDown={handleObjectsResizePointerDown}
                  onKeyDown={(e) => {
                    const step = e.shiftKey ? 20 : 10;
                    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                    const delta = e.key === "ArrowLeft" ? -step : step;
                    const next = Math.max(MIN_OBJECTS_WIDTH, Math.min(maxObjectsResizeWidth, inlineObjectsWidth + delta));
                    if (next === inlineObjectsWidth) return;
                    setObjectsPaneWidth(next);
                    window.localStorage.setItem(OBJECTS_WIDTH_STORAGE_KEY, String(next));
                  }}
                  data-dragging={isResizingObjects ? "true" : undefined}
                  className="group hidden w-1.5 cursor-col-resize touch-none items-center justify-center bg-muted/30 transition-colors duration-[var(--motion-micro)] hover:bg-primary/20 data-[dragging=true]:bg-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 lg:flex"
                >
                  <span
                    className="h-8 w-0.5 rounded-full bg-border transition-colors duration-[var(--motion-micro)] group-hover:bg-primary/60 group-data-[dragging=true]:bg-primary"
                    aria-hidden
                  />
                </button>
              </>
            )}

            {/* Mobile Object Explorer Sheet — bottom drawer; editor stays primary. */}
            <Sheet open={mobileObjectsOpen} onOpenChange={setMobileObjectsOpen}>
              <SheetContent
                side="bottom"
                className="max-h-[85dvh] overflow-y-auto"
                showCloseButton={false}
                finalFocus={() => {
                  const desktopTrigger = desktopObjectsTriggerRef.current;
                  return desktopTrigger?.getClientRects().length ? desktopTrigger : mobileObjectsTriggerRef.current;
                }}
              >
                <SheetHeader className="flex flex-row items-start justify-between gap-2 pr-2">
                  <SheetTitle>{t("schema.title")}</SheetTitle>
                  <button
                    type="button"
                    onClick={() => setMobileObjectsOpen(false)}
                    className="ch-interactive rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label={t("schema.closeObjects")}
                  >
                    <XCircle className="size-4" aria-hidden />
                  </button>
                </SheetHeader>
                <div className="min-w-0 px-4 pb-4">
                  {activeTarget.clickHouseGeneration ? (
                    <ClickHouseWorksheetObjects catalog={chCatalog} />
                  ) : activeTarget.capability.queryKind === "redis" && activeTarget.availableActions.run ? (
                    <RedisObjects target={activeTarget} label={t("schema.redisKeys")} />
                  ) : activeTarget.capability.queryKind === "mongo" && activeTarget.availableActions.run ? (
                    <MongoObjects target={activeTarget} label={t("schema.mongoCollections")} />
                  ) : canBrowseSchema(activeTarget) ? (
                    <QueryObjectExplorer
                      key={activeTarget.resourceId}
                      targetId={activeTarget.resourceId}
                      store={schemaStore}
                      connections={activeTarget.connectionContext.engine === "postgresql" ? activeTarget.connections : undefined}
                      onPreviewRequest={handlePreviewRequest}
                      onInsertObject={handleInsertObject}
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">{t("schema.locked")}</p>
                  )}
                </div>
              </SheetContent>
            </Sheet>

            <div className="min-w-0 flex-1">
              {activeTarget.availableActions.clickHousePreview && <details className="border-b p-2"><summary className="cursor-pointer text-sm">{t("clickHousePreview.title")}</summary><ClickHousePreview key={activeTarget.resourceId} targetId={activeTarget.resourceId} /></details>}
              <QueryEditorShell
                aiExecutionId={aiExecutionId}
                clickHouseCatalog={chCatalog}
                targets={cachedTargets}
                activeTarget={activeTarget}
                targetSelectionVersion={targetSelectionVersion}
                catalogLocation={catalogSelection && !catalogSelection.opened ? {
                  targetId: catalogSelection.targetId,
                  database: catalogSelection.detail.database,
                  schema: catalogSelection.detail.schema,
                } : null}
                onCatalogOpened={(opened) => setCatalogSelection((current) => opened && current ? { ...current, opened: true } : null)}
                explicitActiveTarget={initialActiveTargetId !== undefined}
                onActiveTargetChange={setActiveTargetFromWorksheet}
                onActiveDatabaseChange={setActiveDatabase}
                schemaStore={schemaStore}
                pendingPreviewEvent={pendingPreviewEvent}
                onPreviewConsumed={() => setPendingPreviewEvent(null)}
                pendingInsertEvent={pendingInsertEvent}
                onInsertConsumed={() => setPendingInsertEvent(null)}
                onChooseTarget={() => setNavigatorOpenRequest((v) => v + 1)}
              />
            </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 items-center justify-center px-4 py-8 text-center">
              <div>
                <p className="text-sm font-medium text-foreground">{t("unavailableTarget.title")}</p>
                <p className="mt-1 text-sm text-muted-foreground">{t("unavailableTarget.description")}</p>
              </div>
            </div>
          )}
        </>
      ) : (
        <EmptyState title={t("empty.title")} description={t("empty.description")} />
      )}
    </div>
  );
}

function RedisObjects({ target, label }: { target: QueryTarget; label: string }) {
  return <NativeObjects target={target} label={label} parentKind="redis_key" childKind="redis_hash_field" />;
}

function MongoObjects({ target, label }: { target: QueryTarget; label: string }) {
  return <NativeObjects target={target} label={label} parentKind="mongo_collection" childKind="mongo_field" />;
}

function NativeObjects({ target, label, parentKind, childKind }: { target: QueryTarget; label: string; parentKind: string; childKind: string }) {
  return (
    <ul aria-label={label} className="space-y-1 p-2 font-mono text-xs">
      {target.schemaPreview.filter((node) => node.kind === parentKind).map((node) => {
        const fields = node.children?.filter((child) => child.kind === childKind) ?? [];
        return (
          <li key={node.name} className="break-all">
            {node.name}
            {fields.length > 0 ? (
              <ul className="ml-2 mt-1 space-y-1 border-l border-border pl-2">
                {fields.map((field) => (
                  <li key={field.name} className="break-all">{field.name}</li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

type QueryContextBarProps = {
  target: QueryTarget | null;
  activeDatabase: string | null;
  navigatorTargets: QueryTarget[];
  activeTargetId: number | null;
  filters: WorkbenchFilters;
  engines: string[];
  pageInfo: PageInfo;
  onSelect: (resourceId: number) => void;
  onFilterChange: (patch: Partial<WorkbenchFilters>) => void;
  onLoadMore: () => void;
  loadingMore: boolean;
  onLoadAllEngines: () => void;
  loadingEngines: boolean;
  targetLoadError: string | null;
  searchError: boolean;
  onRetrySearch: () => void;
  objectsOpen: boolean;
  compactObjectsLayout: boolean;
  onObjectsToggle: () => void;
  onMobileObjectsOpenChange: (open: boolean) => void;
  desktopObjectsTriggerRef: RefObject<HTMLButtonElement | null>;
  mobileObjectsTriggerRef: RefObject<HTMLButtonElement | null>;
  environmentScoped: boolean;
  onShowAllEnvironments: () => void;
  activeQueries?: ReactNode;
  catalogSearch?: ReactNode;
  navigatorOpenRequest: number;
};

function QueryContextBar({
  target,
  activeDatabase,
  navigatorTargets,
  activeTargetId,
  filters,
  engines,
  pageInfo,
  onSelect,
  onFilterChange,
  onLoadMore,
  loadingMore,
  onLoadAllEngines,
  loadingEngines,
  targetLoadError,
  searchError,
  onRetrySearch,
  objectsOpen,
  compactObjectsLayout,
  onObjectsToggle,
  onMobileObjectsOpenChange,
  desktopObjectsTriggerRef,
  mobileObjectsTriggerRef,
  environmentScoped,
  onShowAllEnvironments,
  navigatorOpenRequest,
  activeQueries,
  catalogSearch,
}: QueryContextBarProps) {
  const t = useTranslations("queryWorkbench");
  const navigator = (
    <QueryWorkbenchNavigator
      targets={navigatorTargets}
      activeTargetId={activeTargetId}
      filters={filters}
      engines={engines}
      pageInfo={pageInfo}
      onSelect={onSelect}
      onFilterChange={onFilterChange}
      onLoadMore={onLoadMore}
      loadingMore={loadingMore}
      onLoadAllEngines={onLoadAllEngines}
      loadingEngines={loadingEngines}
      targetLoadError={targetLoadError}
      searchError={searchError}
      onRetrySearch={onRetrySearch}
      environmentScoped={environmentScoped}
      onShowAllEnvironments={onShowAllEnvironments}
      openRequest={navigatorOpenRequest}
    />
  );

  if (!target) {
    return (
      <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-2 border-b border-border bg-muted/30 px-3 py-1">
        <span className="min-w-0 flex-1" />
        {activeQueries}
        {catalogSearch}
        {navigator}
      </div>
    );
  }

  const isProduction = target.connectionContext.environment === "production";
  const isReady = target.readiness === "ready";
  const truncatedName = target.displayName.length > 32
    ? `${target.displayName.slice(0, 30)}…`
    : target.displayName;

  return (
    <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-border bg-muted/30 px-3 py-1">
      <div className="flex min-w-0 flex-1 basis-56 flex-wrap items-center gap-2">
        <span
          className="max-w-[200px] truncate text-sm font-medium text-foreground"
          title={target.displayName}
        >
          {truncatedName}
        </span>

        {activeDatabase && (
          <Badge variant="secondary" className="gap-1 text-xs">
            <Database className="size-3" aria-hidden />
            <span className="max-w-[120px] truncate">{activeDatabase}</span>
          </Badge>
        )}

        <Badge
          variant="secondary"
          className={cn(
            "text-xs",
            isProduction && "border-amber-500/30 text-amber-700 dark:text-amber-300",
          )}
        >
          {target.connectionContext.environment}
        </Badge>

        <Badge
          variant="secondary"
          className={cn(
            "text-xs",
            isReady
              ? "border-green-500/30 text-green-800 dark:text-green-300"
              : "border-amber-500/30 text-amber-700 dark:text-amber-300",
          )}
        >
          {isReady ? (
            <Check className="size-3" aria-hidden />
          ) : (
            <TriangleAlert className="size-3" aria-hidden />
          )}
          {t(readinessLabelKey(target.readiness))}
        </Badge>
      </div>

      <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
        {!compactObjectsLayout && (
          <Button
            ref={desktopObjectsTriggerRef}
            type="button"
            variant={objectsOpen ? "secondary" : "ghost"}
            size="sm"
            className="hidden h-7 gap-1.5 text-xs lg:inline-flex"
            onClick={onObjectsToggle}
            aria-pressed={objectsOpen}
          >
            <ListTree className="size-3.5" aria-hidden />
            {t("schema.objectsLabel")}
          </Button>
        )}

        <Button
          ref={mobileObjectsTriggerRef}
          type="button"
          variant="ghost"
          size="sm"
          className={cn("h-7 gap-1.5 text-xs", !compactObjectsLayout && "lg:hidden")}
          onClick={() => onMobileObjectsOpenChange(true)}
          aria-label={t("schema.openObjects")}
        >
          <ListTree className="size-3.5" aria-hidden />
          {t("schema.objectsLabel")}
        </Button>

        {activeQueries}
        {catalogSearch}
        {navigator}
      </div>
    </div>
  );
}
