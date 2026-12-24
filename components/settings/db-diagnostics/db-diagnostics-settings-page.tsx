"use client";

import { lazy, Suspense, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Shield, ShieldCheck } from "lucide-react";
import { useSearchParams } from "react-router";
import { useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { PageHeader } from "@/components/blocks/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminRole } from "@/lib/auth-role";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import Link from "@/lib/link";
import { ApiError } from "@/services/api-client";
import {
  dbDiagnosticsQueryKeys,
  listDBDiagnosticCredentials,
  listDBDiagnosticTargets,
} from "@/services/db-diagnostics";
import { DBDiagCredentialsTab } from "./db-diag-credentials-tab";
import { DBDiagTargetsTab } from "./db-diag-targets-tab";

const DBDiagScoringTab = lazy(() =>
  import("./db-diag-scoring-tab").then((mod) => ({
    default: mod.DBDiagScoringTab,
  })),
);

type SettingsTabId = "credentials" | "targets" | "scoring";

function parseSettingsTab(value: string | null): SettingsTabId {
  if (value === "targets") return "targets";
  if (value === "scoring") return "scoring";
  return "credentials";
}

export function DBDiagnosticsSettingsPage() {
  const t = useTranslations("dbDiagnostics.settings");
  const tErrors = useTranslations("errors");
  const isAdmin = useAdminRole();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlTab = parseSettingsTab(searchParams.get("tab"));

  const [activeTab, setActiveTab] = useState<SettingsTabId>(urlTab);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(urlTab);
  }, [urlTab]);

  function handleSelectTab(nextTab: SettingsTabId) {
    setActiveTab(nextTab);
    const next = new URLSearchParams(searchParams.toString());
    if (nextTab === "credentials") {
      next.delete("tab");
    } else {
      next.set("tab", nextTab);
    }
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }

  const credentialsQuery = useQuery({
    queryKey: dbDiagnosticsQueryKeys.adminCredentials(),
    enabled: isAdmin === true,
    queryFn: ({ signal }) => listDBDiagnosticCredentials({ signal }),
    retry: false,
  });

  const targetsQuery = useQuery({
    queryKey: dbDiagnosticsQueryKeys.adminTargets(),
    enabled: isAdmin === true,
    queryFn: ({ signal }) => listDBDiagnosticTargets({ signal }),
    retry: false,
  });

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
      <div className="space-y-6" data-testid="db-diag-settings-restricted">
        <PageHeader
          eyebrow={t("eyebrow")}
          title={t("title")}
          description={t("description")}
          actions={
            <Link
              href="/settings"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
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

  const credentials = credentialsQuery.data?.items ?? [];
  const targets = targetsQuery.data?.items ?? [];
  const credError = credentialsQuery.isError
    ? credentialsQuery.error instanceof ApiError
      ? controlledErrorCopy(tErrors, credentialsQuery.error)
      : tErrors("unexpected")
    : null;
  const targetError = targetsQuery.isError
    ? targetsQuery.error instanceof ApiError
      ? controlledErrorCopy(tErrors, targetsQuery.error)
      : tErrors("unexpected")
    : null;

  return (
    <div className="space-y-6" data-testid="db-diag-settings-page">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <Link
            href="/settings"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
          >
            <ArrowLeft className="size-3.5" aria-hidden />
            {t("backToSettings")}
          </Link>
        }
      />

      <div
        data-testid="db-diag-vault-note"
        className="flex items-start gap-2.5 rounded-xl border border-primary/30 bg-primary/5 p-3.5 text-xs text-foreground"
      >
        <ShieldCheck
          className="mt-0.5 size-4 shrink-0 text-primary"
          aria-hidden
        />
        <div>
          <p className="font-semibold">{t("vaultNoteTitle")}</p>
          <p className="mt-0.5 text-muted-foreground">
            {t("vaultNoteDescription")}
          </p>
        </div>
      </div>

      {feedback ? (
        <p
          role="status"
          data-testid="db-diag-settings-feedback"
          className="rounded-md border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-800 dark:text-emerald-200"
        >
          {feedback}
        </p>
      ) : null}

      {bannerError ? (
        <p
          role="alert"
          data-testid="db-diag-settings-error"
          className="rounded-md border border-destructive/35 bg-destructive/10 px-4 py-2.5 text-sm text-destructive"
        >
          {bannerError}
        </p>
      ) : null}

      <div
        role="tablist"
        aria-label={t("title")}
        className="flex flex-wrap gap-2 border-b border-border pb-3"
      >
        {(["credentials", "targets", "scoring"] as const).map((tabId) => {
          const selected = activeTab === tabId;
          return (
            <button
              key={tabId}
              type="button"
              role="tab"
              aria-selected={selected}
              data-testid={`db-diag-settings-tab-${tabId}`}
              onClick={() => handleSelectTab(tabId)}
              className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors ${
                selected
                  ? "bg-primary text-primary-foreground"
                  : "border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              {t(`tabs.${tabId}`)}
            </button>
          );
        })}
      </div>

      {activeTab === "credentials" ? (
        <DBDiagCredentialsTab
          credentials={credentials}
          loading={credentialsQuery.isPending}
          errorMessage={credError}
          onFeedback={(msg) => {
            setBannerError(null);
            setFeedback(msg);
          }}
          onError={(msg) => {
            setFeedback(null);
            setBannerError(msg);
          }}
        />
      ) : activeTab === "targets" ? (
        <DBDiagTargetsTab
          targets={targets}
          credentials={credentials}
          loading={targetsQuery.isPending}
          errorMessage={targetError}
          onFeedback={(msg) => {
            setBannerError(null);
            setFeedback(msg);
          }}
          onError={(msg) => {
            setFeedback(null);
            setBannerError(msg);
          }}
        />
      ) : (
        <Suspense
          fallback={
            <div className="space-y-4" data-testid="scoring-tab-suspense">
              <Skeleton className="h-24 w-full rounded-xl" />
              <Skeleton className="h-56 w-full rounded-xl" />
            </div>
          }
        >
          <DBDiagScoringTab
            onFeedback={(msg) => {
              setBannerError(null);
              setFeedback(msg);
            }}
            onError={(msg) => {
              setFeedback(null);
              setBannerError(msg);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
