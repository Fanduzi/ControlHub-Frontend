"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { rerunInvestigation } from "@/services/investigations";

type Props = {
  runId: number;
};

export function RerunInvestigationButton({ runId }: Props) {
  const t = useTranslations("pages.investigationDetail");
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRerun() {
    setSubmitting(true);
    setError(null);
    try {
      const run = await rerunInvestigation(runId);
      router.push(`/investigations/${run.id}`);
    } catch {
      setError(t("rerunFailed"));
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-1">
      <Button type="button" size="sm" onClick={handleRerun} disabled={submitting}>
        {submitting ? t("rerunning") : t("rerun")}
      </Button>
      <p className="text-xs text-muted-foreground">{t("rerunHint")}</p>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
