# scripts/e2e

`m12-team-investigation.mjs` pairs with backend `TestM12TeamInvestigationBrowser` to verify multi-dependency Git catalog display, `deployments:write` machine receipt ingestion, M10→M11 deep linking, dual-signal (p95 latency + 5xx error rate) charts, top-level sidebar navigation, shared investigation handoff with owner-only redaction, teammate rerun without inheriting private executions, and 404 isolation on personal runs.

`personal-query-onboarding.mjs` pairs with `TestPersonalQueryOnboardingHTTP`. It registers fresh MySQL and PostgreSQL connections and opens disclosure setup from a successful test. It manages three policies through Chromium and exchanges bounded checkpoints with Go, which runs real stdio MCP before, during and after policy withdrawal.

`personal-query-review.mjs` pairs with backend `TestPersonalQueryReviewHTTP`. It follows the truthful MCP execution link as Alice, imports its SQL, edits the region and explicitly runs once. A separate Bob session receives an empty result for Alice’s ID.

`first-query-onboarding.mjs` runs against disposable engines from the backend's `TestFirstQueryOnboardingHTTP`. It starts with two registered targets without saved credentials. An administrator saves a wrong reference, sees a classified failure, repairs it and retests. A separate editor runs each first read in `/query` and receives a controlled refusal for administrator probes.

`cross-engine-order-triage.mjs` uses the disposable `TestCrossEngineOrderTriageHTTP` backend fixture. An editor uses the SQL catalog, executes a PostgreSQL order lookup, discovers a Redis key and opens its GET draft, then finds the approved MongoDB failure field on a second snapshot page. The backend checks attributed audits and a second editor's refusal boundaries.

`mongo-worksheet.mjs` verifies the real MongoDB worksheet. The `snapshot-pages` feature case enables snapshot paging, reads a bounded second page, and checks that the result contains the approved scalar nested field.

`redis-worksheet.mjs` runs in the existing `/query` worksheet against the companion backend's `TestRedisWorksheetHTTP` with `CONTROLHUB_REDIS_BROWSER_CHECKOUT`. Chromium types a native GET, edits and runs again, verifies execution history, and checks that denied keys, writes, revoked policy and failed audit clear the grid. When the backend passes the `type-ttl` feature argument the script additionally exercises `TYPE`/`TTL`: a metadata-only key visible in Objects, `hash`/`string`/`none` type answers, `-1`/`-2` and bounded positive TTL text rendered in the grid, an unapproved metadata refusal, TTL throttling and fixed history labels. The `key-search` argument exercises a refused prefix and approved key discovery, then verifies selecting a match creates a draft with zero Executes and an explicit Run reads the value.

`clickhouse-preview.mjs` is launched by the companion backend's `TestClickHousePreviewHTTP` when `CONTROLHUB_CH_BROWSER_CHECKOUT` points to this checkout. It opens a real Chromium session directly against the Go test server's embedded Console BFF and static SPA (`dist/`). The completion flow waits for the authorized Objects catalog to render before typing. The script checks ClickHouse personal template save/reload, two date ranges, missing and invalid parameters, paging and policy revocation, ClickHouse Explain pruning and removal of an earlier plan after refusal, selecting `events` and `request_id` from real CodeMirror suggestions before Run, developer-authored SQL in the shared editor (edit, rerun, half-open date ranges, grouped counts, 5/5/2 page navigation with live policy revocation, exact current-page CSV downloads and refusal on masked projections, nested policy refusals and history), disclosure, column reselection, exact UInt64 display and UTC daily counts. Selected ClickHouse batches prove three ordered governed result tabs, unchanged approval generation per POST, no execution key or in-batch paging, and a real refusal on statement two with no third POST.

Disposable SQL E2E fixture scripts.

| Script | Purpose |
|--------|---------|
| `pg-fixture-lib.sh` | Shared primitives used by the lifecycle scripts |
| `pg-fixture-up.sh` | Brings up the disposable PG fixture: builds the e2e server from the exact pinned backend SHA/tree (requires a clean exact SHA/tree plus a VCS-stamped binary — `vcs.revision` equal to the pin and `vcs.modified` not true; use a real clone when linked-worktree builds lack the stamp), then launches the listener with `CONTROLHUB_E2E_FIXTURE_MODE=1` and `CONTROLHUB_PG_HTTP_ENTRIES=on` so the governed PostgreSQL HTTP entries (execution, read model, Explain) are exposed for this run only — production defaults stay off |
| `pg-fixture-down.sh` | Tears down the fixture run |
| `pg-fixture-evidence.sh` | Collects run evidence |
| `tidb-fixture.sh` | `up` seeds TiDB 8.5.0 and disclosure metadata for the same test-only listener (disposable loopback metadata DSN required); `down` removes only the run's recorded, label-verified engine and monitor containers and credential handoff. |
