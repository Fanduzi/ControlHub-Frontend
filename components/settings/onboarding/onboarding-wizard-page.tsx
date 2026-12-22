"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BellRing,
  Bot,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  ExternalLink,
  KeyRound,
  RefreshCw,
  Rocket,
  Server,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { DetailPanel } from "@/components/blocks/detail-panel";
import { PageHeader } from "@/components/blocks/page-header";
import { DBOnboardingHubTrigger } from "@/components/settings/db-onboarding-hub-entry";
import {
  buildCloudHostSnippet,
  buildDdlRunnerSnippet,
  buildDeploymentInvestigationEnvSnippet,
  buildK8sCollectorManifest,
  buildLocalAiSnippets,
  buildPrometheusScrapeYaml,
  DEFAULT_ONBOARDING_ORIGIN,
  defaultImageTagFromVersion,
  defaultRegionForProvider,
  isPlainHttpOrigin,
  isPositiveNumericEnvironmentId,
  parseValidOnboardingOrigin,
  requiredScopesForCollector,
  type CloudHostProvider,
  type OnboardingMintScope,
} from "@/components/settings/onboarding/onboarding-snippets";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, isAppLocale } from "@/i18n/locales";
import { OPEN_BYOA_SETTINGS_EVENT } from "@/lib/ai-assistant-prefs";
import { useAdminRole } from "@/lib/auth-role";
import { copyToClipboard } from "@/lib/clipboard";
import { controlledErrorCopy } from "@/lib/controlled-error-copy";
import { formatDateTime } from "@/lib/format";
import Link from "@/lib/link";
import { cn } from "@/lib/utils";
import { ApiError } from "@/services/api-client";
import { createMachinePrincipal } from "@/services/machine-principals";
import {
  getOnboardingSummary,
  onboardingQueryKeys,
} from "@/services/onboarding";
import { listEnvironments } from "@/services/settings";
import type { OnboardingRuntimeFlags } from "@/types/onboarding";

type OnboardingTabId =
  | "k8s"
  | "cloudHost"
  | "databases"
  | "observability"
  | "ssoIm"
  | "localAi";

type MintableTabId = "k8s" | "cloudHost";

type MintedScopedToken = {
  tab: MintableTabId;
  provider: CloudHostProvider | null;
  origin: string;
  principalId: number;
  principalName: string;
  scopes: readonly OnboardingMintScope[];
  secret: string;
  expiresAt: string;
};

const CUSTOM_ENV_VALUE = "__custom__" as const;

function scopesEqual(
  a: readonly OnboardingMintScope[],
  b: readonly OnboardingMintScope[],
): boolean {
  return (
    a.length === b.length && a.every((scope, index) => scope === b[index])
  );
}

const RUNTIME_FLAG_KEYS: readonly (keyof OnboardingRuntimeFlags)[] = [
  "pgHttpEntries",
  "metricsEnabled",
  "builtinScheduler",
  "personalQueryTokens",
  "oidcConfigured",
  "deploymentInvestigation",
  "catalogCollectorConfigured",
];

const CLOUD_PROVIDERS: readonly CloudHostProvider[] = [
  "aws",
  "aliyun",
  "tencent",
  "host",
  "git",
];

type CodeSnippetBlockProps = {
  title: string;
  description?: string;
  code: string;
  copyLabel: string;
  copiedLabel: string;
  copyFailedLabel: string;
  testId: string;
  copyTestId: string;
};

