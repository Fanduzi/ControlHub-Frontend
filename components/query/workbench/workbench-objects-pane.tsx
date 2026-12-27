"use client";

import type * as React from "react";
import { useState, type RefObject } from "react";
import { useTranslations } from "use-intl";
import { ChevronDown, ChevronRight, FolderTree, XCircle } from "lucide-react";

import { ClickHouseWorksheetObjects } from "@/components/query/clickhouse-worksheet-objects";
import { MongoCollectionExplorer } from "@/components/query/mongo-collection-explorer";
import { QueryObjectExplorer } from "@/components/query/query-object-explorer";
import { RedisPrefixTree } from "@/components/query/redis-prefix-tree";
import type { WorkbenchDraftCommandEvent } from "@/components/query/query-editor-shell";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { SchemaCatalog } from "@/lib/schema-catalog";
import type { ClickHouseWorksheetCatalog } from "@/lib/use-clickhouse-worksheet-catalog";
import type { TablePreviewRequest } from "@/types/query-execution";
import type { ObjectSummary } from "@/types/query-schema";
import type { QueryTarget } from "@/types/query-target";
import { MIN_OBJECTS_WIDTH } from "./use-objects-pane";

/** Schema introspection requires a ready target with run permission. */
function canBrowseSchema(target: QueryTarget): boolean {
  return (
    target.availableActions.run === true &&
    target.capability.queryKind === "sql" &&
    target.connectionContext.engine !== "clickhouse"
  );
}

