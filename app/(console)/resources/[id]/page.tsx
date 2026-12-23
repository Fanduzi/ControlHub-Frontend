import { useQuery } from "@tanstack/react-query";
import { Activity } from "lucide-react";
import { useParams } from "react-router";
import { useLocale, useTranslations } from "use-intl";

import ConsoleLoading from "@/app/(console)/loading";
import ResourceNotFound from "@/app/(console)/resources/[id]/not-found";
import { ActivityTimeline } from "@/components/blocks/activity-timeline";
import { ClusterMembersTable } from "@/components/blocks/cluster-members-table";
import { DbTypeIcon } from "@/components/blocks/db-type-icon";
import { DeployedResourcesCard } from "@/components/blocks/deployed-resources-card";
import { DetailPanel } from "@/components/blocks/detail-panel";
import { PageHeader } from "@/components/blocks/page-header";
import { ResourceRelationPanel } from "@/components/blocks/resource-relation-panel";
import { StatusBadge } from "@/components/blocks/status-badge";
import { TopologyPanel } from "@/components/blocks/topology-panel";
import { DatabaseConsistencyPanel } from "@/components/resources/database-consistency-panel";
import { DatabaseDecisionDeck } from "@/components/resources/database-decision-deck";
import { DatabaseInstanceFactsPanel } from "@/components/resources/database-instance-facts-panel";
import { DatabaseOperatorWorkbench } from "@/components/resources/database-operator-workbench";
import { DatabaseSupportingDetails } from "@/components/resources/database-supporting-details";
import { DeploymentInvestigationPanel } from "@/components/resources/deployment-investigation-panel";
import { HealthEvidence } from "@/components/resources/health-evidence";
import { ResourceArchiveButton } from "@/components/resources/resource-archive-button";
import { ResourceBlastRadiusButton } from "@/components/resources/resource-blast-radius-button";
import { ResourceCompletenessPanel } from "@/components/resources/resource-completeness-panel";
import { ResourceDetailEditButton } from "@/components/resources/resource-detail-edit-button";
import { ResourceProbeConfigCard } from "@/components/resources/resource-probe-config-card";
import { ResourcesBreadcrumbLink } from "@/components/resources/resources-breadcrumb-link";
import { ServiceInvestigationPanel } from "@/components/resources/service-investigation-panel";
import { DBOnboardingHubTrigger } from "@/components/settings/db-onboarding-hub-entry";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import {
  buildClusterConsistency,
  buildInstanceConsistency,
} from "@/lib/database-read-model-consistency";
import { formatDateTime, formatLabel, formatRole } from "@/lib/format";
import {
  buildLocalizedFallbackSummary,
  localizeResourceType,
} from "@/lib/resource-summary";
import { Link } from "@/lib/link";
import { useSearchParams } from "@/lib/router";
import { getResourceViewModel } from "@/lib/view-models";
import {
  getDeploymentInvestigation,
  getServiceInvestigation,
} from "@/services/resources";
import { getResourceTopology } from "@/services/topology";
import { isSupportedDBDiagEngine } from "@/types/db-diagnostics";
import type { GitServiceCatalog, TopologyResponse } from "@/types/resource";

function gitCommitHref(catalog: GitServiceCatalog): string | undefined {
  const { repository, revision } = catalog;
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(revision)) return undefined;
  try {
    const url = new URL(repository);
    if (url.protocol !== "https:" || url.username || url.password) return undefined;
    url.pathname = `${url.pathname.replace(/\/+$/, "")}/commit/${revision}`;
    url.search = "";
    url.hash = "";
    return url.href;
  } catch {
    return undefined;
  }
}

