import Link from "@/lib/link";
import { useLocale, useTranslations } from "use-intl";

import type { PGLockEvidence as Evidence } from "@/types/query-execution";

export function PGLockEvidence({ evidence }: { evidence?: Evidence }) {
  const t = useTranslations("queryWorkbench.lockEvidence");
  const locale = useLocale();
  const observed = evidence?.status === "lock_wait_observed";
  const time = observed ? evidence.wait.observedAt : evidence?.recordedAt;
  const format = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "medium" });
  return (
    <section className="rounded-md border p-3 text-sm" aria-label={t("title")}>
      <h3 className="font-medium">{t("title")}</h3>
      <p className="mt-1 text-muted-foreground">
        {t(!evidence ? "unavailable" : observed ? "observed" : "notObserved")}
      </p>
      {observed && <p className="mt-1">
        {evidence.wait.blockingSessions > 0 ? t("blockers", { count: evidence.wait.blockingSessions }) : t("noBlockerCount")}
      </p>}
      {time && <p className="mt-1 text-muted-foreground">
        {t(observed ? "observedAt" : "recordedAt")} <time dateTime={time}>{format.format(new Date(time))}</time>
      </p>}
      {observed && <Link className="mt-2 inline-block underline underline-offset-4"
        href={`/resources/${evidence.targetId}?symptomAt=${encodeURIComponent(evidence.wait.observedAt)}#deployment-investigation`}>
        {t("openDatabase")}
      </Link>}
    </section>
  );
}