function NativeObjects({
  target,
  label,
  parentKind,
  childKind,
}: {
  target: QueryTarget;
  label: string;
  parentKind: string;
  childKind: string;
}) {
  return (
    <ul aria-label={label} className="space-y-1 p-2 font-mono text-xs">
      {target.schemaPreview
        .filter((node) => node.kind === parentKind)
        .map((node) => {
          const fields = node.children?.filter((child) => child.kind === childKind) ?? [];
          return (
            <li key={node.name} className="break-all">
              {node.name}
              {fields.length > 0 ? (
                <ul className="ml-2 mt-1 space-y-1 border-l border-border pl-2">
                  {fields.map((field) => (
                    <li key={field.name} className="break-all">
                      {field.name}
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
    </ul>
  );
}

function RedisObjects({
  target,
  label,
  onOpenCommand,
}: {
  target: QueryTarget;
  label: string;
  onOpenCommand?: (command: string) => void;
}) {
  const t = useTranslations("queryWorkbench.redisKeySearch");
  const [treeExpanded, setTreeExpanded] = useState(false);

  return (
    <div className="space-y-2">
      {target.availableActions.redisKeySearch ? (
        <div
          data-testid="redis-sidebar-tree-panel"
          className="border-b border-border pb-2"
        >
          <button
            type="button"
            aria-expanded={treeExpanded}
            data-testid="redis-sidebar-tree-toggle"
            onClick={() => setTreeExpanded((prev) => !prev)}
            className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            {treeExpanded ? (
              <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
            ) : (
              <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />
            )}
            <FolderTree className="size-3.5 text-primary" aria-hidden />
            <span>{t("sidebarTreeTitle")}</span>
          </button>
          {treeExpanded ? (
            <div className="mt-1.5 max-h-64 overflow-y-auto px-1">
              <RedisPrefixTree
                targetId={target.resourceId}
                active={treeExpanded}
                compact
                onSelectLeaf={(_key, command) => onOpenCommand?.(command)}
              />
            </div>
          ) : null}
        </div>
      ) : null}
      <NativeObjects
        target={target}
        label={label}
        parentKind="redis_key"
        childKind="redis_hash_field"
      />
    </div>
  );
}

function MongoObjects({
  target,
  label,
  onPrefillStatement,
}: {
  target: QueryTarget;
  label: string;
  onPrefillStatement?: (statement: string) => void;
}) {
  return (
    <MongoCollectionExplorer
      target={target}
      label={label}
      onPrefillStatement={onPrefillStatement}
    />
  );
}

function ObjectsExplorerBody({
  activeTarget,
  chCatalog,
  schemaStore,
  onPreviewRequest,
  onInsertObject,
  onDraftCommand,
  lockedClassName,
}: {
  activeTarget: QueryTarget;
  chCatalog: ClickHouseWorksheetCatalog | undefined;
  schemaStore: SchemaCatalog;
  onPreviewRequest: (request: TablePreviewRequest) => void;
  onInsertObject: (object: ObjectSummary) => void;
  onDraftCommand?: (payload: Omit<WorkbenchDraftCommandEvent, "id">) => void;
  lockedClassName: string;
}) {
  const t = useTranslations("queryWorkbench");

  if (activeTarget.clickHouseGeneration) {
    return (
      <ClickHouseWorksheetObjects
        targetId={activeTarget.resourceId}
        catalog={chCatalog}
        onInsertIdentifier={
          onDraftCommand
            ? (identifier) =>
                onDraftCommand({
                  targetId: activeTarget.resourceId,
                  mode: "insert",
                  text: identifier,
                })
            : undefined
        }
      />
    );
  }
  if (activeTarget.capability.queryKind === "redis" && activeTarget.availableActions.run) {
    return (
      <RedisObjects
        key={activeTarget.resourceId}
        target={activeTarget}
        label={t("schema.redisKeys")}
        onOpenCommand={
          onDraftCommand
            ? (command) =>
                onDraftCommand({
                  targetId: activeTarget.resourceId,
                  mode: "replace",
                  text: command,
                })
            : undefined
        }
      />
    );
  }
  if (activeTarget.capability.queryKind === "mongo" && activeTarget.availableActions.run) {
    return (
      <MongoObjects
        key={activeTarget.resourceId}
        target={activeTarget}
        label={t("schema.mongoCollections")}
        onPrefillStatement={
          onDraftCommand
            ? (statement) =>
                onDraftCommand({
                  targetId: activeTarget.resourceId,
                  mode: "replace",
                  text: statement,
                })
            : undefined
        }
      />
    );
  }
  if (canBrowseSchema(activeTarget)) {
    return (
      <QueryObjectExplorer
        key={activeTarget.resourceId}
        targetId={activeTarget.resourceId}
        store={schemaStore}
        connections={
          activeTarget.connectionContext.engine === "postgresql"
            ? activeTarget.connections
            : undefined
        }
        onPreviewRequest={onPreviewRequest}
        onInsertObject={onInsertObject}
      />
    );
  }
  return <p className={lockedClassName}>{t("schema.locked")}</p>;
}

export function WorkbenchObjectsPane({
  activeTarget,
  chCatalog,
  schemaStore,
  objectsOpen,
  compactObjectsLayout,
  inlineObjectsWidth,
  maxObjectsResizeWidth,
  isResizingObjects,
  mobileObjectsOpen,
  desktopObjectsTriggerRef,
  mobileObjectsTriggerRef,
  onCloseDesktopObjects,
  onMobileObjectsOpenChange,
  onResizeHandleRef,
  onResizePointerDown,
  onResizeKeyDown,
  onPreviewRequest,
  onInsertObject,
  onDraftCommand,
}: {
  activeTarget: QueryTarget;
  chCatalog: ClickHouseWorksheetCatalog | undefined;
  schemaStore: SchemaCatalog;
  objectsOpen: boolean;
  compactObjectsLayout: boolean;
  inlineObjectsWidth: number;
  maxObjectsResizeWidth: number;
  isResizingObjects: boolean;
  mobileObjectsOpen: boolean;
  desktopObjectsTriggerRef: RefObject<HTMLButtonElement | null>;
  mobileObjectsTriggerRef: RefObject<HTMLButtonElement | null>;
  onCloseDesktopObjects: () => void;
  onMobileObjectsOpenChange: (open: boolean) => void;
  onResizeHandleRef: (node: HTMLButtonElement | null) => void;
  onResizePointerDown: (event: React.PointerEvent<HTMLButtonElement>) => void;
  onResizeKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
  onPreviewRequest: (request: TablePreviewRequest) => void;
  onInsertObject: (object: ObjectSummary) => void;
  onDraftCommand?: (payload: Omit<WorkbenchDraftCommandEvent, "id">) => void;
}) {
  const t = useTranslations("queryWorkbench");

  return (
    <>
      {/* Desktop objects pane — only mount explorer when open so locked
          targets never issue unsolicited schema requests. */}
      {objectsOpen && !compactObjectsLayout && (
        <>
          <aside
            className="hidden shrink-0 overflow-y-auto border-r border-border bg-card lg:block"
            style={{ width: inlineObjectsWidth }}
            aria-label={t("schema.objectsLabel")}
          >
            <div className="flex items-center justify-between border-b border-border px-3 py-2">
              <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                {t("schema.objectsLabel")}
              </span>
              <button
                type="button"
                onClick={onCloseDesktopObjects}
                className="ch-interactive rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label={t("schema.closeObjects")}
              >
                <XCircle className="size-3.5" aria-hidden />
              </button>
            </div>
            <div className="p-2">
              <ObjectsExplorerBody
                activeTarget={activeTarget}
                chCatalog={chCatalog}
                schemaStore={schemaStore}
                onPreviewRequest={onPreviewRequest}
                onInsertObject={onInsertObject}
                onDraftCommand={onDraftCommand}
                lockedClassName="p-2 text-sm text-muted-foreground"
              />
            </div>
          </aside>

          <button
            ref={onResizeHandleRef}
            type="button"
            role="separator"
            aria-orientation="vertical"
            aria-valuemin={MIN_OBJECTS_WIDTH}
            aria-valuemax={maxObjectsResizeWidth}
            aria-valuenow={inlineObjectsWidth}
            aria-label={t("schema.resizeObjects")}
            tabIndex={0}
            onPointerDown={onResizePointerDown}
            onKeyDown={onResizeKeyDown}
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
      <Sheet open={mobileObjectsOpen} onOpenChange={onMobileObjectsOpenChange}>
        <SheetContent
          side="bottom"
          className="max-h-[85dvh] overflow-y-auto"
          showCloseButton={false}
          finalFocus={() => {
            const desktopTrigger = desktopObjectsTriggerRef.current;
            return desktopTrigger?.getClientRects().length
              ? desktopTrigger
              : mobileObjectsTriggerRef.current;
          }}
        >
          <SheetHeader className="flex flex-row items-start justify-between gap-2 pr-2">
            <SheetTitle>{t("schema.title")}</SheetTitle>
            <button
              type="button"
              onClick={() => onMobileObjectsOpenChange(false)}
              className="ch-interactive rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label={t("schema.closeObjects")}
            >
              <XCircle className="size-4" aria-hidden />
            </button>
          </SheetHeader>
          <div className="min-w-0 px-4 pb-4">
            <ObjectsExplorerBody
              activeTarget={activeTarget}
              chCatalog={chCatalog}
              schemaStore={schemaStore}
              onPreviewRequest={onPreviewRequest}
              onInsertObject={onInsertObject}
              onDraftCommand={onDraftCommand}
              lockedClassName="text-sm text-muted-foreground"
            />
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
