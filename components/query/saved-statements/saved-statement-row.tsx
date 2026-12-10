"use client";

import { useRef } from "react";
import { Copy, Edit, Trash2 } from "lucide-react";

import type { QuerySavedStatementRecord } from "@/types/query-saved-statement";
import { Button } from "@/components/ui/button";

export type SavedStatementRowProps = {
  item: QuerySavedStatementRecord;
  canManageSharedTemplates: boolean;
  disabled: boolean;
  onLoad: (item: QuerySavedStatementRecord) => void;
  onEdit: (
    item: QuerySavedStatementRecord,
    ref: React.RefObject<HTMLButtonElement | null>,
  ) => void;
  onDelete: (
    item: QuerySavedStatementRecord,
    ref: React.RefObject<HTMLButtonElement | null>,
  ) => void;
  t: (key: string, values?: Record<string, string>) => string;
};

/** Row for a single saved statement in the list. */
export function SavedStatementRow({
  item,
  canManageSharedTemplates,
  disabled,
  onLoad,
  onEdit,
  onDelete,
  t,
}: SavedStatementRowProps) {
  const editRef = useRef<HTMLButtonElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);

  return (
    <div className="flex items-center justify-between rounded-md border p-2 transition-colors duration-[var(--motion-tactile)] ease-[var(--ease-tactile)] hover:bg-accent/70">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium">{item.name}</span>
          {item.scope === "shared_template" && (
            <span className="rounded bg-secondary px-1 text-xs">
              {t("sharedBadge")}
            </span>
          )}
          {item.parameters.length > 0 && (
            <span className="rounded bg-secondary px-1 text-xs">
              {t("parameterizedBadge")}
            </span>
          )}
        </div>
        <div className="truncate text-xs text-muted-foreground">
          {item.statement}
        </div>
      </div>
      <div className="ml-2 flex items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled}
          onClick={() => onLoad(item)}
          aria-label={t("loadAriaLabel", { name: item.name })}
        >
          <Copy className="h-4 w-4" />
        </Button>
        {(item.scope !== "shared_template" || canManageSharedTemplates) && (
          <>
            <Button
              ref={editRef}
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => onEdit(item, editRef)}
              aria-label={t("editAriaLabel", { name: item.name })}
            >
              <Edit className="h-4 w-4" />
            </Button>
            <Button
              ref={deleteRef}
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => onDelete(item, deleteRef)}
              aria-label={t("deleteAriaLabel", { name: item.name })}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
