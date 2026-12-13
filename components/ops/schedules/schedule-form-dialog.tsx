"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "use-intl";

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
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import { listRunbooks } from "@/services/runbooks";
import { createScheduledJob, updateScheduledJob } from "@/services/schedules";
import type { Runbook } from "@/types/runbook";
import type { Environment, Owner } from "@/types/settings";
import {
  SCHEDULED_JOB_KINDS,
  type ScheduledJob,
  type ScheduledJobKind,
} from "@/types/schedules";
import type { TeamSummary } from "@/types/team";
import {
  buildScheduledJobConfigJson,
  extractKindConfigValues,
  INITIAL_KIND_CONFIG,
  ScheduleKindConfigFields,
  type ScheduleKindConfigValues,
} from "./schedule-kind-config-fields";

export const CRON_PRESETS = [
  { id: "every5m", expr: "*/5 * * * *" },
  { id: "every15m", expr: "*/15 * * * *" },
  { id: "hourly", expr: "0 * * * *" },
  { id: "daily9", expr: "0 9 * * *" },
] as const;

export const COMMON_IANA_TIMEZONES = [
  "UTC",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Australia/Sydney",
] as const;

const MAX_RUNBOOK_PAGES = 10;

async function fetchAllPublishedRunbooks(
  signal?: AbortSignal,
): Promise<Runbook[]> {
  const first = await listRunbooks(
    { status: "published", page: 1, pageSize: 100 },
    { signal },
  );
  const all = [...first.items];
  const totalPages = Math.min(first.pageInfo.totalPages, MAX_RUNBOOK_PAGES);
  for (let page = 2; page <= totalPages; page += 1) {
    const next = await listRunbooks(
      { status: "published", page, pageSize: 100 },
      { signal },
    );
    all.push(...next.items);
  }
  return all;
}

export type ScheduleFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: ScheduledJob | null;
  isAdmin: boolean;
  environments: readonly Environment[];
  teams: readonly TeamSummary[];
  owners: readonly Owner[];
  onSaved: (job: ScheduledJob, isEdit: boolean) => void;
};

