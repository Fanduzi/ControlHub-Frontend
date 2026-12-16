# Changelog

All notable changes to **ControlHub Frontend** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.12.0] - 2026-12-16

### Added
- **Governed Asynchronous Data Export Tickets Console (`/query/exports`) & Query Workbench Handoff**:
  - Added `/query/exports` lazy-loaded console route (`components/query/data-exports/data-exports-console.tsx`, `create-data-export-dialog.tsx`, `data-export-detail-drawer.tsx`, `services/data-exports.ts`, `types/data-export.ts`) backed by `GET/POST /data-exports`, `GET /data-exports/{id}`, `POST /data-exports/{id}/{approve,reject,cancel,revoke}`, and requester-only binary ZIP `GET /data-exports/{id}/download`.
  - Enforced anti-TOCTOU `expectedSpecSha256` approval pinning, non-self admin approval, production 6-digit Step-Up TOTP input, masked-column visibility badges, server-authoritative download/revoke/cancel controls, stale-response request generation guards, and read-only viewer gating.
  - Added a one-shot Query Workbench `"Export Ticket"` handoff button (`worksheet-action-toolbar.tsx`, `query-editor-shell.tsx`, `lib/data-export-draft.ts`) that hands off target, database, PostgreSQL schema, and SQL via ephemeral `sessionStorage` without leaking SQL into URL query parameters.
  - Added 5 controlled error code mappings (`206 -> 211`) in `lib/controlled-error-codes.ts`, complete `en`/`zh-CN` localization, Vitest regression suite (`tests/components/v112-data-exports.test.tsx`), and mocked Chromium E2E (`e2e/v112-data-exports.spec.ts`), maintaining zero new npm dependencies and `INITIAL_JS_COUNT <= 7`.

## [1.11.0] - 2026-12-16

### Added
- **Top SQL Slow Query Digest, Δ Trends & Governed Index Optimization Loop (`/databases/diagnostics`)**:
  - Added the **Slow Queries (Top SQL)** console tab (`components/db-diagnostics/db-diag-slow-queries-tab.tsx`) powered by `GET /databases/{id}/slow-queries/top` and `GET /databases/{id}/slow-queries/trends`, displaying multi-engine Top-N digest tables (MySQL/Percona/MariaDB `performance_schema`, PostgreSQL `pg_stat_statements`, TiDB `STATEMENTS_SUMMARY`) with sort/schema/time-window controls, risk tags (`full_scan`, `high_scan_ratio`, `tmp_disk`), pure inline SVG Δ trend charts (with counter-reset markers and `(schemaName, digest)` drill-down), target-generation isolation, and scoped redaction handling.
  - Added the **Governed Index Draft** modal (`components/db-diagnostics/db-diag-index-draft-dialog.tsx`) wired to `POST /databases/{id}/slow-queries/draft-index-change` with strict index DDL/rollback authoring, precheck findings preview, and one-click `/changes/:id` approval workflow handoff, plus one-click Query Workbench handoff.
- **Query Workbench High-ROI Upgrades (`/query`)**:
  - **Governed Current-Page Markdown Export & TiDB Scoped Autocomplete**: Added `serializeQueryResultMarkdown` (`lib/query-result-export.ts`, `data-testid="export-markdown"`) sharing the exact fail-closed disclosure/truncation guard as CSV/JSON, and enabled Lezer CTE/alias scope-aware SQL completion for TiDB targets (`components/query/sql-code-editor-client.tsx`).
  - **Visual EXPLAIN Tree**: Added an interactive hierarchical **Tree** view (`components/query/explain-visual-tree.tsx`) inside `ExplainPanel` with proportional cost/rows heatbars, critical/warning/indexed severity coloring, collapsible branches, cycle-safe tree construction, and click-to-inspect node detail cards.
  - **Interactive FK ER Diagram**: Added a lazy-loaded `@xyflow/react` **Graph (ER)** mode (`components/query/relationship-er-diagram.tsx`) inside `QueryRelationshipMap` showing FK/PK-REF column badges, labeled smoothstep edges, click-to-recenter table drill-down, and `"Back to root"` reset while preserving `INITIAL_JS_COUNT = 7`.
  - **Split-Pane Dual Worksheet View**: Added a **Split view** toggle (`components/query/editor-shell/split-worksheet-pane.tsx`, `query-editor-shell.tsx`) supporting side-by-side dual worksheet editing, Swap Left/Right, Promote to Primary, and governed 25-row result previews respecting masked/blocked column disclosure rules.
  - **Testing & Bilingual Parity**: Added Vitest suites (`tests/components/v111-slow-queries.test.tsx`, `tests/components/v111-workbench-upgrades.test.tsx`, Markdown export tests) and mocked `en`/`zh-CN` Chromium E2E (`e2e/v111-slow-queries-and-workbench.spec.ts`), maintaining zero new npm dependencies and `INITIAL_JS_COUNT <= 7`.

## [1.10.2] - 2026-12-16

### Changed
- **Dogfood UX Polish across Navigation, Query Workbench, SQL Changes, Schema Diff, MCP & Disclosure Policies**:
  - Compacted expanded sidebar navigation into single-line links with hover tooltips (`components/app-shell/sidebar.tsx`) so all console sections fit comfortably on standard desktop viewports without losing collapsed tooltips or active route styling.
  - Enhanced `query_result_disclosure_blocked` error panels in Query Workbench (`worksheet-feedback-panels.tsx`) with clear fail-closed explanation copy and a direct admin shortcut to `/settings/query-disclosure-policies?targetId=...&database=...&catalog=1`.
  - Fixed `KNOWN_CREDENTIAL_STATES` in `lib/query-target-display.ts` so `missing_metadata`, `invalid_ref`, `unsupported_target`, `incomplete_connection`, `disabled`, and `policy_blocked` render localized labels instead of raw English strings, aligned `PersonalQueryHistory` cleanly on the right of the worksheet header, tightened governance/context bar density, and fixed `WorksheetTargetPill` truncation.
  - Pre-filled `SqlExecPlanCard` database, schema, and default DDL/DML execution mode (`mysql_inplace`, `pg_safe_ddl`, `tidb_native_ddl`, or credential-allowed DDL fallback) from the change type and latest attached SQL precheck without overwriting user edits.
  - Localized Schema Diff default change draft title/description and MCP Capabilities disclaimer & hard-denied reasons in Chinese (`messages/zh-CN.json`, `lib/machine-principal-copy.ts`).
  - Added ready-targets-first ordering, ready status dots, and a **Ready only** filter toggle to Result Disclosure Policies target selection (`query-disclosure-settings.tsx`, `target-selector.tsx`).

