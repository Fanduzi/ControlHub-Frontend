"use client";

import { type FormEvent, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Megaphone, Pencil, Plus, Shield } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import {
  hasHtmlAngleBrackets,
  impactLevelBadgeClass,
  statusPhaseBadgeClass,
} from "@/components/ops/status-page/status-helpers";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Badge } from "@/components/ui/badge";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import {
  createIncidentStatusUpdate,
  listIncidentStatusUpdates,
  updateIncidentStatusUpdate,
} from "@/services/status-page";
import {
  STATUS_UPDATE_IMPACTS,
  STATUS_UPDATE_PHASES,
  type IncidentStatusUpdate,
  type IncidentStatusUpdatePatchRequest,
  type StatusUpdateImpactLevel,
  type StatusUpdatePhase,
} from "@/types/status-page";

export type IncidentStatusUpdatesPanelProps = {
  incidentId: number;
  incidentResourceId?: number | null;
  canMutate: boolean;
  isAdmin?: boolean;
  onChanged?: () => void;
};

export function IncidentStatusUpdatesPanel({
  incidentId,
  incidentResourceId,
  canMutate,
  isAdmin,
  onChanged,
}: IncidentStatusUpdatesPanelProps) {
  const t = useTranslations("incidentStatusUpdates");
  const tStatus = useTranslations("statusPage");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const queryClient = useQueryClient();
  const session = useOperatorSession();

  const resolvedRole = session.provided
    ? session.loading
      ? null
      : (session.identity?.role ?? null)
    : null;
  const identityResolved = !session.provided || !session.loading;
  const effectiveCanMutate = session.provided
    ? canMutate &&
      !session.loading &&
      (resolvedRole === "admin" || resolvedRole === "editor")
    : canMutate;
  const effectiveIsAdmin = session.provided
    ? !session.loading &&
      resolvedRole === "admin" &&
      (isAdmin ?? true)
    : Boolean(isAdmin);

  const isWorkspaceWide = incidentResourceId === null;
  const canPublish = effectiveCanMutate && (!isWorkspaceWide || effectiveIsAdmin);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<IncidentStatusUpdate | null>(null);
  const [statusPhase, setStatusPhase] =
    useState<StatusUpdatePhase>("investigating");
  const [impactLevel, setImpactLevel] =
    useState<StatusUpdateImpactLevel>("minor");
  const [headline, setHeadline] = useState("");
  const [message, setMessage] = useState("");
  const [isPublished, setIsPublished] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);

  // Close & reset form immediately if target incident changes or write permissions revoke
  useEffect(() => {
    setDialogOpen(false);
    setEditing(null);
    setHeadline("");
    setMessage("");
    setFormError(null);
    setFeedback(null);
  }, [incidentId]);

  useEffect(() => {
    if (!effectiveCanMutate) {
      setDialogOpen(false);
      setEditing(null);
      setFormError(null);
    }
  }, [effectiveCanMutate]);

  const query = useQuery({
    queryKey: ["incident-status-updates", incidentId],
    queryFn: ({ signal }) => listIncidentStatusUpdates(incidentId, { signal }),
    retry: false,
  });

  const updates = query.data?.items ?? [];

  function canEditRow(update: IncidentStatusUpdate): boolean {
    if (!effectiveCanMutate) return false;
    if (isWorkspaceWide && update.isPublished && !effectiveIsAdmin) {
      return false;
    }
    return true;
  }

  function canToggleRow(update: IncidentStatusUpdate): boolean {
    if (!effectiveCanMutate) return false;
    if (isWorkspaceWide && !effectiveIsAdmin) {
      // Backend requires unrestricted global admin to publish or retract workspace-wide updates
      return false;
    }
    return Boolean(update);
  }

  function openCreateDialog() {
    if (!effectiveCanMutate) return;
    setEditing(null);
    setStatusPhase("investigating");
    setImpactLevel("minor");
    setHeadline("");
    setMessage("");
    setIsPublished(canPublish);
    setFormError(null);
    setFeedback(null);
    setDialogOpen(true);
  }

  function openEditDialog(update: IncidentStatusUpdate) {
    if (!canEditRow(update) || togglingId !== null || submitting) return;
    setEditing(update);
    setStatusPhase(update.statusPhase);
    setImpactLevel(update.impactLevel);
    setHeadline(update.headline);
    setMessage(update.message);
    setIsPublished(canPublish ? update.isPublished : false);
    setFormError(null);
    setFeedback(null);
    setDialogOpen(true);
  }

  async function invalidateAll() {
    // Reset /status/overview so both inactive caches and any already-mounted
    // /status view immediately clear retracted text and refetch fresh data.
    void queryClient.resetQueries({ queryKey: ["status-overview"] });
    await queryClient.invalidateQueries({
      queryKey: ["incident-status-updates", incidentId],
    });
    onChanged?.();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!effectiveCanMutate) return;
    setFormError(null);

    const effectivePublish = canPublish ? isPublished : false;
    if (editing && !canEditRow(editing)) {
      setFormError(t("workspaceWideAdminOnly"));
      return;
    }

    const trimmedHeadline = headline.trim();
    const trimmedMessage = message.trim();

    if (!trimmedHeadline || trimmedHeadline.length > 160) {
      setFormError(t("validation.headline"));
      return;
    }
    if (!trimmedMessage || trimmedMessage.length > 2000) {
      setFormError(t("validation.message"));
      return;
    }
    if (
      hasHtmlAngleBrackets(trimmedHeadline) ||
      hasHtmlAngleBrackets(trimmedMessage)
    ) {
      setFormError(t("validation.plainTextOnly"));
      return;
    }

    if (editing) {
      // Send only changed fields so text-only edits can never overwrite
      // visibility (e.g., accidentally republishing a retracted draft).
      const patch: IncidentStatusUpdatePatchRequest = {};
      if (statusPhase !== editing.statusPhase) patch.statusPhase = statusPhase;
      if (impactLevel !== editing.impactLevel) patch.impactLevel = impactLevel;
      if (trimmedHeadline !== editing.headline) patch.headline = trimmedHeadline;
      if (trimmedMessage !== editing.message) patch.message = trimmedMessage;
      if (canPublish && effectivePublish !== editing.isPublished) {
        patch.isPublished = effectivePublish;
      }

      if (Object.keys(patch).length === 0) {
        setDialogOpen(false);
        return;
      }

      setSubmitting(true);
      try {
        await updateIncidentStatusUpdate(incidentId, editing.id, patch);
        setFeedback(t("feedback.updated"));
        setDialogOpen(false);
        await invalidateAll();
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
      await createIncidentStatusUpdate(incidentId, {
        statusPhase,
        impactLevel,
        headline: trimmedHeadline,
        message: trimmedMessage,
        isPublished: effectivePublish,
      });
      setFeedback(
        effectivePublish ? t("feedback.published") : t("feedback.draftSaved"),
      );
      setDialogOpen(false);
      await invalidateAll();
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

  async function handleTogglePublish(update: IncidentStatusUpdate) {
    if (!canToggleRow(update)) return;
    setFeedback(null);
    setTogglingId(update.id);
    try {
      await updateIncidentStatusUpdate(incidentId, update.id, {
        isPublished: !update.isPublished,
      });
      setFeedback(
        update.isPublished
          ? t("feedback.retracted")
          : t("feedback.republished"),
      );
      await invalidateAll();
    } catch (err) {
      setFeedback(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <DetailPanel title={t("title")} description={t("description")}>
      <div className="space-y-3" data-testid="incident-status-updates-panel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Megaphone className="size-3.5 shrink-0" aria-hidden />
            <span>{t("curatedBoundaryHint")}</span>
          </p>
          {effectiveCanMutate ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="incident-status-update-create-button"
              onClick={openCreateDialog}
            >
              <Plus className="mr-1.5 size-3.5" aria-hidden />
              {canPublish ? t("actions.create") : t("actions.createDraft")}
            </Button>
          ) : identityResolved ? (
            <span
              data-testid="incident-status-updates-viewer-hint"
              className="inline-flex items-center gap-1 text-xs text-muted-foreground"
            >
              <Shield className="size-3.5" aria-hidden />
              {t("viewerReadOnly")}
            </span>
          ) : null}
        </div>

        {effectiveCanMutate && isWorkspaceWide && !effectiveIsAdmin ? (
          <p
            data-testid="incident-status-updates-workspace-draft-notice"
            className="flex items-center gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
          >
            <Shield className="size-3.5 shrink-0" aria-hidden />
            <span>{t("workspaceWideAdminOnly")}</span>
          </p>
        ) : null}

        {feedback ? (
          <p
            role="status"
            data-testid="incident-status-updates-feedback"
            className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-foreground"
          >
            {feedback}
          </p>
        ) : null}

        {query.isPending ? (
          <Skeleton className="h-20 w-full" />
        ) : query.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {query.error instanceof ApiError
              ? controlledErrorCopy(tErrors, query.error)
              : tErrors("unexpected")}
          </p>
        ) : updates.length === 0 ? (
          <p
            data-testid="incident-status-updates-empty"
            className="text-sm text-muted-foreground"
          >
            {t("empty")}
          </p>
        ) : (
          <ul className="space-y-3" data-testid="incident-status-updates-list">
            {updates.map((upd) => {
              const rowCanEdit = canEditRow(upd);
              const rowCanToggle = canToggleRow(upd);
              return (
                <li
                  key={upd.id}
                  data-testid={`incident-status-update-row-${upd.id}`}
                  className="space-y-2 rounded-lg border border-border bg-background p-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className={statusPhaseBadgeClass(upd.statusPhase)}
                        >
                          {tStatus(`phases.${upd.statusPhase}`)}
                        </Badge>
                        <Badge
                          variant="outline"
                          className={impactLevelBadgeClass(upd.impactLevel)}
                        >
                          {tStatus(`impacts.${upd.impactLevel}`)}
                        </Badge>
                        <Badge
                          variant={upd.isPublished ? "secondary" : "outline"}
                          data-testid={`incident-status-update-pub-badge-${upd.id}`}
                        >
                          {upd.isPublished
                            ? t("published")
                            : t("draftRetracted")}
                        </Badge>
                      </div>
                      <p className="font-medium text-foreground">
                        {upd.headline}
                      </p>
                    </div>

                    {rowCanEdit || rowCanToggle ? (
                      <div className="flex items-center gap-1">
                        {rowCanToggle ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid={`incident-status-update-toggle-${upd.id}`}
                            disabled={togglingId !== null || submitting}
                            onClick={() => void handleTogglePublish(upd)}
                          >
                            {upd.isPublished ? (
                              <>
                                <EyeOff className="mr-1 size-3.5" aria-hidden />
                                {t("actions.retract")}
                              </>
                            ) : (
                              <>
                                <Eye className="mr-1 size-3.5" aria-hidden />
                                {t("actions.publish")}
                              </>
                            )}
                          </Button>
                        ) : null}
                        {rowCanEdit ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={t("actions.edit")}
                            data-testid={`incident-status-update-edit-${upd.id}`}
                            disabled={togglingId !== null || submitting}
                            onClick={() => openEditDialog(upd)}
                          >
                            <Pencil className="size-3.5" aria-hidden />
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                    {upd.message}
                  </p>

                  <p className="text-xs text-muted-foreground">
                    {[
                      upd.authorDisplayName,
                      formatDateTime(upd.createdAt, locale),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {effectiveCanMutate ? (
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent
            data-testid="incident-status-update-dialog"
            className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
          >
            <DialogHeader>
              <DialogTitle>
                {editing ? t("dialog.editTitle") : t("dialog.createTitle")}
              </DialogTitle>
              <DialogDescription>{t("dialog.description")}</DialogDescription>
            </DialogHeader>

            <form className="space-y-3" onSubmit={(e) => void handleSubmit(e)}>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="status-update-phase"
                    className="text-sm font-medium text-foreground"
                  >
                    {t("fields.statusPhase")}
                  </label>
                  <select
                    id="status-update-phase"
                    data-testid="status-update-phase-select"
                    value={statusPhase}
                    onChange={(e) =>
                      setStatusPhase(e.target.value as StatusUpdatePhase)
                    }
                    disabled={submitting}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                  >
                    {STATUS_UPDATE_PHASES.map((phase) => (
                      <option key={phase} value={phase}>
                        {tStatus(`phases.${phase}`)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="status-update-impact"
                    className="text-sm font-medium text-foreground"
                  >
                    {t("fields.impactLevel")}
                  </label>
                  <select
                    id="status-update-impact"
                    data-testid="status-update-impact-select"
                    value={impactLevel}
                    onChange={(e) =>
                      setImpactLevel(e.target.value as StatusUpdateImpactLevel)
                    }
                    disabled={submitting}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                  >
                    {STATUS_UPDATE_IMPACTS.map((impact) => (
                      <option key={impact} value={impact}>
                        {tStatus(`impacts.${impact}`)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="status-update-headline"
                  className="text-sm font-medium text-foreground"
                >
                  {t("fields.headline")}
                </label>
                <Input
                  id="status-update-headline"
                  data-testid="status-update-headline-input"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  maxLength={160}
                  placeholder={t("fields.headlinePlaceholder")}
                  disabled={submitting}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="status-update-message"
                  className="text-sm font-medium text-foreground"
                >
                  {t("fields.message")}
                </label>
                <Textarea
                  id="status-update-message"
                  data-testid="status-update-message-input"
                  rows={4}
                  maxLength={2000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={t("fields.messagePlaceholder")}
                  disabled={submitting}
                />
                <p className="text-xs text-muted-foreground">
                  {t("fields.plainTextHint")}
                </p>
              </div>

              <div className="space-y-1">
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    data-testid="status-update-published-checkbox"
                    checked={canPublish ? isPublished : false}
                    onChange={(e) => setIsPublished(e.target.checked)}
                    disabled={submitting || !canPublish}
                  />
                  <span>{t("fields.isPublishedLabel")}</span>
                </label>
                {!canPublish ? (
                  <p className="text-xs text-muted-foreground">
                    {t("workspaceWideAdminOnly")}
                  </p>
                ) : null}
              </div>

              {formError ? (
                <p
                  role="alert"
                  data-testid="status-update-form-error"
                  className="text-sm text-destructive"
                >
                  {formError}
                </p>
              ) : null}

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDialogOpen(false)}
                  disabled={submitting}
                >
                  {t("dialog.cancel")}
                </Button>
                <Button
                  type="submit"
                  disabled={submitting}
                  data-testid="status-update-submit"
                >
                  <StablePendingLabel
                    pending={submitting}
                    idle={editing ? t("dialog.save") : t("dialog.submit")}
                    pendingLabel={t("dialog.saving")}
                  />
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}
    </DetailPanel>
  );
}
