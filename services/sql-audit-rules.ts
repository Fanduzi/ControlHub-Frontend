import { apiClient } from "@/services/api-client";
import type {
  ResetSQLAuditRulesRequest,
  SQLAuditRulePolicyResponse,
  UpdateSQLAuditRulesRequest,
} from "@/types/sql-audit-rules";

function assertValidEnvironmentId(environmentId: number): number {
  if (
    typeof environmentId !== "number" ||
    !Number.isSafeInteger(environmentId) ||
    environmentId < 0
  ) {
    throw new RangeError(
      "environmentId must be a non-negative safe integer",
    );
  }
  return environmentId === 0 ? 0 : environmentId;
}

export async function getSQLAuditRules(
  environmentId = 0,
  options?: { signal?: AbortSignal },
): Promise<SQLAuditRulePolicyResponse> {
  const envId = assertValidEnvironmentId(environmentId);
  const path = `/sql-audit-rules?environmentId=${encodeURIComponent(String(envId))}`;
  return options?.signal
    ? apiClient<SQLAuditRulePolicyResponse>(path, { signal: options.signal })
    : apiClient<SQLAuditRulePolicyResponse>(path);
}

export async function updateSQLAuditRules(
  req: UpdateSQLAuditRulesRequest,
  options?: { signal?: AbortSignal },
): Promise<SQLAuditRulePolicyResponse> {
  const envId = assertValidEnvironmentId(req.environmentId);
  const rules = req.rules.map((rule) => ({
    ruleCode: rule.ruleCode,
    enabled: rule.enabled,
    severity: rule.severity,
    ...(typeof rule.thresholdInt === "number" &&
    Number.isInteger(rule.thresholdInt)
      ? { thresholdInt: rule.thresholdInt }
      : {}),
  }));
  return apiClient<SQLAuditRulePolicyResponse>("/admin/sql-audit-rules", {
    method: "PUT",
    body: JSON.stringify({
      environmentId: envId,
      rules,
    }),
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}

export async function resetSQLAuditRules(
  req: ResetSQLAuditRulesRequest,
  options?: { signal?: AbortSignal },
): Promise<SQLAuditRulePolicyResponse> {
  const envId = assertValidEnvironmentId(req.environmentId);
  return apiClient<SQLAuditRulePolicyResponse>("/admin/sql-audit-rules/reset", {
    method: "POST",
    body: JSON.stringify({
      environmentId: envId,
      preset: req.preset,
    }),
    ...(options?.signal ? { signal: options.signal } : {}),
  });
}
