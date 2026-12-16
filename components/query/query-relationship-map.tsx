"use client";

import { lazy, Suspense, startTransition, useEffect, useMemo, useRef, useState } from "react";
import { GitFork, List } from "lucide-react";
import { useTranslations } from "use-intl";

import { SlidingSegmentedControl } from "@/components/motion/sliding-segmented-control";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { getRelationshipMap } from "@/services/query-schema";
import type {
  RelationshipMapEdge,
  RelationshipMapNode,
  RelationshipMapResponse,
} from "@/types/query-schema";

const LazyRelationshipERDiagram = lazy(
  () => import("./relationship-er-diagram"),
);

type QueryRelationshipMapProps = {
  readonly targetId: number;
  readonly database: string;
  /** PostgreSQL namespace pin; undefined for MySQL/TiDB. */
  readonly schema?: string;
  readonly name: string;
  readonly onBack: () => void;
  readonly initialViewMode?: "list" | "graph";
};

type RelationshipMapState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly response: RelationshipMapResponse }
  | { readonly status: "error"; readonly code?: string; readonly httpStatus: number };

function mapRelationshipError(
  code: string | undefined,
  httpStatus: number,
  t: (key: string) => string,
): { message: string; retryable: boolean } {
  switch (code) {
    case "schema_validation_failed":
      return { message: t("schema.relationshipErrorValidation"), retryable: false };
    case "schema_not_allowed":
      return { message: t("schema.definitionErrorAccessDenied"), retryable: false };
    case "schema_object_not_found":
      return { message: t("schema.relationshipErrorObjectNotFound"), retryable: false };
    case "schema_target_not_found":
      return { message: t("schema.relationshipErrorTargetNotFound"), retryable: false };
    case "schema_timeout":
      return { message: t("schema.definitionErrorTimeout"), retryable: true };
    case "schema_backend_error":
      return { message: t("schema.relationshipErrorBackend"), retryable: true };
    case "relationship_map_not_supported":
      return { message: t("schema.relationshipErrorUnsupported"), retryable: false };
  }

  switch (httpStatus) {
    case 403:
      return { message: t("schema.definitionErrorAccessDenied"), retryable: true };
    case 404:
      return { message: t("schema.definitionErrorNotFound"), retryable: true };
    case 408:
      return { message: t("schema.definitionErrorTimeout"), retryable: true };
    default:
      return { message: t("schema.relationshipError"), retryable: true };
  }
}

function EdgeItem({
  edge,
  nodeLookup,
  t,
}: {
  readonly edge: RelationshipMapEdge;
  readonly nodeLookup: ReadonlyMap<string, RelationshipMapNode>;
  readonly t: (key: string) => string;
}) {
  const relatedNode = nodeLookup.get(
    edge.direction === "inbound" ? edge.sourceId : edge.targetId,
  );
  const relatedName = relatedNode
    ? `${relatedNode.database}.${relatedNode.name}`
    : "—";

  const mappingSummary = edge.columns
    .map((col, i) => `${col} → ${edge.referencedColumns[i]}`)
    .join(", ");

  return (
    <li
      aria-label={`${edge.direction} relationship: ${mappingSummary}`}
      className="flex items-start gap-2 rounded border border-border/50 px-2 py-1.5 text-xs"
    >
      <span
        className={
          edge.direction === "inbound"
            ? "shrink-0 rounded bg-blue-50 px-1.5 py-0.5 text-xs text-blue-700 dark:bg-blue-950/30 dark:text-blue-300"
            : "shrink-0 rounded bg-violet-50 px-1.5 py-0.5 text-xs text-violet-700 dark:bg-violet-950/30 dark:text-violet-300"
        }
      >
        {edge.direction === "inbound" ? t("schema.inbound") : t("schema.outbound")}
      </span>
      <span className="min-w-0 flex-1 truncate font-medium text-foreground">
        {relatedName}
      </span>
      <span className="shrink-0 text-muted-foreground">
        {edge.columns.map((col, i) => (
          <span key={col} className="inline-flex items-center">
            <span>{col}</span>
            <span className="mx-1 text-muted-foreground">→</span>
            <span>{edge.referencedColumns[i]}</span>
            {i < edge.columns.length - 1 && (
              <span className="mr-1">,</span>
            )}
          </span>
        ))}
      </span>
    </li>
  );
}

