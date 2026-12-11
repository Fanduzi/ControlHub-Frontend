# components/runbooks

Governed Runbook / SOP Catalog, Executions, and Admin Target Registry UI mounted at `/runbooks` for ControlHub v1.3.0+.

## Modules

- `runbooks-page.tsx` — top-level Runbooks view with `Catalog`, `Executions`, and admin-only `Target Registry` tabs plus deep-link `?runbookId=&incidentId=` and `?executionId=` support.
- `runbook-helpers.tsx` — status/action/execution/target badges, action-to-target compatibility mapping, and `toRunbookParamSchemaFields` adapting backend `RunbookParamSchema` definitions to `components/ops/runbook-param-form.tsx`.
- `runbook-param-schema-editor.tsx` — interactive parameter schema builder shared by runbook creation and new-version authoring.
- `runbook-create-dialog.tsx` — Create Runbook modal supporting all 7 governed `actionKind`s (`sop_only`, `webhook_call`, `k8s_*`, `ci_dispatch`).
- `runbook-detail-sheet.tsx` — immutable version history viewer using zero-`dangerouslySetInnerHTML` `SafeMarkdownSop`, new-version editor, publish/archive controls, and **Dry-Run & Execute Panel** using `RunbookParamForm` with Blast Radius and active change freeze warnings.
- `runbook-executions-panel.tsx` — paginated `RBX-...` execution history and detail drawer displaying anti-TOCTOU pinned `(runbookVersion, targetVersion, paramsSha256)`, two-person lifecycle actions, Admin Emergency Freeze Override, and bounded redacted output logs.
- `runbook-targets-panel.tsx` & `runbook-target-form-dialog.tsx` — admin-only registry and form modal for `webhook`, `k8s_api`, and `ci_pipeline` targets (Zero Raw SSH notice), write-only Vault-sealed secrets, monotonic versions, and 1-click **Rewrap Target Vault Secrets**.