export function ScheduleFormDialog({
  open,
  onOpenChange,
  editing,
  isAdmin,
  environments,
  teams,
  owners,
  onSaved,
}: ScheduleFormDialogProps) {
  const t = useTranslations("schedules");
  const tErrors = useTranslations("errors");

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [jobKind, setJobKind] = useState<ScheduledJobKind>("active_health_probe");
  const [cronExpr, setCronExpr] = useState("*/5 * * * *");
  const [timezone, setTimezone] = useState("UTC");
  const [customTimezone, setCustomTimezone] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [isGlobal, setIsGlobal] = useState(false);
  const [scopeEnvironmentId, setScopeEnvironmentId] = useState("");
  const [owningTeamId, setOwningTeamId] = useState("");
  const [scopeOwnerId, setScopeOwnerId] = useState("");
  const [kindConfig, setKindConfig] =
    useState<ScheduleKindConfigValues>(INITIAL_KIND_CONFIG);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Track initialization per open session / edited ID so late-arriving
  // reference arrays never reset a user's in-progress draft (P2-9).
  const initializedKeyRef = useRef<string | null>(null);
  const envTouchedRef = useRef(false);

  const availableKinds = useMemo(
    () =>
      isAdmin
        ? SCHEDULED_JOB_KINDS
        : SCHEDULED_JOB_KINDS.filter((k) => k !== "expiry_radar_sweep"),
    [isAdmin],
  );

  // Non-admin editors can only schedule non-production environments (P2-8).
  const selectableEnvironments = useMemo(
    () =>
      isAdmin
        ? environments
        : environments.filter((env) => env.tier !== "production"),
    [environments, isAdmin],
  );

  const runbooksQuery = useQuery({
    queryKey: ["schedules-published-runbooks"],
    enabled: open && jobKind === "runbook_dry_run",
    queryFn: ({ signal }) => fetchAllPublishedRunbooks(signal),
    retry: false,
  });

  useEffect(() => {
    if (!open) {
      initializedKeyRef.current = null;
      envTouchedRef.current = false;
      return;
    }
    const nextKey = editing ? `edit:${editing.id}` : "create";
    if (initializedKeyRef.current === nextKey) return;
    initializedKeyRef.current = nextKey;
    envTouchedRef.current = false;
    setFormError(null);

    if (editing) {
      setName(editing.name);
      setDescription(editing.description ?? "");
      setJobKind(editing.jobKind);
      setCronExpr(editing.cronExpr);
      const isPresetTz = (COMMON_IANA_TIMEZONES as readonly string[]).includes(
        editing.timezone,
      );
      setTimezone(isPresetTz ? editing.timezone : "__custom__");
      setCustomTimezone(isPresetTz ? "" : editing.timezone);
      setEnabled(editing.enabled);
      setIsGlobal(editing.isGlobal);
      setScopeEnvironmentId(
        editing.scopeEnvironmentId ? String(editing.scopeEnvironmentId) : "",
      );
      setOwningTeamId(editing.owningTeamId ? String(editing.owningTeamId) : "");
      setScopeOwnerId(editing.scopeOwnerId ? String(editing.scopeOwnerId) : "");
      setKindConfig(extractKindConfigValues(editing.configJson));
    } else {
      setName("");
      setDescription("");
      setJobKind("active_health_probe");
      setCronExpr("*/5 * * * *");
      setTimezone("UTC");
      setCustomTimezone("");
      setEnabled(true);
      setIsGlobal(false);
      setScopeEnvironmentId(
        selectableEnvironments[0] ? String(selectableEnvironments[0].id) : "",
      );
      setOwningTeamId("");
      setScopeOwnerId("");
      setKindConfig(INITIAL_KIND_CONFIG);
    }
  }, [open, editing, selectableEnvironments]);

  // Fill only an untouched default environment when references finish loading
  // after the dialog has already opened, never wiping other fields (P2-9).
  useEffect(() => {
    if (!open || editing) return;
    if (envTouchedRef.current) return;
    if (scopeEnvironmentId !== "") return;
    if (selectableEnvironments.length > 0) {
      setScopeEnvironmentId(String(selectableEnvironments[0].id));
    }
  }, [open, editing, scopeEnvironmentId, selectableEnvironments]);

  // Derive forced sweep scope without mutating prior non-sweep choices (P1-6).
  const isSweepKind = jobKind === "expiry_radar_sweep";
  const effectiveIsGlobal = isSweepKind ? true : isAdmin && isGlobal;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError(t("validation.nameRequired"));
      return;
    }

    const trimmedCron = cronExpr.trim();
    if (trimmedCron.split(/\s+/).length !== 5) {
      setFormError(t("validation.cronFiveFields"));
      return;
    }

    const resolvedTz =
      timezone === "__custom__" ? customTimezone.trim() : timezone;
    if (!resolvedTz || resolvedTz.toLowerCase() === "local") {
      setFormError(t("validation.timezoneInvalid"));
      return;
    }

    const cfgResult = buildScheduledJobConfigJson(jobKind, kindConfig, t);
    if (cfgResult.error || !cfgResult.config) {
      setFormError(cfgResult.error ?? tErrors("unexpected"));
      return;
    }

    if (!editing) {
      if (!isAdmin) {
        const selectedEnv = selectableEnvironments.find(
          (env) => String(env.id) === scopeEnvironmentId,
        );
        if (!selectedEnv) {
          setFormError(t("validation.editorNonProdEnvRequired"));
          return;
        }
      } else if (
        !effectiveIsGlobal &&
        !scopeEnvironmentId &&
        !owningTeamId &&
        !scopeOwnerId
      ) {
        setFormError(t("validation.scopeRequired"));
        return;
      }

      setSubmitting(true);
      try {
        const created = await createScheduledJob({
          name: trimmedName,
          description: description.trim(),
          jobKind,
          cronExpr: trimmedCron,
          timezone: resolvedTz,
          enabled,
          isGlobal: effectiveIsGlobal,
          ...(!effectiveIsGlobal && scopeEnvironmentId
            ? { scopeEnvironmentId: Number(scopeEnvironmentId) }
            : {}),
          ...(!effectiveIsGlobal && owningTeamId
            ? { owningTeamId: Number(owningTeamId) }
            : {}),
          ...(!effectiveIsGlobal && scopeOwnerId
            ? { scopeOwnerId: Number(scopeOwnerId) }
            : {}),
          configJson: cfgResult.config,
        });
        onSaved(created, false);
        onOpenChange(false);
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
      const updated = await updateScheduledJob(editing.id, {
        version: editing.version,
        name: trimmedName,
        description: description.trim(),
        cronExpr: trimmedCron,
        timezone: resolvedTz,
        enabled,
        configJson: cfgResult.config,
      });
      onSaved(updated, true);
      onOpenChange(false);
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

  const runbooksErrorMessage = runbooksQuery.isError
    ? runbooksQuery.error instanceof ApiError
      ? controlledErrorCopy(tErrors, runbooksQuery.error)
      : tErrors("unexpected")
    : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="schedule-form-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? t("dialog.editTitle") : t("dialog.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("dialog.description")}</DialogDescription>
        </DialogHeader>

        <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="schedule-name"
                className="text-sm font-medium text-foreground"
              >
                {t("fields.name")}
              </label>
              <Input
                id="schedule-name"
                data-testid="schedule-name-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={128}
                placeholder={t("fields.namePlaceholder")}
                disabled={submitting}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="schedule-description"
                className="text-sm font-medium text-foreground"
              >
                {t("fields.description")}
              </label>
              <Input
                id="schedule-description"
                data-testid="schedule-description-input"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={500}
                placeholder={t("fields.descriptionPlaceholder")}
                disabled={submitting}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="schedule-kind"
                className="text-sm font-medium text-foreground"
              >
                {t("fields.jobKind")}
              </label>
              {editing ? (
                <div className="flex items-center gap-2">
                  <Badge variant="secondary">
                    {t(`kinds.${editing.jobKind}`)}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {t("dialog.immutableHint")}
                  </span>
                </div>
              ) : (
                <select
                  id="schedule-kind"
                  data-testid="schedule-kind-select"
                  value={jobKind}
                  onChange={(e) =>
                    setJobKind(e.target.value as ScheduledJobKind)
                  }
                  disabled={submitting}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                >
                  {availableKinds.map((kind) => (
                    <option key={kind} value={kind}>
                      {t(`kinds.${kind}`)}
                    </option>
                  ))}
                </select>
              )}
              <p className="text-xs text-muted-foreground">
                {t(`kindDescriptions.${jobKind}`)}
              </p>
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="schedule-cron"
                className="text-sm font-medium text-foreground"
              >
                {t("fields.cronExpr")}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {CRON_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`schedule-cron-preset-${preset.id}`}
                    onClick={() => setCronExpr(preset.expr)}
                    className={`rounded border px-2 py-0.5 text-xs transition-colors ${
                      cronExpr.trim() === preset.expr
                        ? "border-primary bg-primary/10 font-medium text-primary"
                        : "border-border bg-background text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {t(`presets.${preset.id}`)}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Input
                  id="schedule-cron"
                  data-testid="schedule-cron-input"
                  value={cronExpr}
                  onChange={(e) => setCronExpr(e.target.value)}
                  className="font-mono"
                  placeholder="*/5 * * * *"
                  disabled={submitting}
                />
                <p className="text-[11px] text-muted-foreground">
                  {jobKind === "active_health_probe" ||
                  jobKind === "db_diagnostics_sweep"
                    ? t("fields.cronMin1mHint")
                    : t("fields.cronMin5mHint")}
                </p>
              </div>
              <div className="space-y-1">
                <select
                  aria-label={t("fields.timezone")}
                  data-testid="schedule-timezone-select"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  disabled={submitting}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                >
                  {COMMON_IANA_TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                  <option value="__custom__">{t("fields.customTimezone")}</option>
                </select>
                {timezone === "__custom__" ? (
                  <Input
                    data-testid="schedule-custom-timezone-input"
                    value={customTimezone}
                    onChange={(e) => setCustomTimezone(e.target.value)}
                    placeholder="America/Denver"
                    disabled={submitting}
                  />
                ) : null}
              </div>
            </div>
          </div>

          {!editing ? (
            <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-foreground">
                  {t("fields.scopeTitle")}
                </span>
                {isAdmin ? (
                  <label className="flex items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      data-testid="schedule-is-global-checkbox"
                      checked={effectiveIsGlobal}
                      disabled={submitting || isSweepKind}
                      onChange={(e) => setIsGlobal(e.target.checked)}
                    />
                    <span>{t("fields.isGlobal")}</span>
                  </label>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {t("fields.nonAdminScopeNote")}
                  </span>
                )}
              </div>

              {!effectiveIsGlobal ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="schedule-scope-env"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      {t("fields.environment")}
                    </label>
                    <select
                      id="schedule-scope-env"
                      data-testid="schedule-scope-env-select"
                      value={scopeEnvironmentId}
                      onChange={(e) => {
                        envTouchedRef.current = true;
                        setScopeEnvironmentId(e.target.value);
                      }}
                      disabled={submitting}
                      className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
                    >
                      <option value="">
                        {isAdmin
                          ? t("fields.anyScope")
                          : t("fields.selectNonProdEnvironment")}
                      </option>
                      {selectableEnvironments.map((env) => (
                        <option key={env.id} value={String(env.id)}>
                          {env.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="schedule-scope-team"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      {t("fields.team")}
                    </label>
                    <select
                      id="schedule-scope-team"
                      data-testid="schedule-scope-team-select"
                      value={owningTeamId}
                      onChange={(e) => setOwningTeamId(e.target.value)}
                      disabled={submitting}
                      className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
                    >
                      <option value="">{t("fields.anyScope")}</option>
                      {teams.map((team) => (
                        <option key={team.id} value={String(team.id)}>
                          {team.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="schedule-scope-owner"
                      className="text-xs font-medium text-muted-foreground"
                    >
                      {t("fields.owner")}
                    </label>
                    <select
                      id="schedule-scope-owner"
                      data-testid="schedule-scope-owner-select"
                      value={scopeOwnerId}
                      onChange={(e) => setScopeOwnerId(e.target.value)}
                      disabled={submitting}
                      className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
                    >
                      <option value="">{t("fields.anyScope")}</option>
                      {owners.map((owner) => (
                        <option key={owner.id} value={String(owner.id)}>
                          {owner.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t("fields.globalScopeHint")}
                </p>
              )}
            </div>
          ) : null}

          <ScheduleKindConfigFields
            jobKind={jobKind}
            values={kindConfig}
            onChange={(patch) =>
              setKindConfig((prev) => ({ ...prev, ...patch }))
            }
            publishedRunbooks={runbooksQuery.data ?? []}
            runbooksLoading={runbooksQuery.isPending}
            runbooksError={runbooksErrorMessage}
            onRetryRunbooks={() => void runbooksQuery.refetch()}
            disabled={submitting}
          />

          <label className="flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              data-testid="schedule-enabled-checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              disabled={submitting}
            />
            <span>{t("fields.enabledLabel")}</span>
          </label>

          {formError ? (
            <p
              role="alert"
              data-testid="schedule-form-error"
              className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
            >
              {formError}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("dialog.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              data-testid="schedule-form-submit"
            >
              <StablePendingLabel
                pending={submitting}
                idle={editing ? t("dialog.save") : t("dialog.create")}
                pendingLabel={t("dialog.saving")}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
