"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, Shield, ShieldCheck } from "lucide-react";
import { useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { PageHeader } from "@/components/blocks/page-header";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminRole } from "@/lib/auth-role";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import {
  getCompliancePosture,
  listComplianceEvidencePacks,
} from "@/services/compliance";
import type { CompliancePostureWindow } from "@/types/compliance";
import { ComplianceEvidencePackPanel } from "./compliance-evidence-pack-panel";
import { CompliancePostureMatrix } from "./compliance-posture-matrix";

const LEDGER_PAGE_SIZE = 10;

/**
 * Administrator-only SOC2 / ISO 27001 Compliance Audit Center mounted at
 * `/settings/compliance`. Non-admin operators receive a clean restricted state
 * and never issue `/admin/compliance/*` requests.
 */
export function ComplianceCenterPage() {
  const t = useTranslations("complianceCenter");
  const tErrors = useTranslations("errors");
  const isAdmin = useAdminRole();
  const { mfaEnrollmentRequired } = useOperatorSession();
  const queryClient = useQueryClient();

  const [window, setWindow] = useState<CompliancePostureWindow>("30d");
  const [ledgerPage, setLedgerPage] = useState(1);

  const canQuery = isAdmin === true && !mfaEnrollmentRequired;

  const postureQuery = useQuery({
    queryKey: ["admin-compliance-posture", window],
    queryFn: ({ signal }) => getCompliancePosture({ window, signal }),
    enabled: canQuery,
    retry: false,
  });

  const ledgerQuery = useQuery({
    queryKey: ["admin-compliance-evidence-packs", ledgerPage],
    queryFn: ({ signal }) =>
      listComplianceEvidencePacks({
        page: ledgerPage,
        pageSize: LEDGER_PAGE_SIZE,
        signal,
      }),
    enabled: canQuery,
    retry: false,
  });

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2">
      <Link
        href="/settings/security"
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        <ShieldCheck className="size-3.5" aria-hidden />
        {t("openSecuritySettings")}
      </Link>
      <Link
        href="/settings"
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        {t("backToSettings")}
      </Link>
    </div>
  );

  if (isAdmin === null) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="space-y-6" data-testid="compliance-center-restricted">
        <PageHeader
          eyebrow={t("eyebrow")}
          title={t("title")}
          description={t("description")}
          actions={
            <Link
              href="/settings"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              {t("backToSettings")}
            </Link>
          }
        />
        <DetailPanel
          title={t("restrictedTitle")}
          description={t("restrictedDescription")}
        >
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Shield className="size-4 shrink-0" aria-hidden />
            {t("restrictedDescription")}
          </p>
        </DetailPanel>
      </div>
    );
  }

  if (mfaEnrollmentRequired) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow={t("eyebrow")}
          title={t("title")}
          description={t("description")}
          actions={headerActions}
        />
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p>{t("enrollFirstToManage")}</p>
        </div>
      </div>
    );
  }

  const postureErrorMessage = postureQuery.isError
    ? postureQuery.error instanceof ApiError
      ? controlledErrorCopy(tErrors, postureQuery.error)
      : tErrors("unavailable")
    : null;

  const ledgerErrorMessage = ledgerQuery.isError
    ? ledgerQuery.error instanceof ApiError
      ? controlledErrorCopy(tErrors, ledgerQuery.error)
      : tErrors("unavailable")
    : null;

  async function handleExportSuccess() {
    setLedgerPage(1);
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["admin-compliance-evidence-packs"],
      }),
      queryClient.invalidateQueries({
        queryKey: ["admin-compliance-posture"],
      }),
    ]);
  }

  return (
    <div className="space-y-6" data-testid="compliance-center-page">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={headerActions}
      />

      <CompliancePostureMatrix
        window={window}
        onWindowChange={setWindow}
        posture={postureQuery.data}
        isPending={postureQuery.isPending}
        isFetching={postureQuery.isFetching}
        errorMessage={postureErrorMessage}
        onRefresh={() => {
          void postureQuery.refetch();
        }}
      />

      <ComplianceEvidencePackPanel
        ledger={ledgerQuery.data}
        ledgerPending={ledgerQuery.isPending}
        ledgerFetching={ledgerQuery.isFetching}
        ledgerError={ledgerErrorMessage}
        page={ledgerPage}
        onPageChange={setLedgerPage}
        onRefreshLedger={() => {
          void ledgerQuery.refetch();
        }}
        onExportSuccess={handleExportSuccess}
      />
    </div>
  );
}