## [1.10.1] - 2026-12-15

### Added
- **GitHub PR-Style Schema Diff Workbench & Per-Table Repair `ALTER TABLE` (`/databases/schema-diff`)**:
  - Added pure TypeScript zero-dependency line + inline-token DDL diff engine (`lib/sql-line-diff.ts`) powering GitHub-style **Split** and **Unified** side-by-side `CREATE TABLE` diffs with dual line numbers, `+N / -M` change counts, inline token highlights, **Only diff lines** filter, and clean empty states for missing/extra tables.
  - Added searchable left diffed-table navigation sidebar (`M`/`A`/`D` status dots), `Prev / Next` controls, `↑`/`↓` keyboard switching, **By table / All tables** display switcher, live database/schema dropdowns with manual fallback, and an optional **Table Scope Picker** pushing `tableNames[]` into live catalog comparison.
  - Placed the per-table **Repair DDL** panel directly beneath each table diff with **Combined `ALTER TABLE` / Atomic Statements** toggle, one-click **Copy DDL**, and one-click **Create Combined ALTER Draft** (`selectedCombinedTable` + `tablePrefix`/`tableNames` bound to `expectedDiffSha256`), preserving zero new npm dependencies and `INITIAL_JS_COUNT <= 7`.

## [1.10.0] - 2026-12-14

### Added
- **Cross-Target Schema Diff Workbench (`/databases/schema-diff`)**:
  - Lazy-loaded workbench comparing live MySQL/Percona/MariaDB/TiDB or PostgreSQL schemas with zero row reads, rendering nested column/index drift metadata, compile-eligible vs. preview-only badges, `tablePrefix` preview filtering, `expectedDiffSha256` anti-TOCTOU draft creation, `409 schema_diff_stale` recovery, viewer read-only gating, and header entry link on `/databases`.
- **Tightening-Only Sensitive Column Auto-Discovery (`/settings/query-disclosure-policies`)**:
  - Admin-only zero-row metadata scan embedded in Disclosure Policies showing `exposed_raw` / `already_masked` / `unconfigured_blocked` counts, strictly tightening existing `raw_copy_allowed` policies (`tighten_to_masked` or `delete_policy`) up to 200 items per atomic batch under `expectedScanSha256` CAS while leaving unconfigured columns fail-closed blocked by default.
- **GitOps SQL Intake & Revisions Inbox (`/settings/gitops-sql`)**:
  - Lazy-loaded console + Settings hub card for Admin webhook integration CRUD, ephemeral zero-storage copy-once signing secret modal, secret rotation (`expectedVersion`), scoped SQL revision inspection, and human adoption/rejection into progressive rollouts.
- **Progressive Multi-Environment SQL Rollouts (`/changes/rollouts`, `/changes/rollouts/:id`)**:
  - Lazy-loaded rollout runs & pipeline templates console + multi-stage detail stepper (`compile -> submit -> approve [expectedStagePlansDigestSha256] -> execute [Step-Up TOTP on production + explicit canary confirmation checkbox]`, fail-stop alert banner, `pause`/`resume`/`cancel`, direct child `/changes/:id` links) and entry button on `/changes`.
- **MCP Governance Boundaries Matrix & Agent-Origin Attribution (`/settings/machine-principals`, `/changes/:id`, `/settings/query-approvals`)**:
  - Added `GET /mcp/capabilities` live Allowed vs. Hard-Denied matrix, `sql_change:draft` and `query_access:request` personal scopes (9 total), `SQL Change Copilot` preset, and `Agent-origin` badges on `ChangeRequest` and `QueryAccessRequest`.
- **Controlled Error Codes, Bilingual Parity & Release Pin**:
  - Expanded `CONTROLLED_ERROR_CODES` from 187 to 206 with 100% `en`/`zh-CN` parity, zero new npm dependencies (`INITIAL_JS_COUNT = 7`), Vitest suites, and mocked `en`/`zh-CN` Playwright Chromium E2E (`e2e/v110-governance-consoles.spec.ts`).

## [1.6.0] - 2026-12-12

### Added

- **Lazy Operations Navigation & Bundle Budget (`/status`, `/schedules`, `/expiry-radar`)**:
  - Registered **Service Status** (`/status`), **Schedules** (`/schedules`), and **Expiry Radar** (`/expiry-radar`) into `consoleNavigationGroups` (`operations` group) in `lib/navigation.ts` and lazily loaded all 3 pages in `src/App.tsx` with zero static shell imports and zero new npm dependencies (preserving `INITIAL_JS_COUNT <= 7`).
- **Built-In HA Scheduler Surface (`/schedules`)**:
  - Added `/schedules` (`components/ops/schedules/`) backed by `/ops/schedules`, `/ops/schedules/{id}`, `/ops/schedules/{id}/trigger`, and `/ops/schedules/{id}/runs`.
  - Built Create/Edit dialog with 5-field cron presets (`*/5 * * * *`, `*/15 * * * *`, `0 * * * *`, `0 9 * * *`, custom 5-field), IANA timezone selector (forbidding `"Local"`), per-kind typed configuration forms (`active_health_probe`, `tls_cert_scan`, `expiry_radar_sweep` admin-only, `runbook_dry_run`), optimistic `version` fencing, enable/pause toggle, manual **Trigger Now** (handling `409 scheduled_job_already_running`), delete confirmation, and a **Recent Runs Drawer** displaying trigger source, status (`running` / `succeeded` / `failed` / `lease_expired`), duration, counts-only summary, and safe error summaries; strictly read-only for `viewer` and admin-gated for global/`expiry_radar_sweep` jobs.
