"use client";

import { type FormEvent, useEffect, useState } from "react";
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
import { createRunbookTarget, updateRunbookTarget } from "@/services/runbooks";
import type {
  CIPipelineProvider,
  RunbookTarget,
  RunbookTargetConfig,
  RunbookTargetType,
  WebhookAuthMode,
  WebhookMethod,
} from "@/types/runbook";
import type { Environment } from "@/types/settings";

function parseListInput(raw: string): string[] {
  return raw
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export type RunbookTargetFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing: RunbookTarget | null;
  environments: Environment[];
  onSaved: (target: RunbookTarget, mode: "created" | "updated") => void;
};

export function RunbookTargetFormDialog({
  open,
  onOpenChange,
  editing,
  environments,
  onSaved,
}: RunbookTargetFormDialogProps) {
  const t = useTranslations("runbooks.targets");
  const tErrors = useTranslations("errors");

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [targetType, setTargetType] = useState<RunbookTargetType>("webhook");
  const [scopeEnvironmentId, setScopeEnvironmentId] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [authSecret, setAuthSecret] = useState("");
  const [clearSecret, setClearSecret] = useState(false);
  const [timeoutSeconds, setTimeoutSeconds] = useState("10");

  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhookMethod, setWebhookMethod] = useState<WebhookMethod>("POST");
  const [webhookAuthMode, setWebhookAuthMode] =
    useState<WebhookAuthMode>("none");

  const [k8sServerUrl, setK8sServerUrl] = useState("");
  const [k8sCaCertPem, setK8sCaCertPem] = useState("");
  const [k8sNamespaces, setK8sNamespaces] = useState("default");

  const [ciProvider, setCiProvider] =
    useState<CIPipelineProvider>("github_actions");
  const [ciBaseUrl, setCiBaseUrl] = useState("https://api.github.com");
  const [ciOwner, setCiOwner] = useState("");
  const [ciRepo, setCiRepo] = useState("");
  const [ciProjectId, setCiProjectId] = useState("");
  const [ciAllowedWorkflows, setCiAllowedWorkflows] = useState("");
  const [ciAllowedRefs, setCiAllowedRefs] = useState("main");

  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setAuthSecret("");
    setClearSecret(false);

    if (editing) {
      setName(editing.name);
      setDescription(editing.description);
      setTargetType(editing.targetType);
      setScopeEnvironmentId(
        editing.scopeEnvironmentId ? String(editing.scopeEnvironmentId) : "",
      );
      setEnabled(editing.enabled);
      const timeout =
        editing.config.webhook?.timeoutSeconds ??
        editing.config.k8sApi?.timeoutSeconds ??
        editing.config.ciPipeline?.timeoutSeconds ??
        10;
      setTimeoutSeconds(String(timeout));
      setWebhookUrl(editing.config.webhook?.url ?? "");
      setWebhookMethod(editing.config.webhook?.method ?? "POST");
      setWebhookAuthMode(editing.config.webhook?.authMode ?? "none");
      setK8sServerUrl(editing.config.k8sApi?.serverUrl ?? "");
      setK8sCaCertPem(editing.config.k8sApi?.caCertPem ?? "");
      setK8sNamespaces(
        (editing.config.k8sApi?.allowedNamespaces ?? []).join(", "),
      );
      setCiProvider(editing.config.ciPipeline?.provider ?? "github_actions");
      setCiBaseUrl(
        editing.config.ciPipeline?.baseUrl ?? "https://api.github.com",
      );
      setCiOwner(editing.config.ciPipeline?.owner ?? "");
      setCiRepo(editing.config.ciPipeline?.repo ?? "");
      setCiProjectId(editing.config.ciPipeline?.projectId ?? "");
      setCiAllowedWorkflows(
        (editing.config.ciPipeline?.allowedWorkflows ?? []).join(", "),
      );
      setCiAllowedRefs(
        (editing.config.ciPipeline?.allowedRefs ?? []).join(", "),
      );
      return;
    }

    setName("");
    setDescription("");
    setTargetType("webhook");
    setScopeEnvironmentId("");
    setEnabled(true);
    setTimeoutSeconds("10");
    setWebhookUrl("");
    setWebhookMethod("POST");
    setWebhookAuthMode("none");
    setK8sServerUrl("");
    setK8sCaCertPem("");
    setK8sNamespaces("default");
    setCiProvider("github_actions");
    setCiBaseUrl("https://api.github.com");
    setCiOwner("");
    setCiRepo("");
    setCiProjectId("");
    setCiAllowedWorkflows("");
    setCiAllowedRefs("main");
  }, [editing, open]);

  function buildConfig(): RunbookTargetConfig {
    const parsedTimeout = Number.parseInt(timeoutSeconds, 10);
    const timeout =
      Number.isInteger(parsedTimeout) &&
      parsedTimeout >= 1 &&
      parsedTimeout <= 15
        ? parsedTimeout
        : 10;

    if (targetType === "webhook") {
      return {
        webhook: {
          url: webhookUrl.trim(),
          method: webhookMethod,
          authMode: webhookAuthMode,
          timeoutSeconds: timeout,
        },
      };
    }
    if (targetType === "k8s_api") {
      return {
        k8sApi: {
          serverUrl: k8sServerUrl.trim(),
          caCertPem: k8sCaCertPem.trim(),
          allowedNamespaces: parseListInput(k8sNamespaces),
          timeoutSeconds: timeout,
        },
      };
    }
    return {
      ciPipeline: {
        provider: ciProvider,
        baseUrl: ciBaseUrl.trim(),
        ...(ciProvider === "github_actions"
          ? { owner: ciOwner.trim(), repo: ciRepo.trim() }
          : { projectId: ciProjectId.trim() }),
        ...(parseListInput(ciAllowedWorkflows).length > 0
          ? { allowedWorkflows: parseListInput(ciAllowedWorkflows) }
          : {}),
        ...(parseListInput(ciAllowedRefs).length > 0
          ? { allowedRefs: parseListInput(ciAllowedRefs) }
          : {}),
        timeoutSeconds: timeout,
      },
    };
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    if (!name.trim()) {
      setFormError(t("validation.nameRequired"));
      return;
    }

    setSubmitting(true);
    try {
      const config = buildConfig();
      if (editing) {
        const updated = await updateRunbookTarget(editing.id, {
          name: name.trim(),
          description: description.trim(),
          ...(scopeEnvironmentId
            ? { scopeEnvironmentId: Number(scopeEnvironmentId) }
            : editing.scopeEnvironmentId
              ? { clearScopeEnvironment: true }
              : {}),
          config,
          ...(clearSecret
            ? { clearSecret: true }
            : authSecret.trim()
              ? { authSecret: authSecret.trim() }
              : {}),
          enabled,
        });
        onSaved(updated, "updated");
      } else {
        const created = await createRunbookTarget({
          name: name.trim(),
          targetType,
          description: description.trim() || undefined,
          scopeEnvironmentId: scopeEnvironmentId
            ? Number(scopeEnvironmentId)
            : null,
          config,
          authSecret: authSecret.trim() || undefined,
          enabled,
        });
        onSaved(created, "created");
      }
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
        data-testid="runbook-target-form-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? t("dialog.editTitle") : t("dialog.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("dialog.description")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="rt-name"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.name")}
              </label>
              <Input
                id="rt-name"
                data-testid="target-name-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="rt-type"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.targetType")}
              </label>
              <select
                id="rt-type"
                data-testid="target-type-select"
                value={targetType}
                disabled={submitting || editing !== null}
                onChange={(e) =>
                  setTargetType(e.target.value as RunbookTargetType)
                }
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground disabled:opacity-60"
              >
                <option value="webhook">{t("types.webhook")}</option>
                <option value="k8s_api">{t("types.k8s_api")}</option>
                <option value="ci_pipeline">{t("types.ci_pipeline")}</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="rt-env"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.scopeEnvironment")}
              </label>
              <select
                id="rt-env"
                data-testid="target-env-select"
                value={scopeEnvironmentId}
                onChange={(e) => setScopeEnvironmentId(e.target.value)}
                disabled={submitting}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground"
              >
                <option value="">{t("globalScopeOption")}</option>
                {environments.map((env) => (
                  <option key={env.id} value={String(env.id)}>
                    {env.name} ({env.tier ?? "—"})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="rt-timeout"
                className="text-xs font-medium text-foreground"
              >
                {t("dialog.timeoutSeconds")}
              </label>
              <Input
                id="rt-timeout"
                type="number"
                min={1}
                max={15}
                value={timeoutSeconds}
                onChange={(e) => setTimeoutSeconds(e.target.value)}
                disabled={submitting}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="rt-desc"
              className="text-xs font-medium text-foreground"
            >
              {t("dialog.targetDescription")}
            </label>
            <Input
              id="rt-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={submitting}
            />
          </div>

          {targetType === "webhook" ? (
            <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
              <div className="space-y-1">
                <label
                  htmlFor="rt-wh-url"
                  className="text-xs font-medium text-foreground"
                >
                  {t("dialog.webhookUrl")}
                </label>
                <Input
                  id="rt-wh-url"
                  data-testid="target-webhook-url-input"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://ops-hook.example.com/runbook"
                  className="font-mono text-xs"
                  disabled={submitting}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <select
                  aria-label={t("dialog.webhookMethod")}
                  value={webhookMethod}
                  onChange={(e) =>
                    setWebhookMethod(e.target.value as WebhookMethod)
                  }
                  disabled={submitting}
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                >
                  <option value="POST">POST</option>
                  <option value="PUT">PUT</option>
                  <option value="PATCH">PATCH</option>
                </select>
                <select
                  aria-label={t("dialog.webhookAuthMode")}
                  data-testid="target-webhook-auth-select"
                  value={webhookAuthMode}
                  onChange={(e) =>
                    setWebhookAuthMode(e.target.value as WebhookAuthMode)
                  }
                  disabled={submitting}
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                >
                  <option value="none">{t("authModes.none")}</option>
                  <option value="bearer">{t("authModes.bearer")}</option>
                  <option value="hmac_sha256">
                    {t("authModes.hmac_sha256")}
                  </option>
                </select>
              </div>
            </div>
          ) : null}

          {targetType === "k8s_api" ? (
            <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
              <Input
                aria-label={t("dialog.k8sServerUrl")}
                value={k8sServerUrl}
                onChange={(e) => setK8sServerUrl(e.target.value)}
                placeholder="https://k8s.internal:6443"
                className="font-mono text-xs"
                disabled={submitting}
              />
              <Input
                aria-label={t("dialog.k8sAllowedNamespaces")}
                value={k8sNamespaces}
                onChange={(e) => setK8sNamespaces(e.target.value)}
                placeholder="staging, payments"
                className="font-mono text-xs"
                disabled={submitting}
              />
              <Textarea
                aria-label={t("dialog.k8sCaCertPem")}
                value={k8sCaCertPem}
                onChange={(e) => setK8sCaCertPem(e.target.value)}
                placeholder="-----BEGIN CERTIFICATE-----"
                rows={3}
                className="font-mono text-xs"
                disabled={submitting}
              />
            </div>
          ) : null}

          {targetType === "ci_pipeline" ? (
            <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <select
                  aria-label={t("dialog.ciProvider")}
                  value={ciProvider}
                  onChange={(e) =>
                    setCiProvider(e.target.value as CIPipelineProvider)
                  }
                  disabled={submitting}
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
                >
                  <option value="github_actions">GitHub Actions</option>
                  <option value="gitlab_ci">GitLab CI</option>
                </select>
                <Input
                  aria-label={t("dialog.ciBaseUrl")}
                  value={ciBaseUrl}
                  onChange={(e) => setCiBaseUrl(e.target.value)}
                  placeholder="https://api.github.com"
                  className="font-mono text-xs"
                  disabled={submitting}
                />
              </div>
              {ciProvider === "github_actions" ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    aria-label={t("dialog.ciOwner")}
                    value={ciOwner}
                    onChange={(e) => setCiOwner(e.target.value)}
                    placeholder="owner"
                    disabled={submitting}
                  />
                  <Input
                    aria-label={t("dialog.ciRepo")}
                    value={ciRepo}
                    onChange={(e) => setCiRepo(e.target.value)}
                    placeholder="repo"
                    disabled={submitting}
                  />
                </div>
              ) : (
                <Input
                  aria-label={t("dialog.ciProjectId")}
                  value={ciProjectId}
                  onChange={(e) => setCiProjectId(e.target.value)}
                  placeholder="group/project"
                  disabled={submitting}
                />
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  aria-label={t("dialog.ciWorkflows")}
                  value={ciAllowedWorkflows}
                  onChange={(e) => setCiAllowedWorkflows(e.target.value)}
                  placeholder="deploy.yml"
                  className="font-mono text-xs"
                  disabled={submitting}
                />
                <Input
                  aria-label={t("dialog.ciRefs")}
                  value={ciAllowedRefs}
                  onChange={(e) => setCiAllowedRefs(e.target.value)}
                  placeholder="main, release"
                  className="font-mono text-xs"
                  disabled={submitting}
                />
              </div>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <label
              htmlFor="rt-secret"
              className="text-xs font-medium text-foreground"
            >
              {t("dialog.authSecret")}
            </label>
            <Input
              id="rt-secret"
              data-testid="target-secret-input"
              type="password"
              autoComplete="new-password"
              value={authSecret}
              onChange={(e) => setAuthSecret(e.target.value)}
              placeholder={
                editing
                  ? t("dialog.authSecretEditPlaceholder")
                  : t("dialog.authSecretPlaceholder")
              }
              disabled={submitting || clearSecret}
            />
            <p className="text-[11px] text-muted-foreground">
              {t("dialog.authSecretWriteOnlyHint")}
            </p>
            {editing && editing.hasSecret ? (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={clearSecret}
                  onChange={(e) => setClearSecret(e.target.checked)}
                  disabled={submitting}
                />
                <span>{t("dialog.clearSecret")}</span>
              </label>
            ) : null}
          </div>

          <label className="flex items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              disabled={submitting}
            />
            <span>{t("dialog.enabled")}</span>
          </label>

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
              {t("dialog.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              data-testid="target-form-submit"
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
