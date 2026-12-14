# services

`resources.ts` complete-list helpers start at page one even when callers supply
a later page, and overview attention is filtered from the same scoped list.

Frontend API service modules.

## Files

`query-saved-statements.ts` forwards the ClickHouse approval generation on personal create, update, Run and page requests.

`explainQueryTarget` forwards the ClickHouse generation to the governed Explain route.

`executeQueryTarget` forwards the ClickHouse worksheet's generation on the ordinary Run route.

| File | Responsibility |
|------|----------------|
| `api-client.ts` | Same-origin BFF JSON transport and controlled errors |
| `resources.ts` | Inventory list/detail and mutation requests |
| `named-inventory-views.ts` | Personal/shared named-view CRUD requests |
| `machine-principals.ts` | Admin machine-principal list, issue, rotate, and revoke calls |
| `investigations.ts` | Service investigation save, scoped personal/shared list (`all`/`personal`/`shared`), detail with 404 → null, and rerun calls |
| `active-queries.ts` | Live active-query listing (`GET /query-executions/active`) and cancellation (`POST /query-executions/active/{activeId}/kill`) with bounded reason trimming and abort signal forwarding |
| `query-access-requests.ts` | Controlled query access & export exception submission, listing (`scope`/`status`/`kind`/`targetResourceId`), cancellation, admin approval (`approvedDurationMinutes`), rejection, and revocation |
| `query-executions.ts` (`listQueryExecutions`, `listOwnAIExecutions`) | Reads execution history and exact-ID personal history with any owner-visible PostgreSQL lock observation |
| `query-executions.ts` | Governed execution/history calls declaring `capabilities:["cellTruncated"]` on the three governed result POSTs, fail-closed server restore eligibility parsing, owner-only full-statement retrieval, PostgreSQL `database`/`schema` context on the three POSTs, `clientExecutionId` keys for keyed PG execution, abort signals, and `?database`/`?clientExecutionId` history filters |
| `query-schema.ts` | Cross-target search and target-local catalog calls (databases, schemas, objects, details, table definition, relationship map) carrying the PostgreSQL `schema` parameter and caller-owned abort signals |
| `query-saved-statements.ts` | Saved statement list/create/update/delete/execute with `?database` scoping and the PostgreSQL `database`/`schema`/`clientExecutionId` fields on create/execute |
| `query-workspace.ts` | Owner workspace aggregate GET/PUT with optimistic-concurrency version |
| `query-disclosure.ts` | Admin disclosure catalog and policy CRUD, with explicit PostgreSQL `schemaName` on policy identities. |
| `query-credentials.ts` | Credential metadata status/upsert/delete addressed by composite connection key — `?database=` selector for PostgreSQL connections, absent for legacy targets; request body whitelist incl. `defaultSchema` |
| `users.ts` | Administrator managed-user CRUD (`GET/POST /admin/users`, `PATCH /admin/users/{id}`, `POST /admin/users/{id}/revoke-sessions`) and self-service operator security (`POST /me/password`, `POST /me/sessions/revoke-all`) |
| `webhooks.ts` | Administrator governance webhook CRUD (incl. optional `teamId` routing scope), synchronous test ping, delivery listing/replay, and Vault rewrap (`GET/POST /admin/webhooks`, `PATCH/DELETE /admin/webhooks/{id}`, `POST /admin/webhooks/{id}/test`, `POST /admin/webhooks/rewrap`) |
| `alert-integrations.ts` | Administrator inbound alert integration CRUD and one-time secret rotation (`GET/POST /admin/alert-integrations`, `PATCH/DELETE /admin/alert-integrations/{id}`, `POST /admin/alert-integrations/{id}/rotate-secret`) |
| `incidents.ts` | Scoped Incident Command Center reads/mutations (`/incidents`, `/incidents/{id}`, lifecycle transitions, notes, postmortem, personal postmortem draft CRUD + human-only promote, shared investigation linking) and bounded Alert Silences (`/alert-silences`) |
| `oncall.ts` | Team-scoped civil-time On-Call Schedules, live responder/14-day timeline resolution, non-overlapping UTC overrides (`/oncall/schedules*`), and multi-step Escalation Policies (`/escalation-policies*`) |
| `blast-radius.ts` | Per-relation Topology Blast Radius reads (`GET /resources/{id}/blast-radius`) and read/admin health probe configurations (`/resources/{id}/probe-config`, `/resource-probe-configs`) |
| `changes.ts` | Governed Change Requests (`/changes*`, two-person approvals, emergency freeze overrides, outcomes) and scoped Governance Windows (`/governance-windows*`) |
| `runbooks.ts` | Governed Runbooks/SOPs (`/runbooks*`, versions, publish/archive, dry-run), Runbook Executions (`/runbook-executions*`), and Admin Runbook Target Registry (`/admin/runbook-targets*`, incl. Vault rewrap) |
| `sre.ts` | Company SRE Operations Dashboard metrics (`/ops/metrics/sre`), UTC daily trends (`/ops/metrics/sre/trends`), Service SLOs CRUD (`/ops/slos*`), and confirmed Auto-Discovery Runs (`/ops/discovery-runs`, incl. `cloud`) |
| `im-callbacks.ts` | Admin IM Interactive Callbacks CRUD + Vault rewrap (`/admin/im-callbacks*`) and operator IM identity bindings (`/admin/im-identities*`) |
| `ci-integrations.ts` | Admin CI/CD Webhook Integrations CRUD (one-time `chci_` secret on create) + Vault rewrap (`/admin/ci-integrations*`) |
| `v110-schema-diff.ts` | Live read-only Schema Diff (`/query/schema-diff`), pinned draft creation (`/query/schema-diff/create-change`), and Admin Tightening-Only Disclosure Discovery (`/admin/query-disclosure-policies/discover`, `/apply-suggestions`) |
| `v110-gitops-rollouts.ts` | Admin GitOps SQL Integrations CRUD/secret rotation (`/admin/gitops-sql-integrations*`), scoped Revisions inbox/adopt/reject (`/gitops-sql-revisions*`), Rollout Pipelines (`/sql-rollout-pipelines*`), and Progressive Rollout Runs & stage gates (`/sql-rollouts*`) |
| `v110-mcp.ts` | Read-only MCP Governance Capabilities introspection (`GET /mcp/capabilities`) and column disclosure explain (`GET /query/disclosure-explain`) |
| `diagnostics.ts` | Admin system diagnostics fan-out (`/readyz`, `/ops/auth-audit-metrics`, `/ops/query-evidence-metrics`, `/admin/legacy-hash-count`) and bounded audit log download (`GET /api/proxy/audit-events/export`) |

