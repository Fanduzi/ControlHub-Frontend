"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "@/lib/router";
import { useTranslations } from "use-intl";

import { useOperatorSession } from "@/components/providers/operator-session-provider";
import {
  createNamedInventoryView,
  deleteNamedInventoryView,
  listNamedInventoryViews,
  updateNamedInventoryView,
} from "@/services/named-inventory-views";
import type {
  NamedInventoryView,
  NamedInventoryViewFilters,
  NamedInventoryViewScope,
} from "@/types/named-inventory-view";

type NamedInventoryViewControlsProps = {
  columns: string[];
  onApplyColumns: (columns: string[]) => void;
};

function readFilters(searchParams: URLSearchParams): NamedInventoryViewFilters {
  const environmentIds = searchParams.getAll("environmentId")
    .map(Number)
    .filter((id) => Number.isSafeInteger(id) && id > 0);
  const ownerId = Number(searchParams.get("ownerId"));
  const archiveFilter = searchParams.get("archiveFilter");

  return {
    ...(searchParams.get("q") ? { q: searchParams.get("q")! } : {}),
    ...(searchParams.getAll("resourceType").length
      ? { resourceType: searchParams.getAll("resourceType") }
      : {}),
    ...(searchParams.getAll("resourceSubtype").length
      ? { resourceSubtype: searchParams.getAll("resourceSubtype") }
      : {}),
    ...(environmentIds.length
      ? { environmentId: environmentIds }
      : {}),
    ...(searchParams.getAll("lifecycleStatus").length
      ? { lifecycleStatus: searchParams.getAll("lifecycleStatus") }
      : {}),
    ...(searchParams.getAll("healthStatus").length
      ? { healthStatus: searchParams.getAll("healthStatus") }
      : {}),
    ...(Number.isSafeInteger(ownerId) && ownerId > 0
      ? { ownerId }
      : {}),
    ...(searchParams.getAll("label").length
      ? { label: searchParams.getAll("label") }
      : {}),
    ...(archiveFilter === "includeArchived" || searchParams.get("includeArchived") === "true"
      ? { includeArchived: true }
      : {}),
    ...(archiveFilter === "archivedOnly" || searchParams.get("archivedOnly") === "true"
      ? { archivedOnly: true }
      : {}),
  };
}

