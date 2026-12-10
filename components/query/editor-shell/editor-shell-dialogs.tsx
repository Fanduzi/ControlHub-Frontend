"use client";

import { useTranslations } from "use-intl";
import { Lock } from "lucide-react";

import { LockedActionBar, LockedResult } from "@/components/query/query-worksheet-panels";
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
import type { Worksheet } from "@/lib/worksheet-session";
import type { QueryTarget } from "@/types/query-target";

export type RetargetDialogState = {
  open: boolean;
  worksheetId: string;
  newTargetId: number;
} | null;

export type CloseConfirmDialogState = {
  open: boolean;
  worksheetId: string;
} | null;

export function LockedWorksheetPanel({
  canRun,
  panelId = "section-panel-worksheet",
  labelledBy = "section-tab-worksheet",
}: {
  canRun: boolean;
  panelId?: string;
  labelledBy?: string;
}) {
  const t = useTranslations("queryWorkbench");

  return (
    <div
      id={panelId}
      role="tabpanel"
      aria-labelledby={labelledBy}
      className="flex min-w-0 flex-col"
    >
      <LockedActionBar blockerLabelKey={canRun ? "actions.explain" : "actionState.locked"} />

      <div className="relative border-b border-border bg-muted/20 p-4">
        <pre className="whitespace-pre-wrap font-mono text-sm text-muted-foreground/70">
          {t("editor.placeholderHint")}
        </pre>
        <div className="mt-3 flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
          <Lock className="mt-0.5 size-4 shrink-0 text-amber-800 dark:text-amber-300" aria-hidden />
          <div>
            <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
              {t("editor.lockTitle")}
            </p>
            <p className="text-sm text-muted-foreground">{t("editor.lockDescription")}</p>
          </div>
        </div>
      </div>

      <LockedResult />
    </div>
  );
}

export function RetargetConfirmDialog({
  retargetDialog,
  latchedRetargetDialog,
  worksheets,
  targetsById,
  onClose,
  onClearLatched,
  onConfirm,
}: {
  retargetDialog: RetargetDialogState;
  latchedRetargetDialog: RetargetDialogState;
  worksheets: readonly Worksheet[];
  targetsById: ReadonlyMap<number, QueryTarget>;
  onClose: () => void;
  onClearLatched: () => void;
  onConfirm: (worksheetId: string, newTargetId: number) => void;
}) {
  const t = useTranslations("queryWorkbench");

  const retargetWorksheet = latchedRetargetDialog
    ? worksheets.find((ws) => ws.id === latchedRetargetDialog.worksheetId)
    : undefined;
  const retargetCurrentTarget = retargetWorksheet
    ? targetsById.get(retargetWorksheet.targetResourceId)
    : undefined;
  const retargetNewTarget = latchedRetargetDialog
    ? targetsById.get(latchedRetargetDialog.newTargetId)
    : undefined;

  return (
    <AlertDialog
      open={Boolean(retargetDialog?.open)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onOpenChangeComplete={(open) => {
        if (!open) onClearLatched();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("retarget.title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("retarget.description")}</AlertDialogDescription>
        </AlertDialogHeader>
        {latchedRetargetDialog ? (
          <div className="space-y-3 text-sm">
            <div className="rounded-lg border border-border p-3">
              <p className="font-medium">{t("retarget.currentTarget")}</p>
              <p className="text-muted-foreground">
                {retargetCurrentTarget?.displayName ??
                  t("workspace.unavailableTargetLabel", {
                    id: String(retargetWorksheet?.targetResourceId ?? ""),
                  })}
              </p>
              {retargetCurrentTarget ? (
                <p className="text-xs text-muted-foreground">
                  {retargetCurrentTarget.connectionContext.environment} •{" "}
                  {retargetCurrentTarget.connectionContext.engine} •{" "}
                  {retargetCurrentTarget.connectionContext.host}
                </p>
              ) : null}
            </div>
            <div className="rounded-lg border border-border p-3">
              <p className="font-medium">{t("retarget.newTarget")}</p>
              <p className="text-muted-foreground">{retargetNewTarget?.displayName}</p>
              <p className="text-xs text-muted-foreground">
                {retargetNewTarget?.connectionContext.environment} •{" "}
                {retargetNewTarget?.connectionContext.engine} •{" "}
                {retargetNewTarget?.connectionContext.host}
              </p>
              {retargetNewTarget?.connectionContext.environment === "production" && (
                <p className="mt-1 text-xs font-medium text-amber-800 dark:text-amber-300">
                  {t("retarget.productionWarning")}
                </p>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{t("retarget.clearWarning")}</p>
          </div>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onClose}>{t("retarget.cancel")}</AlertDialogCancel>
          <AlertDialogAction
            disabled={!retargetDialog?.open}
            onClick={() => {
              if (retargetDialog?.open) {
                onConfirm(retargetDialog.worksheetId, retargetDialog.newTargetId);
              }
            }}
          >
            {t("retarget.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function CloseWorksheetConfirmDialog({
  closeConfirmDialog,
  onClose,
  onConfirm,
}: {
  closeConfirmDialog: CloseConfirmDialogState;
  onClose: () => void;
  onConfirm: (worksheetId: string) => void;
}) {
  const t = useTranslations("queryWorkbench");

  return (
    <AlertDialog
      open={Boolean(closeConfirmDialog?.open)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("close.title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("close.description")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onClose}>{t("close.cancel")}</AlertDialogCancel>
          <AlertDialogAction
            disabled={!closeConfirmDialog?.open}
            onClick={() => {
              if (closeConfirmDialog?.open) {
                onConfirm(closeConfirmDialog.worksheetId);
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
