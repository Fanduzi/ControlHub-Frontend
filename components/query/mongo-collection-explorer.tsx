"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "use-intl";
import { KeyRound, Lock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  formatExplorerBytes,
  listMongoCollections,
  type MongoCollectionFieldInfo,
  type MongoCollectionIndexInfo,
  type MongoCollectionInfo,
  type MongoCollectionsResponse,
} from "@/services/query-explorers";
import type { QueryTarget } from "@/types/query-target";

type MergedCollection = {
  readonly name: string;
  readonly fields: readonly MongoCollectionFieldInfo[];
  readonly metadata: MongoCollectionInfo | null;
};

/**
 * Mirrors backend `mongoFieldNameValid` (`mongo_worksheet.go` / `workbook_managed_loader.go`):
 * MongoDB worksheet filters accept only simple flat identifiers (`_id` or
 * `[A-Za-z][A-Za-z0-9_]{0,63}` without a `__` prefix); dotted projection paths
 * such as `customer.name` cannot be used in filter expressions.
 */
const MONGO_FLAT_FILTER_FIELD_RE = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

export function isMongoFilterCompatibleField(fieldName: string): boolean {
  if (!fieldName || fieldName.includes(".") || fieldName.startsWith("__")) {
    return false;
  }
  return fieldName === "_id" || MONGO_FLAT_FILTER_FIELD_RE.test(fieldName);
}

function buildFallbackCollections(target: QueryTarget): MergedCollection[] {
  return target.schemaPreview
    .filter((node) => node.kind === "mongo_collection")
    .map((node) => {
      const fields =
        node.children
          ?.filter((child) => child.kind === "mongo_field")
          .map((child) => ({
            name: child.name,
            disclosureMode: "unknown",
            filterable: false,
          })) ?? [];
      return {
        name: node.name,
        fields,
        metadata: null,
      };
    });
}

function buildIndexedFindDraft(collection: string, field: string): string {
  return `db.${collection}.find({ "${field}": "<value>" })`;
}

export type MongoCollectionExplorerProps = {
  target: QueryTarget;
  label: string;
  onPrefillStatement?: (statement: string) => void;
};

/**
 * Governed MongoDB Collection & Index Explorer.
 *
 * DOM INVARIANT (preserved for `query-workbench.test.tsx` & `mongo-worksheet.mjs`):
 * - Outer list is `<ul aria-label={label}>` with one direct `<li>` per collection.
 * - ONLY collections with fields render a SINGLE nested `<ul>` containing their fields.
 * - Stats chips & index badges render inside sibling `<div>` containers (NEVER a second `<ul>`).
 */
