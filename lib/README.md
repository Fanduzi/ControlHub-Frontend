# lib

Shared frontend libraries.

## Files

| File | Responsibility |
|------|----------------|
| `list-page-search-params.ts` | Normalizes paginated resource/audit URL state and safely parses positive decimal IDs |
| `environment-params.ts` | Resolves environment slugs to IDs and the explicit `all` sentinel to unscoped params |
| `view-models.ts` | Maps backend transport records to console view models; audit actors use the backend privacy-safe projection and targetless events use empty placeholders; database-cluster detail models retain `members: []` |
| `topology-mapper.ts` | Maps topology transport nodes and edges into graph layout data, including named cluster groups |
| `query-result-csv.ts` | Serializes visible query-result pages as RFC-4180 CSV behind the shared fail-closed whole-page eligibility gate in `query-result-export.ts` (per-column raw+copy permission, structurally valid truncation matrix, no disclosure-blocked or truncated cell) |
| `query-result-export.ts` | Shared whole-page export gate (mirroring the backend DecideCSVExport contract — copyable columns, boolean-aligned truncation matrix, JSON-scalar finite cells) plus the JSON serializer emitting `{columns, rows}` verbatim for the current authorized page |
| `schema-catalog.ts` | Query workbench schema catalog: lists, table details, schema listing, and SQL completion namespace keyed by database (and PostgreSQL schema scope) |
| `clickhouse-completion.ts` | Resolves the active SQL statement's FROM slot and direct column references using CodeMirror syntax nodes and the authorized ClickHouse namespace. |
| `sql-run-scope.ts` | Worksheet statement boundaries, Run scope, and multi-statement position/navigation (`sqlStatementPositionSummary`, `adjacentSqlStatementRange`, `jumpToAdjacentSqlStatement`) from the lang-sql syntax tree per engine dialect (selection, cursor statement, whole document; native engines never split); shared by Run/Explain and SQL completion. `selectedSqlBatchStatements` is a separate MySQL/PostgreSQL/TiDB/ClickHouse preflight for 2–5 complete semicolon-terminated statements in one selection (16 KiB UTF-8, ClickHouse also 8 KiB per statement); it preserves accepted comments and does not authorize SQL. ClickHouse refuses ambiguous block-comment, alternate-comment, and dollar-quote markers in the draft |
| `sql-completion-scope.ts` | MySQL/PostgreSQL completion site and scope from the lang-sql syntax tree: `sqlCompletionSite` classifies the caret as a single-qualifier column slot with a whole-field replacement range or a generic vocabulary site, and resolves only the innermost query's FROM/JOIN bindings plus inherited earlier CTE declarations; ambiguous names, relation-position columns, strings/comments, and malformed qualification resolve to null rather than guessed — presentation only, the backend guard stays authoritative |
| `worksheet-sql-file.ts` | Bounded local `.sql` reads: 16 KiB before decoding, fatal UTF-8, no blank/hidden-control text, normalized line endings, and workspace JSON budget accounting (including server escaping). No transport or execution. |
| `use-clickhouse-worksheet-catalog.ts` | Supplies both the object pane and completion from one active target and approval generation; ignores mismatched or superseded responses. |
| `worksheet-session.ts` | Public barrel entrypoint for the query workbench worksheet session (`worksheet-session/`): re-exports all public constants, types, `WorksheetSession`, and `useWorksheetSessionVersion` |
| `worksheet-session/` | Cohesive modules implementing the query workbench worksheet session: `types.ts` (public/internal types and constants), `state.ts` (record/history/explain initializers, hydration, template parameter builder, reset patches), `draft.ts` (statement editing, saved-statement loading, connection/schema pinning, formatting), `execution.ts` (single/paged query execution and explain), `batch.ts` (explicit MySQL/PostgreSQL/TiDB/ClickHouse selected-SQL batches), `cancellation.ts` (in-flight abort/teardown and shared-budget cancellation probes), `history-and-navigation.ts` (cursor history and owned related-records navigation), and `session.ts` (`WorksheetSession` store and `useWorksheetSessionVersion`) |
| `query-result-envelope.ts` | Governed result envelope: wire execute payload in, grid-safe snapshot or controlled failure out; validates the `cellTruncated` boolean matrix against row/column shape |
| `query-result-cell-json.ts` | Presentation-only JSON pretty-printer and case-insensitive substring match splitter (`splitCellViewerMatches`) for the result-cell viewer: recognizes object/array text, bounds length and depth, indents tokens without re-serializing values so number lexemes, duplicate keys, order, and escapes stay verbatim, and splits text into verbatim match segments so `<mark>` nodes preserve `.textContent` |
| `query-result-range.ts` | Rectangular result-selection helper: corner-normalizing `ResultRange`, per-cell copy guard (copyable column, untruncated, boolean-flagged, JSON-scalar value — disclosure/truncation/unavailable refusals), clipboard serializers for TSV, CSV, Markdown, JSON, and single-column SQL IN, and fail-closed `computeResultRangeStats` (safe-integer/precision-guarded numeric summary) |
| `query-result-page-view.ts` | Display-only current-page view for the result grid: one-column sort and one-column case-insensitive contains filter over copyable columns only, never inspecting truncated, NULL, non-scalar, or flag-missing cells (they sink last in both directions and never match); deterministic `estimateAutoFitColumnWidth` and fail-closed `findAllNullHideableColumns` (skipping masked/blocked/truncated columns and always keeping at least one column visible); finite wire numbers sort numerically, recognized numeric DB types with decimal wire strings (including ClickHouse UInt32/UInt64) compare exactly without float conversion, PostgreSQL NUMERIC orders negative infinity before finite values and positive infinity then NaN after them, and other types compare as text by code units, with ties keeping delivered order — returns aligned `{rows, cellTruncated}` so flags and selection stay positional, delivered arrays are never mutated, and exports keep using the original page |
| `query-credential-operations.ts` | Credential operations read model: composite `credentialRowKey` (resourceId or resourceId@database), per-connection row expansion for PostgreSQL `connections[]`, coverage counts, grouping/filtering, and whitelisted PUT body incl. `defaultSchema` |
| `agent-bridge-client.ts` | Fail-closed loopback-only HTTP + Fetch SSE client for `controlhub.agent-bridge/v1` (strict `127.0.0.1`/`localhost`/`[::1]` URL normalization, one-time pairing, memory-only Bearer token default with opt-in persistence gated strictly on top-level `persistent === true`, chunk-safe SSE parser, secret-redacted errors) |
| `byoa-sql-extract.ts` | Deterministic read-only SQL fence extractor for BYOA Query Assist proposals (supports SQL engine tags, deduplicates, and rejects obvious DML/DDL/DCL or multi-statement mutations before offering worksheet draft insertion) |

