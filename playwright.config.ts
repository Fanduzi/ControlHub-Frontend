import { defineConfig } from "@playwright/test";

const devServerUrl = "http://localhost:3100";

// Node.js v22 warns when both NO_COLOR and FORCE_COLOR are set.
// Playwright sets FORCE_COLOR for child processes; some host
// environments (Claude Code, CI) also set NO_COLOR.  Strip it
// from all webServer child processes so only FORCE_COLOR remains.
function cleanEnv(): { [key: string]: string } {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { NO_COLOR: _, ...rest } = process.env;
  const env: { [key: string]: string } = {};
  for (const [k, v] of Object.entries(rest)) {
    if (v !== undefined) env[k] = v;
  }
  return env;
}

function parsePlaywrightShard(
  raw: string | undefined,
): { current: number; total: number } | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  const match = /^(\d+)\/(\d+)$/.exec(trimmed);
  if (!match) {
    throw new Error(
      `Invalid PLAYWRIGHT_SHARD=${JSON.stringify(raw)} (expected "<current>/<total>", e.g. "1/3")`,
    );
  }
  const current = Number(match[1]);
  const total = Number(match[2]);
  if (!Number.isInteger(current) || !Number.isInteger(total) || total < 1 || current < 1 || current > total) {
    throw new Error(
      `Invalid PLAYWRIGHT_SHARD=${JSON.stringify(raw)} (requires 1 <= current <= total)`,
    );
  }
  return { current, total };
}

const webServerEnv = cleanEnv();
const shard = parsePlaywrightShard(process.env.PLAYWRIGHT_SHARD);

export default defineConfig({
  testDir: "./e2e",
  ...(shard ? { shard } : {}),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: devServerUrl,
    headless: true,
    actionTimeout: 15_000,
  },
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium" },
    },
  ],
  webServer: [
    {
      // Node.js v22 TransformStream race condition (node#62036) sporadically
      // emits: TypeError: controller[kState].transformAlgorithm is not a function
      // into stderr.  The wrapper script filters ONLY that exact line; all other
      // stderr (compilation errors, real warnings, etc.) passes through untouched.
      command: "bash e2e/harness/dev-server-wrapper.sh -p 3100",
      url: "http://localhost:3100/login",
      reuseExistingServer: true,
      timeout: 60_000,
      name: "frontend",
      env: webServerEnv,
    },
    {
      command: "node e2e/api-proxy.mjs",
      url: "http://localhost:8081/__health",
      reuseExistingServer: true,
      timeout: 60_000,
      name: "api-proxy",
      env: webServerEnv,
    },
  ],
});
