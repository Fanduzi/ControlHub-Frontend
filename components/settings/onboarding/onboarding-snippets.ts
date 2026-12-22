import {
  buildCheckedUnixInstallOneLiner,
  buildCheckedWindowsInstallOneLiner,
} from "@/lib/agent-bridge-installer";
import { FALLBACK_RELEASE_TAG } from "@/services/agent-bridge";

export const DEFAULT_ONBOARDING_ORIGIN = "https://controlhub.example.com" as const;
export const MACHINE_TOKEN_PLACEHOLDER = "<CONTROLHUB_MACHINE_TOKEN>" as const;
export const DDL_RUNNER_TOKEN_PLACEHOLDER = "<CHDR_RUNNER_TOKEN>" as const;

export type CloudHostProvider = "aws" | "aliyun" | "tencent" | "host" | "git";
export type OnboardingMintScope =
  | "inventory:ingest"
  | "inventory:read"
  | "inventory:catalog-sync";

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/g;
const SAFE_IMAGE_TAG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/**
 * Strips ASCII control characters (including CR/LF/NUL) so single-line values
 * cannot inject extra shell commands or YAML lines.
 */
export function sanitizeSingleLine(raw: string, fallback: string): string {
  const cleaned = raw.replace(CONTROL_CHARS_RE, "").trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

/**
 * POSIX shell single-quote escaping: wraps in single quotes and replaces any
 * embedded `'` with `'\''`. Strips control characters so multiline injection is
 * impossible.
 */
export function shellSingleQuote(raw: string): string {
  const cleaned = raw.replace(CONTROL_CHARS_RE, "");
  return `'${cleaned.replace(/'/g, "'\\''")}'`;
}

/**
 * PowerShell single-quote escaping: wraps in single quotes and doubles any
 * embedded `'`. Strips control characters.
 */
export function psSingleQuote(raw: string): string {
  const cleaned = raw.replace(CONTROL_CHARS_RE, "");
  return `'${cleaned.replace(/'/g, "''")}'`;
}

/**
 * YAML 1.2 safe double-quoted scalar via JSON string serialization.
 * Safely escapes quotes, backslashes, colons, hashes, brackets, and control chars.
 */
export function yamlDoubleQuote(raw: string): string {
  const cleaned = raw.replace(CONTROL_CHARS_RE, "");
  return JSON.stringify(cleaned);
}

/**
 * YAML 1.2 double-quoted scalar for Kubernetes `Container.args`, additionally
 * escaping `$` as `$$` so kubelet does not expand `$(VAR_NAME)` references.
 */
export function k8sArgYamlDoubleQuote(raw: string): string {
  return yamlDoubleQuote(raw).split("$").join("$$");
}

/**
 * Escapes `%` as `\%` for `/etc/cron.d` command lines where cron treats raw `%`
 * as a newline/stdin separator even inside shell single quotes.
 */
export function cronEscapeCommand(command: string): string {
  return command.split("%").join("\\%");
}

/**
 * Quotes a single argument for systemd `ExecStart=` using double quotes,
 * escaping backslashes, double quotes, `%` specifiers (`%%`), and `$`
 * environment substitution (`$$`).
 */
export function systemdDoubleQuote(raw: string): string {
  const cleaned = raw.replace(CONTROL_CHARS_RE, "");
  const escaped = cleaned
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .split("%")
    .join("%%")
    .split("$")
    .join("$$");
  return `"${escaped}"`;
}

/**
 * Parses and normalizes an `http(s)://host[:port]` origin without userinfo.
 * Returns `null` when the input is empty or invalid.
 */
export function parseValidOnboardingOrigin(rawOrigin?: string): string | null {
  const trimmed = (rawOrigin ?? "").replace(CONTROL_CHARS_RE, "").trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.username ||
      parsed.password ||
      !parsed.host ||
      parsed.origin === "null"
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Normalizes a browser/server origin to `http(s)://host[:port]` without userinfo,
 * path, query, or fragment. Falls back to `DEFAULT_ONBOARDING_ORIGIN`.
 */
export function normalizeOnboardingOrigin(rawOrigin?: string): string {
  return parseValidOnboardingOrigin(rawOrigin) ?? DEFAULT_ONBOARDING_ORIGIN;
}

/**
 * Returns true when the provided origin is a valid plain `http://` origin.
 */
export function isPlainHttpOrigin(rawOrigin?: string): boolean {
  const valid = parseValidOnboardingOrigin(rawOrigin);
  if (!valid) return false;
  return new URL(valid).protocol === "http:";
}

/**
 * Returns true when an environment selector represents a positive numeric ID
 * that `controlhub collect` resolves directly without calling `GET /environments`.
 */
export function isPositiveNumericEnvironmentId(raw?: string | null): boolean {
  const cleaned = (raw ?? "").replace(CONTROL_CHARS_RE, "").trim();
  return /^[1-9]\d*$/.test(cleaned);
}

/**
 * Derives a default container image tag (`vX.Y.Z`) from the live server version.
 */
export function defaultImageTagFromVersion(serverVersion?: string): string {
  const cleaned = (serverVersion ?? "").replace(CONTROL_CHARS_RE, "").trim();
  if (/^v?\d+\.\d+\.\d+(?:[-+][A-Za-z0-9._-]+)?$/.test(cleaned)) {
    return cleaned.startsWith("v") ? cleaned : `v${cleaned}`;
  }
  return FALLBACK_RELEASE_TAG;
}

export function sanitizeImageTag(rawTag: string, fallback: string): string {
  const cleaned = rawTag.replace(CONTROL_CHARS_RE, "").trim();
  if (SAFE_IMAGE_TAG_RE.test(cleaned)) {
    return cleaned;
  }
  return SAFE_IMAGE_TAG_RE.test(fallback) ? fallback : FALLBACK_RELEASE_TAG;
}

export function defaultRegionForProvider(provider: CloudHostProvider): string {
  switch (provider) {
    case "aws":
      return "us-east-1";
    case "aliyun":
      return "cn-hangzhou";
    case "tencent":
      return "ap-guangzhou";
    case "host":
    case "git":
      return "";
  }
}

export function requiredScopeForCloudProvider(
  provider: CloudHostProvider,
): OnboardingMintScope {
  return provider === "git" ? "inventory:catalog-sync" : "inventory:ingest";
}

/**
 * Computes the minimal machine-principal scopes required for a collector:
 * - Git catalog sync requires exclusive `["inventory:catalog-sync"]`.
 * - K8s / Cloud / Host with a positive numeric `--environment <id>` only need
 *   `["inventory:ingest"]`.
 * - Non-numeric environment slugs resolve via `GET /environments`, requiring
 *   both `["inventory:read", "inventory:ingest"]`.
 */
export function requiredScopesForCollector(
  provider: "k8s" | CloudHostProvider,
  environment?: string | null,
): OnboardingMintScope[] {
  if (provider === "git") {
    return ["inventory:catalog-sync"];
  }
  return isPositiveNumericEnvironmentId(environment)
    ? ["inventory:ingest"]
    : ["inventory:read", "inventory:ingest"];
}

function resolveTokenOrPlaceholder(mintedToken?: string | null): string {
  const cleaned = (mintedToken ?? "").replace(CONTROL_CHARS_RE, "").trim();
  return cleaned.length > 0 ? cleaned : MACHINE_TOKEN_PLACEHOLDER;
}

export type K8sManifestOptions = {
  origin?: string;
  namespace?: string;
  schedule?: string;
  clusterName?: string;
  environment?: string;
  imageTag?: string;
  token?: string | null;
};

/**
 * Builds a complete, hardened read-only Kubernetes discovery manifest
 * (`ServiceAccount` + `ClusterRole` + `ClusterRoleBinding` + `Secret` + `CronJob`).
 */
export function buildK8sCollectorManifest(options: K8sManifestOptions): string {
  const origin = normalizeOnboardingOrigin(options.origin);
  const namespace = sanitizeSingleLine(
    options.namespace ?? "",
    "controlhub-system",
  );
  const schedule = sanitizeSingleLine(options.schedule ?? "", "*/15 * * * *");
  const clusterName = sanitizeSingleLine(
    options.clusterName ?? "",
    "prod-k8s-01",
  );
  const environment = sanitizeSingleLine(
    options.environment ?? "",
    "production",
  );
  const imageTag = sanitizeImageTag(
    options.imageTag ?? "",
    FALLBACK_RELEASE_TAG,
  );
  const token = resolveTokenOrPlaceholder(options.token);

  return [
    "apiVersion: v1",
    "kind: ServiceAccount",
    "metadata:",
    `  name: "controlhub-k8s-collector"`,
    `  namespace: ${yamlDoubleQuote(namespace)}`,
    "---",
    "apiVersion: rbac.authorization.k8s.io/v1",
    "kind: ClusterRole",
    "metadata:",
    `  name: "controlhub-k8s-collector-readonly"`,
    "rules:",
    `  - apiGroups: [""]`,
    `    resources: ["nodes", "services"]`,
    `    verbs: ["get", "list"]`,
    `  - apiGroups: ["apps"]`,
    `    resources: ["deployments", "statefulsets"]`,
    `    verbs: ["get", "list"]`,
    `  - apiGroups: ["networking.k8s.io"]`,
    `    resources: ["ingresses"]`,
    `    verbs: ["get", "list"]`,
    "---",
    "apiVersion: rbac.authorization.k8s.io/v1",
    "kind: ClusterRoleBinding",
    "metadata:",
    `  name: "controlhub-k8s-collector-readonly"`,
    "roleRef:",
    `  apiGroup: "rbac.authorization.k8s.io"`,
    `  kind: "ClusterRole"`,
    `  name: "controlhub-k8s-collector-readonly"`,
    "subjects:",
    `  - kind: "ServiceAccount"`,
    `    name: "controlhub-k8s-collector"`,
    `    namespace: ${yamlDoubleQuote(namespace)}`,
    "---",
    "apiVersion: v1",
    "kind: Secret",
    "metadata:",
    `  name: "controlhub-k8s-collector-token"`,
    `  namespace: ${yamlDoubleQuote(namespace)}`,
    `type: "Opaque"`,
    "stringData:",
    `  CONTROLHUB_COLLECTOR_TOKEN: ${yamlDoubleQuote(token)}`,
    "---",
    "apiVersion: batch/v1",
    "kind: CronJob",
    "metadata:",
    `  name: "controlhub-k8s-collector"`,
    `  namespace: ${yamlDoubleQuote(namespace)}`,
    "spec:",
    `  schedule: ${yamlDoubleQuote(schedule)}`,
    `  concurrencyPolicy: "Forbid"`,
    "  successfulJobsHistoryLimit: 3",
    "  failedJobsHistoryLimit: 3",
    "  jobTemplate:",
    "    spec:",
    "      template:",
    "        spec:",
    `          serviceAccountName: "controlhub-k8s-collector"`,
    `          restartPolicy: "OnFailure"`,
    "          containers:",
    `            - name: "collector"`,
    `              image: ${yamlDoubleQuote(`ghcr.io/fanduzi/controlhub:${imageTag}`)}`,
    "              args:",
    `                - "collect"`,
    `                - "k8s"`,
    `                - "--server-url"`,
    `                - ${k8sArgYamlDoubleQuote(origin)}`,
    `                - "--environment"`,
    `                - ${k8sArgYamlDoubleQuote(environment)}`,
    `                - "--cluster-name"`,
    `                - ${k8sArgYamlDoubleQuote(clusterName)}`,
    `                - "--auto-confirm"`,
    "              env:",
    `                - name: "CONTROLHUB_COLLECTOR_TOKEN"`,
    "                  valueFrom:",
    "                    secretKeyRef:",
    `                      name: "controlhub-k8s-collector-token"`,
    `                      key: "CONTROLHUB_COLLECTOR_TOKEN"`,
    "              securityContext:",
    "                runAsNonRoot: true",
    "                runAsUser: 65532",
    "                runAsGroup: 65532",
    "                readOnlyRootFilesystem: true",
    "                allowPrivilegeEscalation: false",
    "                capabilities:",
    "                  drop:",
    `                    - "ALL"`,
  ].join("\n");
}

export type CloudHostSnippetOptions = {
  provider: CloudHostProvider;
  origin?: string;
  region?: string;
  environment?: string;
  accountLabel?: string;
  repoPath?: string;
  token?: string | null;
};

export type CloudHostSnippetResult = {
  requiredScope: OnboardingMintScope;
  requiredScopes: OnboardingMintScope[];
  cliCommand: string;
  scheduleSnippet: string;
};

export function buildCloudHostSnippet(
  options: CloudHostSnippetOptions,
): CloudHostSnippetResult {
  const origin = normalizeOnboardingOrigin(options.origin);
  const environment = sanitizeSingleLine(
    options.environment ?? "",
    "production",
  );
  const token = resolveTokenOrPlaceholder(options.token);
  const requiredScope = requiredScopeForCloudProvider(options.provider);
  const requiredScopes = requiredScopesForCollector(
    options.provider,
    environment,
  );

  if (options.provider === "host") {
    const cliCommand = [
      `export CONTROLHUB_COLLECTOR_TOKEN=${shellSingleQuote(token)}`,
      "controlhub collect host \\",
      `  --server-url ${shellSingleQuote(origin)} \\`,
      `  --environment ${shellSingleQuote(environment)} \\`,
      "  --auto-confirm",
    ].join("\n");

    const hostCronCommand = cronEscapeCommand(
      `. /etc/controlhub/collector.env && /usr/local/bin/controlhub collect host --server-url ${shellSingleQuote(origin)} --environment ${shellSingleQuote(environment)} --auto-confirm`,
    );
    const scheduleSnippet = [
      "# /etc/cron.d/controlhub-host-collector (chmod 644; store token in /etc/controlhub/collector.env chmod 600)",
      `*/15 * * * * root ${hostCronCommand}`,
    ].join("\n");

    return { requiredScope, requiredScopes, cliCommand, scheduleSnippet };
  }

  if (options.provider === "git") {
    const repoPath = sanitizeSingleLine(
      options.repoPath ?? "",
      "/srv/controlhub-catalog",
    );
    const cliCommand = [
      `export CONTROLHUB_CATALOG_URL=${shellSingleQuote(origin)}`,
      `export CONTROLHUB_CATALOG_TOKEN=${shellSingleQuote(token)}`,
      "controlhub-catalog-sync \\",
      `  --repo ${shellSingleQuote(repoPath)} \\`,
      "  --ref HEAD",
    ].join("\n");

    const gitCronCommand = cronEscapeCommand(
      `. /etc/controlhub/catalog.env && /usr/local/bin/controlhub-catalog-sync --repo ${shellSingleQuote(repoPath)} --ref HEAD`,
    );
    const scheduleSnippet = [
      "# /etc/cron.d/controlhub-catalog-sync (or run from CI on push to main)",
      `*/15 * * * * root ${gitCronCommand}`,
    ].join("\n");

    return { requiredScope, requiredScopes, cliCommand, scheduleSnippet };
  }

  const defaultRegion = defaultRegionForProvider(options.provider);
  const region = sanitizeSingleLine(options.region ?? "", defaultRegion);
  const accountLabel = sanitizeSingleLine(
    options.accountLabel ?? "",
    `${options.provider}-${region}`,
  );

  const cloudEnvExports =
    options.provider === "aws"
      ? [
          `export AWS_ACCESS_KEY_ID='<READONLY_AWS_ACCESS_KEY_ID>'`,
          `export AWS_SECRET_ACCESS_KEY='<READONLY_AWS_SECRET_ACCESS_KEY>'`,
        ]
      : options.provider === "aliyun"
        ? [
            `export ALIBABA_CLOUD_ACCESS_KEY_ID='<READONLY_ALIBABA_CLOUD_ACCESS_KEY_ID>'`,
            `export ALIBABA_CLOUD_ACCESS_KEY_SECRET='<READONLY_ALIBABA_CLOUD_ACCESS_KEY_SECRET>'`,
          ]
        : [
            `export TENCENTCLOUD_SECRET_ID='<READONLY_TENCENTCLOUD_SECRET_ID>'`,
            `export TENCENTCLOUD_SECRET_KEY='<READONLY_TENCENTCLOUD_SECRET_KEY>'`,
          ];

  const cliCommand = [
    ...cloudEnvExports,
    `export CONTROLHUB_COLLECTOR_TOKEN=${shellSingleQuote(token)}`,
    "controlhub collect cloud \\",
    `  --provider ${shellSingleQuote(options.provider)} \\`,
    `  --region ${shellSingleQuote(region)} \\`,
    `  --environment ${shellSingleQuote(environment)} \\`,
    `  --account-label ${shellSingleQuote(accountLabel)} \\`,
    `  --server-url ${shellSingleQuote(origin)} \\`,
    "  --auto-confirm",
  ].join("\n");

  const scheduleSnippet = [
    "# /etc/systemd/system/controlhub-cloud-collector.service",
    "[Service]",
    "Type=oneshot",
    "EnvironmentFile=/etc/controlhub/cloud-collector.env",
    `ExecStart=/usr/local/bin/controlhub collect cloud --provider ${systemdDoubleQuote(options.provider)} --region ${systemdDoubleQuote(region)} --environment ${systemdDoubleQuote(environment)} --account-label ${systemdDoubleQuote(accountLabel)} --server-url ${systemdDoubleQuote(origin)} --auto-confirm`,
    "",
    "# /etc/systemd/system/controlhub-cloud-collector.timer",
    "[Timer]",
    "OnCalendar=*:0/15",
    "Persistent=true",
  ].join("\n");

  return { requiredScope, requiredScopes, cliCommand, scheduleSnippet };
}

export type DdlRunnerSnippetOptions = {
  origin?: string;
  imageTag?: string;
  runnerName?: string;
};

export function buildDdlRunnerSnippet(
  options: DdlRunnerSnippetOptions,
): string {
  const origin = normalizeOnboardingOrigin(options.origin);
  const imageTag = sanitizeImageTag(
    options.imageTag ?? "",
    FALLBACK_RELEASE_TAG,
  );
  const runnerName = sanitizeSingleLine(
    options.runnerName ?? "",
    "prod-ddl-runner-01",
  );
  const image = `ghcr.io/fanduzi/controlhub-ddl-runner:${imageTag}`;

  return [
    "# 1. Register a runner under Settings -> SQL Execution to mint a one-time chdr_* token",
    "docker run -d \\",
    `  --name ${shellSingleQuote(runnerName)} \\`,
    "  --restart unless-stopped \\",
    "  --read-only --cap-drop=ALL --security-opt=no-new-privileges:true \\",
    "  --tmpfs /tmp:rw,noexec,nosuid,size=64m \\",
    `  -e ${shellSingleQuote(`CONTROLHUB_URL=${origin}`)} \\`,
    `  -e ${shellSingleQuote(`CONTROLHUB_DDL_RUNNER_TOKEN=${DDL_RUNNER_TOKEN_PLACEHOLDER}`)} \\`,
    "  -e 'CONTROLHUB_DDL_RUNNER_WORK_DIR=/tmp/ddl-runner-work' \\",
    `  ${shellSingleQuote(image)}`,
  ].join("\n");
}

export type PrometheusScrapeOptions = {
  origin?: string;
  scrapeInterval?: string;
};

export function buildPrometheusScrapeYaml(
  options: PrometheusScrapeOptions,
): string {
  const origin = normalizeOnboardingOrigin(options.origin);
  const parsed = new URL(origin);
  const scheme = parsed.protocol === "http:" ? "http" : "https";
  const targetHost = parsed.host;
  const interval = sanitizeSingleLine(options.scrapeInterval ?? "", "30s");

  return [
    "# Enable CONTROLHUB_METRICS_ENABLED=on and CONTROLHUB_METRICS_TOKEN on ControlHub",
    "scrape_configs:",
    `  - job_name: "controlhub"`,
    `    scrape_interval: ${yamlDoubleQuote(interval)}`,
    `    scheme: ${yamlDoubleQuote(scheme)}`,
    `    metrics_path: "/metrics"`,
    "    authorization:",
    `      type: "Bearer"`,
    `      credentials_file: "/etc/prometheus/secrets/controlhub_metrics_token"`,
    "    static_configs:",
    "      - targets:",
    `          - ${yamlDoubleQuote(targetHost)}`,
  ].join("\n");
}

export function buildDeploymentInvestigationEnvSnippet(
  rawOrigin?: string,
): string {
  const origin = normalizeOnboardingOrigin(rawOrigin);
  return [
    "# Enable on non-production ControlHub server to unlock deployment receipts & service investigations",
    "CONTROLHUB_ENVIRONMENT=nonproduction",
    "CONTROLHUB_DEPLOYMENT_INVESTIGATION=on",
    `# Target ControlHub origin: ${origin}`,
  ].join("\n");
}

export type LocalAiSnippets = {
  unixOneLiner: string;
  windowsOneLiner: string;
};

export function buildLocalAiSnippets(rawOrigin?: string): LocalAiSnippets {
  const origin = normalizeOnboardingOrigin(rawOrigin);
  const unixUrl = `${origin}/agent-bridge/install.sh`;
  const windowsUrl = `${origin}/agent-bridge/install.ps1`;
  return {
    unixOneLiner: buildCheckedUnixInstallOneLiner(unixUrl),
    windowsOneLiner: buildCheckedWindowsInstallOneLiner(windowsUrl),
  };
}