`auth-role.ts` reads the presentation-only admin gate from the trusted,
same-origin Operator Session endpoint (`/api/operator-session`, served by the
Go-embedded Console BFF in `internal/consolebff`). It does not trust browser
storage or readable cookies, and never reads or decodes Backend Bearer
Credentials. Navigation adapters live in `lib/link.tsx`, `lib/router.tsx`,
`lib/search-params.ts`, and `lib/query-client.ts`.

`schema-catalog.ts` is the query workbench schema catalog: lists, table
details, and SQL completion namespace keyed by 库身份. Object explorer,
worksheet completion, and Cmd+P read it.

SQL file import uses `restoreDraft` with the workspace byte preflight on the resulting persisted snapshot, before activating a new draft. Ordinary worksheet creation and history restoration retain their existing behavior.

For Redis, `worksheet-session.ts` starts a blank command draft, sends a single-response Run without paging, and clears the grid when a new attempt starts.

`worksheet-session.ts` owns the explicit MySQL, PostgreSQL, TiDB, and ClickHouse batches: it validates the matching editor selection, sends one ordinary governed first-page request at a time, retains valid delivered results and stops at the first failure or abort. PostgreSQL pins the database and resolved schema, uses one execution key per statement, and reuses the single-statement cancellation probe for the active key. TiDB also keys each batch statement and reuses the probe, but sends no PostgreSQL scope and only claims the server outcome that was recorded. ClickHouse pins the active approval generation for the entire batch and never sends an execution key. The server checks the pin on every request. If the client learns of a replacement through target discovery, it also stops submitting and discards a late response without polling for approval changes. Replacing the statement, switching worksheet or execution context, closing or disposal invalidates ownership and drops late responses. Batch state is never persisted.

`worksheet-session.ts` sends the approved generation on ordinary and saved ClickHouse Run and reuses it for page navigation. Editing a ClickHouse template value clears the previous result and cancels its in-flight request. Older servers receive a single-result request for ordinary SQL. The shared page size defaults to 10 and also offers 5. It is the query workbench 工作表 session: run, paging,
template enter/exit, explain, related records, history, and persisted drafts.
Typing uses `editStatement`; load/replace still use `replaceStatement`.

`query-result-envelope.ts` is the governed result envelope: wire execute
payload in, grid-safe snapshot or controlled failure out. Non-empty results
must carry a `cellTruncated` boolean matrix whose row count matches `rows`
and whose row width matches `columns`; missing, misaligned, or non-boolean
matrices are controlled failures, never repaired or guessed.

`navigation.ts` defines the extensible typed dual-workspace domain-group registry
(`consoleNavigationGroups`: shared `pinned` & `governance`, `"database"`
`workbench` & `dataGovernance`, and `"sre"` `inventory`, `operations`, &
collapsible `opsTools`), flattens it to `consoleNavigation`, filters `adminOnly`
entries (omitting empty groups via `getVisibleNavigationGroups` /
`getVisibleNavigationGroupsForWorkspace`), maps sections and routes to their
owning workspace (`getWorkspaceForSection` / `getWorkspaceForPathname`), and
resolves active routes by longest boundary-safe path match
(`getConsoleNavigationItem` / `getConsoleSectionId`). `machine-principal-copy.ts` supplies
the localized one-time-secret, expiry, and explicit-rotation copy for that
admin UI.

