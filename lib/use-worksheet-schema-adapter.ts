import { useCallback, useEffect } from "react";

import { type SchemaCatalog, useSchemaCatalogVersion } from "@/lib/schema-catalog";
import type { SchemaNamespace, TableColumnFetcher } from "@/lib/query-sql-completion";

type WorksheetSchemaAdapter = {
  readonly namespace: SchemaNamespace | undefined;
  readonly columnFetcher: TableColumnFetcher | undefined;
};

/**
 * Reads completion inputs for the worksheet's current 库身份 from schema catalog,
 * and lazily fetches team business notes scoped to (targetId, activeDatabase, activeSchema).
 */
export function useWorksheetSchemaAdapter(
  catalog: SchemaCatalog,
  targetId: number | undefined,
  activeDatabase: string | undefined,
  activeSchema?: string,
  postgres = false,
): WorksheetSchemaAdapter {
  useSchemaCatalogVersion(catalog);
  const effectiveSchema = postgres ? (activeSchema ?? "") : "";

  useEffect(() => {
    if (!targetId || !activeDatabase) return;
    const controller = new AbortController();
    void catalog.ensureNotes(targetId, activeDatabase, {
      schema: effectiveSchema,
      signal: controller.signal,
    });
    return () => controller.abort();
  }, [catalog, targetId, activeDatabase, effectiveSchema]);

  const namespace = catalog.completionNamespace(targetId, activeDatabase, activeSchema, postgres);
  const columnFetcher = useCallback(
    (table: string) => catalog.columnsFor(targetId, activeDatabase, table, activeSchema, postgres),
    [catalog, targetId, activeDatabase, activeSchema, postgres],
  );
  return { namespace, columnFetcher };
}
