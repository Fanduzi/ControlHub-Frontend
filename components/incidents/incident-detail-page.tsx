"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ExternalLink,
  GitCommitHorizontal,
  Lock,
  Radar,
  ServerCog,
} from "lucide-react";
import { useParams } from "react-router";
import { useLocale, useTranslations } from "use-intl";

import ConsoleLoading from "@/app/(console)/loading";
import NotFound from "@/app/not-found";
import { DetailPanel } from "@/components/blocks/detail-panel";
import { PageHeader } from "@/components/blocks/page-header";
import { StatusBadge } from "@/components/blocks/status-badge";
import { useByoaCopilotActions } from "@/components/byoa/byoa-copilot-provider";
import { IncidentAgentHandoffCard } from "@/components/ops/incident-agent-handoff-card";
import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { BlastRadiusSheet } from "@/components/resources/blast-radius-sheet";
import { Badge } from "@/components/ui/badge";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { localizeResourceType } from "@/lib/resource-summary";
import { getIncident } from "@/services/incidents";
import type {
  Incident,
  IncidentDetail,
  PostmortemDraftPrefillPayload,
} from "@/types/incident";
import {
  AlertSeverityBadge,
  AlertStatusBadge,
  getAvailableTransitions,
  IncidentSeverityBadge,
  IncidentStatusBadge,
  isSafeHttpUrl,
  type IncidentTransitionAction,
} from "./incident-badges";
import { IncidentInvestigationsCard } from "./incident-investigations-card";
import { IncidentPostmortemDraftSection } from "./incident-postmortem-draft-section";
import { IncidentPostmortemPanel } from "./incident-postmortem-panel";
import { IncidentRunbooksChangesCard } from "./incident-runbooks-changes-card";
import { IncidentStatusUpdatesPanel } from "./incident-status-updates-panel";
import { IncidentTimelinePanel } from "./incident-timeline-panel";
import { IncidentTransitionDialog } from "./incident-transition-dialog";

const IncidentForensicsCard = lazy(() =>
  import("./incident-forensics-card").then((mod) => ({
    default: mod.IncidentForensicsCard,
  })),
);

