"use client";

import { type FormEvent, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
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
import { useAdminRole } from "@/lib/auth-role";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { ApiError } from "@/services/api-client";
import {
  createEscalationPolicy,
  updateEscalationPolicy,
} from "@/services/oncall";
import { listAdminTeamMembers } from "@/services/teams";
import { listGovernanceWebhooks } from "@/services/webhooks";
import type {
  EscalationPolicy,
  EscalationTargetType,
  OncallSchedule,
} from "@/types/oncall";
import type { TeamSummary } from "@/types/team";

type StepDraft = {
  key: string;
  delayMinutes: string;
  targetType: EscalationTargetType;
  targetId: string;
};

let stepKeyCounter = 0;
function nextStepKey(): string {
  stepKeyCounter += 1;
  return `step-${stepKeyCounter}`;
}

export type EscalationPolicyDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: EscalationPolicy | null;
  teams: TeamSummary[];
  schedules: OncallSchedule[];
  onSaved: (policy: EscalationPolicy, isEdit: boolean) => void;
};

export function EscalationPolicyDialog({
  open,
  onOpenChange,
  editing,
  teams,
  schedules,
  onSaved,
}: EscalationPolicyDialogProps) {
  const t = useTranslations("oncall.policyDialog");
  const tErrors = useTranslations("errors");
  const isAdmin = useAdminRole();

  const [teamId, setTeamId] = useState("");
  const [name, setName] = useState("");
  const [repeatCount, setRepeatCount] = useState("1");
  const [isDefault, setIsDefault] = useState(false);
  const [active, setActive] = useState(true);
  const [fallbackWebhookId, setFallbackWebhookId] = useState("");
  const [steps, setSteps] = useState<StepDraft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setTeamId(String(editing.teamId));
      setName(editing.name);
      setRepeatCount(String(editing.repeatCount));
      setIsDefault(editing.isDefault);
      setActive(editing.active);
      setFallbackWebhookId(
        editing.fallbackWebhookId ? String(editing.fallbackWebhookId) : "",
      );
      setSteps(
        editing.steps.map((s) => ({
          key: nextStepKey(),
          delayMinutes: String(s.delayMinutes),
          targetType: s.targetType,
          targetId: s.targetId ? String(s.targetId) : "",
        })),
      );
    } else {
      const initialTeamId = teams[0] ? String(teams[0].id) : "";
      setTeamId(initialTeamId);
      setName("");
      setRepeatCount("1");
      setIsDefault(false);
      setActive(true);
      setFallbackWebhookId("");
      const firstSched = schedules.find(
        (s) => String(s.teamId) === initialTeamId,
      );
      setSteps([
        {
          key: nextStepKey(),
          delayMinutes: "0",
          targetType: firstSched ? "oncall_schedule" : "team_webhook",
          targetId: firstSched ? String(firstSched.id) : "",
        },
      ]);
    }
    setError(null);
  }, [open, editing, teams, schedules]);

  const numericTeamId = Number(teamId);
  const teamSchedules = schedules.filter((s) => s.teamId === numericTeamId);

  const membersQuery = useQuery({
    queryKey: ["escalation-team-members", numericTeamId],
    enabled: open && isAdmin === true && numericTeamId > 0,
    queryFn: ({ signal }) => listAdminTeamMembers(numericTeamId, { signal }),
    retry: false,
  });

  const webhooksQuery = useQuery({
    queryKey: ["escalation-webhooks"],
    enabled: open && isAdmin === true,
    queryFn: () => listGovernanceWebhooks(),
    retry: false,
  });

  const teamMembers = membersQuery.data?.items ?? [];
  const eligibleWebhooks = (webhooksQuery.data?.items ?? []).filter(
    (wh) => !wh.teamId || wh.teamId === numericTeamId,
  );

  function addStep() {
    setSteps((prev) => [
      ...prev,
      {
        key: nextStepKey(),
        delayMinutes: prev.length === 0 ? "0" : "5",
        targetType: "team_webhook",
        targetId: "",
      },
    ]);
  }

  function updateStep(index: number, patch: Partial<StepDraft>) {
    setSteps((prev) =>
      prev.map((step, idx) => (idx === index ? { ...step, ...patch } : step)),
    );
  }

  function moveStep(index: number, delta: -1 | 1) {
    const next = index + delta;
    if (next < 0 || next >= steps.length) return;
    setSteps((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(next, 0, item);
      return copy;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!numericTeamId || numericTeamId <= 0) {
      setError(t("validation.teamRequired"));
      return;
    }
    if (!name.trim()) {
      setError(t("validation.nameRequired"));
      return;
    }
    const parsedRepeat = Number(repeatCount);
    if (!Number.isInteger(parsedRepeat) || parsedRepeat < 0 || parsedRepeat > 10) {
      setError(t("validation.repeatRange"));
      return;
    }
    if (steps.length === 0) {
      setError(t("validation.stepsRequired"));
      return;
    }

    const stepInputs = [];
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const delay = Number(step.delayMinutes);
      if (!Number.isInteger(delay) || delay < 0 || delay > 1440) {
        setError(t("validation.delayRange"));
        return;
      }
      const parsedTargetId = step.targetId.trim()
        ? Number(step.targetId.trim())
        : null;
      if (
        (step.targetType === "oncall_schedule" || step.targetType === "user") &&
        (!parsedTargetId || !Number.isSafeInteger(parsedTargetId) || parsedTargetId <= 0)
      ) {
        setError(t("validation.targetRequired", { step: i + 1 }));
        return;
      }
      stepInputs.push({
        stepOrder: i + 1,
        delayMinutes: delay,
        targetType: step.targetType,
        targetId: parsedTargetId,
      });
    }

    const parsedFallback = fallbackWebhookId.trim()
      ? Number(fallbackWebhookId.trim())
      : null;

    setSubmitting(true);
    try {
      if (editing) {
        const updated = await updateEscalationPolicy(editing.id, {
          name: name.trim(),
          repeatCount: parsedRepeat,
          isDefault,
          active,
          fallbackWebhookId: parsedFallback,
          steps: stepInputs,
        });
        onOpenChange(false);
        onSaved(updated, true);
      } else {
        const created = await createEscalationPolicy({
          teamId: numericTeamId,
          name: name.trim(),
          repeatCount: parsedRepeat,
          isDefault,
          active,
          fallbackWebhookId: parsedFallback,
          steps: stepInputs,
        });
        onOpenChange(false);
        onSaved(created, false);
      }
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="escalation-policy-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? t("editTitle") : t("createTitle")}
          </DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <form className="space-y-3.5" onSubmit={(e) => void handleSubmit(e)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="policy-team"
                className="text-sm font-medium text-foreground"
              >
                {t("teamLabel")}
              </label>
              <select
                id="policy-team"
                data-testid="escalation-policy-team-select"
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                disabled={submitting || editing !== null}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground disabled:opacity-60"
              >
                <option value="">{t("selectTeamPlaceholder")}</option>
                {teams.map((team) => (
                  <option key={team.id} value={String(team.id)}>
                    {team.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="policy-name"
                className="text-sm font-medium text-foreground"
              >
                {t("nameLabel")}
              </label>
              <Input
                id="policy-name"
                data-testid="escalation-policy-name-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("namePlaceholder")}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="policy-repeat"
                className="text-sm font-medium text-foreground"
              >
                {t("repeatCountLabel")}
              </label>
              <Input
                id="policy-repeat"
                data-testid="escalation-policy-repeat-input"
                type="number"
                min={0}
                max={10}
                value={repeatCount}
                onChange={(e) => setRepeatCount(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="policy-fallback-webhook"
                className="text-sm font-medium text-foreground"
              >
                {t("fallbackWebhookLabel")}
              </label>
              <select
                id="policy-fallback-webhook"
                data-testid="escalation-policy-fallback-select"
                value={fallbackWebhookId}
                onChange={(e) => setFallbackWebhookId(e.target.value)}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">{t("noneOption")}</option>
                {eligibleWebhooks.map((wh) => (
                  <option key={wh.id} value={String(wh.id)}>
                    {wh.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-5">
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                data-testid="escalation-policy-default-checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                disabled={submitting}
              />
              <span>{t("isDefaultLabel")}</span>
            </label>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                disabled={submitting}
              />
              <span>{t("activeLabel")}</span>
            </label>
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-foreground">
                {t("stepsLabel")}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                data-testid="escalation-add-step-button"
                onClick={addStep}
                disabled={submitting || steps.length >= 20}
              >
                <Plus className="mr-1 size-3" aria-hidden />
                {t("addStepButton")}
              </Button>
            </div>

            <div className="space-y-2">
              {steps.map((step, index) => (
                <div
                  key={step.key}
                  data-testid={`escalation-step-row-${index}`}
                  className="grid gap-2 rounded-md border border-border bg-background p-2.5 sm:grid-cols-[72px_1fr_1fr_auto]"
                >
                  <div>
                    <label className="block text-[11px] text-muted-foreground">
                      {t("stepDelayLabel")}
                    </label>
                    <Input
                      type="number"
                      min={0}
                      max={1440}
                      data-testid={`escalation-step-delay-${index}`}
                      value={step.delayMinutes}
                      onChange={(e) =>
                        updateStep(index, { delayMinutes: e.target.value })
                      }
                      className="mt-0.5 h-8 text-xs"
                      disabled={submitting}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-muted-foreground">
                      {t("stepTargetTypeLabel")}
                    </label>
                    <select
                      data-testid={`escalation-step-type-${index}`}
                      value={step.targetType}
                      onChange={(e) =>
                        updateStep(index, {
                          targetType: e.target.value as EscalationTargetType,
                          targetId: "",
                        })
                      }
                      disabled={submitting}
                      className="mt-0.5 h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                    >
                      <option value="oncall_schedule">
                        {t("targetTypes.oncall_schedule")}
                      </option>
                      <option value="user">{t("targetTypes.user")}</option>
                      <option value="team_webhook">
                        {t("targetTypes.team_webhook")}
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-muted-foreground">
                      {t("stepTargetLabel")}
                    </label>
                    {step.targetType === "oncall_schedule" ? (
                      <select
                        data-testid={`escalation-step-target-${index}`}
                        value={step.targetId}
                        onChange={(e) =>
                          updateStep(index, { targetId: e.target.value })
                        }
                        disabled={submitting}
                        className="mt-0.5 h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                      >
                        <option value="">{t("selectSchedulePlaceholder")}</option>
                        {teamSchedules.map((sched) => (
                          <option key={sched.id} value={String(sched.id)}>
                            {sched.name}
                          </option>
                        ))}
                      </select>
                    ) : step.targetType === "user" && teamMembers.length > 0 ? (
                      <select
                        data-testid={`escalation-step-target-${index}`}
                        value={step.targetId}
                        onChange={(e) =>
                          updateStep(index, { targetId: e.target.value })
                        }
                        disabled={submitting}
                        className="mt-0.5 h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                      >
                        <option value="">{t("selectUserPlaceholder")}</option>
                        {teamMembers.map((m) => (
                          <option key={m.userId} value={String(m.userId)}>
                            {m.displayName} ({m.email})
                          </option>
                        ))}
                      </select>
                    ) : step.targetType === "team_webhook" &&
                      eligibleWebhooks.length > 0 ? (
                      <select
                        data-testid={`escalation-step-target-${index}`}
                        value={step.targetId}
                        onChange={(e) =>
                          updateStep(index, { targetId: e.target.value })
                        }
                        disabled={submitting}
                        className="mt-0.5 h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                      >
                        <option value="">{t("anyTeamWebhookOption")}</option>
                        {eligibleWebhooks.map((wh) => (
                          <option key={wh.id} value={String(wh.id)}>
                            {wh.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <Input
                        type="number"
                        min={1}
                        data-testid={`escalation-step-target-${index}`}
                        value={step.targetId}
                        onChange={(e) =>
                          updateStep(index, { targetId: e.target.value })
                        }
                        placeholder={
                          step.targetType === "team_webhook"
                            ? t("optionalWebhookIdPlaceholder")
                            : t("targetIdPlaceholder")
                        }
                        className="mt-0.5 h-8 text-xs"
                        disabled={submitting}
                      />
                    )}
                  </div>
                  <div className="flex items-end gap-1 pb-0.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="size-7"
                      disabled={index === 0}
                      aria-label={t("moveUp")}
                      onClick={() => moveStep(index, -1)}
                    >
                      <ArrowUp className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="size-7"
                      disabled={index === steps.length - 1}
                      aria-label={t("moveDown")}
                      onClick={() => moveStep(index, 1)}
                    >
                      <ArrowDown className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="size-7 text-muted-foreground hover:text-destructive"
                      disabled={steps.length <= 1}
                      aria-label={t("removeStep")}
                      onClick={() =>
                        setSteps((prev) => prev.filter((_, i) => i !== index))
                      }
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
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
              data-testid="escalation-policy-submit"
            >
              <StablePendingLabel
                pending={submitting}
                idle={t("save")}
                pendingLabel={t("saving")}
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
