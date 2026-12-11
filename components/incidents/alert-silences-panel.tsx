"use client";

import { type FormEvent, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellOff, Plus, StopCircle } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { EmptyState } from "@/components/blocks/empty-state";
import { StablePendingLabel } from "@/components/motion/stable-pending-label";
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
  createAlertSilence,
  expireAlertSilence,
  listAlertSilences,
} from "@/services/incidents";
import type { AlertSilence, AlertSilenceSeverity } from "@/types/incident";
import type { Resource } from "@/types/resource";
import type { Environment } from "@/types/settings";
import type { TeamSummary } from "@/types/team";
import { AlertSeverityBadge } from "./incident-badges";

const DURATION_PRESETS_HOURS = [1, 4, 24, 168] as const;
const MAX_SILENCE_MS = 7 * 24 * 60 * 60 * 1000;
const SEVERITY_OPTIONS: readonly AlertSilenceSeverity[] = [
  "critical",
  "high",
  "warning",
  "info",
];

export type AlertSilencesPanelProps = {
  canMutate: boolean;
  environments: Environment[];
  teams: TeamSummary[];
  resources: Resource[];
};

export function AlertSilencesPanel({
  canMutate,
  environments,
  teams,
  resources,
}: AlertSilencesPanelProps) {
  const t = useTranslations("incidents.silences");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const queryClient = useQueryClient();

  const [includeExpired, setIncludeExpired] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [durationHours, setDurationHours] = useState<number>(4);
  const [scopeEnvironmentId, setScopeEnvironmentId] = useState("");
  const [teamId, setTeamId] = useState("");
  const [resourceId, setResourceId] = useState("");
  const [severity, setSeverity] = useState<"" | AlertSilenceSeverity>("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [expiringId, setExpiringId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["alert-silences", includeExpired],
    queryFn: ({ signal }) => listAlertSilences({ includeExpired, signal }),
  });

  const envMap = useMemo(
    () => new Map(environments.map((e) => [e.id, e.name])),
    [environments],
  );
  const teamMap = useMemo(
    () => new Map(teams.map((tm) => [tm.id, tm.name])),
    [teams],
  );
  const resMap = useMemo(
    () => new Map(resources.map((r) => [r.id, r.displayName || r.name])),
    [resources],
  );

  function resetDialog() {
    setName("");
    setReason("");
    setDurationHours(4);
    setScopeEnvironmentId("");
    setTeamId("");
    setResourceId("");
    setSeverity("");
    setFormError(null);
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    if (!name.trim()) {
      setFormError(t("validation.nameRequired"));
      return;
    }
    if (!scopeEnvironmentId && !teamId && !resourceId && !severity) {
      setFormError(t("validation.filterRequired"));
      return;
    }
    const durationMs = durationHours * 60 * 60 * 1000;
    if (durationMs <= 0 || durationMs > MAX_SILENCE_MS) {
      setFormError(t("validation.durationMax"));
      return;
    }
    const now = new Date();
    const endsAt = new Date(now.getTime() + durationMs).toISOString();

    setSubmitting(true);
    try {
      const created = await createAlertSilence({
        name: name.trim(),
        reason: reason.trim() || undefined,
        scopeEnvironmentId: scopeEnvironmentId
          ? Number(scopeEnvironmentId)
          : null,
        teamId: teamId ? Number(teamId) : null,
        resourceId: resourceId ? Number(resourceId) : null,
        severity: severity || null,
        endsAt,
      });
      setDialogOpen(false);
      resetDialog();
      setFeedback(t("feedback.created", { name: created.name }));
      await queryClient.invalidateQueries({ queryKey: ["alert-silences"] });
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

  async function handleExpire(silence: AlertSilence) {
    setExpiringId(silence.id);
    setFeedback(null);
    try {
      await expireAlertSilence(silence.id);
      setFeedback(t("feedback.expired", { name: silence.name }));
      await queryClient.invalidateQueries({ queryKey: ["alert-silences"] });
    } catch (err) {
      setFeedback(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      setExpiringId(null);
    }
  }

  const items = query.data?.items ?? [];

  return (
    <div className="space-y-4" data-testid="alert-silences-panel">
      <DetailPanel title={t("title")} description={t("description")}>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                data-testid="silences-include-expired"
                checked={includeExpired}
                onChange={(e) => setIncludeExpired(e.target.checked)}
              />
              <span>{t("includeExpired")}</span>
            </label>
            {canMutate ? (
              <Button
                type="button"
                size="sm"
                data-testid="silence-create-button"
                onClick={() => {
                  resetDialog();
                  setDialogOpen(true);
                }}
              >
                <Plus className="mr-1.5 size-3.5" aria-hidden />
                {t("createButton")}
              </Button>
            ) : null}
          </div>

          {feedback ? (
            <p
              role="status"
              className="rounded-md border border-border bg-muted/40 px-3.5 py-2 text-xs text-foreground"
            >
              {feedback}
            </p>
          ) : null}

          {query.isPending ? (
            <div className="space-y-2.5">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : query.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {query.error instanceof ApiError
                ? controlledErrorCopy(tErrors, query.error)
                : tErrors("unexpected")}
            </p>
          ) : items.length === 0 ? (
            <EmptyState
              title={t("emptyTitle")}
              description={t("emptyDescription")}
            />
          ) : (
            <div className="divide-y divide-border">
              {items.map((silence) => (
                <div
                  key={silence.id}
                  data-testid={`alert-silence-row-${silence.id}`}
                  className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <BellOff
                        className="size-4 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                      <span className="font-medium text-foreground">
                        {silence.name}
                      </span>
                      <Badge variant={silence.active ? "secondary" : "outline"}>
                        {silence.active
                          ? t("status.active")
                          : t("status.expired")}
                      </Badge>
                      {silence.severity ? (
                        <AlertSeverityBadge severity={silence.severity} />
                      ) : null}
                      {!silence.scopeEnvironmentId &&
                      !silence.teamId &&
                      !silence.resourceId ? (
                        <Badge variant="outline">{t("scope.global")}</Badge>
                      ) : null}
                    </div>
                    {silence.reason ? (
                      <p className="text-xs text-muted-foreground">
                        {silence.reason}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {silence.scopeEnvironmentId ? (
                        <span>
                          {t("scope.environment")}:{" "}
                          {envMap.get(silence.scopeEnvironmentId) ??
                            `#${silence.scopeEnvironmentId}`}
                        </span>
                      ) : null}
                      {silence.teamId ? (
                        <span>
                          {t("scope.team")}:{" "}
                          {teamMap.get(silence.teamId) ?? `#${silence.teamId}`}
                        </span>
                      ) : null}
                      {silence.resourceId ? (
                        <span>
                          {t("scope.resource")}:{" "}
                          {resMap.get(silence.resourceId) ??
                            `#${silence.resourceId}`}
                        </span>
                      ) : null}
                      <span>
                        {t("window", {
                          start: formatDateTime(silence.startsAt, locale),
                          end: formatDateTime(silence.endsAt, locale),
                        })}
                      </span>
                    </div>
                  </div>
                  {canMutate && silence.active ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={expiringId === silence.id}
                      data-testid={`silence-expire-${silence.id}`}
                      onClick={() => void handleExpire(silence)}
                    >
                      <StopCircle className="mr-1.5 size-3.5" aria-hidden />
                      {t("actions.expire")}
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </DetailPanel>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent
          data-testid="create-silence-dialog"
          className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
        >
          <DialogHeader>
            <DialogTitle>{t("dialog.title")}</DialogTitle>
            <DialogDescription>{t("dialog.description")}</DialogDescription>
          </DialogHeader>
          <form className="space-y-3.5" onSubmit={(e) => void handleCreate(e)}>
            <div className="space-y-1.5">
              <label
                htmlFor="silence-name"
                className="text-sm font-medium text-foreground"
              >
                {t("dialog.nameLabel")}
              </label>
              <Input
                id="silence-name"
                data-testid="silence-name-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("dialog.namePlaceholder")}
                disabled={submitting}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="silence-duration"
                  className="text-sm font-medium text-foreground"
                >
                  {t("dialog.durationLabel")}
                </label>
                <select
                  id="silence-duration"
                  data-testid="silence-duration-select"
                  value={durationHours}
                  onChange={(e) => setDurationHours(Number(e.target.value))}
                  disabled={submitting}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                >
                  {DURATION_PRESETS_HOURS.map((hours) => (
                    <option key={hours} value={hours}>
                      {t(`dialog.durations.h${hours}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="silence-severity"
                  className="text-sm font-medium text-foreground"
                >
                  {t("dialog.severityLabel")}
                </label>
                <select
                  id="silence-severity"
                  data-testid="silence-severity-select"
                  value={severity}
                  onChange={(e) =>
                    setSeverity(e.target.value as "" | AlertSilenceSeverity)
                  }
                  disabled={submitting}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                >
                  <option value="">{t("dialog.anyOption")}</option>
                  {SEVERITY_OPTIONS.map((sev) => (
                    <option key={sev} value={sev}>
                      {sev}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="silence-env"
                  className="text-sm font-medium text-foreground"
                >
                  {t("scope.environment")}
                </label>
                <select
                  id="silence-env"
                  data-testid="silence-env-select"
                  value={scopeEnvironmentId}
                  onChange={(e) => setScopeEnvironmentId(e.target.value)}
                  disabled={submitting}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                >
                  <option value="">{t("dialog.anyOption")}</option>
                  {environments.map((env) => (
                    <option key={env.id} value={String(env.id)}>
                      {env.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="silence-team"
                  className="text-sm font-medium text-foreground"
                >
                  {t("scope.team")}
                </label>
                <select
                  id="silence-team"
                  data-testid="silence-team-select"
                  value={teamId}
                  onChange={(e) => setTeamId(e.target.value)}
                  disabled={submitting}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                >
                  <option value="">{t("dialog.anyOption")}</option>
                  {teams.map((tm) => (
                    <option key={tm.id} value={String(tm.id)}>
                      {tm.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="silence-resource"
                className="text-sm font-medium text-foreground"
              >
                {t("scope.resource")}
              </label>
              <select
                id="silence-resource"
                data-testid="silence-resource-select"
                value={resourceId}
                onChange={(e) => setResourceId(e.target.value)}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">{t("dialog.anyOption")}</option>
                {resources.map((res) => (
                  <option key={res.id} value={String(res.id)}>
                    {res.displayName || res.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="silence-reason"
                className="text-sm font-medium text-foreground"
              >
                {t("dialog.reasonLabel")}
              </label>
              <Textarea
                id="silence-reason"
                data-testid="silence-reason-input"
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t("dialog.reasonPlaceholder")}
                disabled={submitting}
              />
            </div>

            {formError ? (
              <p role="alert" className="text-sm text-destructive">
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
                data-testid="silence-create-submit"
              >
                <StablePendingLabel
                  pending={submitting}
                  idle={t("dialog.submit")}
                  pendingLabel={t("dialog.submitting")}
                />
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
