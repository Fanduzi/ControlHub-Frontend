# Settings components

Settings-page controls and administrator-gated entry points.

## Members

| File | Responsibility |
|------|----------------|
| `accent-switcher.tsx` | Selects the console accent color. |
| `account-mfa-section.tsx` | Self-service RFC 6238 TOTP MFA management card embedded inside Account Security on `/settings`, including setup key/URI enrollment, 6-digit verification, remaining recovery-code badge, regeneration trigger, and password + TOTP disablement. |
| `account-security-section.tsx` | Self-service account security panel on `/settings` allowing any authenticated operator to change their password (`POST /me/password`) or sign out all active sessions (`POST /me/sessions/revoke-all`) with current-password confirmation and automatic BFF session cleanup. |
| `mfa-recovery-codes-dialog.tsx` | One-time TOTP recovery-code reveal modal (copy all, client-side `.txt` download, acknowledgement gate) and password + TOTP regeneration dialog. |
| `language-switcher.tsx` | Selects the active locale. |
| `machine-principal-entry.tsx` | Links administrators to machine credential lifecycle management. |
| `machine-principal-settings.tsx` | Issues, rotates, revokes, and displays safe credential lifecycle records. |
| `owners-section.tsx` | Displays owners in Settings. |
| `query-approval-entry.tsx` | Links all authenticated operators to `/settings/query-approvals` (hydration-safe role-adapted CTA). |
| `query-approvals-page.tsx` | Controlled query access & export approval workflow UI: admin Approval queue (`pending`/`active`/`all` filters + approve/reject/revoke decision dialog) and operator My requests (`scope=mine` + submit/cancel). |
| `query-credential-entry.tsx` | Links administrators to query credential management. |
| `query-credential-settings.tsx` | Orchestrates credential pagination, fan-out status loading, filtering, selection, and the detail modal for MySQL and composite PostgreSQL rows. |
| `query-credentials/` | Cohesive sub-modules for `QueryCredentialSettings`: `helpers.ts` (fetch units, page size, tone/policy helpers), `coverage-and-filters.tsx` (summary cards, filters, bulk bar, pagination), `bulk-dialogs.tsx` (bulk apply/remove dialogs and results), `operations-table.tsx` (desktop rows and mobile cards), and `credential-detail-panel.tsx` (per-target credential form and connection test). |
| `query-disclosure-entry.tsx` | Links administrators to disclosure policies. |
| `query-disclosure-catalog.tsx` | Browses the saved MySQL database or PostgreSQL default schema, shows policy status and supplies an exact scope to the existing edit dialog. |
| `query-disclosure-settings.tsx` | Manages disclosure policies with scoped or all-environment target search and pagination (delegates UI pieces to `query-disclosure/`). |
| `query-disclosure/` | Cohesive sub-modules for `QueryDisclosureSettings`: `types.ts` (form defaults and mode options), `target-selector.tsx` (searchable paginated target picker), `policy-table.tsx` (policy table and mode badge), and `policy-dialogs.tsx` (create/edit and delete confirmation dialogs). |
| `team-members-entry.tsx` | Hydration-safe settings entry card linking administrators to `/settings/users` and showing read-only guidance for non-admins. |
| `user-management-page.tsx` | Administrator Team Members directory at `/settings/users` supporting search, role/status filtering, account creation, partial updates, password resets, session revocation, and self-action/last-admin safeguards. |
| `governance-webhooks-entry.tsx` | Hydration-safe settings entry card linking administrators to `/settings/webhooks` and showing read-only guidance for non-admins. |
| `webhooks-page.tsx` | Lazy-loaded administrator Governance Webhooks view at `/settings/webhooks` supporting create, edit, signing-secret rotation, 1-click Vault key rewrap (`POST /admin/webhooks/rewrap`), per-row AES-256-GCM AAD & path-secret redaction notice, synchronous `webhook.test` pings, SSRF controlled errors, and deletion without exposing secrets. |
| `im-callbacks/` | Admin IM Interactive Callbacks (`/settings/im-callbacks`) with `ADR-7` non-production security boundary notice, Slack/Feishu/WeCom/DingTalk channel CRUD, Vault rewrap, and tenant-bound `user_im_identities` bindings CRUD. |
| `ci-integrations/` | Admin CI/CD Webhook Integrations (`/settings/ci-integrations`) for GitHub Actions, GitLab CI, ArgoCD, and Generic pipelines with environment/source-URL scoping, Vault rewrap, and one-time `chci_` secret reveal dialog. |
| `compliance/` | Admin-only SOC2 / ISO 27001 Compliance Audit Center (`/settings/compliance`) with honest 10-control posture matrix, deterministic SHA-256 ZIP evidence pack builder (`<= 90d`), and immutable export audit ledger. |
| `security-kms-panel.tsx` | Admin-only External Envelope KMS status, 7-table encrypted secret inventory, non-mutating wrap/unwrap self-test, and unified 7-table Vault rewrap panel mounted on `/settings/security`. |
| `system-diagnostics-section.tsx` | Admin-only live operational diagnostics panel on `/settings` aggregating `/readyz`, `/ops/auth-audit-metrics`, `/ops/query-evidence-metrics`, and `/admin/legacy-hash-count` (never fires requests for non-admins). |
| `theme-toggle.tsx` | Selects the console theme. |

## Interfaces

- `MachinePrincipalEntry` exposes the admin-gated `/settings/machine-principals` route.
- `MachinePrincipalSettings` keeps one-time secrets transient, requires explicit replacement scopes for rotation, and never infers scopes from safe lifecycle metadata.

## Dependencies

- Upstream: locale, presentation role, settings services, and machine-principal service/types.
- Downstream: the Settings overview and direct administrator settings routes.
