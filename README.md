# ControlHub Frontend (`v1.25.0`)

**English** | [简体中文](README.zh-CN.md)

Operator Console SPA for **ControlHub** — a unified, zero-trust Database Operations & SRE Governance platform. Built with **Vite 8**, **React 19**, **React Router v7**, **TanStack Query v5**, TypeScript, Tailwind CSS v4, shadcn/ui (`@base-ui/react`), CodeMirror 6, `@xyflow/react`, and `use-intl` (`en` / `zh-CN`), verified with Vitest and Playwright.

In production, `dist/` is embedded directly into the pure-Go ControlHub single binary (`cmd/server`) via `go:embed` (`-tags console_embed`) and served behind its in-process same-origin Console BFF (`internal/consolebff`):

- **Zero Node.js runtime in production**
- **Strict `<= 7` initial entry JS files** in `dist/index.html` (`React.lazy()` + `Suspense` for heavy editors, topology graphs, result charts, and in-workbench dialogs)
- **Zero third-party chart libraries** — pure SVG charts with full keyboard navigation and `sr-only` data tables

---

## Closed-Loop Architecture

```mermaid
flowchart LR
    UI["Console SPA (Vite 8 + React 19)"] --> BFF["Go Same-Origin BFF (HttpOnly AES-GCM Session)"]
    BFF --> API["ControlHub Control Plane (Go)"]
    API --> WB["6-Engine Read-Only Workbench (MySQL/TiDB/PG/CH/Redis/Mongo)"]
    API --> EXP["Governed Exports (.csv / .ndjson / .xlsx + Vault ZIP)"]
    API --> CHG["DDL/DML Pre-flight + Multi-Stage Approval + Runner"]
    API --> OBS["CMDB + Topology + Diagnostics + Incidents + SLO"]
    AI["BYOA Copilot & MCP Bridge"] --> API
```

---

## Highlights (`v1.25.0`)

- **Dual-Workspace Navigation (`Database` / `SRE & Ops`)**: Instant in-place workspace switching with cross-workspace pending approval badges, collapsible Ops Tools, and full `Cmd/Ctrl+K` command palette.
- **6-Engine Zero-Trust Query Workbench (`/query`)**:
  - **Pure-SVG Result Visualization (`Table | Transposed | Chart`)**: Lazy-loaded Bar, Line, Area, and Pie charts with theme-aware tokens, keyboard & hover readout, aggregation (`raw` / `sum` / `avg` / `count`), Top-N bucketing (`Other` tail on Pie), canonical string-number parsing for PostgreSQL & ClickHouse `UInt64`, strict NULL gap preservation, and governance enforcement that excludes masked/blocked columns and truncated cells.
  - **In-Workbench Governed Data Exports (`.xlsx` / CSV / NDJSON)**: Submit approval-gated export tickets directly inside the workbench without leaving active tabs, SQL, or results — now supporting zero-dependency streaming Excel `.xlsx` archives with frozen headers, AutoFilter, formula neutralization, and precision-safe 64-bit IDs.
  - **Deep Non-Relational & Analytical Object Explorers**:
    - **Redis**: Flat & Prefix-Tree browsing (`:` / `_` / `-` delimiters), virtual approved scope roots, pipelined `TYPE` + humanized `TTL` badges, cursor pagination, and type-aware read-only command drafting.
    - **MongoDB**: Governed collection & index explorer showing estimated stats, `unique` / `TTL` / `compound` / `partial` index badges, zero-leak hidden-index counting, and one-click indexed `find(...)` prefill.
    - **ClickHouse**: Live `system.tables` / `system.columns` schema explorer with engine, `ORDER BY` / `PARTITION BY` / `PRIMARY KEY` chips, column disclosure markers, and on-demand **Active Partitions** inspection (`system.parts`) with compression ratios.
- **SQL Governance, Schema Diff & Change Execution (`/databases/schema-diff`, `/changes`, `/databases`)**: Structured pre-flight SQL audit rules, blast-radius analysis, multi-stage approval workflows, governed DDL/DML runner execution, and live database diagnostics (health, workload, slow queries, maintenance).
- **BYOA Copilot & MCP Integration**: Built-in Bring-Your-Own-Agent drawer (local `controlhub-agent-bridge` or custom API key), footer-aware floating mascot trigger that avoids overlapping pagination bars, interactive guided walkthroughs, and scoped personal MCP tokens.

---

## Platform Comparison