- **Unified Expiry Radar Surface (`/expiry-radar`)**:
  - Added `/expiry-radar` (`components/ops/expiry-radar/`) backed by `GET /ops/expiry-radar` with server-backed urgency KPI cards, filters (`itemKind`, `bucket`, `environmentId`, `horizonDays`, pagination), dynamic countdowns + exact expiry timestamps, honest scope visibility banner, and a zero-secret **TLS Certificate Detail Drawer** (`subjectCn`, `issuerCn`, `tlsVersion`, `chainVerified`, `lastError`, `fingerprintSha256`, `scannedAt`).
- **Zero-Trust Company Service Status Page & Curated Stakeholder Incident Updates (`/status`, `/incidents/:id`)**:
  - Added `/status` (`components/ops/status-page/`) backed by authenticated `GET /status/overview` featuring an overall operational status banner, grouped published service components with honest 30-day SLO availability indicators (rendering explicit `Insufficient Data` when `actualPercent === null`, never fabricating `100%`), active & recent 7-day curated plain-text stakeholder incidents (zero `dangerouslySetInnerHTML`), active & upcoming 14-day maintenance schedule, and an unrestricted global admin **"Manage Components" Drawer** (`/admin/status-page/components*`, handling `409 status_component_conflict`).
  - Integrated `IncidentStatusUpdatesPanel` (`components/incidents/incident-status-updates-panel.tsx`) into `/incidents/:id` backed by `GET/POST/PATCH /incidents/{id}/status-updates` so editors and admins can publish, draft, edit, and retract (`isPublished: false`) stakeholder updates while keeping `viewer` strictly read-only.
- **Resource Probe Config `targetHost` Support (`/resources/:id`)**:
  - Extended `ResourceProbeConfigCard` and `services/blast-radius.ts` to expose validated optional `targetHost` (hostname or IP literal only — no scheme, port, or path) strictly for `service`, `database_cluster`, and `control_plane_component` CIs.
- **Controlled Error Codes, Webhook Event Labels, Bilingual Parity & Automated Verification**:
  - Synced all 6 new v1.6.0 controlled error codes (`scheduled_job_already_running`, `scheduled_job_conflict`, `scheduled_job_not_found`, `status_component_conflict`, `status_component_not_found`, `status_update_not_found` — 148/148 OpenAPI parity) and `expiry.warning`/`expiry.critical` webhook event labels with 100% bilingual `en` / `zh-CN` ICU parity, Vitest service/component suites, and real-Chromium Playwright E2E (`e2e/v160-scheduler-radar-status.spec.ts`).

## [1.5.1] - 2026-12-12

### Changed

- Pinned paired ControlHub Backend fixture (`e2e/backend-fixture.env`) to `v1.5.1` (`82813103671a5da4248b1bc9d88f63cd6e997f49`, tree `adfdeb4872f06fbf1df4981a177ec7adfe591e9d`) for the Zero-K8s `deploy/compose/` + `deploy/systemd/` + `controlhub init` turnkey deployment kit and `v1.5.0` audit P2 telemetry/sanitizer/Helm hardenings (142/142 controlled error codes verified).

## [1.5.0] - 2026-12-12

### Added

- **SOC2 / ISO 27001 Enterprise Compliance Audit Center (`/settings/compliance`)**:
  - Added lazy-loaded admin-only Compliance Audit Center at `/settings/compliance` (linked from `/settings` via `ComplianceEntry`, preserving the strict `7`-file initial JS preload budget) backed by `GET /admin/compliance/posture`, `GET /admin/compliance/evidence-packs`, and `POST /admin/compliance/evidence-packs`.
  - Built **Honest Control Posture Matrix** (`components/settings/compliance/compliance-posture-matrix.tsx`) displaying all 10 live SQL SOC2/ISO 27001 technical controls with `7d`/`30d`/`90d` rolling windows, explicit `pass` / `warn` / `fail` / `insufficient_data` badges, `CC6`/`CC7`/`CC8`/`A.5`/`A.8`/`A.12` framework tags, factual integer summary counts (zero fabricated compliance percentages), attestation disclaimer banner, and expandable factual evidence metrics.
  - Built **Deterministic SHA-256 Evidence Pack Builder & Immutable Export Audit Ledger** (`components/settings/compliance/compliance-evidence-pack-panel.tsx`) with bounded `<= 90d` date range selection, 11-artifact selector, `maxRowsPerArtifact` control (`1..10000`), safe Blob ZIP download with `URL.revokeObjectURL` cleanup, verified `archiveSha256` / `manifestSha256` receipt & clipboard copy actions, clear `413 compliance_export_too_large` handling, and automatic ledger refresh upon export.
- **External Envelope KMS Status, Self-Test & Unified 7-Table Vault Rewrap (`/settings/security`)**:
  - Extended `/settings/security` with `components/settings/security-kms-panel.tsx` displaying active envelope KMS provider (`env`, `vault_transit`, `aws_kms`, `http_kms`), envelope version (`cv1`/`ev1`), logical `primaryKeyId`, `derivedFallback` warning banner/badge, `unwrapCacheTtlSeconds`, and non-mutating provider health indicator from `GET /admin/security/kms-status`.
  - Added the **7-Table Encrypted Secret Inventory** table reporting `{table, totalCount, primaryCount, legacyCount}` across all 7 Vault-sealed secret tables (`query_credential_secrets`, `governance_webhooks`, `user_mfa_totp`, `alert_integrations`, `runbook_targets`, `im_callback_configs`, `ci_integrations`) without exposing secrets or ciphertexts.
  - Added **Run KMS Self-Test** (`POST /admin/security/kms-test`) reporting pass/fail, round-trip latency, non-mutating DEK verification assurance, and `503 kms_unavailable` handling, plus **Rewrap All 7 Secret Tables** (`POST /admin/security/vault/rewrap`) with confirmation dialog, per-table rewrap summary, and instant status refresh.
- **Controlled Error Codes, Bilingual Parity & Automated Verification**:
  - Synced v1.5.0 controlled error codes (`compliance_export_too_large`, `kms_unavailable`) into `lib/controlled-error-codes.ts` (142/142 OpenAPI parity) with 100% bilingual `en` / `zh-CN` ICU parity, added Vitest suites (`tests/services/v150-compliance-kms.test.ts`, `tests/components/v150-compliance-kms.test.tsx`), and added real-Chromium Playwright E2E (`e2e/v150-compliance-kms.spec.ts`).

