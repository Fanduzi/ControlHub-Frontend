"use client";

import { useCallback, useState } from "react";
import { useTranslations } from "use-intl";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import { useLatchedValue } from "@/hooks/use-latched-value";
import { ApiError } from "@/services/api-client";
import {
  confirmBulkResourceMutation,
  previewBulkResourceMutation,
} from "@/services/resources";
import type {
  BulkResourceMutationPreview,
  BulkResourceMutationRequest,
} from "@/types/resource";
import type { Environment, Owner } from "@/types/settings";
import type { ResourceListViewModel } from "@/types/view-models";

import type { FilterOption } from "./use-resource-table-filters";

type LabelOperation = "add" | "update" | "remove";
type LifecycleStatus = NonNullable<
  BulkResourceMutationRequest["fieldPatch"]
>["lifecycleStatus"];
const BULK_UNCHANGED = "__unchanged";

function isBulkMutationConflict(error: unknown) {
  return error instanceof ApiError
    ? error.status === 409 || error.code === "bulk_resource_mutation_conflict"
    : error === "bulk_resource_mutation_conflict";
}

type BulkMutationDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedResources: ResourceListViewModel[];
  environments: Environment[];
  owners: Owner[];
  lifecycleOptions: FilterOption[];
  onConfirmed: () => void;
};

