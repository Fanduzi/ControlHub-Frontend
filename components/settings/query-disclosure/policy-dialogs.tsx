"use client";

import { useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import type { DisclosurePolicy } from "@/types/query-disclosure";
import type { ModeOption, PolicyFormData } from "./types";

type PolicyFormDialogProps = {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly editingPolicy: DisclosurePolicy | null;
  readonly pinned: boolean;
  readonly postgres: boolean;
  readonly formData: PolicyFormData;
  readonly onFormDataChange: (data: PolicyFormData) => void;
  readonly onSubmit: () => void;
  readonly submitting: boolean;
  readonly modeOptions: readonly ModeOption[];
};

export function PolicyFormDialog({
  open,
  onOpenChange,
  editingPolicy,
  pinned,
  postgres,
  formData,
  onFormDataChange,
  onSubmit,
  submitting,
  modeOptions,
}: PolicyFormDialogProps) {
  const t = useTranslations("queryDisclosureSettings");
  const tCommon = useTranslations("common");

  const isEditing = editingPolicy !== null;
  const canSubmit =
    formData.databaseName.trim() !== "" &&
    (!postgres || formData.schemaName !== "") &&
    formData.objectName.trim() !== "" &&
    formData.columnName.trim() !== "" &&
    !submitting;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isEditing ? t("editColumn") : t("addColumn")}
          </DialogTitle>
          {pinned && <DialogDescription>{t("catalog.confirm")}</DialogDescription>}
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <label
              htmlFor="policy-database"
              className="block text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground"
            >
              {t("databaseLabel")}
            </label>
            <Input
              id="policy-database"
              value={formData.databaseName}
              onChange={(e) =>
                onFormDataChange({ ...formData, databaseName: e.target.value })
              }
              placeholder={t("databasePlaceholder")}
              className="mt-1"
              disabled={pinned}
            />
          </div>

          {postgres && (
            <div>
              <label
                htmlFor="policy-schema"
                className="block text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground"
              >
                {t("catalog.schema")}
              </label>
              <Input
                id="policy-schema"
                value={formData.schemaName}
                maxLength={128}
                className="mt-1"
                disabled={pinned}
                onChange={(event) =>
                  onFormDataChange({ ...formData, schemaName: event.target.value })
                }
              />
            </div>
          )}

          <div>
            <label
              htmlFor="policy-object"
              className="block text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground"
            >
              {t("objectLabel")}
            </label>
            <Input
              id="policy-object"
              value={formData.objectName}
              onChange={(e) =>
                onFormDataChange({ ...formData, objectName: e.target.value })
              }
              placeholder={t("tablePlaceholder")}
              className="mt-1"
              disabled={pinned}
            />
          </div>

          <div>
            <label
              htmlFor="policy-column"
              className="block text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground"
            >
              {t("columnLabel")}
            </label>
            <Input
              id="policy-column"
              value={formData.columnName}
              onChange={(e) =>
                onFormDataChange({ ...formData, columnName: e.target.value })
              }
              placeholder={t("columnPlaceholder")}
              className="mt-1"
              disabled={pinned}
            />
          </div>

          <div>
            <label
              htmlFor="policy-mode"
              className="block text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground"
            >
              {t("modeLabel")}
            </label>
            <Select
              value={formData.mode}
              onValueChange={(v) =>
                onFormDataChange({
                  ...formData,
                  mode: v as "raw_copy_allowed" | "masked_no_copy",
                })
              }
            >
              <SelectTrigger id="policy-mode" className="mt-1">
                <span>
                  {t(
                    modeOptions.find((o) => o.value === formData.mode)
                      ?.labelKey ?? "modeRawCopyAllowed",
                  )}
                </span>
              </SelectTrigger>
              <SelectContent>
                {modeOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {t(option.labelKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            {tCommon("actions.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!canSubmit}
            onClick={() => void onSubmit()}
          >
            <StablePendingLabel
              pending={submitting}
              idle={isEditing ? tCommon("actions.save") : t("addColumn")}
              pendingLabel={t("saving")}
            />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type PolicyDeleteDialogProps = {
  readonly open: boolean;
  readonly deletingPolicy: DisclosurePolicy | null;
  readonly latchedDeletingPolicy: DisclosurePolicy | null;
  readonly submitting: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onOpenChangeComplete: (open: boolean) => void;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
};

export function PolicyDeleteDialog({
  open,
  deletingPolicy,
  latchedDeletingPolicy,
  submitting,
  onOpenChange,
  onOpenChangeComplete,
  onCancel,
  onConfirm,
}: PolicyDeleteDialogProps) {
  const t = useTranslations("queryDisclosureSettings");
  const tCommon = useTranslations("common");

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("deleteColumn")}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">{t("deleteConfirm")}</p>
        {latchedDeletingPolicy && (
          <p className="rounded-lg border border-border bg-muted/50 p-3 font-mono text-xs text-foreground">
            {[
              latchedDeletingPolicy.databaseName,
              latchedDeletingPolicy.schemaName,
              latchedDeletingPolicy.objectName,
              latchedDeletingPolicy.columnName,
            ]
              .filter((name) => name !== undefined && name !== "")
              .join(".")}
          </p>
        )}
        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onCancel}
          >
            {tCommon("actions.cancel")}
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={!open || submitting || !deletingPolicy}
            onClick={onConfirm}
          >
            <StablePendingLabel
              pending={submitting}
              idle={tCommon("actions.delete")}
              pendingLabel={t("deleting")}
            />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
