# app/(console)

Authenticated console route group.

`layout.tsx` wraps pages in `EnvironmentProvider` + `AppShell` so the public login route never probes `/environments`.

The retained `/cmdb` route renders a migration notice with a link to `/resources`.

The resource detail segment has a localized `not-found.tsx` boundary for
missing or archived resources; it links back to `/resources` while the root
`app/not-found.tsx` boundary handles unmatched routes outside the segment.

Resources and databases pages fail closed to an empty result when their
environment slug is unknown; they do not issue an unscoped inventory request.
Audits use the same canonical `environment` slug and fail closed to an empty
table, resolving known slugs to the backend's numeric `environmentId` filter.
When the audit URL omits environment scope, the server uses the environment
preference cookie shown by the topbar. The explicit `environment=all` sentinel
overrides persisted scope and requests the unfiltered result.
Database URL search and pagination are server-owned, so deep links and
navigation request the current scoped result rather than filtering a capped
client-side slice.
The overview reads the selected environment preference from its cookie during
server rendering, while an explicit URL scope takes precedence. In particular,
`environment=all` clears stale scope before it loads the complete list and
derives attention data for client metrics.

Query Workbench and query disclosure policies use the same URL environment
scope, including their target lookups and searches.
An explicit invalid or unavailable Query Workbench `targetId` fails closed to
the unavailable-target state while retaining the navigator; omitting it keeps
the default target selection.

Topology resolves an explicit `environment` slug to the numeric backend scope;
unknown or invalid explicit values stay empty rather than using a persisted
scope. When the parameter is absent, the workspace retains the current
EnvironmentProvider environment. Root and topology controls remain client URL
state, so omitting or rejecting a root loads the scoped candidate graph.

`settings/README.md` documents the Settings overview and direct administrator
routes (including `/settings/alert-integrations` for inbound alert channels).

`/incidents` and `/incidents/:id` host the Incident Command Center (KPI strip,
scoped filters, manual creation, alert silences, lifecycle transitions,
correlated CI + Blast Radius drawer, 24h deployment receipts, linked alerts,
shared investigation linking, timeline notes, and postmortem editing).

`/oncall` hosts civil-time On-Call Schedules (current responder, 14-day IANA
timezone timeline preview, shift overrides) and multi-step Escalation Policies.

`/changes` hosts the Change Center (Change Requests with two-person approvals
and Admin Emergency Freeze Overrides, Change Calendar via `ChangeCalendarGrid`,
and Change Freeze / Maintenance Windows).

`/runbooks` hosts the Governed Runbook / SOP Catalog (`SafeMarkdownSop`,
`RunbookParamForm` dry-run previews with Blast Radius & freeze banners),
Executions (`RBX-...` pinned history/actions), and the admin-only Target
Registry (Zero Raw SSH, Vault secret rewrap).

`/sre-dashboard` hosts the Company SRE Operations Dashboard (`7d`/`30d`/`90d`
MTTA/MTTR, Change Failure Rate, Runbook Success Rate, CI Completeness, SVG
trend charts, Scoped View badge, and Auto-Discovery Runs).