`environment-params.ts` resolves environment slugs for console list pages;
unknown slugs fail closed so those pages render an empty scoped result, while
the reserved `all` slug explicitly removes environment scope.

`list-page-search-params.ts` normalizes page, filter, and audit search values
from shareable list URLs. Resource labels retain valid unknown `key` or
`key:value` tokens without requiring a current-page taxonomy, while discarding
blank, malformed, and overlong values. `parsePositiveDecimalInteger` is the
shared strict parser for URL IDs.

`query-result-export.ts` owns the shared whole-page export eligibility
decision at runtime, used by both CSV and JSON serializers: every column
needs both `raw_copy_allowed` and `copyAllowed`, the `cellTruncated` matrix
must be a present, fully boolean, row/column-exact structure, rows must match
the column count exactly (a missing cell is a refusal, never a SQL NULL, and
extra cells are never dropped), and any truncated or disclosure-blocked cell
refuses the page — `[masked]`/`[blocked]` placeholders are never serialized.
Direct calls fail closed on malformed input; TypeScript types are not the
gate.

`query-result-csv.ts` emits the current visible result page only under that
shared gate; values/headers beginning with a spreadsheet formula prefix are
emitted as literal text. `serializeQueryResultJson` in `query-result-export.ts`
emits `{columns, rows}` verbatim — positional column order preserves duplicate
aliases, SQL `null` stays `null` (distinct from `""` and the literal text
`NULL`), delivered JSON and large-integer text stay strings, and no formula
guard or metadata is applied.

`query-result-range.ts` checks the selected rectangle before copying TSV, CSV or Markdown. Every selected column must be visible, `raw_copy_allowed` and copyable. Every selected cell must be a JSON scalar with `cellTruncated === false`. TSV and CSV emit only the selected data, use blank fields for SQL NULL and empty text, quote delimiters and protect formula-like strings. CSV separates records with CRLF.
Markdown is clipboard-only, adds numbered structural headers, and uses GFM
code spans to render data literally (including bare URLs and emails), with
`<br>` between lines.

`format.ts` provides the caller-locale absolute and native relative timestamp
labels; relative labels use date-time formatting after 24 hours.

`health-observation-guidance.ts` tells inventory and overview when unknown
health is missing collector observation rather than a console setting.
`overview-attention.ts` is the shared attention-queue predicate used by
Overview posture pending and the attention table.

`controlled-error-codes.ts` is the closed console union of Controlled Error
Codes. It must match OpenAPI `ErrorResponse.error` and is not generated.
`scripts/check-controlled-error-codes.mjs` fails when the two sets drift.
`controlled-error-copy.ts` maps a JSON `error` code to `errors.codes.*` copy
and never interpolates the English `message`. Unknown codes use generic copy
plus the code; a missing code is unavailability except 401.
This includes `bulk_resource_mutation_conflict` for reviewed bulk-label writes
and ingestion conflict/stale-preview/collector-state-limit outcomes, so the
console handles the backend contract without deriving errors from HTTP status.
It also includes `query_workspace_conflict` and `query_execution_not_found`
for server-authoritative workspace persistence and owner-only statement recovery.
`profile-field-registry.ts` catalogs typed-profile fields for host, database
instance, database cluster, and service, plus domain_name (required FQDN) and
virtual_ip (required single IP address). Required flags match backend minimum
manual identity; `mapControlledFieldPath` places backend field errors on the
matching profile inputs. Labels stay free classification. Domain Name does
not collect a resolution target as profile text.

`profile-field-registry.ts` is the console typed-profile contract. Database Proxy
fields are technologySubtype, host, port, role (active or standby), and optional
version. Control Plane Component fields are componentSubtype, endpoint, optional
version, and role (active or standby). Ambiguous `ha` is not a component subtype;
use `ha_monitor`.

`view-models.ts` Database Estate listing includes `database_instance`,
`database_cluster`, and `database_proxy`. A database instance uses its explicit
`clusterId` first; only an unambiguous outgoing `member_of` relation to a
database cluster fills a missing parent, so conflicting relation records remain
visible without inventing a parent.

Overview view models count posture with page-size-1 list queries and load only
attention-candidate slices (unhealthy, non-running lifecycle, database
clusters), not the complete fleet. Audit and resource-detail lookups resolve
names by id instead of listing every resource.

Resource name, alias, and external-identifier conflicts each have a distinct code.

## Interfaces

ClickHouse Explain sends the current worksheet approval generation; PostgreSQL continues to use its database/schema selection.

- `parseResourceListSearchParams` preserves the structured Inventory search contract while dropping pagination snapshots from saved views.
- `parseAuditListSearchParams` normalizes audit pagination, environment URL state, and repeated filters.
- `parsePositiveDecimalInteger` accepts only safe positive decimal URL IDs.

## Dependencies

- Upstream: React Router search params (`URLSearchParams`) and transport types
- Downstream: app routes and services
# Resource summaries

`resource-summary.ts` centralizes root-translator resource and relation type labels with readable fallbacks.
