"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";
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
import { createRunbook } from "@/services/runbooks";
import type {
  RunbookActionKind,
  RunbookDetail,
  RunbookTarget,
} from "@/types/runbook";
import type { Environment } from "@/types/settings";
import type { TeamSummary } from "@/types/team";
import { compatibleTargetTypeForAction } from "./runbook-helpers";
import {
  type EditableParamRow,
  RunbookParamSchemaEditor,
  toBackendParamSchema,
} from "./runbook-param-schema-editor";

const ACTION_KINDS: readonly RunbookActionKind[] = [
  "sop_only",
  "webhook_call",
  "k8s_rollout_restart",
  "k8s_scale_deployment",
  "k8s_cordon_node",
  "k8s_uncordon_node",
  "ci_dispatch",
];

export type RunbookCreateDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isAdmin: boolean;
  targets: RunbookTarget[];
  environments: Environment[];
  teams: TeamSummary[];
  onCreated: (detail: RunbookDetail) => void;
};

export function RunbookCreateDialog({
  open,
  onOpenChange,
  isAdmin,
  targets,
  environments,
  teams,
  onCreated,
}: RunbookCreateDialogProps) {
  const t = useTranslations("runbooks.create");
  const tKinds = useTranslations("runbooks.actionKinds");
  const tErrors = useTranslations("errors");

  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [actionKind, setActionKind] = useState<RunbookActionKind>("sop_only");
  const [targetId, setTargetId] = useState("");
  const [requiresApproval, setRequiresApproval] = useState(true);
  const [isGlobal, setIsGlobal] = useState(false);
  const [scopeEnvironmentId, setScopeEnvironmentId] = useState("");
  const [owningTeamId, setOwningTeamId] = useState("");
  const [ruleKey, setRuleKey] = useState("");
  const [resourceType, setResourceType] = useState("");
  const [sopMarkdown, setSopMarkdown] = useState("");
  const [paramRows, setParamRows] = useState<EditableParamRow[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSlug("");
    setName("");
    setDescription("");
    setActionKind("sop_only");
    setTargetId("");
    setRequiresApproval(true);
    setIsGlobal(false);
    setScopeEnvironmentId("");
    setOwningTeamId("");
    setRuleKey("");
    setResourceType("");
    setSopMarkdown("");
    setParamRows([]);
    setFormError(null);
  }, [open]);

  const requiredTargetType = compatibleTargetTypeForAction(actionKind);
  const matchingTargets = useMemo(() => {
    if (!requiredTargetType) return [];
    return targets.filter(
      (item) => item.enabled && item.targetType === requiredTargetType,
    );
  }, [requiredTargetType, targets]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    if (!slug.trim() || !name.trim() || !sopMarkdown.trim()) {
      setFormError(t("validation.requiredFields"));
      return;
    }

    const parsedTargetId = targetId.trim() ? Number(targetId.trim()) : null;
    if (requiredTargetType && (!parsedTargetId || parsedTargetId <= 0)) {
      setFormError(t("validation.targetRequired"));
      return;
    }

    setSubmitting(true);
    try {
      const detail = await createRunbook({
        slug: slug.trim(),
        name: name.trim(),
        description: description.trim() || undefined,
        actionKind,
        targetId: requiredTargetType ? parsedTargetId : null,
        requiresApproval,
        isGlobal: isAdmin ? isGlobal : false,
        scopeEnvironmentId: scopeEnvironmentId
          ? Number(scopeEnvironmentId)
          : null,
        owningTeamId: owningTeamId ? Number(owningTeamId) : null,
        ruleKey: ruleKey.trim() || undefined,
        resourceType: resourceType.trim() || undefined,
        sopMarkdown,
        parametersSchema: toBackendParamSchema(paramRows),
      });
      onCreated(detail);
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="runbook-create-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="rb-slug"
                className="text-xs font-medium text-foreground"
              >
                {t("fields.slug")}
              </label>
              <Input
                id="rb-slug"
                data-testid="runbook-slug-input"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder={t("placeholders.slug")}
                className="font-mono text-xs"
                disabled={submitting}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="rb-name"
                className="text-xs font-medium text-foreground"
              >
                {t("fields.name")}
              </label>
              <Input
                id="rb-name"
                data-testid="runbook-name-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("placeholders.name")}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="rb-desc"
              className="text-xs font-medium text-foreground"
            >
              {t("fields.description")}
            </label>
            <Input
              id="rb-desc"
              data-testid="runbook-description-input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("placeholders.description")}
              disabled={submitting}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="rb-action-kind"
                className="text-xs font-medium text-foreground"
              >
                {t("fields.actionKind")}
              </label>
              <select
                id="rb-action-kind"
                data-testid="runbook-action-kind-select"
                value={actionKind}
                onChange={(e) => {
                  setActionKind(e.target.value as RunbookActionKind);
                  setTargetId("");
                }}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                {ACTION_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {tKinds(kind)}
                  </option>
                ))}
              </select>
            </div>

            {requiredTargetType ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="rb-target"
                  className="text-xs font-medium text-foreground"
                >
                  {t("fields.target")}
                </label>
                {matchingTargets.length > 0 ? (
                  <select
                    id="rb-target"
                    data-testid="runbook-target-select"
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                    disabled={submitting}
                    className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
                  >
                    <option value="">{t("placeholders.selectTarget")}</option>
                    {matchingTargets.map((item) => (
                      <option key={item.id} value={String(item.id)}>
                        {item.name} (v{item.version})
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    id="rb-target"
                    data-testid="runbook-target-input"
                    type="number"
                    min={1}
                    value={targetId}
                    onChange={(e) => setTargetId(e.target.value)}
                    placeholder={t("placeholders.targetId")}
                    disabled={submitting}
                  />
                )}
              </div>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="rb-env"
                className="text-xs font-medium text-foreground"
              >
                {t("fields.environment")}
              </label>
              <select
                id="rb-env"
                data-testid="runbook-env-select"
                value={scopeEnvironmentId}
                onChange={(e) => setScopeEnvironmentId(e.target.value)}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                <option value="">{t("options.anyEnvironment")}</option>
                {environments.map((env) => (
                  <option key={env.id} value={String(env.id)}>
                    {env.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="rb-team"
                className="text-xs font-medium text-foreground"
              >
                {t("fields.team")}
              </label>
              <select
                id="rb-team"
                data-testid="runbook-team-select"
                value={owningTeamId}
                onChange={(e) => setOwningTeamId(e.target.value)}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                <option value="">{t("options.anyTeam")}</option>
                {teams.map((tm) => (
                  <option key={tm.id} value={String(tm.id)}>
                    {tm.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="rb-rule-key"
                className="text-xs font-medium text-foreground"
              >
                {t("fields.ruleKey")}
              </label>
              <Input
                id="rb-rule-key"
                data-testid="runbook-rule-key-input"
                value={ruleKey}
                onChange={(e) => setRuleKey(e.target.value)}
                placeholder={t("placeholders.ruleKey")}
                className="font-mono text-xs"
                disabled={submitting}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="rb-resource-type"
                className="text-xs font-medium text-foreground"
              >
                {t("fields.resourceType")}
              </label>
              <Input
                id="rb-resource-type"
                data-testid="runbook-resource-type-input"
                value={resourceType}
                onChange={(e) => setResourceType(e.target.value)}
                placeholder={t("placeholders.resourceType")}
                className="font-mono text-xs"
                disabled={submitting}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2 text-foreground">
              <input
                type="checkbox"
                data-testid="runbook-requires-approval"
                checked={requiresApproval}
                onChange={(e) => setRequiresApproval(e.target.checked)}
                disabled={submitting}
              />
              <span>{t("fields.requiresApproval")}</span>
            </label>
            {isAdmin ? (
              <label className="flex items-center gap-2 text-foreground">
                <input
                  type="checkbox"
                  data-testid="runbook-is-global"
                  checked={isGlobal}
                  onChange={(e) => setIsGlobal(e.target.checked)}
                  disabled={submitting}
                />
                <span>{t("fields.isGlobal")}</span>
              </label>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="rb-sop-markdown"
              className="text-xs font-medium text-foreground"
            >
              {t("fields.sopMarkdown")}
            </label>
            <Textarea
              id="rb-sop-markdown"
              data-testid="runbook-sop-markdown-input"
              value={sopMarkdown}
              onChange={(e) => setSopMarkdown(e.target.value)}
              placeholder={t("placeholders.sopMarkdown")}
              rows={5}
              className="font-mono text-xs"
              disabled={submitting}
            />
          </div>

          <RunbookParamSchemaEditor
            rows={paramRows}
            onChange={setParamRows}
            disabled={submitting}
          />

          {formError ? (
            <p role="alert" className="text-xs font-medium text-destructive">
              {formError}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              data-testid="runbook-create-submit"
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
