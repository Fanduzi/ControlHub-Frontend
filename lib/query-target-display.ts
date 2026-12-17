import type {
  QueryKind,
  QueryTarget,
  QueryTargetConnection,
  QueryTargetReadiness,
} from "@/types/query-target";

/**
 * Client-side filter state for the Query Workbench. Query kind and readiness
 * are derived by the backend and filtered on the client; engine and q are
 * convenience filters over the already-fetched target list.
 */
export type WorkbenchFilters = {
  q: string;
  engine: string;
  queryKind: string;
  readiness: string;
};

export const EMPTY_FILTERS: WorkbenchFilters = {
  q: "",
  engine: "",
  queryKind: "",
  readiness: "",
};

/** Closed option sets for the filter dropdowns. */
export const QUERY_KIND_OPTIONS: QueryKind[] = [
  "sql",
  "redis",
  "mongo",
  "unsupported",
];

export const READINESS_OPTIONS: QueryTargetReadiness[] = [
  "ready",
  "missing_connection",
  "credential_required",
  "unsupported_engine",
  "disabled",
];

/** Sentinel used by filter selects to represent "no filter". */
export const ALL_FILTER_VALUE = "all";

export function isAllFilter(value: string): boolean {
  return value === "" || value === ALL_FILTER_VALUE;
}

/**
 * Apply the workbench filters to a target list. Pure and immutable — returns a
 * new array, never mutates the input.
 */
export function filterTargets(
  targets: QueryTarget[],
  filters: WorkbenchFilters,
): QueryTarget[] {
  const q = filters.q.trim().toLowerCase();

  return targets.filter((target) => {
    if (
      !isAllFilter(filters.engine) &&
      target.connectionContext.engine.toLowerCase() !== filters.engine.toLowerCase()
    ) {
      return false;
    }

    if (!isAllFilter(filters.queryKind) && target.capability.queryKind !== filters.queryKind) {
      return false;
    }

    if (!isAllFilter(filters.readiness) && target.readiness !== filters.readiness) {
      return false;
    }

    if (q) {
      const haystack = [
        target.displayName,
        target.resourceName,
        target.connectionContext.engine,
        target.connectionContext.environment,
        target.connectionContext.host,
        target.connectionContext.owner,
        target.connectionContext.clusterName ?? "",
        target.readiness,
        String(target.connectionContext.port),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) {
        return false;
      }
    }

    return true;
  });
}

/** Unique, sorted engine strings present in the target list. */
export function collectEngines(targets: QueryTarget[]): string[] {
  return [...new Set(targets.map((target) => target.connectionContext.engine))]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
}

/** Ready targets first, then alphabetically by display name. */
export function sortTargetsForPicker(targets: QueryTarget[]): QueryTarget[] {
  return [...targets].sort((a, b) => {
    const aReady = a.readiness === "ready" ? 0 : 1;
    const bReady = b.readiness === "ready" ? 0 : 1;
    if (aReady !== bReady) return aReady - bReady;
    return a.displayName.localeCompare(b.displayName);
  });
}

export type TargetGroup = {
  environment: string;
  clusters: {
    clusterName: string | null;
    targets: QueryTarget[];
  }[];
};

/** Group targets by environment and cluster, sorting ready groups first. */
export function groupTargetsByEnvironmentAndCluster(
  targets: QueryTarget[],
  unknownLabel = "Unknown",
): TargetGroup[] {
  const byEnv = new Map<string, Map<string | null, QueryTarget[]>>();

  for (const target of targets) {
    const env = target.connectionContext.environment || unknownLabel;
    const cluster = target.connectionContext.clusterName || null;
    if (!byEnv.has(env)) byEnv.set(env, new Map());
    if (!byEnv.get(env)!.has(cluster)) byEnv.get(env)!.set(cluster, []);
    byEnv.get(env)!.get(cluster)!.push(target);
  }

  return [...byEnv.entries()]
    .map(([environment, clusters]) => {
      const sortedClusters = [...clusters.entries()]
        .map(([clusterName, clusterTargets]) => ({
          clusterName,
          targets: sortTargetsForPicker(clusterTargets),
        }))
        .sort((a, b) => {
          const aHasReady = a.targets.some((t) => t.readiness === "ready") ? 0 : 1;
          const bHasReady = b.targets.some((t) => t.readiness === "ready") ? 0 : 1;
          if (aHasReady !== bHasReady) return aHasReady - bHasReady;
          return (a.clusterName ?? "").localeCompare(b.clusterName ?? "");
        });
      return {
        environment,
        clusters: sortedClusters,
      };
    })
    .sort((a, b) => {
      const aHasReady = a.clusters.some((c) =>
        c.targets.some((t) => t.readiness === "ready"),
      )
        ? 0
        : 1;
      const bHasReady = b.clusters.some((c) =>
        c.targets.some((t) => t.readiness === "ready"),
      )
        ? 0
        : 1;
      if (aHasReady !== bHasReady) return aHasReady - bHasReady;
      return a.environment.localeCompare(b.environment);
    });
}

