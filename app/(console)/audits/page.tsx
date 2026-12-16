import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useTranslations } from "use-intl";

import ConsoleLoading from "@/app/(console)/loading";
import { AuditTable } from "@/components/audits/audit-table";
import { PageHeader } from "@/components/blocks/page-header";
import { useOptionalEnvironment } from "@/components/providers/environment-provider";
import { resolveEnvironmentSlugToId } from "@/lib/environment-params";
import { parseAuditListSearchParams } from "@/lib/list-page-search-params";
import {
  ENVIRONMENT_STORAGE_KEY,
  parseEnvironmentId,
  readStoredEnvironmentId,
} from "@/lib/preferences";
import { useSearchParams } from "@/lib/router";
import { readCookieValue, searchParamsToRecord } from "@/lib/search-params";
import { listAuditEventViewModels } from "@/lib/view-models";
import { ApiError } from "@/services/api-client";

export default function AuditsPage() {
  const t = useTranslations();
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();
  const envContext = useOptionalEnvironment();
  const activeEnvironmentId = envContext
    ? envContext.currentEnvironmentId
    : (readStoredEnvironmentId() ??
      parseEnvironmentId(readCookieValue(ENVIRONMENT_STORAGE_KEY)));

  const query = useQuery({
    queryKey: ["audits", queryString, activeEnvironmentId],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const parsedParams = await parseAuditListSearchParams(
        Promise.resolve(searchParamsToRecord(new URLSearchParams(queryString))),
      );
      const persistedEnvironmentId = parsedParams.environmentSlug
        ? null
        : activeEnvironmentId;
      const params = await resolveEnvironmentSlugToId(
        persistedEnvironmentId === null
          ? parsedParams
          : { ...parsedParams, environmentId: persistedEnvironmentId },
      );

      if (!params) {
        return {
          forbidden: false as const,
          events: [],
          environmentId: null as number | null,
          targetResourceId: null as number | null,
          pageInfo: {
            page: parsedParams.page ?? 1,
            pageSize: parsedParams.pageSize ?? 10,
            totalItems: 0,
            totalPages: 0,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        };
      }

      try {
        const { items: events, pageInfo } =
          await listAuditEventViewModels(params);
        return {
          forbidden: false as const,
          events,
          environmentId: params.environmentId ?? null,
          targetResourceId: params.targetResourceId ?? null,
          pageInfo,
        };
      } catch (error) {
        // Audit reads are admin-only server-side. Editors who reach this
        // route directly get a localized forbidden notice instead of the
        // generic backend-down error boundary.
        if (error instanceof ApiError && error.status === 403) {
          return { forbidden: true as const };
        }
        throw error;
      }
    },
  });

  if (query.isError) {
    throw query.error;
  }
  if (query.isPending || !query.data) {
    return <ConsoleLoading />;
  }

  if (query.data.forbidden) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow={t("pages.audits.eyebrow")}
          title={t("pages.audits.title")}
          description={t("pages.audits.description")}
        />
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-5">
          <p className="text-sm font-medium text-destructive">
            {t("errors.title")}
          </p>
          <p className="mt-1 text-sm text-destructive/80">
            {t("errors.forbidden")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("pages.audits.eyebrow")}
        title={t("pages.audits.title")}
        description={t("pages.audits.description")}
      />
      <AuditTable
        events={query.data.events}
        pageInfo={query.data.pageInfo}
        environmentId={query.data.environmentId}
        targetResourceId={query.data.targetResourceId}
      />
    </div>
  );
}
