"use client";

import { useCallback, useState } from "react";
import { useLocale, useTranslations } from "use-intl";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";

import { DataTableShell } from "@/components/blocks/data-table-shell";
import { EmptyState } from "@/components/blocks/empty-state";
import { PaginationControls } from "@/components/blocks/pagination-controls";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { useAdminRole } from "@/lib/auth-role";
import { hasMissingCollectorHealthObservation } from "@/lib/health-observation-guidance";
import { cn } from "@/lib/utils";
import type { PageInfo } from "@/types/resource";
import type {
  DictionaryItem,
  Environment,
  Owner,
  ResourceTypeDefinition,
} from "@/types/settings";
import type { ResourceListViewModel } from "@/types/view-models";

import { CreateResourceSheet } from "./create-resource-sheet";
import { IngestionDialog } from "./ingestion-dialog";
import { ResourceDetailSheetLoader } from "./resource-detail-sheet-loader";
import { BulkMutationDialog } from "./resource-table/bulk-mutation-dialog";
import {
  DEFAULT_RESOURCE_COLUMN_VISIBILITY,
  useResourceTableColumns,
} from "./resource-table/columns";
import { ResourceTableToolbar } from "./resource-table/resource-table-toolbar";
import { useResourceTableFilters } from "./resource-table/use-resource-table-filters";

type ResourceTableProps = {
  resources: ResourceListViewModel[];
  pageInfo: PageInfo;
  resourceTypes: ResourceTypeDefinition[];
  lifecycleStatuses: DictionaryItem[];
  healthStatuses: DictionaryItem[];
  environments?: Environment[];
  owners?: Owner[];
  availableSubtypes?: string[];
};

export function ResourceTable({
  resources,
  pageInfo,
  resourceTypes,
  lifecycleStatuses,
  healthStatuses,
  environments = [],
  owners = [],
  availableSubtypes,
}: ResourceTableProps) {
  const t = useTranslations();
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const isAdmin = useAdminRole();

  const [selectedResource, setSelectedResource] =
    useState<ResourceListViewModel | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [rowSelection, setRowSelection] = useState<Record<string, boolean>>({});
  const [bulkOpen, setBulkOpen] = useState(false);
  const [ingestionOpen, setIngestionOpen] = useState(false);
  const [columnVisibility, setColumnVisibility] = useState<Record<string, boolean>>(
    DEFAULT_RESOURCE_COLUMN_VISIBILITY,
  );

  const filters = useResourceTableFilters({
    resources,
    resourceTypes,
    lifecycleStatuses,
    healthStatuses,
    availableSubtypes,
  });

  const columns = useResourceTableColumns({
    isAdmin,
    locale,
    pathname: filters.pathname,
    searchParams: filters.searchParams,
  });

  const table = useReactTable({
    data: resources,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (resource) => String(resource.id),
    enableRowSelection: isAdmin === true,
    state: { columnVisibility, rowSelection },
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
  });

  const selectedResources = table.getSelectedRowModel().rows.map((row) => row.original);

  const handleSheetOpenChange = useCallback((open: boolean) => {
    if (!open) {
      setSelectedResource(null);
    }
  }, []);

  const handleBulkConfirmed = useCallback(() => {
    setRowSelection({});
    filters.router.refresh();
  }, [filters.router]);

  return (
    <>
      <DataTableShell
        title={t("tables.resources.title")}
        description={t("tables.resources.description")}
        controls={
          <ResourceTableToolbar
            isAdmin={isAdmin}
            selectedCount={selectedResources.length}
            table={table}
            setColumnVisibility={setColumnVisibility}
            onOpenIngestion={() => setIngestionOpen(true)}
            onOpenCreate={() => setCreateOpen(true)}
            onOpenBulk={() => setBulkOpen(true)}
            filters={filters}
          />
        }
        pagination={<PaginationControls pageInfo={pageInfo} />}
      >
        {hasMissingCollectorHealthObservation(resources) && (
          <p
            data-testid="health-observation-hint"
            className="border-b border-border px-4 py-2 text-sm text-muted-foreground"
          >
            {t("tables.resources.healthObservationHint")}
          </p>
        )}
        {filters.isPending && (
          <div aria-hidden="true" className="ch-progress-indeterminate h-0.5 w-full" />
        )}
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow
                key={headerGroup.id}
                className="bg-muted/20 hover:bg-muted/20"
              >
                {headerGroup.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody
            className={cn(
              filters.isPending &&
                "opacity-65 transition-opacity duration-[var(--motion-micro)]",
            )}
          >
            {table.getRowModel().rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="py-6">
                  <EmptyState
                    title={
                      filters.hasActiveFilters
                        ? t("tables.resources.emptyFilterTitle")
                        : t("tables.resources.emptyTitle")
                    }
                    description={
                      filters.hasActiveFilters
                        ? t("tables.resources.emptyFilterDescription")
                        : t("tables.resources.emptyDescription")
                    }
                    action={
                      filters.hasActiveFilters ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={filters.handleClearFilters}
                        >
                          {t("tables.resources.clearFilters")}
                        </Button>
                      ) : undefined
                    }
                  />
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  role="button"
                  tabIndex={0}
                  data-state={
                    row.getIsSelected() || selectedResource?.id === row.original.id
                      ? "selected"
                      : undefined
                  }
                  aria-label={`View details for ${row.original.displayName}`}
                  className={`cursor-pointer transition-colors${row.original.isArchived ? " opacity-60" : ""}`}
                  onClick={() => setSelectedResource(row.original)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.defaultPrevented) {
                      setSelectedResource(row.original);
                    }
                  }}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </DataTableShell>

      <ResourceDetailSheetLoader
        open={Boolean(selectedResource)}
        onOpenChange={handleSheetOpenChange}
        resource={selectedResource}
      />

      <CreateResourceSheet
        open={createOpen}
        onOpenChange={setCreateOpen}
      />

      <BulkMutationDialog
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        selectedResources={selectedResources}
        environments={environments}
        owners={owners}
        lifecycleOptions={filters.lifecycleOptions}
        onConfirmed={handleBulkConfirmed}
      />

      <IngestionDialog open={ingestionOpen} onOpenChange={setIngestionOpen} />
    </>
  );
}
