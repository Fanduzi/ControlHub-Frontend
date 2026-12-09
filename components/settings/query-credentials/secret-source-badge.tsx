"use client";

import { KeyRound, Server, ShieldAlert } from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { QueryCredentialSecretSource } from "@/types/query-credential";

export function SecretSourceBadge({
  source,
  className,
}: {
  source?: QueryCredentialSecretSource;
  className?: string;
}) {
  const t = useTranslations("queryCredentialSettings");

  if (!source) {
    return null;
  }

  const toneClass =
    source === "managed"
      ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
      : source === "env"
        ? "border-border bg-muted/60 text-foreground"
        : "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300";

  return (
    <Badge
      variant="outline"
      data-testid={`secret-source-badge-${source}`}
      className={cn("inline-flex items-center gap-1 text-[11px] font-medium", toneClass, className)}
    >
      {source === "managed" ? (
        <KeyRound className="size-3 shrink-0" aria-hidden />
      ) : source === "env" ? (
        <Server className="size-3 shrink-0" aria-hidden />
      ) : (
        <ShieldAlert className="size-3 shrink-0" aria-hidden />
      )}
      {t(`secretSource.${source}`)}
    </Badge>
  );
}
