# components/ops

Reusable company-ops UI primitives for ControlHub v1.3.0+ operational views
(SRE metrics dashboards, service SLOs & error budgets, change calendar & freeze
schedules, read-only SOP documentation, typed runbook execution forms, BYOA SRE
incident handoff & personal postmortem draft comparison, and IM/CI/Cloud
provider badges).

## Modules

- `sre-formatters.ts` — pure formatting helpers for MTTA/MTTR durations (`ms`/`s`/`m`/`h`/`d`), percentages (Change Failure Rate, CI Completeness), and compact counts.
- `sre-trend-chart.tsx` — zero-dependency responsive SVG trend chart (`line`, `area`, `stacked-bar`) with multi-series legend toggling, pointer + keyboard focus tooltips, empty states, `role="img"` + `aria-label`, and an `sr-only` data table fallback.
- `sre-metric-card.tsx` — compact KPI metric card with formatted value, delta badge, secondary caption, semantic tone (`neutral` / `healthy` / `warning` / `critical`), and optional inline SVG sparkline.
- `slo-budget-gauge.tsx` — pure-SVG semicircular SLO & Error Budget gauge (`SloBudgetGauge`) and compact `1h`/`6h` burn-rate badge strip (`SloBurnRateStrip`). Enforces the zero-fake contract: `null` / non-finite SLI or budget remaining renders an explicit neutral `"No data"` / `"暂无数据"` state and never fabricates `0%` or `100%`.
- `incident-agent-handoff-card.tsx` — restrained BYOA SRE handoff card (`IncidentAgentHandoffCard`) emitting a Zero-Trust sanitized `controlhub.agent-context/v1` JSON envelope + recommended `controlhub-mcp` read-only prompt snippet, Zero-Trust guardrail badge, accessible clipboard copy states, and optional `onOpenBridgeDrawer` hook.
- `postmortem-draft-compare-banner.tsx` — collapsible side-by-side comparison banner (`PostmortemDraftCompareBanner`) comparing a private personal/BYOA postmortem draft (`summary`, `rootCause`, `actionItems`, `updatedAt`, optional `viaMachinePrincipal` badge) against the shared Incident Postmortem with pure React text rendering and human-only Promote / Discard controls using `StablePendingLabel`.
- `integration-provider-badges.tsx` — consistent, accessible provider badges for enterprise IM channels (`ImProviderBadge`: `slack`, `feishu`, `wecom`, `dingtalk`), CI/CD pipelines (`CiProviderBadge`: `github_actions`, `gitlab_ci`, `argocd`, `generic`), and Auto-Discovery / Cloud sources (`CloudProviderBadge`: `k8s`, `host`, `cloud` with `aws`/`aliyun`/`tencent`, `collector`, `manual`).
- `change-calendar-helpers.ts` & `change-calendar-grid.tsx` — pure React/CSS change & freeze timeline grid across selectable `7d` / `14d` / `30d` windows, UTC/local timezone switching, distinct badges for `change_freeze` (red/blocking), `maintenance_window` (amber/suppressing), and `change_request` (blue/indigo by status), and item selection callbacks.
- `safe-markdown-parser.ts` & `safe-markdown-sop.tsx` — pure TypeScript Markdown AST parser and React renderer for read-only SOP documents with copyable fenced code blocks.
- `runbook-param-form.tsx` — declarative parameter form renderer (`string`, `integer`, `boolean`, `enum`) with `buildDefaultRunbookParams`, structured `validateRunbookParams` validation, and read-only preview mode.

## Security & Bundle Boundaries

- **Zero XSS (`SafeMarkdownSop`, `PostmortemDraftCompareBanner`, `IncidentAgentHandoffCard`)**: Never uses `dangerouslySetInnerHTML` and never parses raw HTML tags. Raw HTML payloads (`<script>`, `<img onerror=...>`, etc.) render strictly as escaped plain text. Link URLs in SOP Markdown pass through `sanitizeSopUrl`, which allows `http://` and `https://` schemes only and downgrades `javascript:`, `data:`, `vbscript:`, and other schemes to non-clickable text spans. `buildIncidentAgentContextEnvelope` strips secret-like tokens/DSNs via `containsSecretLikePattern`.
- **Zero Heavy Dependencies**: Built strictly with React, Tailwind CSS, inline SVG, and existing `lucide-react` / `use-intl` primitives — adds zero npm dependencies and preserves the initial JS preload budget (`INITIAL_JS_COUNT <= 7`).
- **Bilingual Parity**: All user-facing strings live under the `ops.*` namespace in `messages/en.json` and `messages/zh-CN.json` with 100% key and ICU placeholder parity.