export function IncidentDetailView() {
  const t = useTranslations();
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const { id = "" } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const session = useOperatorSession();
  const { openWithContext } = useByoaCopilotActions();

  const isPositiveInt = /^[1-9]\d*$/.test(id);
  const incidentId = isPositiveInt ? Number(id) : NaN;
  const validId = isPositiveInt && Number.isSafeInteger(incidentId);
  const resolvedRole = session.loading ? null : (session.identity?.role ?? null);
  const canMutate = resolvedRole === "admin" || resolvedRole === "editor";
  const isAdmin = resolvedRole === "admin";

  const [transitionTarget, setTransitionTarget] = useState<{
    incident: Incident;
    action: IncidentTransitionAction;
  } | null>(null);
  const [blastRadiusOpen, setBlastRadiusOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [draftPrefill, setDraftPrefill] = useState<
    (PostmortemDraftPrefillPayload & { incidentId: number; nonce: number }) | null
  >(null);
  const [draftWritePending, setDraftWritePending] = useState(false);
  const prefillNonceRef = useRef(0);
  const draftSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraftPrefill(null);
    setDraftWritePending(false);
    setFeedback(null);
  }, [incidentId]);

  const query = useQuery({
    queryKey: ["incident-detail", incidentId],
    enabled: validId,
    queryFn: ({ signal }) => getIncident(incidentId, { signal }),
  });

  if (!validId) return <NotFound />;
  if (query.isError) throw query.error;
  if (query.isPending) return <ConsoleLoading />;
  if (!query.data) return <NotFound />;

  const detail = query.data;
  const { incident, alerts, timeline, resource, owningTeam, deploymentReceipts } =
    detail;
  const transitions = getAvailableTransitions(incident.status);

  async function refreshDetail() {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["incident-detail", incidentId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["incident-forensics", incidentId],
      }),
      queryClient.invalidateQueries({ queryKey: ["incidents"] }),
    ]);
  }

  return (
    <div className="space-y-6" data-testid="incident-detail-page">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <Link
              href="/incidents"
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              {t("navigation.incidents.title")}
            </Link>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <span className="font-mono text-sm text-foreground">
              {incident.incidentKey}
            </span>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <PageHeader
        eyebrow={incident.incidentKey}
        title={incident.title}
        description={
          incident.summary ||
          t("incidents.detail.triggeredAt", {
            time: formatDateTime(incident.triggeredAt, locale),
          })
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <IncidentSeverityBadge severity={incident.severity} />
            <IncidentStatusBadge status={incident.status} />
            {owningTeam ? (
              <Badge variant="outline">{owningTeam.name}</Badge>
            ) : incident.owningTeamName ? (
              <Badge variant="outline">{incident.owningTeamName}</Badge>
            ) : null}
            {incident.environmentTier ? (
              <Badge
                variant={
                  incident.environmentTier === "production"
                    ? "destructive"
                    : "secondary"
                }
              >
                {t.has(
                  `pages.settings.environments.tiers.${incident.environmentTier}`,
                )
                  ? t(
                      `pages.settings.environments.tiers.${incident.environmentTier}`,
                    )
                  : incident.environmentTier}
              </Badge>
            ) : null}
            {canMutate
              ? transitions.map((action) => (
                  <Button
                    key={action}
                    type="button"
                    size="sm"
                    variant={action === "resolve" ? "default" : "outline"}
                    data-testid={`incident-action-${action}`}
                    onClick={() => setTransitionTarget({ incident, action })}
                  >
                    {t(`incidents.actions.${action}`)}
                  </Button>
                ))
              : null}
          </div>
        }
      />

      {feedback ? (
        <p
          role="status"
          className="rounded-md border border-border bg-muted/40 px-4 py-2.5 text-sm text-foreground"
        >
          {feedback}
        </p>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <DetailPanel
          title={t("incidents.detail.correlatedCi.title")}
          description={t("incidents.detail.correlatedCi.description")}
        >
          {!resource ? (
            <p className="text-sm text-muted-foreground">
              {t("incidents.detail.correlatedCi.uncorrelated")}
            </p>
          ) : resource.restricted ? (
            <div
              data-testid="incident-correlated-ci-restricted"
              className="flex items-start gap-2.5 rounded-lg border border-dashed border-border bg-muted/35 p-3.5 text-sm text-muted-foreground"
            >
              <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
              <div>
                <p className="font-medium text-foreground">
                  {t("incidents.restrictedResource")}
                </p>
                <p className="mt-0.5 text-xs">
                  {t("incidents.detail.correlatedCi.restrictedDescription")}
                </p>
              </div>
            </div>
          ) : (
            <div
              data-testid="incident-correlated-ci-card"
              className="space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <ServerCog
                      className="size-4 shrink-0 text-primary"
                      aria-hidden
                    />
                    <Link
                      href={`/resources/${resource.id}`}
                      data-testid="incident-correlated-ci-link"
                      className="font-medium text-foreground underline-offset-4 hover:underline"
                    >
                      {resource.displayName || resource.name || `#${resource.id}`}
                    </Link>
                    {resource.healthStatus ? (
                      <StatusBadge
                        status={resource.healthStatus}
                        tone="health"
                        className="text-[10px]"
                      />
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {[
                      resource.resourceType
                        ? localizeResourceType(resource.resourceType, t)
                        : null,
                      resource.environmentName,
                      resource.ownerName,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="incident-inspect-blast-radius"
                  onClick={() => setBlastRadiusOpen(true)}
                >
                  <Radar className="mr-1.5 size-3.5" aria-hidden />
                  {t("incidents.detail.correlatedCi.inspectBlastRadius")}
                </Button>
              </div>

              {detail.topologySummary ? (
                <p className="text-xs text-muted-foreground">
                  {t("incidents.detail.correlatedCi.topologyNeighbors", {
                    nodes: detail.topologySummary.nodes.length,
                    edges: detail.topologySummary.edges.length,
                  })}
                </p>
              ) : null}
            </div>
          )}
        </DetailPanel>

        <DetailPanel
          title={t("incidents.detail.deployments.title")}
          description={t("incidents.detail.deployments.description")}
        >
          {deploymentReceipts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("incidents.detail.deployments.empty")}
            </p>
          ) : (
            <ul
              data-testid="incident-deployments-list"
              className="divide-y divide-border"
            >
              {deploymentReceipts.map((receipt) => {
                const commitHref = isSafeHttpUrl(receipt.sourceUrl);
                return (
                  <li
                    key={receipt.eventId}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <GitCommitHorizontal
                        className="size-4 shrink-0 text-primary"
                        aria-hidden
                      />
                      <span className="truncate font-mono font-medium text-foreground">
                        {receipt.eventId}
                      </span>
                      <span className="text-muted-foreground">
                        {formatDateTime(receipt.deployedAt, locale)}
                      </span>
                    </div>
                    {commitHref ? (
                      <a
                        href={commitHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        {t("incidents.detail.deployments.commitLink")}
                        <ExternalLink className="size-3" aria-hidden />
                      </a>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </DetailPanel>
      </div>

      <DetailPanel
        title={t("incidents.detail.alerts.title")}
        description={t("incidents.detail.alerts.description")}
      >
        {alerts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("incidents.detail.alerts.empty")}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <Table data-testid="incident-alerts-table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t("incidents.detail.alerts.columns.status")}</TableHead>
                  <TableHead>{t("incidents.detail.alerts.columns.provider")}</TableHead>
                  <TableHead>{t("incidents.detail.alerts.columns.severity")}</TableHead>
                  <TableHead>{t("incidents.detail.alerts.columns.title")}</TableHead>
                  <TableHead>{t("incidents.detail.alerts.columns.firedCount")}</TableHead>
                  <TableHead>{t("incidents.detail.alerts.columns.lastSeen")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {alerts.map((alert) => {
                  const runbookHref = isSafeHttpUrl(alert.runbookUrl);
                  return (
                    <TableRow key={alert.id}>
                      <TableCell>
                        <AlertStatusBadge status={alert.status} />
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">
                          {t(`alertIntegrations.providers.${alert.provider}`)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <AlertSeverityBadge severity={alert.severity} />
                      </TableCell>
                      <TableCell className="max-w-md">
                        <p className="font-medium text-foreground">{alert.title}</p>
                        {alert.summary ? (
                          <p className="line-clamp-2 text-xs text-muted-foreground">
                            {alert.summary}
                          </p>
                        ) : null}
                        {runbookHref ? (
                          <a
                            href={runbookHref}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"
                          >
                            {t("incidents.detail.alerts.runbook")}
                            <ExternalLink className="size-3" aria-hidden />
                          </a>
                        ) : null}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {alert.firedCount}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDateTime(alert.lastSeenAt, locale)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </DetailPanel>

      <Suspense
        fallback={
          <Skeleton
            className="h-44 w-full rounded-xl"
            data-testid="incident-forensics-suspense"
          />
        }
      >
        <IncidentForensicsCard
          key={incident.id}
          incidentId={incident.id}
          incidentKey={incident.incidentKey}
          incidentResourceType={
            resource && !resource.restricted
              ? (resource.resourceType ?? null)
              : null
          }
          canMutate={canMutate}
          injectDisabled={draftWritePending}
          onCaptured={() => refreshDetail()}
          onInjectIntoPostmortemDraft={(payload) => {
            if (draftWritePending) return;
            prefillNonceRef.current += 1;
            setDraftPrefill({
              ...payload,
              incidentId: incident.id,
              nonce: prefillNonceRef.current,
            });
            draftSectionRef.current?.scrollIntoView?.({
              behavior: "smooth",
              block: "start",
            });
          }}
        />
      </Suspense>

      <div className="grid gap-4 xl:grid-cols-2">
        <IncidentRunbooksChangesCard
          incidentId={incident.id}
          suggestedRunbooks={detail.suggestedRunbooks ?? []}
          links={detail.links}
        />
        <IncidentInvestigationsCard
          incidentId={incident.id}
          resourceId={resource && !resource.restricted ? resource.id : null}
          linkedInvestigations={detail.linkedInvestigations}
          canMutate={canMutate}
          onLinked={() => void refreshDetail()}
        />
      </div>

      <IncidentStatusUpdatesPanel
        key={incident.id}
        incidentId={incident.id}
        incidentResourceId={incident.resourceId}
        canMutate={canMutate}
        isAdmin={isAdmin}
        onChanged={() => void refreshDetail()}
      />

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <IncidentTimelinePanel
          incidentId={incident.id}
          timeline={timeline}
          canMutate={canMutate}
          onNoteAdded={() => void refreshDetail()}
        />
        <div className="scroll-mt-20 space-y-4" ref={draftSectionRef}>
          <IncidentPostmortemDraftSection
            key={incident.id}
            incident={incident}
            canMutate={canMutate}
            externalPrefill={
              draftPrefill && draftPrefill.incidentId === incident.id
                ? draftPrefill
                : null
            }
            onWritePendingChange={setDraftWritePending}
            onPromoted={async (updatedIncident) => {
              queryClient.setQueryData<IncidentDetail | null>(
                ["incident-detail", incidentId],
                (prev) => (prev ? { ...prev, incident: updatedIncident } : prev),
              );
              await refreshDetail();
            }}
          />
          <IncidentPostmortemPanel
            key={`${incident.id}:${incident.postmortemUpdatedAt ?? "none"}`}
            incident={incident}
            canMutate={canMutate}
            onSaved={() => void refreshDetail()}
          />
        </div>
      </div>

      <IncidentAgentHandoffCard
        incidentId={incident.id}
        incidentKey={incident.incidentKey}
        title={incident.title}
        severity={incident.severity}
        serviceName={
          resource && !resource.restricted ? resource.name : undefined
        }
        environmentName={
          incident.environmentName ??
          (resource && !resource.restricted
            ? resource.environmentName
            : undefined)
        }
        environmentId={
          incident.scopeEnvironmentId ??
          (resource && !resource.restricted
            ? resource.environmentId
            : undefined)
        }
        blastRadiusCount={
          detail.topologySummary
            ? Math.max(0, detail.topologySummary.nodes.length - 1)
            : undefined
        }
        suggestedRunbookSlugs={(detail.suggestedRunbooks ?? []).map(
          (rb) => rb.slug,
        )}
        origin={
          typeof window !== "undefined" ? window.location.origin : undefined
        }
        onOpenBridgeDrawer={(envelope, promptSnippet) =>
          openWithContext({
            action: "incident_triage",
            envelope,
            initialPrompt: promptSnippet,
          })
        }
      />

      <p className="text-sm">
        <Link
          href="/incidents"
          className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground hover:underline"
        >
          <ArrowLeft className="size-3.5" aria-hidden />
          {t("incidents.detail.backToList")}
        </Link>
      </p>

      <IncidentTransitionDialog
        target={transitionTarget}
        onClose={() => setTransitionTarget(null)}
        onCompleted={(updated, action) => {
          setFeedback(
            t(`incidents.feedback.${action}`, { key: updated.incidentKey }),
          );
          void refreshDetail();
        }}
      />

      {resource && !resource.restricted ? (
        <BlastRadiusSheet
          open={blastRadiusOpen}
          onOpenChange={setBlastRadiusOpen}
          resourceId={resource.id}
          resourceLabel={resource.displayName || resource.name}
        />
      ) : null}
    </div>
  );
}
