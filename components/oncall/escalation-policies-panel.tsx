"use client";

import { useMemo } from "react";
import { ArrowUpRight, Pencil, ShieldCheck, Trash2 } from "lucide-react";
import { useTranslations } from "use-intl";

import { EmptyState } from "@/components/blocks/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { EscalationPolicy, OncallSchedule } from "@/types/oncall";

export type EscalationPoliciesPanelProps = {
  policies: EscalationPolicy[];
  schedules: OncallSchedule[];
  canMutate: boolean;
  onEdit: (policy: EscalationPolicy) => void;
  onDelete: (policy: EscalationPolicy) => void;
};

export function EscalationPoliciesPanel({
  policies,
  schedules,
  canMutate,
  onEdit,
  onDelete,
}: EscalationPoliciesPanelProps) {
  const t = useTranslations("oncall.policies");

  const scheduleNameMap = useMemo(
    () => new Map(schedules.map((s) => [s.id, s.name])),
    [schedules],
  );

  if (policies.length === 0) {
    return (
      <EmptyState
        title={t("emptyTitle")}
        description={t("emptyDescription")}
      />
    );
  }

  return (
    <div className="space-y-4" data-testid="escalation-policies-list">
      {policies.map((policy) => (
        <div
          key={policy.id}
          data-testid={`escalation-policy-card-${policy.id}`}
          className="rounded-xl border border-border bg-card p-5 space-y-3"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <ShieldCheck
                  className="size-4 shrink-0 text-primary"
                  aria-hidden
                />
                <h3 className="text-base font-semibold text-foreground">
                  {policy.name}
                </h3>
                {policy.isDefault ? (
                  <Badge variant="default">{t("badges.default")}</Badge>
                ) : null}
                <Badge variant={policy.active ? "secondary" : "outline"}>
                  {policy.active ? t("status.active") : t("status.inactive")}
                </Badge>
                {policy.teamName ? (
                  <Badge variant="outline">{policy.teamName}</Badge>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span>
                  {t("repeatMeta", { count: policy.repeatCount })}
                </span>
                {policy.fallbackWebhookName ? (
                  <span>
                    {t("fallbackNamedMeta", { name: policy.fallbackWebhookName })}
                  </span>
                ) : policy.fallbackWebhookId ? (
                  <span>
                    {t("fallbackMeta", { id: policy.fallbackWebhookId })}
                  </span>
                ) : null}
              </div>
            </div>

            {canMutate ? (
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid={`escalation-policy-edit-${policy.id}`}
                  onClick={() => onEdit(policy)}
                >
                  <Pencil className="mr-1.5 size-3.5" aria-hidden />
                  {t("actions.edit")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid={`escalation-policy-delete-${policy.id}`}
                  onClick={() => onDelete(policy)}
                >
                  <Trash2 className="mr-1.5 size-3.5" aria-hidden />
                  {t("actions.delete")}
                </Button>
              </div>
            ) : null}
          </div>

          <ol className="space-y-2">
            {policy.steps.map((step) => {
              const targetSummary = step.targetDisplayName
                ? step.targetDisplayName
                : step.targetType === "oncall_schedule" && step.targetId
                  ? (scheduleNameMap.get(step.targetId) ??
                    t("scheduleTarget", { id: step.targetId }))
                  : step.targetType === "user" && step.targetId
                    ? t("userTarget", { id: step.targetId })
                    : step.targetId
                      ? t("webhookTarget", { id: step.targetId })
                      : t("anyTeamWebhook");

              return (
                <li
                  key={step.id}
                  className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs"
                >
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {t("stepOrder", { order: step.stepOrder })}
                  </Badge>
                  <span className="font-mono text-muted-foreground">
                    +{step.delayMinutes}m
                  </span>
                  <ArrowUpRight
                    className="size-3.5 text-muted-foreground"
                    aria-hidden
                  />
                  <Badge variant="secondary">
                    {t(`targetTypes.${step.targetType}`)}
                  </Badge>
                  <span className="font-medium text-foreground">
                    {targetSummary}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </div>
  );
}