export function NamedInventoryViewControls({ columns, onApplyColumns }: NamedInventoryViewControlsProps) {
  const t = useTranslations("tables.resources.savedViews");
  const session = useOperatorSession();
  const isViewer = session.identity?.role === "viewer";
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [views, setViews] = useState<NamedInventoryView[]>([]);
  const [name, setName] = useState("");
  const [scope, setScope] = useState<NamedInventoryViewScope>("personal");
  const [selectedId, setSelectedId] = useState("");
  const [renameName, setRenameName] = useState("");
  const [canManageShared, setCanManageShared] = useState(false);
  const [busyAction, setBusyAction] = useState<"save" | "rename" | "delete" | null>(null);
  const [error, setError] = useState("");

  const loadViews = async () => {
    try {
      const response = await listNamedInventoryViews();
      setViews(response.items);
      setCanManageShared(response.canManageShared);
      setError("");
    } catch {
      setError(t("loadError"));
    }
  };

  useEffect(() => {
    let active = true;

    void listNamedInventoryViews()
      .then((response) => {
        if (!active) return;
        setViews(response.items);
        setCanManageShared(response.canManageShared);
        setError("");
      })
      .catch(() => {
        if (active) setError(t("loadError"));
      });

    return () => {
      active = false;
    };
  }, [t]);

  const save = async () => {
    if (!name.trim() || busyAction !== null) return;

    setBusyAction("save");
    try {
      setError("");
      await createNamedInventoryView({
        name: name.trim(),
        scope: canManageShared ? scope : "personal",
        state: {
          filters: readFilters(new URLSearchParams(searchParams.toString())),
          sort: { field: "name", direction: "asc" },
          columns,
        },
      });
      setName("");
      await loadViews();
    } catch {
      setError(t("saveError"));
    } finally {
      setBusyAction(null);
    }
  };

  const selectedView = views.find((item) => item.id === Number(selectedId));
  const canManageSelectedView = selectedView?.scope !== "shared" || canManageShared;

  const rename = async () => {
    if (!selectedView || !renameName.trim() || !canManageSelectedView || busyAction !== null) return;

    setBusyAction("rename");
    try {
      setError("");
      await updateNamedInventoryView(selectedView.id, {
        name: renameName.trim(),
        state: selectedView.state,
      });
      await loadViews();
    } catch {
      setError(t("renameError"));
    } finally {
      setBusyAction(null);
    }
  };

  const remove = async () => {
    if (!selectedView || !canManageSelectedView || busyAction !== null) return;

    setBusyAction("delete");
    try {
      setError("");
      await deleteNamedInventoryView(selectedView.id);
      setSelectedId("");
      setRenameName("");
      await loadViews();
    } catch {
      setError(t("deleteError"));
    } finally {
      setBusyAction(null);
    }
  };

  const apply = () => {
    const view = views.find((item) => item.id === Number(selectedId));
    if (!view) return;

    const params = new URLSearchParams();
    Object.entries(view.state.filters).forEach(([key, value]) => {
      (Array.isArray(value) ? value : [value]).forEach((item) => {
        params.append(key, String(item));
      });
    });
    params.set("page", "1");
    onApplyColumns(view.state.columns);
    router.replace(`${pathname}?${params.toString()}`);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor="named-inventory-view">
        {t("selectLabel")}
      </label>
      <select
        id="named-inventory-view"
        className="h-9 max-w-full rounded-md border border-border bg-background px-3 text-sm transition-[color,background-color,border-color,box-shadow] duration-[var(--motion-micro)] hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        value={selectedId}
        onChange={(event) => {
          const view = views.find((item) => item.id === Number(event.target.value));
          setSelectedId(event.target.value);
          setRenameName(view?.name ?? "");
        }}
      >
        <option value="">{t("selectPlaceholder")}</option>
        {views.map((view) => (
          <option key={view.id} value={view.id}>
            {view.name}{view.scope === "shared" ? ` ${t("shared")}` : ""}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="ch-interactive h-9 rounded-md border border-border px-3 text-sm hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
        onClick={apply}
        disabled={!selectedId}
      >
        {t("apply")}
      </button>
      {isViewer ? (
        <span
          role="status"
          data-testid="saved-views-viewer-readonly"
          className="text-xs text-muted-foreground"
        >
          {t("viewerReadOnly")}
        </span>
      ) : (
        <>
          <label className="sr-only" htmlFor="named-inventory-view-name">
            {t("nameLabel")}
          </label>
          <input
            id="named-inventory-view-name"
            className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm transition-[color,background-color,border-color,box-shadow] duration-[var(--motion-micro)] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none sm:w-[180px]"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("namePlaceholder")}
          />
          {canManageShared && (
            <>
              <label className="sr-only" htmlFor="named-inventory-view-scope">
                {t("scopeLabel")}
              </label>
              <select
                id="named-inventory-view-scope"
                className="h-9 rounded-md border border-border bg-background px-3 text-sm transition-[color,background-color,border-color,box-shadow] duration-[var(--motion-micro)] hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                value={scope}
                onChange={(event) => setScope(event.target.value as NamedInventoryViewScope)}
              >
                <option value="personal">{t("personal")}</option>
                <option value="shared">{t("sharedScope")}</option>
              </select>
            </>
          )}
          <button
            type="button"
            className="ch-interactive h-9 rounded-md border border-border px-3 text-sm hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
            disabled={busyAction !== null}
            aria-busy={busyAction === "save"}
            onClick={() => void save()}
          >
            {t("save")}
          </button>
          {selectedView && (
            <>
              <label className="sr-only" htmlFor="named-inventory-view-rename">
                {t("renameLabel")}
              </label>
              <input
                id="named-inventory-view-rename"
                className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm transition-[color,background-color,border-color,box-shadow] duration-[var(--motion-micro)] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50 sm:w-[180px]"
                value={renameName}
                onChange={(event) => setRenameName(event.target.value)}
                disabled={!canManageSelectedView || busyAction !== null}
              />
              <button
                type="button"
                className="ch-interactive h-9 rounded-md border border-border px-3 text-sm hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
                onClick={() => void rename()}
                disabled={!canManageSelectedView || !renameName.trim() || busyAction !== null}
                aria-busy={busyAction === "rename"}
                aria-describedby={!canManageSelectedView ? "named-inventory-view-admin-required" : undefined}
              >
                {t("rename")}
              </button>
              <button
                type="button"
                className="ch-interactive h-9 rounded-md border border-border px-3 text-sm hover:bg-destructive/10 hover:text-destructive disabled:pointer-events-none disabled:opacity-50"
                onClick={() => void remove()}
                disabled={!canManageSelectedView || busyAction !== null}
                aria-busy={busyAction === "delete"}
                aria-describedby={!canManageSelectedView ? "named-inventory-view-admin-required" : undefined}
              >
                {t("delete")}
              </button>
              {!canManageSelectedView && (
                <p id="named-inventory-view-admin-required" className="text-sm text-muted-foreground">
                  {t("adminRequired")}
                </p>
              )}
            </>
          )}
        </>
      )}
      {error && <p role="alert" className="ch-arrival text-sm text-destructive">{error}</p>}
    </div>
  );
}
