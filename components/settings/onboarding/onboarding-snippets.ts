import { FALLBACK_RELEASE_TAG } from "@/services/agent-bridge";

export const DEFAULT_ONBOARDING_ORIGIN = "https://controlhub.example.com" as const;
export const MACHINE_TOKEN_PLACEHOLDER = "<CONTROLHUB_MACHINE_TOKEN>" as const;
export const DDL_RUNNER_TOKEN_PLACEHOLDER = "<CHDR_RUNNER_TOKEN>" as const;

export type CloudHostProvider = "aws" | "aliyun" | "tencent" | "host" | "git";
export type OnboardingMintScope = "inventory:ingest" | "inventory:catalog-sync";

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
 * Normalizes a browser/server origin to `http(s)://host[:port]` without userinfo,
 * path, query, or fragment. Falls back to `DEFAULT_ONBOARDING_ORIGIN`.
 */
export function normalizeOnboardingOrigin(rawOrigin?: string): string {
  const trimmed = (rawOrigin ?? "").replace(CONTROL_CHARS_RE, "").trim();
  if (!trimmed) return DEFAULT_ONBOARDING_ORIGIN;
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.username ||
      parsed.password ||
      !parsed.host ||
      parsed.origin === "null"
    ) {
      return DEFAULT_ONBOARDING_ORIGIN;
    }
    return parsed.origin;
  } catch {
    return DEFAULT_ONBOARDING_ORIGIN;
  }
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
    `    resources: ["nodes", "namespaces", "services"]`,
    `    verbs: ["get", "list", "watch"]`,
    `  - apiGroups: ["apps"]`,
    `    resources: ["deployments", "statefulsets", "daemonsets"]`,
    `    verbs: ["get", "list", "watch"]`,
    `  - apiGroups: ["networking.k8s.io"]`,
    `    resources: ["ingresses"]`,
    `    verbs: ["get", "list", "watch"]`,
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
    `                - ${yamlDoubleQuote(origin)}`,
    `                - "--environment"`,
    `                - ${yamlDoubleQuote(environment)}`,
    `                - "--cluster-name"`,
    `                - ${yamlDoubleQuote(clusterName)}`,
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

  if (options.provider === "host") {
    const cliCommand = [
      `export CONTROLHUB_COLLECTOR_TOKEN=${shellSingleQuote(token)}`,
      "controlhub collect host \\",
      `  --server-url ${shellSingleQuote(origin)} \\`,
      `  --environment ${shellSingleQuote(environment)} \\`,
      "  --auto-confirm",
    ].join("\n");

    const scheduleSnippet = [
      "# /etc/cron.d/controlhub-host-collector (chmod 644; store token in /etc/controlhub/collector.env chmod 600)",
      `*/15 * * * * root . /etc/controlhub/collector.env && /usr/local/bin/controlhub collect host --server-url ${shellSingleQuote(origin)} --environment ${shellSingleQuote(environment)} --auto-confirm`,
    ].join("\n");

    return { requiredScope, cliCommand, scheduleSnippet };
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
      "  --fetch-main",
    ].join("\n");

    const scheduleSnippet = [
      "# /etc/cron.d/controlhub-catalog-sync (or run from CI on push to main)",
      `*/15 * * * * root . /etc/controlhub/catalog.env && /usr/local/bin/controlhub-catalog-sync --repo ${shellSingleQuote(repoPath)} --fetch-main`,
    ].join("\n");

    return { requiredScope, cliCommand, scheduleSnippet };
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
            `export ALICLOUD_ACCESS_KEY_ID='<READONLY_ALICLOUD_ACCESS_KEY_ID>'`,
            `export ALICLOUD_ACCESS_KEY_SECRET='<READONLY_ALICLOUD_ACCESS_KEY_SECRET>'`,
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
    `ExecStart=/usr/local/bin/controlhub collect cloud --provider ${shellSingleQuote(options.provider)} --region ${shellSingleQuote(region)} --environment ${shellSingleQuote(environment)} --account-label ${shellSingleQuote(accountLabel)} --server-url ${shellSingleQuote(origin)} --auto-confirm`,
    "",
    "# /etc/systemd/system/controlhub-cloud-collector.timer",
    "[Timer]",
    "OnCalendar=*:0/15",
    "Persistent=true",
  ].join("\n");

  return { requiredScope, cliCommand, scheduleSnippet };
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
    `  -e ${shellSingleQuote(`CONTROLHUB_SERVER_URL=${origin}`)} \\`,
    `  -e ${shellSingleQuote(`CONTROLHUB_DDL_RUNNER_TOKEN=${DDL_RUNNER_TOKEN_PLACEHOLDER}`)} \\`,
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
    unixOneLiner: `curl -fsSL ${shellSingleQuote(unixUrl)} | bash`,
    windowsOneLiner: `irm ${psSingleQuote(windowsUrl)} | iex`,
  };
}
