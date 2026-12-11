"use client";

import { useState } from "react";
import { AlertTriangle, Check, Copy, KeyRound } from "lucide-react";
import { useTranslations } from "use-intl";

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
import { copyToClipboard } from "@/lib/clipboard";
import type { AlertIntegrationWithSecret } from "@/types/incident";

export type AlertIntegrationSecretDialogProps = {
  revealed: {
    data: AlertIntegrationWithSecret;
    mode: "created" | "rotated";
  } | null;
  onClose: () => void;
};

export function AlertIntegrationSecretDialog({
  revealed,
  onClose,
}: AlertIntegrationSecretDialogProps) {
  const t = useTranslations("alertIntegrations.secretDialog");
  const [copiedField, setCopiedField] = useState<"url" | "secret" | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);

  const integration = revealed?.data.integration;
  const secret = revealed?.data.secret ?? "";
  const origin =
    typeof window !== "undefined" ? window.location.origin : "";
  const fullIntakeUrl = integration ? `${origin}${integration.intakePath}` : "";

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
        data-testid="alert-integration-secret-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="size-4 text-primary" aria-hidden />
            {revealed?.mode === "rotated" ? t("rotatedTitle") : t("createdTitle")}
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
                data-testid="copy-intake-url-button"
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
              data-testid="alert-integration-intake-url"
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
                data-testid="copy-integration-secret-button"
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
              data-testid="alert-integration-revealed-secret"
              className="block w-full break-all rounded-md border border-border bg-muted/50 px-3 py-2 font-mono text-xs text-foreground select-all"
            >
              {secret}
            </code>
          </div>

          {integration ? (
            <div className="rounded-lg border border-border bg-background px-3.5 py-2.5 text-xs text-muted-foreground space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="font-medium text-foreground">
                  {t("authHeaderHint")}
                </span>
                {integration.hmacEnabled ? (
                  <Badge variant="secondary">HMAC-SHA256</Badge>
                ) : null}
              </div>
              <p className="font-mono text-[11px]">
                Authorization: Bearer {secret.slice(0, 12)}...
              </p>
              {integration.hmacEnabled ? (
                <p className="text-[11px]">{t("hmacHint")}</p>
              ) : null}
            </div>
          ) : null}

          <label className="flex items-start gap-2.5 text-sm text-foreground cursor-pointer">
            <input
              type="checkbox"
              className="mt-1"
              data-testid="alert-integration-secret-ack"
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
            data-testid="alert-integration-secret-done"
            onClick={handleDismiss}
          >
            {t("doneButton")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
