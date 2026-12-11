# components/ops

Reusable company-ops UI primitives for ControlHub v1.3.0+ operational views
(SRE metrics dashboards, change calendar & freeze schedules, read-only SOP
documentation, and typed runbook execution forms).

## Modules

- `sre-formatters.ts` — pure formatting helpers for MTTA/MTTR durations (`ms`/`s`/`m`/`h`/`d`), percentages (Change Failure Rate, CI Completeness), and compact counts.
- `sre-trend-chart.tsx` — zero-dependency responsive SVG trend chart (`line`, `area`, `stacked-bar`) with multi-series legend toggling, pointer + keyboard focus tooltips, empty states, `role="img"` + `aria-label`, and an `sr-only` data table fallback.
- `sre-metric-card.tsx` — compact KPI metric card with formatted value, delta badge, secondary caption, semantic tone (`neutral` / `healthy` / `warning` / `critical`), and optional inline SVG sparkline.
- `change-calendar-helpers.ts` & `change-calendar-grid.tsx` — pure React/CSS change & freeze timeline grid across selectable `7d` / `14d` / `30d` windows, UTC/local timezone switching, distinct badges for `change_freeze` (red/blocking), `maintenance_window` (amber/suppressing), and `change_request` (blue/indigo by status), and item selection callbacks.
- `safe-markdown-parser.ts` & `safe-markdown-sop.tsx` — pure TypeScript Markdown AST parser and React renderer for read-only SOP documents with copyable fenced code blocks.
- `runbook-param-form.tsx` — declarative parameter form renderer (`string`, `integer`, `boolean`, `enum`) with `buildDefaultRunbookParams`, structured `validateRunbookParams` validation, and read-only preview mode.

## Security & Bundle Boundaries

- **Zero XSS (`SafeMarkdownSop`)**: Never uses `dangerouslySetInnerHTML` and never parses raw HTML tags. Raw HTML payloads (`<script>`, `<img onerror=...>`, etc.) render strictly as escaped plain text. Link URLs pass through `sanitizeSopUrl`, which allows `http://` and `https://` schemes only and downgrades `javascript:`, `data:`, `vbscript:`, and other schemes to non-clickable text spans.
- **Zero Heavy Dependencies**: Built strictly with React, Tailwind CSS, inline SVG, and existing `lucide-react` / `use-intl` primitives — adds zero npm dependencies and preserves the initial JS preload budget (`INITIAL_JS_COUNT = 7`).
- **Bilingual Parity**: All user-facing strings live under the `ops.*` namespace in `messages/en.json` and `messages/zh-CN.json` with 100% key and ICU placeholder parity.
