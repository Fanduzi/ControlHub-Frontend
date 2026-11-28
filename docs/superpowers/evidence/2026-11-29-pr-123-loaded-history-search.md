# Search loaded query history: PR 123

[Frontend PR 123](https://github.com/Fanduzi/ControlHub-Frontend/pull/123) delivers [#184](https://github.com/Fanduzi/ControlHub-Backend/issues/184), the loaded-history keyword slice of roadmap item 14. The browser matches only visible statement previews and displayed error codes. It ignores the withheld marker, raw error details, and hidden SQL. The keyword is not persisted or sent to the server, resets across worksheet, target and connection scope, and applies to explicitly loaded cursor pages. Existing status/date filters, history details and authorized restoration are unchanged.

| Ref | Verified SHA |
| --- | --- |
| Frontend base and pre-push `origin/main` | `7a10dea23f9591d7d65f89fd95489a57d8f4eefa` |
| Product and isolated fast-forward result | `c4575bdd9deae83f7d0d02ececd97d2926b24105` |
| Product tree | `1629c8ff00085b09b518de7493aaf26c8e69941d` |
| PR CI merge checkout, same tree | `bb601a5fe0e55f36ad0b105a303efcedd62e00fe` |
| Unchanged backend `origin/main` and fixture pin | `14e19603b7086f7164738cca4c6290894b0cdc21` |
| Pinned backend tree | `b0c92f5c29ab08a56b80e4846c3eec7e9fe6b3a5` |

The isolated checkout advanced from the base by `git merge --ff-only`. The normal push range starts at the base and ends at the evidence-only commit carrying this file (`git push origin HEAD:refs/heads/main`).

## Verification

- Independent Pi security/spec/standards review `47f753c2-6468-40b6-bd47-020c1e5f92a3`: **OK**, unresolved P1/P2 **0**. Component tests cover case-insensitive visible-field matching, withheld/raw detail exclusion, zero history fetches on keyword changes, manual cursor loading and clear focus, same-target worksheet changes and PostgreSQL connection scoping.
- Node 22.22.0: `npm ci` and `VITEST_MAX_WORKERS=2 CONTROLHUB_BACKEND_DIR=/private/tmp/controlhub-history-filter.ahzjDL/backend npm run release:local` passed from the isolated fast-forward checkout: 144 files / 2,283 tests, types, contracts, governance, lint (one existing warning), and build. `git diff --check` passed.
- `npm run test:e2e -- e2e/query-workbench.spec.ts -g 'filters loaded history locally'` passed **1, failed 0, skipped 0** in the isolated checkout. A real MySQL workbench created two governed executions, matched one loaded preview, showed the no-match state, restored both on clear, made no history requests on input or clear, and reset the keyword across worksheets. Next `:3100` and proxy `:8081` served `/private/tmp/controlhub-history-filter.ahzjDL/main` at the product SHA; `sql-import-ahzjDL-f7adb875` was a disposable fixture at loopback `:53365` from the pinned clean backend. Owned fixture containers and handoff files were removed.
- [PR CI 46197248501](https://github.com/Fanduzi/ControlHub-Frontend/actions/runs/46197248501): `release-local` (141141129084) passed 2,283 tests and build; `release-e2e` (141141129255) passed cross-engine gates and `npm run release:e2e`: **247 Chromium passed, 0 failed, 0 skipped**. Frontend checkout was the verified PR merge SHA; backend checkout was pinned. [Sanitized artifact](https://github.com/Fanduzi/ControlHub-Frontend/actions/runs/46197248501/artifacts/15284488811).

## Preservation

Frontend primary worktree `1adb2552a8514946fb6b4f691411dab9b79efadd` stayed clean. Backend primary worktree `0a1afa0b4bda194719d61388fa522c4a1f38cd96` retained all 23 starting porcelain entries; exact snapshot SHA-256 `e0b5cbde2b3fe00e3030aebf8837efb67554dd4802c047421eb9a89d80f39bf1`. No backend push, API change or production deployment. Existing listeners `:8080` PID 69999 and `:18082` PID 10243 were preserved. The full mixed-engine browser suite ran in CI, not against protected local listeners. Isolated checkouts and candidate branch were retained.
