"use client";

import { useEffect, useMemo, useState } from "react";
import { useAdminRole } from "@/lib/auth-role";
import Link from "@/lib/link";
import { useLocale, useTranslations } from "use-intl";

import { ActivityTimeline } from "@/components/blocks/activity-timeline";
import { DbTypeIcon } from "@/components/blocks/db-type-icon";
import { DetailPanel } from "@/components/blocks/detail-panel";
import { ResourceRelationPanel } from "@/components/blocks/resource-relation-panel";
import { StatusBadge } from "@/components/blocks/status-badge";
import { TopologyPanel } from "@/components/blocks/topology-panel";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBanner } from "@/components/motion/status-banner";
import { useLatchedValue } from "@/hooks/use-latched-value";
import { formatDateTime, formatLabel } from "@/lib/format";
import { ApiError } from "@/services/api-client";
import {
  buildLocalizedFallbackSummary,
  localizeResourceType,
} from "@/lib/resource-summary";
import type {
  ResourceDetailViewModel,
  ResourceListViewModel,
} from "@/types/view-models";
import {
  clearResourceOverride,
  getEffectiveValues,
  setResourceOverride,
} from "@/services/resources";
import type {
  EffectiveValue,
  EffectiveValuesResponse,
  ResourceOverrideField,
} from "@/types/resource";

import { EditResourceSheet } from "./edit-resource-sheet";
import { ResourceArchiveButton } from "./resource-archive-button";
import { ResourceCompletenessPanel } from "./resource-completeness-panel";
import { HealthEvidence } from "./health-evidence";

type ResourceDetailSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resource: ResourceListViewModel | ResourceDetailViewModel | null;
  loading?: boolean;
  loadError?: boolean;
  onRetryLoad?: () => void;
  onArchiveChange?: () => void;
};

function hasDetailData(
  resource: ResourceListViewModel | ResourceDetailViewModel,
): resource is ResourceDetailViewModel {
  return (
    "profile" in resource &&
    "relations" in resource &&
    "auditEvents" in resource
  );
}

const overrideFields: ResourceOverrideField[] = [
  "displayName",
  "lifecycleStatus",
  "healthStatus",
];

function isOverrideField(key: string): key is ResourceOverrideField {
  return overrideFields.includes(key as ResourceOverrideField);
}

function overrideDrafts(values: EffectiveValuesResponse["values"]) {
  return Object.fromEntries(
    overrideFields.map((field) => [
      field,
      values[field]?.value == null ? "" : String(values[field].value),
    ]),
  ) as Partial<Record<ResourceOverrideField, string>>;
}

function errorText(
  error: unknown,
  translate: ReturnType<typeof useTranslations>,
) {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "resource_conflict":
        return translate("mutations.errors.resourceConflict");
      case "unauthorized":
        return translate("mutations.errors.unauthorized");
      case "resource_not_found":
        return translate("mutations.errors.notFound");
      case "validation_failed":
        return translate("mutations.errors.validation");
      default:
        return translate("mutations.errors.backend");
    }
  }
  return translate("mutations.errors.unknown");
}