## [1.4.0] - 2026-12-12

### Added

- **SRE Dashboard Service SLOs & Cloud Discovery Filter (`/sre-dashboard`)**:
  - Wired full Service SLOs CRUD & live evaluation (`/ops/slos`, `/ops/slos/{id}`) into `components/sre/service-slos-panel.tsx` and `components/sre/service-slo-form-dialog.tsx`, rendering zero-dependency `SloBudgetGauge` and `SloBurnRateStrip` cards with summary counts, SLI kind & active filters, and viewer read-only enforcement.
  - Preserved the zero-fake contract strictly: zero-denominator (`null`) SLIs and budgets render honestly as `No data` / `暂无数据` without fabricating `100%`.
  - Added `cloud` to Auto-Discovery Runs source filters (`all`/`k8s`/`host`/`cloud`/`collector`/`manual`) and replaced plain source badges with `CloudProviderBadge` (supporting `aws`, `aliyun`, and `tencent` vendor detection on cloud collector runs).
- **Incident BYOA SRE Agent Handoff & Personal Postmortem Draft Promote (`/incidents/:id`)**:
  - Integrated `IncidentAgentHandoffCard` on `/incidents/:id`, generating Zero-Trust sanitized `controlhub.agent-context/v1` (`kind: "incident"`) envelopes with copy/inspect JSON preview, `controlhub-mcp` SRE tool prompts, and direct BYOA Copilot drawer handoff (`action: "incident_triage"`).
  - Integrated `IncidentPostmortemDraftSection` + `PostmortemDraftCompareBanner` wired to `GET/PUT/DELETE /incidents/{id}/postmortem-draft` and human-only `POST /incidents/{id}/postmortem-draft/promote` with instant shared-postmortem refresh upon promotion, discard confirmation, zero unsolicited 404 requests on initial incident load, and viewer read-only restrictions.
- **Admin IM Interactive Callbacks & Verified Operator IM Identities (`/settings/im-callbacks`)**:
  - Added lazy-loaded admin console at `/settings/im-callbacks` (linked from `/settings` and `/settings/webhooks`) with prominent **Non-Production Security Boundary (`ADR-7`)** notice, Slack/Feishu/WeCom/DingTalk callback channel CRUD (`ImProviderBadge`), write-only Vault-sealed signing secret / optional verification token handling, copyable callback URLs, 1-click **Rewrap Vault Keys** (`POST /admin/im-callbacks/rewrap`), and tenant-bound `user_im_identities` binding CRUD (`/admin/im-identities`).
- **Admin CI/CD Webhook Integrations (`/settings/ci-integrations`)**:
  - Added lazy-loaded admin console at `/settings/ci-integrations` (linked from `/settings`) for `github_actions`, `gitlab_ci`, `argocd`, and `generic` pipelines (`CiProviderBadge`), environment containment (`allowedEnvironmentId` / `defaultEnvironmentId`), default team, `allowedSourceUrlPrefix`, `autoCreateIncidentOnFailure`, copyable `/api/v1/ci-webhooks/{integrationKey}` intake URLs, **Rewrap Vault Keys** (`POST /admin/ci-integrations/rewrap`), and a strict **One-Time `chci_` Secret Reveal Dialog** shown only upon creation and never echoed after reload.
- **Personal BYOA SRE Token Scopes (`/settings/machine-principals`)**:
  - Added `ops:read` and explicit opt-in `postmortem:draft` scopes (plus an **SRE Triage (read-only)** preset) exclusively to personal AI tokens, keeping administrator service principals strictly excluded per `ADR-1`.
- **Controlled Error Codes, Bilingual Parity, Real-Chromium E2E & Backend Pin**:
  - Synced all 17 new v1.4.0 backend controlled error codes (140/140 parity) with 100% bilingual `en` / `zh-CN` ICU completeness, added Vitest coverage (`tests/services/v140-sre-im-ci.test.ts`, `tests/components/v140-sre-byoa-im-ci.test.tsx`), added real-Chromium Playwright E2E (`e2e/v140-slo-byoa-im-ci-cloud.spec.ts`), and pinned `e2e/backend-fixture.env` to ControlHub-Backend `b908d0dcfa8f4bf5349f05b8ed85522767b2c767`.

## [1.3.1] - 2026-12-11

### Added

- **Governance Webhook Vault Rewrap & Path-Secret Redaction UX (`/settings/webhooks`)**:
  - Added `rewrapGovernanceWebhooks()` API client helper calling `POST /admin/webhooks/rewrap` with a strict `{}` body and returning `{ primaryKeyId, totalCount, rewrappedCount, skippedCount }`.
  - Added an admin-only **Rewrap Webhook Vault Keys** / **重加密 Webhook 密钥** action with confirmation dialog, localized summary feedback displaying `primaryKeyId`, `rewrappedCount`, `skippedCount`, and `totalCount`, and automatic webhook list invalidation so newly re-redacted display URLs refresh immediately.
  - Added a Vault AES-256-GCM AAD & path-secret redaction security notice on `/settings/webhooks` (and updated the URL redaction hint in `WebhookFormDialog`) explaining that Slack, Feishu/Lark, Discord, WeCom, and DingTalk webhook secrets (including path-embedded tokens and sensitive query parameters) are sealed per-row and redacted on display.
  - Added bilingual `en` / `zh-CN` ICU message parity and Vitest coverage across `tests/services/webhooks.test.ts` and `tests/components/webhooks-page.test.tsx`, verified 123/123 controlled error-code parity against ControlHub Backend `v1.3.1`.

## [1.3.0] - 2026-12-11

### Added

