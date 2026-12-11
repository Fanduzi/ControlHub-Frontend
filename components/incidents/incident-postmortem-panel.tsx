"use client";

import { type FormEvent, useState } from "react";
import { FileText, Save } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import { updateIncidentPostmortem } from "@/services/incidents";
import type { Incident } from "@/types/incident";

export type IncidentPostmortemPanelProps = {
  incident: Incident;
  canMutate: boolean;
  onSaved: () => void;
};

export function IncidentPostmortemPanel({
  incident,
  canMutate,
  onSaved,
}: IncidentPostmortemPanelProps) {
  const t = useTranslations("incidents.postmortem");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  const [summary, setSummary] = useState(incident.postmortemSummary ?? "");
  const [rootCause, setRootCause] = useState(incident.postmortemRootCause ?? "");
  const [actionItems, setActionItems] = useState(
    incident.postmortemActionItems ?? "",
  );
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      await updateIncidentPostmortem(incident.id, {
        summary,
        rootCause,
        actionItems,
      });
      setFeedback(t("saved"));
      onSaved();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <DetailPanel title={t("title")} description={t("description")}>
      <form
        data-testid="incident-postmortem-form"
        className="space-y-3.5"
        onSubmit={(e) => void handleSubmit(e)}
      >
        {incident.postmortemUpdatedAt ? (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <FileText className="size-3.5" aria-hidden />
            {t("lastUpdated", {
              time: formatDateTime(incident.postmortemUpdatedAt, locale),
            })}
          </p>
        ) : null}

        <div className="space-y-1.5">
          <label
            htmlFor="postmortem-summary"
            className="text-xs font-medium text-foreground"
          >
            {t("summaryLabel")}
          </label>
          <Textarea
            id="postmortem-summary"
            data-testid="postmortem-summary-input"
            rows={3}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder={t("summaryPlaceholder")}
            disabled={!canMutate || submitting}
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="postmortem-root-cause"
            className="text-xs font-medium text-foreground"
          >
            {t("rootCauseLabel")}
          </label>
          <Textarea
            id="postmortem-root-cause"
            data-testid="postmortem-root-cause-input"
            rows={2}
            value={rootCause}
            onChange={(e) => setRootCause(e.target.value)}
            placeholder={t("rootCausePlaceholder")}
            disabled={!canMutate || submitting}
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="postmortem-action-items"
            className="text-xs font-medium text-foreground"
          >
            {t("actionItemsLabel")}
          </label>
          <Textarea
            id="postmortem-action-items"
            data-testid="postmortem-action-items-input"
            rows={2}
            value={actionItems}
            onChange={(e) => setActionItems(e.target.value)}
            placeholder={t("actionItemsPlaceholder")}
            disabled={!canMutate || submitting}
          />
        </div>

        {feedback ? (
          <p role="status" className="text-xs text-foreground">
            {feedback}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}

        {canMutate ? (
          <div className="flex justify-end">
            <Button
              type="submit"
              size="sm"
              disabled={submitting}
              data-testid="postmortem-save-button"
            >
              <Save className="mr-1.5 size-3.5" aria-hidden />
              <StablePendingLabel
                pending={submitting}
                idle={t("saveButton")}
                pendingLabel={t("saving")}
              />
            </Button>
          </div>
        ) : null}
      </form>
    </DetailPanel>
  );
}