function RelationshipMapContent({
  response,
  t,
}: {
  readonly response: RelationshipMapResponse;
  readonly t: (key: string) => string;
}) {
  const nodeLookup = useMemo(() => {
    const lookup = new Map<string, RelationshipMapNode>();
    lookup.set(response.root.id, response.root);
    for (const node of response.nodes) {
      lookup.set(node.id, node);
    }
    return lookup;
  }, [response]);

  const inbound = response.edges.filter((e) => e.direction === "inbound");
  const outbound = response.edges.filter((e) => e.direction === "outbound");

  return (
    <div className="space-y-4">
      <p className="text-sm font-medium text-foreground">
        {response.root.database}.{response.root.name}
      </p>

      {response.edges.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("schema.relationshipEmpty")}</p>
      ) : (
        <div className="grid grid-cols-[1fr_auto_1fr] gap-4">
          <section aria-label={t("schema.inbound")}>
            <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">
              {t("schema.inbound")}
            </h4>
            {inbound.length === 0 ? (
              <p className="text-xs text-muted-foreground">—</p>
            ) : (
              <ul className="space-y-1">
                {inbound.map((edge) => (
                  <EdgeItem
                    key={edge.id}
                    edge={edge}
                    nodeLookup={nodeLookup}
                    t={t}
                  />
                ))}
              </ul>
            )}
          </section>

          <div className="flex items-center justify-center" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" className="text-muted-foreground/40">
              <path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>

          <section aria-label={t("schema.outbound")}>
            <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">
              {t("schema.outbound")}
            </h4>
            {outbound.length === 0 ? (
              <p className="text-xs text-muted-foreground">—</p>
            ) : (
              <ul className="space-y-1">
                {outbound.map((edge) => (
                  <EdgeItem
                    key={edge.id}
                    edge={edge}
                    nodeLookup={nodeLookup}
                    t={t}
                  />
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {response.truncated && (
        <p
          data-testid="relationship-truncated"
          className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-700 dark:bg-amber-950/30 dark:text-amber-300"
        >
          {t("schema.relationshipTruncated")}
        </p>
      )}
    </div>
  );
}

export function QueryRelationshipMap({
  targetId,
  database,
  schema,
  name,
  onBack,
  initialViewMode = "list",
}: QueryRelationshipMapProps) {
  const t = useTranslations("queryWorkbench");
  const [state, setState] = useState<RelationshipMapState>({ status: "idle" });
  const [viewMode, setViewMode] = useState<"list" | "graph">(initialViewMode);
  const [focusedTable, setFocusedTable] = useState<{
    propKey: string;
    database: string;
    schema?: string;
    name: string;
  } | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const refreshRequestNonce = useRef(0);
  const generation = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);

  // Scope interactive ER drill-down to the current parent object so switching
  // tables or targets resets cleanly without mutating refs during render.
  const propKey = `${targetId}:${database}:${schema ?? ""}:${name}`;
  const activeFocus =
    focusedTable && focusedTable.propKey === propKey ? focusedTable : null;

  const activeDatabase = activeFocus?.database ?? database;
  const activeSchema = activeFocus ? activeFocus.schema : schema;
  const activeName = activeFocus?.name ?? name;

  useEffect(() => {
    let cancelled = false;
    const gen = generation.current + 1;
    generation.current = gen;

    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    startTransition(() => {
      setState({ status: "loading" });
    });

    // Defer dispatch by one microtask so React StrictMode's synchronous
    // mount -> cleanup -> remount cancels the probe before any HTTP request fires.
    queueMicrotask(() => {
      if (cancelled || controller.signal.aborted) return;
      const refresh = refreshRequestNonce.current === refreshNonce && refreshNonce > 0;
      if (refresh) refreshRequestNonce.current = 0;

      void getRelationshipMap(targetId, {
        database: activeDatabase,
        ...(activeSchema ? { schema: activeSchema } : {}),
        name: activeName,
        ...(refresh ? { refresh: true } : {}),
        signal: controller.signal,
      }).then(
        (response) => {
          if (!cancelled && !controller.signal.aborted && gen === generation.current) {
            startTransition(() => {
              setState({ status: "ready", response });
            });
          }
        },
        (error: unknown) => {
          if (!cancelled && !controller.signal.aborted && gen === generation.current) {
            const apiError = error instanceof ApiError ? error : undefined;
            const httpStatus = apiError?.status ?? (error instanceof Error && "status" in error
              ? (error as { status: number }).status
              : 502);
            startTransition(() => {
              setState({ status: "error", code: apiError?.code, httpStatus });
            });
          }
        },
      );
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [targetId, activeDatabase, activeSchema, activeName, refreshNonce, retryNonce]);

  const error = state.status === "error"
    ? mapRelationshipError(state.code, state.httpStatus, t)
    : null;

  return (
    <div className="space-y-4 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onBack}
            className="-ml-2"
          >
            ← {t("schema.relationshipBack")}
          </Button>
          {activeFocus ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="relationship-reset-root"
              onClick={() => setFocusedTable(null)}
            >
              {t("schema.erBackToRoot", { name })}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={state.status === "loading"}
            onClick={() => {
              setRefreshNonce((nonce) => {
                const next = nonce + 1;
                refreshRequestNonce.current = next;
                return next;
              });
            }}
          >
            {t("schema.refreshRelationships")}
          </Button>
        </div>

        <SlidingSegmentedControl
          activeKey={viewMode}
          role="group"
          aria-label={t("schema.relationshipViewSwitch")}
          className="rounded-md text-xs"
        >
          <button
            type="button"
            data-segment-key="list"
            data-testid="relationship-view-list"
            aria-pressed={viewMode === "list"}
            onClick={() => setViewMode("list")}
            className={cn(
              "ch-interactive relative z-10 inline-flex items-center gap-1 rounded-sm px-2 py-0.5",
              viewMode === "list"
                ? "font-medium text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <List className="size-3" aria-hidden />
            {t("schema.relationshipViewList")}
          </button>
          <button
            type="button"
            data-segment-key="graph"
            data-testid="relationship-view-graph"
            aria-pressed={viewMode === "graph"}
            onClick={() => setViewMode("graph")}
            className={cn(
              "ch-interactive relative z-10 inline-flex items-center gap-1 rounded-sm px-2 py-0.5",
              viewMode === "graph"
                ? "font-medium text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <GitFork className="size-3" aria-hidden />
            {t("schema.relationshipViewGraph")}
          </button>
        </SlidingSegmentedControl>
      </div>

      {state.status === "loading" && (
        <p className="text-xs text-muted-foreground">{t("schema.loading")}</p>
      )}

      {error && (
        <div className="space-y-2">
          <p className="text-xs text-destructive">{error.message}</p>
          {error.retryable && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRetryNonce((n) => n + 1)}
            >
              {t("schema.relationshipRetry")}
            </Button>
          )}
        </div>
      )}

      {state.status === "ready" &&
        (viewMode === "graph" ? (
          <div className="space-y-2">
            {state.response.edges.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t("schema.relationshipEmpty")}
              </p>
            ) : (
              <Suspense
                fallback={
                  <p className="text-xs text-muted-foreground">
                    {t("schema.loading")}
                  </p>
                }
              >
                <LazyRelationshipERDiagram
                  response={state.response}
                  onSelectTable={(node) =>
                    setFocusedTable({
                      propKey,
                      database: node.database,
                      schema: node.schema,
                      name: node.name,
                    })
                  }
                />
              </Suspense>
            )}
            {state.response.truncated && (
              <p
                data-testid="relationship-truncated"
                className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-700 dark:bg-amber-950/30 dark:text-amber-300"
              >
                {t("schema.relationshipTruncated")}
              </p>
            )}
          </div>
        ) : (
          <RelationshipMapContent response={state.response} t={t} />
        ))}
    </div>
  );
}
