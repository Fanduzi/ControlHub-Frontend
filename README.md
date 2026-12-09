# ControlHub Frontend (`v0.8.0`)

Static operator console SPA for **ControlHub** — built with **Vite 8**, **React 19**, **React Router v7**, **TanStack Query v5**, TypeScript, Tailwind CSS v4, shadcn/ui (`@base-ui/react`), CodeMirror 6, `@xyflow/react`, `use-intl` (zh-CN / en), Vitest, and Playwright.

In production, `dist/` is embedded directly into the pure-Go ControlHub single binary (`cmd/server`) via `go:embed` (`-tags console_embed`) and served behind its in-process same-origin Console BFF (`internal/consolebff`) — **zero Node.js runtime in production**, strict **7-file initial JS preload graph** (`6 modulepreload + 1 entry module`), zero chunk-size warnings, and lazy route-level code splitting for heavy editors and topology canvases.

## Highlights (`v0.8.0`)

- **6-Engine Zero-Trust Query Workbench (`/query`)**: Governed read-only execution across **MySQL, TiDB, PostgreSQL, ClickHouse, Redis, and MongoDB** — server-enforced read-only guards, native Explain plans, governed result paging, typed parameterized saved statements, PostgreSQL composite connection/schema context, active-query kill controls, and non-intrusive engine quick snippets (`LRANGE`/`HGETALL`/`SMEMBERS`/`ZRANGE`/`SLOWLOG GET`, ClickHouse `IN`/`IS NOT NULL` & aggregate templates, bounded MongoDB `aggregate(...)` pipelines).
- **Managed Credential Vault (`/settings/query-credentials`)**: Write-only AES-256-GCM encrypted target credential secret storage and live rotation without server restarts, per-target secret-source badges (`Managed Vault` / `Environment` / `Unconfigured`), immediate pool eviction, and fallback-aware deletion — while keeping `/query-targets/{id}/credential` strictly metadata-only.
- **Role-Based Access Control (`admin` / `editor` / `viewer`)**: Full team member lifecycle on `/settings/users`, OIDC/SSO + local authentication, self-service password & session revocation, and role-aware read-only UI guards across personal AI tokens, named inventory views, saved investigations, and saved statements backed by authoritative server `403 forbidden` enforcement.
- **Governance Webhooks with Multi-Channel Adapters & Replay (`/settings/webhooks`)**: SSRF-protected, HMAC-SHA256 signed outbound webhooks with **ControlHub JSON**, **Slack**, **Feishu**, and **DingTalk** payload formats, `credential.rotated` subscriptions, expandable per-webhook **Delivery History**, sanitized JSON payload inspection, and one-click **Delivery Replay**.
- **Unified Inventory, Topology & Investigations (`/overview`, `/resources`, `/databases`, `/topology`, `/investigations`, `/audits`)**: Dense table-first CMDB inventory with saved views, CSV/JSON inventory ingestion preview, interactive dependency graph, deployment & service investigations with immutable captures and re-runs, governed CSV/JSON audit export, and admin System Diagnostics.
- **BYOA Copilot Drawer**: Built-in Bring-Your-Own-Agent drawer paired over loopback with `controlhub-agent-bridge` for local coding/ops agents, plus personal scoped MCP token management (`/settings/machine-principals`).

## Screenshots

| Governed query workbench | Environment topology |
|---|---|
| ![Governed PostgreSQL Explain plan](docs/screenshots/query-explain.png) | ![Environment dependency graph](docs/screenshots/topology.png) |
| Read-only PostgreSQL worksheet with a native-style Explain plan — bounded planner vocabulary and cost estimates; relation names and predicates never leave the backend. | Dependency graph with engine-labeled nodes across entry, replica, and host layers. |
| **Unified resource inventory** | **Operations overview** |
| ![Unified resource list](docs/screenshots/resources.png) | ![Operations overview](docs/screenshots/overview.png) |
| Dense list with health, completeness, and owner context across environments. | Posture counters and watch queue per environment. |

## Routes

