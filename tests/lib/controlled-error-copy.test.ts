import { describe, expect, it } from "vitest";

import { CONTROLLED_ERROR_CODES } from "@/lib/controlled-error-codes";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";

function translator(messages: typeof en) {
  const errors = messages.errors as {
    codes: Record<string, string>;
    unknownCode: string;
    unavailable: string;
    auth: string;
  };
  const t = ((key: string, values?: Record<string, string>) => {
    if (key.startsWith("codes.")) {
      return errors.codes[key.slice("codes.".length)] ?? key;
    }
    if (key === "unknownCode") {
      return errors.unknownCode.replace("{code}", values?.code ?? "");
    }
    if (key === "unavailable") return errors.unavailable;
    if (key === "auth") return errors.auth;
    return key;
  }) as ((key: string, values?: Record<string, string>) => string) & {
    has: (key: string) => boolean;
  };
  t.has = (key: string) => {
    if (key.startsWith("codes.")) {
      return Boolean(errors.codes[key.slice("codes.".length)]);
    }
    return key in errors;
  };
  return t;
}

describe("controlledErrorCopy", () => {
  it("defines localized copy for every Controlled Error Code", () => {
    for (const code of CONTROLLED_ERROR_CODES) {
      expect(en.errors.codes[code], `en.errors.codes.${code}`).toBeTruthy();
      expect(zhCN.errors.codes[code], `zh-CN.errors.codes.${code}`).toBeTruthy();
    }
  });

  it("renders validation_failed from the catalog, not the English message", () => {
    const copy = controlledErrorCopy(translator(zhCN), {
      status: 400,
      code: "validation_failed",
    });
    expect(copy).toBe("校验失败。请检查请求后重试。");
    expect(copy).not.toContain("environmentId must be a positive integer");
  });

  it("keeps unknown codes generic and includes the code, not the English message", () => {
    const copy = controlledErrorCopy(translator(zhCN), {
      status: 500,
      code: "not_a_published_code",
    });
    expect(copy).toContain("not_a_published_code");
    expect(copy).toBe("发生受控失败（not_a_published_code）。");
  });

  it("treats a missing code as unavailability except unauthenticated 401", () => {
    expect(
      controlledErrorCopy(translator(en), { status: 500 }),
    ).toBe("The request could not be completed. Try again.");
    expect(
      controlledErrorCopy(translator(en), { status: 401 }),
    ).toBe("Authentication failed. Please sign in again.");
  });

  it("maps v0.8.0 vault and webhook delivery controlled codes in en and zh-CN", () => {
    expect(CONTROLLED_ERROR_CODES).toContain("query_credential_secret_not_found");
    expect(CONTROLLED_ERROR_CODES).toContain("webhook_delivery_not_found");

    expect(
      controlledErrorCopy(translator(en), {
        status: 404,
        code: "query_credential_secret_not_found",
      }),
    ).toBe("Managed credential secret not found.");
    expect(
      controlledErrorCopy(translator(zhCN), {
        status: 404,
        code: "query_credential_secret_not_found",
      }),
    ).toBe("未找到对应的托管凭据密钥。");

    expect(
      controlledErrorCopy(translator(en), {
        status: 404,
        code: "webhook_delivery_not_found",
      }),
    ).toBe("Webhook delivery record not found.");
    expect(
      controlledErrorCopy(translator(zhCN), {
        status: 404,
        code: "webhook_delivery_not_found",
      }),
    ).toBe("未找到对应的 Webhook 投递记录。");
  });

  it("maps v0.9.0 TOTP MFA controlled codes in en and zh-CN", () => {
    expect(CONTROLLED_ERROR_CODES).toContain("mfa_required");
    expect(CONTROLLED_ERROR_CODES).toContain("invalid_mfa_code");
    expect(CONTROLLED_ERROR_CODES).toContain("change_sql_precheck_required");
    expect(CONTROLLED_ERROR_CODES).toHaveLength(215);

    expect(
      controlledErrorCopy(translator(en), {
        status: 400,
        code: "change_sql_precheck_required",
      }),
    ).toContain("SQL precheck");
    expect(
      controlledErrorCopy(translator(zhCN), {
        status: 400,
        code: "change_sql_precheck_required",
      }),
    ).toContain("SQL 预检");

    expect(
      controlledErrorCopy(translator(en), {
        status: 401,
        code: "mfa_required",
      }),
    ).toContain("6-digit verification code");
    expect(
      controlledErrorCopy(translator(zhCN), {
        status: 401,
        code: "mfa_required",
      }),
    ).toContain("6 位动态验证码");

    expect(
      controlledErrorCopy(translator(en), {
        status: 400,
        code: "invalid_mfa_code",
      }),
    ).toContain("invalid or has already been used");
    expect(
      controlledErrorCopy(translator(zhCN), {
        status: 400,
        code: "invalid_mfa_code",
      }),
    ).toContain("无效或已被使用");
  });

  it("maps all 10 v1.1.0 enterprise ops governance controlled codes in en and zh-CN", () => {
    const v110Codes = [
      "actor_mfa_enrollment_required",
      "conflict",
      "mfa_enrollment_required",
      "mfa_required_by_policy",
      "team_archived",
      "team_member_not_found",
      "team_not_found",
      "team_owner_conflict",
      "team_slug_conflict",
      "webhook_format_changed",
    ] as const;

    for (const code of v110Codes) {
      expect(CONTROLLED_ERROR_CODES).toContain(code);
      const enCopy = controlledErrorCopy(translator(en), { status: 409, code });
      const zhCopy = controlledErrorCopy(translator(zhCN), { status: 409, code });
      expect(enCopy).not.toContain(code);
      expect(zhCopy).not.toContain(code);
      expect(enCopy.length).toBeGreaterThan(10);
      expect(zhCopy.length).toBeGreaterThan(5);
    }

    expect(
      controlledErrorCopy(translator(en), {
        status: 409,
        code: "actor_mfa_enrollment_required",
      }),
    ).toContain("Enroll your own TOTP");
    expect(
      controlledErrorCopy(translator(en), {
        status: 409,
        code: "mfa_required_by_policy",
      }),
    ).toContain("recovery codes");
    expect(
      controlledErrorCopy(translator(en), {
        status: 409,
        code: "webhook_format_changed",
      }),
    ).toContain("payload format has changed");
  });

  it("maps all 16 v1.2.0 company-ops controlled codes in en and zh-CN", () => {
    const v120Codes = [
      "alert_ingest_rate_limited",
      "alert_integration_key_conflict",
      "alert_integration_not_found",
      "alert_silence_not_found",
      "escalation_policy_conflict",
      "escalation_policy_in_use",
      "escalation_policy_not_found",
      "incident_invalid_transition",
      "incident_not_found",
      "oncall_override_conflict",
      "oncall_override_not_found",
      "oncall_schedule_conflict",
      "oncall_schedule_in_use",
      "oncall_schedule_not_found",
      "probe_config_not_found",
      "unsupported_media_type",
    ] as const;

    for (const code of v120Codes) {
      expect(CONTROLLED_ERROR_CODES).toContain(code);
      const enCopy = controlledErrorCopy(translator(en), { status: 409, code });
      const zhCopy = controlledErrorCopy(translator(zhCN), { status: 409, code });
      expect(enCopy).not.toContain(code);
      expect(zhCopy).not.toContain(code);
      expect(enCopy.length).toBeGreaterThan(10);
      expect(zhCopy.length).toBeGreaterThan(5);
    }

    expect(
      controlledErrorCopy(translator(en), {
        status: 409,
        code: "oncall_override_conflict",
      }),
    ).toContain("overlaps");
    expect(
      controlledErrorCopy(translator(zhCN), {
        status: 409,
        code: "oncall_override_conflict",
      }),
    ).toContain("重叠");
  });

  it("maps all 18 v1.3.0 change, governance window & runbook controlled codes in en and zh-CN", () => {
    const v130Codes = [
      "change_approval_expired",
      "change_freeze_active",
      "change_invalid_transition",
      "change_not_found",
      "change_spec_changed",
      "governance_window_already_cancelled",
      "governance_window_not_found",
      "runbook_approval_expired",
      "runbook_execution_invalid_state",
      "runbook_execution_not_found",
      "runbook_not_found",
      "runbook_not_published",
      "runbook_slug_conflict",
      "runbook_target_conflict",
      "runbook_target_disabled",
      "runbook_target_in_use",
      "runbook_target_not_found",
      "target_version_changed",
    ] as const;

    for (const code of v130Codes) {
      expect(CONTROLLED_ERROR_CODES).toContain(code);
      const enCopy = controlledErrorCopy(translator(en), { status: 409, code });
      const zhCopy = controlledErrorCopy(translator(zhCN), { status: 409, code });
      expect(enCopy).not.toContain(code);
      expect(zhCopy).not.toContain(code);
      expect(enCopy.length).toBeGreaterThan(10);
      expect(zhCopy.length).toBeGreaterThan(5);
    }

    expect(
      controlledErrorCopy(translator(en), {
        status: 409,
        code: "change_freeze_active",
      }),
    ).toContain("change freeze");
    expect(
      controlledErrorCopy(translator(zhCN), {
        status: 409,
        code: "change_freeze_active",
      }),
    ).toContain("封网");
  });

  it("maps all 17 v1.4.0 SLO, BYOA postmortem draft, IM callback & CI integration controlled codes in en and zh-CN", () => {
    const v140Codes = [
      "callback_replayed",
      "change_scope_mismatch",
      "ci_correlation_failed",
      "ci_integration_in_use",
      "ci_integration_not_found",
      "ci_webhook_rate_limited",
      "im_actor_forbidden",
      "im_callback_not_found",
      "im_callback_production_forbidden",
      "im_callback_rate_limited",
      "im_identity_conflict",
      "im_identity_not_bound",
      "im_identity_not_found",
      "postmortem_draft_already_promoted",
      "postmortem_draft_not_found",
      "slo_conflict",
      "slo_not_found",
    ] as const;

    for (const code of v140Codes) {
      expect(CONTROLLED_ERROR_CODES).toContain(code);
      const enCopy = controlledErrorCopy(translator(en), { status: 409, code });
      const zhCopy = controlledErrorCopy(translator(zhCN), { status: 409, code });
      expect(enCopy).not.toContain(code);
      expect(zhCopy).not.toContain(code);
      expect(enCopy.length).toBeGreaterThan(10);
      expect(zhCopy.length).toBeGreaterThan(5);
    }

    expect(
      controlledErrorCopy(translator(en), {
        status: 403,
        code: "im_callback_production_forbidden",
      }),
    ).toContain("non-production");
    expect(
      controlledErrorCopy(translator(zhCN), {
        status: 403,
        code: "im_callback_production_forbidden",
      }),
    ).toContain("非生产");
  });

  it("maps v1.5.0 compliance export and external KMS controlled codes in en and zh-CN", () => {
    const v150Codes = [
      "compliance_export_too_large",
      "kms_unavailable",
    ] as const;

    for (const code of v150Codes) {
      expect(CONTROLLED_ERROR_CODES).toContain(code);
      const enCopy = controlledErrorCopy(translator(en), { status: 503, code });
      const zhCopy = controlledErrorCopy(translator(zhCN), { status: 503, code });
      expect(enCopy).not.toContain(code);
      expect(zhCopy).not.toContain(code);
      expect(enCopy.length).toBeGreaterThan(10);
      expect(zhCopy.length).toBeGreaterThan(5);
    }

    expect(
      controlledErrorCopy(translator(en), {
        status: 413,
        code: "compliance_export_too_large",
      }),
    ).toContain("12 MiB");
    expect(
      controlledErrorCopy(translator(zhCN), {
        status: 413,
        code: "compliance_export_too_large",
      }),
    ).toContain("12 MiB");

    expect(
      controlledErrorCopy(translator(en), {
        status: 503,
        code: "kms_unavailable",
      }),
    ).toContain("KMS");
    expect(
      controlledErrorCopy(translator(zhCN), {
        status: 503,
        code: "kms_unavailable",
      }),
    ).toContain("KMS");
  });

  it("maps all 6 v1.6.0 scheduler and status page controlled codes in en and zh-CN", () => {
    const v160Codes = [
      "scheduled_job_already_running",
      "scheduled_job_conflict",
      "scheduled_job_not_found",
      "status_component_conflict",
      "status_component_not_found",
      "status_update_not_found",
    ] as const;

    for (const code of v160Codes) {
      expect(CONTROLLED_ERROR_CODES).toContain(code);
      const enCopy = controlledErrorCopy(translator(en), { status: 409, code });
      const zhCopy = controlledErrorCopy(translator(zhCN), { status: 409, code });
      expect(enCopy).not.toContain(code);
      expect(zhCopy).not.toContain(code);
      expect(enCopy.length).toBeGreaterThan(10);
      expect(zhCopy.length).toBeGreaterThan(5);
    }

    expect(
      controlledErrorCopy(translator(en), {
        status: 409,
        code: "scheduled_job_already_running",
      }),
    ).toContain("15-second");
    expect(
      controlledErrorCopy(translator(zhCN), {
        status: 409,
        code: "scheduled_job_already_running",
      }),
    ).toContain("15 秒");
  });

  it("maps all 5 v1.7.0 SQL change precheck and team snippet controlled codes in en and zh-CN", () => {
    const v170Codes = [
      "change_sql_critical_ack_required",
      "sql_precheck_not_found",
      "sql_precheck_target_unsupported",
      "team_snippet_conflict",
      "team_snippet_not_found",
    ] as const;

    for (const code of v170Codes) {
      expect(CONTROLLED_ERROR_CODES).toContain(code);
      const enCopy = controlledErrorCopy(translator(en), { status: 409, code });
      const zhCopy = controlledErrorCopy(translator(zhCN), { status: 409, code });
      expect(enCopy).not.toContain(code);
      expect(zhCopy).not.toContain(code);
      expect(enCopy.length).toBeGreaterThan(10);
      expect(zhCopy.length).toBeGreaterThan(5);
    }

    expect(
      controlledErrorCopy(translator(en), {
        status: 409,
        code: "change_sql_critical_ack_required",
      }),
    ).toContain("administrator");
    expect(
      controlledErrorCopy(translator(zhCN), {
        status: 409,
        code: "change_sql_critical_ack_required",
      }),
    ).toContain("管理员");
  });

  it("maps all 14 v1.8.0 database diagnostics and remediation controlled codes in en and zh-CN", () => {
    const v180Codes = [
      "db_diag_credential_conflict",
      "db_diag_credential_in_use",
      "db_diag_credential_not_found",
      "db_diag_credential_overprivileged",
      "db_diag_target_conflict",
      "db_diag_target_drift",
      "db_diag_target_not_found",
      "db_diag_target_unsupported",
      "db_diag_unreachable",
      "db_remediation_action_disabled",
      "db_remediation_handle_invalid",
      "db_remediation_not_found",
      "db_remediation_step_up_required",
      "db_session_changed",
    ] as const;

    for (const code of v180Codes) {
      expect(CONTROLLED_ERROR_CODES).toContain(code);
      const enCopy = controlledErrorCopy(translator(en), { status: 409, code });
      const zhCopy = controlledErrorCopy(translator(zhCN), { status: 409, code });
      expect(enCopy).not.toContain(code);
      expect(zhCopy).not.toContain(code);
      expect(enCopy.length).toBeGreaterThan(10);
      expect(zhCopy.length).toBeGreaterThan(5);
    }

    expect(
      controlledErrorCopy(translator(en), {
        status: 403,
        code: "db_remediation_step_up_required",
      }),
    ).toContain("Step-Up TOTP");
    expect(
      controlledErrorCopy(translator(zhCN), {
        status: 403,
        code: "db_remediation_step_up_required",
      }),
    ).toContain("Step-Up TOTP");
  });

  it("maps all 20 v1.9.0 managed SQL execution and DDL runner controlled codes in en and zh-CN", () => {
    const v190Codes = [
      "change_managed_sql_use_execution_api",
      "db_ddl_runner_conflict",
      "db_ddl_runner_in_use",
      "db_ddl_runner_not_found",
      "db_exec_credential_conflict",
      "db_exec_credential_in_use",
      "db_exec_credential_not_found",
      "db_exec_credential_unreachable",
      "ddl_runner_digest_mismatch",
      "sql_exec_commit_ambiguous",
      "sql_exec_ddl_algorithm_unsupported",
      "sql_exec_invalid_state",
      "sql_exec_lag_timeout",
      "sql_exec_not_found",
      "sql_exec_plan_mismatch",
      "sql_exec_plan_not_found",
      "sql_exec_plan_rejected",
      "sql_exec_rollback_unavailable",
      "sql_exec_step_up_required",
      "sql_exec_target_busy",
    ] as const;

    for (const code of v190Codes) {
      expect(CONTROLLED_ERROR_CODES).toContain(code);
      const enCopy = controlledErrorCopy(translator(en), { status: 409, code });
      const zhCopy = controlledErrorCopy(translator(zhCN), { status: 409, code });
      expect(enCopy).not.toContain(code);
      expect(zhCopy).not.toContain(code);
      expect(enCopy.length).toBeGreaterThan(10);
      expect(zhCopy.length).toBeGreaterThan(5);
    }

    expect(
      controlledErrorCopy(translator(en), {
        status: 403,
        code: "sql_exec_step_up_required",
      }),
    ).toContain("Step-Up TOTP");
    expect(
      controlledErrorCopy(translator(zhCN), {
        status: 403,
        code: "sql_exec_step_up_required",
      }),
    ).toContain("Step-Up TOTP");
  });

  it("maps all 19 v1.10.0 schema diff, discovery, GitOps SQL & progressive rollout controlled codes in en and zh-CN", () => {
    const v1100Codes = [
      "disclosure_discovery_stale",
      "gitops_integration_conflict",
      "gitops_integration_in_use",
      "gitops_integration_not_found",
      "gitops_revision_invalid_transition",
      "gitops_revision_not_found",
      "gitops_webhook_delivery_conflict",
      "gitops_webhook_rate_limited",
      "schema_diff_engine_mismatch",
      "schema_diff_stale",
      "schema_diff_statement_not_eligible",
      "schema_diff_truncated",
      "sql_rollout_invalid_state",
      "sql_rollout_pipeline_conflict",
      "sql_rollout_pipeline_in_use",
      "sql_rollout_pipeline_not_found",
      "sql_rollout_run_not_found",
      "sql_rollout_stage_digest_stale",
      "sql_rollout_stage_gate_blocked",
    ] as const;

    for (const code of v1100Codes) {
      expect(CONTROLLED_ERROR_CODES).toContain(code);
      const enCopy = controlledErrorCopy(translator(en), { status: 409, code });
      const zhCopy = controlledErrorCopy(translator(zhCN), { status: 409, code });
      expect(enCopy).not.toContain(code);
      expect(zhCopy).not.toContain(code);
      expect(enCopy.length).toBeGreaterThan(10);
      expect(zhCopy.length).toBeGreaterThan(5);
    }

    expect(
      controlledErrorCopy(translator(en), {
        status: 409,
        code: "sql_rollout_stage_digest_stale",
      }),
    ).toContain("stage digest");
    expect(
      controlledErrorCopy(translator(zhCN), {
        status: 409,
        code: "sql_rollout_stage_digest_stale",
      }),
    ).toContain("摘要");
  });

  it("maps all 3 v1.13.0 AI CORS proxy controlled codes in en and zh-CN", () => {
    const v1130Codes = [
      "ai_proxy_auth_failed",
      "ai_proxy_ssrf_blocked",
      "ai_proxy_upstream_error",
    ] as const;

    for (const code of v1130Codes) {
      expect(CONTROLLED_ERROR_CODES).toContain(code);
      const enCopy = controlledErrorCopy(translator(en), { status: 400, code });
      const zhCopy = controlledErrorCopy(translator(zhCN), { status: 400, code });
      expect(enCopy).not.toContain(code);
      expect(zhCopy).not.toContain(code);
      expect(enCopy.length).toBeGreaterThan(10);
      expect(zhCopy.length).toBeGreaterThan(5);
    }

    expect(
      controlledErrorCopy(translator(en), {
        status: 400,
        code: "ai_proxy_ssrf_blocked",
      }),
    ).toContain("SSRF");
    expect(
      controlledErrorCopy(translator(zhCN), {
        status: 400,
        code: "ai_proxy_ssrf_blocked",
      }),
    ).toContain("SSRF");
  });
});
