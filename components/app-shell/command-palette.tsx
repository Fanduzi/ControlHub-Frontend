"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useTranslations } from "next-intl";

import {
  Activity,
  Database,
  FileSearch,
  History,
  LayoutDashboard,
  Moon,
  Plus,
  ServerCog,
  Settings,
  Sun,
} from "lucide-react";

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
import { consoleNavigation } from "@/lib/navigation";
import { localizeResourceType } from "@/lib/resource-summary";
import { listResources } from "@/services/resources";
import { useEnvironment } from "@/components/providers/environment-provider";
import type { Resource } from "@/types/resource";

type CommandPaletteProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const NAV_ICONS: Record<string, typeof LayoutDashboard> = {
  overview: LayoutDashboard,
  resources: ServerCog,
  databases: Database,
  investigations: FileSearch,
  audits: Activity,
  settings: Settings,
};

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const t = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const onQueryPage = pathname === "/query";
  const { setTheme, theme } = useTheme();
  const isAdmin = useAdminRole();
  const { environments } = useEnvironment();
  const [query, setQuery] = useState("");
  const [resources, setResources] = useState<Resource[]>([]);
  const [isSearchingPending, setIsSearchingPending] = useState(false);
  const searchGeneration = useRef(0);
  const isSearching = query.trim().length > 0;

  const handleQueryChange = useCallback((value: string) => {
    setQuery(value);
    setResources([]);
    setIsSearchingPending(value.trim().length > 0);
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (!open && document.querySelector('[data-byoa-modal-open="true"]')) return;
        onOpenChange(!open);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    const search = query.trim();
    const generation = ++searchGeneration.current;

    if (!search) return;

    const timer = setTimeout(async () => {
      try {
        const response = await listResources({ q: search, pageSize: 10 });
        if (generation === searchGeneration.current) setResources(response.items);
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
    () => new Map(environments.map((environment) => [environment.id, environment.name])),
    [environments],
  );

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
          {isSearching && isSearchingPending ? (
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

          {!isSearching && (
            <CommandGroup heading={t("navigation._label")}>
              {consoleNavigation
                .filter((item) => isAdmin === true || !item.adminOnly)
                .map((item) => {
                  const Icon = NAV_ICONS[item.id] ?? LayoutDashboard;
                  return (
                    <CommandItem
                      key={item.id}
                      value={item.id}
                      onSelect={() => runCommand(() => router.push(item.href))}
                    >
                      <Icon className="size-4" />
                      {t(`navigation.${item.id}.title`)}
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
                    <span>{environmentNames.get(resource.environmentId) ?? String(resource.environmentId)}</span>
                    <span>·</span>
                    <span>{t.has(`statusValues.${resource.healthStatus}`)
                      ? t(`statusValues.${resource.healthStatus}`)
                      : resource.healthStatus}</span>
                  </CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}

          {!isSearching && onQueryPage && (
            <CommandGroup heading={t("queryWorkbench.commands.group")}>
              {([
                { id: "new", icon: Plus, label: t("queryWorkbench.commands.newWorksheet") },
                { id: "history", icon: History, label: t("queryWorkbench.commands.openHistory") },
              ] as const).map(({ id, icon: Icon, label }) => (
                <CommandItem
                  key={id}
                  value={`query-${id}-worksheet`}
                  onSelect={() =>
                    runCommand(() => {
                      window.dispatchEvent(
                        new CustomEvent("query-worksheet-command", { detail: { command: id } }),
                      );
                    })
                  }
                >
                  <Icon className="size-4" />
                  {label}
                </CommandItem>
              ))}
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
