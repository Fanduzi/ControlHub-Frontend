"use client";

import { useTranslations } from "use-intl";

import type { RunbookParamSchemaField } from "@/components/ops/runbook-param-form";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type {
  BackendRunbookParamSchema,
  RunbookActionKind,
  RunbookExecutionStatus,
  RunbookStatus,
  RunbookTargetType,
} from "@/types/runbook";

const RUNBOOK_STATUS_STYLE: Record<RunbookStatus, string> = {
  draft: "border-border bg-muted text-muted-foreground",
  published:
    "border-emerald-500/45 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  archived: "border-border bg-muted/60 text-muted-foreground line-through",
};

const EXEC_STATUS_STYLE: Record<RunbookExecutionStatus, string> = {
  pending_approval:
    "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300",
  approved:
    "border-indigo-500/45 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300",
  running:
    "border-blue-500/50 bg-blue-500/15 text-blue-700 dark:text-blue-300",
  succeeded:
    "border-emerald-500/45 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  failed: "border-rose-500/50 bg-rose-500/15 text-rose-700 dark:text-rose-300",
  rejected: "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  cancelled: "border-border bg-muted/60 text-muted-foreground line-through",
  unknown: "border-orange-500/45 bg-orange-500/12 text-orange-800 dark:text-orange-300",
};

export function RunbookStatusBadge({
  status,
  className,
}: {
  status: RunbookStatus;
  className?: string;
}) {
  const t = useTranslations("runbooks.statuses");
  return (
    <Badge
      variant="outline"
      className={cn(
        "font-mono text-[11px]",
        RUNBOOK_STATUS_STYLE[status],
        className,
      )}
    >
      {t(status)}
    </Badge>
  );
}

export function RunbookActionBadge({
  actionKind,
  className,
}: {
  actionKind: RunbookActionKind | string;
  className?: string;
}) {
  const t = useTranslations("runbooks.actionKinds");
  const label = t.has(actionKind) ? t(actionKind) : actionKind;
  return (
    <Badge variant="secondary" className={cn("font-mono text-[11px]", className)}>
      {label}
    </Badge>
  );
}

export function ExecutionStatusBadge({
  status,
  className,
}: {
  status: RunbookExecutionStatus;
  className?: string;
}) {
  const t = useTranslations("runbooks.executionStatuses");
  return (
    <Badge
      variant="outline"
      className={cn("font-mono text-[11px]", EXEC_STATUS_STYLE[status], className)}
    >
      {t(status)}
    </Badge>
  );
}

export function TargetTypeBadge({
  targetType,
  className,
}: {
  targetType: RunbookTargetType | string;
  className?: string;
}) {
  const t = useTranslations("runbooks.targets.types");
  const label = t.has(targetType) ? t(targetType) : targetType;
  return (
    <Badge variant="outline" className={cn("font-mono text-[11px]", className)}>
      {label}
    </Badge>
  );
}

export function compatibleTargetTypeForAction(
  actionKind: RunbookActionKind,
): RunbookTargetType | null {
  switch (actionKind) {
    case "sop_only":
      return null;
    case "webhook_call":
      return "webhook";
    case "k8s_rollout_restart":
    case "k8s_scale_deployment":
    case "k8s_cordon_node":
    case "k8s_uncordon_node":
      return "k8s_api";
    case "ci_dispatch":
      return "ci_pipeline";
  }
}

const K8S_DNS_LABEL_PATTERN = "^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$";
const K8S_DNS_SUBDOMAIN_PATTERN =
  "^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$";
const GIT_REF_PATTERN = "^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$";
const ALNUM_SLUG_PATTERN = "^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$";

/**
 * Adapts backend `RunbookParamSchema[]` definitions into the declarative schema
 * expected by Wave 3's `RunbookParamForm` primitive.
 */
export function toRunbookParamSchemaFields(
  schema: readonly BackendRunbookParamSchema[] | undefined | null,
): RunbookParamSchemaField[] {
  if (!schema || schema.length === 0) return [];
  return schema.map((field): RunbookParamSchemaField => {
    const base = {
      name: field.name,
      label: field.name,
      required: Boolean(field.required),
      description: field.description || undefined,
    };

    if (field.format === "int_range") {
      return {
        ...base,
        type: "integer",
        defaultValue:
          typeof field.default === "number" ? field.default : undefined,
        min: field.minInt ?? undefined,
        max: field.maxInt ?? undefined,
      };
    }

    if (field.format === "bool") {
      return {
        ...base,
        type: "boolean",
        defaultValue:
          typeof field.default === "boolean" ? field.default : undefined,
      };
    }

    if (field.format === "enum") {
      return {
        ...base,
        type: "enum",
        defaultValue:
          typeof field.default === "string" ? field.default : undefined,
        options: field.enumValues ?? [],
      };
    }

    let pattern: string | undefined;
    let max: number | undefined;
    if (field.format === "k8s_dns_label") {
      pattern = K8S_DNS_LABEL_PATTERN;
      max = 63;
    } else if (field.format === "k8s_dns_subdomain") {
      pattern = K8S_DNS_SUBDOMAIN_PATTERN;
      max = 253;
    } else if (field.format === "git_ref") {
      pattern = GIT_REF_PATTERN;
      max = 128;
    } else if (field.format === "alnum_slug") {
      pattern = ALNUM_SLUG_PATTERN;
      max = 128;
    } else {
      max = 256;
    }

    return {
      ...base,
      type: "string",
      defaultValue:
        typeof field.default === "string" ? field.default : undefined,
      pattern,
      max,
    };
  });
}
