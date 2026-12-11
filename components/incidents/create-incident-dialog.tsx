"use client";

import { type FormEvent, useState } from "react";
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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import { createIncident } from "@/services/incidents";
import type { Incident, IncidentSeverity } from "@/types/incident";
import type { Resource } from "@/types/resource";
import type { Environment } from "@/types/settings";
import type { TeamSummary } from "@/types/team";

const SEVERITIES: readonly IncidentSeverity[] = ["p1", "p2", "p3", "p4"];

export type CreateIncidentDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  environments: Environment[];
  teams: TeamSummary[];
  resources: Resource[];
  onCreated: (incident: Incident) => void;
};

export function CreateIncidentDialog({
  open,
  onOpenChange,
  environments,
  teams,
  resources,
  onCreated,
}: CreateIncidentDialogProps) {
  const t = useTranslations("incidents.createDialog");
  const tErrors = useTranslations("errors");

  const [title, setTitle] = useState("");
  const [severity, setSeverity] = useState<IncidentSeverity>("p2");
  const [summary, setSummary] = useState("");
  const [resourceId, setResourceId] = useState("");
  const [environmentId, setEnvironmentId] = useState("");
  const [owningTeamId, setOwningTeamId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function resetForm() {
    setTitle("");
    setSeverity("p2");
    setSummary("");
    setResourceId("");
    setEnvironmentId("");
    setOwningTeamId("");
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError(t("titleRequired"));
      return;
    }

    setSubmitting(true);
    try {
      const created = await createIncident({
        title: title.trim(),
        severity,
        summary: summary.trim() || undefined,
        resourceId: resourceId ? Number(resourceId) : null,
        environmentId: environmentId ? Number(environmentId) : null,
        owningTeamId: owningTeamId ? Number(owningTeamId) : null,
      });
      resetForm();
      onOpenChange(false);
      onCreated(created);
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
      open={open}
      onOpenChange={(next) => {
        if (!next) resetForm();
        onOpenChange(next);
      }}
    >
      <DialogContent
        data-testid="create-incident-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <form className="space-y-3.5" onSubmit={(e) => void handleSubmit(e)}>
          <div className="space-y-1.5">
            <label
              htmlFor="incident-create-title"
              className="text-sm font-medium text-foreground"
            >
              {t("titleLabel")}
            </label>
            <Input
              id="incident-create-title"
              data-testid="incident-title-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("titlePlaceholder")}
              disabled={submitting}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="incident-create-severity"
                className="text-sm font-medium text-foreground"
              >
                {t("severityLabel")}
              </label>
              <select
                id="incident-create-severity"
                data-testid="incident-severity-select"
                value={severity}
                onChange={(e) =>
                  setSeverity(e.target.value as IncidentSeverity)
                }
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                {SEVERITIES.map((sev) => (
                  <option key={sev} value={sev}>
                    {sev.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="incident-create-team"
                className="text-sm font-medium text-foreground"
              >
                {t("teamLabel")}
              </label>
              <select
                id="incident-create-team"
                data-testid="incident-team-select"
                value={owningTeamId}
                onChange={(e) => setOwningTeamId(e.target.value)}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">{t("unassignedOption")}</option>
                {teams.map((team) => (
                  <option key={team.id} value={String(team.id)}>
                    {team.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="incident-create-env"
                className="text-sm font-medium text-foreground"
              >
                {t("environmentLabel")}
              </label>
              <select
                id="incident-create-env"
                data-testid="incident-environment-select"
                value={environmentId}
                onChange={(e) => setEnvironmentId(e.target.value)}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">{t("noneOption")}</option>
                {environments.map((env) => (
                  <option key={env.id} value={String(env.id)}>
                    {env.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="incident-create-resource"
                className="text-sm font-medium text-foreground"
              >
                {t("resourceLabel")}
              </label>
              <select
                id="incident-create-resource"
                data-testid="incident-resource-select"
                value={resourceId}
                onChange={(e) => setResourceId(e.target.value)}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">{t("noneOption")}</option>
                {resources.map((res) => (
                  <option key={res.id} value={String(res.id)}>
                    {res.displayName || res.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="incident-create-summary"
              className="text-sm font-medium text-foreground"
            >
              {t("summaryLabel")}
            </label>
            <Textarea
              id="incident-create-summary"
              data-testid="incident-summary-input"
              rows={3}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder={t("summaryPlaceholder")}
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
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              data-testid="incident-create-submit"
            >
              <StablePendingLabel
                pending={submitting}
                idle={t("submit")}
                pendingLabel={t("submitting")}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