| Dimension | ControlHub (`v1.25.0`) | Bytebase | Archery | Yearning |
|---|---|---|---|---|
| **Architecture & Deployment** | Single pure-Go binary with embedded Vite 8 SPA (`go:embed`, zero Node in prod) | Go binary + embedded Vue SPA (Community / Enterprise tiers) | Python / Django + Celery + Redis | Go + Vue (MySQL-focused) |
| **Read-Only Workbench & Engines** | 6 engines: MySQL, TiDB, PostgreSQL, ClickHouse, Redis, MongoDB + SVG charts + governed `.xlsx`/CSV/NDJSON export | Broad SQL + some NoSQL (advanced masking/approvals gated in paid plans) | Broad SQL/NoSQL via inception/plugins | Primarily MySQL / MariaDB SQL audit & query |
| **Deep Non-Relational Browsers** | Governed Redis Prefix Tree (`TYPE`/`TTL`), Mongo Index Explorer, ClickHouse Partitions (`system.parts`) | Focused primarily on relational schema workflows | Basic instance/query execution | Relational only |
| **Ops & Incident Closed-Loop** | Built-in CMDB, Topology, DB Diagnostics, Slow Queries, Incidents, On-Call, Runbooks, SLOs | Database change lifecycle focused (no SRE incident/CMDB plane) | DBA ticket & query focused | SQL audit & query ticket focused |
| **DDL/DML Governance** | SQL pre-flight audit rules, Schema Diff, multi-stage approvals, step-up TOTP, isolated runners | Strong GitOps, schema migration & SQL review rules | Inception/goInception SQL audit & workflow | Built-in SQL review & workflow |
| **AI / MCP Integration** | Native BYOA Copilot Drawer + local Agent Bridge + scoped MCP tools | AI SQL assistant in commercial editions | Community / external plugins | Limited |
| **Honest Trade-Offs** | Newer ecosystem; focused on self-hosted unified DBA+SRE teams rather than IDE/GitHub PR-only SQL linters | Larger mature SQL-review rule catalog; several governance features require Enterprise license | Mature DBA community in China; heavier Python/Celery stack and older UI ergonomics | Lightweight for pure MySQL shops; narrower multi-engine & SRE scope |

---

## Screenshots

Live `v1.25.0` Console captures (`1440×900`):

| Dual Workspaces & Database Fleet | Query Workbench Pure-SVG Chart |
|---|---|
| ![Dual Workspaces & Database Fleet](docs/screenshots/workspace-studio.png) | ![Query Workbench Pure-SVG Chart](docs/screenshots/workbench-chart-xlsx.png) |
| Dedicated `Database` and `SRE & Ops` workspace switcher with health posture across all 6 engines. | Inline zero-dependency SVG Bar/Line/Area/Pie chart with governed column filtering and footer-aware floating AI trigger. |

| In-Workbench Governed `.xlsx` Export | Cross-Target Schema Diff |
|---|---|
| ![In-Workbench Governed XLSX Export](docs/screenshots/workbench-export-xlsx.png) | ![Cross-Target Schema Diff](docs/screenshots/schema-diff.png) |
| Submit Excel (`.xlsx`), CSV, or NDJSON governed export tickets directly in `/query` without losing worksheet SQL or results. | Live MySQL/TiDB/PostgreSQL schema drift comparison with side-by-side DDL preview and SHA-256 fingerprint. |

| SQL Change 3-Second Pre-Flight | Database Health Profile & Capacity |
|---|---|
| ![SQL Change 3-Second Pre-Flight](docs/screenshots/change-preflight.png) | ![Database Health Profile](docs/screenshots/db-diagnostics-health.png) |
| Concurrent 6-check pre-flight and immutable read-only impact precheck embedded in the change review flow. | 5-dimension health breakdown, check availability matrix, linear capacity forecast, and 24h workload profile. |

---

## Architecture & Module Map

React Router v7 (`src/App.tsx`) and TanStack Query v5 render authenticated console views inside a Vite 8 static SPA hosted by the Go server (`cmd/server`).

| Module | Responsibility | Doc |
|---|---|---|
| `src/` | Vite SPA entry (`src/main.tsx`) and lazy React Router route table (`src/App.tsx`) | — |
| `app/` | Console page components, layouts, and not-found boundaries | [README](app/README.md) |
| `components/query/` | 6-engine Query Workbench, pure-SVG result charts, in-workbench exports, Redis/Mongo/ClickHouse explorers | [README](components/query/README.md) |
| `components/resources/` | Inventory UI and saved-view controls | [README](components/resources/README.md) |
| `components/settings/` | Settings, RBAC, credentials vault, webhooks, onboarding wizard | [README](components/settings/README.md) |
| `lib/` | Pure helpers (`query-result-chart.ts`, column profiling, range/export serializers, URL/session state) | [README](lib/README.md) |
| `services/` | Same-origin `/api/proxy` typed API clients | [README](services/README.md) |
| `types/` | Transport contracts mirroring backend OpenAPI (`camelCase`) | [README](types/README.md) |
| `tests/` | Vitest unit, component, i18n parity, and contract suites | [README](tests/README.md) |

---

## Local Development

### Node Runtime

Requires **Node `22.22.0`** (pinned in `.tool-versions`). `predev` and `prebuild` enforce `npm run check:runtime`.

```bash
npm ci
npm run dev
```

Vite serves the SPA on `http://127.0.0.1:3100` and proxies `/api` and `/agent-bridge` to `CONTROLHUB_DEV_BACKEND_ORIGIN` (default `http://127.0.0.1:8080`). For production-like testing, run `npm run build` and point Go `cmd/server` at `CONTROLHUB_CONSOLE_DIR=$PWD/dist`.

### Verification Commands

```bash
npx tsc --noEmit
npm run lint
npm test
npm run build
```

Playwright E2E tests run with a single worker (`npm run test:e2e`) against a seeded backend fixture because operator workspace persistence is account-scoped.

---

## Console BFF Security Boundary

Interactive login (`/login`) exchanges credentials or completes OIDC/SSO via the Go-hosted same-origin BFF (`/api/operator-session`), sealing the backend bearer credential inside an `HttpOnly`, `SameSite=Strict`, AES-256-GCM cookie (`controlhub.operator-session`). Browser control-plane API requests flow through `/api/proxy/*`, which attaches server-held credentials in-process and rejects client-supplied `Authorization` headers and cross-origin mutations (the optional local Agent Bridge communicates directly with loopback `http://127.0.0.1:4318`).