export function MongoCollectionExplorer({
  target,
  label,
  onPrefillStatement,
}: MongoCollectionExplorerProps) {
  const t = useTranslations("queryWorkbench.mongoExplorer");
  const [loaded, setLoaded] = useState<{
    targetId: number;
    data: MongoCollectionsResponse;
  } | null>(null);

  useEffect(() => {
    if (!target.availableActions.run) return;
    const controller = new AbortController();
    void listMongoCollections(target.resourceId, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setLoaded({ targetId: target.resourceId, data });
      })
      .catch(() => {
        // Degrade silently to target.schemaPreview so locked/offline/legacy setups stay intact.
      });
    return () => controller.abort();
  }, [target.availableActions.run, target.resourceId]);

  const liveData =
    loaded && loaded.targetId === target.resourceId ? loaded.data : null;

  const collections = useMemo<MergedCollection[]>(() => {
    if (liveData && liveData.collections.length > 0) {
      return liveData.collections.map((col) => ({
        name: col.name,
        fields: col.fields,
        metadata: col,
      }));
    }
    return buildFallbackCollections(target);
  }, [liveData, target]);

  return (
    <ul aria-label={label} className="space-y-2 p-2 font-mono text-xs">
      {collections.map((collection) => {
        const meta = collection.metadata;
        const isLive = meta !== null;
        const approvedFilterableFields = isLive
          ? new Set(
              meta.fields
                .filter(
                  (f) =>
                    f.filterable === true &&
                    f.disclosureMode === "raw_copy_allowed" &&
                    isMongoFilterCompatibleField(f.name),
                )
                .map((f) => f.name),
            )
          : null;
        return (
          <li key={collection.name} className="break-all">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="font-medium text-foreground">
                {collection.name}
              </span>
              {meta?.statsAvailable &&
              (meta.estimatedDocuments !== null ||
                meta.storageBytes !== null) ? (
                <span
                  data-testid={`mongo-collection-stats-${collection.name}`}
                  className="font-sans text-[10px] tabular-nums text-muted-foreground"
                >
                  {meta.estimatedDocuments !== null
                    ? t("docCount", {
                        count: meta.estimatedDocuments.toLocaleString(),
                      })
                    : ""}
                  {meta.estimatedDocuments !== null && meta.storageBytes !== null
                    ? " · "
                    : ""}
                  {meta.storageBytes !== null
                    ? formatExplorerBytes(meta.storageBytes)
                    : ""}
                </span>
              ) : null}
            </div>

            {meta ? (
              <div
                data-testid={`mongo-collection-indexes-${collection.name}`}
                className="mt-1 space-y-1 font-sans"
              >
                {meta.indexesAvailable ? (
                  meta.indexes.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1">
                      {meta.indexes.map((idx: MongoCollectionIndexInfo) => {
                        const leadKey = idx.keys[0];
                        const canPrefill =
                          Boolean(onPrefillStatement) &&
                          leadKey !== undefined &&
                          leadKey.filterable === true &&
                          isMongoFilterCompatibleField(leadKey.field) &&
                          Boolean(approvedFilterableFields?.has(leadKey.field));
                        const keySummary = idx.keys
                          .map((k) => `${k.field}:${k.direction}`)
                          .join(", ");
                        return (
                          <button
                            key={idx.name}
                            type="button"
                            disabled={!canPrefill}
                            data-testid={`mongo-index-pill-${collection.name}-${idx.name}`}
                            title={
                              canPrefill && leadKey
                                ? t("prefillIndexHint", {
                                    field: leadKey.field,
                                  })
                                : idx.name
                            }
                            onClick={() => {
                              if (canPrefill && leadKey && onPrefillStatement) {
                                onPrefillStatement(
                                  buildIndexedFindDraft(
                                    collection.name,
                                    leadKey.field,
                                  ),
                                );
                              }
                            }}
                            className="inline-flex flex-wrap items-center gap-1 rounded border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] text-foreground transition-colors hover:border-primary/40 hover:bg-accent disabled:cursor-default disabled:opacity-80"
                          >
                            <KeyRound
                              className="size-2.5 shrink-0 text-primary"
                              aria-hidden
                            />
                            <span className="font-mono">{keySummary}</span>
                            {idx.unique ? (
                              <Badge
                                variant="secondary"
                                className="h-3.5 px-1 text-[9px] uppercase"
                              >
                                {t("badgeUnique")}
                              </Badge>
                            ) : null}
                            {idx.ttlSeconds !== null ? (
                              <Badge
                                variant="outline"
                                className="h-3.5 px-1 font-mono text-[9px]"
                              >
                                {t("badgeTtl", { seconds: idx.ttlSeconds })}
                              </Badge>
                            ) : null}
                            {idx.compound ? (
                              <Badge
                                variant="outline"
                                className="h-3.5 px-1 text-[9px]"
                              >
                                {t("badgeCompound")}
                              </Badge>
                            ) : null}
                            {idx.partial ? (
                              <Badge
                                variant="outline"
                                className="h-3.5 px-1 text-[9px]"
                              >
                                {t("badgePartial")}
                              </Badge>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  ) : null
                ) : (
                  <p
                    data-testid={`mongo-indexes-unavailable-${collection.name}`}
                    className="text-[10px] text-muted-foreground"
                  >
                    {t("indexesUnavailable")}
                  </p>
                )}

                {meta.hiddenUnapprovedIndexCount > 0 ? (
                  <p
                    data-testid={`mongo-indexes-hidden-${collection.name}`}
                    className="text-[10px] text-amber-700 dark:text-amber-300"
                  >
                    {t("hiddenUnapprovedIndexes", {
                      count: meta.hiddenUnapprovedIndexCount,
                    })}
                  </p>
                ) : null}
              </div>
            ) : null}

            {collection.fields.length > 0 ? (
              <ul className="ml-2 mt-1 space-y-1 border-l border-border pl-2">
                {collection.fields.map((field) => {
                  const isMasked =
                    isLive && field.disclosureMode !== "raw_copy_allowed";
                  const canClickField =
                    isLive &&
                    Boolean(onPrefillStatement) &&
                    field.filterable === true &&
                    !isMasked &&
                    isMongoFilterCompatibleField(field.name);
                  return (
                    <li
                      key={field.name}
                      className="flex items-center justify-between gap-1 break-all"
                    >
                      {canClickField ? (
                        <button
                          type="button"
                          onClick={() =>
                            onPrefillStatement?.(
                              buildIndexedFindDraft(collection.name, field.name),
                            )
                          }
                          title={t("prefillFieldHint", { field: field.name })}
                          className="truncate text-left font-mono text-xs text-foreground hover:text-primary hover:underline"
                        >
                          {field.name}
                        </button>
                      ) : (
                        <span className="truncate">{field.name}</span>
                      )}
                      {isMasked ? (
                        <span
                          title={t("fieldMaskedHint")}
                          className="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-500/10 px-1 py-0.5 font-sans text-[9px] text-amber-800 dark:text-amber-300"
                        >
                          <Lock className="size-2.5" aria-hidden />
                          {t("badgeMasked")}
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
