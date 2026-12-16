"use client";

import { useState } from "react";
import Link from "@/lib/link";
import { useLocale, useTranslations } from "use-intl";
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Settings,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";

import type { QueryTarget } from "@/types/query-target";
import { QueryAccessRequestDialog } from "@/components/query/query-access-request-dialog";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import {
  credentialStateLabel,
  missingFieldLabel,
  readinessLabelKey,
} from "@/lib/query-target-display";
import { cn } from "@/lib/utils";
import { useAdminRole } from "@/lib/auth-role";

type QueryGovernancePanelProps = {
  target: QueryTarget;
  inline?: boolean;
};

function derivePrimaryBlocker(
  t: (key: string) => string,
  target: QueryTarget,
): string | null {
  if (target.readiness !== "ready") {
    return t(readinessLabelKey(target.readiness));
  }
  if (target.missingFields.length > 0) {
    return missingFieldLabel(t, target.missingFields[0]);
  }
  return null;
}

export function QueryGovernancePanel({
  target,
  inline = false,
}: QueryGovernancePanelProps) {
  const t = useTranslations("queryWorkbench");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const { governance } = target;
  const blocker = derivePrimaryBlocker(t, target);
  const [requestDialogOpen, setRequestDialogOpen] = useState(false);
  const [submittedNotice, setSubmittedNotice] = useState<{
    readonly targetId: number;
    readonly requestId: number;
  } | null>(null);

  const activeAccessGrant = governance.activeAccessGrant;
  const activeExportGrant = governance.activeExportGrant;
  const accessExpiresLabel = activeAccessGrant
    ? formatDateTime(activeAccessGrant.expiresAt, locale)
    : null;
  const exportExpiresLabel = activeExportGrant
    ? formatDateTime(activeExportGrant.expiresAt, locale)
    : null;
  const showSubmittedNotice = submittedNotice?.targetId === target.resourceId;

  return (
    <TooltipProvider>
      <section
        aria-label={t("governance.title")}
        className={cn(
          "flex flex-wrap items-center gap-1.5",
          !inline && "gap-2 border-b border-border bg-muted/20 px-3 py-1.5",
        )}
      >
        {blocker && (
          <Badge
            variant="outline"
            className="gap-1.5 border-rose-600/35 bg-rose-500/10 text-rose-800 dark:text-rose-300"
          >
            <TriangleAlert className="size-3" aria-hidden />
            <span className="sr-only">{t("governance.blocker")}</span>
            {blocker}
          </Badge>
        )}

        <Badge variant="outline" className="text-xs">
          <span className="sr-only">{t("governance.credentialStateLabel")}</span>
          {credentialStateLabel(t, governance.credentialState)}
        </Badge>
        <CredentialStatusSection compact />

        {activeAccessGrant && accessExpiresLabel && (
          <Badge
            variant="outline"
            data-testid="governance-active-access-grant"
            className="gap-1.5 border-emerald-600/35 bg-emerald-500/10 text-xs text-emerald-800 dark:text-emerald-300"
            suppressHydrationWarning
          >
            <ShieldCheck className="size-3 shrink-0" aria-hidden />
            {activeAccessGrant.databaseName
              ? t("governance.activeAccessGrantDb", {
                  database: activeAccessGrant.databaseName,
                  expiresAt: accessExpiresLabel,
                })
              : t("governance.activeAccessGrant", {
                  expiresAt: accessExpiresLabel,
                })}
          </Badge>
        )}

        {activeExportGrant && exportExpiresLabel && (
          <Badge
            variant="outline"
            data-testid="governance-active-export-grant"
            className="gap-1.5 border-sky-600/35 bg-sky-500/10 text-xs text-sky-800 dark:text-sky-300"
            suppressHydrationWarning
          >
            <ShieldCheck className="size-3 shrink-0" aria-hidden />
            {activeExportGrant.databaseName
              ? t("governance.activeExportGrantDb", {
                  database: activeExportGrant.databaseName,
                  expiresAt: exportExpiresLabel,
                })
              : t("governance.activeExportGrant", {
                  expiresAt: exportExpiresLabel,
                })}
          </Badge>
        )}

        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="governance-request-access-trigger"
          className="h-7 gap-1.5 px-2.5 text-xs"
          onClick={() => setRequestDialogOpen(true)}
        >
          <KeyRound className="size-3" aria-hidden />
          {t("governance.requestAccessTrigger")}
        </Button>

        {showSubmittedNotice && (
          <span
            role="status"
            className="inline-flex items-center gap-1.5 text-xs text-emerald-800 dark:text-emerald-300"
          >
            <CheckCircle2 className="size-3 shrink-0" aria-hidden />
            {t("governance.requestSubmitted")}
            <Link
              href="/settings/query-approvals"
              className="font-medium underline underline-offset-2"
            >
              {t("governance.viewApprovals")}
            </Link>
          </span>
        )}

        <Dialog>
          <DialogTrigger
            render={
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`${t("governance.title")} ${t("governance.details")}`}
              />
            }
          >
            {t("governance.details")}
          </DialogTrigger>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>{t("governance.title")}</DialogTitle>
            </DialogHeader>
            {target.readiness === "missing_connection" && target.missingFields.length > 0 && (
              <section>
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  {t("governance.missingFields")}
                </h3>
                <ul className="flex flex-wrap gap-1.5">
                  {target.missingFields.map((field) => (
                    <li
                      key={field}
                      className="rounded-md border border-amber-600/35 bg-amber-500/10 px-2 py-0.5 text-xs text-amber-800 dark:text-amber-300"
                    >
                      {missingFieldLabel(t, field)}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                {t("governance.credentialStateLabel")}
              </h3>
              <p className="text-sm text-muted-foreground">{t("governance.credentialDescription")}</p>
              <div className="mt-1"><CredentialStatusSection /></div>
            </section>
            <section>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                {t("governance.approvalsTitle")}
              </h3>
              <p className="text-sm text-muted-foreground">
                {t("governance.approvalsDescription")}
              </p>
              {activeAccessGrant || activeExportGrant ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {activeAccessGrant && accessExpiresLabel && (
                    <Badge
                      variant="outline"
                      className="gap-1.5 border-emerald-600/35 bg-emerald-500/10 text-xs text-emerald-800 dark:text-emerald-300"
                      suppressHydrationWarning
                    >
                      <ShieldCheck className="size-3 shrink-0" aria-hidden />
                      {activeAccessGrant.databaseName
                        ? t("governance.activeAccessGrantDb", {
                            database: activeAccessGrant.databaseName,
                            expiresAt: accessExpiresLabel,
                          })
                        : t("governance.activeAccessGrant", {
                            expiresAt: accessExpiresLabel,
                          })}
                    </Badge>
                  )}
                  {activeExportGrant && exportExpiresLabel && (
                    <Badge
                      variant="outline"
                      className="gap-1.5 border-sky-600/35 bg-sky-500/10 text-xs text-sky-800 dark:text-sky-300"
                      suppressHydrationWarning
                    >
                      <ShieldCheck className="size-3 shrink-0" aria-hidden />
                      {activeExportGrant.databaseName
                        ? t("governance.activeExportGrantDb", {
                            database: activeExportGrant.databaseName,
                            expiresAt: exportExpiresLabel,
                          })
                        : t("governance.activeExportGrant", {
                            expiresAt: exportExpiresLabel,
                          })}
                    </Badge>
                  )}
                </div>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("governance.noActiveGrants")}
                </p>
              )}
              <div className="mt-2">
                <Link
                  href="/settings/query-approvals"
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  {t("governance.viewApprovals")}
                  <ExternalLink className="size-3" aria-hidden />
                </Link>
              </div>
            </section>
            <section>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                {t("governance.policyChecklist")}
              </h3>
              <PolicyBadges />
            </section>
          </DialogContent>
        </Dialog>

        <QueryAccessRequestDialog
          open={requestDialogOpen}
          onOpenChange={setRequestDialogOpen}
          fixedTarget={target}
          onSubmitted={(created) => {
            setSubmittedNotice({
              targetId: target.resourceId,
              requestId: created.id,
            });
          }}
        />
      </section>
    </TooltipProvider>
  );
}

/**
 * Compact policy badges. Shows blocked policies as red, future as amber,
 * and out-of-scope as secondary. Click/hover for full policy name.
 */
function PolicyBadges() {
  const t = useTranslations("queryWorkbench");

  const policies: { labelKey: string; valueKey: string; tone: "red" | "amber" | "secondary" }[] = [
    { labelKey: "policy.multiStatement", valueKey: "policy.blocked", tone: "red" },
    { labelKey: "policy.ddlDml", valueKey: "policy.blocked", tone: "red" },
    { labelKey: "policy.maxRows", valueKey: "policy.future", tone: "amber" },
    { labelKey: "policy.timeout", valueKey: "policy.future", tone: "amber" },
    { labelKey: "policy.exportPolicy", valueKey: "policy.exportByDisclosurePolicy", tone: "secondary" },
    { labelKey: "policy.adminMode", valueKey: "policy.notInScope", tone: "secondary" },
    { labelKey: "policy.batchQuery", valueKey: "policy.future", tone: "amber" },
  ];

  return (
    <div className="flex flex-wrap gap-1.5">
      {policies.map((policy) => (
        <Tooltip key={policy.labelKey}>
          <TooltipTrigger
            render={
              <Badge
                variant={policy.tone === "secondary" ? "secondary" : "outline"}
                className={cn(
                  "text-xs",
                  policy.tone === "red" && "border-rose-600/35 text-rose-800 dark:text-rose-300",
                  policy.tone === "amber" && "border-amber-600/35 text-amber-800 dark:text-amber-300",
                )}
              />
            }
          >
            {t(policy.labelKey)}
          </TooltipTrigger>
          <TooltipContent side="top" className="text-xs">
            {t(policy.valueKey)}
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

/**
 * Phase 38A: Read-only credential status section for the governance panel.
 * Shows either an admin settings link or a contact administrator message.
 * Never renders credential edit controls. Compact inline layout.
 *
 * Uses the shared `useAdminRole` hook which reads sessionStorage first,
 * then falls back to decoding the bearer token payload.
 */
function CredentialStatusSection({ compact = false }: { compact?: boolean }) {
  const tCred = useTranslations("queryCredentialSettings");
  const isAdmin = useAdminRole();

  if (isAdmin === null) {
    return <span className="text-xs text-muted-foreground" aria-hidden>&nbsp;</span>;
  }

  if (isAdmin) {
    return (
      <a
        href="/settings/query-credentials"
        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
      >
        <Settings className="size-3" aria-hidden />
        {tCred("workbench.adminLink")}
        <ExternalLink className="size-3" aria-hidden />
      </a>
    );
  }

  if (compact) return null;

  return (
    <span className="text-xs text-muted-foreground">
      {tCred("workbench.credentialManagedByAdmin")}
    </span>
  );
}
