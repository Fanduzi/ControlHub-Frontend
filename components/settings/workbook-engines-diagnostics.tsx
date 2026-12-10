"use client";

import { AlertTriangle, Database } from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import type {
  WorkbookEngineMode,
  WorkbookEnginesDiagnostic,
} from "@/types/webhook";

function modeBadgeVariant(
  mode: WorkbookEngineMode,
): "default" | "secondary" | "outline" {
  if (mode === "multi") return "default";
  if (mode === "single") return "secondary";
  return "outline";
}

/**
 * Metadata-only runtime posture panel for Redis, MongoDB, and ClickHouse
 * workbook engines. Rendered strictly inside admin-only SystemDiagnosticsSection.
 */
export function WorkbookEnginesDiagnostics({
  diagnostics,
}: {
  diagnostics: WorkbookEnginesDiagnostic;
}) {
  const t = useTranslations("pages.settings.diagnostics.workbookEngines");

  return (
    <div
      data-testid="workbook-engines-diagnostics"
      className="space-y-3 rounded-lg border border-border bg-muted/20 p-4"
    >
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <Database className="size-4 text-muted-foreground" aria-hidden />
          <h3 className="text-sm font-semibold text-foreground">
            {t("title")}
          </h3>
        </div>
        <p className="text-xs text-muted-foreground">{t("description")}</p>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        {diagnostics.engines.map((entry) => (
          <div
            key={entry.engine}
            data-testid={`workbook-engine-card-${entry.engine}`}
            className="flex flex-col gap-3 rounded-lg border border-border bg-background p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-foreground">
                {t(`engines.${entry.engine}`)}
              </span>
              <Badge
                variant={modeBadgeVariant(entry.mode)}
                data-testid={`workbook-engine-mode-${entry.engine}`}
              >
                {t(`modes.${entry.mode}`)}
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="font-mono tabular-nums">
                {t("targetCount", { count: entry.configuredTargets.length })}
              </span>
              {entry.invalidFileCount > 0 ? (
                <Badge
                  variant="destructive"
                  data-testid={`workbook-engine-invalid-${entry.engine}`}
                  className="inline-flex items-center gap-1 text-[11px]"
                >
                  <AlertTriangle className="size-3" aria-hidden />
                  {t("invalidFiles", { count: entry.invalidFileCount })}
                </Badge>
              ) : null}
            </div>

            {entry.configuredTargets.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t("noTargets")}</p>
            ) : (
              <div className="space-y-2">
                {entry.configuredTargets.map((target) => (
                  <div
                    key={`${entry.engine}-${target.targetId}`}
                    data-testid={`workbook-engine-target-${entry.engine}-${target.targetId}`}
                    className="rounded-md border border-border bg-muted/20 px-2.5 py-2 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-mono font-medium text-foreground">
                        {t("targetIdPrefix", { id: target.targetId })}
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        {target.environment}
                      </Badge>
                    </div>
                    <p className="font-mono text-[11px] text-muted-foreground break-all">
                      {t("credentialRefLabel", { ref: target.credentialRef })}
                    </p>
                    {target.capabilities.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {target.capabilities.map((cap) => (
                          <span
                            key={cap}
                            className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                          >
                            {cap}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