/**
 * Structured host/port display so the UI never renders a degenerate `:0` or
 * `:port` for missing_connection targets. Pure — takes no translator; the
 * caller resolves the incomplete case to a localized label.
 */
export type HostPortDisplay =
  | { kind: "complete"; value: string }
  | { kind: "hostOnly"; value: string }
  | { kind: "incomplete" };

export function describeHostPort(host: string, port: number): HostPortDisplay {
  const trimmedHost = (host ?? "").trim();
  const hasHost = trimmedHost !== "";
  const hasPort = typeof port === "number" && port > 0;

  if (hasHost && hasPort) {
    return { kind: "complete", value: `${trimmedHost}:${port}` };
  }
  if (hasHost) {
    return { kind: "hostOnly", value: trimmedHost };
  }
  return { kind: "incomplete" };
}

/**
 * Render a host/port label, falling back to the supplied localized label when
 * connection metadata is incomplete. The caller passes the translated label so
 * this helper stays pure (no translation hook).
 */
export function formatHostPortLabel(
  host: string,
  port: number,
  incompleteLabel: string,
): string {
  const display = describeHostPort(host, port);
  return display.kind === "incomplete" ? incompleteLabel : display.value;
}

/**
 * Known backend credentialState values. Phase 36A always returns
 * missing_readonly_credential; the rest are documented for future phases.
 * Phase 38A adds secret_missing and binding_mismatch for runtime status
 * surfaced through the governance panel. Unknown values fall back to a
 * humanized raw string.
 */
export const KNOWN_CREDENTIAL_STATES = new Set<string>([
  "missing_readonly_credential",
  "configured_readonly_credential",
  "not_required",
  "unknown",
  "secret_missing",
  "secret_resolved",
  "binding_mismatch",
  "invalid_ref",
  "missing_metadata",
  "unsupported_target",
  "incomplete_connection",
  "disabled",
  "policy_blocked",
]);

/** Known backend missingFields values. */
export const KNOWN_MISSING_FIELDS = new Set<string>([
  "engine",
  "host",
  "port",
  "readonlyCredential",
]);

/**
 * Known backend safetyState values. A ready target reports
 * `readonly_sandbox_enabled` (Phase 37); the rest are the Phase 36
 * non-executable states. Unknown values fall back to a humanized raw string.
 */
export const KNOWN_SAFETY_STATES = new Set<string>([
  "credential_missing",
  "execution_disabled",
  "unsupported_engine",
  "connection_incomplete",
  "readonly_sandbox_enabled",
]);

/** i18n key (under queryWorkbench) for a known credentialState, or null. */
export function credentialStateLabelKey(state: string): string | null {
  return KNOWN_CREDENTIAL_STATES.has(state) ? `credentialStateValues.${state}` : null;
}

/** i18n key (under queryWorkbench) for a known missingField, or null. */
export function missingFieldLabelKey(field: string): string | null {
  return KNOWN_MISSING_FIELDS.has(field) ? `missingFieldValues.${field}` : null;
}

/** i18n key (under queryWorkbench) for a known safetyState, or null. */
export function safetyStateLabelKey(state: string): string | null {
  return KNOWN_SAFETY_STATES.has(state) ? `safetyStateValues.${state}` : null;
}

/** Translator shaped like next-intl's namespaced `t`. */
type Translator = (key: string) => string;

/**
 * Resolve a credentialState to a localized label, humanizing unknown values.
 * Centralizes the fallback so raw enums never leak to the UI.
 */
export function credentialStateLabel(t: Translator, state: string): string {
  const key = credentialStateLabelKey(state);
  return key ? t(key) : state.replaceAll("_", " ");
}

/**
 * Resolve a missingField to a localized label, falling back to the raw field.
 * Centralizes the fallback so raw field keys never leak to the UI.
 */
export function missingFieldLabel(t: Translator, field: string): string {
  const key = missingFieldLabelKey(field);
  return key ? t(key) : field;
}

/**
 * Resolve a safetyState to a localized label, humanizing unknown values.
 * Centralizes the fallback so raw enums (including the ready
 * `readonly_sandbox_enabled`) never leak to the UI.
 */
export function safetyStateLabel(t: Translator, state: string): string {
  const key = safetyStateLabelKey(state);
  return key ? t(key) : state.replaceAll("_", " ");
}

