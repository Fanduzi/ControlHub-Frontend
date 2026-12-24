"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { AlertTriangle, FilePenLine, RefreshCw, Save, X } from "lucide-react";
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
  onWritePendingChange?: (pending: boolean) => void;
  onPromoted: (updatedIncident: Incident) => void | Promise<void>;
};

type DraftEditorFields = {
  summary: string;
  rootCause: string;
  actionItems: string;
};

function extractPreservableEvidence(value: unknown): unknown {
  if (value !== null && typeof value === "object") {
    return value;
  }
  return undefined;
}

export function IncidentPostmortemDraftSection({
  incident,
  canMutate,
  externalPrefill = null,
  onWritePendingChange,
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
  const [editorBaseline, setEditorBaseline] = useState<DraftEditorFields>({
    summary: "",
    rootCause: "",
    actionItems: "",
  });
  const [pendingEvidence, setPendingEvidence] = useState<unknown>(undefined);
  const [pendingPrefillConflict, setPendingPrefillConflict] =
    useState<IncidentPostmortemDraftExternalPrefill | null>(null);
  const [saving, setSaving] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const prevIncidentIdRef = useRef(incident.id);
  const lastPrefillNonceRef = useRef<number | null>(null);
  const editorSessionEpochRef = useRef(0);
  const draftReadEpochRef = useRef(0);
  const checkAbortRef = useRef<AbortController | null>(null);
  const isWritePendingRef = useRef(false);
  const editorStateRef = useRef({
    editorOpen,
    summary,
    rootCause,
    actionItems,
    editorBaseline,
  });
  editorStateRef.current = {
    editorOpen,
    summary,
    rootCause,
    actionItems,
    editorBaseline,
  };

  const isWritePending = saving || promoting || discarding;

  useEffect(() => {
    onWritePendingChange?.(isWritePending);
  }, [isWritePending, onWritePendingChange]);

  useEffect(() => {
    return () => {
      draftReadEpochRef.current += 1;
      checkAbortRef.current?.abort();
      checkAbortRef.current = null;
    };
  }, []);

  function invalidatePendingDraftCheck() {
    draftReadEpochRef.current += 1;
    if (checkAbortRef.current) {
      checkAbortRef.current.abort();
      checkAbortRef.current = null;
    }
    setChecking(false);
  }

  // Reset all private draft editor state when switching incidents to prevent cross-incident bleed.
  useEffect(() => {
    if (prevIncidentIdRef.current !== incident.id) {
      prevIncidentIdRef.current = incident.id;
      lastPrefillNonceRef.current = null;
      editorSessionEpochRef.current += 1;
      draftReadEpochRef.current += 1;
      checkAbortRef.current?.abort();
      checkAbortRef.current = null;
      isWritePendingRef.current = false;
      setDraft(null);
      setCheckedEmpty(false);
      setChecking(false);
      setEditorOpen(false);
      setSummary("");
      setRootCause("");
      setActionItems("");
      setEditorBaseline({ summary: "", rootCause: "", actionItems: "" });
      setPendingEvidence(undefined);
      setPendingPrefillConflict(null);
      setSaving(false);
      setPromoting(false);
      setDiscarding(false);
      setFeedback(null);
      setError(null);
    }
  }, [incident.id]);

  // Apply explicit operator-triggered forensics prefill (strictly human-reviewed private draft).
  useEffect(() => {
    if (!canMutate || !externalPrefill) return;
    if (externalPrefill.nonce === lastPrefillNonceRef.current) return;
    lastPrefillNonceRef.current = externalPrefill.nonce;

    // Never replace or open editor mid-write.
    if (isWritePendingRef.current) {
      setFeedback(t("feedback.prefillBlockedWhileSaving"));
      return;
    }

    const cur = editorStateRef.current;
    const hasDirtyEdits =
      cur.editorOpen &&
      (cur.summary !== cur.editorBaseline.summary ||
        cur.rootCause !== cur.editorBaseline.rootCause ||
        cur.actionItems !== cur.editorBaseline.actionItems);

    if (hasDirtyEdits) {
      setError(null);
      setPendingPrefillConflict(externalPrefill);
      return;
    }

    editorSessionEpochRef.current += 1;
    setError(null);
    setCheckedEmpty(false);
    setPendingPrefillConflict(null);
    setSummary(externalPrefill.summary);
    setRootCause(externalPrefill.rootCause);
    setActionItems(externalPrefill.actionItems);
    setEditorBaseline({
      summary: externalPrefill.summary,
      rootCause: externalPrefill.rootCause,
      actionItems: externalPrefill.actionItems,
    });
    setPendingEvidence(extractPreservableEvidence(externalPrefill.evidence));
    setEditorOpen(true);
    setFeedback(t("feedback.prefilledFromForensics"));
  }, [canMutate, externalPrefill, t]);

  function handleConfirmReplacePrefill() {
    if (!pendingPrefillConflict || isWritePendingRef.current || isWritePending) {
      return;
    }
    const prefill = pendingPrefillConflict;
    editorSessionEpochRef.current += 1;
    setError(null);
    setCheckedEmpty(false);
    setPendingPrefillConflict(null);
    setSummary(prefill.summary);
    setRootCause(prefill.rootCause);
    setActionItems(prefill.actionItems);
    setEditorBaseline({
      summary: prefill.summary,
      rootCause: prefill.rootCause,
      actionItems: prefill.actionItems,
    });
    setPendingEvidence(extractPreservableEvidence(prefill.evidence));
    setEditorOpen(true);
    setFeedback(t("feedback.prefilledFromForensics"));
  }

  function handleKeepEdits() {
    setPendingPrefillConflict(null);
  }

  async function handleCheckDraft() {
    checkAbortRef.current?.abort();
    const controller = new AbortController();
    checkAbortRef.current = controller;
    draftReadEpochRef.current += 1;
    const reqEpoch = draftReadEpochRef.current;
    const reqIncidentId = incident.id;
    setChecking(true);
    setError(null);
    setFeedback(null);
    setCheckedEmpty(false);
    try {
      const loaded = await getPostmortemDraft(reqIncidentId, {
        signal: controller.signal,
      });
      if (
        prevIncidentIdRef.current !== reqIncidentId ||
        draftReadEpochRef.current !== reqEpoch ||
        controller.signal.aborted
      ) {
        return;
      }
      setDraft(loaded);
      if (!loaded) {
        setCheckedEmpty(true);
      }
    } catch (err) {
      if (
        prevIncidentIdRef.current !== reqIncidentId ||
        draftReadEpochRef.current !== reqEpoch ||
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError")
      ) {
        return;
      }
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (
        prevIncidentIdRef.current === reqIncidentId &&
        draftReadEpochRef.current === reqEpoch
      ) {
        if (checkAbortRef.current === controller) {
          checkAbortRef.current = null;
        }
        setChecking(false);
      }
    }
  }

  function handleOpenEditor() {
    editorSessionEpochRef.current += 1;
    const initialSummary = draft?.summary ?? incident.postmortemSummary ?? "";
    const initialRootCause =
      draft?.rootCause ?? incident.postmortemRootCause ?? "";
    const initialActionItems =
      draft?.actionItems ?? incident.postmortemActionItems ?? "";
    setError(null);
    setFeedback(null);
    setCheckedEmpty(false);
    setPendingPrefillConflict(null);
    setSummary(initialSummary);
    setRootCause(initialRootCause);
    setActionItems(initialActionItems);
    setEditorBaseline({
      summary: initialSummary,
      rootCause: initialRootCause,
      actionItems: initialActionItems,
    });
    // Preserve loaded draft structured evidence (object or array) across ordinary edits.
    setPendingEvidence(extractPreservableEvidence(draft?.evidence));
    setEditorOpen(true);
  }

  function handleCloseEditor() {
    editorSessionEpochRef.current += 1;
    setPendingPrefillConflict(null);
    setEditorOpen(false);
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

    const reqIncidentId = incident.id;
    const saveEpoch = editorSessionEpochRef.current;
    const evidencePayload = extractPreservableEvidence(pendingEvidence);

    invalidatePendingDraftCheck();
    isWritePendingRef.current = true;
    setSaving(true);
    try {
      const saved = await upsertPostmortemDraft(reqIncidentId, {
        summary,
        rootCause,
        actionItems,
        ...(evidencePayload !== undefined ? { evidence: evidencePayload } : {}),
      });
      if (prevIncidentIdRef.current !== reqIncidentId) return;
      setDraft(saved);
      // Only close the editor if no newer open/prefill session superseded this save.
      if (editorSessionEpochRef.current === saveEpoch) {
        setPendingEvidence(extractPreservableEvidence(saved.evidence));
        setPendingPrefillConflict(null);
        setEditorOpen(false);
        setFeedback(t("feedback.saved"));
      }
    } catch (err) {
      if (prevIncidentIdRef.current !== reqIncidentId) return;
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (prevIncidentIdRef.current === reqIncidentId) {
        isWritePendingRef.current = false;
        setSaving(false);
      }
    }
  }

  async function handlePromote() {
    if (!canMutate) return;
    const reqIncidentId = incident.id;
    const opEpoch = editorSessionEpochRef.current;
    invalidatePendingDraftCheck();
    isWritePendingRef.current = true;
    setPromoting(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await promotePostmortemDraft(reqIncidentId);
      if (prevIncidentIdRef.current !== reqIncidentId) return;
      setDraft(res.draft);
      if (editorSessionEpochRef.current === opEpoch) {
        setPendingPrefillConflict(null);
        setEditorOpen(false);
      }
      setFeedback(t("feedback.promoted"));
      await onPromoted(res.incident);
    } catch (err) {
      if (prevIncidentIdRef.current !== reqIncidentId) return;
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (prevIncidentIdRef.current === reqIncidentId) {
        isWritePendingRef.current = false;
        setPromoting(false);
      }
    }
  }

  async function handleDiscard() {
    if (!canMutate) return;
    const reqIncidentId = incident.id;
    const opEpoch = editorSessionEpochRef.current;
    invalidatePendingDraftCheck();
    isWritePendingRef.current = true;
    setDiscarding(true);
    setError(null);
    setFeedback(null);
    try {
      await deletePostmortemDraft(reqIncidentId);
      if (prevIncidentIdRef.current !== reqIncidentId) return;
      setDraft(null);
      setCheckedEmpty(false);
      if (editorSessionEpochRef.current === opEpoch) {
        setPendingEvidence(undefined);
        setPendingPrefillConflict(null);
        setEditorOpen(false);
      }
      setFeedback(t("feedback.discarded"));
    } catch (err) {
      if (prevIncidentIdRef.current !== reqIncidentId) return;
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (prevIncidentIdRef.current === reqIncidentId) {
        isWritePendingRef.current = false;
        setDiscarding(false);
      }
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
                editorOpen ? handleCloseEditor() : handleOpenEditor()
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

      {pendingPrefillConflict && canMutate ? (
        <div
          role="alert"
          data-testid="postmortem-draft-prefill-conflict"
          className="space-y-2 rounded-lg border border-amber-500/45 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-950 dark:text-amber-200"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div className="space-y-0.5">
              <p className="font-semibold">{t("conflict.title")}</p>
              <p>{t("conflict.description")}</p>
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={isWritePending}
              data-testid="postmortem-draft-keep-edits"
              onClick={handleKeepEdits}
            >
              {t("conflict.keepButton")}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="default"
              disabled={isWritePending}
              data-testid="postmortem-draft-replace-confirm"
              onClick={handleConfirmReplacePrefill}
            >
              {t("conflict.replaceButton")}
            </Button>
          </div>
        </div>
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
              onClick={handleCloseEditor}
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
