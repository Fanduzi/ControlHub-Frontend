"use client";

import Link from "@/lib/link";
import { ExternalLink, Shield } from "lucide-react";
import { useLocale } from "use-intl";

import { useOperatorSession } from "@/components/providers/operator-session-provider";
import { useAdminRole } from "@/lib/auth-role";
import { getMachinePrincipalCopy } from "@/lib/machine-principal-copy";

export function MachinePrincipalEntry() {
  const isAdmin = useAdminRole();
  const session = useOperatorSession();
  const isViewer = session.identity?.role === "viewer";
  const copy = getMachinePrincipalCopy(useLocale());

  return (
    <div className="rounded-lg border border-border bg-background px-4 py-4">
      <p className="font-medium text-foreground">{copy.title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{copy.description}</p>
      <div className="mt-4">
        {isAdmin === null ? <span className="text-sm text-muted-foreground" aria-hidden>&nbsp;</span> : isAdmin ? (
          <Link href="/settings/machine-principals" className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground">
            {copy.manage}
            <ExternalLink className="size-3.5" aria-hidden />
          </Link>
        ) : isViewer ? (
          <p
            role="status"
            data-testid="machine-principal-entry-viewer-readonly"
            className="flex items-center gap-1.5 text-sm text-muted-foreground"
          >
            <Shield className="size-3.5 shrink-0" aria-hidden />
            {copy.personalViewerReadOnly}
          </p>
        ) : (
          <>
            <Link href="/settings/machine-principals" className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground">
              {copy.personalManage}
              <ExternalLink className="size-3.5" aria-hidden />
            </Link>
            <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">
              <Shield className="size-3.5 shrink-0" aria-hidden />
              {copy.restricted}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