- `/login` — local credentials and optional OIDC/SSO sign-in
- `/overview` — attention queue, posture metrics, environment lanes, recent audits
- `/resources` & `/resources/[id]` — unified CMDB inventory, saved views, ingestion, detail sheets, and service/deployment investigations
- `/cmdb` — retained bookmark notice linking to `/resources`
- `/databases` — database clusters and instances workbench
- `/query` — 6-engine zero-trust query workbench
- `/topology` — interactive environment dependency graph
- `/investigations` & `/investigations/[id]` — saved personal and team-shared investigation captures
- `/audits` — audit event timeline with governed CSV/JSON export
- `/settings` — appearance, account security, system diagnostics, environments, owners, roles, and dictionaries
- `/settings/users` — admin team member management (`admin` / `editor` / `viewer`)
- `/settings/query-credentials` — query credential metadata operations & AES-256-GCM managed vault secrets
- `/settings/query-disclosure-policies` — schema disclosure policy management
- `/settings/query-approvals` — time-bounded query access and export exception approvals
- `/settings/webhooks` — SSRF-protected governance webhooks, channel adapters, delivery history, and replay
- `/settings/machine-principals` — personal AI/MCP tokens and admin service principals

Unmatched routes use the localized root `app/not-found.tsx` boundary. Missing
or archived resource detail IDs use the console-localized boundary at
`app/(console)/resources/[id]/not-found.tsx` and link back to `/resources`.

## Console BFF (Operator Sessions)

ControlHub uses a same-origin Console BFF boundary hosted in-process inside the Go `cmd/server` binary (`internal/consolebff` in the backend repository) with zero Node.js runtime in production. Interactive login (`app/login`) posts to `/api/operator-session` (or completes `/api/operator-session/oidc/start`), which calls the backend authentication handler in-process and seals the Backend Bearer Credential into an HttpOnly Operator Session cookie (`controlhub.operator-session`, `SameSite=Strict`, eight-hour maximum age, AES-256-GCM with an active key plus a short previous-key rotation window of 15 minutes). The login and session responses return trusted operator identity and role (`admin` / `editor` / `viewer`) — never a bearer token. Browser client fetches without client Authorization use `/api/proxy/*`, which attaches the server-held credential in-process and rejects client-supplied `Authorization` headers, blocked prefixes such as `auth/*`, and unsafe cross-origin requests. The Go server's Console page gate accepts a valid unexpired Operator Session; forged, tampered, unknown-key, or expired cookies fail closed to login while preserving the protected path and query through re-authentication. UI sign-out is fail-closed: the console leaves for `/login` only after the BFF confirms the session cookie is cleared, then hard-navigates there via `window.location.replace`; a failed logout (network or non-2xx) keeps the operator in the console with a controlled error instead of presenting a logged-out UI while the session survives. A backend login rate limit (HTTP 429) is surfaced as the controlled `login_rate_limited` outcome with `Retry-After: 60`, and the login page renders the localized too-many-attempts message. There is no open `/__api` rewrite to the backend; browser API access is only via `/api/proxy`. Role presentation gates read the same-origin sealed-session response and never trust browser storage or readable role cookies.

### BFF environment (configured on Go `cmd/server`)

| Env var | Required | Meaning |
|---------|----------|---------|
| `CONTROLHUB_CONSOLE_DIR` | when serving from disk | Absolute path to built `dist/` (omit when using a `-tags console_embed` single binary) |
| `CONTROLHUB_BFF_SESSION_KEY` | yes | Active 32-byte sealing key (44 base64 chars; hex encoding rejected) |
| `CONTROLHUB_BFF_PREVIOUS_SESSION_KEY` | no | Previous key accepted during the short rotation window (base64 only) |
| `CONTROLHUB_BFF_CONSOLE_ORIGIN` | yes | The single configured Console Origin (HTTPS required in production; HTTP allowed only in nonproduction local development) |
| `CONTROLHUB_BFF_SECURE_COOKIES` | no | `true` (default) or `false`; `false` is the explicit nonproduction exception and is rejected in production |

