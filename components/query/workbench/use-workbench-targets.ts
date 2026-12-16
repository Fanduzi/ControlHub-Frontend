"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import { parsePositiveDecimalInteger } from "@/lib/list-page-search-params";
import { usePathname, useRouter, useSearchParams } from "@/lib/router";
import {
  collectEngines,
  isAllFilter,
  type WorkbenchFilters,
} from "@/lib/query-target-display";
import { getQueryTargets } from "@/services/query-targets";
import type { QueryTarget } from "@/types/query-target";
import type { PageInfo } from "@/types/resource";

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

function getInitialActiveTargetId(targets: QueryTarget[]): number | null {
  return (
    targets.find((target) => target.availableActions.run === true)?.resourceId ??
    targets[0]?.resourceId ??
    null
  );
}

export function useWorkbenchTargets({
  targets,
  pageInfo,
  initialFilters,
  initialActiveTargetId,
  environmentId,
}: {
  targets: QueryTarget[];
  pageInfo: PageInfo;
  initialFilters: WorkbenchFilters;
  initialActiveTargetId?: number | null;
  environmentId?: number | null;
}) {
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
  const [activeTargetId, setActiveTargetId] = useState<number | null>(
    initialActiveTargetId === undefined
      ? getInitialActiveTargetId(targets)
      : initialActiveTargetId,
  );
  const [targetSelectionVersion, setTargetSelectionVersion] = useState(0);
  const [activeDatabase, setActiveDatabaseState] = useState<string | null>(
    () => searchParams.get("database")?.trim() || null,
  );
  const editorReportedDatabaseRef = useRef(false);

  const setActiveDatabase = useCallback((database: string | null) => {
    editorReportedDatabaseRef.current = true;
    setActiveDatabaseState(database);
  }, []);

  const urlTargetId = searchParams.get("targetId");
  const [prevUrlTargetId, setPrevUrlTargetId] = useState(urlTargetId);
  if (prevUrlTargetId !== urlTargetId) {
    setPrevUrlTargetId(urlTargetId);
    const parsedTargetId = urlTargetId ? parsePositiveDecimalInteger(urlTargetId) : undefined;
    if (parsedTargetId !== undefined && parsedTargetId !== activeTargetId) {
      setActiveTargetId(parsedTargetId);
      setTargetSelectionVersion((version) => version + 1);
    }
  }

  const searchGeneration = useRef(0);
  const exactTargetGeneration = useRef(0);
  const exactTargetController = useRef<AbortController | null>(null);
  const exactTargetAttempt = useRef<{
    readonly environmentId: number | undefined;
    readonly resourceId: number;
  } | null>(null);

  useEffect(
    () => () => {
      exactTargetGeneration.current += 1;
      exactTargetController.current?.abort();
      exactTargetController.current = null;
    },
    [],
  );

  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    if (activeTargetId) params.set("targetId", String(activeTargetId));
    if (editorReportedDatabaseRef.current) {
      if (activeDatabase) {
        params.set("database", activeDatabase);
      } else {
        params.delete("database");
      }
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
      targetCache.environmentId === environmentId ? targetCache.items : undefined,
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
    if (!navigatorPageInfo.hasNextPage || targetsLoading || environmentId === null) {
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
          previous.environmentId === environmentId ? previous.items : undefined,
        );
        items.set(resourceId, selectedTarget);
        return { environmentId, items };
      });
    }
    setActiveTargetId(resourceId);
    setActiveDatabaseState(null);
    setTargetSelectionVersion((version) => version + 1);
    const params = new URLSearchParams(searchParams.toString());
    params.set("targetId", String(resourceId));
    params.delete("database");
    params.delete("sql");
    params.delete("schema");
    params.delete("handoff");
    router.replace(`${pathname}?${params.toString()}`);
  }

  const fetchExactTarget = useCallback(
    (resourceId: number) => {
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
          if (controller.signal.aborted || generation !== exactTargetGeneration.current) {
            return;
          }
          exactTargetController.current = null;
          const exactTarget = response.items.find((target) => target.resourceId === resourceId);
          if (!exactTarget) return;
          setTargetCache((previous) => {
            const items = new Map(
              previous.environmentId === environmentId ? previous.items : undefined,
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
    },
    [environmentId],
  );

  const setActiveTargetFromWorksheet = useCallback(
    (resourceId: number) => {
      if (targetsById.has(resourceId)) {
        exactTargetGeneration.current += 1;
        exactTargetController.current?.abort();
        exactTargetController.current = null;
        exactTargetAttempt.current = null;
        setActiveTargetId(resourceId);
        return;
      }
      fetchExactTarget(resourceId);
    },
    [fetchExactTarget, targetsById],
  );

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

  function upsertCatalogTarget(target: QueryTarget) {
    setLoadedTargets((current) =>
      current.map((item) => (item.resourceId === target.resourceId ? target : item)),
    );
    setTargetCache((current) => {
      const items = new Map(current.environmentId === environmentId ? current.items : undefined);
      items.set(target.resourceId, target);
      return { environmentId, items };
    });
  }

  const retireTransientHandoffParams = useCallback(() => {
    const params = new URLSearchParams(searchParams.toString());
    let changed = false;
    for (const key of ["sql", "handoff", "schema"] as const) {
      if (params.has(key)) {
        params.delete(key);
        changed = true;
      }
    }
    if (changed) {
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname);
    }
  }, [pathname, router, searchParams]);

  return {
    searchParams,
    filters,
    loadedTargets,
    cachedTargets,
    navigatorTargets,
    navigatorPageInfo,
    engines,
    activeTargetId,
    activeTarget,
    activeDatabase,
    setActiveDatabase,
    retireTransientHandoffParams,
    targetSelectionVersion,
    targetsLoading,
    enginesLoading,
    targetLoadError,
    hasCurrentSearchError,
    updateFilter,
    loadMoreTargets,
    loadAllEngines,
    retrySearch,
    setActiveTargetFromNavigator,
    setActiveTargetFromWorksheet,
    showAllEnvironments,
    upsertCatalogTarget,
  };
}
