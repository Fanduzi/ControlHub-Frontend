import { getTranslations } from "next-intl/server";

import type { AppLocale } from "@/i18n/locales";
import { formatDateTime } from "@/lib/format";
import type { InvestigationErrorRate } from "@/types/resource";

type Props = {
  errorRate: InvestigationErrorRate;
  deployedAt: string;
  locale: AppLocale;
};

const WIDTH = 640;
const HEIGHT = 170;
const PAD = 18;

export async function ErrorRateEvidence({ errorRate, deployedAt, locale }: Props) {
  const t = await getTranslations("pages.resourceDetail.serviceInvestigation");
  const format = (value: string) => (Number.isFinite(Date.parse(value)) ? formatDateTime(value, locale) : value);
  const start = Date.parse(errorRate.start);
  const end = Date.parse(errorRate.end);
  const span = end - start;
  const validSpan = Number.isFinite(start) && Number.isFinite(end) && span > 0;
  const x = (at: number) => (!validSpan || !Number.isFinite(at) ? PAD : PAD + ((at - start) / span) * (WIDTH - PAD * 2));
  const validPoints = errorRate.points.filter((point) => Number.isFinite(Date.parse(point.at)) && Number.isFinite(point.ratio));
  const ratios = validPoints.map((point) => point.ratio);
  const peak = ratios.length > 0 ? Math.max(...ratios) : 0;
  const scale = peak > 0 ? peak : 1;
  const y = (value: number) => HEIGHT - PAD - (value / scale) * (HEIGHT - PAD * 2);
  const peakPercent = peak * 100;
  const readablePeak = peakPercent.toFixed(peakPercent > 0 && peakPercent < 0.1 ? 2 : 1);

  // Keep missing samples visible as gaps in the chart.
  const segments: string[] = [];
  let current: string[] = [];
  let previous: number | null = null;
  for (const point of validPoints) {
    const at = Date.parse(point.at);
    if (previous !== null && at - previous > errorRate.stepSeconds * 1500) {
      segments.push(current.join(" "));
      current = [];
    }
    current.push(`${x(at).toFixed(1)},${y(point.ratio).toFixed(1)}`);
    previous = at;
  }
  if (current.length > 0) {
    segments.push(current.join(" "));
  }
  const marker = x(Date.parse(deployedAt));
  const showSampledAt = (errorRate.state === "available" || errorRate.state === "no_data") && Boolean(errorRate.sampledAt);

  return (
    <figure className="space-y-2 rounded-md border border-border p-3">
      <figcaption className="space-y-1">
        <h3 className="font-semibold">{t("errorRate.title")}</h3>
        {errorRate.metric ? (
          <p className="text-xs text-muted-foreground">{t("errorRate.source", { source: errorRate.source, metric: errorRate.metric })}</p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          {t("errorRate.window")} <time dateTime={errorRate.start}>{format(errorRate.start)}</time>
          {" – "}<time dateTime={errorRate.end}>{format(errorRate.end)}</time>
          {" · "}{t("errorRate.step", { seconds: errorRate.stepSeconds })}
          {showSampledAt && errorRate.sampledAt ? <>{" · "}<time dateTime={errorRate.sampledAt}>{t("errorRate.sampled", { at: format(errorRate.sampledAt) })}</time></> : null}
        </p>
      </figcaption>
      {errorRate.state === "available" ? (
        <>
          <svg
            role="img"
            aria-label={t("errorRate.chartLabel", { count: validPoints.length, peak: readablePeak, at: format(deployedAt) })}
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            className="h-44 w-full"
          >
            <line x1={PAD} y1={y(0)} x2={WIDTH - PAD} y2={y(0)} className="stroke-border" strokeWidth="1" />
            <line x1={marker} y1={PAD} x2={marker} y2={HEIGHT - PAD} className="stroke-amber-600 dark:stroke-amber-400" strokeWidth="1" strokeDasharray="4 3" />
            <text x={Math.min(marker + 4, WIDTH - PAD - 48)} y={PAD + 10} className="fill-amber-700 text-[10px] dark:fill-amber-300">
              {t("errorRate.deployment")}
            </text>
            {segments.map((segment, index) => (
              <polyline key={`${segment}-${index}`} points={segment} fill="none" className="stroke-primary" strokeWidth="2" strokeLinejoin="round" />
            ))}
            {validPoints.map((point) => (
              <circle key={point.at} cx={x(Date.parse(point.at))} cy={y(point.ratio)} r="2" className="fill-primary">
                <title>{`${point.at} · ${(point.ratio * 100).toFixed(2)}%`}</title>
              </circle>
            ))}
          </svg>
          <p className="text-xs text-muted-foreground">
            {t("errorRate.range", { peak: readablePeak, count: validPoints.length })}
            {errorRate.hasGaps ? ` · ${t("errorRate.gaps")}` : null}
          </p>
        </>
      ) : (
        <p className={errorRate.state === "no_data" ? "text-sm" : "text-sm font-medium text-amber-700 dark:text-amber-300"}>
          {t(`errorRate.state.${errorRate.state}`)}
        </p>
      )}
    </figure>
  );
}
