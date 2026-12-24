import type {
  DBFleetHealthSummaryItem,
  DBHealthCheckStatus,
  DBHealthFindingSeverity,
  DBHealthGrade,
  DBHealthScoringWeights,
} from "@/types/db-diagnostics";

export type DBHealthGradeBucket = "all" | "ab" | "c" | "df" | "unscored";

export const DB_HEALTH_GRADE_BUCKETS: readonly DBHealthGradeBucket[] = [
  "all",
  "ab",
  "c",
  "df",
  "unscored",
];

export function isDBHealthGradeBucket(
  value: string | null | undefined,
): value is DBHealthGradeBucket {
  return (
    value === "all" ||
    value === "ab" ||
    value === "c" ||
    value === "df" ||
    value === "unscored"
  );
}

export function healthItemMatchesGradeBucket(
  item: DBFleetHealthSummaryItem | undefined,
  bucket: DBHealthGradeBucket,
): boolean {
  if (bucket === "all") return true;
  // Distinguish an explicit diagnostic target with grade "unknown" / null score
  // from resources absent from the diagnostic fleet (e.g. Redis, MongoDB, unbound DBs).
  if (!item) return false;
  const grade: DBHealthGrade =
    item.overallScore !== null ? item.grade : "unknown";
  switch (bucket) {
    case "ab":
      return grade === "A" || grade === "B";
    case "c":
      return grade === "C";
    case "df":
      return grade === "D" || grade === "F";
    case "unscored":
      return grade === "unknown";
  }
}

export function healthGradeToneClass(grade: DBHealthGrade | string): string {
  switch (grade) {
    case "A":
    case "B":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "C":
      return "border-amber-500/40 bg-amber-500/12 text-amber-800 dark:text-amber-300";
    case "D":
    case "F":
      return "border-rose-500/45 bg-rose-500/12 text-rose-700 dark:text-rose-300";
    default:
      return "border-border bg-muted text-muted-foreground";
  }
}

export function healthGradeStrokeColor(grade: DBHealthGrade | string): string {
  switch (grade) {
    case "A":
    case "B":
      return "var(--status-success)";
    case "C":
      return "var(--status-warning)";
    case "D":
    case "F":
      return "var(--status-danger)";
    default:
      return "var(--muted-foreground)";
  }
}

export function healthCheckStatusToneClass(
  status: DBHealthCheckStatus,
): string {
  switch (status) {
    case "available":
      return "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "partial":
      return "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "permission_denied":
      return "border-destructive/40 bg-destructive/10 text-destructive";
    case "unavailable":
    case "unsupported":
    default:
      return "border-border bg-muted text-muted-foreground";
  }
}

export function healthFindingSeverityToneClass(
  severity: DBHealthFindingSeverity,
): string {
  switch (severity) {
    case "critical":
      return "border-destructive/45 bg-destructive/12 text-destructive";
    case "warning":
      return "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300";
    case "info":
    default:
      return "border-primary/35 bg-primary/10 text-primary";
  }
}

export function formatScoreDelta(delta: number | null | undefined): string {
  if (typeof delta !== "number" || !Number.isFinite(delta)) return "";
  if (delta > 0) return `+${Math.round(delta)}`;
  return `${Math.round(delta)}`;
}

export function buildTableLifecycleHref(params: {
  targetId: number;
  database?: string | null;
  schema?: string | null;
  table: string;
}): string {
  const search = new URLSearchParams();
  search.set("targetId", String(params.targetId));
  if (params.database?.trim()) {
    search.set("database", params.database.trim());
  }
  if (params.schema?.trim()) {
    search.set("schema", params.schema.trim());
  }
  search.set("table", params.table.trim());
  search.set("panel", "lifecycle");
  return `/databases/dictionary?${search.toString()}`;
}

export function sumScoringWeights(weights: DBHealthScoringWeights): number {
  return (
    weights.schemaDesign +
    weights.indexHygiene +
    weights.storageBloat +
    weights.capacityRunway +
    weights.runtimeStability
  );
}
