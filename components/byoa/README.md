# components/byoa

Bring-Your-Own-Agent (BYOA) local Copilot drawer and control-plane triggers.

## Responsibilities

- `byoa-copilot-provider.tsx`: AppShell-scoped React provider (with an
  actions-only context split so SSE deltas never re-render `QueryEditorShell`)
  holding the bridge session token (memory-only by default, with opt-in
  `localStorage` persistence ONLY when `/v1/pair` returns `persistent: true`),
  loopback bridge URL, capabilities, attached `AgentContextEnvelopeV1`, Fetch
  SSE streaming transcript, pending human-in-the-loop approvals, operator-scoped
  custom LLM config & thread history, and optional Query Workbench
  draft-insertion callback.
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
- Bridge bearer tokens default to React memory only and are persisted to
  `localStorage` only when `/v1/pair` explicitly returns `persistent: true`
  (any superseded saved token is removed on ephemeral replacement). Clicking
  Disconnect, signing out, or switching operator identity revokes the token via
  best-effort `DELETE /v1/auth/session` (`keepalive: true`) and clears saved
  storage.
- SQL proposals are pre-filtered by `lib/byoa-sql-extract.ts` and loaded only
  into a worksheet draft through `WorksheetSession.restoreDraft`; execution
  always remains an explicit operator click on Run where the backend read-only
  guard is authoritative.