/** Known readiness values across query targets and schema catalog search. */
export const KNOWN_CATALOG_READINESS_VALUES = new Set<string>([
  "ready",
  "missing_connection",
  "credential_required",
  "unsupported_engine",
  "disabled",
  "metadata_only",
]);

/** i18n key (under the queryWorkbench namespace) for a readiness label. */
export function readinessLabelKey(
  readiness: QueryTargetReadiness | "metadata_only",
): string {
  return `readinessValues.${readiness}`;
}

/**
 * Resolve a catalog-search readiness value (including `metadata_only`) to a
 * localized label, humanizing unknown values so raw i18n keys never leak.
 */
export function catalogReadinessLabel(t: Translator, readiness: string): string {
  return KNOWN_CATALOG_READINESS_VALUES.has(readiness)
    ? t(`readinessValues.${readiness}`)
    : readiness.replaceAll("_", " ");
}

/**
 * Known backend credential runtime status values (Phase 38A). These come from
 * the credential API and are surfaced in the admin settings page and the
 * governance panel. Unknown values fall back to a humanized raw string.
 */
export const KNOWN_CREDENTIAL_RUNTIME_STATUSES = new Set<string>([
  "missing_metadata",
  "invalid_ref",
  "disabled",
  "policy_blocked",
  "secret_missing",
  "binding_mismatch",
  "secret_resolved",
  "unsupported_target",
  "incomplete_connection",
]);

/** i18n key (under queryCredentialSettings) for a runtime status, or null. */
export function credentialRuntimeStatusKey(status: string): string | null {
  return KNOWN_CREDENTIAL_RUNTIME_STATUSES.has(status) ? `runtimeStatus.${status}` : null;
}

/**
 * Resolve a credential runtime status to a localized label, humanizing
 * unknown values. Used by both the admin settings page and the governance
 * panel.
 */
export function credentialRuntimeStatusLabel(t: Translator, status: string): string {
  const key = credentialRuntimeStatusKey(status);
  return key ? t(key) : status.replaceAll("_", " ");
}

/**
 * Get the visual tone for a credential runtime status. Used by the operations
 * table to color-code status badges. Pure — no hooks.
 */
export function credentialRuntimeStatusTone(
  status: string,
): "green" | "amber" | "red" {
  switch (status) {
    case "secret_resolved":
      return "green";
    case "missing_metadata":
    case "disabled":
    case "policy_blocked":
    case "secret_missing":
    case "incomplete_connection":
    case "fetch_pending":
      return "amber";
    case "invalid_ref":
    case "binding_mismatch":
    case "unsupported_target":
    case "fetch_error":
      return "red";
    default:
      return "amber";
  }
}

/** i18n key (under the queryWorkbench namespace) for a query-kind label. */
export function queryKindLabelKey(kind: QueryKind): string {
  return `queryKindValues.${kind}`;
}

export type ConnectionReadinessClassification = {
  readonly readiness: QueryTargetReadiness;
  readonly credentialState: string;
  readonly isReady: boolean;
};

export type DerivedGovernanceReadiness = {
  readonly source: "connections" | "target";
  readonly readiness: QueryTargetReadiness;
  readonly credentialState: string;
  readonly missingFields: readonly string[];
  readonly activeConnection: QueryTargetConnection | null;
  readonly readyConnectionCount: number;
  readonly totalConnectionCount: number;
};

/**
 * Classify one composite connection row (from `target.connections[]`) into its
 * readiness and credential state, mirroring backend `applyPGConnectionReadiness`.
 */
export function classifyTargetConnectionReadiness(
  conn: QueryTargetConnection,
  target: Pick<QueryTarget, "readiness" | "missingFields" | "governance">,
): ConnectionReadinessClassification {
  if (conn.runtime) {
    switch (conn.runtime) {
      case "secret_resolved":
        if (!conn.enabled || conn.environmentPolicy === "disabled") {
          return {
            readiness: "disabled",
            credentialState: "disabled",
            isReady: false,
          };
        }
        return {
          readiness: "ready",
          credentialState: "secret_resolved",
          isReady: true,
        };
      case "incomplete_connection":
        return {
          readiness: "missing_connection",
          credentialState: "incomplete_connection",
          isReady: false,
        };
      case "disabled":
      case "policy_blocked":
      case "invalid_ref":
        return {
          readiness: "disabled",
          credentialState: conn.runtime,
          isReady: false,
        };
      case "unsupported_target":
        return {
          readiness: "unsupported_engine",
          credentialState: "unsupported_target",
          isReady: false,
        };
      default:
        return {
          readiness: "credential_required",
          credentialState: conn.runtime,
          isReady: false,
        };
    }
  }

  if (!conn.enabled || conn.environmentPolicy === "disabled") {
    return {
      readiness: "disabled",
      credentialState: "disabled",
      isReady: false,
    };
  }

  const hasEndpointGap =
    target.readiness === "missing_connection" &&
    target.missingFields.some(
      (field) => field === "host" || field === "port" || field === "engine",
    );
  if (hasEndpointGap) {
    return {
      readiness: "missing_connection",
      credentialState: "incomplete_connection",
      isReady: false,
    };
  }

  return {
    readiness: "credential_required",
    credentialState: "secret_missing",
    isReady: false,
  };
}

