"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, ShieldAlert } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { copyToClipboard } from "@/lib/clipboard";
import { formatDateTime } from "@/lib/format";
import type { DBDDLRunnerIssueResponse } from "@/types/sql-execution";

export type DBDDLRunnerTokenModalProps = {
  issued: DBDDLRunnerIssueResponse | null;
  onClose: () => void;
};

/**
 * Ephemeral copy-once reveal modal for newly created or rotated `chdr_*`
 * DDL runner bearer tokens. Token bytes live strictly in React state for the
 * lifetime of this modal and are never written to browser storage.
 */
export function DBDDLRunnerTokenModal({
  issued,
  onClose,
}: DBDDLRunnerTokenModalProps) {
  const t = useTranslations("sqlExecution.settings.runners.tokenModal");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;

  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setCopied(false);
    setCopyError(false);
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [issued]);

  if (!issued) return null;

  async function handleCopy() {
    if (!issued) return;
    setCopyError(false);
    try {
      const ok = await copyToClipboard(issued.token);
      if (ok) {
        setCopied(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopied(false), 2000);
      } else {
        setCopyError(true);
      }
    } catch {
      setCopyError(true);
    }
  }

  return (
    <Dialog
      open={issued !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        data-testid="db-ddl-runner-token-modal"
        className="sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>
            {t("runnerLabel")}: {issued.runner.name} ({issued.runner.runnerKey})
          </DialogDescription>
        </DialogHeader>

        <div
          data-testid="db-ddl-runner-token-warning"
          className="flex items-start gap-2.5 rounded-md border border-amber-500/45 bg-amber-500/12 p-3 text-xs text-amber-950 dark:text-amber-200"
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">{t("warningTitle")}</p>
            <p className="mt-0.5 leading-relaxed">{t("warningDescription")}</p>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 p-3">
            <code
              data-testid="db-ddl-runner-token-value"
              className="flex-1 break-all font-mono text-xs text-foreground select-all"
            >
              {issued.token}
            </code>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="db-ddl-runner-token-copy"
              onClick={() => void handleCopy()}
            >
              {copied ? (
                <Check className="mr-1.5 size-3.5" aria-hidden />
              ) : (
                <Copy className="mr-1.5 size-3.5" aria-hidden />
              )}
              {copied ? t("copied") : t("copyButton")}
            </Button>
          </div>

          {copyError ? (
            <p className="text-xs text-destructive">{t("copyFailed")}</p>
          ) : null}

          {issued.previousTokenExpiresAt ? (
            <p className="text-xs text-muted-foreground">
              {t("graceNotice", {
                time: formatDateTime(issued.previousTokenExpiresAt, locale),
              })}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            type="button"
            data-testid="db-ddl-runner-token-close"
            onClick={onClose}
          >
            {t("closeButton")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
