"use client";

import type {
  QuerySavedStatementParameterDefinition,
  QuerySavedStatementRecord,
  QuerySavedStatementScope,
} from "@/types/query-saved-statement";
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
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { CreateEditForm } from "./parameter-declarations-form";

export type CreateDialogState = {
  open: boolean;
  scope: QuerySavedStatementScope;
  /** Ref to the button that triggered the dialog, for focus restoration. */
  triggerRef: React.RefObject<HTMLButtonElement | null>;
};

export type EditDialogState = {
  item: QuerySavedStatementRecord;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
} | null;

export type DeleteDialogState = {
  item: QuerySavedStatementRecord;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  /** True while a delete request is in flight: blocks dismissal and resubmit. */
  pending: boolean;
  /** Terminal delete error kept in the dialog. `forbidden` is non-retryable. */
  error?: "forbidden" | "retryable";
} | null;

type SavedStatementsTranslator = (
  key: string,
  values?: Record<string, string>,
) => string;

export function SavedStatementDeleteDialog({
  deleteDialog,
  latchedDeleteDialog,
  onDismiss,
  onClearLatched,
  onConfirmDelete,
  t,
}: {
  deleteDialog: DeleteDialogState;
  latchedDeleteDialog: DeleteDialogState;
  onDismiss: () => void;
  onClearLatched: () => void;
  onConfirmDelete: () => void;
  t: SavedStatementsTranslator;
}) {
  return (
    <AlertDialog
      open={!!deleteDialog}
      onOpenChange={(open) => {
        if (!open && deleteDialog && !deleteDialog.pending) {
          onDismiss();
        }
      }}
      onOpenChangeComplete={(open) => {
        if (!open) onClearLatched();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("confirmDeleteTitle")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("confirmDeleteDescription", {
              name: latchedDeleteDialog?.item.name ?? "",
            })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {latchedDeleteDialog?.error && (
          <div role="alert" className="ch-arrival text-sm text-destructive">
            {t(
              latchedDeleteDialog.error === "forbidden"
                ? "error.deleteForbidden"
                : "error.deleteRetryable",
            )}
          </div>
        )}
        <AlertDialogFooter>
          {latchedDeleteDialog?.error === "retryable" && (
            <Button
              variant="outline"
              onClick={() => {
                if (!deleteDialog || deleteDialog.pending) return;
                onConfirmDelete();
              }}
              disabled={!deleteDialog || deleteDialog.pending}
            >
              {t("retry")}
            </Button>
          )}
          <AlertDialogCancel disabled={!deleteDialog || deleteDialog.pending}>
            {t("cancel")}
          </AlertDialogCancel>
          {!latchedDeleteDialog?.error && (
            <AlertDialogAction
              onClick={() => {
                if (!deleteDialog || deleteDialog.pending) return;
                onConfirmDelete();
              }}
              disabled={!deleteDialog || deleteDialog.pending}
            >
              <StablePendingLabel
                pending={Boolean(deleteDialog?.pending)}
                idle={t("confirmDelete")}
                pendingLabel={t("deleting")}
              />
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function SavedStatementCreateDialog({
  isDesktop,
  clickHouse,
  dialog,
  name,
  onNameChange,
  statement,
  onStatementChange,
  parameters,
  onParametersChange,
  error,
  pending,
  submitDisabled,
  onOpenChange,
  onSubmit,
  t,
}: {
  isDesktop: boolean;
  clickHouse: boolean;
  dialog: CreateDialogState;
  name: string;
  onNameChange: (value: string) => void;
  statement: string;
  onStatementChange: (value: string) => void;
  parameters: readonly QuerySavedStatementParameterDefinition[];
  onParametersChange: (
    value: readonly QuerySavedStatementParameterDefinition[],
  ) => void;
  error: string | null;
  pending: boolean;
  submitDisabled: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  t: SavedStatementsTranslator;
}) {
  const title =
    dialog.scope === "personal"
      ? t("createPersonalTitle")
      : t("createSharedTitle");

  const form = (
    <CreateEditForm
      clickHouse={clickHouse}
      name={name}
      onNameChange={onNameChange}
      statement={statement}
      onStatementChange={onStatementChange}
      parameters={parameters}
      onParametersChange={onParametersChange}
      scope={dialog.scope}
      error={error}
      t={t}
    />
  );

  const footerActions = (
    <>
      <Button variant="outline" onClick={() => onOpenChange(false)}>
        {t("cancel")}
      </Button>
      <Button onClick={onSubmit} disabled={submitDisabled}>
        <StablePendingLabel
          pending={pending}
          idle={t("create")}
          pendingLabel={t("creating")}
        />
      </Button>
    </>
  );

  if (isDesktop) {
    return (
      <Dialog open={dialog.open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{t("createDescription")}</DialogDescription>
          </DialogHeader>
          {form}
          <DialogFooter>{footerActions}</DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Sheet open={dialog.open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[90vh] overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{t("createDescription")}</SheetDescription>
        </SheetHeader>
        {form}
        <SheetFooter>{footerActions}</SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

export function SavedStatementEditDialog({
  isDesktop,
  clickHouse,
  editDialog,
  latchedEditDialog,
  name,
  onNameChange,
  statement,
  onStatementChange,
  parameters,
  onParametersChange,
  error,
  pending,
  submitDisabled,
  onOpenChange,
  onClearLatched,
  onSave,
  t,
}: {
  isDesktop: boolean;
  clickHouse: boolean;
  editDialog: EditDialogState;
  latchedEditDialog: EditDialogState;
  name: string;
  onNameChange: (value: string) => void;
  statement: string;
  onStatementChange: (value: string) => void;
  parameters: readonly QuerySavedStatementParameterDefinition[];
  onParametersChange: (
    value: readonly QuerySavedStatementParameterDefinition[],
  ) => void;
  error: string | null;
  pending: boolean;
  submitDisabled: boolean;
  onOpenChange: (open: boolean) => void;
  onClearLatched: () => void;
  onSave: () => void;
  t: SavedStatementsTranslator;
}) {
  const form = (
    <CreateEditForm
      clickHouse={clickHouse}
      name={name}
      onNameChange={onNameChange}
      statement={statement}
      onStatementChange={onStatementChange}
      parameters={parameters}
      onParametersChange={onParametersChange}
      scope={latchedEditDialog?.item.scope ?? "personal"}
      error={error}
      t={t}
    />
  );

  const footerActions = (
    <>
      <Button variant="outline" onClick={() => onOpenChange(false)}>
        {t("cancel")}
      </Button>
      <Button onClick={onSave} disabled={submitDisabled}>
        <StablePendingLabel
          pending={pending}
          idle={t("save")}
          pendingLabel={t("saving")}
        />
      </Button>
    </>
  );

  if (isDesktop) {
    return (
      <Dialog
        open={!!editDialog}
        onOpenChange={onOpenChange}
        onOpenChangeComplete={(open) => {
          if (!open) onClearLatched();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("editTitle")}</DialogTitle>
            <DialogDescription>{t("editDescription")}</DialogDescription>
          </DialogHeader>
          {form}
          <DialogFooter>{footerActions}</DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Sheet
      open={!!editDialog}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={(open) => {
        if (!open) onClearLatched();
      }}
    >
      <SheetContent side="bottom" className="max-h-[90vh] overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{t("editTitle")}</SheetTitle>
          <SheetDescription>{t("editDescription")}</SheetDescription>
        </SheetHeader>
        {form}
        <SheetFooter>{footerActions}</SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
