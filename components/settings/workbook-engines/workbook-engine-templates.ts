import type { WorkbookEngineType } from "@/types/workbook-engine-config";

export const WORKBOOK_ENGINE_TYPES: readonly WorkbookEngineType[] = [
  "clickhouse",
  "redis",
  "mongodb",
];

export const CREDENTIAL_REF_RE = /^[A-Z0-9_]{1,64}$/;

const FORBIDDEN_SECRET_KEYS = new Set([
  "password",
  "passwd",
  "pwd",
  "pass",
  "dsn",
  "uri",
  "connectionstring",
  "connstr",
  "connectionurl",
  "connectionuri",
  "secret",
  "token",
  "apikey",
  "privatekey",
  "clientkey",
  "authkey",
  "credentials",
]);

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[_ -]/g, "");
}

function hasForbiddenSecretKey(
  node: unknown,
  depth = 0,
  skipDepth = 0,
): boolean {
  if (depth > 16 || node === null || node === undefined) return false;
  if (typeof node === "string") {
    return (
      node.toUpperCase().includes("PRIVATE KEY") ||
      /[a-z][a-z0-9+.-]*:\/\/[^/\s@]+:[^/\s@]+@/i.test(node)
    );
  }
  if (Array.isArray(node)) {
    return node.some((item) => hasForbiddenSecretKey(item, depth + 1, skipDepth));
  }
  if (typeof node === "object") {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (skipDepth === 0 && FORBIDDEN_SECRET_KEYS.has(normalizeKey(k))) {
        return true;
      }
      let nextSkip = 0;
      if (skipDepth > 0) {
        nextSkip = skipDepth - 1;
      } else if (depth === 0) {
        if (
          k === "keys" ||
          k === "listKeys" ||
          k === "hashKeys" ||
          k === "setKeys" ||
          k === "zsetKeys" ||
          k === "metadataKeys" ||
          k === "tables"
        ) {
          nextSkip = 1;
        } else if (k === "collections" || k === "hashFields") {
          nextSkip = 2;
        }
      }
      if (hasForbiddenSecretKey(v, depth + 1, nextSkip)) {
        return true;
      }
    }
  }
  return false;
}

export function buildWorkbookEngineStarterConfig(
  engine: WorkbookEngineType,
): Record<string, unknown> {
  switch (engine) {
    case "clickhouse":
      return {
        address: "127.0.0.1:8123",
        database: "analytics",
        user: "controlhub_ro",
        users: [1],
        tables: {
          events: {
            uuid: "11111111-1111-4111-8111-111111111111",
            columns: ["event_id", "created_at"],
            worksheet: true,
          },
        },
      };
    case "redis":
      return {
        address: "127.0.0.1:6379",
        user: "controlhub_ro",
        users: [1],
        keys: {
          "session:health": "raw_copy_allowed",
        },
        allowSlowlog: true,
      };
    case "mongodb":
      return {
        address: "127.0.0.1:27017",
        database: "app",
        user: "controlhub_ro",
        users: [1],
        collections: {
          orders: {
            _id: "raw_copy_allowed",
            status: "raw_copy_allowed",
          },
        },
        allowAggregate: false,
      };
  }
}

export function parseWorkbookEngineConfigJson(raw: string):
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; reason: "invalid_json" | "not_object" | "forbidden_secret" } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "not_object" };
  }
  if (hasForbiddenSecretKey(parsed)) {
    return { ok: false, reason: "forbidden_secret" };
  }
  return { ok: true, value: parsed as Record<string, unknown> };
}
