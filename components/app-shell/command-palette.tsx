"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "@/lib/router";
import { useTheme } from "next-themes";
import { useTranslations } from "use-intl";

import {
  AlignLeft,
  ArrowLeft,
  ArrowRight,
  BookMarked,
  Columns3,
  CopyPlus,
  Database,
  History,
  Moon,
  Plus,
  ServerCog,
  Star,
  Sun,
  Table2,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { Skeleton } from "@/components/ui/skeleton";

import { useAdminRole } from "@/lib/auth-role";
import {
  getSearchableNavigationItems,
  getVisibleNavigationGroups,
  getVisibleQuickJumpEntries,
  type ConsoleSearchableSectionId,
} from "@/lib/navigation";
import { sortTargetsForPicker } from "@/lib/query-target-display";
import { localizeResourceType } from "@/lib/resource-summary";
import { searchDataDictionary } from "@/services/data-dictionary";
import { getQueryTargets } from "@/services/query-targets";
import { listResources } from "@/services/resources";
import { useEnvironment } from "@/components/providers/environment-provider";
import type { SchemaCatalogMatch } from "@/types/query-schema";
import type { QueryTarget } from "@/types/query-target";
import type { Resource } from "@/types/resource";

type CommandPaletteProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const ENGINE_DISPLAY_LABELS: Record<string, string> = {
  mysql: "MySQL",
  postgresql: "PostgreSQL",
  postgres: "PostgreSQL",
  tidb: "TiDB",
  clickhouse: "ClickHouse",
  redis: "Redis",
  mongodb: "MongoDB",
  mongo: "MongoDB",
};

const EMPTY_QUERY_TARGET_LIMIT = 6;
const SEARCH_QUERY_TARGET_LIMIT = 10;
const DICTIONARY_SEARCH_LIMIT = 6;
const DICTIONARY_MIN_QUERY_LENGTH = 2;

export function formatQueryTargetEngine(engine: string): string {
  const normalized = engine.trim().toLowerCase();
  if (!normalized) return "";
  return ENGINE_DISPLAY_LABELS[normalized] ?? engine.trim();
}

function isEnabledQueryTarget(target: QueryTarget): boolean {
  return (
    target.readiness !== "disabled" &&
    (target.availableActions?.run === true ||
      target.governance?.executionEnabled === true ||
      target.readiness === "ready")
  );
}

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const onQueryPage = pathname === "/query";
  const { setTheme, theme } = useTheme();
  const isAdmin = useAdminRole();
  const visibleNavigationGroups = useMemo(
    () => getVisibleNavigationGroups(isAdmin),
    [isAdmin],
  );
  const visibleQuickJumpEntries = useMemo(
    () => getVisibleQuickJumpEntries(isAdmin),
    [isAdmin],
  );
  const searchableNavigationItems = useMemo(
    () => getSearchableNavigationItems(isAdmin),
    [isAdmin],
  );
  const { environments } = useEnvironment();
  const [query, setQuery] = useState("");
  const [resources, setResources] = useState<Resource[]>([]);
  const [queryTargets, setQueryTargets] = useState<QueryTarget[]>([]);
  const [dictionaryMatches, setDictionaryMatches] = useState<
    SchemaCatalogMatch[]
  >([]);
  const [isSearchingPending, setIsSearchingPending] = useState(false);
  const [isDictionarySearching, setIsDictionarySearching] = useState(false);
  const searchGeneration = useRef(0);
  const dictionarySearchGeneration = useRef(0);
  const trimmedQuery = query.trim().toLowerCase();
  const isSearching = trimmedQuery.length > 0;

  const getNavigationLabel = useCallback(
    (sectionId: ConsoleSearchableSectionId): string => {
      if (sectionId === "machinePrincipals" && isAdmin === false) {
        return t("navigation.machinePrincipals.personalTitle");
      }
      return t(`navigation.${sectionId}.title`);
    },
    [isAdmin, t],
  );

  const getNavigationDescription = useCallback(
    (sectionId: ConsoleSearchableSectionId): string => {
      if (sectionId === "machinePrincipals" && isAdmin === false) {
        return t("navigation.machinePrincipals.personalDescription");
      }
      return t(`navigation.${sectionId}.description`);
    },
    [isAdmin, t],
  );

  const handleQueryChange = useCallback((value: string) => {
    setQuery(value);
    setResources([]);
    setDictionaryMatches([]);
    const trimmed = value.trim();
    setIsSearchingPending(trimmed.length > 0);
    setIsDictionarySearching(trimmed.length >= DICTIONARY_MIN_QUERY_LENGTH);
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (!open && document.querySelector('[data-byoa-modal-open="true"]'))
          return;
        onOpenChange(!open);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void getQueryTargets(
      { page: 1, pageSize: 50 },
      { signal: controller.signal },
    )
      .then((response) => {
        if (controller.signal.aborted) return;
        const items = Array.isArray(response?.items) ? response.items : [];
        const enabled = sortTargetsForPicker(
          items.filter(isEnabledQueryTarget),
        );
        setQueryTargets((prev) =>
          enabled.length === 0 && prev.length === 0 ? prev : enabled,
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setQueryTargets((prev) => (prev.length === 0 ? prev : []));
        }
      });
    return () => controller.abort();
  }, [open]);

  useEffect(() => {
    const search = query.trim();
    const generation = ++searchGeneration.current;

    if (!search) return;

    const timer = setTimeout(async () => {
      try {
        const response = await listResources({ q: search, pageSize: 10 });
        if (generation === searchGeneration.current)
          setResources(response.items);
      } catch {
        if (generation === searchGeneration.current) setResources([]);
      } finally {
        if (generation === searchGeneration.current) {
          setIsSearchingPending(false);
        }
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const search = query.trim();
    const generation = ++dictionarySearchGeneration.current;

    if (!open || search.length < DICTIONARY_MIN_QUERY_LENGTH) {
      setDictionaryMatches([]);
      setIsDictionarySearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await searchDataDictionary(search, {
          signal: controller.signal,
        });
        if (
          !controller.signal.aborted &&
          generation === dictionarySearchGeneration.current
        ) {
          setDictionaryMatches(
            Array.isArray(response?.items)
              ? response.items.slice(0, DICTIONARY_SEARCH_LIMIT)
              : [],
          );
        }
      } catch {
        if (
          !controller.signal.aborted &&
          generation === dictionarySearchGeneration.current
        ) {
          setDictionaryMatches([]);
        }
      } finally {
        if (
          !controller.signal.aborted &&
          generation === dictionarySearchGeneration.current
        ) {
          setIsDictionarySearching(false);
        }
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  const runCommand = useCallback(
    (command: () => void) => {
      // Close first and let it commit so Dialog unmount focus restore runs
      // before the command's own focus move.
      onOpenChange(false);
      setTimeout(command, 0);
    },
    [onOpenChange],
  );

  const environmentNames = useMemo(
    () =>
      new Map(
        environments.map((environment) => [environment.id, environment.name]),
      ),
    [environments],
  );

  const visibleSearchNavItems = useMemo(() => {
    if (!trimmedQuery) return [];
    return searchableNavigationItems.filter((item) => {
      const title = getNavigationLabel(item.id);
      const description = getNavigationDescription(item.id);
      const haystack = [
        title,
        description,
        item.id,
        item.href,
        ...(item.keywords ?? []),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(trimmedQuery);
    });
  }, [
    trimmedQuery,
    searchableNavigationItems,
    getNavigationLabel,
    getNavigationDescription,
  ]);

  const visibleQueryTargets = useMemo(() => {
    if (!trimmedQuery) {
      return queryTargets.slice(0, EMPTY_QUERY_TARGET_LIMIT);
    }
    return queryTargets
      .filter((target) => {
        const engineRaw = target.connectionContext.engine;
        const haystack = [
          target.displayName,
          target.resourceName,
          engineRaw,
          formatQueryTargetEngine(engineRaw),
          target.connectionContext.environment,
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(trimmedQuery);
      })
      .slice(0, SEARCH_QUERY_TARGET_LIMIT);
  }, [queryTargets, trimmedQuery]);

  const worksheetCommands = useMemo(
    () =>
      [
        {
          id: "new",
          icon: Plus,
          label: t("queryWorkbench.commands.newWorksheet"),
          shortcut: "Alt+Shift+N",
        },
        {
          id: "duplicate",
          icon: CopyPlus,
          label: t("queryWorkbench.commands.duplicateWorksheet"),
          shortcut: "Alt+Shift+D",
        },
        {
          id: "prevTab",
          icon: ArrowLeft,
          label: t("queryWorkbench.commands.previousWorksheet"),
          shortcut: "Alt+Shift+[",
        },
        {
          id: "nextTab",
          icon: ArrowRight,
          label: t("queryWorkbench.commands.nextWorksheet"),
          shortcut: "Alt+Shift+]",
        },
        {
          id: "teamSnippets",
          icon: BookMarked,
          label: t("queryWorkbench.commands.openTeamSnippets"),
          shortcut: undefined,
        },
        {
          id: "history",
          icon: History,
          label: t("queryWorkbench.commands.openHistory"),
          shortcut: undefined,
        },
        {
          id: "format",
          icon: AlignLeft,
          label: t("queryWorkbench.commands.formatSql"),
          shortcut: undefined,
        },
      ] as const,
    [t],
  );

  const visibleWorksheetCommands = useMemo(() => {
    if (!onQueryPage) return [];
    if (!trimmedQuery) return worksheetCommands;
    return worksheetCommands.filter(
      (item) =>
        item.label.toLowerCase().includes(trimmedQuery) ||
        item.id.includes(trimmedQuery),
    );
  }, [onQueryPage, trimmedQuery, worksheetCommands]);

  return (
    <CommandDialog
      open={open}
      onOpenChange={(nextOpen) => onOpenChange(nextOpen)}
      title={t("shell.openCommandPalette")}
      description={t("shell.commandPaletteHint")}
      className="top-[20%] max-w-lg border border-border shadow-xl sm:max-w-lg"
    >
      <Command shouldFilter={false} label={t("shell.openCommandPalette")}>
        <CommandInput
          placeholder={t("shell.searchPlaceholder")}
          onValueChange={handleQueryChange}
        />
        <CommandList className="p-1">
          {isSearching &&
          (isSearchingPending || isDictionarySearching) &&
          visibleSearchNavItems.length === 0 &&
          visibleQueryTargets.length === 0 &&
          visibleWorksheetCommands.length === 0 &&
          resources.length === 0 &&
          dictionaryMatches.length === 0 ? (
            <div
              role="status"
              aria-live="polite"
              className="space-y-1.5 px-2 py-2"
            >
              <span className="sr-only">{t("common.loading")}</span>
              <Skeleton className="h-7 w-full rounded-sm" />
              <Skeleton className="h-7 w-5/6 rounded-sm" />
              <Skeleton className="h-7 w-4/6 rounded-sm" />
            </div>
          ) : (
            <CommandEmpty className="text-muted-foreground">
              {t("common.noResults")}
            </CommandEmpty>
          )}

          {isSearching && visibleSearchNavItems.length > 0 && (
            <CommandGroup heading={t("shell.commandPalettePagesGroup")}>
              {visibleSearchNavItems.map((item) => {
                const Icon = item.icon;
                const label = getNavigationLabel(item.id);
                return (
                  <CommandItem
                    key={`search-nav-${item.id}`}
                    value={`nav-${item.id}`}
                    onSelect={() => runCommand(() => router.push(item.href))}
                  >
                    <Icon className="size-4" />
                    <span className="truncate font-medium">{label}</span>
                    {item.kind === "settingsShortcut" ? (
                      <CommandShortcut className="tracking-normal">
                        {t("navigation.settings.title")}
                      </CommandShortcut>
                    ) : null}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          )}

          {!isSearching &&
            visibleNavigationGroups.map((group) => (
              <CommandGroup key={group.id} heading={t(group.labelKey)}>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <CommandItem
                      key={item.id}
                      value={item.id}
                      onSelect={() => runCommand(() => router.push(item.href))}
                    >
                      <Icon className="size-4" />
                      {getNavigationLabel(item.id)}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}

          {!isSearching && visibleQuickJumpEntries.length > 0 && (
            <CommandGroup heading={t("shell.commandPaletteSettingsGroup")}>
              {visibleQuickJumpEntries.map((entry) => {
                const Icon = entry.icon;
                return (
                  <CommandItem
                    key={entry.id}
                    value={entry.id}
                    onSelect={() => runCommand(() => router.push(entry.href))}
                  >
                    <Icon className="size-4" />
                    {getNavigationLabel(entry.id)}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          )}

          {visibleQueryTargets.length > 0 && (
            <CommandGroup
              heading={t("queryWorkbench.commands.queryTargetsGroup")}
            >
              {visibleQueryTargets.map((target) => {
                const engineLabel = formatQueryTargetEngine(
                  target.connectionContext.engine,
                );
                return (
                  <CommandItem
                    key={target.resourceId}
                    value={`query-target-${target.resourceId}`}
                    onSelect={() =>
                      runCommand(() =>
                        router.push(`/query?targetId=${target.resourceId}`),
                      )
                    }
                  >
                    <Database className="size-4" />
                    <span className="truncate font-medium">
                      {target.displayName}
                    </span>
                    <CommandShortcut className="flex items-center gap-1.5 tracking-normal">
                      {engineLabel ? (
                        <Badge
                          variant="outline"
                          className="px-1.5 py-0 text-[10px] font-medium leading-tight"
                        >
                          {engineLabel}
                        </Badge>
                      ) : null}
                      {target.connectionContext.environment ? (
                        <span>{target.connectionContext.environment}</span>
                      ) : null}
                    </CommandShortcut>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          )}

          {resources.length > 0 && (
            <CommandGroup heading={t("navigation.resources.title")}>
              {resources.map((resource) => (
                <CommandItem
                  key={resource.id}
                  value={resource.displayName}
                  onSelect={() =>
                    runCommand(() => router.push(`/resources/${resource.id}`))
                  }
                >
                  <ServerCog className="size-4" />
                  <span className="font-medium">{resource.displayName}</span>
                  <CommandShortcut className="flex gap-1 tracking-normal">
                    <span>{localizeResourceType(resource.resourceType, t)}</span>
                    <span>·</span>
                    <span>
                      {environmentNames.get(resource.environmentId) ??
                        String(resource.environmentId)}
                    </span>
                    <span>·</span>
                    <span>
                      {t.has(`statusValues.${resource.healthStatus}`)
                        ? t(`statusValues.${resource.healthStatus}`)
                        : resource.healthStatus}
                    </span>
                  </CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}

          {dictionaryMatches.length > 0 && (
            <CommandGroup
              heading={t("shell.commandPaletteDataDictionaryGroup")}
            >
              {dictionaryMatches.map((match) => {
                const qualified = [
                  match.database,
                  match.schema,
                  match.object,
                  match.column,
                ]
                  .filter(Boolean)
                  .join(".");
                const preview =
                  match.businessNote?.trim() || match.comment?.trim() || "";
                const engineLabel = formatQueryTargetEngine(match.engine);
                const itemKey = JSON.stringify([
                  match.targetId,
                  match.database,
                  match.schema ?? "",
                  match.object,
                  match.column ?? "",
                ]);
                return (
                  <CommandItem
                    key={itemKey}
                    value={`dictionary-${itemKey}`}
                    onSelect={() => {
                      const params = new URLSearchParams({
                        q: query.trim(),
                        targetId: String(match.targetId),
                        database: match.database,
                        table: match.object,
                      });
                      if (match.schema) params.set("schema", match.schema);
                      if (match.column) params.set("column", match.column);
                      runCommand(() =>
                        router.push(
                          `/databases/dictionary?${params.toString()}`,
                        ),
                      );
                    }}
                  >
                    {match.column ? (
                      <Columns3 className="size-4 shrink-0 text-violet-600 dark:text-violet-400" />
                    ) : (
                      <Table2 className="size-4 shrink-0 text-primary" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-mono text-xs font-medium">
                          {qualified}
                        </span>
                        {match.isFavorite ? (
                          <Star
                            className="size-3 shrink-0 fill-amber-400 text-amber-500"
                            aria-hidden
                          />
                        ) : null}
                      </div>
                      {preview ? (
                        <p className="truncate text-[11px] text-muted-foreground">
                          {preview}
                        </p>
                      ) : null}
                    </div>
                    <CommandShortcut className="flex shrink-0 items-center gap-1.5 tracking-normal">
                      {engineLabel ? (
                        <Badge
                          variant="outline"
                          className="px-1.5 py-0 text-[10px] font-medium leading-tight"
                        >
                          {engineLabel}
                        </Badge>
                      ) : null}
                      <span className="max-w-24 truncate">
                        {match.displayName}
                      </span>
                    </CommandShortcut>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          )}

          {visibleWorksheetCommands.length > 0 && (
            <CommandGroup heading={t("queryWorkbench.commands.group")}>
              {visibleWorksheetCommands.map(
                ({ id, icon: Icon, label, shortcut }) => (
                  <CommandItem
                    key={id}
                    value={`query-${id}-worksheet`}
                    onSelect={() =>
                      runCommand(() => {
                        window.dispatchEvent(
                          new CustomEvent("query-worksheet-command", {
                            detail: { command: id },
                          }),
                        );
                      })
                    }
                  >
                    <Icon className="size-4" />
                    <span>{label}</span>
                    {shortcut ? (
                      <CommandShortcut>{shortcut}</CommandShortcut>
                    ) : null}
                  </CommandItem>
                ),
              )}
            </CommandGroup>
          )}

          {!isSearching && <CommandSeparator />}

          {!isSearching && (
            <CommandGroup heading={t("shell.workspace")}>
              {isAdmin === true && (
                <CommandItem
                  value="create-resource"
                  onSelect={() =>
                    runCommand(() => {
                      window.dispatchEvent(
                        new CustomEvent("open-create-resource"),
                      );
                    })
                  }
                >
                  <Plus className="size-4" />
                  {t("common.actions.createResource")}
                </CommandItem>
              )}
            </CommandGroup>
          )}

          {!isSearching && <CommandSeparator />}

          {!isSearching && (
            <CommandGroup heading={t("controls.theme.label")}>
              <CommandItem
                value="theme-light"
                data-checked={theme === "light"}
                onSelect={() => runCommand(() => setTheme("light"))}
              >
                <Sun className="size-4" />
                {t("controls.theme.options.light")}
              </CommandItem>
              <CommandItem
                value="theme-dark"
                data-checked={theme === "dark"}
                onSelect={() => runCommand(() => setTheme("dark"))}
              >
                <Moon className="size-4" />
                {t("controls.theme.options.dark")}
              </CommandItem>
            </CommandGroup>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
