# tests/components

Vitest component tests for React UI components.

## Interfaces

- Tests exercise components through rendered accessible controls and public callbacks.
- Query components cover the PostgreSQL three-level explorer (connection → schema → object), connection/schema selectors, claim-row history rendering, and saved-statement database scoping.

## Dependencies

- Upstream: production components, localized messages, and mocked system boundaries
- Downstream: none

## Tests

Editor-shell paging tests cover the shared 5-row page size while retaining the default of 10.

| Test | Component under test |
|------|---------------------|
| query-saved-statements.test.tsx | QuerySavedStatements — terminal list generations, terminal delete state machine, CRUD, shared-template gate, templates |
| query-approvals-page.test.tsx | QueryApprovalsPage, QueryGovernancePanel grant badges & fixed-target request dialog, and QueryApprovalEntry — non-admin submit/cancel, admin approve/reject/revoke, `self_approval_forbidden` localized error handling, and zh-CN parity |
| query-workbench.test.tsx | QueryWorkbench — ordinary Run is selected by its exact label (distinct from MySQL batch Run), unavailable-target recovery, debounced connection search against a settled service response, scoped/All search, fallback/retry, engine filtering, server-authorized history fixtures, formula-safe CSV export (masked/blocked/disclosure-gated pages refuse export rather than emitting placeholders), Explain rendering incl. ordered summary rows, zero vs missing planner values and retained branch/focus state, keyboard branch collapse, unchanged siblings and full text, no refetch, reset on a new plan, distinct hash/merge-join labels, no unknown-access badge on non-access operators, and Unknown access preserved on a table_access Function Scan, plus the read-only cell viewer (formatted/raw JSON and verbatim long text only on copyable untruncated string cells, disabled on masked/blocked/truncated/NULL selection, reset on a new result), Shift+arrow rectangular range selection with exact Ctrl+C TSV, Escape reset, viewer disabled while a range is active, refused range never touching the clipboard, including a range crossing a hidden duplicate-name column; hiding an active sort or filter clears only that column's operation; name search leaves visibility unchanged and distinguishes duplicate names; freeze follows the first visible column; and transient column widths (keyboard resize on a focused header, reset to the default on the next execution-keyed remount), plus JSON page export (exact `{columns, rows}` fidelity through the shared gate, disabled alongside CSV on blocked pages/server export-off/empty pages); SQL import preserves the source draft, never executes during import, and refuses completion after switching targets |
| personal-query-history.test.tsx | Preserves full unsigned execution IDs and discards a stale response after a different lookup |
| query-editor-shell.test.tsx | QueryEditorShell — tabs, template mode, lifecycle, serialized workspace OCC/hydration with conflict reconcile re-read, scoped/All persisted-target recovery, unavailable-target locking, navigator-safe worksheet limits, execution routing, server-authorized history restore, blocked-result redaction, and whole-page CSV eligibility gating, and hidden FK columns refusing related-record navigation until restored via the searchable column picker (statement textbox looked up by name since the page-view filter strip adds a second textbox role) |
| sql-completion-source.test.ts | createSqlCompletionSource — word-anchored table/keyword completion, and the scope-aware MySQL/PostgreSQL path: quoted-alias catalog fetches, subquery-local bindings with no outer-alias leakage, strings/comments suppressing scope, earlier-CTE projection and relation-position names (trailing `FROM ` whitespace and commas inside the FROM list offer CTEs while projection/`IN (...)` commas never do), future CTEs never shadowing earlier sources, nested WITH shadowing, derived-table projections without fetch, wildcard-derived silence, whole-field replacement ranges for unquoted and quoted mid-token columns in both dialects (mid-token edits prefix-match in the source — a nonmatching `id` is dropped — while end-of-token keeps CodeMirror narrowing), chained `z . d.n` and malformed `FROM d.na AS` sites returning null without fetch, string/comment carets returning null, duplicate projection names suppressed as ambiguous, duplicate CTE definitions invalidating scope, and per-statement binding isolation |
| query-connection-navigator.test.tsx | Connection navigator |
| query-credential-settings.test.tsx | Query credential settings (composite per-connection addressing) |
| query-disclosure-catalog.test.tsx | Preserves exact PostgreSQL scope, separates same-named policies in other schemas, and rejects late results from another connection. |
| query-disclosure-settings.test.tsx | Query disclosure settings with scoped and All-environment target pagination |
| query-object-explorer.test.tsx | Schema object explorer, including database search, include-system, and refresh through the schema catalog |
| query-object-inspector.test.tsx | Object inspector controlled error codes, retry behavior, localization, and raw-message isolation |
| query-object-quick-navigator.test.tsx | Quick object navigator — schema catalog, bounded metadata requests |
| command-palette.test.tsx | Command palette empty-query navigation/admin gating and server-authoritative all-type resource search with Provider context, keyboard selection, and stale/error recovery |
| query-object-tree.test.tsx | Object tree |
| query-relationship-map.test.tsx | Relationship map controlled error codes, retry behavior, localization, and raw-message isolation |
| create-resource-sheet.test.tsx | Create resource sheet, governed-identity normalization and conflicts, and all typed-profile identity fields |
| edit-resource-sheet.test.tsx | Edit resource sheet, immutable origin, governed-identity conflicts, manual health override set/clear, all typed-profile fields/errors, PATCH clears, numeric rejection, and confirmed profile removal |
| resource-table.test.tsx | Resource table, including settings-backed owner/environment/lifecycle and health taxonomies, repeated server-owned label URL filters with rapid-add retention, completeness and health evidence fields, reviewed atomic bulk request shapes, selection retention, and localized error feedback |
| resource-table-ingestion.test.tsx | Resource-table editor gate for the inventory import control |
| ingestion-dialog.test.tsx | Admin ingestion preview/confirm, localized summary, server conflict, malformed upload, and fresh-409 review handling |
| resource-detail-sheet.test.tsx | Resource detail sheet identity, localized completeness and health/override evidence, empty states, effective-value provenance, and admin override conflicts |
| named-inventory-view-controls.test.tsx | Personal/shared saved inventory-view repeated-filter save/apply round trips, rename, and delete controls |
| resource-detail-sheet-loader.test.tsx | Resource detail sheet loader, same-id archive/restore refetches, real callback forwarding, and deferred race protection |
| deployment-investigation-panel.test.tsx | Deployment investigation panel, distinguishing an empty displayed subset from "none recorded" when topology or receipts are truncated |
| resource-link.test.tsx | Resource link |
| resource-relation-panel.test.tsx | Resource relation panel localization, accessible source direction, source-path mutations, deferred/stale/concurrent deletion, rule discovery, target constraints, controlled rejection, and role gates |
| resource-archive-button.test.tsx | Resource archive/restore button, success refresh/callback ordering, failure rollback, and admin gating |
| database-table.test.tsx | Database table, including Database Proxy rows, server-search URL navigation, localized server-empty state, and page-local signal scope |
| database-instance-facts-panel.test.tsx | Database instance facts |
| database-consistency-panel.test.tsx | Database consistency |
| database-decision-deck.test.tsx | Database decision deck |
| database-supporting-details.test.tsx | Database supporting details |
| database-operator-workbench.test.tsx | Database operator workbench |
| cluster-members-table.test.tsx | Cluster members table, including the localized empty state |
| overview-content.test.tsx | Overview content, including exact actionable attention membership, accessible expansion, localized fallback reasons, and lifecycle-transition badge precedence |
| activity-timeline.test.tsx | Activity timeline |
| audit-table.test.tsx | Audit table, including acknowledgment-guarded debounced search, popstate generation invalidation, seeded auth/query/machine filters on empty pages, zh-CN event/result labels, localized operations, and server-owned before/after evidence |
| sidebar.test.tsx | App sidebar, including canonical environment-scoped Topology navigation |
| machine-principal-settings.test.tsx | Machine-principal lifecycle list, explicit rotation scopes, expiry, mutation guards, copy feedback, and localization |
| machine-principal-entry.test.tsx | Admin-only Settings route discoverability |
| topbar.test.tsx | App topbar, including explicit environment/All URL selection, scoped Query/audit/disclosure/Topology state, fail-closed sign-out, and the history-replacing same-origin `/login` navigation on success |
| topbar-operator-identity.test.tsx | Topbar identity/role rendering and stale-identity clearing from the BFF session response |
| theme-toggle.test.tsx | Theme toggle |
| accent-switcher.test.tsx | Accent color switcher |
| language-switcher.test.tsx | Language switcher |
| multi-select-filter.test.tsx | Multi-select filter |
| pagination-controls.test.tsx | Pagination controls |
| db-type-icon.test.tsx | Database type icon |
| status-badge.test.tsx | StatusBadge lifecycle tones aligned to backend running/degraded keys |
| api-error.test.tsx | ApiError block copy keyed by Controlled Error Code, never English message |
| select.test.tsx | Select component |
| environment-provider.test.tsx | Environment provider |

`environment-provider.test.tsx` verifies the single authenticated BFF
environments probe does not trust browser role state; persisted selection uses
the Topbar's single route replacement to refresh Server Components.

Run-scope coverage checks editor highlighting, Run descriptions, and scoped requests. Workspace persistence tests verify that aborted or unauthorized saves do not trigger a reconcile read.
