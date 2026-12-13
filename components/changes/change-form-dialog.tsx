"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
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
import { createChange, patchChange } from "@/services/changes";
import type {
  ChangeExecutionKind,
  ChangeRequest,
  ChangeRiskLevel,
  ChangeType,
} from "@/types/change";
import type { Resource } from "@/types/resource";
import type { Environment } from "@/types/settings";
import type { TeamSummary } from "@/types/team";
import {
  isoToUtcDateTimeInput,
  utcDateTimeInputToIso,
} from "./change-badges";

const CHANGE_TYPES: readonly ChangeType[] = [
  "deployment",
  "config",
  "database_ddl",
  "database_dml",
  "infrastructure",
  "runbook",
  "other",
];

const RISK_LEVELS: readonly ChangeRiskLevel[] = [
  "low",
  "medium",
  "high",
  "critical",
];

export type ChangeFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: ChangeRequest | null;
  environments: Environment[];
  teams: TeamSummary[];
  resources: Resource[];
  onSaved: (
    change: ChangeRequest,
    mode: "created" | "updated",
    meta?: { executionKind?: ChangeExecutionKind },
  ) => void;
};

export function ChangeFormDialog({
  open,
  onOpenChange,
  editing,
  environments,
  teams,
  resources,
  onSaved,
}: ChangeFormDialogProps) {
  const t = useTranslations("changes.form");
  const tTypes = useTranslations("changes.types");
  const tRisks = useTranslations("changes.riskLevels");
  const tErrors = useTranslations("errors");

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [changeType, setChangeType] = useState<ChangeType>("deployment");
  const [executionKind, setExecutionKind] =
    useState<ChangeExecutionKind>("manual");
  const [riskLevel, setRiskLevel] = useState<ChangeRiskLevel>("medium");
  const [scopeEnvironmentId, setScopeEnvironmentId] = useState("");
  const [owningTeamId, setOwningTeamId] = useState("");
  const [resourceId, setResourceId] = useState("");
  const [linkedIncidentId, setLinkedIncidentId] = useState("");
  const [plannedStartUtc, setPlannedStartUtc] = useState("");
  const [plannedEndUtc, setPlannedEndUtc] = useState("");
  const [rollbackPlan, setRollbackPlan] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const openTokenRef = useRef(0);

  useEffect(() => {
    openTokenRef.current += 1;
    setSubmitting(false);
    if (!open) return;
    setFormError(null);
    if (editing) {
      setTitle(editing.title);
      setDescription(editing.description);
      setChangeType(editing.changeType);
      setExecutionKind(editing.executionKind ?? "manual");
      setRiskLevel(editing.riskLevel);
      setScopeEnvironmentId(
        editing.scopeEnvironmentId ? String(editing.scopeEnvironmentId) : "",
      );
      setOwningTeamId(editing.owningTeamId ? String(editing.owningTeamId) : "");
      setResourceId(editing.resourceId ? String(editing.resourceId) : "");
      setLinkedIncidentId(
        editing.linkedIncidentId ? String(editing.linkedIncidentId) : "",
      );
      setPlannedStartUtc(isoToUtcDateTimeInput(editing.plannedStartAt));
      setPlannedEndUtc(isoToUtcDateTimeInput(editing.plannedEndAt));
      setRollbackPlan(editing.rollbackPlan ?? "");
    } else {
      const now = new Date();
      const start = new Date(now.getTime() + 60 * 60 * 1000);
      const end = new Date(now.getTime() + 3 * 60 * 60 * 1000);
      setTitle("");
      setDescription("");
      setChangeType("deployment");
      setExecutionKind("manual");
      setRiskLevel("medium");
      setScopeEnvironmentId("");
      setOwningTeamId("");
      setResourceId("");
      setLinkedIncidentId("");
      setPlannedStartUtc(isoToUtcDateTimeInput(start.toISOString()));
      setPlannedEndUtc(isoToUtcDateTimeInput(end.toISOString()));
      setRollbackPlan("");
    }
  }, [editing, open]);

  useEffect(() => {
    return () => {
      openTokenRef.current += 1;
    };
  }, []);

  function handleDialogOpenChange(
    nextOpen: boolean,
    eventDetails?: { cancel?: () => void },
  ) {
    if (!nextOpen && submitting) {
      eventDetails?.cancel?.();
      return;
    }
    onOpenChange(nextOpen);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    if (!title.trim()) {
      setFormError(t("validation.titleRequired"));
      return;
    }
    if (!description.trim()) {
      setFormError(t("validation.descriptionRequired"));
      return;
    }

    const startIso = plannedStartUtc
      ? utcDateTimeInputToIso(plannedStartUtc)
      : null;
    const endIso = plannedEndUtc ? utcDateTimeInputToIso(plannedEndUtc) : null;
    if (plannedStartUtc && !startIso) {
      setFormError(t("validation.invalidSchedule"));
      return;
    }
    if (plannedEndUtc && !endIso) {
      setFormError(t("validation.invalidSchedule"));
      return;
    }
    if (startIso && endIso && Date.parse(endIso) <= Date.parse(startIso)) {
      setFormError(t("validation.endAfterStart"));
      return;
    }

    const attemptToken = openTokenRef.current;
    const submitExecutionKind = executionKind;
    setSubmitting(true);
    try {
      if (editing) {
        const updated = await patchChange(editing.id, {
          title: title.trim(),
          description: description.trim(),
          changeType,
          riskLevel,
          ...(startIso ? { plannedStartAt: startIso } : {}),
          ...(endIso ? { plannedEndAt: endIso } : {}),
          rollbackPlan: rollbackPlan.trim(),
        });
        if (openTokenRef.current !== attemptToken) return;
        onSaved(updated, "updated");
        onOpenChange(false);
      } else {
        const parsedIncident = linkedIncidentId.trim()
          ? Number(linkedIncidentId.trim())
          : undefined;
        const created = await createChange({
          title: title.trim(),
          description: description.trim(),
          changeType,
          riskLevel,
          scopeEnvironmentId: scopeEnvironmentId
            ? Number(scopeEnvironmentId)
            : null,
          owningTeamId: owningTeamId ? Number(owningTeamId) : null,
          resourceId: resourceId ? Number(resourceId) : null,
          linkedIncidentId:
            parsedIncident &&
            Number.isSafeInteger(parsedIncident) &&
            parsedIncident > 0
              ? parsedIncident
              : null,
          plannedStartAt: startIso,
          plannedEndAt: endIso,
          rollbackPlan: rollbackPlan.trim() || null,
        });
        if (openTokenRef.current !== attemptToken) return;
        onSaved(created, "created", { executionKind: submitExecutionKind });
        onOpenChange(false);
      }
    } catch (err) {
      if (openTokenRef.current !== attemptToken) return;
      setFormError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (openTokenRef.current === attemptToken) {
        setSubmitting(false);
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        data-testid="change-form-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? t("editTitle", { key: editing.changeKey }) : t("createTitle")}
          </DialogTitle>
          <DialogDescription>
            {editing ? t("editDescription") : t("createDescription")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="change-title"
              className="text-xs font-medium text-foreground"
            >
              {t("fields.title")}
            </label>
            <Input
              id="change-title"
              data-testid="change-title-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("placeholders.title")}
              maxLength={240}
              disabled={submitting}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="change-type"
                className="text-xs font-medium text-foreground"
              >
                {t("fields.changeType")}
              </label>
              <select
                id="change-type"
                data-testid="change-type-select"
                value={changeType}
                onChange={(e) => setChangeType(e.target.value as ChangeType)}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                {CHANGE_TYPES.map((item) => (
                  <option key={item} value={item}>
                    {tTypes(item)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="change-risk"
                className="text-xs font-medium text-foreground"
              >
                {t("fields.riskLevel")}
              </label>
              <select
                id="change-risk"
                data-testid="change-risk-select"
                value={riskLevel}
                onChange={(e) =>
                  setRiskLevel(e.target.value as ChangeRiskLevel)
                }
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                {RISK_LEVELS.map((item) => (
                  <option key={item} value={item}>
                    {tRisks(item)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!editing ? (
            <div className="space-y-1.5">
              <label
                htmlFor="change-execution-kind"
                className="text-xs font-medium text-foreground"
              >
                {t("fields.executionKind")}
              </label>
              <select
                id="change-execution-kind"
                data-testid="change-execution-kind-select"
                value={executionKind}
                onChange={(e) =>
                  setExecutionKind(e.target.value as ChangeExecutionKind)
                }
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                <option value="manual">{t("options.executionManual")}</option>
                <option value="managed_sql">
                  {t("options.executionManagedSql")}
                </option>
              </select>
              {executionKind === "managed_sql" ? (
                <p
                  data-testid="change-managed-sql-draft-hint"
                  className="rounded-md border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-[11px] text-foreground"
                >
                  {t("managedSqlDraftHint")}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label
              htmlFor="change-description"
              className="text-xs font-medium text-foreground"
            >
              {t("fields.description")}
            </label>
            <Textarea
              id="change-description"
              data-testid="change-description-input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("placeholders.description")}
              rows={3}
              disabled={submitting}
            />
          </div>

          {!editing ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="change-env"
                  className="text-xs font-medium text-foreground"
                >
                  {t("fields.environment")}
                </label>
                <select
                  id="change-env"
                  data-testid="change-environment-select"
                  value={scopeEnvironmentId}
                  onChange={(e) => setScopeEnvironmentId(e.target.value)}
                  disabled={submitting}
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
                >
                  <option value="">{t("options.unscoped")}</option>
                  {environments.map((env) => (
                    <option key={env.id} value={String(env.id)}>
                      {env.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="change-team"
                  className="text-xs font-medium text-foreground"
                >
                  {t("fields.team")}
                </label>
                <select
                  id="change-team"
                  data-testid="change-team-select"
                  value={owningTeamId}
                  onChange={(e) => setOwningTeamId(e.target.value)}
                  disabled={submitting}
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
                >
                  <option value="">{t("options.noTeam")}</option>
                  {teams.map((team) => (
                    <option key={team.id} value={String(team.id)}>
                      {team.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="change-resource"
                  className="text-xs font-medium text-foreground"
                >
                  {t("fields.resource")}
                </label>
                <select
                  id="change-resource"
                  data-testid="change-resource-select"
                  value={resourceId}
                  onChange={(e) => setResourceId(e.target.value)}
                  disabled={submitting}
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
                >
                  <option value="">{t("options.noResource")}</option>
                  {resources.map((res) => (
                    <option key={res.id} value={String(res.id)}>
                      {res.displayName || res.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="change-incident"
                  className="text-xs font-medium text-foreground"
                >
                  {t("fields.linkedIncidentId")}
                </label>
                <Input
                  id="change-incident"
                  data-testid="change-incident-input"
                  type="number"
                  min={1}
                  value={linkedIncidentId}
                  onChange={(e) => setLinkedIncidentId(e.target.value)}
                  placeholder={t("placeholders.linkedIncidentId")}
                  disabled={submitting}
                />
              </div>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="change-planned-start"
                className="text-xs font-medium text-foreground"
              >
                {t("fields.plannedStartUtc")}
              </label>
              <Input
                id="change-planned-start"
                data-testid="change-planned-start-input"
                type="datetime-local"
                value={plannedStartUtc}
                onChange={(e) => setPlannedStartUtc(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="change-planned-end"
                className="text-xs font-medium text-foreground"
              >
                {t("fields.plannedEndUtc")}
              </label>
              <Input
                id="change-planned-end"
                data-testid="change-planned-end-input"
                type="datetime-local"
                value={plannedEndUtc}
                onChange={(e) => setPlannedEndUtc(e.target.value)}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="change-rollback"
              className="text-xs font-medium text-foreground"
            >
              {t("fields.rollbackPlan")}
            </label>
            <Textarea
              id="change-rollback"
              data-testid="change-rollback-input"
              value={rollbackPlan}
              onChange={(e) => setRollbackPlan(e.target.value)}
              placeholder={t("placeholders.rollbackPlan")}
              rows={2}
              disabled={submitting}
            />
          </div>

          {formError ? (
            <p
              role="alert"
              data-testid="change-form-error"
              className="text-xs font-medium text-destructive"
            >
              {formError}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => handleDialogOpenChange(false)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              data-testid="change-form-submit"
            >
              <StablePendingLabel
                pending={submitting}
                idle={editing ? t("saveChanges") : t("createDraft")}
                pendingLabel={t("saving")}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
