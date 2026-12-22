export type OnboardingRuntimeFlags = {
  pgHttpEntries: boolean;
  metricsEnabled: boolean;
  deploymentInvestigation: boolean;
  builtinScheduler: boolean;
  personalQueryTokens: boolean;
  catalogCollectorConfigured: boolean;
  oidcConfigured: boolean;
};

export type OnboardingAssetsByOrigin = {
  manual: number;
  k8s: number;
  cloud: number;
  host: number;
  git: number;
  other: number;
};

export type OnboardingAssetsSummary = {
  totalActiveResources: number;
  byOrigin: OnboardingAssetsByOrigin;
  activeDatabaseInstances: number;
  readySqlQueryTargets: number;
  managedWorkbookEngines: number;
  enabledDiagnosticTargets: number;
};

export type OnboardingIntegrationsSummary = {
  activeAlertIntegrations: number;
  activeImCallbacks: number;
  activeWebhooks: number;
  activeDdlRunners: number;
  activeMachinePrincipals: number;
  activeSchedules: number;
};

export type OnboardingEnvironmentMode = "production" | "nonproduction";

export type OnboardingSummaryResponse = {
  serverVersion: string;
  environmentMode: OnboardingEnvironmentMode;
  runtimeFlags: OnboardingRuntimeFlags;
  assets: OnboardingAssetsSummary;
  integrations: OnboardingIntegrationsSummary;
};
