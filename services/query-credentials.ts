import { apiClient } from "@/services/api-client";
import type {
  QueryConnectionTestResult,
  QueryCredentialBatchStatusResponse,
  QueryCredentialSecretListResponse,
  QueryCredentialSecretRewrapResult,
  QueryCredentialSecretSummary,
  QueryCredentialStatusResponse,
  QueryCredentialUpsertRequest,
} from "@/types/query-credential";

/**
 * Credential metadata is addressed by a COMPOSITE connection key:
 * (resourceId, database). The `database` segment is required non-empty for
 * PostgreSQL targets and must be absent for MySQL/TiDB targets, whose single
 * legacy row is addressed by resourceId alone.
 */
function credentialPath(targetResourceId: number, database?: string, suffix = ""): string {
  const base = `/query-targets/${targetResourceId}/credential${suffix}`;
  return database
    ? `${base}?database=${encodeURIComponent(database)}`
    : base;
}

export function testQueryConnection(
  targetId: number,
  database: string | undefined,
  signal: AbortSignal,
): Promise<QueryConnectionTestResult> {
  return apiClient<QueryConnectionTestResult>(credentialPath(targetId, database, "/test"), {
    method: "POST",
    signal,
  });
}

/**
 * Fetch credential metadata status for a query target connection.
 *
 * Returns a stable object even when no metadata row exists. The response
 * never contains DSN or password — only opaque metadata and runtime status.
 */
export async function getQueryCredential(
  targetResourceId: number,
  database?: string,
  options?: { signal?: AbortSignal },
): Promise<QueryCredentialStatusResponse> {
  const path = credentialPath(targetResourceId, database);
  return options?.signal
    ? apiClient<QueryCredentialStatusResponse>(path, { signal: options.signal })
    : apiClient<QueryCredentialStatusResponse>(path);
}

const MAX_CREDENTIAL_BATCH_TARGETS = 100;

/**
 * Batch-fetch credential metadata statuses for multiple query targets in a
 * single request (chunked at 100 unique IDs). Never returns DSNs or secrets.
 */
export async function getQueryCredentialsBatch(
  targetResourceIds: readonly number[],
  options?: { signal?: AbortSignal },
): Promise<QueryCredentialBatchStatusResponse> {
  const unique = [
    ...new Set(targetResourceIds.filter((id) => Number.isSafeInteger(id) && id > 0)),
  ];
  if (unique.length === 0) {
    return { items: [] };
  }

  const chunks: number[][] = [];
  for (let i = 0; i < unique.length; i += MAX_CREDENTIAL_BATCH_TARGETS) {
    chunks.push(unique.slice(i, i + MAX_CREDENTIAL_BATCH_TARGETS));
  }

  const responses = await Promise.all(
    chunks.map((chunk) => {
      const searchParams = new URLSearchParams();
      for (const id of chunk) {
        searchParams.append("targetId", String(id));
      }
      const path = `/query-targets/credentials?${searchParams.toString()}`;
      return options?.signal
        ? apiClient<QueryCredentialBatchStatusResponse>(path, { signal: options.signal })
        : apiClient<QueryCredentialBatchStatusResponse>(path);
    }),
  );

  return {
    items: responses.flatMap((response) => response.items),
  };
}

/**
 * Save (create or update) credential metadata for a query target connection.
 *
 * The request body is explicitly whitelisted to contain only the allowed
 * fields. Extra properties on `input` (e.g. actorUserId, dsn, password,
 * host, port) are silently dropped. PostgreSQL connections additionally send
 * their defaultSchema, which the backend requires as part of the composite
 * identity.
 */
export async function saveQueryCredential(
  targetResourceId: number,
  input: QueryCredentialUpsertRequest,
  database?: string,
): Promise<QueryCredentialStatusResponse> {
  const body: Record<string, unknown> = {
    credentialRef: input.credentialRef,
    enabled: input.enabled,
    environmentPolicy: input.environmentPolicy,
  };
  if (input.confirmAllEnvironments !== undefined) {
    body.confirmAllEnvironments = input.confirmAllEnvironments;
  }
  if (input.defaultSchema) {
    body.defaultSchema = input.defaultSchema;
  }
  return apiClient<QueryCredentialStatusResponse>(
    credentialPath(targetResourceId, database),
    {
      method: "PUT",
      body: JSON.stringify(body),
    },
  );
}

/**
 * Delete credential metadata for a query target connection.
 *
 * After deletion, the target remains visible and locked as
 * credential_required.
 */
export async function deleteQueryCredential(
  targetResourceId: number,
  database?: string,
): Promise<void> {
  return apiClient<void>(credentialPath(targetResourceId, database), {
    method: "DELETE",
  });
}

/**
 * List metadata summaries for all AES-256-GCM encrypted managed query
 * credential secrets. Never returns plaintext DSNs, passwords, or ciphertexts.
 */
export function listManagedCredentialSecrets(
  options?: { signal?: AbortSignal },
): Promise<QueryCredentialSecretListResponse> {
  const path = "/admin/query-credential-secrets";
  return options?.signal
    ? apiClient<QueryCredentialSecretListResponse>(path, { signal: options.signal })
    : apiClient<QueryCredentialSecretListResponse>(path);
}

/**
 * Store or rotate a write-only encrypted DSN secret for an opaque
 * credential reference. Only sends `{ dsn }` to the dedicated vault endpoint
 * and receives non-secret metadata back.
 */
export function upsertManagedCredentialSecret(
  credentialRef: string,
  dsn: string,
): Promise<QueryCredentialSecretSummary> {
  const ref = encodeURIComponent(credentialRef.trim());
  return apiClient<QueryCredentialSecretSummary>(
    `/admin/query-credential-secrets/${ref}`,
    {
      method: "PUT",
      body: JSON.stringify({ dsn }),
    },
  );
}

/**
 * Delete a managed encrypted credential secret. Target resolution falls back
 * to environment variables if configured, or fails closed otherwise.
 */
export function deleteManagedCredentialSecret(
  credentialRef: string,
): Promise<void> {
  const ref = encodeURIComponent(credentialRef.trim());
  return apiClient<void>(`/admin/query-credential-secrets/${ref}`, {
    method: "DELETE",
  });
}

/**
 * Re-encrypt any managed credential secrets sealed under legacy vault keys
 * using the active primary AES-256-GCM master key. Returns aggregate counts
 * only — never exposes plaintext DSNs or ciphertexts.
 */
export function rewrapManagedCredentialSecrets(): Promise<QueryCredentialSecretRewrapResult> {
  return apiClient<QueryCredentialSecretRewrapResult>(
    "/admin/query-credential-secrets/rewrap",
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
}