export function ResourceDetailSheet({
  open,
  onOpenChange,
  resource,
  loading = false,
  loadError = false,
  onRetryLoad,
  onArchiveChange,
}: ResourceDetailSheetProps) {
  const liveView = useMemo(
    () => (resource ? { resource, loading, loadError } : null),
    [resource, loading, loadError],
  );
  const [latchedView, clearLatchedView] = useLatchedValue(liveView, open);
  const activeResource = latchedView?.resource ?? null;
  const activeLoading = open ? loading : (latchedView?.loading ?? false);
  const activeLoadError = open ? loadError : (latchedView?.loadError ?? false);
  const t = useTranslations();
  const locale = useLocale();
  const [editOpen, setEditOpen] = useState(false);
  const [effectiveValues, setEffectiveValues] = useState<
    EffectiveValuesResponse["values"]
  >({});
  const [overrideDraft, setOverrideDraft] = useState<
    Partial<Record<ResourceOverrideField, string>>
  >({});
  const [effectiveLoading, setEffectiveLoading] = useState(false);
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [overrideBusy, setOverrideBusy] = useState<ResourceOverrideField | null>(null);
  const isAdmin = useAdminRole();
  const resourceId = resource?.id;

  const loadKey = open && resourceId !== undefined ? resourceId : null;
  const [prevLoadKey, setPrevLoadKey] = useState<number | null>(null);
  if (prevLoadKey !== loadKey) {
    setPrevLoadKey(loadKey);
    if (loadKey !== null) {
      setEffectiveLoading(true);
      setOverrideError(null);
      setEffectiveValues({});
    }
  }

  useEffect(() => {
    if (!open || resourceId === undefined) return undefined;

    let cancelled = false;

    Promise.resolve(getEffectiveValues(resourceId))
      .then((response) => {
        if (!cancelled && response) {
          setEffectiveValues(response.values);
          setOverrideDraft(overrideDrafts(response.values));
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) setOverrideError(errorText(error, t));
      })
      .finally(() => {
        if (!cancelled) setEffectiveLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, resourceId, t]);

  async function refreshEffectiveValues() {
    const response = await getEffectiveValues(resourceId as number);
    setEffectiveValues(response.values);
    setOverrideDraft(overrideDrafts(response.values));
  }

  async function saveOverride(field: ResourceOverrideField) {
    setOverrideBusy(field);
    setOverrideError(null);
    try {
      await setResourceOverride(
        resourceId as number,
        field,
        overrideDraft[field] ?? "",
        effectiveValues[field]?.provenance.version ?? 0,
      );
      await refreshEffectiveValues();
    } catch (error) {
      setOverrideError(errorText(error, t));
    } finally {
      setOverrideBusy(null);
    }
  }

  async function clearOverride(field: ResourceOverrideField) {
    setOverrideBusy(field);
    setOverrideError(null);
    try {
      await clearResourceOverride(
        resourceId as number,
        field,
        effectiveValues[field]?.provenance.version ?? 0,
      );
      await refreshEffectiveValues();
    } catch (error) {
      setOverrideError(errorText(error, t));
    } finally {
      setOverrideBusy(null);
    }
  }

  if (!activeResource) {
    return null;
  }

  const summary = buildLocalizedFallbackSummary(activeResource, t);
  const detailResource = hasDetailData(activeResource) ? activeResource : null;
  const profileEntries = detailResource
    ? Object.entries(detailResource.profile)
    : [];
  const effectiveEntries = Object.entries(effectiveValues);
  const relations = detailResource?.relations ?? [];
  const auditEvents = detailResource?.auditEvents ?? [];
  const completeness = activeResource.completeness;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={(isOpen) => {
        if (!isOpen) {
          clearLatchedView();
        }
      }}
    >
      <SheetContent
        className="overflow-y-auto border-l border-border bg-background"
        onOverlayClick={() => onOpenChange(false)}
      >
        <SheetHeader className="border-b border-border px-6 py-5 pr-12">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <SheetTitle>{activeResource.displayName}</SheetTitle>
              <SheetDescription className="mt-1">
                <span className="inline-flex items-center gap-1.5">
                  {(activeResource.resourceType === "database_instance" ||
                    activeResource.resourceType === "database_cluster" ||
                    activeResource.resourceType === "database_proxy") && (
                    <DbTypeIcon subtype={activeResource.resourceSubtype} className="size-4" />
                  )}
                  {activeResource.name} · {localizeResourceType(activeResource.resourceType, t)}
                </span>
              </SheetDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/resources/${activeResource.id}`}
                className={buttonVariants({ variant: "outline", size: "xs" })}
                onClick={() => onOpenChange(false)}
              >
                {t("common.actions.openFullDetail")}
              </Link>
              {isAdmin === true && (
                <ResourceArchiveButton
                  resource={activeResource}
                  compact
                  onArchiveChange={onArchiveChange}
                />
              )}
              {isAdmin === true && (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => setEditOpen(true)}
                  disabled={!detailResource || activeLoading}
                >
                  {t("common.actions.editResource")}
                </Button>
              )}
              {activeResource.isArchived && (
                <span className="inline-flex items-center rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                  {t("common.actions.archived")}
                </span>
              )}
              <StatusBadge status={activeResource.healthStatus} tone="health" />
              <StatusBadge status={activeResource.lifecycleStatus} tone="lifecycle" />
              <HealthEvidence resource={activeResource} locale={locale} />
            </div>
          </div>
        </SheetHeader>

        <div className="space-y-4 px-6 py-5">
          {activeLoadError && (
            <StatusBanner
              variant="error"
              action={
                onRetryLoad ? (
                  <Button variant="outline" size="xs" onClick={onRetryLoad}>
                    {t("common.actions.tryAgain")}
                  </Button>
                ) : undefined
              }
            >
              {t("errors.backend")}
            </StatusBanner>
          )}
          <DetailPanel title={t("detailSheet.summary")} description={summary}>
            <dl className="grid gap-3 text-sm md:grid-cols-2">
              <div>
                <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                  {t("common.fields.environment")}
                </dt>
                <dd className="mt-1 font-medium text-foreground">
                  {activeResource.environmentName}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                  {t("common.fields.owner")}
                </dt>
                <dd className="mt-1 font-medium text-foreground">
                  {activeResource.ownerName}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                  {t("common.fields.origin")}
                </dt>
                <dd className="mt-1 font-medium text-foreground">
                  {t(`common.origins.${activeResource.origin ?? activeResource.source ?? "manual"}`)}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                  {t("common.fields.aliases")}
                </dt>
                <dd className="mt-1 break-all font-medium text-foreground">
                  {activeResource.aliases?.join(", ") || t("common.notSet")}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                  {t("common.fields.externalIdentifiers")}
                </dt>
                <dd className="mt-1 space-y-1 break-all font-mono text-xs text-foreground">
                  {activeResource.externalIdentifiers?.length
                    ? activeResource.externalIdentifiers.map((identifier) => (
                        <div key={`${identifier.system}:${identifier.value}`}>
                          {identifier.system}: {identifier.value}
                        </div>
                      ))
                    : t("common.notSet")}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                  {t("common.fields.updated")}
                </dt>
                <dd className="mt-1 font-medium tabular-nums text-foreground">
                  {formatDateTime(activeResource.updatedAt, locale as never)}
                </dd>
              </div>
            </dl>
          </DetailPanel>

          {activeResource.isArchived && (
            <DetailPanel title={t("archive.metadataTitle")} description="">
              <dl className="grid gap-3 text-sm md:grid-cols-3">
                <div>
                  <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                    {t("common.fields.archivedAt")}
                  </dt>
                  <dd className="mt-1 font-medium tabular-nums text-foreground">
                    {activeResource.archivedAt
                      ? formatDateTime(activeResource.archivedAt, locale as never)
                      : t("common.notSet")}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                    {t("common.fields.archivedBy")}
                  </dt>
                  <dd className="mt-1 font-medium text-foreground">
                    {activeResource.archivedBy || t("common.notSet")}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                    {t("common.fields.archiveReason")}
                  </dt>
                  <dd className="mt-1 font-medium text-foreground">
                    {activeResource.archiveReason || t("common.notSet")}
                  </dd>
                </div>
              </dl>
            </DetailPanel>
          )}

          {completeness && (
            <ResourceCompletenessPanel completeness={completeness} />
          )}

          <DetailPanel
            title={t("detailSheet.effectiveValues")}
            description={t("detailSheet.effectiveValuesDescription")}
          >
            {effectiveLoading ? (
              <Skeleton className="h-12 w-full" />
            ) : effectiveEntries.length ? (
              <dl className="grid gap-3 md:grid-cols-2">
                {effectiveEntries.map(([key, entry]: [string, EffectiveValue]) => {
                  const fieldLabel = isOverrideField(key)
                    ? t(`detailSheet.effectiveFields.${key}`)
                    : formatLabel(key);
                  return (
                  <div key={key} className="rounded-lg border border-border bg-background px-3 py-3">
                    <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                      {fieldLabel}
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-foreground">
                      {entry.value == null ? t("common.notSet") : String(entry.value)}
                    </dd>
                    <dd className="mt-1 text-xs text-muted-foreground">
                      {entry.provenance.kind === "manual_override"
                        ? t("detailSheet.manualOverride")
                        : t("detailSheet.observed")}
                      {entry.provenance.source ? ` · ${entry.provenance.source}` : ""}
                    </dd>
                    {isAdmin === true && isOverrideField(key) && (
                      <div className="mt-3 space-y-2">
                        <label
                          htmlFor={`override-${key}`}
                          className="text-xs font-medium text-foreground"
                        >
                          {t("detailSheet.overrideLabel", { field: fieldLabel })}
                        </label>
                        <Input
                          id={`override-${key}`}
                          value={overrideDraft[key] ?? ""}
                          onChange={(event) =>
                            setOverrideDraft((current) => ({
                              ...current,
                              [key]: event.target.value,
                            }))
                          }
                          disabled={overrideBusy !== null}
                        />
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => saveOverride(key)}
                            disabled={overrideBusy !== null}
                            aria-label={
                              t("detailSheet.saveFieldOverride", {
                                field: fieldLabel,
                              })
                            }
                          >
                            {t("detailSheet.saveOverride")}
                          </Button>
                          {entry.provenance.kind === "manual_override" && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => clearOverride(key)}
                              disabled={overrideBusy !== null}
                              aria-label={t("detailSheet.clearFieldOverride", {
                                field: fieldLabel,
                              })}
                            >
                              {t("detailSheet.clearOverride")}
                            </Button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                  );
                })}
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">{t("common.notSet")}</p>
            )}
            {overrideError && (
              <p role="alert" className="ch-arrival mt-3 text-sm text-destructive">
                {overrideError}
              </p>
            )}
          </DetailPanel>

          <DetailPanel
            title={t("detailSheet.profile")}
            description={t("detailSheet.profileDescription")}
          >
            {activeLoading ? (
              <div className="grid gap-3 md:grid-cols-2">
                {Array.from({ length: 4 }, (_, index) => (
                  <div
                    key={`profile-skeleton-${index}`}
                    className="rounded-lg border border-border bg-background px-3 py-3"
                  >
                    <Skeleton className="h-3 w-20" />
                    <Skeleton className="mt-3 h-4 w-full" />
                  </div>
                ))}
              </div>
            ) : profileEntries.length ? (
              <dl className="grid gap-3 md:grid-cols-2">
                {profileEntries.map(([key, value]) => (
                  <div
                    key={key}
                    className="rounded-lg border border-border bg-background px-3 py-3"
                  >
                    <dt className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                      {t.has(`profileFields.${key}`) ? t(`profileFields.${key}`) : formatLabel(key)}
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-foreground">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("common.notSet")}
              </p>
            )}
          </DetailPanel>

          <DetailPanel
            title={t("pages.resourceDetail.relations.title")}
            description={t("detailSheet.relationsDescription")}
          >
            {activeLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : (
              <ResourceRelationPanel relations={relations} />
            )}
          </DetailPanel>

          <DetailPanel
            title={t("topology.title")}
            description={t("topology.description")}
          >
            <TopologyPanel
              key={`${activeResource.id}:${activeResource.isArchived}`}
              resourceId={activeResource.id}
              compact
              onBeforeOpenByoa={() => onOpenChange(false)}
            />
          </DetailPanel>

          <DetailPanel
            title={t("detailSheet.audit")}
            description={t("detailSheet.auditDescription")}
          >
            {activeLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : (
              <ActivityTimeline
                events={auditEvents}
                emptyTitle={t("detailSheet.emptyAuditTitle")}
                emptyDescription={t("detailSheet.emptyAuditDescription")}
              />
            )}
          </DetailPanel>
        </div>
      </SheetContent>

      <EditResourceSheet
        open={editOpen}
        onOpenChange={setEditOpen}
        resource={detailResource}
      />
    </Sheet>
  );
}