- **Company-Ops Navigation & Lazy Routes (`/changes`, `/runbooks`, `/sre-dashboard`)**:
  - Registered **Changes** (`/changes`), **Runbooks** (`/runbooks`), and **SRE Dashboard** (`/sre-dashboard`) directly into `consoleNavigationGroups` (`operations` group) in `lib/navigation.ts`, propagating automatically to both Sidebar and Command Palette while lazy-loading all 3 route pages in `src/App.tsx` and preserving the strict `7`-file initial JS preload budget (`INITIAL_JS_COUNT = 7`).
  - Added bilingual webhook subscription labels on `/settings/webhooks` for `change.approved`, `change.started`, `change.completed`, `change.freeze_override`, `runbook.executed`, `governance_window.created`, and `governance_window.cancelled`.
- **Change Center (`/changes`)**:
  - Built 3 cohesive views under `components/changes/`: **Change Requests** (KPI strip for Pending Approval / Approved & Scheduled / Executing / Active Freezes, scoped filter bar, Create/Edit Draft dialog, and Detail Sheet with two-person separation-of-duties approval, rejection, start with optional Admin Emergency Freeze Override + mandatory justification on active freezes, outcome completion, cancellation, and linked Incident navigation), **Change Calendar** powered by `ChangeCalendarGrid` across `7d`/`14d`/`30d` windows, and **Freeze & Maintenance Windows** (`change_freeze` enforcing `blockChanges=true, suppressAlerts=false` vs scoped `maintenance_window`, plus 1-click cancellation).
- **Governed Runbook / SOP Catalog & Execution (`/runbooks`)**:
  - Built 3 cohesive views under `components/runbooks/`: **Runbook & SOP Catalog** (`sop_only`, `webhook_call`, `k8s_rollout_restart`, `k8s_scale_deployment`, `k8s_cordon_node`, `k8s_uncordon_node`, `ci_dispatch`), immutable version history with zero-`dangerouslySetInnerHTML` `SafeMarkdownSop` viewer, new-version authoring & publish/archive controls, and **Dry-Run & Execute Panel** powered by `RunbookParamForm` displaying redacted action previews, Blast Radius summaries, `blockedByFreeze` / `activeBlockingFreezes` / `hiddenBlockingFreezeCount` warnings, and approval/MFA policy indicators.
  - **Executions** history (`RBX-...`) and detail drawer pinning `(runbookVersion, targetVersion, paramsSha256)` with two-person Approve / Reject / Cancel / Execute (with Admin Emergency Freeze Override) and bounded redacted output logs.
  - **Admin Target Registry** (`/admin/runbook-targets`) for governed `webhook`, `k8s_api`, and `ci_pipeline` targets with environment scoping, monotonic version tracking, write-only Vault-sealed secrets, explicit **"Zero Raw SSH / Governed Targets Only"** governance notice, and 1-click **Rewrap Target Vault Secrets** (`POST /admin/runbook-targets/rewrap`).
- **Incident Detail Suggested SOPs & Linked Changes/Runbooks (`/incidents/:id`)**:
  - Added `IncidentRunbooksChangesCard` surfacing `IncidentDetail.suggestedRunbooks` matched by `ruleKey` / `resourceType` with 1-click **Inspect / Dry-Run** deep links (`/runbooks?runbookId=...&incidentId=...`) alongside `change` and `runbook` entries from `IncidentDetail.links`.
- **Company SRE Operations Dashboard (`/sre-dashboard`)**:
  - Built `/sre-dashboard` under `components/sre/` with closed rolling window switching (`7d` / `30d` / `90d`), team/environment/tier filters, explicit **Scoped View** badge when `scopeRestricted === true`, 8 `SreMetricCard` KPIs (rendering `"—"` cleanly on `null` denominators for MTTA, MTTR, Change Failure Rate, Runbook Success Rate, and CI Completeness), `SreTrendChart` visualizations for Incidents Opened vs Resolved, Daily Median MTTR, and Changes/Deployments/Runbooks, plus paginated **Auto-Discovery Runs** (`GET /ops/discovery-runs`).
- **Wave 3 Reusable Company-Ops Primitives (`components/ops/`)**:
  - Included zero-dependency `SreTrendChart`, `SreMetricCard`, `sre-formatters.ts`, `ChangeCalendarGrid`, pure-AST `SafeMarkdownSop`, and declarative `RunbookParamForm`.
- **Parity, Real-Chromium E2E & Backend Pin**:
  - Added all 18 v1.3.0 backend controlled error codes (123/123 parity) with 100% bilingual `en` / `zh-CN` ICU parity, added Vitest coverage (`tests/components/v130-changes-runbooks-sre.test.tsx`) and real-Chromium Playwright E2E (`e2e/v130-changes-runbooks-sre-dashboard.spec.ts`), and pinned `e2e/backend-fixture.env` to ControlHub-Backend `e8156d281ebe3fa4440b18aa576f08c4b12f534e`.

## [1.2.0] - 2026-12-11

### Added

- **Company-Ops Navigation & Routes (`/incidents`, `/incidents/:id`, `/oncall`, `/settings/alert-integrations`)**:
  - Registered **Incidents** (`/incidents`) and **On-Call** (`/oncall`) in the `operations` navigation group and admin-only **Alert Integrations** (`/settings/alert-integrations`) in the `governance` group inside `lib/navigation.ts`, propagating automatically to both Sidebar and Command Palette with longest-prefix active highlighting for `/incidents/:id`.
  - Updated **Governance Webhooks (`/settings/webhooks`)** with optional team routing scope (`Global` vs team-bound `teamId`) and bilingual subscriptions for `incident.triggered`, `incident.acknowledged`, `incident.mitigated`, `incident.resolved`, and `incident.escalated`.
- **Incident Command Center (`/incidents` & `/incidents/:id`)**:
  - Operational KPI strip (Triggered, Acknowledged, Mitigated, Open P1/P2), status/priority/team/environment/search filters, paginated incident table with correlated CI links or explicit AccessScope-redacted `{id, restricted: true}` stubs, manual incident creation dialog, and 1-click lifecycle actions (`Acknowledge`, `Mitigate`, `Resolve` with P1/P2 postmortem prompt, `Reopen`).
  - Integrated **Alert Silences** tab for listing, creating (`<= 7d` bounded maintenance windows with environment/team/resource/severity scoping), and immediately expiring silences.
  - Incident detail view featuring Correlated CI with 1-click **Inspect Blast Radius** sheet, **Recent 24h Deployment Receipts**, **Linked Alerts** table with safe `http(s)` runbook links, **Linked Shared Investigations** picker + Query Workbench handoff, chronological **Timeline & Operator Notes**, and persistent **Postmortem Editor** (`PUT /incidents/{id}/postmortem`).
