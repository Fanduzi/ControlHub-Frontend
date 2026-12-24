"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { FilePenLine, RefreshCw, Save, X } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { PostmortemDraftCompareBanner } from "@/components/ops/postmortem-draft-compare-banner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import {
  deletePostmortemDraft,
  getPostmortemDraft,
  promotePostmortemDraft,
  upsertPostmortemDraft,
} from "@/services/incidents";
import type {
  Incident,
  PostmortemDraft,
  PostmortemDraftPrefillPayload,
} from "@/types/incident";

export type IncidentPostmortemDraftExternalPrefill =
  PostmortemDraftPrefillPayload & {
    nonce: number;
  };

export type IncidentPostmortemDraftSectionProps = {
  incident: Incident;
  canMutate: boolean;
  externalPrefill?: IncidentPostmortemDraftExternalPrefill | null;
  onPromoted: (updatedIncident: Incident) => void | Promise<void>;
};

export function IncidentPostmortemDraftSection({
  incident,
  canMutate,
  externalPrefill = null,
  onPromoted,
}: IncidentPostmortemDraftSectionProps) {
  const t = useTranslations("incidents.postmortemDraft");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  const [draft, setDraft] = useState<PostmortemDraft | null>(null);
  const [checkedEmpty, setCheckedEmpty] = useState(false);
  const [checking, setChecking] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [summary, setSummary] = useState("");
  const [rootCause, setRootCause] = useState("");
  const [actionItems, setActionItems] = useState("");
  const [pendingEvidence, setPendingEvidence] = useState<
    Record<string, unknown> | undefined
  >(undefined);
  const [saving, setSaving] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const prevIncidentIdRef = useRef(incident.id);
  const lastPrefillNonceRef = useRef<number | null>(null);

  // Reset all private draft editor state when switching incidents to prevent cross-incident bleed.
  useEffect(() => {
    if (prevIncidentIdRef.current !== incident.id) {
      prevIncidentIdRef.current = incident.id;
      lastPrefillNonceRef.current = null;
      setDraft(null);
      setCheckedEmpty(false);
      setChecking(false);
      setEditorOpen(false);
      setSummary("");
      setRootCause("");
      setActionItems("");
      setPendingEvidence(undefined);
      setFeedback(null);
      setError(null);
    }
  }, [incident.id]);

  // Apply explicit operator-triggered forensics prefill (strictly human-reviewed private draft).
  useEffect(() => {
    if (!canMutate || !externalPrefill) return;
    if (externalPrefill.nonce === lastPrefillNonceRef.current) return;
    lastPrefillNonceRef.current = externalPrefill.nonce;
    setError(null);
    setCheckedEmpty(false);
    setSummary(externalPrefill.summary);
    setRootCause(externalPrefill.rootCause);
    setActionItems(externalPrefill.actionItems);
    setPendingEvidence(externalPrefill.evidence);
    setEditorOpen(true);
    setFeedback(t("feedback.prefilledFromForensics"));
  }, [canMutate, externalPrefill, t]);

  async function handleCheckDraft() {
    setChecking(true);
    setError(null);
    setFeedback(null);
    setCheckedEmpty(false);
    try {
      const loaded = await getPostmortemDraft(incident.id);
      setDraft(loaded);
      if (!loaded) {
        setCheckedEmpty(true);
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setChecking(false);
    }
  }

  function handleOpenEditor() {
    setError(null);
    setFeedback(null);
    setCheckedEmpty(false);
    setSummary(draft?.summary ?? incident.postmortemSummary ?? "");
    setRootCause(draft?.rootCause ?? incident.postmortemRootCause ?? "");
    setActionItems(draft?.actionItems ?? incident.postmortemActionItems ?? "");
    setPendingEvidence(undefined);
    setEditorOpen(true);
  }

  async function handleSaveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    setCheckedEmpty(false);

    if (
      !summary.trim() &&
      !rootCause.trim() &&
      !actionItems.trim()
    ) {
      setError(t("validation.contentRequired"));
      return;
    }

    setSaving(true);
    try {
      const saved = await upsertPostmortemDraft(incident.id, {
        summary,
        rootCause,
        actionItems,
        ...(pendingEvidence !== undefined ? { evidence: pendingEvidence } : {}),
      });
      setDraft(saved);
      setPendingEvidence(undefined);
      setEditorOpen(false);
      setFeedback(t("feedback.saved"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setSaving(false);
    }
  }

  async function handlePromote() {
    if (!canMutate) return;
    setPromoting(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await promotePostmortemDraft(incident.id);
      setDraft(res.draft);
      setEditorOpen(false);
      setFeedback(t("feedback.promoted"));
      await onPromoted(res.incident);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setPromoting(false);
    }
  }

  async function handleDiscard() {
    if (!canMutate) return;
    setDiscarding(true);
    setError(null);
    setFeedback(null);
    try {
      await deletePostmortemDraft(incident.id);
      setDraft(null);
      setCheckedEmpty(false);
      setEditorOpen(false);
      setFeedback(t("feedback.discarded"));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setDiscarding(false);
    }
  }

  return (
    <div
      data-testid="incident-postmortem-draft-section"
      className="space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3">
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs font-semibold text-foreground">
            {t("toolbarTitle")}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {t("toolbarDescription")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={checking || saving || promoting || discarding}
            data-testid="postmortem-draft-check-button"
            onClick={() => void handleCheckDraft()}
          >
            <RefreshCw className="mr-1.5 size-3" aria-hidden />
            <StablePendingLabel
              pending={checking}
              idle={t("checkButton")}
              pendingLabel={t("checking")}
            />
          </Button>

          {canMutate ? (
            <Button
              type="button"
              variant={editorOpen ? "secondary" : "outline"}
              size="xs"
              disabled={saving || promoting || discarding}
              data-testid="postmortem-draft-open-editor"
              onClick={() =>
                editorOpen ? setEditorOpen(false) : handleOpenEditor()
              }
            >
              {editorOpen ? (
                <>
                  <X className="mr-1.5 size-3" aria-hidden />
                  {t("closeEditorButton")}
                </>
              ) : (
                <>
                  <FilePenLine className="mr-1.5 size-3" aria-hidden />
                  {draft ? t("editDraftButton") : t("newDraftButton")}
                </>
              )}
            </Button>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <p
          role="status"
          data-testid="postmortem-draft-feedback"
          className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-foreground"
        >
          {feedback}
        </p>
      ) : null}

      {checkedEmpty ? (
        <p
          role="status"
          data-testid="postmortem-draft-empty-notice"
          className="rounded-md border border-dashed border-border bg-muted/25 px-3 py-2 text-xs text-muted-foreground"
        >
          {t("emptyNotice")}
        </p>
      ) : null}

      {error ? (
        <p
          role="alert"
          data-testid="postmortem-draft-error"
          className="rounded-md border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          {error}
        </p>
      ) : null}

      {draft && draft.status === "promoted" ? (
        <p
          role="status"
          data-testid="postmortem-draft-promoted-status"
          className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300"
        >
          {draft.promotedAt
            ? t("promotedAtStatus", {
                time: formatDateTime(draft.promotedAt, locale),
              })
            : t("promotedStatus")}
        </p>
      ) : null}

      {draft && draft.status === "draft" ? (
        <PostmortemDraftCompareBanner
          draft={{
            summary: draft.summary,
            rootCause: draft.rootCause,
            actionItems: draft.actionItems,
            updatedAt: draft.updatedAt,
            viaMachinePrincipal: draft.actorMachinePrincipalId !== null,
            machinePrincipalLabel:
              draft.actorMachinePrincipalId !== null
                ? `#${draft.actorMachinePrincipalId}`
                : null,
          }}
          sharedPostmortem={{
            summary: incident.postmortemSummary,
            rootCause: incident.postmortemRootCause,
            actionItems: incident.postmortemActionItems,
          }}
          canPromote={canMutate}
          promoting={promoting}
          discarding={discarding}
          onPromote={canMutate ? handlePromote : undefined}
          onDiscard={canMutate ? handleDiscard : undefined}
        />
      ) : null}

      {editorOpen && canMutate ? (
        <form
          data-testid="postmortem-draft-editor-form"
          className="space-y-3 rounded-xl border border-border bg-card p-4"
          onSubmit={(e) => void handleSaveDraft(e)}
        >
          <div className="space-y-1.5">
            <label
              htmlFor="postmortem-draft-summary"
              className="text-xs font-medium text-foreground"
            >
              {t("fields.summaryLabel")}
            </label>
            <Textarea
              id="postmortem-draft-summary"
              data-testid="postmortem-draft-summary-input"
              rows={3}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder={t("fields.summaryPlaceholder")}
              disabled={saving}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="postmortem-draft-root-cause"
              className="text-xs font-medium text-foreground"
            >
              {t("fields.rootCauseLabel")}
            </label>
            <Textarea
              id="postmortem-draft-root-cause"
              data-testid="postmortem-draft-root-cause-input"
              rows={2}
              value={rootCause}
              onChange={(e) => setRootCause(e.target.value)}
              placeholder={t("fields.rootCausePlaceholder")}
              disabled={saving}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="postmortem-draft-action-items"
              className="text-xs font-medium text-foreground"
            >
              {t("fields.actionItemsLabel")}
            </label>
            <Textarea
              id="postmortem-draft-action-items"
              data-testid="postmortem-draft-action-items-input"
              rows={2}
              value={actionItems}
              onChange={(e) => setActionItems(e.target.value)}
              placeholder={t("fields.actionItemsPlaceholder")}
              disabled={saving}
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => setEditorOpen(false)}
            >
              {t("cancelButton")}
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={saving}
              data-testid="postmortem-draft-save-button"
            >
              <Save className="mr-1.5 size-3.5" aria-hidden />
              <StablePendingLabel
                pending={saving}
                idle={t("saveDraftButton")}
                pendingLabel={t("savingDraft")}
              />
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
