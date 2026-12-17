"use client";

import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type {
  DBDiagCapabilityStatus,
  DBDiagEngine,
  DBDiagExternalStatus,
  DBDiagHealthStatus,
  DBRemediationStatus,
} from "@/types/db-diagnostics";

export function healthStatusToneClass(status: DBDiagHealthStatus): string {
  switch (status) {
    case "healthy":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "warning":
      return "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "critical":
      return "border-destructive/40 bg-destructive/10 text-destructive";
    case "unreachable":
      return "border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-300";
  }
}

export function capabilityStatusToneClass(
  status: DBDiagCapabilityStatus | DBDiagExternalStatus,
): string {
  switch (status) {
    case "available":
      return "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "denied":
    case "unreachable":
      return "border-destructive/35 bg-destructive/10 text-destructive";
    case "ambiguous":
    case "not_found":
      return "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "unsupported":
    case "disabled":
    case "unconfigured":
    case "unknown":
    default:
      return "border-border bg-muted/60 text-muted-foreground";
  }
}

export function remediationStatusToneClass(status: DBRemediationStatus): string {
  switch (status) {
    case "delivered":
    case "observed_ended":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "unknown":
    case "intent_committed":
      return "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300";
    case "rejected_stale":
    case "not_found":
      return "border-border bg-muted text-muted-foreground";
    case "failed":
    default:
      return "border-destructive/40 bg-destructive/10 text-destructive";
  }
}

export function DBDiagStatusBadge({
  status,
  testId,
}: {
  status: DBDiagHealthStatus;
  testId?: string;
}) {
  const t = useTranslations("dbDiagnostics.health");
  return (
    <Badge
      variant="outline"
      data-testid={testId}
      data-status={status}
      className={cn("font-medium", healthStatusToneClass(status))}
    >
      {t(status)}
    </Badge>
  );
}

export function DBDiagCapabilityBadge({
  label,
  status,
  testId,
}: {
  label?: string;
  status: DBDiagCapabilityStatus | DBDiagExternalStatus;
  testId?: string;
}) {
  const t = useTranslations("dbDiagnostics.capability");
  const statusLabel = t.has(status) ? t(status) : status;
  return (
    <Badge
      variant="outline"
      data-testid={testId}
      data-capability-status={status}
      className={cn("gap-1.5 font-normal", capabilityStatusToneClass(status))}
    >
      {label ? <span className="font-medium text-foreground">{label}:</span> : null}
      <span>{statusLabel}</span>
    </Badge>
  );
}

export function formatServerFlavorLabel(
  flavor: string,
  engine?: DBDiagEngine,
): string {
  const normalized = flavor.trim().toLowerCase();
  if (!normalized) {
    if (engine === "postgresql") return "PostgreSQL";
    if (engine === "tidb") return "TiDB";
    if (engine === "mysql") return "MySQL";
    return "Unknown";
  }
  if (normalized.includes("mariadb")) return "MariaDB";
  if (normalized.includes("percona") || normalized.includes("pxc")) {
    return "Percona";
  }
  if (normalized.includes("tidb")) return "TiDB";
  if (normalized.includes("postgres") || normalized === "pg") {
    return "PostgreSQL";
  }
  if (normalized.includes("mysql")) return "MySQL";
  return flavor;
}

export function DBDiagFlavorBadge({
  flavor,
  version,
  engine,
  testId,
}: {
  flavor: string;
  version: string;
  engine?: DBDiagEngine;
  testId?: string;
}) {
  const flavorLabel = formatServerFlavorLabel(flavor, engine);
  const trimmedVersion = version.trim();
  const display = trimmedVersion
    ? trimmedVersion.toLowerCase().startsWith(flavorLabel.toLowerCase())
      ? trimmedVersion
      : `${flavorLabel} ${trimmedVersion}`
    : flavorLabel;
  return (
    <Badge
      variant="secondary"
      data-testid={testId}
      className="font-mono text-xs font-medium"
    >
      {display}
    </Badge>
  );
}

export function formatMs(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  if (value >= 1000) {
    return `${(value / 1000).toFixed(value >= 10_000 ? 1 : 2)} s`;
  }
  return `${Math.round(value)} ms`;
}

export function formatSec(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  if (value >= 3600) {
    return `${(value / 3600).toFixed(1)} h`;
  }
  if (value >= 60) {
    return `${Math.floor(value / 60)}m ${Math.round(value % 60)}s`;
  }
  return `${Math.round(value)} s`;
}

export function formatBytes(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  if (value < 1024) return `${value} B`;
  const units = ["KiB", "MiB", "GiB", "TiB"] as const;
  let size = value / 1024;
  let idx = 0;
  while (size >= 1024 && idx < units.length - 1) {
    size /= 1024;
    idx += 1;
  }
  return `${size.toFixed(size >= 100 ? 0 : 1)} ${units[idx]}`;
}

export function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return `${value.toFixed(1)}%`;
}

/**
 * Generates an RFC-compliant idempotency key matching ^[A-Za-z0-9._:-]{1,64}$.
 */
export function generateRemediationIdempotencyKey(resourceId: number): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `rem-${resourceId}-${crypto.randomUUID()}`.slice(0, 64);
  }
  const randomPart = Math.random().toString(36).slice(2, 12);
  return `rem-${resourceId}-${Date.now()}-${randomPart}`.slice(0, 64);
}

export type Rfc3339NanoInstant = {
  readonly epochSec: number;
  readonly nanos: number;
};

const RFC3339_NANO_RE =
  /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?([Zz]|([+-])(\d{2}):(\d{2}))$/;

/**
 * Parses an RFC3339 / RFC3339Nano timestamp into exact UTC epoch seconds +
 * 9-digit nanoseconds without truncating sub-millisecond precision (unlike Date.parse).
 */
export function parseRfc3339NanoInstant(
  value: string | null | undefined,
): Rfc3339NanoInstant | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = RFC3339_NANO_RE.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const frac = match[7] ?? "";
  const tz = match[8]!;

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return null;
  }

  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  if (!Number.isFinite(utcMs)) return null;
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute ||
    check.getUTCSeconds() !== second
  ) {
    return null;
  }

  let offsetSec = 0;
  if (tz !== "Z" && tz !== "z") {
    const sign = match[9] === "-" ? -1 : 1;
    const tzHour = Number(match[10]);
    const tzMin = Number(match[11]);
    if (tzHour > 23 || tzMin > 59) return null;
    offsetSec = sign * (tzHour * 3600 + tzMin * 60);
  }

  const epochSec = Math.floor(utcMs / 1000) - offsetSec;
  const nanos = frac ? Number(frac.padEnd(9, "0")) : 0;
  if (!Number.isSafeInteger(epochSec) || !Number.isSafeInteger(nanos)) {
    return null;
  }
  return { epochSec, nanos };
}

export function areRfc3339NanoInstantsEqual(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const parsedA = parseRfc3339NanoInstant(a);
  const parsedB = parseRfc3339NanoInstant(b);
  if (!parsedA || !parsedB) return false;
  return (
    parsedA.epochSec === parsedB.epochSec && parsedA.nanos === parsedB.nanos
  );
}

export function isValidPositivePgPid(
  value: number | string | null | undefined,
): boolean {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^[1-9]\d*$/.test(trimmed)) return false;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed > 0;
  }
  return false;
}

export function hasValidPgSessionIdentity(
  pid: number | string | null | undefined,
  backendStart: string | null | undefined,
): boolean {
  return (
    isValidPositivePgPid(pid) && parseRfc3339NanoInstant(backendStart) !== null
  );
}