- **On-Call Schedules & Escalation Policies (`/oncall`)**:
  - Civil-time team rotation cards displaying **Currently On Call** responder (`Primary rotation` vs `Override`) with next handoff in the schedule's explicit IANA timezone, **14-Day Rotation Preview** segments, create/edit rotation builder, and quick **Shift Override** modal surfacing `409 oncall_override_conflict` cleanly.
  - **Escalation Policies** tab with `Default`/active status, repeat count, fallback webhook metadata, and dynamic multi-step target builder (`oncall_schedule`, `user`, `team_webhook`).
- **Alert Integrations Admin UI (`/settings/alert-integrations`)**:
  - Admin-only management console for `Alertmanager`, `Grafana`, `CloudMonitor`, and `Generic` inbound alert channels with containment scopes, `maxPriority`, `hmacEnabled`, enable/disable toggle, secret rotation, and a single-display **One-Time Secret Reveal Modal** presenting copyable intake URL + `chai_` secret behind an explicit acknowledgement guard.
- **Topology Blast Radius Panel & Admin Health Probe Config Card**:
  - Reusable **Blast Radius** drawer accessible from Resource Detail, Topology selected node popup, and Incident Detail calling `GET /resources/{id}/blast-radius?depth=1..8`, showing impacted services/teams, highest affected tier, explicit `restrictedImpactedCount` redaction banner, restricted boundary stubs, impact kind badges (`hard`, `failover`, `degraded`, `risk`), and edge provenance (`manual` vs `git_catalog_sync`) + dependency age.
  - Compact **Health Probe Configuration** card on Resource Detail (`GET`/`PUT`/`DELETE /resources/{id}/probe-config`) supporting `tcp`/`http`/`https`/`dns`/`tls` protocols with admin-only audited editing and strict path/port/SNI validation.
- **Parity, Real-Chromium E2E & Backend Pin**:
  - Added all 16 v1.2.0 backend controlled error codes (105/105 parity) with full bilingual `en` / `zh-CN` ICU parity, added `e2e/v120-ops-incidents-oncall-blastradius.spec.ts`, and pinned `e2e/backend-fixture.env` to ControlHub-Backend `e19393f4ac67278f8aa54055a2e79e1ff06f88cb`.

## [1.1.0] - 2026-12-10

### Added

- **Enterprise Ops Governance UI (`/settings/workbook-engines`, `/settings/teams`, `/settings/security`, `/settings/users`, `/settings/webhooks`)**:
  - **DB-Managed Multi-Engine Workbook Targets (`/settings/workbook-engines`)**: Admin console for ClickHouse, Redis, and MongoDB workbook target configs backed by `/admin/workbook-engines*`, displaying `resourceName`, `engine`, `credentialRef`, Managed Vault `secretSource` badges (`Managed Vault` / `Environment fallback` / `Unconfigured secret`), `environmentPolicy`, `enabled` kill-switch toggle (explaining override of legacy file configs), monotonic `version` badge, starter JSON templates, and client-side embedded secret-key rejection.
  - **Teams & Scoped RBAC (`/settings/teams` & `/settings/users`)**: Admin team directory with immutable slugs, optional 1:1 linked inventory owners, soft-archive workflow, member management distinguishing `manual` vs `oidc` provenance badges, and `(environment, owner)` RBAC scope rule editor (with explicit intra-rule `AND` / cross-rule `OR` guidance). Added `accessMode` (`global` vs `scoped`, locked to `global` for `admin` role with fail-closed helper warning) to User Management and canonical environment `tier` badges (`production` / `staging` / `development` / `test`) to Settings environments.
  - **Admin-Enforced MFA Security Policy & Guided Operator Enrollment Gate (`/settings/security` & AppShell)**: Admin workspace MFA enforcement toggles (`requireMfaForAdmins`, `requireMfaForProductionAccess`, `requireMfaForAllUsers`) via `GET/PUT /admin/security-policy` with `appliesToLocalPasswordLogins` scope note and actionable `409 actor_mfa_enrollment_required` enrollment jump. Live `GET /api/proxy/security-policy/me` lookup on operator session load plus global `403 mfa_enrollment_required` listener render a non-dead-end guided enrollment gate routing directly to `/settings/security`, and `409 mfa_required_by_policy` surfaces recovery-code guidance on TOTP disable.
  - **Enterprise WeCom（企业微信）Webhooks & Governance Events (`/settings/webhooks`)**: Added `wecom` payload format with host-pinned URL (`https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...`) and secret-redaction hints, encrypted URL preservation on edit, bilingual subscriptions for `security_policy.updated`, `team.membership_changed`, and `workbook_engine.updated`, and `409 webhook_format_changed` handling on delivery replay.
  - **Topology RBAC redacted stubs**: Cleanly renders restricted neighbor stubs (`{id, resourceType, restricted: true}`) as dashed scoped placeholders (`Restricted resource` / `受限资源`) in both topology graph nodes and detail popups without blank fields or broken navigation.
  - **Controlled error-code parity (89/89) & real-Chromium E2E**: Registered all 10 v1.1.0 backend error codes with full bilingual `en` / `zh-CN` copy, added `e2e/v110-enterprise-ops-foundation.spec.ts`, and pinned `e2e/backend-fixture.env` to ControlHub-Backend `678291e695bdbd71e9bc22d1ada2378f63de2482`.

### Changed

- **UX closure, Result Grid layout persistence & hotspot decomposition (Wave 3, `#340`)**: Closed UX-01/UX-03/UX-06 gaps, persisted Query Workbench result grid column layouts cleanly across reruns, and decomposed remaining frontend hotspots while keeping all non-test modules `< 800` lines, `0` static import cycles, and the strict `7`-file initial JS preload budget (`dist/index.html`).

## [1.0.0] - 2026-12-10

### Added

