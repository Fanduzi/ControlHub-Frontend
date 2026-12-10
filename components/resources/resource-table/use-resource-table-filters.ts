"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { useTranslations } from "use-intl";

import {
  buildMultiSelectParams,
  readMultiSelectValues,
} from "@/components/blocks/multi-select-filter";
import { useDebounceCallback } from "@/hooks/use-debounce";
import { formatLabel } from "@/lib/format";
import { normalizeLabelFilter } from "@/lib/list-page-search-params";
import { usePathname, useRouter, useSearchParams } from "@/lib/router";
import type { DictionaryItem, ResourceTypeDefinition } from "@/types/settings";
import type { ResourceListViewModel } from "@/types/view-models";

export type FilterOption = {
  value: string;
  label: string;
};

type UseResourceTableFiltersOptions = {
  resources: ResourceListViewModel[];
  resourceTypes: ResourceTypeDefinition[];
  lifecycleStatuses: DictionaryItem[];
  healthStatuses: DictionaryItem[];
  availableSubtypes?: string[];
};

function updateMultiSelectParams(
  pathname: string,
  navigate: (url: string) => void,
  searchParams: URLSearchParams,
  key: string,
  values: string[],
) {
  const params = buildMultiSelectParams(searchParams, key, values);
  navigate(`${pathname}?${params.toString()}`);
}

