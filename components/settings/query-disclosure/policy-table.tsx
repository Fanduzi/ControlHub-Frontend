"use client";

import { useTranslations } from "use-intl";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";

import { EmptyState } from "@/components/blocks/empty-state";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DisclosurePolicy } from "@/types/query-disclosure";

type DisclosurePolicyTableProps = {
  readonly policies: readonly DisclosurePolicy[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly onCreate: () => void;
  readonly onEdit: (policy: DisclosurePolicy) => void;
  readonly onDelete: (policy: DisclosurePolicy) => void;
};

export function DisclosurePolicyTable({
  policies,
  loading,
  error,
  onCreate,
  onEdit,
  onDelete,
}: DisclosurePolicyTableProps) {
  const t = useTranslations("queryDisclosureSettings");

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-foreground">
          {t("title")}
        </h2>
        <Button type="button" size="sm" onClick={onCreate}>
          <Plus className="mr-1.5 size-3.5" aria-hidden />
          {t("addColumn")}
        </Button>
      </div>

      {error && (
        <p className="ch-arrival rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {loading ? (
        <div className="flex h-[200px] items-center justify-center rounded-xl border border-border bg-card">
          <Loader2
            className="size-5 animate-spin text-muted-foreground"
            aria-hidden
          />
        </div>
      ) : policies.length === 0 ? (
        <EmptyState title={t("emptyState")} description="" />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/50 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-2.5">{t("databaseLabel")}</th>
                <th className="px-4 py-2.5">{t("objectLabel")}</th>
                <th className="px-4 py-2.5">{t("columnLabel")}</th>
                <th className="px-4 py-2.5">{t("modeLabel")}</th>
                <th className="px-4 py-2.5 text-right">
                  <span className="sr-only">{t("actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {policies.map((policy) => (
                <tr
                  key={policy.id}
                  className="transition-colors duration-[var(--motion-tactile)] hover:bg-muted/45"
                >
                  <td className="px-4 py-2.5 font-mono text-xs text-foreground">
                    {[policy.databaseName, policy.schemaName].filter(Boolean).join(" / ")}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-foreground">
                    {policy.objectName}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-foreground">
                    {policy.columnName}
                  </td>
                  <td className="px-4 py-2.5">
                    <DisclosureModeBadge mode={policy.mode} />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onEdit(policy)}
                        aria-label={t("editColumn")}
                      >
                        <Pencil className="size-3.5" aria-hidden />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => onDelete(policy)}
                        aria-label={t("deleteColumn")}
                      >
                        <Trash2 className="size-3.5 text-destructive" aria-hidden />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DisclosureModeBadge({ mode }: { readonly mode: "raw_copy_allowed" | "masked_no_copy" }) {
  const t = useTranslations("queryDisclosureSettings");
  const isRaw = mode === "raw_copy_allowed";

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
        isRaw
          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          : "bg-amber-500/10 text-amber-700 dark:text-amber-300",
      )}
    >
      {isRaw ? t("modeRawCopyAllowed") : t("modeMaskedNoCopy")}
    </span>
  );
}