- **Zero-lockout TOTP recovery codes UX (`/settings` Account Security & `/login`)**:
  - **One-time recovery-code reveal modal**: Automatically opens after TOTP verification (`POST /api/proxy/me/mfa/totp/verify`) and regeneration (`POST /api/proxy/me/mfa/totp/recovery-codes/regenerate`), rendering all 8 one-time monospace codes in a 2-column grid with **"Copy all"**, zero-network client-side **"Download .txt"** (`controlhub-recovery-codes.txt`), single-display warning banner, and an explicit **"I have saved these codes"** acknowledgement guard before dismissal.
  - **Remaining count & regeneration (`/settings`)**: Displays a live `N / 8 remaining` recovery-codes badge (warning tone when `<= 2`) and a scrollable password + live 6-digit TOTP regeneration dialog with inline `403 invalid_credentials` and `400 invalid_mfa_code` handling that preserves active operator sessions.
  - **Login recovery-code fallback (`/login`)**: Keeps the default 6-digit authenticator challenge clean while adding a **"Use a recovery code"** / **"Use authenticator app code"** toggle submitting mutually exclusive `recoveryCode` or `totpCode` payloads to `POST /api/operator-session`, with localized retry feedback on invalid/already-used codes.
- **M16 Query Workbench polish (`/query` & global Command Palette)**:
  - **Collapsible JSON Tree viewer**: Added `Tree` mode in `QueryResultCellViewer` with expand/collapse all, bounded sibling pagination, in-tree search auto-expansion & match highlighting, and per-node JSONPath (`$.path`) and subtree value copy respecting column disclosure guards.
  - **1-click Result Column Profile popover**: Instant client-side statistics popover (total/non-null/null/distinct counts, numeric `min`/`max`/`avg`/`sum`, and top-value frequency bars) over delivered result rows without triggering extra network requests or unmasking protected columns.
  - **`Cmd/Ctrl+K` Query Target Quick-Jump & `Format SQL`**: Enabled query targets surface directly inside the global Command Palette for one-step navigation to `/query?targetId=...`, alongside `Format SQL` worksheet command execution on `/query`.

### Changed

- **Structural decomposition**: Decomposed `lib/worksheet-session.ts` and `components/resources/resource-table.tsx` into focused, acyclic modules keeping every file `< 800` lines, `0` static import cycles, and the strict `7`-file initial JS preload budget (`dist/index.html`).
- **Frontend CI upgrade**: Upgraded Frontend GitHub Actions workflows to Node 24-native action releases (`actions/checkout@v7`, `actions/setup-node@v7`, `actions/setup-go@v7`, `actions/cache@v6`, `actions/upload-artifact@v7`).

## [0.9.0] - 2026-12-10

### Added

- **Vault master-key rewrap UI (`/settings/query-credentials`)**: Mixed-key indicator badge when managed vault secrets span multiple `keyId`s, one-click **"Rewrap all secrets"** action with confirmation (`POST /api/proxy/admin/query-credential-secrets/rewrap`), summary banner reporting `primaryKeyId` and aggregate counts (`rewrappedCount` / `skippedCount` / `totalCount`), and immediate list refresh with zero plaintext DSN exposure.
- **Optional RFC 6238 TOTP MFA**:
  - **Login challenge (`/login`)**: Keeps the default email/password form uncluttered for non-MFA operators and smoothly reveals a focused 6-digit authenticator code step on `401 mfa_required`, with retry feedback on `401 invalid_mfa_code` while preserving entered credentials.
  - **Self-service enrollment & disable (`/settings` Account Security)**: Live MFA status badge + `verifiedAt`, zero-dependency Base32 manual setup key and `otpauth://` URI copy controls, 6-digit verification (`POST /api/proxy/me/mfa/totp/verify`), and password + TOTP disable flow (`POST /api/proxy/me/mfa/totp/disable`) preserving active operator sessions on validation/credential errors.
  - **Admin MFA status & reset (`/settings/users`)**: Per-user `MFA` badge and non-self **"Reset MFA"** confirmation flow (`POST /api/proxy/admin/users/{id}/reset-mfa`) that disables TOTP and revokes active sessions.
- **Multi-target workbook engine diagnostics (`/settings`)**: Admin-only **Workbook engine governance** panel backed by `GET /api/proxy/ops/workbook-engines`, displaying `Redis`, `MongoDB`, and `ClickHouse` modes (`Disabled` / `Single target` / `Multi-target`), invalid-config warnings, and metadata-only target summaries (`targetId`, `environment`, `credentialRef`, `capabilities` chips).
- **Controlled error-code parity (79/79) & bilingual i18n**: Added `mfa_required` and `invalid_mfa_code` to `lib/controlled-error-codes.ts` and full `en` / `zh-CN` ICU-audited translations.

### Changed

- **Query Workbench structural decomposition (v0.9.0 Wave 4A)**: Decomposed the four largest Query Workbench monolith components (`> 1,000` lines each) into focused, acyclic modules while preserving all public exports, prop contracts, `data-testid` hooks, ARIA semantics, and user-visible workflows:
  - `components/query/query-editor-shell.tsx` split into cohesive hooks and view modules under `components/query/editor-shell/` (OCC workspace persistence, schema/PostgreSQL metadata sync, editor resize handling, SQL file/BYOA copilot draft intake, history/palette command coordination, execution/explain/paging/format orchestration, tab bar, context header, and confirmation dialogs).
  - `components/query/query-result-table.tsx` split into `components/query/result-table/` (shared helpers & FK eligibility, result toolbar / page-view filter / selection stats, virtualized grid table & cell renderer, and core `ResultTable` orchestrator).
  - `components/query/query-saved-statements.tsx` split into `components/query/saved-statements/` (saved statement list row, parameter declarations form, and create/edit/delete dialogs).
  - `components/query/query-workbench.tsx` split into `components/query/workbench/` (target discovery/search/URL-sync hook, objects pane persistence/resize hook, context bar, and desktop/mobile objects explorer).
- **Team Members dialog extraction**: Extracted create, edit, password-reset, and confirmation dialogs from `components/settings/user-management-page.tsx` into `components/settings/user-management-dialogs.tsx` with scrollable `max-h-[90vh]` dialog containers.

