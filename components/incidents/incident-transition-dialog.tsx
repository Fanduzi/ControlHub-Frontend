"use client";

import { type FormEvent, useState } from "react";
import { AlertCircle } from "lucide-react";
import { useTranslations } from "use-intl";

import { StablePendingLabel } from "@/components/motion/stable-pending-label";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import {
  acknowledgeIncident,
  mitigateIncident,
  reopenIncident,
  resolveIncident,
  updateIncidentPostmortem,
} from "@/services/incidents";
import type { Incident } from "@/types/incident";
import type { IncidentTransitionAction } from "./incident-badges";

export type IncidentTransitionDialogProps = {
  target: {
    incident: Incident;
    action: IncidentTransitionAction;
  } | null;
  onClose: () => void;
  onCompleted: (updated: Incident, action: IncidentTransitionAction) => void;
};

export function IncidentTransitionDialog({
  target,
  onClose,
  onCompleted,
}: IncidentTransitionDialogProps) {
  const t = useTranslations("incidents.transitionDialog");
  const tErrors = useTranslations("errors");
  const [note, setNote] = useState("");
  const [postmortemSummary, setPostmortemSummary] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isHighSeverityResolve =
    target?.action === "resolve" &&
    (target.incident.severity === "p1" || target.incident.severity === "p2");

  function resetAndClose() {
    setNote("");
    setPostmortemSummary("");
    setError(null);
    onClose();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target) return;
    setError(null);
    setSubmitting(true);

    try {
      const { incident, action } = target;
      let updated: Incident;
      switch (action) {
        case "acknowledge":
          updated = await acknowledgeIncident(incident.id, note);
          break;
        case "mitigate":
          updated = await mitigateIncident(incident.id, note);
          break;
        case "resolve":
          if (isHighSeverityResolve && postmortemSummary.trim()) {
            await updateIncidentPostmortem(incident.id, {
              summary: postmortemSummary.trim(),
            });
          }
          updated = await resolveIncident(incident.id, note);
          break;
        case "reopen":
          updated = await reopenIncident(incident.id, note);
          break;
      }
      resetAndClose();
      onCompleted(updated, action);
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
    <Dialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) resetAndClose();
      }}
    >
      <DialogContent
        data-testid="incident-transition-dialog"
        className="sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>
            {target ? t(`titles.${target.action}`) : ""}
          </DialogTitle>
          <DialogDescription>
            {target
              ? t("description", {
                  key: target.incident.incidentKey,
                  title: target.incident.title,
                })
              : ""}
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-3.5" onSubmit={(e) => void handleSubmit(e)}>
          {isHighSeverityResolve ? (
            <div
              data-testid="incident-resolve-postmortem-prompt"
              className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-foreground"
            >
              <div className="flex items-start gap-2">
                <AlertCircle
                  className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
                  aria-hidden
                />
                <p>{t("p1p2PostmortemPrompt")}</p>
              </div>
              <Textarea
                data-testid="incident-resolve-postmortem-input"
                rows={3}
                value={postmortemSummary}
                onChange={(e) => setPostmortemSummary(e.target.value)}
                placeholder={t("postmortemPlaceholder")}
                disabled={submitting}
              />
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label
              htmlFor="incident-transition-note"
              className="text-sm font-medium text-foreground"
            >
              {t("noteLabel")}
            </label>
            <Textarea
              id="incident-transition-note"
              data-testid="incident-transition-note-input"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("notePlaceholder")}
              disabled={submitting}
            />
          </div>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={resetAndClose}
              disabled={submitting}
            >
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              data-testid="incident-transition-confirm"
            >
              <StablePendingLabel
                pending={submitting}
                idle={target ? t(`confirm.${target.action}`) : t("confirm.acknowledge")}
                pendingLabel={t("submitting")}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
