"use client";

import { type FormEvent, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Pencil, Plus, Shield, Trash2 } from "lucide-react";
import { useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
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
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import { listResources } from "@/services/resources";
import {
  createStatusPageComponent,
  deleteStatusPageComponent,
  listStatusPageComponents,
  updateStatusPageComponent,
} from "@/services/status-page";
import type { StatusPageComponent } from "@/types/status-page";
import { hasHtmlAngleBrackets } from "./status-helpers";

export type ManageComponentsSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function ManageComponentsSheet({
  open,
  onOpenChange,
}: ManageComponentsSheetProps) {
  const t = useTranslations("statusPage");
  const tErrors = useTranslations("errors");
  const queryClient = useQueryClient();

  const [editing, setEditing] = useState<StatusPageComponent | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [resourceId, setResourceId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [componentGroup, setComponentGroup] = useState("Core Services");
  const [description, setDescription] = useState("");
  const [displayOrder, setDisplayOrder] = useState("0");
  const [isPublished, setIsPublished] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] =
    useState<StatusPageComponent | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const componentsQuery = useQuery({
    queryKey: ["admin-status-page-components"],
    enabled: open,
    queryFn: ({ signal }) => listStatusPageComponents({ signal }),
    retry: false,
  });

  const servicesQuery = useQuery({
    queryKey: ["status-page-service-resources"],
    enabled: open,
    queryFn: () =>
      listResources({ resourceType: "service", pageSize: 100 }).catch(() => ({
        items: [],
        pageInfo: {
          page: 1,
          pageSize: 100,
          totalItems: 0,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      })),
    retry: false,
  });

  const components = componentsQuery.data?.items ?? [];
  const serviceResources = servicesQuery.data?.items ?? [];
  const registeredResourceIds = new Set(components.map((c) => c.resourceId));

  const isForbidden =
    componentsQuery.isError &&
    componentsQuery.error instanceof ApiError &&
    componentsQuery.error.status === 403;

  function openCreateForm() {
    setEditing(null);
    setResourceId("");
    setDisplayName("");
    setComponentGroup("Core Services");
    setDescription("");
    setDisplayOrder("0");
    setIsPublished(true);
    setFormError(null);
    setFeedback(null);
    setShowForm(true);
  }

  function openEditForm(component: StatusPageComponent) {
    setEditing(component);
    setResourceId(String(component.resourceId));
    setDisplayName(component.displayName);
    setComponentGroup(component.componentGroup);
    setDescription(component.description ?? "");
    setDisplayOrder(String(component.displayOrder));
    setIsPublished(component.isPublished);
    setFormError(null);
    setFeedback(null);
    setShowForm(true);
  }

  async function invalidateStatusQueries() {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["admin-status-page-components"],
      }),
      queryClient.invalidateQueries({ queryKey: ["status-overview"] }),
    ]);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFeedback(null);

    const trimmedName = displayName.trim();
    const trimmedGroup = componentGroup.trim() || "Core Services";
    const trimmedDesc = description.trim();
    const orderNum = Number(displayOrder.trim() || "0");

    if (!trimmedName || trimmedName.length > 120) {
      setFormError(t("manage.validation.displayName"));
      return;
    }
    if (
      hasHtmlAngleBrackets(trimmedName) ||
      hasHtmlAngleBrackets(trimmedGroup) ||
      hasHtmlAngleBrackets(trimmedDesc)
    ) {
      setFormError(t("manage.validation.plainTextOnly"));
      return;
    }
    if (
      !Number.isInteger(orderNum) ||
      orderNum < -100000 ||
      orderNum > 100000
    ) {
      setFormError(t("manage.validation.displayOrder"));
      return;
    }

    if (!editing) {
      const parsedResourceId = Number(resourceId);
      if (!Number.isInteger(parsedResourceId) || parsedResourceId < 1) {
        setFormError(t("manage.validation.serviceRequired"));
        return;
      }

      setSubmitting(true);
      try {
        await createStatusPageComponent({
          resourceId: parsedResourceId,
          displayName: trimmedName,
          componentGroup: trimmedGroup,
          description: trimmedDesc,
          displayOrder: orderNum,
          isPublished,
        });
        setShowForm(false);
        setFeedback(t("manage.feedback.created", { name: trimmedName }));
        await invalidateStatusQueries();
      } catch (err) {
        setFormError(
          err instanceof ApiError
            ? controlledErrorCopy(tErrors, err)
            : tErrors("unexpected"),
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      await updateStatusPageComponent(editing.id, {
        displayName: trimmedName,
        componentGroup: trimmedGroup,
        description: trimmedDesc,
        displayOrder: orderNum,
        isPublished,
      });
      setShowForm(false);
      setEditing(null);
      setFeedback(t("manage.feedback.updated", { name: trimmedName }));
      await invalidateStatusQueries();
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTogglePublished(component: StatusPageComponent) {
    setFormError(null);
    setFeedback(null);
    setTogglingId(component.id);
    try {
      await updateStatusPageComponent(component.id, {
        isPublished: !component.isPublished,
      });
      setFeedback(
        !component.isPublished
          ? t("manage.feedback.published", { name: component.displayName })
          : t("manage.feedback.unpublished", { name: component.displayName }),
      );
      await invalidateStatusQueries();
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setTogglingId(null);
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleting(true);
    setFormError(null);
    setFeedback(null);
    try {
      await deleteStatusPageComponent(deleteTarget.id);
      setFeedback(
        t("manage.feedback.deleted", { name: deleteTarget.displayName }),
      );
      setDeleteTarget(null);
      await invalidateStatusQueries();
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        data-testid="status-manage-components-sheet"
        className="flex flex-col gap-4 overflow-y-auto p-6"
      >
        <SheetHeader className="p-0 pr-8">
          <SheetTitle>{t("manage.title")}</SheetTitle>
          <SheetDescription>{t("manage.description")}</SheetDescription>
        </SheetHeader>

        {isForbidden ? (
          <div
            data-testid="status-manage-forbidden"
            className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/40 p-4 text-sm text-muted-foreground"
          >
            <Shield className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{t("manage.globalAdminOnly")}</span>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                {t("manage.countLabel", { count: components.length })}
              </span>
              {!showForm ? (
                <Button
                  type="button"
                  size="sm"
                  data-testid="status-component-add-button"
                  onClick={openCreateForm}
                >
                  <Plus className="mr-1.5 size-3.5" aria-hidden />
                  {t("manage.addComponent")}
                </Button>
              ) : null}
            </div>

            {feedback ? (
              <p
                role="status"
                data-testid="status-manage-feedback"
                className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200"
              >
                {feedback}
              </p>
            ) : null}

            {showForm ? (
              <form
                data-testid="status-component-form"
                className="space-y-3 rounded-lg border border-border bg-muted/20 p-4"
                onSubmit={(e) => void handleSubmit(e)}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-foreground">
                    {editing ? t("manage.editTitle") : t("manage.createTitle")}
                  </h3>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setShowForm(false);
                      setEditing(null);
                      setFormError(null);
                    }}
                  >
                    {t("manage.cancel")}
                  </Button>
                </div>

                {!editing ? (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="status-comp-resource"
                      className="text-xs font-medium text-foreground"
                    >
                      {t("manage.fields.serviceCi")}
                    </label>
                    <select
                      id="status-comp-resource"
                      data-testid="status-component-resource-select"
                      value={resourceId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setResourceId(nextId);
                        if (!displayName.trim()) {
                          const found = serviceResources.find(
                            (svc) => String(svc.id) === nextId,
                          );
                          if (found) {
                            setDisplayName(found.displayName || found.name);
                          }
                        }
                      }}
                      disabled={submitting}
                      className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                    >
                      <option value="">{t("manage.fields.selectService")}</option>
                      {serviceResources.map((svc) => {
                        const alreadyAdded = registeredResourceIds.has(svc.id);
                        return (
                          <option key={svc.id} value={String(svc.id)}>
                            {svc.displayName || svc.name} ({svc.name})
                            {alreadyAdded
                              ? ` — ${t("manage.fields.alreadyRegistered")}`
                              : ""}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                ) : (
                  <div className="text-xs text-muted-foreground">
                    {t("manage.fields.boundService", {
                      name: editing.resourceName,
                      env: editing.environmentSlug,
                    })}
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="status-comp-display-name"
                      className="text-xs font-medium text-foreground"
                    >
                      {t("manage.fields.displayName")}
                    </label>
                    <Input
                      id="status-comp-display-name"
                      data-testid="status-component-display-name-input"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      maxLength={120}
                      placeholder={t("manage.fields.displayNamePlaceholder")}
                      disabled={submitting}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="status-comp-group"
                      className="text-xs font-medium text-foreground"
                    >
                      {t("manage.fields.componentGroup")}
                    </label>
                    <Input
                      id="status-comp-group"
                      data-testid="status-component-group-input"
                      value={componentGroup}
                      onChange={(e) => setComponentGroup(e.target.value)}
                      maxLength={80}
                      placeholder="Core Services"
                      disabled={submitting}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="status-comp-desc"
                    className="text-xs font-medium text-foreground"
                  >
                    {t("manage.fields.description")}
                  </label>
                  <Textarea
                    id="status-comp-desc"
                    data-testid="status-component-description-input"
                    rows={2}
                    maxLength={500}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={t("manage.fields.descriptionPlaceholder")}
                    disabled={submitting}
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="status-comp-order"
                      className="text-xs font-medium text-foreground"
                    >
                      {t("manage.fields.displayOrder")}
                    </label>
                    <Input
                      id="status-comp-order"
                      data-testid="status-component-order-input"
                      type="number"
                      min={-100000}
                      max={100000}
                      value={displayOrder}
                      onChange={(e) => setDisplayOrder(e.target.value)}
                      disabled={submitting}
                    />
                  </div>
                  <label className="mt-5 flex items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      data-testid="status-component-published-checkbox"
                      checked={isPublished}
                      onChange={(e) => setIsPublished(e.target.checked)}
                      disabled={submitting}
                    />
                    <span>{t("manage.fields.isPublished")}</span>
                  </label>
                </div>

                {formError ? (
                  <p
                    role="alert"
                    data-testid="status-component-form-error"
                    className="text-xs text-destructive"
                  >
                    {formError}
                  </p>
                ) : null}

                <div className="flex justify-end gap-2 pt-1">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={submitting}
                    data-testid="status-component-submit"
                  >
                    <StablePendingLabel
                      pending={submitting}
                      idle={
                        editing
                          ? t("manage.saveChanges")
                          : t("manage.createSubmit")
                      }
                      pendingLabel={t("manage.saving")}
                    />
                  </Button>
                </div>
              </form>
            ) : formError ? (
              <p role="alert" className="text-xs text-destructive">
                {formError}
              </p>
            ) : null}

            {componentsQuery.isPending ? (
              <div className="space-y-2.5">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : componentsQuery.isError ? (
              <p role="alert" className="text-sm text-destructive">
                {componentsQuery.error instanceof ApiError
                  ? controlledErrorCopy(tErrors, componentsQuery.error)
                  : tErrors("unexpected")}
              </p>
            ) : components.length === 0 ? (
              <EmptyState
                title={t("manage.emptyTitle")}
                description={t("manage.emptyDescription")}
              />
            ) : (
              <ul
                className="space-y-2.5"
                data-testid="status-manage-components-list"
              >
                {components.map((comp) => (
                  <li
                    key={comp.id}
                    data-testid={`status-manage-item-${comp.id}`}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-card p-3.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-foreground">
                          {comp.displayName}
                        </span>
                        <Badge variant="outline">{comp.componentGroup}</Badge>
                        <Badge
                          variant={comp.isPublished ? "secondary" : "outline"}
                        >
                          {comp.isPublished
                            ? t("manage.published")
                            : t("manage.hidden")}
                        </Badge>
                      </div>
                      <p className="font-mono text-xs text-muted-foreground">
                        {comp.resourceName} · {comp.environmentSlug} · #
                        {comp.displayOrder}
                      </p>
                      {comp.description ? (
                        <p className="text-xs text-muted-foreground">
                          {comp.description}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={
                          comp.isPublished
                            ? t("manage.unpublish")
                            : t("manage.publish")
                        }
                        data-testid={`status-manage-toggle-${comp.id}`}
                        disabled={togglingId === comp.id}
                        onClick={() => void handleTogglePublished(comp)}
                      >
                        {comp.isPublished ? (
                          <EyeOff className="size-3.5" aria-hidden />
                        ) : (
                          <Eye className="size-3.5" aria-hidden />
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t("manage.edit")}
                        data-testid={`status-manage-edit-${comp.id}`}
                        onClick={() => openEditForm(comp)}
                      >
                        <Pencil className="size-3.5" aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t("manage.delete")}
                        data-testid={`status-manage-delete-${comp.id}`}
                        onClick={() => setDeleteTarget(comp)}
                      >
                        <Trash2
                          className="size-3.5 text-destructive"
                          aria-hidden
                        />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <AlertDialog
          open={deleteTarget !== null}
          onOpenChange={(isOpen) => {
            if (!isOpen) setDeleteTarget(null);
          }}
        >
          <AlertDialogContent data-testid="status-component-delete-dialog">
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t("manage.deleteDialog.title")}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t("manage.deleteDialog.description", {
                  name: deleteTarget?.displayName ?? "",
                })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting}>
                {t("manage.cancel")}
              </AlertDialogCancel>
              <AlertDialogAction
                disabled={deleting}
                data-testid="status-component-delete-confirm"
                onClick={(e) => {
                  e.preventDefault();
                  void handleDeleteConfirm();
                }}
              >
                {deleting
                  ? t("manage.deleteDialog.deleting")
                  : t("manage.deleteDialog.confirm")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  );
}
