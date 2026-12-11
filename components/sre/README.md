# components/sre

Company-level SRE Operations Dashboard UI mounted at `/sre-dashboard` for ControlHub v1.3.0+.

## Modules

- `sre-dashboard-page.tsx` — rolling `7d`/`30d`/`90d` SRE reliability and delivery dashboard with team/environment/tier filters, explicit `Scoped View` badge when `scopeRestricted === true`, 8 `SreMetricCard` KPIs rendering `"—"` cleanly on `null` denominators, `SreTrendChart` visualizations, Service SLOs & Error Budgets panel, and Auto-Discovery Runs.
- `service-slos-panel.tsx` & `service-slo-form-dialog.tsx` — live Service SLOs & Error Budgets CRUD (`/ops/slos`) rendering `SloBudgetGauge` & `SloBurnRateStrip` cards with honest zero-denominator `no_data` handling and viewer read-only gating.
- `discovery-runs-panel.tsx` — filterable, paginated Auto-Discovery Runs table (`GET /ops/discovery-runs`) supporting `k8s`/`host`/`cloud`/`collector`/`manual` filters and `CloudProviderBadge` source/vendor badges.