export function BulkMutationDialog({
  open,
  onOpenChange,
  selectedResources,
  environments,
  owners,
  lifecycleOptions,
  onConfirmed,
}: BulkMutationDialogProps) {
  const t = useTranslations();
  const [labelOperation, setLabelOperation] = useState<LabelOperation>("add");
  const [labelKey, setLabelKey] = useState("");
  const [labelValue, setLabelValue] = useState("");
  const [bulkOwnerId, setBulkOwnerId] = useState(BULK_UNCHANGED);
  const [bulkEnvironmentId, setBulkEnvironmentId] = useState(BULK_UNCHANGED);
  const [bulkLifecycleStatus, setBulkLifecycleStatus] = useState(BULK_UNCHANGED);
  const [bulkRequest, setBulkRequest] = useState<BulkResourceMutationRequest | null>(null);
  const [preview, setPreview] = useState<BulkResourceMutationPreview | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkPending, setBulkPending] = useState(false);

  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setPreview(null);
      setBulkRequest(null);
      setBulkError(null);
    }
  }

  const [latchedBulkCount, clearLatchedBulkCount] = useLatchedValue(
    selectedResources.length,
    open,
  );

  const resetBulkPreview = useCallback(() => {
    setPreview(null);
    setBulkRequest(null);
    setBulkError(null);
  }, []);

  const handleBulkPreview = useCallback(async () => {
    const key = labelKey.trim();
    const fieldPatch = {
      ...(bulkOwnerId === BULK_UNCHANGED ? {} : { ownerId: Number(bulkOwnerId) }),
      ...(bulkEnvironmentId === BULK_UNCHANGED
        ? {}
        : { environmentId: Number(bulkEnvironmentId) }),
      ...(bulkLifecycleStatus === BULK_UNCHANGED
        ? {}
        : { lifecycleStatus: bulkLifecycleStatus as LifecycleStatus }),
    };
    const labels = !key
      ? undefined
      : labelOperation === "remove"
        ? { remove: [key] }
        : labelValue
          ? { [labelOperation]: { [key]: labelValue } }
          : undefined;
    const request: BulkResourceMutationRequest = {
      targets: selectedResources.map((resource) => ({
        resourceId: resource.id,
        expectedVersion: resource.updatedAt,
      })),
      ...(Object.keys(fieldPatch).length ? { fieldPatch } : {}),
      ...(labels ? { labels } : {}),
    };

    setBulkPending(true);
    setBulkError(null);
    try {
      setBulkRequest(request);
      setPreview(await previewBulkResourceMutation(request));
    } catch (error) {
      setBulkError(
        t(
          isBulkMutationConflict(error)
            ? "tables.resources.bulk.conflict"
            : "tables.resources.bulk.previewFailed",
        ),
      );
    } finally {
      setBulkPending(false);
    }
  }, [
    bulkEnvironmentId,
    bulkLifecycleStatus,
    bulkOwnerId,
    labelKey,
    labelOperation,
    labelValue,
    selectedResources,
    t,
  ]);

  const handleBulkConfirm = useCallback(async () => {
    if (!open || bulkPending || !bulkRequest || !preview?.fingerprint) return;

    setBulkPending(true);
    setBulkError(null);
    try {
      await confirmBulkResourceMutation(bulkRequest, preview.fingerprint);
      onOpenChange(false);
      onConfirmed();
    } catch (error) {
      setPreview(null);
      setBulkError(
        t(
          isBulkMutationConflict(error)
            ? "tables.resources.bulk.conflict"
            : "tables.resources.bulk.confirmFailed",
        ),
      );
    } finally {
      setBulkPending(false);
    }
  }, [open, bulkPending, bulkRequest, preview, onOpenChange, onConfirmed, t]);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={(nextOpen) => {
        if (!nextOpen) {
          resetBulkPreview();
          clearLatchedBulkCount();
        }
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("tables.resources.bulk.title")}</DialogTitle>
          <DialogDescription className="tabular-nums">
            {t("tables.resources.bulk.description", {
              count: open
                ? selectedResources.length
                : (latchedBulkCount ?? selectedResources.length),
            })}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <label className="grid gap-1 text-sm">
            {t("common.fields.owner")}
            <Select
              value={bulkOwnerId}
              onValueChange={(value) => {
                setBulkOwnerId(value ?? BULK_UNCHANGED);
                resetBulkPreview();
              }}
              disabled={Boolean(preview)}
            >
              <SelectTrigger aria-label={t("common.fields.owner")}>
                <span>
                  {bulkOwnerId === BULK_UNCHANGED
                    ? t("tables.resources.bulk.unchanged")
                    : owners.find((owner) => String(owner.id) === bulkOwnerId)?.name}
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={BULK_UNCHANGED}>
                  {t("tables.resources.bulk.unchanged")}
                </SelectItem>
                {owners.map((owner) => (
                  <SelectItem key={owner.id} value={String(owner.id)}>
                    {owner.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1 text-sm">
            {t("common.fields.environment")}
            <Select
              value={bulkEnvironmentId}
              onValueChange={(value) => {
                setBulkEnvironmentId(value ?? BULK_UNCHANGED);
                resetBulkPreview();
              }}
              disabled={Boolean(preview)}
            >
              <SelectTrigger aria-label={t("common.fields.environment")}>
                <span>
                  {bulkEnvironmentId === BULK_UNCHANGED
                    ? t("tables.resources.bulk.unchanged")
                    : environments.find(
                        (environment) => String(environment.id) === bulkEnvironmentId,
                      )?.name}
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={BULK_UNCHANGED}>
                  {t("tables.resources.bulk.unchanged")}
                </SelectItem>
                {environments.map((environment) => (
                  <SelectItem key={environment.id} value={String(environment.id)}>
                    {environment.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1 text-sm">
            {t("tables.resources.bulk.lifecycle")}
            <Select
              value={bulkLifecycleStatus}
              onValueChange={(value) => {
                setBulkLifecycleStatus(value ?? BULK_UNCHANGED);
                resetBulkPreview();
              }}
              disabled={Boolean(preview)}
            >
              <SelectTrigger aria-label={t("tables.resources.bulk.lifecycle")}>
                <span>
                  {bulkLifecycleStatus === BULK_UNCHANGED
                    ? t("tables.resources.bulk.unchanged")
                    : lifecycleOptions.find(
                        (status) => status.value === bulkLifecycleStatus,
                      )?.label}
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={BULK_UNCHANGED}>
                  {t("tables.resources.bulk.unchanged")}
                </SelectItem>
                {lifecycleOptions.map((status) => (
                  <SelectItem key={status.value} value={status.value}>
                    {status.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1 text-sm">
            {t("tables.resources.bulk.operation")}
            <Select
              value={labelOperation}
              onValueChange={(value) => {
                setLabelOperation(value as LabelOperation);
                resetBulkPreview();
              }}
              disabled={Boolean(preview)}
            >
              <SelectTrigger aria-label={t("tables.resources.bulk.operation")}>
                <span>{t(`tables.resources.bulk.operations.${labelOperation}`)}</span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="add">
                  {t("tables.resources.bulk.operations.add")}
                </SelectItem>
                <SelectItem value="update">
                  {t("tables.resources.bulk.operations.update")}
                </SelectItem>
                <SelectItem value="remove">
                  {t("tables.resources.bulk.operations.remove")}
                </SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1 text-sm">
            {t("tables.resources.bulk.key")}
            <Input
              value={labelKey}
              disabled={Boolean(preview)}
              onChange={(event) => {
                setLabelKey(event.target.value);
                resetBulkPreview();
              }}
            />
          </label>
          {labelOperation !== "remove" && (
            <label className="grid gap-1 text-sm">
              {t("tables.resources.bulk.value")}
              <Input
                value={labelValue}
                disabled={Boolean(preview)}
                onChange={(event) => {
                  setLabelValue(event.target.value);
                  resetBulkPreview();
                }}
              />
            </label>
          )}
          {bulkError && (
            <p role="alert" className="text-sm text-destructive">
              {bulkError}
            </p>
          )}
          {preview && (
            <div className="max-h-56 space-y-2 overflow-auto rounded-md border p-3 text-sm">
              {preview.items.map((item) => (
                <div key={item.resourceId} className="space-y-1">
                  <p className="font-medium">
                    {t("tables.resources.bulk.resource", { id: item.resourceId })}
                  </p>
                  {item.conflict && (
                    <p className="text-destructive">
                      {t("tables.resources.bulk.itemConflict")}
                    </p>
                  )}
                  {item.errors?.map((error) => (
                    <p key={error} className="text-destructive">
                      {t(
                        isBulkMutationConflict(error)
                          ? "tables.resources.bulk.conflict"
                          : "tables.resources.bulk.previewFailed",
                      )}
                    </p>
                  ))}
                  {item.fieldDiffs?.map((diff) => (
                    <p key={diff.field}>
                      {diff.field}: {String(diff.before ?? "—")} →{" "}
                      {String(diff.after ?? "—")}
                    </p>
                  ))}
                  {item.labelDiffs?.map((diff) => (
                    <p key={diff.key}>
                      {diff.key}: {diff.before ?? "—"} → {diff.after ?? "—"}
                    </p>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
        <DialogFooter>
          {!preview ? (
            <Button
              onClick={handleBulkPreview}
              disabled={
                !open ||
                bulkPending ||
                !bulkOwnerId ||
                !bulkEnvironmentId ||
                !bulkLifecycleStatus ||
                (!labelKey.trim() &&
                  bulkOwnerId === BULK_UNCHANGED &&
                  bulkEnvironmentId === BULK_UNCHANGED &&
                  bulkLifecycleStatus === BULK_UNCHANGED) ||
                (Boolean(labelKey.trim()) && labelOperation !== "remove" && !labelValue)
              }
            >
              {bulkPending
                ? t("tables.resources.bulk.previewing")
                : t("tables.resources.bulk.preview")}
            </Button>
          ) : (
            <Button
              onClick={handleBulkConfirm}
              disabled={!open || bulkPending || !preview.confirmable || !preview.fingerprint}
            >
              {bulkPending
                ? t("tables.resources.bulk.confirming")
                : t("tables.resources.bulk.confirm")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