Production startup in Go `cmd/server` fails closed when any of these are missing, malformed, or unsafe, or when a non-Secure cookie policy is requested. Key material with a short repeating pattern (periods 1–16 bytes) is rejected; this is a structural check, not an entropy proof.

## Local development

### Node runtime

The frontend requires Node `22.22.0`. The root `.tool-versions` file is the
single checked-in version source used by local asdf and frontend CI; do not add
another Node version file.

Select the locked runtime before installing dependencies:

```bash
asdf install nodejs 22.22.0
asdf local nodejs 22.22.0
node --version
npm run check:runtime
```

After switching Node versions, use a clean lockfile install to repair local
runtime-specific artifacts:

```bash
ASDF_NODEJS_VERSION=22.22.0 npm ci
```

The `predev` and `prebuild` hooks run `npm run check:runtime`. Unsupported Node
versions fail before `npm run dev` or `npm run build` reaches Vite.

```bash
npm ci
```

The console browser always uses same-origin `/api/proxy`.

### Running with the backend

Build the static SPA once (`npm run build`) and serve it directly from the Go
backend with `CONTROLHUB_CONSOLE_DIR=$PWD/dist` (or run `npm run dev` with Vite
proxying `/api` to the Go backend on `CONTROLHUB_DEV_BACKEND_ORIGIN`, default
`http://localhost:8080`).

Smoke-test these pages:
   - `/login` — sign in with backend credentials
   - `/overview` — attention queue, posture metrics, environment lanes, recent audits
   - `/resources` — resource table with effective status, freshness, observed time, observer, search/filter, and detail sheet
   - `/resources/[id]` — full detail and health-evidence page for a known resource ID
   - `/cmdb` — retained bookmark notice linking to `/resources`
   - `/databases` — database instance and cluster view
   - `/audits` — audit event table and recent timeline
   - `/settings` — environments, owners, roles, and dictionaries

### When the backend is unavailable

All console pages show a readable error state with a retry button instead of crashing with a stack trace. The login page displays a clear message when the backend cannot be reached.

The backend must be running and serving the following endpoints:

- `POST /auth/login` — authentication
- `GET /resources` — resource list
- `GET /resources/{id}` — resource detail
- `POST /resources/{id}/health-observations` — backend collector ingestion contract (admin; observation writes are not inventory-audited)
- `GET /resources/{id}/profile` — typed resource profile projection
- `GET /resources/{id}/relations` — resource relations
- `GET /resources/{id}/audit-events` — resource audit events
- `GET /audit-events` — global audit events
- `GET /environments` — environment list
- `GET /owners` — owner list
- `GET /roles` — role list
- `POST /query-targets/{id}/execute` — governed read-only execution with optional result paging for SELECT statements

All endpoints use JSON with camelCase field names. See the OpenAPI spec at `internal/openapi/openapi.yaml` in the backend repository for the full contract.

### Governed query result paging

The query workbench sends the optional `pagination` object on
`POST /query-targets/{id}/execute` for bare `SELECT` statements. It sends a
1-based `page` and a `pageSize` of 10, 25, 50, or 100. The server owns the page
window and effective row cap, and applies governance again for every page. The
browser never rewrites SQL.

The page response reports the page, page size, and adjacent-page flags. It does
not provide totals or snapshot identifiers. Each page is a fresh execution.
Result rows are not persisted, and the frontend does not assume a stable
snapshot between page requests.

`SHOW`, `DESCRIBE`, and typed `EXPLAIN` remain single-response metadata
statements. Supplying pagination does not split those responses or add page
navigation metadata.

The page-size preference is stored locally under
`controlhub.query.result-page-size`. Supported values are 10, 25, 50, and 100.
This preference contains no query data or connection details.

### Governed template execution

Loading a parameterized saved statement enters template mode: the worksheet
shows the typed parameter form and a template-mode banner, and Run and every
page use `POST /query-targets/{id}/saved-statements/{statementId}/execute`.
The request carries only typed `values` (strings/decimals as JSON strings,
integers as JSON integers, booleans as JSON booleans), an optional `maxRows`
cap, and an optional governed `pagination` object — never SQL text, parameter
declarations, actor identity, credentials, or DSNs. The server re-reads and
authorizes the latest saved statement for every execution and page.

