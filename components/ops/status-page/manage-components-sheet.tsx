"use client";

import { type FormEvent, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Pencil, Plus, Shield, Trash2 } from "lucide-react";
import { useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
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
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import { listResources } from "@/services/resources";
import {
  createStatusPageComponent,
  deleteStatusPageComponent,
  listStatusPageComponents,
  updateStatusPageComponent,
} from "@/services/status-page";
import type { Resource } from "@/types/resource";
import type {
  StatusPageComponent,
  StatusPageComponentPatchRequest,
} from "@/types/status-page";
import {
  StatusComponentForm,
  type StatusComponentFormValues,
} from "./status-component-form";
import { hasHtmlAngleBrackets } from "./status-helpers";

const INITIAL_COMPONENT_FORM: StatusComponentFormValues = {
  resourceId: "",
  displayName: "",
  componentGroup: "Core Services",
  description: "",
  displayOrder: "0",
  isPublished: false,
};

const MAX_SERVICE_PAGES = 10;

async function fetchAllServiceResources(): Promise<Resource[]> {
  const first = await listResources({
    resourceType: "service",
    page: 1,
    pageSize: 100,
  });
  const all = [...first.items];
  const totalPages = Math.min(first.pageInfo.totalPages, MAX_SERVICE_PAGES);
  for (let page = 2; page <= totalPages; page += 1) {
    const next = await listResources({
      resourceType: "service",
      page,
      pageSize: 100,
    });
    all.push(...next.items);
  }
  return all;
}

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
  const [formValues, setFormValues] = useState<StatusComponentFormValues>(
    INITIAL_COMPONENT_FORM,
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] =
    useState<StatusPageComponent | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);

  // Reset form, errors, and feedback whenever the drawer closes (P1-4)
  useEffect(() => {
    if (!open) {
      setShowForm(false);
      setEditing(null);
      setFormValues(INITIAL_COMPONENT_FORM);
      setFormError(null);
      setFeedback(null);
      setDeleteTarget(null);
    }
  }, [open]);

  const componentsQuery = useQuery({
    queryKey: ["admin-status-page-components"],
    enabled: open,
    queryFn: ({ signal }) => listStatusPageComponents({ signal }),
    retry: false,
  });

  const isForbidden =
    componentsQuery.isError &&
    componentsQuery.error instanceof ApiError &&
    componentsQuery.error.status === 403;

  const canManage = componentsQuery.isSuccess;

  const servicesQuery = useQuery({
    queryKey: ["status-page-service-resources"],
    enabled: open && canManage,
    queryFn: () => fetchAllServiceResources(),
    retry: false,
  });

  const components = componentsQuery.data?.items ?? [];
  const serviceResources = servicesQuery.data ?? [];
  const registeredResourceIds = new Set(components.map((c) => c.resourceId));

  function openCreateForm() {
    if (!canManage) return;
    setEditing(null);
    setFormValues(INITIAL_COMPONENT_FORM);
    setFormError(null);
    setFeedback(null);
    setShowForm(true);
  }

  function openEditForm(component: StatusPageComponent) {
    if (!canManage) return;
    setEditing(component);
    setFormValues({
      resourceId: String(component.resourceId),
      displayName: component.displayName,
      componentGroup: component.componentGroup,
      description: component.description ?? "",
      displayOrder: String(component.displayOrder),
      isPublished: component.isPublished,
    });
    setFormError(null);
    setFeedback(null);
    setShowForm(true);
  }

  async function invalidateStatusQueries() {
    void queryClient.resetQueries({ queryKey: ["status-overview"] });
    await queryClient.invalidateQueries({
      queryKey: ["admin-status-page-components"],
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage) return;
    setFormError(null);
    setFeedback(null);

    const trimmedName = formValues.displayName.trim();
    const trimmedGroup = formValues.componentGroup.trim() || "Core Services";
    const trimmedDesc = formValues.description.trim();
    const orderNum = Number(formValues.displayOrder.trim() || "0");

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
      const parsedResourceId = Number(formValues.resourceId);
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
          isPublished: formValues.isPublished,
        });
        setShowForm(false);
        setFormValues(INITIAL_COMPONENT_FORM);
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

    // PATCH ONLY fields that actually changed so an unrelated edit can never
    // accidentally overwrite isPublished (P1-4).
    const patch: StatusPageComponentPatchRequest = {};
    if (trimmedName !== editing.displayName) patch.displayName = trimmedName;
    if (trimmedGroup !== editing.componentGroup) {
      patch.componentGroup = trimmedGroup;
    }
    if (trimmedDesc !== (editing.description ?? "")) {
      patch.description = trimmedDesc;
    }
    if (orderNum !== editing.displayOrder) patch.displayOrder = orderNum;
    if (formValues.isPublished !== editing.isPublished) {
      patch.isPublished = formValues.isPublished;
    }

    if (Object.keys(patch).length === 0) {
      setShowForm(false);
      setEditing(null);
      return;
    }

    setSubmitting(true);
    try {
      await updateStatusPageComponent(editing.id, patch);
      setShowForm(false);
      setEditing(null);
      setFormValues(INITIAL_COMPONENT_FORM);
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
    if (!canManage || showForm) return;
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
    if (!deleteTarget || !canManage) return;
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

  const servicesErrorMessage = servicesQuery.isError
    ? servicesQuery.error instanceof ApiError
      ? controlledErrorCopy(tErrors, servicesQuery.error)
      : tErrors("unexpected")
    : null;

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
            {canManage ? (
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
            ) : null}

            {feedback ? (
              <p
                role="status"
                data-testid="status-manage-feedback"
                className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200"
              >
                {feedback}
              </p>
            ) : null}

            {canManage && showForm ? (
              <StatusComponentForm
                editing={editing}
                values={formValues}
                onChange={(patch) =>
                  setFormValues((prev) => ({ ...prev, ...patch }))
                }
                serviceResources={serviceResources}
                registeredResourceIds={registeredResourceIds}
                servicesLoading={servicesQuery.isPending}
                servicesError={servicesErrorMessage}
                onRetryServices={() => void servicesQuery.refetch()}
                formError={formError}
                submitting={submitting}
                onCancel={() => {
                  setShowForm(false);
                  setEditing(null);
                  setFormError(null);
                }}
                onSubmit={(e) => void handleSubmit(e)}
              />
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
                        disabled={showForm || togglingId === comp.id}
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
                        disabled={showForm}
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
                        disabled={showForm}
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
