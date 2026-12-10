"use client";

import { useState } from "react";
import { useTranslations } from "use-intl";

import { DbTypeIcon } from "@/components/blocks/db-type-icon";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { TopologyNode } from "@/types/resource";

const CANDIDATE_PAGE_SIZE = 10;

export function TopologyCandidateWorkspace({
  candidates,
  isRefetching,
  getTypeLabel,
  onSelectRoot,
}: {
  candidates: readonly TopologyNode[];
  isRefetching: boolean;
  getTypeLabel: (resourceType: string) => string;
  onSelectRoot: (resourceId: number) => void;
}) {
  const t = useTranslations();
  // Candidates arrive in one response; page them locally so large
  // environments do not render a wall of flat rows.
  const [candidatePage, setCandidatePage] = useState(0);
  const candidatePageCount = Math.ceil(candidates.length / CANDIDATE_PAGE_SIZE);
  const activeCandidatePage = Math.min(candidatePage, Math.max(0, candidatePageCount - 1));
  const visibleCandidates = candidates.slice(
    activeCandidatePage * CANDIDATE_PAGE_SIZE,
    (activeCandidatePage + 1) * CANDIDATE_PAGE_SIZE,
  );

  return (
    <div
      data-testid="topology-candidate-workspace"
      className={cn(
        "rounded-lg border border-dashed border-border bg-card px-4 py-6 transition-opacity duration-[var(--motion-micro)]",
        isRefetching && "opacity-65",
      )}
    >
      <p className="text-sm font-medium text-foreground">
        {t("topology.candidateTitle")}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {t("topology.candidateDescription")}
      </p>
      {candidates.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">{t("topology.candidateEmpty")}</p>
      ) : (
        <>
          <ul className="mt-4 space-y-1">
            {visibleCandidates.map((candidate) => {
              const isDbCandidate =
                candidate.resourceType === "database_instance" ||
                candidate.resourceType === "database_cluster" ||
                candidate.resourceType === "database_proxy";
              return (
                <li key={candidate.id}>
                  <button
                    type="button"
                    data-testid={`topology-candidate-${candidate.id}`}
                    onClick={() => onSelectRoot(candidate.id)}
                    className="ch-interactive flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted"
                  >
                    {isDbCandidate && (
                      <DbTypeIcon subtype={candidate.resourceSubtype} className="size-4 shrink-0" />
                    )}
                    <span className="truncate">{candidate.displayName || candidate.name}</span>
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                      {getTypeLabel(candidate.resourceType)}
                      {candidate.resourceSubtype ? ` · ${candidate.resourceSubtype}` : ""}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {candidatePageCount > 1 && (
            <div className="mt-3 flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={activeCandidatePage === 0}
                aria-label={t("pagination.previous")}
                onClick={() => setCandidatePage(activeCandidatePage - 1)}
              >
                {t("pagination.previousShort")}
              </Button>
              <span className="text-xs tabular-nums text-muted-foreground">
                {t("pagination.page", {
                  page: `${activeCandidatePage + 1} / ${candidatePageCount}`,
                })}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={activeCandidatePage >= candidatePageCount - 1}
                aria-label={t("pagination.next")}
                onClick={() => setCandidatePage(activeCandidatePage + 1)}
              >
                {t("pagination.nextShort")}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
