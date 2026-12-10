"use client";

import { useMemo } from "react";
import { useTranslations } from "use-intl";
import { createColumnHelper } from "@tanstack/react-table";

import { DbTypeIcon } from "@/components/blocks/db-type-icon";
import { ResourceLink } from "@/components/blocks/resource-link";
import { StatusBadge } from "@/components/blocks/status-badge";
import type { AppLocale } from "@/i18n/locales";
import { formatLabel, formatRelativeDateTime } from "@/lib/format";
import { saveResourceListUrl } from "@/lib/resource-list-persistence";
import { localizeResourceType } from "@/lib/resource-summary";
import type { ResourceListViewModel } from "@/types/view-models";

import { HealthEvidence } from "../health-evidence";

const columnHelper = createColumnHelper<ResourceListViewModel>();

export const DEFAULT_RESOURCE_COLUMN_VISIBILITY: Record<string, boolean> = {
  resourceSubtype: false,
  externalId: false,
  source: false,
  hostname: false,
  port: false,
  nodes: false,
};

type UseResourceTableColumnsOptions = {
  isAdmin: boolean | null;
  locale: AppLocale;
  pathname: string;
  searchParams: URLSearchParams;
};

export function useResourceTableColumns({
  isAdmin,
  locale,
  pathname,
  searchParams,
}: UseResourceTableColumnsOptions) {
  const t = useTranslations();

  return useMemo(
    () => [
      ...(isAdmin === true
        ? [
            columnHelper.display({
              id: "select",
              size: 36,
              minSize: 36,
              enableHiding: false,
              header: ({ table: tableInstance }) => (
                <input
                  type="checkbox"
                  aria-label={t("tables.resources.bulk.selectAll")}
                  checked={tableInstance.getIsAllPageRowsSelected()}
                  ref={(input) => {
                    if (input) input.indeterminate = tableInstance.getIsSomePageRowsSelected();
                  }}
                  onChange={tableInstance.getToggleAllPageRowsSelectedHandler()}
                  onClick={(event) => event.stopPropagation()}
                />
              ),
              cell: ({ row }) => (
                <input
                  type="checkbox"
                  aria-label={t("tables.resources.bulk.selectResource", {
                    name: row.original.displayName,
                  })}
                  checked={row.getIsSelected()}
                  onChange={row.getToggleSelectedHandler()}
                  onClick={(event) => event.stopPropagation()}
                />
              ),
            }),
          ]
        : []),
      {
        id: "icon",
        size: 36,
        minSize: 36,
        enableHiding: false,
        cell: ({ row }: { row: { original: ResourceListViewModel } }) => {
          const type = row.original.resourceType;
          const subtype = row.original.resourceSubtype;
          if (
            type === "database_instance" ||
            type === "database_cluster" ||
            type === "database_proxy"
          ) {
            return <DbTypeIcon subtype={subtype} />;
          }
          return null;
        },
      },
      columnHelper.accessor("displayName", {
        header: t("common.fields.resource"),
        cell: ({ row }) => (
          <ResourceLink
            href={`/resources/${row.original.id}`}
            onClick={(e) => {
              e.stopPropagation();
              saveResourceListUrl(`${pathname}?${searchParams.toString()}`);
            }}
          >
            {row.original.displayName}
          </ResourceLink>
        ),
      }),
      columnHelper.accessor("resourceType", {
        header: t("common.fields.resourceType"),
        cell: (info) => (
          <span className="text-sm text-foreground">
            {localizeResourceType(info.getValue(), t)}
          </span>
        ),
      }),
      columnHelper.accessor("environmentName", {
        header: t("common.fields.environment"),
        cell: (info) => (
          <span className="text-sm text-foreground">{info.getValue()}</span>
        ),
      }),
      columnHelper.accessor("ownerName", {
        header: t("common.fields.owner"),
        cell: (info) => (
          <span className="text-sm text-foreground">{info.getValue()}</span>
        ),
      }),
      columnHelper.display({
        id: "status",
        header: t("common.fields.status"),
        cell: ({ row }) => (
          <div className="space-y-1">
            <div className="flex flex-wrap gap-2">
              {row.original.isArchived && (
                <span className="inline-flex items-center rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                  {t("common.actions.archived")}
                </span>
              )}
              <StatusBadge status={row.original.healthStatus} tone="health" />
              <StatusBadge status={row.original.lifecycleStatus} tone="lifecycle" />
            </div>
            <HealthEvidence resource={row.original} locale={locale} />
          </div>
        ),
      }),
      columnHelper.display({
        id: "completeness",
        header: t("common.fields.completeness"),
        cell: ({ row }) => {
          const completeness = row.original.completeness;
          if (!completeness) return <span className="text-muted-foreground">&mdash;</span>;

          return (
            <div className="text-sm">
              <div className="font-medium tabular-nums text-foreground">
                {t("common.completeness.score", { score: completeness.score })}
              </div>
              <div className="text-muted-foreground">
                {t(`common.completeness.status.${completeness.status}`)}
              </div>
            </div>
          );
        },
      }),
      columnHelper.display({
        id: "hostname",
        header: t("common.fields.hostname"),
        enableHiding: true,
        cell: ({ row }) => {
          const rt = row.original.resourceType;
          if (rt !== "database_instance" && rt !== "host") return null;
          return (
            <span className="text-sm text-muted-foreground">
              {row.original.profileSummary?.hostname ?? "\u2014"}
            </span>
          );
        },
      }),
      columnHelper.display({
        id: "port",
        header: t("common.fields.port"),
        enableHiding: true,
        cell: ({ row }) => {
          if (row.original.resourceType !== "database_instance") return null;
          return (
            <span className="font-mono text-sm tabular-nums text-muted-foreground">
              {row.original.profileSummary?.port ?? "\u2014"}
            </span>
          );
        },
      }),
      columnHelper.display({
        id: "nodes",
        header: t("common.fields.nodes"),
        enableHiding: true,
        cell: ({ row }) => {
          if (row.original.resourceType !== "database_cluster") return null;
          return (
            <span className="text-sm tabular-nums text-muted-foreground">
              {row.original.profileSummary?.nodeCount ?? "\u2014"}
            </span>
          );
        },
      }),
      columnHelper.accessor("updatedAt", {
        header: t("common.fields.updated"),
        cell: (info) => (
          <span className="text-sm tabular-nums text-muted-foreground">
            {formatRelativeDateTime(info.getValue(), locale)}
          </span>
        ),
      }),
      columnHelper.accessor("resourceSubtype", {
        id: "resourceSubtype",
        header: t("common.fields.resourceSubtype"),
        cell: (info) => {
          const v = info.getValue();
          return v ? (
            <span className="text-sm text-muted-foreground">{formatLabel(v)}</span>
          ) : (
            <span className="text-muted-foreground">&mdash;</span>
          );
        },
      }),
      columnHelper.accessor("externalId", {
        id: "externalId",
        header: t("common.fields.externalId"),
        cell: (info) => {
          const v = info.getValue();
          return v ? (
            <span className="font-mono text-xs text-muted-foreground">{v}</span>
          ) : (
            <span className="text-muted-foreground">&mdash;</span>
          );
        },
      }),
      columnHelper.accessor("source", {
        id: "source",
        header: t("common.fields.source"),
        cell: (info) => {
          const v = info.getValue();
          return v ? (
            <span className="text-sm text-muted-foreground">{formatLabel(v)}</span>
          ) : (
            <span className="text-muted-foreground">&mdash;</span>
          );
        },
      }),
    ],
    [t, locale, searchParams, pathname, isAdmin],
  );
}
