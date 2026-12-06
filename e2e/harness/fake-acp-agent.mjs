#!/usr/bin/env node

import readline from "node:readline";

const SESSION_ID = "acp_e2e_session_1";
const PERMISSION_REQUEST_ID = "perm_e2e_1";
const ALLOW_ONCE_OPTION_ID = "allow_once_e2e";
const REJECT_ONCE_OPTION_ID = "reject_once_e2e";

const pendingRequests = new Map();
let activeCanceled = false;

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function sendUpdate(update) {
  send({
    jsonrpc: "2.0",
    method: "session/update",
    params: {
      sessionId: SESSION_ID,
      update,
    },
  });
}

function requestPermission() {
  return new Promise((resolve) => {
    pendingRequests.set(PERMISSION_REQUEST_ID, resolve);
    send({
      jsonrpc: "2.0",
      id: PERMISSION_REQUEST_ID,
      method: "session/request_permission",
      params: {
        sessionId: SESSION_ID,
        toolCall: {
          toolCallId: "tc_e2e_perm",
          title: "Inspect query plan",
          kind: "execute",
          rawInput: { cmd: "explain query" },
        },
        options: [
          {
            optionId: ALLOW_ONCE_OPTION_ID,
            name: "Allow once",
            kind: "allow_once",
          },
          {
            optionId: REJECT_ONCE_OPTION_ID,
            name: "Reject once",
            kind: "reject_once",
          },
        ],
      },
    });
  });
}

async function handlePrompt(requestId) {
  activeCanceled = false;

  sendUpdate({
    sessionUpdate: "agent_thought_chunk",
    content: { type: "text", text: "Inspecting worksheet target context." },
  });

  sendUpdate({
    sessionUpdate: "tool_call",
    toolCallId: "tc_e2e_1",
    name: "list_targets",
    title: "list_targets",
    kind: "fetch",
    status: "pending",
  });

  sendUpdate({
    sessionUpdate: "tool_call_update",
    toolCallId: "tc_e2e_1",
    status: "completed",
    title: "list_targets",
  });

  sendUpdate({
    sessionUpdate: "agent_message_chunk",
    content: {
      type: "text",
      text: "Preparing a governed read-only SQL draft.",
    },
  });

  const permResponse = await requestPermission();
  const outcome = permResponse?.result?.outcome;

  if (
    !activeCanceled &&
    outcome?.outcome === "selected" &&
    outcome?.optionId === ALLOW_ONCE_OPTION_ID
  ) {
    sendUpdate({
      sessionUpdate: "agent_message_chunk",
      content: {
        type: "text",
        text: "\n\nHere is a governed read-only SQL draft:\n\n```sql\nSELECT 1 AS byoa_draft_check\n```\n",
      },
    });
    send({
      jsonrpc: "2.0",
      id: requestId,
      result: { stopReason: "end_turn" },
    });
    return;
  }

  sendUpdate({
    sessionUpdate: "agent_message_chunk",
    content: {
      type: "text",
      text: "\n\nPermission was declined; stopping without drafting SQL.",
    },
  });
  send({
    jsonrpc: "2.0",
    id: requestId,
    result: { stopReason: "cancelled" },
  });
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }

  if (msg.method === undefined && msg.id !== undefined) {
    const resolver = pendingRequests.get(String(msg.id));
    if (resolver) {
      pendingRequests.delete(String(msg.id));
      resolver(msg);
    }
    return;
  }

  switch (msg.method) {
    case "initialize":
      send({
        jsonrpc: "2.0",
        id: msg.id,
        result: { protocolVersion: 1 },
      });
      break;

    case "session/new":
      if (!Array.isArray(msg.params?.mcpServers)) {
        send({
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32602, message: "mcpServers must be an array" },
        });
        return;
      }
      send({
        jsonrpc: "2.0",
        id: msg.id,
        result: { sessionId: SESSION_ID },
      });
      break;

    case "session/cancel":
      activeCanceled = true;
      break;

    case "session/prompt":
      void handlePrompt(msg.id);
      break;

    default:
      if (msg.id !== undefined) {
        send({
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32601, message: "Method not found" },
        });
      }
      break;
  }
});

rl.on("close", () => {
  process.exit(0);
});