Parameter values live only in worksheet memory: they are retained across local
and controlled execution errors, and are discarded on worksheet switch,
refresh, or sign-out. Controlled per-field errors (`missing`, `unknown`,
`invalid`, `oversized`) are localized in English and zh-CN and never echo the
supplied value. Editing or formatting the SQL exits template mode and restores
ordinary ad hoc execution through `POST /query-targets/{id}/execute`. Static
saved statements (empty parameter list) keep their existing load-and-edit
behavior.

### Schema explorer object search

Object search in the schema explorer is debounced auto-search: typing in the
search input triggers a server-side `q` search 250ms after the last keystroke.
There is no submit button. A clear icon appears while the input is non-empty
and resets the listing to the unfiltered first page.

### PostgreSQL worksheet context

PostgreSQL targets expose composite connections: the worksheet context is
`(targetId, database = connection, schema)`. A `null` schema pin means the
connection's `defaultSchema`. Persisted worksheets round-trip
`activeDatabase`/`activeSchema`; on restore the bound connection is
revalidated against the live enumeration and cleared fail-closed when it
disappears. PostgreSQL executions carry a `clientExecutionId` so aborts can
be reconciled through `GET /executions?database&clientExecutionId`, and
saved-statement list/create is scoped by `?database=`. MySQL and TiDB paths
keep their legacy keyless, schema-less behavior.

## Verification

Playwright uses one worker because the E2E fixture operators own mutable,
account-scoped workspace state. This keeps the suite's optimistic-concurrency
checks strict instead of allowing two spec files to write as the same owner.

```bash
npx vitest run
npm run build
npm run lint
```

## Architecture

React Router v7 (`src/App.tsx`) and TanStack Query v5 render authenticated
console views inside a Vite static SPA hosted by the Go server (`cmd/server`).
Components keep presentation state, services own the same-origin `/api/proxy`
JSON boundary, transport types mirror OpenAPI, and shared libraries normalize
URL and view-model state.

### Modules

| Module | Responsibility | Doc |
|--------|----------------|-----|
| src | Vite SPA entry point (`src/main.tsx`) and lazy React Router route table (`src/App.tsx`) | — |
| app | Console page components, layouts, and not-found boundaries | [README](app/README.md) |
| components/resources | Inventory UI and saved-view controls | [README](components/resources/README.md) |
| components/settings | Settings controls and administrator management entry points | [README](components/settings/README.md) |
| lib | URL parsing, view models, session, and shared helpers | [README](lib/README.md) |
| services | Backend API clients | [README](services/README.md) |
| types | Backend transport and frontend view-model contracts | [README](types/README.md) |
| tests | Unit/component/service contracts | [README](tests/README.md) |

## Contract assumptions

- Wire types in `types/*.ts` align with the OpenAPI camelCase contract
- View-model fields such as `environmentName`, `ownerName`, `actorLabel`, `targetResourceName`, and `summary` are frontend-only presentation fields derived in `lib/view-models.ts`
- Resource `profile` content is fetched from `GET /resources/{id}/profile` and normalized into frontend-friendly string values in `lib/view-models.ts`
- Database instance parent context uses explicit `clusterId`; when it is absent, one unambiguous outgoing `member_of` relation to a database cluster may supply the parent without hiding conflicting relation records
- Resource list/detail payloads expose effective `healthStatus`, `healthFreshness`, `healthObservedAt`, `healthObserver`, and nullable `manualHealthOverride`; the UI fails closed to `Never · — · —` during a rolling deployment if an older backend omits the new fields
- The backend does not provide `actorName`, `targetResourceName`, `ownerName`, or `environmentName` in its endpoints
- Supporting dictionaries (resourceType, lifecycleStatus, healthStatus values) are local static data in `services/settings.ts`
- Result paging is a server-governed request contract. The UI stores only the local page-size preference and never stores result snapshots or result rows as a paging mechanism.