function CodeSnippetBlock({
  title,
  description,
  code,
  copyLabel,
  copiedLabel,
  copyFailedLabel,
  testId,
  copyTestId,
}: CodeSnippetBlockProps) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  async function handleCopy() {
    setCopyError(false);
    const ok = await copyToClipboard(code);
    if (ok) {
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2000);
    } else {
      setCopyError(true);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-border bg-muted/25 p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-foreground">{title}</p>
          {description ? (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid={copyTestId}
          onClick={() => void handleCopy()}
          className="shrink-0"
        >
          {copied ? (
            <Check className="mr-1.5 size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          ) : (
            <Copy className="mr-1.5 size-3.5" aria-hidden="true" />
          )}
          {copied ? copiedLabel : copyLabel}
        </Button>
      </div>
      {copyError ? (
        <p role="alert" className="text-xs text-destructive">
          {copyFailedLabel}
        </p>
      ) : null}
      <pre
        data-testid={testId}
        className="max-h-96 overflow-auto rounded-md border border-border bg-background/95 p-3 font-mono text-xs leading-relaxed text-foreground select-all"
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function OnboardingWizardPage() {
  const t = useTranslations("onboardingWizard");
  const tErrors = useTranslations("errors");
  const localeValue = useLocale();
  const locale = isAppLocale(localeValue) ? localeValue : DEFAULT_LOCALE;
  const isAdmin = useAdminRole();

  const [activeTab, setActiveTab] = useState<OnboardingTabId>("k8s");

  // Trusted issuing origin of the current ControlHub browser session
  const issuingOrigin = useMemo(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      return parseValidOnboardingOrigin(window.location.origin);
    }
    return null;
  }, []);
  const [customOrigin, setCustomOrigin] = useState<string | null>(null);
  const originInput =
    customOrigin ?? issuingOrigin ?? DEFAULT_ONBOARDING_ORIGIN;
  const parsedOrigin = parseValidOnboardingOrigin(originInput);
  const effectiveOrigin = parsedOrigin ?? DEFAULT_ONBOARDING_ORIGIN;
  const isOriginValid = parsedOrigin !== null;
  const isOriginMatchingIssuer =
    issuingOrigin !== null &&
    parsedOrigin !== null &&
    parsedOrigin === issuingOrigin;
  const isHttpOrigin = isPlainHttpOrigin(effectiveOrigin);

  // Kubernetes tab fields
  const [k8sNamespace, setK8sNamespace] = useState("controlhub-system");
  const [k8sSchedule, setK8sSchedule] = useState("*/15 * * * *");
  const [k8sClusterName, setK8sClusterName] = useState("prod-k8s-01");
  const [k8sEnvChoice, setK8sEnvChoice] = useState<string | null>(null);
  const [k8sCustomEnv, setK8sCustomEnv] = useState("production");
  const [customImageTag, setCustomImageTag] = useState<string | null>(null);

  // Cloud & Host tab fields
  const [cloudProvider, setCloudProvider] = useState<CloudHostProvider>("aws");
  const [cloudRegion, setCloudRegion] = useState(
    defaultRegionForProvider("aws"),
  );
  const [cloudEnvChoice, setCloudEnvChoice] = useState<string | null>(null);
  const [cloudCustomEnv, setCloudCustomEnv] = useState("production");
  const [cloudAccountLabel, setCloudAccountLabel] = useState("prod-main");
  const [gitRepoPath, setGitRepoPath] = useState("/srv/controlhub-catalog");

  // DDL Runner & Observability fields
  const [ddlRunnerName, setDdlRunnerName] = useState("prod-ddl-runner-01");
  const [scrapeInterval, setScrapeInterval] = useState("30s");

  // Ephemeral in-memory scoped machine principal secret (NEVER persisted!)
  const mintRequestSeqRef = useRef(0);
  const [mintedToken, setMintedToken] = useState<MintedScopedToken | null>(
    null,
  );
  const [mintPrincipalName, setMintPrincipalName] = useState("");
  const [minting, setMinting] = useState(false);
  const [mintError, setMintError] = useState<string | null>(null);
  const [tokenCopied, setTokenCopied] = useState(false);
  const tokenCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      mintRequestSeqRef.current += 1;
      if (tokenCopyTimerRef.current) {
        clearTimeout(tokenCopyTimerRef.current);
        tokenCopyTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (isAdmin !== true) {
      mintRequestSeqRef.current += 1;
      setMintedToken(null);
      setMinting(false);
      setMintError(null);
      setTokenCopied(false);
    }
  }, [isAdmin]);

  const summaryQuery = useQuery({
    queryKey: onboardingQueryKeys.summary(),
    queryFn: ({ signal }) => getOnboardingSummary({ signal }),
    enabled: isAdmin === true,
    retry: false,
  });

  const environmentsQuery = useQuery({
    queryKey: onboardingQueryKeys.environments(),
    queryFn: () => listEnvironments(),
    enabled: isAdmin === true,
    retry: false,
  });

  const summary = summaryQuery.data;
  const summaryStatus: "ready" | "loading" | "unavailable" = summary
    ? "ready"
    : summaryQuery.isPending
      ? "loading"
      : "unavailable";

  const environments = useMemo(
    () => environmentsQuery.data ?? [],
    [environmentsQuery.data],
  );
  const defaultEnvironmentId = useMemo(() => {
    if (environments.length === 0) return null;
    const preferred =
      environments.find(
        (env) =>
          env.tier === "production" ||
          env.slug.toLowerCase() === "prod" ||
          env.slug.toLowerCase() === "production",
      ) ?? environments[0];
    return String(preferred.id);
  }, [environments]);

  const k8sEnvSelectValue =
    environments.length > 0
      ? (k8sEnvChoice ?? defaultEnvironmentId ?? CUSTOM_ENV_VALUE)
      : CUSTOM_ENV_VALUE;
  const k8sEnvironment =
    k8sEnvSelectValue === CUSTOM_ENV_VALUE ? k8sCustomEnv : k8sEnvSelectValue;

  const cloudEnvSelectValue =
    environments.length > 0
      ? (cloudEnvChoice ?? defaultEnvironmentId ?? CUSTOM_ENV_VALUE)
      : CUSTOM_ENV_VALUE;
  const cloudEnvironment =
    cloudEnvSelectValue === CUSTOM_ENV_VALUE
      ? cloudCustomEnv
      : cloudEnvSelectValue;

  const defaultImageTag = defaultImageTagFromVersion(summary?.serverVersion);
  const effectiveImageTag = customImageTag ?? defaultImageTag;

  const k8sRequiredScopes = useMemo(
    () => requiredScopesForCollector("k8s", k8sEnvironment),
    [k8sEnvironment],
  );
  const cloudRequiredScopes = useMemo(
    () => requiredScopesForCollector(cloudProvider, cloudEnvironment),
    [cloudProvider, cloudEnvironment],
  );

  const activeK8sToken =
    isAdmin === true &&
    isOriginMatchingIssuer &&
    issuingOrigin !== null &&
    mintedToken !== null &&
    mintedToken.tab === "k8s" &&
    mintedToken.provider === null &&
    mintedToken.origin === issuingOrigin &&
    scopesEqual(mintedToken.scopes, k8sRequiredScopes)
      ? mintedToken.secret
      : null;

  const activeCloudToken =
    isAdmin === true &&
    isOriginMatchingIssuer &&
    issuingOrigin !== null &&
    mintedToken !== null &&
    mintedToken.tab === "cloudHost" &&
    mintedToken.provider === cloudProvider &&
    mintedToken.origin === issuingOrigin &&
    scopesEqual(mintedToken.scopes, cloudRequiredScopes)
      ? mintedToken.secret
      : null;

  const k8sManifest = useMemo(
    () =>
      buildK8sCollectorManifest({
        origin: effectiveOrigin,
        namespace: k8sNamespace,
        schedule: k8sSchedule,
        clusterName: k8sClusterName,
        environment: k8sEnvironment,
        imageTag: effectiveImageTag,
        token: activeK8sToken,
      }),
    [
      effectiveOrigin,
      k8sNamespace,
      k8sSchedule,
      k8sClusterName,
      k8sEnvironment,
      effectiveImageTag,
      activeK8sToken,
    ],
  );

  const cloudSnippet = useMemo(
    () =>
      buildCloudHostSnippet({
        provider: cloudProvider,
        origin: effectiveOrigin,
        region: cloudRegion,
        environment: cloudEnvironment,
        accountLabel: cloudAccountLabel,
        repoPath: gitRepoPath,
        token: activeCloudToken,
      }),
    [
      cloudProvider,
      effectiveOrigin,
      cloudRegion,
      cloudEnvironment,
      cloudAccountLabel,
      gitRepoPath,
      activeCloudToken,
    ],
  );

  const ddlRunnerSnippet = useMemo(
    () =>
      buildDdlRunnerSnippet({
        origin: effectiveOrigin,
        imageTag: effectiveImageTag,
        runnerName: ddlRunnerName,
      }),
    [effectiveOrigin, effectiveImageTag, ddlRunnerName],
  );

  const prometheusYaml = useMemo(
    () =>
      buildPrometheusScrapeYaml({
        origin: effectiveOrigin,
        scrapeInterval,
      }),
    [effectiveOrigin, scrapeInterval],
  );

  const deploymentInvestigationEnv = useMemo(
    () => buildDeploymentInvestigationEnvSnippet(effectiveOrigin),
    [effectiveOrigin],
  );

  const localAiSnippets = useMemo(
    () => buildLocalAiSnippets(effectiveOrigin),
    [effectiveOrigin],
  );

  function invalidateMintState() {
    mintRequestSeqRef.current += 1;
    setMintedToken(null);
    setMinting(false);
    setMintError(null);
    setTokenCopied(false);
  }

  function handleTabChange(nextTab: OnboardingTabId) {
    if (nextTab === activeTab) return;
    invalidateMintState();
    setActiveTab(nextTab);
  }

  function handleOriginChange(nextValue: string) {
    setCustomOrigin(nextValue);
    invalidateMintState();
  }

  function handleResetOrigin() {
    setCustomOrigin(null);
    invalidateMintState();
  }

  function handleProviderChange(nextProvider: CloudHostProvider) {
    if (nextProvider !== cloudProvider) {
      invalidateMintState();
    }
    setCloudProvider(nextProvider);
    const nextRegion = defaultRegionForProvider(nextProvider);
    if (nextRegion) {
      setCloudRegion(nextRegion);
    }
  }

  function handleK8sEnvChoiceChange(nextChoice: string) {
    const nextEnv =
      nextChoice === CUSTOM_ENV_VALUE ? k8sCustomEnv : nextChoice;
    if (
      !scopesEqual(
        requiredScopesForCollector("k8s", nextEnv),
        k8sRequiredScopes,
      )
    ) {
      invalidateMintState();
    }
    setK8sEnvChoice(nextChoice);
  }

  function handleK8sCustomEnvChange(nextValue: string) {
    if (
      !scopesEqual(
        requiredScopesForCollector("k8s", nextValue),
        k8sRequiredScopes,
      )
    ) {
      invalidateMintState();
    }
    setK8sCustomEnv(nextValue);
  }

  function handleCloudEnvChoiceChange(nextChoice: string) {
    const nextEnv =
      nextChoice === CUSTOM_ENV_VALUE ? cloudCustomEnv : nextChoice;
    if (
      !scopesEqual(
        requiredScopesForCollector(cloudProvider, nextEnv),
        cloudRequiredScopes,
      )
    ) {
      invalidateMintState();
    }
    setCloudEnvChoice(nextChoice);
  }

  function handleCloudCustomEnvChange(nextValue: string) {
    if (
      !scopesEqual(
        requiredScopesForCollector(cloudProvider, nextValue),
        cloudRequiredScopes,
      )
    ) {
      invalidateMintState();
    }
    setCloudCustomEnv(nextValue);
  }

  async function handleMintScopedToken(
    tab: MintableTabId,
    provider: CloudHostProvider | null,
    scopes: readonly OnboardingMintScope[],
    defaultPrefix: string,
  ) {
    if (
      isAdmin !== true ||
      !isOriginMatchingIssuer ||
      issuingOrigin === null ||
      minting
    ) {
      return;
    }
    const requestSeq = mintRequestSeqRef.current + 1;
    mintRequestSeqRef.current = requestSeq;
    setMintError(null);
    setMinting(true);
    const suffix = Date.now().toString(36).slice(-5);
    const requestedName =
      mintPrincipalName.trim() || `${defaultPrefix}-${suffix}`;
    try {
      const issued = await createMachinePrincipal({
        name: requestedName,
        scopes: [...scopes],
      });
      if (mintRequestSeqRef.current !== requestSeq) return;
      setMintedToken({
        tab,
        provider,
        origin: issuingOrigin,
        principalId: issued.principal.id,
        principalName: issued.principal.name,
        scopes: [...scopes],
        secret: issued.secret,
        expiresAt: issued.credential.expiresAt,
      });
      setTokenCopied(false);
    } catch (err) {
      if (mintRequestSeqRef.current !== requestSeq) return;
      setMintError(
        err instanceof ApiError
          ? controlledErrorCopy(tErrors, err)
          : tErrors("unexpected"),
      );
    } finally {
      if (mintRequestSeqRef.current === requestSeq) {
        setMinting(false);
      }
    }
  }

  async function handleCopyMintedToken() {
    if (!mintedToken) return;
    const ok = await copyToClipboard(mintedToken.secret);
    if (ok) {
      setTokenCopied(true);
      if (tokenCopyTimerRef.current) clearTimeout(tokenCopyTimerRef.current);
      tokenCopyTimerRef.current = setTimeout(() => setTokenCopied(false), 2000);
    }
  }

  function handleClearMintedToken() {
    invalidateMintState();
  }

  function renderEnvironmentSelector(params: {
    prefix: "k8s" | "cloud";
    label: string;
    selectValue: string;
    customValue: string;
    onSelectChange: (nextChoice: string) => void;
    onCustomChange: (nextValue: string) => void;
  }) {
    const {
      prefix,
      label,
      selectValue,
      customValue,
      onSelectChange,
      onCustomChange,
    } = params;
    const selectedEnv = environments.find(
      (env) => String(env.id) === selectValue,
    );
    const inputId = `onboarding-${prefix}-env`;

    return (
      <div className="space-y-1">
        <label htmlFor={inputId} className="text-xs font-medium text-foreground">
          {label}
        </label>
        {environments.length > 0 ? (
          <div className="space-y-1.5">
            <Select
              value={selectValue}
              onValueChange={(value) => {
                if (value) {
                  onSelectChange(value);
                }
              }}
            >
              <SelectTrigger
                id={selectValue === CUSTOM_ENV_VALUE ? undefined : inputId}
                data-testid={`onboarding-${prefix}-env-select`}
                className="h-8 w-full text-xs"
              >
                <SelectValue placeholder={t("environmentField.selectPlaceholder")}>
                  {selectValue === CUSTOM_ENV_VALUE
                    ? t("environmentField.customOption")
                    : selectedEnv
                      ? `${selectedEnv.name} (#${selectedEnv.id})`
                      : selectValue}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {environments.map((env) => (
                  <SelectItem
                    key={env.id}
                    value={String(env.id)}
                    data-testid={`onboarding-${prefix}-env-option-${env.id}`}
                  >
                    {env.name} ({env.slug} · #{env.id})
                  </SelectItem>
                ))}
                <SelectItem
                  value={CUSTOM_ENV_VALUE}
                  data-testid={`onboarding-${prefix}-env-option-custom`}
                >
                  {t("environmentField.customOption")}
                </SelectItem>
              </SelectContent>
            </Select>
            {selectValue === CUSTOM_ENV_VALUE ? (
              <Input
                id={inputId}
                data-testid={`onboarding-${prefix}-env`}
                value={customValue}
                onChange={(e) => onCustomChange(e.target.value)}
                placeholder={t("environmentField.customPlaceholder")}
                className="h-8 font-mono text-xs"
              />
            ) : null}
          </div>
        ) : (
          <Input
            id={inputId}
            data-testid={`onboarding-${prefix}-env`}
            value={customValue}
            onChange={(e) => onCustomChange(e.target.value)}
            placeholder={t("environmentField.customPlaceholder")}
            className="h-8 font-mono text-xs"
          />
        )}
      </div>
    );
  }

  function renderEnvironmentScopeHint(
    prefix: "k8s" | "cloud",
    environmentValue: string,
  ) {
    const isNumeric = isPositiveNumericEnvironmentId(environmentValue);
    if (isNumeric) {
      return (
        <p
          data-testid={`onboarding-${prefix}-env-scope-note`}
          data-mode="numeric"
          className="text-xs text-muted-foreground"
        >
          {t("environmentField.numericSingleScopeHint", {
            id: environmentValue.trim(),
          })}
        </p>
      );
    }
    return (
      <div
        data-testid={`onboarding-${prefix}-env-scope-note`}
        data-mode="slug"
        className="flex items-start gap-2 rounded-md border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-950 dark:text-amber-200"
      >
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <p>
          {environments.length === 0
            ? t("environmentField.noEnvironmentsHint")
            : t("environmentField.slugDualScopeHint")}
        </p>
      </div>
    );
  }

  function renderScopedTokenBar(
    tab: MintableTabId,
    provider: CloudHostProvider | null,
    requiredScopes: readonly OnboardingMintScope[],
    defaultPrefix: string,
  ) {
    const matchingMintedToken =
      mintedToken !== null &&
      isOriginMatchingIssuer &&
      issuingOrigin !== null &&
      mintedToken.tab === tab &&
      mintedToken.provider === provider &&
      mintedToken.origin === issuingOrigin &&
      scopesEqual(mintedToken.scopes, requiredScopes)
        ? mintedToken
        : null;
    const isCatalogSync = requiredScopes.includes("inventory:catalog-sync");

    return (
      <div
        data-testid={`onboarding-token-bar-${requiredScopes.join("+")}`}
        className="space-y-3 rounded-lg border border-border bg-background/80 p-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
              <KeyRound className="size-4 text-primary" aria-hidden="true" />
              {t("tokenMint.title")}
              {requiredScopes.map((scope) => (
                <Badge
                  key={scope}
                  variant="outline"
                  className="font-mono text-[10px]"
                >
                  {scope}
                </Badge>
              ))}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("tokenMint.description")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={mintPrincipalName}
              onChange={(e) => setMintPrincipalName(e.target.value)}
              placeholder={t("tokenMint.namePlaceholder", {
                prefix: defaultPrefix,
              })}
              aria-label={t("tokenMint.nameLabel")}
              data-testid="onboarding-token-name-input"
              disabled={!isOriginMatchingIssuer}
              className="h-8 w-48 text-xs"
            />
            <Button
              type="button"
              size="sm"
              disabled={minting || !isOriginMatchingIssuer}
              data-testid="onboarding-mint-token-btn"
              onClick={() =>
                void handleMintScopedToken(
                  tab,
                  provider,
                  requiredScopes,
                  defaultPrefix,
                )
              }
            >
              <KeyRound className="mr-1.5 size-3.5" aria-hidden="true" />
              {minting ? t("tokenMint.creating") : t("tokenMint.createButton")}
            </Button>
          </div>
        </div>

        {!isOriginMatchingIssuer ? (
          <div
            data-testid="onboarding-origin-mismatch-note"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-950 dark:text-amber-200"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle
                className="mt-0.5 size-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>
                {!isOriginValid
                  ? t("tokenMint.originInvalidHint", {
                      issuingOrigin: issuingOrigin ?? DEFAULT_ONBOARDING_ORIGIN,
                    })
                  : t("tokenMint.originMismatchHint", {
                      issuingOrigin: issuingOrigin ?? DEFAULT_ONBOARDING_ORIGIN,
                      targetOrigin: parsedOrigin,
                    })}
              </span>
            </div>
            {issuingOrigin ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-testid="onboarding-reset-origin-btn"
                onClick={handleResetOrigin}
                className="h-7 shrink-0 text-xs"
              >
                {t("wizard.resetOrigin")}
              </Button>
            ) : null}
          </div>
        ) : null}

        {mintError ? (
          <p
            role="alert"
            data-testid="onboarding-mint-token-error"
            className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
          >
            {mintError}
          </p>
        ) : null}

        {matchingMintedToken ? (
          <div
            data-testid="onboarding-minted-token-banner"
            className="space-y-2 rounded-md border border-amber-500/45 bg-amber-500/10 p-3 text-xs text-amber-950 dark:text-amber-200"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <ShieldAlert
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <div className="space-y-0.5">
                  <p className="font-semibold">
                    {t("tokenMint.oneTimeTitle", {
                      name: matchingMintedToken.principalName,
                    })}
                  </p>
                  <p className="opacity-90">{t("tokenMint.injectedHint")}</p>
                  <p className="text-[11px] opacity-80">
                    {t("tokenMint.expiresAt", {
                      time: formatDateTime(matchingMintedToken.expiresAt, locale),
                    })}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="onboarding-copy-token-btn"
                  onClick={() => void handleCopyMintedToken()}
                  className="h-7 text-xs"
                >
                  {tokenCopied ? (
                    <Check className="mr-1 size-3" aria-hidden="true" />
                  ) : (
                    <Copy className="mr-1 size-3" aria-hidden="true" />
                  )}
                  {tokenCopied ? t("actions.copied") : t("tokenMint.copyToken")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="onboarding-clear-token-btn"
                  onClick={handleClearMintedToken}
                  className="h-7 text-xs"
                >
                  <Trash2 className="mr-1 size-3" aria-hidden="true" />
                  {t("tokenMint.clearToken")}
                </Button>
              </div>
            </div>
            <code
              data-testid="onboarding-minted-token-secret"
              className="block break-all rounded border border-amber-500/30 bg-background/80 px-2.5 py-1.5 font-mono text-[11px] text-foreground select-all"
            >
              {matchingMintedToken.secret}
            </code>

            {isCatalogSync ? (
              <div
                data-testid="onboarding-catalog-principal-binding"
                className="space-y-1.5 rounded border border-amber-500/35 bg-background/85 p-2.5 text-foreground"
              >
                <p className="font-semibold">
                  {t("tokenMint.catalogBindingTitle", {
                    principalId: matchingMintedToken.principalId,
                  })}
                </p>
                <p className="text-muted-foreground">
                  {t("tokenMint.catalogBindingHint")}
                </p>
                <code className="block rounded border border-border bg-muted/40 px-2 py-1 font-mono text-[11px] select-all">
                  {`CONTROLHUB_CATALOG_COLLECTOR_ID=${matchingMintedToken.principalId}`}
                </code>
                {summary?.runtimeFlags.catalogCollectorConfigured ? (
                  <p className="text-muted-foreground">
                    {t("tokenMint.catalogAlreadyConfiguredHint", {
                      principalId: matchingMintedToken.principalId,
                    })}{" "}
                    <Link
                      href="/settings/machine-principals"
                      className="font-medium text-primary underline-offset-2 hover:underline"
                    >
                      {t("tokenMint.managePrincipalsLink")}
                    </Link>
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  if (isAdmin === null) {
    return (
      <div
        aria-busy="true"
        data-testid="onboarding-loading-role"
        className="space-y-6"
      >
        <Skeleton className="h-10 w-72" />
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-36 w-full rounded-xl" />
          <Skeleton className="h-36 w-full rounded-xl" />
          <Skeleton className="h-36 w-full rounded-xl" />
        </div>
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    );
  }

  if (isAdmin === false) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow={t("eyebrow")}
          title={t("title")}
          description={t("description")}
          actions={
            <Link
              href="/settings"
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              {t("actions.backToSettings")}
            </Link>
          }
        />
        <div
          data-testid="onboarding-admin-guard"
          className="flex items-start gap-3 rounded-xl border border-border bg-card px-5 py-5 text-sm text-muted-foreground"
        >
          <Shield
            className="mt-0.5 size-5 shrink-0 text-primary"
            aria-hidden="true"
          />
          <div className="space-y-1">
            <p className="font-medium text-foreground">
              {t("adminGuard.title")}
            </p>
            <p>{t("adminGuard.description")}</p>
          </div>
        </div>
      </div>
    );
  }

  const tabs: readonly {
    id: OnboardingTabId;
    label: string;
    icon: typeof Server;
  }[] = [
    { id: "k8s", label: t("tabs.k8s.label"), icon: Server },
    { id: "cloudHost", label: t("tabs.cloudHost.label"), icon: Cloud },
    { id: "databases", label: t("tabs.databases.label"), icon: Database },
    {
      id: "observability",
      label: t("tabs.observability.label"),
      icon: Activity,
    },
    { id: "ssoIm", label: t("tabs.ssoIm.label"), icon: Users },
    { id: "localAi", label: t("tabs.localAi.label"), icon: Bot },
  ];

  const summaryErrorMessage = summaryQuery.isError
    ? summaryQuery.error instanceof ApiError
      ? controlledErrorCopy(tErrors, summaryQuery.error)
      : tErrors("unexpected")
    : null;

  return (
    <div className="space-y-6" data-testid="onboarding-wizard-page">
      <PageHeader
        eyebrow={t("eyebrow")}
        title={t("title")}
        description={t("description")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/settings"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-accent"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              {t("actions.backToSettings")}
            </Link>
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="onboarding-refresh-btn"
              disabled={summaryQuery.isFetching}
              onClick={() => void summaryQuery.refetch()}
            >
              <RefreshCw
                className={cn(
                  "mr-1.5 size-3.5",
                  summaryQuery.isFetching && "animate-spin",
                )}
                aria-hidden="true"
              />
              {t("actions.refresh")}
            </Button>
          </div>
        }
      />

      {/* Live Status Overview */}
      <DetailPanel
        title={t("overview.title")}
        description={t("overview.description")}
        actions={
          summary ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="secondary"
                data-testid="onboarding-server-version"
                className="font-mono text-xs"
              >
                {summary.serverVersion}
              </Badge>
              <Badge
                variant={
                  summary.environmentMode === "production"
                    ? "default"
                    : "outline"
                }
                data-testid="onboarding-environment-mode"
                className="font-mono text-xs"
              >
                {summary.environmentMode}
              </Badge>
            </div>
          ) : null
        }
      >
        {summaryQuery.isPending ? (
          <div className="space-y-4" data-testid="onboarding-summary-skeleton">
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-6 w-24 rounded-full" />
              <Skeleton className="h-6 w-24 rounded-full" />
              <Skeleton className="h-6 w-28 rounded-full" />
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
              <Skeleton className="h-32 w-full rounded-xl" />
              <Skeleton className="h-32 w-full rounded-xl" />
              <Skeleton className="h-32 w-full rounded-xl" />
            </div>
          </div>
        ) : summaryErrorMessage ? (
          <div
            role="alert"
            data-testid="onboarding-summary-error"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
          >
            <span>{summaryErrorMessage}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void summaryQuery.refetch()}
            >
              {t("actions.retry")}
            </Button>
          </div>
        ) : summary ? (
          <div className="space-y-4">
            <div
              className="flex flex-wrap items-center gap-2"
              data-testid="onboarding-runtime-flags"
            >
              {RUNTIME_FLAG_KEYS.map((flagKey) => {
                const enabled = summary.runtimeFlags[flagKey];
                return (
                  <span
                    key={flagKey}
                    data-testid={`onboarding-flag-${flagKey}`}
                    data-enabled={enabled ? "true" : "false"}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
                      enabled
                        ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                        : "border-border bg-muted/40 text-muted-foreground",
                    )}
                  >
                    {enabled ? (
                      <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <XCircle className="size-3.5 shrink-0 opacity-70" aria-hidden="true" />
                    )}
                    {t(`runtimeFlags.${flagKey}`)}
                  </span>
                );
              })}
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <Card size="sm" data-testid="onboarding-assets-card">
                <CardHeader>
                  <CardTitle className="flex items-center justify-between gap-2 text-sm">
                    <span>{t("overview.assetsCard.title")}</span>
                    <Badge variant="secondary" className="font-mono tabular-nums">
                      {summary.assets.totalActiveResources}
                    </Badge>
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {t("overview.assetsCard.description")}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                    {(
                      ["manual", "k8s", "cloud", "host", "git"] as const
                    ).map((originKey) => (
                      <div
                        key={originKey}
                        className="rounded-md border border-border bg-muted/25 px-2.5 py-1.5"
                      >
                        <p className="text-[11px] text-muted-foreground">
                          {t(`overview.assetsCard.origins.${originKey}`)}
                        </p>
                        <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                          {summary.assets.byOrigin[originKey]}
                        </p>
                      </div>
                    ))}
                    {summary.assets.byOrigin.other > 0 ? (
                      <div className="rounded-md border border-border bg-muted/25 px-2.5 py-1.5">
                        <p className="text-[11px] text-muted-foreground">
                          {t("overview.assetsCard.origins.other")}
                        </p>
                        <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                          {summary.assets.byOrigin.other}
                        </p>
                      </div>
                    ) : null}
                  </div>
                </CardContent>
              </Card>

              <Card size="sm" data-testid="onboarding-databases-card">
                <CardHeader>
                  <CardTitle className="flex items-center justify-between gap-2 text-sm">
                    <span>{t("overview.databasesCard.title")}</span>
                    <Badge variant="secondary" className="font-mono tabular-nums">
                      {summary.assets.activeDatabaseInstances}
                    </Badge>
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {t("overview.databasesCard.description")}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-md border border-border bg-muted/25 px-2.5 py-1.5">
                      <p className="text-[11px] text-muted-foreground">
                        {t("overview.databasesCard.readySqlTargets")}
                      </p>
                      <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                        {summary.assets.readySqlQueryTargets}
                      </p>
                    </div>
                    <div className="rounded-md border border-border bg-muted/25 px-2.5 py-1.5">
                      <p className="text-[11px] text-muted-foreground">
                        {t("overview.databasesCard.workbookEngines")}
                      </p>
                      <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                        {summary.assets.managedWorkbookEngines}
                      </p>
                    </div>
                    <div className="rounded-md border border-border bg-muted/25 px-2.5 py-1.5">
                      <p className="text-[11px] text-muted-foreground">
                        {t("overview.databasesCard.diagnosticTargets")}
                      </p>
                      <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                        {summary.assets.enabledDiagnosticTargets}
                      </p>
                    </div>
                    <div className="rounded-md border border-border bg-muted/25 px-2.5 py-1.5">
                      <p className="text-[11px] text-muted-foreground">
                        {t("overview.databasesCard.ddlRunners")}
                      </p>
                      <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                        {summary.integrations.activeDdlRunners}
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card size="sm" data-testid="onboarding-integrations-card">
                <CardHeader>
                  <CardTitle className="text-sm">
                    {t("overview.integrationsCard.title")}
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {t("overview.integrationsCard.description")}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                    {(
                      [
                        ["alerts", summary.integrations.activeAlertIntegrations],
                        ["imCallbacks", summary.integrations.activeImCallbacks],
                        ["webhooks", summary.integrations.activeWebhooks],
                        ["ddlRunners", summary.integrations.activeDdlRunners],
                        [
                          "machinePrincipals",
                          summary.integrations.activeMachinePrincipals,
                        ],
                        ["schedules", summary.integrations.activeSchedules],
                      ] as const
                    ).map(([metricKey, count]) => (
                      <div
                        key={metricKey}
                        className="rounded-md border border-border bg-muted/25 px-2.5 py-1.5"
                      >
                        <p className="truncate text-[11px] text-muted-foreground">
                          {t(`overview.integrationsCard.metrics.${metricKey}`)}
                        </p>
                        <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                          {count}
                        </p>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        ) : null}
      </DetailPanel>

      {/* Interactive Integration Wizard Tabs */}
      <DetailPanel
        title={t("wizard.title")}
        description={t("wizard.description")}
        actions={
          <div className="flex items-center gap-2">
            <label
              htmlFor="onboarding-origin-input"
              className="hidden text-xs text-muted-foreground sm:inline"
            >
              {t("wizard.originLabel")}
            </label>
            <Input
              id="onboarding-origin-input"
              data-testid="onboarding-origin-input"
              value={originInput}
              onChange={(e) => handleOriginChange(e.target.value)}
              placeholder="https://controlhub.example.com"
              className="h-8 w-56 font-mono text-xs sm:w-64"
            />
          </div>
        }
      >
        <div className="space-y-5">
          <div
            role="tablist"
            aria-label={t("wizard.tabsAriaLabel")}
            className="flex flex-wrap gap-1.5 border-b border-border pb-3"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-testid={`onboarding-tab-${tab.id}`}
                  onClick={() => handleTabChange(tab.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
                    selected
                      ? "border-primary/40 bg-primary/10 text-foreground"
                      : "border-transparent bg-muted/40 text-muted-foreground hover:border-border hover:bg-muted/70 hover:text-foreground",
                  )}
                >
                  <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Tab 1: Kubernetes */}
          {activeTab === "k8s" ? (
            <div
              role="tabpanel"
              data-testid="onboarding-panel-k8s"
              className="space-y-4"
            >
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div className="space-y-1">
                  <label
                    htmlFor="onboarding-k8s-namespace"
                    className="text-xs font-medium text-foreground"
                  >
                    {t("tabs.k8s.fields.namespace")}
                  </label>
                  <Input
                    id="onboarding-k8s-namespace"
                    data-testid="onboarding-k8s-namespace"
                    value={k8sNamespace}
                    onChange={(e) => setK8sNamespace(e.target.value)}
                    className="h-8 font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="onboarding-k8s-schedule"
                    className="text-xs font-medium text-foreground"
                  >
                    {t("tabs.k8s.fields.schedule")}
                  </label>
                  <Input
                    id="onboarding-k8s-schedule"
                    data-testid="onboarding-k8s-schedule"
                    value={k8sSchedule}
                    onChange={(e) => setK8sSchedule(e.target.value)}
                    className="h-8 font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="onboarding-k8s-cluster"
                    className="text-xs font-medium text-foreground"
                  >
                    {t("tabs.k8s.fields.clusterName")}
                  </label>
                  <Input
                    id="onboarding-k8s-cluster"
                    data-testid="onboarding-k8s-cluster"
                    value={k8sClusterName}
                    onChange={(e) => setK8sClusterName(e.target.value)}
                    className="h-8 font-mono text-xs"
                  />
                </div>
                {renderEnvironmentSelector({
                  prefix: "k8s",
                  label: t("tabs.k8s.fields.environment"),
                  selectValue: k8sEnvSelectValue,
                  customValue: k8sCustomEnv,
                  onSelectChange: handleK8sEnvChoiceChange,
                  onCustomChange: handleK8sCustomEnvChange,
                })}
                <div className="space-y-1">
                  <label
                    htmlFor="onboarding-k8s-image-tag"
                    className="text-xs font-medium text-foreground"
                  >
                    {t("tabs.k8s.fields.imageTag")}
                  </label>
                  <Input
                    id="onboarding-k8s-image-tag"
                    data-testid="onboarding-k8s-image-tag"
                    value={effectiveImageTag}
                    onChange={(e) => setCustomImageTag(e.target.value)}
                    className="h-8 font-mono text-xs"
                  />
                </div>
              </div>

              {renderEnvironmentScopeHint("k8s", k8sEnvironment)}

              {renderScopedTokenBar(
                "k8s",
                null,
                k8sRequiredScopes,
                "k8s-collector",
              )}

              <CodeSnippetBlock
                title={t("tabs.k8s.manifestTitle")}
                description={t("tabs.k8s.manifestDescription")}
                code={k8sManifest}
                copyLabel={t("actions.copy")}
                copiedLabel={t("actions.copied")}
                copyFailedLabel={t("actions.copyFailed")}
                testId="onboarding-k8s-yaml"
                copyTestId="onboarding-copy-k8s-yaml"
              />
            </div>
          ) : null}

          {/* Tab 2: Cloud & Host */}
          {activeTab === "cloudHost" ? (
            <div
              role="tabpanel"
              data-testid="onboarding-panel-cloudHost"
              className="space-y-4"
            >
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1">
                  <label
                    htmlFor="onboarding-cloud-provider"
                    className="text-xs font-medium text-foreground"
                  >
                    {t("tabs.cloudHost.fields.provider")}
                  </label>
                  <Select
                    value={cloudProvider}
                    onValueChange={(value) => {
                      if (value) {
                        handleProviderChange(value as CloudHostProvider);
                      }
                    }}
                  >
                    <SelectTrigger
                      id="onboarding-cloud-provider"
                      data-testid="onboarding-cloud-provider-select"
                      className="w-full"
                    >
                      <SelectValue>
                        {t(`tabs.cloudHost.providers.${cloudProvider}`)}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {CLOUD_PROVIDERS.map((provider) => (
                        <SelectItem
                          key={provider}
                          value={provider}
                          data-testid={`onboarding-cloud-provider-${provider}`}
                        >
                          {t(`tabs.cloudHost.providers.${provider}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {cloudProvider === "aws" ||
                cloudProvider === "aliyun" ||
                cloudProvider === "tencent" ? (
                  <>
                    <div className="space-y-1">
                      <label
                        htmlFor="onboarding-cloud-region"
                        className="text-xs font-medium text-foreground"
                      >
                        {t("tabs.cloudHost.fields.region")}
                      </label>
                      <Input
                        id="onboarding-cloud-region"
                        data-testid="onboarding-cloud-region"
                        value={cloudRegion}
                        onChange={(e) => setCloudRegion(e.target.value)}
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="onboarding-cloud-account"
                        className="text-xs font-medium text-foreground"
                      >
                        {t("tabs.cloudHost.fields.accountLabel")}
                      </label>
                      <Input
                        id="onboarding-cloud-account"
                        data-testid="onboarding-cloud-account"
                        value={cloudAccountLabel}
                        onChange={(e) => setCloudAccountLabel(e.target.value)}
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                  </>
                ) : null}

                {cloudProvider === "git" ? (
                  <div className="space-y-1 sm:col-span-2">
                    <label
                      htmlFor="onboarding-git-repo"
                      className="text-xs font-medium text-foreground"
                    >
                      {t("tabs.cloudHost.fields.repoPath")}
                    </label>
                    <Input
                      id="onboarding-git-repo"
                      data-testid="onboarding-git-repo"
                      value={gitRepoPath}
                      onChange={(e) => setGitRepoPath(e.target.value)}
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                ) : null}

                {cloudProvider !== "git"
                  ? renderEnvironmentSelector({
                      prefix: "cloud",
                      label: t("tabs.cloudHost.fields.environment"),
                      selectValue: cloudEnvSelectValue,
                      customValue: cloudCustomEnv,
                      onSelectChange: handleCloudEnvChoiceChange,
                      onCustomChange: handleCloudCustomEnvChange,
                    })
                  : null}
              </div>

              {cloudProvider !== "git"
                ? renderEnvironmentScopeHint("cloud", cloudEnvironment)
                : null}

              {cloudProvider === "git" ? (
                <div className="space-y-2">
                  <p
                    data-testid="onboarding-git-ref-note"
                    className="text-xs text-muted-foreground"
                  >
                    {t("tabs.cloudHost.gitLocalRefHint")}
                  </p>
                  {summary?.runtimeFlags.catalogCollectorConfigured ? (
                    <p
                      data-testid="onboarding-git-existing-principal-note"
                      className="text-xs text-muted-foreground"
                    >
                      {t("tabs.cloudHost.gitExistingPrincipalHint")}{" "}
                      <Link
                        href="/settings/machine-principals"
                        className="font-medium text-primary underline-offset-2 hover:underline"
                      >
                        {t("tokenMint.managePrincipalsLink")}
                      </Link>
                    </p>
                  ) : null}
                  {isHttpOrigin ? (
                    <div
                      data-testid="onboarding-git-http-warning"
                      className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-950 dark:text-amber-200"
                    >
                      <AlertTriangle
                        className="mt-0.5 size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{t("tabs.cloudHost.gitHttpWarning")}</span>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {renderScopedTokenBar(
                "cloudHost",
                cloudProvider,
                cloudSnippet.requiredScopes,
                cloudProvider === "git"
                  ? "git-catalog-sync"
                  : `${cloudProvider}-collector`,
              )}

              <CodeSnippetBlock
                title={t("tabs.cloudHost.cliTitle")}
                description={t("tabs.cloudHost.cliDescription")}
                code={cloudSnippet.cliCommand}
                copyLabel={t("actions.copy")}
                copiedLabel={t("actions.copied")}
                copyFailedLabel={t("actions.copyFailed")}
                testId="onboarding-cloud-cli"
                copyTestId="onboarding-copy-cloud-cli"
              />

              <CodeSnippetBlock
                title={t("tabs.cloudHost.scheduleTitle")}
                description={t("tabs.cloudHost.scheduleDescription")}
                code={cloudSnippet.scheduleSnippet}
                copyLabel={t("actions.copy")}
                copiedLabel={t("actions.copied")}
                copyFailedLabel={t("actions.copyFailed")}
                testId="onboarding-cloud-schedule"
                copyTestId="onboarding-copy-cloud-schedule"
              />
            </div>
          ) : null}

          {/* Tab 3: Databases & DDL Runner */}
          {activeTab === "databases" ? (
            <div
              role="tabpanel"
              data-testid="onboarding-panel-databases"
              className="space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/25 bg-primary/5 px-4 py-3.5">
                <div className="min-w-0 space-y-1">
                  <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                    <Sparkles
                      className="size-4 text-primary"
                      aria-hidden="true"
                    />
                    {t("tabs.databases.hubTitle")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("tabs.databases.hubDescription")}
                  </p>
                </div>
                <DBOnboardingHubTrigger />
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(
                  [
                    {
                      key: "databases",
                      href: "/databases",
                      hasCount: true,
                      count: summary?.assets.activeDatabaseInstances,
                    },
                    {
                      key: "queryCredentials",
                      href: "/settings/query-credentials",
                      hasCount: true,
                      count: summary?.assets.readySqlQueryTargets,
                    },
                    {
                      key: "workbookEngines",
                      href: "/settings/workbook-engines",
                      hasCount: true,
                      count: summary?.assets.managedWorkbookEngines,
                    },
                    {
                      key: "dbDiagnostics",
                      href: "/settings/db-diagnostics",
                      hasCount: true,
                      count: summary?.assets.enabledDiagnosticTargets,
                    },
                    {
                      key: "piiDiscovery",
                      href: "/databases/dictionary?tab=pii",
                      hasCount: false,
                      count: undefined,
                    },
                    {
                      key: "dbExecution",
                      href: "/settings/db-execution",
                      hasCount: true,
                      count: summary?.integrations.activeDdlRunners,
                    },
                  ] as const
                ).map((item) => (
                  <Link
                    key={item.key}
                    href={item.href}
                    data-testid={`onboarding-db-link-${item.key}`}
                    className="group flex flex-col justify-between gap-2 rounded-lg border border-border bg-background p-3.5 transition-colors hover:border-primary/40 hover:bg-accent/40"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">
                        {t(`tabs.databases.links.${item.key}.title`)}
                      </span>
                      {item.hasCount ? (
                        summaryStatus === "ready" &&
                        typeof item.count === "number" ? (
                          <Badge
                            variant="secondary"
                            data-testid={`onboarding-db-count-${item.key}`}
                            data-status="ready"
                            className="font-mono text-[11px] tabular-nums"
                          >
                            {item.count}
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            data-testid={`onboarding-db-count-${item.key}`}
                            data-status={summaryStatus}
                            title={
                              summaryStatus === "loading"
                                ? t("status.loading")
                                : t("status.unavailable")
                            }
                            className="font-mono text-[11px] text-muted-foreground"
                          >
                            —
                          </Badge>
                        )
                      ) : (
                        <ExternalLink
                          className="size-3.5 text-muted-foreground group-hover:text-primary"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t(`tabs.databases.links.${item.key}.description`)}
                    </p>
                  </Link>
                ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label
                    htmlFor="onboarding-ddl-runner-name"
                    className="text-xs font-medium text-foreground"
                  >
                    {t("tabs.databases.runnerNameLabel")}
                  </label>
                  <Input
                    id="onboarding-ddl-runner-name"
                    data-testid="onboarding-ddl-runner-name"
                    value={ddlRunnerName}
                    onChange={(e) => setDdlRunnerName(e.target.value)}
                    className="h-8 font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="onboarding-ddl-runner-tag"
                    className="text-xs font-medium text-foreground"
                  >
                    {t("tabs.k8s.fields.imageTag")}
                  </label>
                  <Input
                    id="onboarding-ddl-runner-tag"
                    value={effectiveImageTag}
                    onChange={(e) => setCustomImageTag(e.target.value)}
                    className="h-8 font-mono text-xs"
                  />
                </div>
              </div>

              {isHttpOrigin ? (
                <div
                  data-testid="onboarding-ddl-http-warning"
                  className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-950 dark:text-amber-200"
                >
                  <AlertTriangle
                    className="mt-0.5 size-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{t("tabs.databases.ddlHttpWarning")}</span>
                </div>
              ) : null}

              <CodeSnippetBlock
                title={t("tabs.databases.ddlRunnerTitle")}
                description={t("tabs.databases.ddlRunnerDescription")}
                code={ddlRunnerSnippet}
                copyLabel={t("actions.copy")}
                copiedLabel={t("actions.copied")}
                copyFailedLabel={t("actions.copyFailed")}
                testId="onboarding-ddl-runner-snippet"
                copyTestId="onboarding-copy-ddl-runner"
              />
            </div>
          ) : null}

          {/* Tab 4: Prometheus & Alerts */}
          {activeTab === "observability" ? (
            <div
              role="tabpanel"
              data-testid="onboarding-panel-observability"
              className="space-y-4"
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-border bg-background p-3.5">
                  <p className="text-xs text-muted-foreground">
                    {t("tabs.observability.metricsStatusLabel")}
                  </p>
                  <p
                    data-testid="onboarding-obs-metrics-status"
                    data-status={summaryStatus}
                    className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-foreground"
                  >
                    {summary ? (
                      <>
                        {summary.runtimeFlags.metricsEnabled ? (
                          <CheckCircle2
                            className="size-4 text-emerald-600 dark:text-emerald-400"
                            aria-hidden="true"
                          />
                        ) : (
                          <XCircle
                            className="size-4 text-muted-foreground"
                            aria-hidden="true"
                          />
                        )}
                        {summary.runtimeFlags.metricsEnabled
                          ? t("status.enabled")
                          : t("status.disabled")}
                      </>
                    ) : (
                      <span className="text-muted-foreground">
                        —{" "}
                        {summaryStatus === "loading"
                          ? t("status.loading")
                          : t("status.unavailable")}
                      </span>
                    )}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-background p-3.5">
                  <p className="text-xs text-muted-foreground">
                    {t("tabs.observability.alertIntegrationsLabel")}
                  </p>
                  <p
                    data-testid="onboarding-obs-alerts-count"
                    data-status={summaryStatus}
                    className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground"
                  >
                    {summary ? (
                      summary.integrations.activeAlertIntegrations
                    ) : (
                      <span className="font-sans text-muted-foreground">
                        —{" "}
                        {summaryStatus === "loading"
                          ? t("status.loading")
                          : t("status.unavailable")}
                      </span>
                    )}
                  </p>
                </div>
                <div className="rounded-lg border border-border bg-background p-3.5">
                  <p className="text-xs text-muted-foreground">
                    {t("tabs.observability.deploymentInvestigationLabel")}
                  </p>
                  <p
                    data-testid="onboarding-obs-investigation-status"
                    data-status={summaryStatus}
                    className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-foreground"
                  >
                    {summary ? (
                      <>
                        {summary.runtimeFlags.deploymentInvestigation ? (
                          <CheckCircle2
                            className="size-4 text-emerald-600 dark:text-emerald-400"
                            aria-hidden="true"
                          />
                        ) : (
                          <XCircle
                            className="size-4 text-muted-foreground"
                            aria-hidden="true"
                          />
                        )}
                        {summary.runtimeFlags.deploymentInvestigation
                          ? t("status.enabled")
                          : t("status.disabled")}
                      </>
                    ) : (
                      <span className="text-muted-foreground">
                        —{" "}
                        {summaryStatus === "loading"
                          ? t("status.loading")
                          : t("status.unavailable")}
                      </span>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="onboarding-scrape-interval"
                    className="text-xs font-medium text-foreground"
                  >
                    {t("tabs.observability.scrapeIntervalLabel")}
                  </label>
                  <Input
                    id="onboarding-scrape-interval"
                    data-testid="onboarding-scrape-interval"
                    value={scrapeInterval}
                    onChange={(e) => setScrapeInterval(e.target.value)}
                    className="h-8 w-36 font-mono text-xs"
                  />
                </div>
                <Link
                  href="/settings/alert-integrations"
                  data-testid="onboarding-alert-integrations-link"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-accent"
                >
                  <BellRing className="size-3.5 text-primary" aria-hidden="true" />
                  {t("tabs.observability.openAlertIntegrations")}
                  <ExternalLink className="size-3" aria-hidden="true" />
                </Link>
              </div>

              <CodeSnippetBlock
                title={t("tabs.observability.prometheusTitle")}
                description={t("tabs.observability.prometheusDescription")}
                code={prometheusYaml}
                copyLabel={t("actions.copy")}
                copiedLabel={t("actions.copied")}
                copyFailedLabel={t("actions.copyFailed")}
                testId="onboarding-prometheus-yaml"
                copyTestId="onboarding-copy-prometheus"
              />

              <CodeSnippetBlock
                title={t("tabs.observability.investigationTitle")}
                description={t("tabs.observability.investigationDescription")}
                code={deploymentInvestigationEnv}
                copyLabel={t("actions.copy")}
                copiedLabel={t("actions.copied")}
                copyFailedLabel={t("actions.copyFailed")}
                testId="onboarding-investigation-env"
                copyTestId="onboarding-copy-investigation"
              />
            </div>
          ) : null}

          {/* Tab 5: SSO & IM Approvals */}
          {activeTab === "ssoIm" ? (
            <div
              role="tabpanel"
              data-testid="onboarding-panel-ssoIm"
              className="space-y-4"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    {
                      key: "security",
                      href: "/settings/security",
                      badge: summary
                        ? summary.runtimeFlags.oidcConfigured
                          ? t("status.configured")
                          : t("status.notConfigured")
                        : summaryStatus === "loading"
                          ? t("status.loading")
                          : t("status.unavailable"),
                      active: Boolean(summary?.runtimeFlags.oidcConfigured),
                    },
                    {
                      key: "imCallbacks",
                      href: "/settings/im-callbacks",
                      badge: summary
                        ? String(summary.integrations.activeImCallbacks)
                        : "—",
                      active:
                        summary !== undefined &&
                        summary.integrations.activeImCallbacks > 0,
                    },
                    {
                      key: "webhooks",
                      href: "/settings/webhooks",
                      badge: summary
                        ? String(summary.integrations.activeWebhooks)
                        : "—",
                      active:
                        summary !== undefined &&
                        summary.integrations.activeWebhooks > 0,
                    },
                    {
                      key: "schedules",
                      href: "/schedules",
                      badge: summary
                        ? String(summary.integrations.activeSchedules)
                        : "—",
                      active:
                        summary !== undefined &&
                        Boolean(summary.runtimeFlags.builtinScheduler) &&
                        summary.integrations.activeSchedules > 0,
                    },
                  ] as const
                ).map((card) => (
                  <Link
                    key={card.key}
                    href={card.href}
                    data-testid={`onboarding-sso-link-${card.key}`}
                    className="group flex flex-col justify-between gap-2 rounded-lg border border-border bg-background p-4 transition-colors hover:border-primary/40 hover:bg-accent/40"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">
                        {t(`tabs.ssoIm.cards.${card.key}.title`)}
                      </span>
                      <Badge
                        variant={card.active ? "secondary" : "outline"}
                        data-testid={`onboarding-sso-badge-${card.key}`}
                        data-status={summaryStatus}
                        title={
                          summaryStatus === "ready"
                            ? undefined
                            : summaryStatus === "loading"
                              ? t("status.loading")
                              : t("status.unavailable")
                        }
                        className="font-mono text-[11px]"
                      >
                        {card.badge}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t(`tabs.ssoIm.cards.${card.key}.description`)}
                    </p>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                      {t(`tabs.ssoIm.cards.${card.key}.action`)}
                      <ExternalLink className="size-3" aria-hidden="true" />
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          {/* Tab 6: Local AI (BYOA Bridge + MCP) */}
          {activeTab === "localAi" ? (
            <div
              role="tabpanel"
              data-testid="onboarding-panel-localAi"
              className="space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background p-4">
                <div className="min-w-0 space-y-1">
                  <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                    <Rocket
                      className="size-4 text-primary"
                      aria-hidden="true"
                    />
                    {t("tabs.localAi.byoaTitle")}
                    <Badge
                      variant="outline"
                      data-testid="onboarding-local-ai-personal-tokens-badge"
                      data-status={summaryStatus}
                      className="text-[10px]"
                    >
                      {summary
                        ? summary.runtimeFlags.personalQueryTokens
                          ? t("tabs.localAi.personalTokensOn")
                          : t("tabs.localAi.personalTokensOff")
                        : summaryStatus === "loading"
                          ? t("tabs.localAi.personalTokensLoading")
                          : t("tabs.localAi.personalTokensUnavailable")}
                    </Badge>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("tabs.localAi.byoaDescription")}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    data-testid="onboarding-open-byoa-btn"
                    onClick={() => {
                      window.dispatchEvent(
                        new CustomEvent(OPEN_BYOA_SETTINGS_EVENT),
                      );
                    }}
                  >
                    <Bot className="mr-1.5 size-3.5" aria-hidden="true" />
                    {t("tabs.localAi.openAiSettings")}
                  </Button>
                  <Link
                    href="/settings/machine-principals"
                    data-testid="onboarding-mcp-tokens-link"
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-accent"
                  >
                    <KeyRound className="size-3.5 text-primary" aria-hidden="true" />
                    {t("tabs.localAi.manageMcpTokens")}
                  </Link>
                </div>
              </div>

              <CodeSnippetBlock
                title={t("tabs.localAi.unixTitle")}
                description={t("tabs.localAi.unixDescription")}
                code={localAiSnippets.unixOneLiner}
                copyLabel={t("actions.copy")}
                copiedLabel={t("actions.copied")}
                copyFailedLabel={t("actions.copyFailed")}
                testId="onboarding-local-ai-unix"
                copyTestId="onboarding-copy-local-ai-unix"
              />

              <CodeSnippetBlock
                title={t("tabs.localAi.windowsTitle")}
                description={t("tabs.localAi.windowsDescription")}
                code={localAiSnippets.windowsOneLiner}
                copyLabel={t("actions.copy")}
                copiedLabel={t("actions.copied")}
                copyFailedLabel={t("actions.copyFailed")}
                testId="onboarding-local-ai-windows"
                copyTestId="onboarding-copy-local-ai-windows"
              />
            </div>
          ) : null}
        </div>
      </DetailPanel>
    </div>
  );
}
