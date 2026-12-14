# Frontend transport types

TypeScript contracts for backend JSON responses and frontend requests.

`resource.ts` includes server-derived completeness, effective health status,
`fresh`/`stale`/`never` freshness, observed time, observer, and nullable manual
override transport fields. A nullable update `healthStatus` clears the manual
override.
The new read fields are optional in the browser type only so a rolling frontend
deployment fails closed against an older backend payload.

## Files

| File | Responsibility |
|------|----------------|
| `resource.ts` | Inventory resource, pagination, and structured list-filter contracts |
| `named-inventory-view.ts` | Named-view filters, sort, columns, CRUD inputs, and responses |
| `machine-principal.ts` | One-time credential issue plus safe reload lifecycle metadata |
| `active-query.ts` | In-flight query registry listing and operator/admin kill request/response contracts |
| `query-access-request.ts` | Controlled query access & export exception request lifecycle, duration options, and active grant summary contracts |
| `query-execution.ts` (`PersonalExecutionPage`) | Metadata-only AI review page. Execution IDs and continuation bounds are exact decimal strings |
| `query-execution.ts` | Governed execution/history metadata, server-owned restore eligibility, owner-only statement response contracts, the `cellTruncated` result-matrix contract shared by execute and related-records responses, the terminal-execution/orphan-claim history union, the finite Explain operation union incl. distinct `hash_join`/`merge_join`, and the PostgreSQL `database`/`schema`/`clientExecutionId` request fields |
| `query-target.ts` | Query target read model incl. composite `connections[]` rows (database, defaultSchema, engine, runtime, enabled) that drive the PostgreSQL worksheet context |
| `query-schema.ts` | Schema catalog wire contracts and bounded cross-target search results (databases, schemas, objects, details, relationship map) incl. the PostgreSQL `schema` request/response fields |
| `query-workspace.ts` | Persisted worksheet draft aggregate (incl. `activeDatabase`/`activeSchema` pins) and optimistic-concurrency request contract |
| `query-saved-statement.ts` | Saved statement records, parameter definitions, and execute contract incl. the PostgreSQL `database`/`schema` scope fields |
| `query-disclosure.ts` | Column policy scope and a bounded live catalog projection for administrator setup. |
| `query-credential.ts` | Credential metadata status/upsert contracts incl. the composite `database`/`defaultSchema` identity fields for PostgreSQL connections |
| `incident.ts` | Inbound alert integration, bounded alert silence, incident list/detail, restricted CI/investigation stubs, timeline, and postmortem contracts |
| `oncall.ts` | Civil-time on-call schedule, current responder, timeline segment, shift override, and multi-step escalation policy contracts |
| `blast-radius.ts` | Per-relation topology blast-radius response (incl. `restrictedImpactedCount`, impact kinds, edge provenance) and resource health probe config contracts |
| `change.ts` | Governance window (`change_freeze` / `maintenance_window`) and governed Change Request lifecycle contracts |
| `runbook.ts` | Admin runbook target (`webhook` / `k8s_api` / `ci_pipeline`), immutable versioned Runbook/SOP, dry-run preview, and anti-TOCTOU pinned execution contracts |
| `sre.ts` | Company SRE metrics (nullable zero-denominator rates/latencies, `scopeRestricted`), UTC daily trend points, Service SLOs & live evaluations, and confirmed Auto-Discovery Run contracts (incl. `cloud`) |
| `im-callback.ts` | IM interactive callback config and tenant-bound `UserIMIdentity` contracts |
| `ci-integration.ts` | CI/CD webhook integration and one-time `chci_` create secret contracts |
| `v110-schema-diff.ts` | Schema Diff request/drift/synthesized statement/draft creation and Tightening-Only Sensitive Column Discovery contracts |
| `v110-gitops-rollouts.ts` | GitOps SQL Integration/Revision, Progressive SQL Rollout Pipeline, and Rollout Run stage-gate contracts |
| `v110-mcp.ts` | MCP Governance Capabilities matrix and column disclosure explain contracts |

`audit.ts` defines the append-only audit event contract. Inventory events may
include server-owned field changes with a domain field name, operation, and
optional before/after values; legacy and non-inventory events omit `changes`.
Its optional browser-side `actor` projection accepts rolling backend deployments
and displays only the server-selected user or machine label. Audit list requests
include optional server-owned `q` search and numeric `environmentId` filters.

`resource.ts` defines immutable resource origin plus managed aliases and global
external system/value identifiers for create, update, and response contracts,
server-derived completeness on reads, plus the backend-owned relationship-rule
discovery response, effective-value provenance, and supported override fields
used by the console. It also defines the closed atomic bulk mutation request,
versioned targets, optional owner/environment/lifecycle field patch, explicit
label operations, and server preview contracts.

`named-inventory-view.ts` defines the saved inventory view contract. Repeated
environment and label values remain arrays, while owner identity remains a
JSON number, matching OpenAPI exactly.

`machine-principal.ts` keeps one-time issue data separate from listed
credential lifecycle metadata, which exposes only IDs and timestamps.

`query-workspace.ts` intentionally contains only worksheet id, name, target,
statement, active database, and the optional PostgreSQL `activeSchema` pin;
results, credentials, templates, paging, and active-tab state are not
transport fields.

## Interfaces

ClickHouse personal saved-query create, update and execute requests carry `clickHouseGeneration` from the worksheet.

The Explain v1 model supports ClickHouse `filter` nodes and optional `primaryKeyGranules` counts for the read step.

The optional `QueryTargetAvailableActions.clickHousePaging` controls sending page requests to a ClickHouse worksheet backend.

`QueryTarget.clickHouseGeneration` is echoed by the ordinary `QueryExecuteRequest` for ClickHouse worksheets.

`QueryTargetAvailableActions.clickHousePreview` is optional. Older backends and default-closed deployments leave it absent.

- Exported types are compile-time transport contracts; they have no runtime behavior.

## Dependencies

- Upstream: backend OpenAPI JSON schemas
- Downstream: frontend services, components, and tests