## [0.8.0] - 2026-12-10

### Added

- **Managed Credential Vault UI (`/settings/query-credentials`)**: Write-only AES-256-GCM encrypted target credential storage, live secret rotation, per-target secret-source badges (`Managed Vault` / `Environment` / `Unconfigured`), and fallback-aware deletion while keeping credential status endpoints metadata-only.
- **Viewer RBAC guards**: Role-aware read-only UI guards for `viewer` operators across personal AI/MCP tokens, named inventory views, saved investigations, and saved statements backed by server `403 forbidden` enforcement.
- **Governance webhook adapters & delivery replay (`/settings/webhooks`)**: Multi-channel Slack, Feishu, DingTalk, and ControlHub JSON templates, `credential.rotated` event subscriptions, expandable delivery history inspection, and one-click delivery replay.
- **Engine quick snippets**: Non-intrusive quick snippets for Redis (`LRANGE`/`HGETALL`/`SMEMBERS`/`ZRANGE`/`SLOWLOG GET`), ClickHouse (`IN`/`IS NOT NULL` and aggregate templates), and bounded MongoDB `aggregate(...)` pipelines.
- **Documentation**: Updated root `README.md` with full `v0.8.0` architecture, routes, and Go-embedded BFF deployment notes.

## [0.7.0] - 2026-12-10

### Added

- **OIDC / SSO login entry**: Optional OIDC/SSO authentication entry alongside local credentials on `/login`.
- **Governance webhooks UI (`/settings/webhooks`)**: SSRF-protected, HMAC-SHA256 signed outbound governance webhook management.
- **Governed audit export (`/audits`)**: Bounded CSV and JSON audit timeline export.
- **System diagnostics (`/settings`)**: Admin-only runtime health and diagnostics panel.

## [0.6.0] - 2026-12-09

### Added

- **Team member management (`/settings/users`)**: Admin user provisioning, role management (`admin` / `editor` / `viewer`), and lifecycle controls.
- **Account security UI (`/settings`)**: Self-service password updates and active session revocation.

## [0.5.0] - 2026-12-09

### Performance & Reliability

- **Route-level code splitting & lazy locales**: Split heavy route bundles (CodeMirror 6, SQL formatter, `@xyflow/react`) and lazy-loaded active `use-intl` locale bundles (`zh-CN` / `en`).
- **Initial shell consolidation**: Consolidated statically imported console shell primitives from 35 micro-chunks down to a strict 7-file initial JS preload graph (`6 modulepreload + 1 entry module`) with zero Vite chunk-size warnings.
- **BYOA Copilot SSE stability**: Prevented passive React effects from rolling `stateRef` backwards during SSE bursts and handled transient CI network-change aborts.

## [0.4.0] - 2026-12-09

### Changed

- **Vite 8 SPA migration**: Migrated the operator console from Next.js SSR to a static Vite 8 + React 19 + React Router v7 + TanStack Query v5 SPA hosted directly by the Go Console BFF (`internal/consolebff`), eliminating the production Node.js runtime.

## [0.3.0] - 2026-12-09

### Performance & Fixes

- **Zero-loopback BFF & batch adoption**: Eliminated SSR self-loopback requests, enabled BFF response compression, and adopted backend batch endpoints.
- **E2E locator scoping**: Scoped instance deck and drilldown assertions cleanly to `#app-shell-main-region`.

## [0.2.0] - 2026-12-08

### Added

- **Active Queries & Kill Query UI**: Right-side Active Queries sheet with bounded polling and server-authorized cancellation (`canKill`).
- **Controlled query access & export approvals (`/settings/query-approvals`)**: Time-bounded `target_access` and `export_exception` request and approval workflow.
- **Query Workbench ergonomics**: Rectangular range selection & multi-format copy (TSV/CSV/Markdown/JSON/SQL IN) with live selection stats, column visibility picker, hide all-NULL columns, auto-fit widths, column freezing/resizing, transposed record view, persisted row density, and display-only current-page sort/filter.
- **BYOA Copilot drawer**: Loopback `controlhub-agent-bridge` integration and personal scoped MCP token management.

### Performance & Hardening

- **ResultTable virtualization**: Lightweight vertical row virtualization for large result pages (`> 60` rows) preserving keyboard roving-tabindex, sticky headers, frozen columns, and whole-page export.
- **Credential settings decomposition**: Decomposed `query-credential-settings.tsx` into `components/settings/query-credentials/` and sharded Playwright CI suites.
- **BFF security hardening**: Hardened proxy boundary headers, login payload cap, CSV formula escaping, and React StrictMode request coalescing.

## [0.1.0] - 2026-12-03

### Added

- **Initial ControlHub Operator Console**: Same-origin sealed HttpOnly Operator Session BFF, bilingual `zh-CN` / `en` UI, and core views across `/overview`, `/resources`, `/databases`, `/topology`, `/investigations`, `/audits`, and `/settings`.
- **Governed Multi-Engine Query Workbench (`/query`)**: Read-only execution across MySQL, TiDB, PostgreSQL, ClickHouse, Redis, and MongoDB with schema explorer, native Explain plans, governed result paging, parameterized saved statements, FK related-record navigation, PostgreSQL lock evidence, and OCC-persisted multi-tab worksheets.
- **Git service catalog & deployment investigations**: Service catalog declarations, topology coverage evidence (distinguishing truncated coverage from confirmed absence), and immutable investigation captures.

[Unreleased]: https://github.com/Fanduzi/ControlHub-Frontend/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/Fanduzi/ControlHub-Frontend/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/Fanduzi/ControlHub-Frontend/compare/v0.9.0...v1.0.0
[0.9.0]: https://github.com/Fanduzi/ControlHub-Frontend/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/Fanduzi/ControlHub-Frontend/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/Fanduzi/ControlHub-Frontend/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/Fanduzi/ControlHub-Frontend/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/Fanduzi/ControlHub-Frontend/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/Fanduzi/ControlHub-Frontend/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/Fanduzi/ControlHub-Frontend/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Fanduzi/ControlHub-Frontend/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Fanduzi/ControlHub-Frontend/releases/tag/v0.1.0
