# components/sre

Company-level SRE Operations Dashboard UI mounted at `/sre-dashboard` for ControlHub v1.3.0+.

## Modules

- `sre-dashboard-page.tsx` — rolling `7d`/`30d`/`90d` SRE reliability and delivery dashboard with team/environment/tier filters, explicit `Scoped View` badge when `scopeRestricted === true`, 8 `SreMetricCard` KPIs rendering `"—"` cleanly on `null` denominators, and `SreTrendChart` visualizations for Incidents Opened/Resolved, Daily Median MTTR, and Changes/Deployments/Runbooks.
- `discovery-runs-panel.tsx` — filterable, paginated Auto-Discovery Runs table (`GET /ops/discovery-runs`) showing collector principal, environment, scan result (`complete`/`incomplete`/`failed`), inventory counts, status, and completion timestamp.
