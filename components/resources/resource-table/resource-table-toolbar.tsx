"use client";

import type { Dispatch, SetStateAction } from "react";
import type { Table as ReactTable } from "@tanstack/react-table";
import { Columns3, X } from "lucide-react";
import { useTranslations } from "use-intl";

import { MultiSelectFilter } from "@/components/blocks/multi-select-filter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import type { ResourceListViewModel } from "@/types/view-models";

import { NamedInventoryViewControls } from "../named-inventory-view-controls";
import type { ResourceTableFiltersState } from "./use-resource-table-filters";

type ResourceTableToolbarProps = {
  isAdmin: boolean | null;
  selectedCount: number;
  table: ReactTable<ResourceListViewModel>;
  setColumnVisibility: Dispatch<SetStateAction<Record<string, boolean>>>;
  onOpenIngestion: () => void;
  onOpenCreate: () => void;
  onOpenBulk: () => void;
  filters: ResourceTableFiltersState;
};

export function ResourceTableToolbar({
  isAdmin,
  selectedCount,
  table,
  setColumnVisibility,
  onOpenIngestion,
  onOpenCreate,
  onOpenBulk,
  filters,
}: ResourceTableToolbarProps) {
  const t = useTranslations();

  return (
    <>
      {isAdmin === true && (
        <>
          <Button size="sm" variant="outline" onClick={onOpenIngestion}>
            {t("mutations.ingestion.open")}
          </Button>
          <Button size="sm" onClick={onOpenCreate}>
            {t("common.actions.createResource")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="tabular-nums"
            disabled={selectedCount === 0}
            onClick={onOpenBulk}
          >
            {t("tables.resources.bulk.editResources", { count: selectedCount })}
          </Button>
        </>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="outline" size="sm" className="gap-2" />}
        >
          <Columns3 className="size-4" />
          {t("tables.resources.columnVisibility")}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {table
            .getAllLeafColumns()
            .filter((col) => col.id !== "icon")
            .map((column) => (
              <DropdownMenuCheckboxItem
                key={column.id}
                checked={column.getIsVisible()}
                onCheckedChange={(value) => column.toggleVisibility(!!value)}
              >
                {typeof column.columnDef.header === "string"
                  ? column.columnDef.header
                  : column.id
                      .replace(/([A-Z])/g, " ")
                      .replace(/^./, (s) => s.toUpperCase())}
              </DropdownMenuCheckboxItem>
            ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <NamedInventoryViewControls
        columns={table.getVisibleLeafColumns().map((column) => column.id)}
        onApplyColumns={(visibleColumns) => {
          const visible = new Set(visibleColumns);
          setColumnVisibility(
            Object.fromEntries(
              table
                .getAllLeafColumns()
                .map((column) => [
                  column.id,
                  !column.getCanHide() || visible.has(column.id),
                ]),
            ),
          );
        }}
      />
      <Input
        value={filters.searchDraft}
        onChange={(event) => filters.handleSearchChange(event.target.value)}
        placeholder={t("tables.resources.searchPlaceholder")}
        className="h-9 w-full sm:w-[220px] border-border bg-background py-2"
      />
      <div
        className="flex max-w-full flex-wrap items-center gap-1"
        role="group"
        aria-label={t("tables.resources.filterLabels")}
      >
        <Input
          value={filters.labelDraft}
          onChange={(event) => filters.setLabelDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              filters.handleAddLabelFilter();
            }
          }}
          aria-label={t("tables.resources.filterLabels")}
          placeholder={t("tables.resources.labelFilterPlaceholder")}
          className="h-9 w-full sm:w-[160px] border-border bg-background py-2"
        />
        <Button size="sm" variant="outline" onClick={filters.handleAddLabelFilter}>
          {t("tables.resources.addLabelFilter")}
        </Button>
        {filters.selectedLabelValues.map((label) => (
          <Badge key={label} variant="outline" className="gap-1">
            {label}
            <button
              type="button"
              onClick={() =>
                filters.updateLabelFilters(
                  filters.selectedLabelValues.filter((value) => value !== label),
                )
              }
              aria-label={t("tables.resources.removeLabelFilter", { label })}
              className="ch-interactive rounded-full p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          </Badge>
        ))}
        {filters.selectedLabelValues.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => filters.updateLabelFilters([])}
          >
            {t("tables.resources.clearLabelFilters")}
          </Button>
        )}
      </div>
      <MultiSelectFilter
        label={t("tables.resources.filterType")}
        options={filters.typeOptions}
        selectedValues={filters.selectedTypeValues}
        onValuesChange={filters.handleTypeChange}
        className="w-full sm:w-[200px]"
      />
      <MultiSelectFilter
        label={t("tables.resources.filterSubtype")}
        options={filters.subtypeFilterOptions}
        selectedValues={filters.selectedSubtypeValues}
        onValuesChange={filters.handleSubtypeChange}
        className="w-full sm:w-[200px]"
      />
      <MultiSelectFilter
        label={t("tables.resources.filterLifecycle")}
        options={filters.lifecycleOptions}
        selectedValues={filters.selectedLifecycleValues}
        onValuesChange={filters.handleLifecycleChange}
        className="w-full sm:w-[200px]"
      />
      <MultiSelectFilter
        label={t("tables.resources.filterHealth")}
        options={filters.healthOptions}
        selectedValues={filters.selectedHealthValues}
        onValuesChange={filters.handleHealthChange}
        className="w-full sm:w-[200px]"
      />
      <Select
        value={filters.archiveFilter}
        onValueChange={filters.handleArchiveFilterChange}
      >
        <SelectTrigger
          aria-label={t("tables.resources.filterArchive")}
          className="h-9 w-full sm:w-[190px] border-border bg-background"
        >
          <span className="truncate">{filters.archiveTriggerText}</span>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{t("tables.resources.allArchive")}</SelectItem>
          <SelectItem value="includeArchived">
            {t("tables.resources.includeArchived")}
          </SelectItem>
          <SelectItem value="archivedOnly">
            {t("tables.resources.archivedOnly")}
          </SelectItem>
        </SelectContent>
      </Select>
    </>
  );
}
