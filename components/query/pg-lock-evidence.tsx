import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { getPGLockEvidence } from "@/services/query-executions";
import type { PGLockEvidence as Evidence } from "@/types/query-execution";

export function PGLockEvidence({ executionId }: { executionId: string }) {
  const t = useTranslations("queryWorkbench.lockEvidence");
  const locale = useLocale();
  const [loaded, setLoaded] = useState<{ id: string; evidence: Evidence | null }>();

  useEffect(() => {
    const controller = new AbortController();
    void getPGLockEvidence(executionId, controller.signal).then(
      (evidence) => {
        if (!controller.signal.aborted) {
          setLoaded({ id: executionId, evidence: evidence.executionId === executionId ? evidence : null });
        }
      },
      () => { if (!controller.signal.aborted) setLoaded({ id: executionId, evidence: null }); },
    );
    return () => controller.abort();
  }, [executionId]);

  const evidence = loaded?.id === executionId ? loaded.evidence : undefined;
  const observed = evidence?.status === "lock_wait_observed";
  const time = observed ? evidence.wait.observedAt : evidence?.recordedAt;
  const format = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "medium" });
  return (
    <section className="rounded-md border p-3 text-sm" aria-label={t("title")}>
      <h3 className="font-medium">{t("title")}</h3>
      <p role="status" className="mt-1 text-muted-foreground">
        {evidence === undefined ? t("loading") : evidence === null ? t("unavailable") : observed ? t("observed") : t("notObserved")}
      </p>
      {observed && <p className="mt-1">
        {evidence.wait.blockingSessions > 0 ? t("blockers", { count: evidence.wait.blockingSessions }) : t("noBlockerCount")}
      </p>}
      {time && <p className="mt-1 text-muted-foreground">
        {t(observed ? "observedAt" : "recordedAt")} <time dateTime={time}>{format.format(new Date(time))}</time>
      </p>}
    </section>
  );
}
