"use client";

import { type FormEvent, useState } from "react";
import { Clock, MessageSquarePlus } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import { addIncidentNote } from "@/services/incidents";
import type { IncidentTimelineEvent } from "@/types/incident";

export type IncidentTimelinePanelProps = {
  incidentId: number;
  timeline: IncidentTimelineEvent[];
  canMutate: boolean;
  onNoteAdded: () => void;
};

export function IncidentTimelinePanel({
  incidentId,
  timeline,
  canMutate,
  onNoteAdded,
}: IncidentTimelinePanelProps) {
  const t = useTranslations("incidents.timeline");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!message.trim()) {
      setError(t("noteRequired"));
      return;
    }
    setSubmitting(true);
    try {
      await addIncidentNote(incidentId, message);
      setMessage("");
      onNoteAdded();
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
      <div className="space-y-4" data-testid="incident-timeline-panel">
        {canMutate ? (
          <form className="space-y-2" onSubmit={(e) => void handleSubmit(e)}>
            <label
              htmlFor="incident-note-input"
              className="text-xs font-medium text-foreground"
            >
              {t("addNoteLabel")}
            </label>
            <Textarea
              id="incident-note-input"
              data-testid="incident-note-input"
              rows={2}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t("addNotePlaceholder")}
              disabled={submitting}
            />
            {error ? (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            ) : null}
            <div className="flex justify-end">
              <Button
                type="submit"
                size="sm"
                disabled={submitting}
                data-testid="incident-note-submit"
              >
                <MessageSquarePlus className="mr-1.5 size-3.5" aria-hidden />
                <StablePendingLabel
                  pending={submitting}
                  idle={t("addNoteButton")}
                  pendingLabel={t("addingNote")}
                />
              </Button>
            </div>
          </form>
        ) : null}

        {timeline.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        ) : (
          <ol className="space-y-3 border-l border-border pl-4">
            {timeline.map((ev) => {
              const typeKey = `eventTypes.${ev.eventType}`;
              const label = t.has(typeKey) ? t(typeKey) : ev.eventType;
              return (
                <li
                  key={ev.id}
                  data-testid={`incident-timeline-event-${ev.id}`}
                  className="relative space-y-1"
                >
                  <span
                    aria-hidden
                    className="absolute top-1.5 -left-[21px] size-2 rounded-full bg-primary"
                  />
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge variant="outline" className="text-[11px]">
                      {label}
                    </Badge>
                    {ev.actorLabel ? (
                      <span className="font-medium text-foreground">
                        {ev.actorLabel}
                      </span>
                    ) : null}
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <Clock className="size-3" aria-hidden />
                      {formatDateTime(ev.createdAt, locale)}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap text-sm text-foreground">
                    {ev.message}
                  </p>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </DetailPanel>
  );
}