`api-client.ts` routes every fetch (browser and server/RSC) through the
same-origin BFF `/api/proxy` without client Authorization; the proxy attaches
the server-held credential from the HttpOnly Operator Session cookie. JSON
error envelopes preserve `error` as `ApiError.code` and the parsed body as
`ApiError.body`; a body that omits `error` does not invent a business code
from HTTP status. Browser 401 responses still
clear presentation state and hard-navigate to the same-origin
`/login?reason=session-expired` via `window.location.replace`, and they keep
`code` when the envelope carries it.

`query-executions.ts` and `query-saved-statements.ts` classify feature
failures only by `ApiError.code`. For PostgreSQL targets they also carry the
composite context: `database`+`schema` on execution requests and a
`clientExecutionId` idempotency key; MySQL/TiDB requests stay keyless and
schema-less. Caller-owned abort signals propagate fetch AbortError verbatim
so cancellation stays distinguishable from failures. Missing codes, non-JSON, and transport
failures become retryable `service_unavailable`. HTTP 401 stays a Controlled
Authorization Error and is not wrapped as a workbench feature error. The three
governed result POSTs (execute, saved-statement execute, related-records)
declare the fixed `capabilities:["cellTruncated"]` contract so the server can
deliver truncation matrices, and `result_contract_upgrade_required` maps to a
non-retryable controlled delivery refusal — never retried automatically.

`query-workspace.ts` transports only the server-owned worksheet aggregate;
callers provide `expectedVersion` and handle `query_workspace_conflict`
explicitly rather than merging or overwriting drafts. PUT accepts an optional
abort signal so a leaving page can cancel an in-flight persist.

`audits.ts` maps a 403 from resource audit reads to an empty timeline for
non-admin operators (the server stays authoritative); global audit list search
is forwarded as `q`; other failures surface normally.

`resources.ts` sends typed-profile edits through PATCH, strips server-derived
completeness from resource writes, exposes explicit profile deletion, and
fetches source-specific relationship rules without embedding the matrix in the
console; it also owns effective-value reads and versioned override set/clear
requests. It also exposes bulk resource mutation preview and reviewed
confirmation calls; the server owns diffing, conflicts, and review
fingerprints. It sends controlled ingestion as native multipart `file`/`format`
requests and resubmits that exact file with the server-issued fingerprint; it
validates and exposes the returned replacement preview for recoverable ingestion
409s without parsing or reconciling inventory locally.

`named-inventory-views.ts` sends saved inventory-view state unchanged for
personal and shared view CRUD; update matches the backend's body-less 204
contract and never resends immutable scope.

`machine-principals.ts` lists only backend-safe credential lifecycle metadata;
plaintext remains confined to create and rotate responses.

`topology.ts` serializes an environment root only when it is a positive safe
integer, so malformed client values cannot reach the backend query; it accepts
an abort signal so superseded topology reads cannot win a later UI state.

## Interfaces

- Named-view list/create/update/delete functions expose the backend wire contract.

## Dependencies

- Upstream: typed request/response contracts in `types/`
- Downstream: same-origin Console BFF through `api-client.ts`
