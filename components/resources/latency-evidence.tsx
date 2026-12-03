import { getTranslations } from "next-intl/server";

import type { AppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import type { InvestigationLatency } from "@/types/resource";

type Props = {
  latency: InvestigationLatency;
  deployedAt: string;
  locale: AppLocale;
};

const WIDTH = 640;
const HEIGHT = 170;
const PAD = 18;

export async function LatencyEvidence({ latency, deployedAt, locale }: Props) {
  const t = await getTranslations("pages.resourceDetail.serviceInvestigation");
  const format = (value: string) => formatDateTime(value, locale);
  const start = Date.parse(latency.start);
  const end = Date.parse(latency.end);
  const span = end - start;
  const x = (at: number) => (span <= 0 ? PAD : PAD + ((at - start) / span) * (WIDTH - PAD * 2));
  const seconds = latency.points.map((point) => point.seconds);
  const peak = seconds.length > 0 ? Math.max(...seconds) : 0;
  const scale = peak > 0 ? peak : 1;
  const y = (value: number) => HEIGHT - PAD - (value / scale) * (HEIGHT - PAD * 2);
  const readable = (value: number) => (value >= 10 ? value.toFixed(1) : value.toFixed(3));

  // A missing step breaks the line instead of drawing a straight segment across it.
  const segments: string[] = [];
  let current: string[] = [];
  let previous: number | null = null;
  for (const point of latency.points) {
    const at = Date.parse(point.at);
    if (previous !== null && at - previous > latency.stepSeconds * 1500) {
      segments.push(current.join(" "));
      current = [];
    }
    current.push(`${x(at).toFixed(1)},${y(point.seconds).toFixed(1)}`);
    previous = at;
  }
  if (current.length > 0) {
    segments.push(current.join(" "));
  }
  const marker = x(Date.parse(deployedAt));

  return (
    <figure className="space-y-2 rounded-md border border-border p-3">
      <figcaption className="space-y-1">
        <h3 className="font-semibold">{t("latency.title")}</h3>
        <p className="text-xs text-muted-foreground">{t("latency.source", { source: latency.source, metric: latency.metric })}</p>
        <p className="text-xs text-muted-foreground">
          {t("latency.window")} <time dateTime={latency.start}>{format(latency.start)}</time>
          {" – "}<time dateTime={latency.end}>{format(latency.end)}</time>
          {" · "}{t("latency.step", { seconds: latency.stepSeconds })}
          {latency.sampledAt ? <>{" · "}<time dateTime={latency.sampledAt}>{t("latency.sampled", { at: format(latency.sampledAt) })}</time></> : null}
        </p>
      </figcaption>
      {latency.state === "available" ? (
        <>
          <svg
            role="img"
            aria-label={t("latency.chartLabel", { count: latency.points.length, peak: readable(peak), at: format(deployedAt) })}
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            className="h-44 w-full"
          >
            <line x1={PAD} y1={y(0)} x2={WIDTH - PAD} y2={y(0)} className="stroke-border" strokeWidth="1" />
            <line x1={marker} y1={PAD} x2={marker} y2={HEIGHT - PAD} className="stroke-amber-600 dark:stroke-amber-400" strokeWidth="1" strokeDasharray="4 3" />
            <text x={Math.min(marker + 4, WIDTH - PAD - 48)} y={PAD + 10} className="fill-amber-700 text-[10px] dark:fill-amber-300">
              {t("latency.deployment")}
            </text>
            {segments.map((segment) => (
              <polyline key={segment} points={segment} fill="none" className="stroke-primary" strokeWidth="2" strokeLinejoin="round" />
            ))}
            {latency.points.map((point) => (
              <circle key={point.at} cx={x(Date.parse(point.at))} cy={y(point.seconds)} r="2" className="fill-primary">
                <title>{`${point.at} · ${point.seconds} s`}</title>
              </circle>
            ))}
          </svg>
          <p className="text-xs text-muted-foreground">
            {t("latency.range", { peak: readable(peak), count: latency.points.length })}
            {latency.hasGaps ? ` · ${t("latency.gaps")}` : null}
          </p>
        </>
      ) : (
        <p className={latency.state === "no_data" ? "text-sm" : "text-sm font-medium text-amber-700 dark:text-amber-300"}>
          {t(`latency.state.${latency.state}`)}
        </p>
      )}
    </figure>
  );
}