export default function ResourceDetailPage() {
  const localeValue = useLocale();
  const t = useTranslations();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const { id = "" } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const operatorSession = useOperatorSession();

  const isPositiveInt = /^[1-9]\d*$/.test(id);
  const resourceId = isPositiveInt ? Number(id) : NaN;
  const validId = isPositiveInt && Number.isSafeInteger(resourceId);
  const sessionReady = !operatorSession.provided || !operatorSession.loading;
  const includeAuditEvents =
    !operatorSession.provided || operatorSession.identity?.role === "admin";
  const deploymentInvestigationEnabled =
    !operatorSession.provided ||
    operatorSession.features.deploymentInvestigation === true;

  const symptomAtValues = searchParams.getAll("symptomAt");
  const symptomAt =
    symptomAtValues.length === 1 ? symptomAtValues[0] : undefined;
  const deploymentValues = searchParams.getAll("deployment");
  const deployment =
    deploymentValues.length === 1 ? deploymentValues[0] : undefined;

  const query = useQuery({
    queryKey: [
      "resource-detail",
      resourceId,
      symptomAt ?? null,
      deployment ?? null,
      includeAuditEvents,
      deploymentInvestigationEnabled,
    ],
    enabled: validId && sessionReady,
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[1] === resourceId ? previousData : undefined,
    queryFn: async () => {
      const resource = includeAuditEvents
        ? await getResourceViewModel(resourceId)
        : await getResourceViewModel(resourceId, { includeAuditEvents: false });
      if (!resource) {
        return { notFound: true as const };
      }

      const isDatabaseResource =
        resource.resourceType === "database_cluster" ||
        resource.resourceType === "database_instance";
      const isServiceResource = resource.resourceType === "service";

      const [deploymentInvestigation, serviceInvestigationResult, topology] =
        await Promise.all([
          deploymentInvestigationEnabled &&
          isDatabaseResource &&
          symptomAtValues.length <= 1
            ? getDeploymentInvestigation(resource.id, symptomAt).catch(
                () => undefined,
              )
            : Promise.resolve(undefined),
          deploymentInvestigationEnabled &&
          isServiceResource &&
          deploymentValues.length <= 1
            ? getServiceInvestigation(resource.id, deployment).catch(
                () => undefined,
              )
            : Promise.resolve(undefined),
          isDatabaseResource
            ? getResourceTopology(resource.id)
                .then((res) => (res ?? undefined) as TopologyResponse | undefined)
                .catch(() => undefined)
            : Promise.resolve(undefined),
        ]);

      return {
        notFound: false as const,
        resource,
        deploymentInvestigation,
        serviceInvestigationResult,
        topology,
      };
    },
  });

  if (!validId) {
    return <ResourceNotFound />;
  }
  if (query.isError) {
    throw query.error;
  }
  if (query.isPending || !query.data) {
    return <ConsoleLoading />;
  }
  if (query.data.notFound) {
    return <ResourceNotFound />;
  }

  const {
    resource,
    deploymentInvestigation,
    serviceInvestigationResult,
    topology,
  } = query.data;

  const summary = buildLocalizedFallbackSummary(resource, t);
  const profileEntries = Object.entries(resource.profile);
  const completeness = resource.completeness;
  const catalog = resource.gitServiceCatalog;
  const revisionHref = catalog && gitCommitHref(catalog);
  const catalogDependencyIds = catalog
    ? catalog.dependencyResourceIds && catalog.dependencyResourceIds.length > 0
      ? catalog.dependencyResourceIds
      : [catalog.databaseResourceId]
    : [];
  const catalogDependencies = catalogDependencyIds.map((depId) => {
    const relation = resource.relations.find(
      (entry) =>
        entry.direction === "outgoing" &&
        entry.relationType === "depends_on" &&
        entry.relatedResourceId === depId,
    );
    return {
      id: depId,
      label: relation?.relatedResourceName ?? `#${depId}`,
    };
  });
  const isDatabaseResource =
    resource.resourceType === "database_cluster" ||
    resource.resourceType === "database_instance";
  const isDatabaseCluster = resource.resourceType === "database_cluster";
  const isDatabaseInstance = resource.resourceType === "database_instance";

  const clusterConsistency = isDatabaseCluster
    ? buildClusterConsistency({
        resource,
        members: resource.members ?? [],
        topology,
      })
    : null;

  const instanceConsistency = isDatabaseInstance
    ? buildInstanceConsistency({ resource, topology })
    : null;

  return (
    <div className="space-y-6">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <ResourcesBreadcrumbLink label={t("navigation.resources.title")} />
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <span className="text-sm text-muted-foreground">
              {resource.displayName}
            </span>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <PageHeader
        eyebrow={t("pages.resourceDetail.eyebrow")}
        title={resource.displayName}
        description={summary}
        actions={
          <>
            {isDatabaseInstance &&
              !resource.isArchived &&
              isSupportedDBDiagEngine(resource.resourceSubtype) && (
                <Link
                  href={`/databases/${resource.id}/diagnostics`}
                  data-testid="resource-detail-diagnostics-link"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-primary/40 bg-primary/5 px-3 text-sm font-medium text-primary hover:bg-primary/10"
                >
                  <Activity className="size-3.5" aria-hidden />
                  {t("pages.resourceDetail.diagnostics")}
                </Link>
              )}
            {isDatabaseInstance && !resource.isArchived && (
              <DBOnboardingHubTrigger resourceId={resource.id} />
            )}
            <ResourceBlastRadiusButton
              resourceId={resource.id}
              resourceLabel={resource.displayName}
              initialOpen={searchParams.get("blastRadius") === "1"}
            />
            <ResourceArchiveButton resource={resource} />
            <ResourceDetailEditButton resource={resource} />
            {resource.isArchived && (
              <span className="inline-flex items-center rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                {t("common.actions.archived")}
              </span>
            )}
            <StatusBadge status={resource.healthStatus} tone="health" />
            <StatusBadge status={resource.lifecycleStatus} tone="lifecycle" />
            <HealthEvidence resource={resource} locale={locale} />
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
        <DetailPanel
          title={t("pages.resourceDetail.identity.title")}
          description={t("pages.resourceDetail.identity.description")}
        >
          <dl className="grid gap-3 text-sm md:grid-cols-2">
            <div>
              <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                {t("common.fields.resourceType")}
              </dt>
              <dd className="mt-1 font-medium text-foreground">
                {localizeResourceType(resource.resourceType, t)}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                {t("common.fields.resourceSubtype")}
              </dt>
              <dd className="mt-1 font-medium text-foreground">
                {resource.resourceSubtype ? (
                  <span className="inline-flex items-center gap-1.5">
                    {(resource.resourceType === "database_instance" ||
                      resource.resourceType === "database_cluster" ||
                      resource.resourceType === "database_proxy") && (
                      <DbTypeIcon
                        subtype={resource.resourceSubtype}
                        className="size-4"
                      />
                    )}
                    {formatLabel(resource.resourceSubtype)}
                  </span>
                ) : (
                  t("common.notSet")
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                {t("common.fields.environment")}
              </dt>
              <dd className="mt-1 font-medium text-foreground">
                {resource.environmentName}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                {t("common.fields.owner")}
              </dt>
              <dd className="mt-1 font-medium text-foreground">
                {resource.ownerName}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                {t("common.fields.externalId")}
              </dt>
              <dd className="mt-1 break-all font-medium text-foreground">
                {resource.externalId || t("common.notSet")}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                {t("common.fields.lastUpdated")}
              </dt>
              <dd className="mt-1 font-medium text-foreground">
                {formatDateTime(resource.updatedAt, locale)}
              </dd>
            </div>
          </dl>
        </DetailPanel>

        <DetailPanel
          title={t("pages.resourceDetail.labels.title")}
          description={t("pages.resourceDetail.labels.description")}
        >
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {Object.keys(resource.labels).length === 0 ? (
                <span className="text-sm text-muted-foreground">
                  {t("common.notSet")}
                </span>
              ) : (
                Object.entries(resource.labels).map(([key, value]) => (
                  <span
                    key={key}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs text-muted-foreground"
                  >
                    {key}: {value}
                  </span>
                ))
              )}
            </div>
            <div className="rounded-lg border border-border bg-background px-3 py-3">
              <p className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                {t("common.fields.source")}
              </p>
              <p className="mt-1 text-sm font-medium text-foreground">
                {t.has(`common.origins.${resource.source}`)
                  ? t(`common.origins.${resource.source}`)
                  : resource.source}
              </p>
            </div>
          </div>
        </DetailPanel>
      </div>

      {catalog && (
        <DetailPanel title={t("pages.resourceDetail.gitCatalog.title")}>
          {catalog.missingSince && (
            <p className="mb-3 text-sm font-medium text-foreground">
              {t("pages.resourceDetail.gitCatalog.missing", {
                time: formatDateTime(catalog.missingSince, locale),
              })}
            </p>
          )}
          <dl className="grid gap-4 text-sm md:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">
                {t("pages.resourceDetail.gitCatalog.revision")}
              </dt>
              <dd className="break-all font-mono">
                {revisionHref ? (
                  <a className="underline underline-offset-4" href={revisionHref}>
                    {catalog.revision}
                  </a>
                ) : (
                  catalog.revision
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                {t("pages.resourceDetail.gitCatalog.team")}
              </dt>
              <dd className="break-words font-medium">
                {catalog.declaredTeam}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                {catalogDependencies.length > 1
                  ? t("pages.resourceDetail.gitCatalog.dependencies")
                  : t("pages.resourceDetail.gitCatalog.database")}
              </dt>
              <dd className="flex flex-wrap gap-x-3 gap-y-1">
                {catalogDependencies.map((dep, index) => (
                  <Link
                    key={`${dep.id}-${index}`}
                    className="underline underline-offset-4"
                    href={`/resources/${dep.id}`}
                  >
                    {dep.label}
                  </Link>
                ))}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                {t("pages.resourceDetail.gitCatalog.lastAttempt")}
              </dt>
              <dd className="font-medium">
                {t(
                  `pages.resourceDetail.gitCatalog.results.${catalog.lastAttemptResult}`,
                )}{" "}
                ·{" "}
                <time dateTime={catalog.lastAttemptAt}>
                  {formatDateTime(catalog.lastAttemptAt, locale)}
                </time>
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                {t("pages.resourceDetail.gitCatalog.lastSuccess")}
              </dt>
              <dd className="font-medium">
                <time dateTime={catalog.lastSuccessAt}>
                  {formatDateTime(catalog.lastSuccessAt, locale)}
                </time>
              </dd>
            </div>
          </dl>
        </DetailPanel>
      )}

      <ResourceProbeConfigCard
        key={resource.id}
        resourceId={resource.id}
        resourceType={resource.resourceType}
        environmentId={resource.environmentId}
        isArchived={resource.isArchived}
      />

      {completeness && (
        <ResourceCompletenessPanel completeness={completeness} />
      )}

      {deploymentInvestigation && (
        <DeploymentInvestigationPanel
          investigation={deploymentInvestigation}
          environment={resource.environmentName}
          locale={locale}
        />
      )}

      {serviceInvestigationResult && (
        <ServiceInvestigationPanel
          investigation={serviceInvestigationResult}
          environment={resource.environmentName}
          locale={locale}
        />
      )}

      {isDatabaseResource && (
        <DatabaseDecisionDeck
          resource={resource}
          members={resource.members ?? []}
          recentAudits={resource.recentAudits ?? []}
        />
      )}

      {resource.resourceType === "database_cluster" && (
        <DetailPanel
          title={t("pages.resourceDetail.clusterMembers.title")}
          description={t("pages.resourceDetail.clusterMembers.description")}
        >
          <ClusterMembersTable members={resource.members ?? []} />
        </DetailPanel>
      )}

      {isDatabaseResource && (
        <DetailPanel
          title={t("topology.title")}
          description={t("topology.description")}
          className="xl:col-span-2"
        >
          <div data-resource-topology-surface="prominent">
            <TopologyPanel
              key={`${resource.id}:${resource.isArchived}`}
              resourceId={resource.id}
              urlSync
              initialTopology={topology}
            />
          </div>
        </DetailPanel>
      )}

      {isDatabaseCluster && clusterConsistency ? (
        <DatabaseConsistencyPanel scope="cluster" result={clusterConsistency} />
      ) : null}

      {isDatabaseInstance && instanceConsistency ? (
        <DatabaseInstanceFactsPanel result={instanceConsistency} />
      ) : null}

      {isDatabaseResource && (
        <DatabaseOperatorWorkbench
          resource={resource}
          members={resource.members ?? []}
          clusterInfo={resource.clusterInfo}
          recentAudits={resource.recentAudits}
        />
      )}

      {resource.resourceType === "database_cluster" &&
        resource.profileSummary && (
          <DetailPanel
            title={t("pages.resourceDetail.operatorSummary.title")}
            description={t("pages.resourceDetail.operatorSummary.description")}
          >
            <dl className="grid gap-3 text-sm md:grid-cols-3">
              {resource.profileSummary.nodeCount != null && (
                <div>
                  <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                    {t("common.fields.nodes")}
                  </dt>
                  <dd className="mt-1 text-2xl font-semibold text-foreground">
                    {resource.profileSummary.nodeCount}
                  </dd>
                </div>
              )}
              {resource.profileSummary.engine && (
                <div>
                  <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                    {t("common.fields.engine")}
                  </dt>
                  <dd className="mt-1 font-medium text-foreground">
                    {resource.profileSummary.engine}
                  </dd>
                </div>
              )}
              {resource.profileSummary.version && (
                <div>
                  <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                    {t("profileFields.version")}
                  </dt>
                  <dd className="mt-1 font-mono text-sm font-medium text-foreground">
                    {resource.profileSummary.version}
                  </dd>
                </div>
              )}
            </dl>
          </DetailPanel>
        )}

      {resource.resourceType === "host" && (
        <DetailPanel
          title={t("pages.resourceDetail.deployedResources.title")}
          description={t("pages.resourceDetail.deployedResources.description")}
        >
          <DeployedResourcesCard relations={resource.relations} />
        </DetailPanel>
      )}

      {resource.isArchived && (
        <DetailPanel title={t("archive.metadataTitle")} description="">
          <dl className="grid gap-3 text-sm md:grid-cols-3">
            <div>
              <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                {t("common.fields.archivedAt")}
              </dt>
              <dd className="mt-1 font-medium text-foreground">
                {resource.archivedAt
                  ? formatDateTime(resource.archivedAt, locale)
                  : t("common.notSet")}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                {t("common.fields.archivedBy")}
              </dt>
              <dd className="mt-1 font-medium text-foreground">
                {resource.archivedBy || t("common.notSet")}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                {t("common.fields.archiveReason")}
              </dt>
              <dd className="mt-1 font-medium text-foreground">
                {resource.archiveReason || t("common.notSet")}
              </dd>
            </div>
          </dl>
        </DetailPanel>
      )}

      {isDatabaseResource ? (
        <DatabaseSupportingDetails
          primary={
            <DetailPanel
              title={t("pages.resourceDetail.profile.title")}
              description={t("pages.resourceDetail.profile.description")}
            >
              <div data-resource-profile-surface="supporting">
                {profileEntries.length ? (
                  <dl className="grid gap-3 md:grid-cols-2">
                    {profileEntries.map(([key, value]) => (
                      <div
                        key={key}
                        className="rounded-lg border border-border bg-background px-3 py-3"
                      >
                        <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                          {t.has(`profileFields.${key}`)
                            ? t(`profileFields.${key}`)
                            : formatLabel(key)}
                        </dt>
                        <dd className="mt-1 text-sm font-medium text-foreground">
                          {key === "role" && typeof value === "string"
                            ? formatRole(value, t)
                            : value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {t("common.notSet")}
                  </p>
                )}
              </div>
            </DetailPanel>
          }
          secondary={
            <DetailPanel
              title={t("pages.resourceDetail.relations.title")}
              description={t("pages.resourceDetail.relations.description")}
            >
              <ResourceRelationPanel
                relations={resource.relations}
                resourceId={resource.id}
                resourceType={resource.resourceType}
                environmentId={resource.environmentId}
              />
            </DetailPanel>
          }
          fullWidth={
            <DetailPanel
              title={t("pages.resourceDetail.audit.title")}
              description={t("pages.resourceDetail.audit.description")}
            >
              <ActivityTimeline events={resource.auditEvents} locale={locale} />
            </DetailPanel>
          }
        />
      ) : (
        <>
          <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
            <DetailPanel
              title={t("pages.resourceDetail.profile.title")}
              description={t("pages.resourceDetail.profile.description")}
            >
              <div data-resource-profile-surface="supporting">
                {profileEntries.length ? (
                  <dl className="grid gap-3 md:grid-cols-2">
                    {profileEntries.map(([key, value]) => (
                      <div
                        key={key}
                        className="rounded-lg border border-border bg-background px-3 py-3"
                      >
                        <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                          {t.has(`profileFields.${key}`)
                            ? t(`profileFields.${key}`)
                            : formatLabel(key)}
                        </dt>
                        <dd className="mt-1 text-sm font-medium text-foreground">
                          {key === "role" && typeof value === "string"
                            ? formatRole(value, t)
                            : value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {t("common.notSet")}
                  </p>
                )}
              </div>
            </DetailPanel>

            <DetailPanel
              title={t("pages.resourceDetail.relations.title")}
              description={t("pages.resourceDetail.relations.description")}
            >
              <ResourceRelationPanel
                relations={resource.relations}
                resourceId={resource.id}
                resourceType={resource.resourceType}
                environmentId={resource.environmentId}
              />
            </DetailPanel>
          </div>

          <DetailPanel
            title={t("topology.title")}
            description={t("topology.description")}
            className="xl:col-span-2"
          >
            <div data-resource-topology-surface="prominent">
              <TopologyPanel
                key={`${resource.id}:${resource.isArchived}`}
                resourceId={resource.id}
                urlSync
              />
            </div>
          </DetailPanel>

          <DetailPanel
            title={t("pages.resourceDetail.audit.title")}
            description={t("pages.resourceDetail.audit.description")}
          >
            <ActivityTimeline events={resource.auditEvents} locale={locale} />
          </DetailPanel>
        </>
      )}
    </div>
  );
}
