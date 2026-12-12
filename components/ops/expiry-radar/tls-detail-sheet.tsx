"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Lock,
  ShieldAlert,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import type { ExpiryRadarItem } from "@/types/expiry-radar";

export type TlsDetailSheetProps = {
  item: ExpiryRadarItem | null;
  onClose: () => void;
};

export function TlsDetailSheet({ item, onClose }: TlsDetailSheetProps) {
  const t = useTranslations("expiryRadar");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const [copied, setCopied] = useState(false);

  const tls = item?.tls;

  async function handleCopyFingerprint() {
    if (!tls?.fingerprintSha256 || typeof navigator === "undefined") return;
    try {
      await navigator.clipboard.writeText(tls.fingerprintSha256);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard permission errors cleanly
    }
  }

  return (
    <Sheet
      open={item !== null && Boolean(tls)}
      onOpenChange={(open) => {
        if (!open) {
          setCopied(false);
          onClose();
        }
      }}
    >
      <SheetContent
        data-testid="expiry-tls-detail-sheet"
        className="flex flex-col gap-4 overflow-y-auto p-6"
      >
        <SheetHeader className="p-0 pr-8">
          <SheetTitle className="flex flex-wrap items-center gap-2">
            <span>{t("tlsDrawer.title")}</span>
            {item ? (
              <Badge variant="outline" className="font-mono text-xs">
                {item.displayName}
              </Badge>
            ) : null}
          </SheetTitle>
          <SheetDescription>{t("tlsDrawer.description")}</SheetDescription>
        </SheetHeader>

        {item && tls ? (
          <div className="space-y-4">
            <div
              data-testid="expiry-tls-chain-banner"
              className={`flex items-start gap-2.5 rounded-lg border p-3.5 text-sm ${
                tls.scanStatus === "ok" && tls.chainVerified
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                  : "border-destructive/40 bg-destructive/10 text-destructive"
              }`}
            >
              {tls.scanStatus === "ok" && tls.chainVerified ? (
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
              ) : (
                <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              )}
              <div className="space-y-1">
                <p className="font-medium">
                  {tls.scanStatus === "error"
                    ? t("tlsStatus.scanError")
                    : tls.chainVerified
                      ? t("tlsStatus.verified")
                      : t("tlsStatus.unverified")}
                </p>
                {tls.lastError ? (
                  <p
                    data-testid="expiry-tls-last-error"
                    className="text-xs"
                  >
                    {t("tlsDrawer.lastError", {
                      error: t.has(`tlsErrors.${tls.lastError}`)
                        ? t(`tlsErrors.${tls.lastError}`)
                        : tls.lastError,
                    })}
                  </p>
                ) : null}
              </div>
            </div>

            <dl className="grid gap-3 text-xs sm:grid-cols-2">
              <div className="rounded-lg border border-border bg-card p-3">
                <dt className="text-muted-foreground">
                  {t("tlsDrawer.fields.subjectCn")}
                </dt>
                <dd
                  data-testid="expiry-tls-subject-cn"
                  className="mt-1 break-all font-mono font-medium text-foreground"
                >
                  {tls.subjectCn || "—"}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-card p-3">
                <dt className="text-muted-foreground">
                  {t("tlsDrawer.fields.issuerCn")}
                </dt>
                <dd
                  data-testid="expiry-tls-issuer-cn"
                  className="mt-1 break-all font-mono font-medium text-foreground"
                >
                  {tls.issuerCn || "—"}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-card p-3">
                <dt className="text-muted-foreground">
                  {t("tlsDrawer.fields.endpoint")}
                </dt>
                <dd className="mt-1 break-all font-mono font-medium text-foreground">
                  {tls.targetHost}:{tls.port}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-card p-3">
                <dt className="text-muted-foreground">
                  {t("tlsDrawer.fields.serverName")}
                </dt>
                <dd className="mt-1 break-all font-mono font-medium text-foreground">
                  {tls.serverName || "—"}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-card p-3">
                <dt className="text-muted-foreground">
                  {t("tlsDrawer.fields.tlsVersion")}
                </dt>
                <dd
                  data-testid="expiry-tls-version"
                  className="mt-1 font-mono font-medium text-foreground"
                >
                  {tls.tlsVersion || "—"}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-card p-3">
                <dt className="text-muted-foreground">
                  {t("tlsDrawer.fields.scanStatus")}
                </dt>
                <dd className="mt-1 font-medium text-foreground">
                  {t(`tlsScanStatuses.${tls.scanStatus}`)}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-card p-3">
                <dt className="text-muted-foreground">
                  {t("tlsDrawer.fields.notBefore")}
                </dt>
                <dd className="mt-1 font-mono text-foreground">
                  {tls.notBefore && Number.isFinite(Date.parse(tls.notBefore))
                    ? formatDateTime(tls.notBefore, locale)
                    : "—"}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-card p-3">
                <dt className="text-muted-foreground">
                  {t("tlsDrawer.fields.expiresAt")}
                </dt>
                <dd className="mt-1 font-mono text-foreground">
                  {Number.isFinite(Date.parse(item.expiresAt))
                    ? formatDateTime(item.expiresAt, locale)
                    : t("countdown.unknown")}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-card p-3">
                <dt className="text-muted-foreground">
                  {t("tlsDrawer.fields.serialHex")}
                </dt>
                <dd className="mt-1 break-all font-mono text-foreground">
                  {tls.serialHex || "—"}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-card p-3">
                <dt className="text-muted-foreground">
                  {t("tlsDrawer.fields.scannedAt")}
                </dt>
                <dd className="mt-1 font-mono text-foreground">
                  {Number.isFinite(Date.parse(tls.scannedAt))
                    ? formatDateTime(tls.scannedAt, locale)
                    : "—"}
                </dd>
              </div>
              <div className="rounded-lg border border-border bg-card p-3 sm:col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">
                    {t("tlsDrawer.fields.fingerprintSha256")}
                  </dt>
                  {tls.fingerprintSha256 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs"
                      onClick={() => void handleCopyFingerprint()}
                    >
                      {copied ? (
                        <>
                          <Check className="mr-1 size-3" aria-hidden />
                          {t("tlsDrawer.copied")}
                        </>
                      ) : (
                        <>
                          <Copy className="mr-1 size-3" aria-hidden />
                          {t("tlsDrawer.copy")}
                        </>
                      )}
                    </Button>
                  ) : null}
                </div>
                <dd
                  data-testid="expiry-tls-fingerprint"
                  className="mt-1 break-all font-mono text-foreground"
                >
                  {tls.fingerprintSha256 || "—"}
                </dd>
              </div>
            </dl>

            <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/35 p-3 text-xs text-muted-foreground">
              <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>{t("tlsDrawer.zeroSecretNotice")}</span>
            </div>

            {!tls.chainVerified && tls.scanStatus === "ok" ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span>{t("tlsDrawer.unverifiedGuidance")}</span>
              </div>
            ) : null}
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
