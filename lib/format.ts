import { DEFAULT_LOCALE, type AppLocale } from "@/i18n/locales";

type RoleTranslationKey =
  | "profileFields.rolePrimary"
  | "profileFields.roleReplica"
  | "profileFields.roleActive"
  | "profileFields.roleStandby";

const roleTranslationKeys: Record<string, RoleTranslationKey> = {
  primary: "profileFields.rolePrimary",
  replica: "profileFields.roleReplica",
  active: "profileFields.roleActive",
  standby: "profileFields.roleStandby",
};

function resolveLocale(locale?: AppLocale) {
  if (locale) {
    return locale;
  }

  if (typeof document !== "undefined") {
    return (document.documentElement.lang || DEFAULT_LOCALE) as AppLocale;
  }

  return DEFAULT_LOCALE;
}

export function formatDateTime(value: string, locale?: AppLocale) {
  return new Intl.DateTimeFormat(resolveLocale(locale), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function formatRelativeDateTime(value: string | Date, locale?: AppLocale): string {
  const now = new Date();
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  const diffMs = now.getTime() - d.getTime();

  const isoString = typeof value === "string" ? value : value.toISOString();
  if (diffMs < 0) return formatDateTime(isoString, locale);

  const relativeTime = new Intl.RelativeTimeFormat(resolveLocale(locale), { numeric: "auto" });
  const diffMinutes = Math.floor(diffMs / (1000 * 60));
  if (diffMinutes < 1) return relativeTime.format(0, "second");
  if (diffMinutes < 60) return relativeTime.format(-diffMinutes, "minute");

  const diffHours = diffMs / (1000 * 60 * 60);
  if (diffHours < 24) return relativeTime.format(-Math.floor(diffHours), "hour");

  return formatDateTime(isoString, locale);
}

const CANONICAL_LABELS: Record<string, string> = {
  mysql: "MySQL",
  mariadb: "MariaDB",
  postgresql: "PostgreSQL",
  postgres: "PostgreSQL",
  clickhouse: "ClickHouse",
  tidb: "TiDB",
  tikv: "TiKV",
  pd: "PD",
  proxysql: "ProxySQL",
  mongodb: "MongoDB",
  redis: "Redis",
  elasticsearch: "Elasticsearch",
  opensearch: "OpenSearch",
  sqlite: "SQLite",
  starrocks: "StarRocks",
  doris: "Doris",
  milvus: "Milvus",
};

export function formatLabel(value: string) {
  const canonical = CANONICAL_LABELS[value.trim().toLowerCase()];
  if (canonical) {
    return canonical;
  }
  return value
    .replaceAll("_", " ")
    .replaceAll("-", " ")
    .replace(/\b\w/g, (segment) => segment.toUpperCase());
}

export function formatRole(
  value: string,
  translate: (key: RoleTranslationKey) => string,
) {
  return roleTranslationKeys[value]
    ? translate(roleTranslationKeys[value])
    : formatLabel(value);
}