/**
 * Derive governance-panel readiness and credential state directly from
 * `target.connections[]` for PostgreSQL composite targets whenever connection
 * rows are present, ensuring the readiness indicator never contradicts the
 * database connections list. Retains authoritative target-level worksheet
 * readiness verbatim for non-PostgreSQL engines (Redis, MongoDB, ClickHouse,
 * MySQL, TiDB) and non-composite targets.
 */
export function deriveGovernanceReadinessFromTarget(
  target: QueryTarget,
  activeDatabase?: string | null,
): DerivedGovernanceReadiness {
  const normalizedEngine = (target.connectionContext.engine ?? "")
    .trim()
    .toLowerCase();
  const connections = target.connections;
  if (
    normalizedEngine !== "postgresql" ||
    !Array.isArray(connections) ||
    connections.length === 0
  ) {
    return {
      source: "target",
      readiness: target.readiness,
      credentialState: target.governance.credentialState,
      missingFields: target.missingFields,
      activeConnection: null,
      readyConnectionCount: 0,
      totalConnectionCount: 0,
    };
  }

  const classified = connections.map((conn) => ({
    conn,
    state: classifyTargetConnectionReadiness(conn, target),
  }));
  const readyConnectionCount = classified.filter((entry) => entry.state.isReady).length;
  const totalConnectionCount = classified.length;

  const trimmedActiveDb = activeDatabase?.trim() || "";
  if (trimmedActiveDb) {
    const matched = classified.find(
      (entry) => entry.conn.database === trimmedActiveDb,
    );
    if (matched) {
      return {
        source: "connections",
        readiness: matched.state.readiness,
        credentialState: matched.state.credentialState,
        missingFields:
          matched.state.readiness === "missing_connection"
            ? target.missingFields
            : [],
        activeConnection: matched.conn,
        readyConnectionCount,
        totalConnectionCount,
      };
    }
    return {
      source: "connections",
      readiness: "credential_required",
      credentialState: "missing_metadata",
      missingFields: target.missingFields,
      activeConnection: null,
      readyConnectionCount,
      totalConnectionCount,
    };
  }

  if (readyConnectionCount > 0) {
    const hasRuntimeResolved = classified.some(
      (entry) => entry.state.isReady && entry.conn.runtime === "secret_resolved",
    );
    return {
      source: "connections",
      readiness: "ready",
      credentialState: hasRuntimeResolved
        ? "secret_resolved"
        : "configured_readonly_credential",
      missingFields: [],
      activeConnection: null,
      readyConnectionCount,
      totalConnectionCount,
    };
  }

  if (classified.every((entry) => entry.state.readiness === "missing_connection")) {
    return {
      source: "connections",
      readiness: "missing_connection",
      credentialState: "incomplete_connection",
      missingFields: target.missingFields,
      activeConnection: null,
      readyConnectionCount,
      totalConnectionCount,
    };
  }

  if (classified.every((entry) => entry.state.readiness === "disabled")) {
    return {
      source: "connections",
      readiness: "disabled",
      credentialState: classified[0]!.state.credentialState,
      missingFields: [],
      activeConnection: null,
      readyConnectionCount,
      totalConnectionCount,
    };
  }

  if (classified.every((entry) => entry.state.readiness === "unsupported_engine")) {
    return {
      source: "connections",
      readiness: "unsupported_engine",
      credentialState: "unsupported_target",
      missingFields: [],
      activeConnection: null,
      readyConnectionCount,
      totalConnectionCount,
    };
  }

  const credentialGap =
    classified.find(
      (entry) =>
        entry.state.readiness === "credential_required" &&
        (entry.state.credentialState === "missing_metadata" ||
          entry.state.credentialState === "secret_missing" ||
          entry.state.credentialState === "binding_mismatch"),
    ) ?? classified.find((entry) => entry.state.readiness === "credential_required");

  return {
    source: "connections",
    readiness: "credential_required",
    credentialState:
      credentialGap?.state.credentialState ?? classified[0]!.state.credentialState,
    missingFields: target.missingFields,
    activeConnection: null,
    readyConnectionCount,
    totalConnectionCount,
  };
}