export function useResourceTableFilters({
  resources,
  resourceTypes,
  lifecycleStatuses,
  healthStatuses,
  availableSubtypes,
}: UseResourceTableFiltersOptions) {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const replaceUrl = useCallback(
    (url: string) => {
      startTransition(() => {
        router.replace(url);
      });
    },
    [router],
  );

  const search = searchParams.get("q") ?? "";
  const archiveFilter =
    searchParams.get("archiveFilter") ??
    (searchParams.get("archivedOnly") === "true" ? "archivedOnly" : null) ??
    (searchParams.get("includeArchived") === "true" ? "includeArchived" : "all");
  const [searchDraft, setSearchDraft] = useState(search);
  const [labelDraft, setLabelDraft] = useState("");

  const selectedTypeValues = useMemo(
    () => readMultiSelectValues(searchParams, "resourceType"),
    [searchParams],
  );
  const selectedSubtypeValues = useMemo(
    () => readMultiSelectValues(searchParams, "resourceSubtype"),
    [searchParams],
  );
  const selectedLifecycleValues = useMemo(
    () => readMultiSelectValues(searchParams, "lifecycleStatus"),
    [searchParams],
  );
  const selectedHealthValues = useMemo(
    () => readMultiSelectValues(searchParams, "healthStatus"),
    [searchParams],
  );
  const urlLabelValues = useMemo(
    () =>
      searchParams
        .getAll("label")
        .map(normalizeLabelFilter)
        .filter((label): label is string => label !== undefined),
    [searchParams],
  );
  const [selectedLabelValues, setSelectedLabelValues] = useState(urlLabelValues);

  useEffect(() => {
    setSearchDraft(search);
  }, [search]);

  useEffect(() => {
    setSelectedLabelValues(urlLabelValues);
  }, [searchParams, urlLabelValues]);

  const replaceSearchParams = useCallback(
    (updates: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());

      Object.entries(updates).forEach(([key, value]) => {
        if (value === null) {
          params.delete(key);
          return;
        }

        params.set(key, value);
      });

      params.set("page", "1");
      replaceUrl(`${pathname}?${params.toString()}`);
    },
    [pathname, replaceUrl, searchParams],
  );

  const debouncedSearch = useDebounceCallback((value: string) => {
    replaceSearchParams({ q: value.trim() || null });
  }, 300);

  const handleSearchChange = useCallback(
    (nextValue: string) => {
      setSearchDraft(nextValue);
      debouncedSearch(nextValue);
    },
    [debouncedSearch],
  );

  const hasActiveFilters =
    search !== "" ||
    selectedTypeValues.length > 0 ||
    selectedSubtypeValues.length > 0 ||
    selectedLifecycleValues.length > 0 ||
    selectedHealthValues.length > 0 ||
    selectedLabelValues.length > 0 ||
    Boolean(searchParams.get("ownerId")) ||
    archiveFilter !== "all";

  const handleClearFilters = useCallback(() => {
    debouncedSearch.cancel();
    setSearchDraft("");
    setLabelDraft("");
    setSelectedLabelValues([]);
    const params = new URLSearchParams(searchParams.toString());
    for (const key of [
      "q",
      "resourceType",
      "resourceSubtype",
      "lifecycleStatus",
      "healthStatus",
      "label",
      "ownerId",
      "archiveFilter",
      "includeArchived",
      "archivedOnly",
    ]) {
      params.delete(key);
    }
    params.set("page", "1");
    replaceUrl(`${pathname}?${params.toString()}`);
  }, [debouncedSearch, pathname, replaceUrl, searchParams]);

  const subtypeOptions = useMemo(
    () =>
      (availableSubtypes?.length
        ? [...availableSubtypes]
        : Array.from(
            new Set(resources.map((resource) => resource.resourceSubtype).filter(Boolean)),
          )
      ).sort(),
    [availableSubtypes, resources],
  );

  const handleTypeChange = useCallback(
    (values: string[]) => {
      updateMultiSelectParams(pathname, replaceUrl, searchParams, "resourceType", values);
    },
    [pathname, replaceUrl, searchParams],
  );

  const handleSubtypeChange = useCallback(
    (values: string[]) => {
      updateMultiSelectParams(pathname, replaceUrl, searchParams, "resourceSubtype", values);
    },
    [pathname, replaceUrl, searchParams],
  );

  const handleLifecycleChange = useCallback(
    (values: string[]) => {
      updateMultiSelectParams(pathname, replaceUrl, searchParams, "lifecycleStatus", values);
    },
    [pathname, replaceUrl, searchParams],
  );

  const handleHealthChange = useCallback(
    (values: string[]) => {
      updateMultiSelectParams(pathname, replaceUrl, searchParams, "healthStatus", values);
    },
    [pathname, replaceUrl, searchParams],
  );

  const updateLabelFilters = useCallback(
    (values: string[]) => {
      setSelectedLabelValues(values);
      updateMultiSelectParams(pathname, replaceUrl, searchParams, "label", values);
    },
    [pathname, replaceUrl, searchParams],
  );

  const handleAddLabelFilter = useCallback(() => {
    const label = normalizeLabelFilter(labelDraft);
    if (!label || selectedLabelValues.includes(label)) return;
    updateLabelFilters([...selectedLabelValues, label]);
    setLabelDraft("");
  }, [labelDraft, selectedLabelValues, updateLabelFilters]);

  const handleArchiveFilterChange = useCallback(
    (value: string | null) => {
      replaceSearchParams({
        archiveFilter: !value || value === "all" ? null : value,
        includeArchived: null,
        archivedOnly: null,
      });
    },
    [replaceSearchParams],
  );

  // Self-describing archive filter trigger label
  const archiveTriggerText =
    archiveFilter === "all"
      ? `${t("tables.resources.filterArchive")}: ${t("tables.resources.allArchive")}`
      : `${t("tables.resources.filterArchive")}: ${
          archiveFilter === "includeArchived"
            ? t("tables.resources.includeArchived")
            : t("tables.resources.archivedOnly")
        }`;

  const typeOptions: FilterOption[] = useMemo(
    () =>
      resourceTypes.map((rt) => ({
        value: rt.key,
        label: rt.label,
      })),
    [resourceTypes],
  );

  const subtypeFilterOptions: FilterOption[] = useMemo(
    () =>
      subtypeOptions.map((subtype) => ({
        value: subtype,
        label: formatLabel(subtype),
      })),
    [subtypeOptions],
  );

  const lifecycleOptions: FilterOption[] = useMemo(
    () =>
      lifecycleStatuses.map((status) => ({
        value: status.key,
        label: t.has(`statusValues.${status.key}`)
          ? t(`statusValues.${status.key}`)
          : status.label,
      })),
    [lifecycleStatuses, t],
  );

  const healthOptions: FilterOption[] = useMemo(
    () =>
      healthStatuses.map((status) => ({
        value: status.key,
        label: t.has(`statusValues.${status.key}`)
          ? t(`statusValues.${status.key}`)
          : status.label,
      })),
    [healthStatuses, t],
  );

  return {
    router,
    pathname,
    searchParams,
    isPending,
    searchDraft,
    labelDraft,
    setLabelDraft,
    archiveFilter,
    archiveTriggerText,
    selectedTypeValues,
    selectedSubtypeValues,
    selectedLifecycleValues,
    selectedHealthValues,
    selectedLabelValues,
    typeOptions,
    subtypeFilterOptions,
    lifecycleOptions,
    healthOptions,
    hasActiveFilters,
    handleSearchChange,
    handleClearFilters,
    handleTypeChange,
    handleSubtypeChange,
    handleLifecycleChange,
    handleHealthChange,
    updateLabelFilters,
    handleAddLabelFilter,
    handleArchiveFilterChange,
  };
}

export type ResourceTableFiltersState = ReturnType<typeof useResourceTableFilters>;
