"use client";

import { useState } from "react";
import { AlertTriangle, Check, Copy, KeyRound } from "lucide-react";
import { useTranslations } from "use-intl";

import { CiProviderBadge } from "@/components/ops/integration-provider-badges";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { copyToClipboard } from "@/lib/clipboard";
import type { CIIntegrationWithSecret } from "@/types/ci-integration";

export type CiIntegrationSecretDialogProps = {
  revealed: CIIntegrationWithSecret | null;
  onClose: () => void;
};

export function CiIntegrationSecretDialog({
  revealed,
  onClose,
}: CiIntegrationSecretDialogProps) {
  const t = useTranslations("ciIntegrations.secretDialog");
  const [copiedField, setCopiedField] = useState<"url" | "secret" | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);

  const integration = revealed?.integration;
  const secret = revealed?.secret ?? "";
  const origin =
    typeof window !== "undefined" ? window.location.origin : "";
  const fullIntakeUrl = integration
    ? `${origin}/api/v1/ci-webhooks/${integration.integrationKey}`
    : "";

  async function handleCopy(field: "url" | "secret", value: string) {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedField(field);
      setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 2000);
    }
  }

  function handleDismiss() {
    setAcknowledged(false);
    setCopiedField(null);
    onClose();
  }

  return (
    <Dialog
      open={revealed !== null}
      onOpenChange={(open) => {
        if (!open && acknowledged) {
          handleDismiss();
        }
      }}
    >
      <DialogContent
        showCloseButton={false}
        data-testid="ci-integration-secret-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-4 text-primary" aria-hidden />
            {t("title")}
          </DialogTitle>
          <DialogDescription>
            {integration
              ? t("description", { name: integration.name })
              : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-3 text-xs text-foreground"
          >
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
              aria-hidden
            />
            <p>{t("onceWarning")}</p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
                {t("intakeUrlLabel")}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="copy-ci-intake-url-button"
                onClick={() => void handleCopy("url", fullIntakeUrl)}
              >
                {copiedField === "url" ? (
                  <>
                    <Check className="mr-1.5 size-3.5" aria-hidden />
                    {t("copied")}
                  </>
                ) : (
                  <>
                    <Copy className="mr-1.5 size-3.5" aria-hidden />
                    {t("copy")}
                  </>
                )}
              </Button>
            </div>
            <code
              data-testid="ci-integration-intake-url"
              className="block w-full break-all rounded-md border border-border bg-muted/50 px-3 py-2 font-mono text-xs text-foreground select-all"
            >
              {fullIntakeUrl}
            </code>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
                {t("secretLabel")}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="copy-ci-secret-button"
                onClick={() => void handleCopy("secret", secret)}
              >
                {copiedField === "secret" ? (
                  <>
                    <Check className="mr-1.5 size-3.5" aria-hidden />
                    {t("copied")}
                  </>
                ) : (
                  <>
                    <Copy className="mr-1.5 size-3.5" aria-hidden />
                    {t("copy")}
                  </>
                )}
              </Button>
            </div>
            <code
              data-testid="ci-integration-revealed-secret"
              className="block w-full break-all rounded-md border border-border bg-muted/50 px-3 py-2 font-mono text-xs text-foreground select-all"
            >
              {secret}
            </code>
          </div>

          {integration ? (
            <div className="rounded-lg border border-border bg-background px-3.5 py-2.5 text-xs text-muted-foreground space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="font-medium text-foreground">
                  {t("authHintTitle")}
                </span>
                <CiProviderBadge provider={integration.provider} />
              </div>
              <p className="text-[11px]">
                {t(`providerHints.${integration.provider}`)}
              </p>
            </div>
          ) : null}

          <label className="flex items-start gap-2.5 text-sm text-foreground cursor-pointer">
            <input
              type="checkbox"
              className="mt-1"
              data-testid="ci-integration-secret-ack"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
            />
            <span>{t("acknowledgeCheckbox")}</span>
          </label>
        </div>

        <DialogFooter>
          <Button
            type="button"
            disabled={!acknowledged}
            data-testid="ci-integration-secret-done"
            onClick={handleDismiss}
          >
            {t("doneButton")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
