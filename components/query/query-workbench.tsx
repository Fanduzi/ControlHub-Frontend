"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import { parsePositiveDecimalInteger } from "@/lib/list-page-search-params";

import type { QueryTarget } from "@/types/query-target";
import type { PageInfo } from "@/types/resource";
import type { TablePreviewRequest } from "@/types/query-execution";
import type { ObjectDetailResponse, ObjectSummary } from "@/types/query-schema";
import { EmptyState } from "@/components/blocks/empty-state";
import { EMPTY_FILTERS, type WorkbenchFilters } from "@/lib/query-target-display";
import { useClickHouseWorksheetCatalog } from "@/lib/use-clickhouse-worksheet-catalog";
import { ClickHousePreview } from "@/components/query/clickhouse-preview";
import {
  QueryEditorShell,
  type WorkbenchDraftCommandEvent,
} from "@/components/query/query-editor-shell";
import { parseAIExecutionId, PersonalQueryHistory } from "@/components/query/personal-query-history";
import { ActiveQueriesSheet } from "@/components/query/active-queries-sheet";
import { QueryCatalogSearch } from "@/components/query/query-catalog-search";
import { QueryObjectInspector } from "@/components/query/query-object-inspector";
import { SchemaCatalog } from "@/lib/schema-catalog";
import { QueryContextBar } from "./workbench/query-context-bar";
import { useObjectsPane } from "./workbench/use-objects-pane";
import { useWorkbenchTargets } from "./workbench/use-workbench-targets";
import { WorkbenchObjectsPane } from "./workbench/workbench-objects-pane";

type QueryWorkbenchProps = {
  targets: QueryTarget[];
  pageInfo: PageInfo;
  initialFilters?: WorkbenchFilters;
  initialActiveTargetId?: number | null;
  environmentId?: number | null;
};

