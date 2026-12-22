# components/app-shell

Console shell chrome (sidebar, topbar, layout). The topbar reads the current
operator email/display name and role from the no-store BFF session response;
it does not use translations as identity or persist credentials.
It refreshes that identity on console route changes and clears it if the BFF
session read fails or returns unauthenticated.

The topbar uses the trusted BFF session role to hide resource-creation affordances
for non-admin users; it never trusts browser storage or readable role cookies.
The identity initials use foreground text on the tinted avatar so the
contrast stays above the WCAG threshold in the light theme.
Sign-out calls `DELETE /api/operator-session`; it is fail-closed — if the BFF logout fails
(network or non-2xx), the console stays put with a controlled error instead of
presenting a logged-out UI while the HttpOnly Operator Session cookie survives.
A successful sign-out hard-navigates to the same-origin `/login` via
`window.location.replace`, clearing the console URL from browser history.

The sidebar organizes routes via a dual-workspace switcher (`database` vs `sre`,
persisted in `use-workspace-state.ts`) anchored beneath the shared `pinned`
`Overview` item and above the shared bottom `governance` group. The command
palette renders domain-grouped page navigation across all workspaces from the
shared `consoleNavigationGroups` registry in `lib/navigation.ts` (alongside
secondary settings shortcuts, workspace, and theme commands) in its empty-query
state, matching `adminOnly` visibility rules. A nonblank query searches the unified inventory through the
resources service with `pageSize=10`, then shows the localized resource type,
environment name from the shared EnvironmentProvider and health context before opening `/resources/{id}`. Debounce,
generation checks, and failure fallback prevent stale or failed searches from
changing the active results.

The environment selector writes readable `environment` slugs for Query Workbench
and query disclosure policies while preserving their URL-owned filters.
Selecting All writes the explicit `environment=all` sentinel, so server routes
cannot accidentally reuse an older persisted environment; the topbar also
renders that sentinel as All instead of Unknown.
For `/topology`, it preserves topology controls but clears the selected root
and pagination when the environment changes, keeping the route's scope valid.

`AppShell` mounts `ByoaCopilotProvider` and `ByoaCopilotDrawer` above route
content so the in-memory BYOA loopback bridge connection and active copilot
drawer survive route transitions, and `Topbar` exposes a compact status toggle.
