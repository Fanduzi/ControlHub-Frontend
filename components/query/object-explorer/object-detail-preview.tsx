"use client";

import { GitFork } from "lucide-react";
import { useTranslations } from "use-intl";

import { Button } from "@/components/ui/button";
import { ContextMenuContent, ContextMenuItem } from "@/components/ui/context-menu";
import type { ObjectDetailResponse, ObjectSummary } from "@/types/query-schema";

type ObjectDetailErrorProps = {
  readonly onRetry: () => void;
};

export function ObjectDetailError({ onRetry }: ObjectDetailErrorProps) {
  const t = useTranslations("queryWorkbench");

  return (
    <div className="space-y-2 text-xs">
      <p className="text-destructive">{t("schema.detailLoadError")}</p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        {t("schema.retry")}
      </Button>
    </div>
  );
}

type ObjectDetailPreviewProps = {
  readonly object: ObjectSummary;
  readonly detail: ObjectDetailResponse;
  readonly canPreview: boolean;
  readonly onInspect: (trigger: HTMLButtonElement) => void;
  readonly onOpenERDiagram?: (trigger: HTMLButtonElement) => void;
  readonly onPreview: () => void;
  readonly onInsertObject?: (object: ObjectSummary) => void;
};

export function ObjectDetailPreview({
  object,
  detail,
  canPreview,
  onInspect,
  onOpenERDiagram,
  onPreview,
  onInsertObject,
}: ObjectDetailPreviewProps) {
  const t = useTranslations("queryWorkbench");
  const columns = detail.columns ?? [];
  const foreignKeyColumns = new Set(
    (detail.foreignKeys ?? []).flatMap((foreignKey) => foreignKey.columns),
  );
  const columnsTruncated = detail.truncated?.columns === true;
  const canViewER =
    object.kind === "table" && !detail.truncated?.foreignKeys && Boolean(onOpenERDiagram);

  return (
    <>
      <ul className="space-y-px text-xs">
        {columns.map((column) => (
          <li
            key={column.name}
            className="flex items-center gap-1.5 rounded-sm px-1 py-0.5 text-muted-foreground hover:bg-muted/60"
          >
            <span className="truncate font-medium text-foreground">
              {column.name}
            </span>
            {column.primaryKey ? (
              <span className="rounded-sm bg-primary/10 px-1 text-[10px] font-semibold leading-4 text-primary">
                PK
              </span>
            ) : null}
            {foreignKeyColumns.has(column.name) ? (
              <span className="rounded-sm bg-amber-500/15 px-1 text-[10px] font-semibold leading-4 text-amber-700 dark:text-amber-400">
                FK
              </span>
            ) : null}
            <span className="ml-auto shrink-0 font-mono text-[10px]">
              {column.databaseType}
            </span>
          </li>
        ))}
        {columns.length === 0 ? (
          <li className="text-muted-foreground">{t("schema.inspectorEmptyColumns")}</li>
        ) : null}
        {columnsTruncated ? (
          <li className="text-muted-foreground">{t("schema.inspectorTruncatedColumns")}</li>
        ) : null}
      </ul>
      <div className="flex flex-wrap gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-1"
          data-testid="inspect-button"
          onClick={(event) => onInspect(event.currentTarget)}
        >
          {t("schema.inspect")}
        </Button>
        {canViewER && onOpenERDiagram ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-1 gap-1"
            data-testid="object-er-diagram-button"
            onClick={(event) => onOpenERDiagram(event.currentTarget)}
          >
            <GitFork className="size-3" aria-hidden />
            {t("schema.erDiagramButton")}
          </Button>
        ) : null}
        {canPreview ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-1"
            onClick={onPreview}
          >
            {t("schema.previewRows")}
          </Button>
        ) : null}
        {onInsertObject ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-1"
            data-testid="insert-name-button"
            onClick={() => onInsertObject(object)}
          >
            {t("schema.insertName")}
          </Button>
        ) : null}
      </div>
    </>
  );
}

type ObjectContextMenuProps = {
  readonly object: ObjectSummary;
  readonly canPreview: boolean;
  readonly onRunAction: (object: ObjectSummary, action: "inspect" | "preview") => void;
};

export function ObjectContextMenu({
  object,
  canPreview,
  onRunAction,
}: ObjectContextMenuProps) {
  const t = useTranslations("queryWorkbench");

  return (
    <ContextMenuContent>
      <ContextMenuItem onClick={() => onRunAction(object, "inspect")}>
        {t("schema.inspect")}
      </ContextMenuItem>
      {canPreview ? (
        <ContextMenuItem onClick={() => onRunAction(object, "preview")}>
          {t("schema.previewRows")}
        </ContextMenuItem>
      ) : null}
    </ContextMenuContent>
  );
}