export function QueryWorkbench({
  targets,
  pageInfo,
  initialFilters = EMPTY_FILTERS,
  initialActiveTargetId,
  environmentId,
}: QueryWorkbenchProps) {
  const t = useTranslations("queryWorkbench");
  const targetState = useWorkbenchTargets({
    targets,
    pageInfo,
    initialFilters,
    initialActiveTargetId,
    environmentId,
  });
  const objectsPane = useObjectsPane();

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
  const schemaStore = useMemo(() => new SchemaCatalog(), []);
  const previewGeneration = useRef(0);
  const [pendingPreviewEvent, setPendingPreviewEvent] = useState<{
    id: number;
    request: TablePreviewRequest;
  } | null>(null);
  const [pendingDraftCommandEvent, setPendingDraftCommandEvent] =
    useState<WorkbenchDraftCommandEvent | null>(null);

  const { activeTarget } = targetState;
  const chCatalog = useClickHouseWorksheetCatalog(
    activeTarget?.resourceId,
    activeTarget?.availableActions.run ? activeTarget.clickHouseGeneration : undefined,
  );

  function handlePreviewRequest(request: TablePreviewRequest) {
    previewGeneration.current += 1;
    setPendingPreviewEvent({ id: previewGeneration.current, request });
  }

  function handleInsertObject(object: ObjectSummary) {
    previewGeneration.current += 1;
    setPendingInsertEvent({ id: previewGeneration.current, object });
  }

  function handleDraftCommand(payload: Omit<WorkbenchDraftCommandEvent, "id">) {
    previewGeneration.current += 1;
    setPendingDraftCommandEvent({ id: previewGeneration.current, ...payload });
  }

  const aiExecutionId = parseAIExecutionId(targetState.searchParams.get("aiExecutionId"));

  // Capture external URL handoff intent ONCE at mount (and only re-arm when an
  // explicit `handoff` token or `sql` parameter changes), so workbench's own
  // `router.replace` updates to `?database=` NEVER synthesize a fresh handoff.
  const handoffSeqRef = useRef(1);
  const [pendingExternalHandoff, setPendingExternalHandoff] = useState<{
    readonly id: number;
    readonly targetId: number | null;
    readonly database?: string;
    readonly schema?: string;
    readonly sql?: string;
    readonly handoffToken?: string;
  } | null>(() => {
    const sp = targetState.searchParams;
    const sql = sp.get("sql")?.trim() || undefined;
    const database = sp.get("database")?.trim() || undefined;
    const schema = sp.get("schema")?.trim() || undefined;
    const handoffToken = sp.get("handoff")?.trim() || undefined;
    if (!sql && !database && !schema && !handoffToken) return null;
    const rawTargetId = sp.get("targetId");
    const targetId = rawTargetId
      ? (parsePositiveDecimalInteger(rawTargetId) ?? null)
      : null;
    return {
      id: 1,
      targetId,
      ...(database ? { database } : {}),
      ...(schema ? { schema } : {}),
      ...(sql ? { sql } : {}),
      ...(handoffToken ? { handoffToken } : {}),
    };
  });

  const explicitUrlHandoffKey = `${targetState.searchParams.get("handoff")?.trim() || ""}\u0000${targetState.searchParams.get("sql")?.trim() || ""}`;
  const lastExplicitUrlHandoffKeyRef = useRef(explicitUrlHandoffKey);
  useEffect(() => {
    if (explicitUrlHandoffKey === lastExplicitUrlHandoffKeyRef.current) return;
    lastExplicitUrlHandoffKeyRef.current = explicitUrlHandoffKey;
    const sp = targetState.searchParams;
    const sql = sp.get("sql")?.trim() || undefined;
    const handoffToken = sp.get("handoff")?.trim() || undefined;
    if (!sql && !handoffToken) return;
    const database = sp.get("database")?.trim() || undefined;
    const schema = sp.get("schema")?.trim() || undefined;
    const rawTargetId = sp.get("targetId");
    const targetId = rawTargetId
      ? (parsePositiveDecimalInteger(rawTargetId) ?? null)
      : null;
    handoffSeqRef.current += 1;
    setPendingExternalHandoff({
      id: handoffSeqRef.current,
      targetId,
      ...(database ? { database } : {}),
      ...(schema ? { schema } : {}),
      ...(sql ? { sql } : {}),
      ...(handoffToken ? { handoffToken } : {}),
    });
  }, [explicitUrlHandoffKey, targetState.searchParams]);

  const handleHandoffConsumed = useCallback(
    (consumedId: number) => {
      setPendingExternalHandoff((current) =>
        current && current.id === consumedId ? null : current,
      );
      targetState.retireTransientHandoffParams();
    },
    [targetState],
  );

  const hasEditor =
    activeTarget &&
    !(activeTarget.availableActions.clickHousePreview && !activeTarget.availableActions.run);

  return (
    <div ref={objectsPane.workbenchRef} className="flex min-h-0 min-w-0 max-w-full flex-col gap-0">
      {!hasEditor && (
        <div className="flex items-center justify-end gap-2 border-b border-border px-3 py-2">
          {targetState.loadedTargets.length === 0 && <ActiveQueriesSheet />}
          <PersonalQueryHistory key={aiExecutionId ?? "recent"} initialExecutionId={aiExecutionId} />
        </div>
      )}
      {targetState.loadedTargets.length > 0 ? (
        <>
          <QueryContextBar
            target={activeTarget}
            activeDatabase={targetState.activeDatabase}
            navigatorTargets={targetState.navigatorTargets}
            activeTargetId={targetState.activeTargetId}
            filters={targetState.filters}
            engines={targetState.engines}
            pageInfo={targetState.navigatorPageInfo}
            onSelect={targetState.setActiveTargetFromNavigator}
            onFilterChange={targetState.updateFilter}
            onLoadMore={targetState.loadMoreTargets}
            loadingMore={targetState.targetsLoading}
            onLoadAllEngines={targetState.loadAllEngines}
            loadingEngines={targetState.enginesLoading}
            targetLoadError={targetState.targetLoadError}
            searchError={targetState.hasCurrentSearchError}
            onRetrySearch={targetState.retrySearch}
            objectsOpen={objectsPane.objectsOpen}
            compactObjectsLayout={objectsPane.compactObjectsLayout}
            onObjectsToggle={() => objectsPane.setObjectsOpen((prev) => !prev)}
            onMobileObjectsOpenChange={objectsPane.setMobileObjectsOpen}
            desktopObjectsTriggerRef={objectsPane.desktopObjectsTriggerRef}
            mobileObjectsTriggerRef={objectsPane.mobileObjectsTriggerRef}
            environmentScoped={typeof environmentId === "number"}
            onShowAllEnvironments={targetState.showAllEnvironments}
            navigatorOpenRequest={navigatorOpenRequest}
            activeQueries={<ActiveQueriesSheet />}
            catalogSearch={
              environmentId !== null && (
                <QueryCatalogSearch
                  environmentId={environmentId}
                  onSelect={(target, detail, trigger) => {
                    targetState.upsertCatalogTarget(target);
                    setCatalogSelection({
                      targetId: target.resourceId,
                      detail,
                      trigger,
                      opened: false,
                    });
                  }}
                />
              )
            }
          />
          {catalogSelection?.opened && catalogSelection.targetId === targetState.activeTargetId && (
            <QueryObjectInspector
              open
              onClose={() => {
                const trigger = catalogSelection.trigger;
                setCatalogSelection(null);
                requestAnimationFrame(() => {
                  if (trigger?.isConnected) trigger.focus();
                });
              }}
              targetId={catalogSelection.targetId}
              detail={catalogSelection.detail}
              triggerElement={catalogSelection.trigger}
            />
          )}
          {activeTarget?.availableActions.clickHousePreview && !activeTarget.availableActions.run ? (
            <ClickHousePreview key={activeTarget.resourceId} targetId={activeTarget.resourceId} />
          ) : activeTarget ? (
            <div data-testid="query-workbench-grid" className="flex min-h-0 min-w-0 max-w-full flex-1">
              <WorkbenchObjectsPane
                activeTarget={activeTarget}
                chCatalog={chCatalog}
                schemaStore={schemaStore}
                objectsOpen={objectsPane.objectsOpen}
                compactObjectsLayout={objectsPane.compactObjectsLayout}
                inlineObjectsWidth={objectsPane.inlineObjectsWidth}
                maxObjectsResizeWidth={objectsPane.maxObjectsResizeWidth}
                isResizingObjects={objectsPane.isResizingObjects}
                mobileObjectsOpen={objectsPane.mobileObjectsOpen}
                desktopObjectsTriggerRef={objectsPane.desktopObjectsTriggerRef}
                mobileObjectsTriggerRef={objectsPane.mobileObjectsTriggerRef}
                onCloseDesktopObjects={() => objectsPane.setObjectsOpen(false)}
                onMobileObjectsOpenChange={objectsPane.setMobileObjectsOpen}
                onResizeHandleRef={objectsPane.handleObjectsResizeHandleRef}
                onResizePointerDown={objectsPane.handleObjectsResizePointerDown}
                onResizeKeyDown={objectsPane.handleObjectsResizeKeyDown}
                onPreviewRequest={handlePreviewRequest}
                onInsertObject={handleInsertObject}
                onDraftCommand={handleDraftCommand}
              />

              <div className="min-w-0 max-w-full flex-1">
                {activeTarget.availableActions.clickHousePreview && (
                  <details className="border-b p-2">
                    <summary className="cursor-pointer text-sm">
                      {t("clickHousePreview.title")}
                    </summary>
                    <ClickHousePreview
                      key={activeTarget.resourceId}
                      targetId={activeTarget.resourceId}
                    />
                  </details>
                )}
                <QueryEditorShell
                  aiExecutionId={aiExecutionId}
                  clickHouseCatalog={chCatalog}
                  targets={targetState.cachedTargets}
                  activeTarget={activeTarget}
                  targetSelectionVersion={targetState.targetSelectionVersion}
                  catalogLocation={
                    catalogSelection && !catalogSelection.opened
                      ? {
                          targetId: catalogSelection.targetId,
                          database: catalogSelection.detail.database,
                          schema: catalogSelection.detail.schema,
                        }
                      : null
                  }
                  onCatalogOpened={(opened) =>
                    setCatalogSelection((current) =>
                      opened && current ? { ...current, opened: true } : null,
                    )
                  }
                  explicitActiveTarget={initialActiveTargetId !== undefined}
                  onActiveTargetChange={targetState.setActiveTargetFromWorksheet}
                  onActiveDatabaseChange={targetState.setActiveDatabase}
                  schemaStore={schemaStore}
                  pendingPreviewEvent={pendingPreviewEvent}
                  onPreviewConsumed={() => setPendingPreviewEvent(null)}
                  pendingInsertEvent={pendingInsertEvent}
                  onInsertConsumed={() => setPendingInsertEvent(null)}
                  pendingDraftCommandEvent={pendingDraftCommandEvent}
                  onDraftCommandConsumed={() => setPendingDraftCommandEvent(null)}
                  onChooseTarget={() => setNavigatorOpenRequest((v) => v + 1)}
                  initialSqlHandoff={
                    pendingExternalHandoff
                      ? {
                          id: pendingExternalHandoff.id,
                          targetId:
                            pendingExternalHandoff.targetId ??
                            activeTarget.resourceId,
                          ...(pendingExternalHandoff.database
                            ? { database: pendingExternalHandoff.database }
                            : {}),
                          ...(pendingExternalHandoff.schema
                            ? { schema: pendingExternalHandoff.schema }
                            : {}),
                          ...(pendingExternalHandoff.sql
                            ? { sql: pendingExternalHandoff.sql }
                            : {}),
                          ...(pendingExternalHandoff.handoffToken
                            ? {
                                handoffToken:
                                  pendingExternalHandoff.handoffToken,
                              }
                            : {}),
                        }
                      : null
                  }
                  onHandoffConsumed={handleHandoffConsumed}
                />
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 items-center justify-center px-4 py-8 text-center">
              <div>
                <p className="text-sm font-medium text-foreground">{t("unavailableTarget.title")}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t("unavailableTarget.description")}
                </p>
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
