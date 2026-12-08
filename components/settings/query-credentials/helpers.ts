"use client";

import { useMediaQuery } from "@/hooks/use-media-query";
import type { QueryTarget } from "@/types/query-target";
import type {
  QueryCredentialEnvironmentPolicy,
  QueryCredentialRuntimeStatus,
  QueryCredentialWritableEnvironmentPolicy,
} from "@/types/query-credential";
import {
  credentialRowKey,
  isCompositeCredentialTarget,
} from "@/lib/query-credential-operations";

// ---------------------------------------------------------------------------
// Credential fetch units — one unit per addressable connection row
// ---------------------------------------------------------------------------

export type CredentialFetchUnit =
  | { kind: "fetch"; rowKey: string; resourceId: number; database?: string }
  | { kind: "unavailable"; rowKey: string };

/**
 * Expand one target into its credential fetch units. Legacy targets produce
 * one (resourceId) unit; composite PostgreSQL targets produce one
 * (resourceId, database) unit per enumerated connection, or a single
 * "unavailable" marker when the backend does not enumerate connections —
 * the ?database= selector is then unknown and any request must fail.
 */
export function credentialFetchUnits(target: QueryTarget): CredentialFetchUnit[] {
  if (isCompositeCredentialTarget(target)) {
    const connections = target.connections ?? [];
    if (connections.length === 0) {
      return [
        { kind: "unavailable", rowKey: credentialRowKey(target.resourceId) },
      ];
    }
    return connections.map((connection) => ({
      kind: "fetch",
      rowKey: credentialRowKey(target.resourceId, connection.database),
      resourceId: target.resourceId,
      database: connection.database,
    }));
  }
  return [
    {
      kind: "fetch",
      rowKey: credentialRowKey(target.resourceId),
      resourceId: target.resourceId,
    },
  ];
}

// ---------------------------------------------------------------------------
// Concurrency limit for credential status fan-out
// ---------------------------------------------------------------------------
export const FAN_OUT_CONCURRENCY = 4;
export const CREDENTIAL_PAGE_SIZES = [25, 50, 100] as const;
export type CredentialPageSize = (typeof CREDENTIAL_PAGE_SIZES)[number];
export const MOBILE_BREAKPOINT = 640;

export function toCredentialPageSize(pageSize: number): CredentialPageSize {
  if (pageSize === 50 || pageSize === 100) {
    return pageSize;
  }
  return 25;
}

export function toCredentialPageSizeFromValue(
  pageSize: string | null,
): CredentialPageSize | null {
  switch (pageSize) {
    case "25":
      return 25;
    case "50":
      return 50;
    case "100":
      return 100;
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------

export function useIsMobile(breakpoint = MOBILE_BREAKPOINT): boolean {
  return !useMediaQuery(`(min-width: ${breakpoint}px)`, true);
}


export function canOnboard(target: { engine: string; environment: string }): boolean {
  return (target.engine === "mysql" || target.engine === "postgresql") &&
    (target.environment === "Development" || target.environment === "Staging");
}


export function toWritablePolicy(
  policy: QueryCredentialEnvironmentPolicy,
): QueryCredentialWritableEnvironmentPolicy {
  if (policy === "all_environments") return "all_environments";
  return "non_prod_only";
}

export function getRuntimeTone(
  status: QueryCredentialRuntimeStatus,
): "green" | "amber" | "red" {
  switch (status) {
    case "secret_resolved":
      return "green";
    case "missing_metadata":
    case "disabled":
    case "policy_blocked":
    case "secret_missing":
    case "incomplete_connection":
      return "amber";
    case "invalid_ref":
    case "binding_mismatch":
    case "unsupported_target":
      return "red";
    default:
      return "amber";
  }
}
