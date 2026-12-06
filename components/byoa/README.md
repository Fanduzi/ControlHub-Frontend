# components/byoa

Bring-Your-Own-Agent (BYOA) local Copilot drawer and control-plane triggers.

## Responsibilities

- `byoa-copilot-provider.tsx`: AppShell-scoped React provider holding the
  in-memory bridge session token (never persisted to `localStorage` or
  `sessionStorage`), loopback bridge URL, capabilities, attached
  `AgentContextEnvelopeV1`, SSE streaming transcript, pending human-in-the-loop
  approvals, and the optional Query Workbench draft-insertion callback.
- `byoa-copilot-drawer.tsx`: Right-side collapsible drawer styled with
  ControlHub's Apple motion tokens (`--ease-in-out-spatial`,
  `--motion-spatial`, `--motion-micro`, `CollapsibleMotion`). Handles fail-closed
  loopback pairing, strict 3-action scoped prompting (`query_assist`,
  `investigation_draft`, `topology_qa`), live streaming deltas, reasoning traces,
  tool status pills, interruptible cancel, and draft-only SQL proposal cards
  ("Insert into worksheet" never runs SQL).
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
  `DELETE /v1/auth/session` on Disconnect.
- SQL proposals are pre-filtered by `lib/byoa-sql-extract.ts` and loaded only
  into a worksheet draft through `WorksheetSession.restoreDraft`; execution
  always remains an explicit operator click on Run.
