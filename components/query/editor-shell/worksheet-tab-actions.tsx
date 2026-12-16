"use client";

import { CopyPlus, EllipsisVertical, X } from "lucide-react";
import { useTranslations } from "use-intl";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MAX_WORKSHEETS, type Worksheet } from "@/lib/worksheet-session";
import type { QueryTarget } from "@/types/query-target";

export type CloseManyDialogState = {
  open: boolean;
  worksheetIds: readonly string[];
  dirtyCount: number;
} | null;

const ENGINE_SHORT_LABELS: Record<string, string> = {
  mysql: "MySQL",
  postgresql: "PG",
  postgres: "PG",
  tidb: "TiDB",
  clickhouse: "CH",
  redis: "Redis",
  mongodb: "Mongo",
  mongo: "Mongo",
};

export function hasMultipleWorksheetTargets(
  worksheets: readonly Worksheet[],
): boolean {
  if (worksheets.length <= 1) return false;
  const firstTarget = worksheets[0]?.targetResourceId;
  return worksheets.some((ws) => ws.targetResourceId !== firstTarget);
}

export function WorksheetTargetPill({
  worksheet,
  targetsById,
}: {
  worksheet: Worksheet;
  targetsById: ReadonlyMap<number, QueryTarget>;
}) {
  const target = targetsById.get(worksheet.targetResourceId);
  if (!target) return null;
  const rawEngine = target.connectionContext.engine.trim().toLowerCase();
  const engineLabel =
    ENGINE_SHORT_LABELS[rawEngine] ?? target.connectionContext.engine;

  return (
    <Badge
      variant="outline"
      aria-hidden="true"
      data-testid={`ws-tab-target-pill-${worksheet.id}`}
      className="ml-1.5 max-w-[160px] overflow-hidden px-1.5 py-0 font-mono text-[10px] font-normal leading-tight text-muted-foreground"
      title={`${target.connectionContext.engine} · ${target.displayName}`}
    >
      <span className="truncate">
        {engineLabel} · {target.displayName}
      </span>
    </Badge>
  );
}

export function WorksheetTabActionsMenu({
  worksheets,
  activeWorksheetId,
  onDuplicateActive,
  onCloseOtherTabs,
  onCloseTabsToRight,
}: {
  worksheets: readonly Worksheet[];
  activeWorksheetId: string;
  onDuplicateActive: () => void;
  onCloseOtherTabs: () => void;
  onCloseTabsToRight: () => void;
}) {
  const t = useTranslations("queryWorkbench.editor");
  const activeIndex = worksheets.findIndex((ws) => ws.id === activeWorksheetId);
  const canDuplicate = worksheets.length < MAX_WORKSHEETS;
  const hasOtherTabs = worksheets.length > 1;
  const hasRightTabs = activeIndex >= 0 && activeIndex < worksheets.length - 1;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="worksheet-tab-actions-trigger"
            aria-label={t("tabActionsLabel")}
            className="h-7 shrink-0 px-1.5 text-muted-foreground hover:text-foreground"
          />
        }
      >
        <EllipsisVertical className="size-3.5" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem
          data-testid="worksheet-action-duplicate"
          disabled={!canDuplicate}
          onClick={onDuplicateActive}
        >
          <CopyPlus className="size-3.5" aria-hidden />
          <span>{t("duplicateTab")}</span>
          <span className="ml-auto font-mono text-[10px] text-muted-foreground">
            Alt+Shift+D
          </span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          data-testid="worksheet-action-close-others"
          disabled={!hasOtherTabs}
          onClick={onCloseOtherTabs}
        >
          <X className="size-3.5" aria-hidden />
          <span>{t("closeOtherTabs")}</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="worksheet-action-close-right"
          disabled={!hasRightTabs}
          onClick={onCloseTabsToRight}
        >
          <X className="size-3.5" aria-hidden />
          <span>{t("closeTabsToRight")}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function CloseManyWorksheetsConfirmDialog({
  state,
  onClose,
  onConfirm,
}: {
  state: CloseManyDialogState;
  onClose: () => void;
  onConfirm: (worksheetIds: readonly string[]) => void;
}) {
  const t = useTranslations("queryWorkbench");

  return (
    <AlertDialog
      open={Boolean(state?.open)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent data-testid="close-many-worksheets-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("editor.closeManyTitle")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("editor.closeManyDescription", {
              count: state?.dirtyCount ?? 0,
            })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onClose}>
            {t("close.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            data-testid="close-many-worksheets-confirm"
            disabled={!state?.open}
            onClick={() => {
              if (state?.open) {
                onConfirm(state.worksheetIds);
              }
            }}
          >
            {t("close.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
