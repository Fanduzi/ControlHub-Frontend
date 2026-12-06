# components/byoa

Bring-Your-Own-Agent (BYOA) local Copilot drawer and control-plane triggers.

## Responsibilities

- `byoa-copilot-provider.tsx`: AppShell-scoped React provider (`useReducer` +
  actions-only context split so SSE deltas never re-render `QueryEditorShell`)
  holding the in-memory bridge session token (never persisted to browser
  storage), loopback bridge URL, capabilities, attached
  `AgentContextEnvelopeV1`, Fetch SSE streaming transcript, pending
  human-in-the-loop approvals, and optional Query Workbench draft-insertion
  callback.
- `byoa-copilot-drawer.tsx`: Right-side docked `<aside>` on desktop and modal
  `Sheet` on mobile. Owns the header status/live regions, runtime adapter and
  workspace controls, and the grounded-context-only prompt composer.
- `byoa-pairing-panel.tsx`: Fail-closed loopback URL input, masked one-time
  pairing code input, connect form, attached context preview, and collapsible
  local bridge setup snippet.
- `byoa-transcript.tsx`: Grounded context card or unattached surface guidance,
  streaming transcript messages, collapsible reasoning traces, tool call pills,
  draft-only SQL proposal cards ("Insert into worksheet" never runs SQL), and
  pending approval section.
- `byoa-approval-card.tsx`: High-contrast human-in-the-loop approval card
  surfacing command, file-change, and permission requests with explicit Approve,
  Decline, and Cancel turn controls. Never auto-approves.
- `byoa-trigger-button.tsx`: Compact `"Ask local agent"` contextual trigger
  rendered alongside `CopyAgentContextButton` across Query Workbench, Service &
  Saved Investigations, and Topology views.

## Security Invariants

- All bridge HTTP and Fetch SSE traffic is validated fail-closed to literal
  loopback origins (`127.0.0.1`, `localhost`, `[::1]`) by
  `lib/agent-bridge-client.ts`.
- Ephemeral bridge bearer tokens exist only in React memory and are revoked via
  best-effort `DELETE /v1/auth/session` (`keepalive: true`) on Disconnect,
  sign-out, and unmount.
- SQL proposals are pre-filtered by `lib/byoa-sql-extract.ts` and loaded only
  into a worksheet draft through `WorksheetSession.restoreDraft`; execution
  always remains an explicit operator click on Run where the backend read-only
  guard is authoritative.
