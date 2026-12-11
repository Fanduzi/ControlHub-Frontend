"use client";

import type { ComponentType } from "react";
import {
  BellRing,
  Boxes,
  Building2,
  Check,
  Cloud,
  GitBranch,
  GitMerge,
  Hash,
  MessageSquare,
  Radar,
  Rocket,
  Send,
  Server,
  UserPen,
  Webhook,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type ProviderBadgeSize = "sm" | "md";

export type ImProvider = "slack" | "feishu" | "wecom" | "dingtalk";

export type CiProvider = "github_actions" | "gitlab_ci" | "argocd" | "generic";

export type DiscoverySource =
  | "k8s"
  | "host"
  | "cloud"
  | "collector"
  | "manual";

export type CloudVendor = "aws" | "aliyun" | "tencent";

export type CloudDiscoveryProvider = DiscoverySource | CloudVendor;

export type ImProviderBadgeProps = {
  provider: ImProvider | (string & {});
  /** Optional external IM handle or user identifier (e.g. `@oncall` or `ou_123`). */
  identityLabel?: string | null;
  /** Marks an admin-verified IM identity binding. */
  verified?: boolean;
  size?: ProviderBadgeSize;
  showIcon?: boolean;
  className?: string;
  testId?: string;
};

export type CiProviderBadgeProps = {
  provider: CiProvider | (string & {});
  size?: ProviderBadgeSize;
  showIcon?: boolean;
  className?: string;
  testId?: string;
};

export type CloudProviderBadgeProps = {
  /** Discovery source (`k8s`, `host`, `cloud`, `collector`, `manual`) or cloud vendor (`aws`, `aliyun`, `tencent`). */
  source: CloudDiscoveryProvider | (string & {});
  /** Optional cloud vendor (`aws`, `aliyun`, `tencent`) when `source="cloud"`. */
  vendor?: CloudVendor | (string & {}) | null;
  size?: ProviderBadgeSize;
  showIcon?: boolean;
  className?: string;
  testId?: string;
};

type IconComponent = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

type BadgeStyleSpec = {
  className: string;
  icon: IconComponent;
};

const SIZE_CLASSES: Record<ProviderBadgeSize, string> = {
  sm: "h-5 rounded-md px-2 py-0.5 text-[11px]",
  md: "h-6 rounded-md px-2.5 py-0.5 text-xs",
};

const KNOWN_IM_PROVIDERS = new Set<ImProvider>([
  "slack",
  "feishu",
  "wecom",
  "dingtalk",
]);

const IM_PROVIDER_STYLES: Record<ImProvider, BadgeStyleSpec> = {
  slack: {
    className:
      "border-fuchsia-500/35 bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-300",
    icon: Hash,
  },
  feishu: {
    className:
      "border-cyan-500/40 bg-cyan-500/10 text-cyan-800 dark:text-cyan-300",
    icon: Send,
  },
  wecom: {
    className:
      "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300",
    icon: Building2,
  },
  dingtalk: {
    className:
      "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300",
    icon: BellRing,
  },
};

const KNOWN_CI_PROVIDERS = new Set<CiProvider>([
  "github_actions",
  "gitlab_ci",
  "argocd",
  "generic",
]);

const CI_PROVIDER_STYLES: Record<CiProvider, BadgeStyleSpec> = {
  github_actions: {
    className:
      "border-slate-500/40 bg-slate-500/10 text-slate-700 dark:text-slate-300",
    icon: GitBranch,
  },
  gitlab_ci: {
    className:
      "border-orange-500/45 bg-orange-500/10 text-orange-800 dark:text-orange-300",
    icon: GitMerge,
  },
  argocd: {
    className:
      "border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
    icon: Rocket,
  },
  generic: {
    className: "border-border bg-muted text-muted-foreground",
    icon: Webhook,
  },
};

const KNOWN_DISCOVERY_SOURCES = new Set<DiscoverySource>([
  "k8s",
  "host",
  "cloud",
  "collector",
  "manual",
]);

const KNOWN_CLOUD_VENDORS = new Set<CloudVendor>([
  "aws",
  "aliyun",
  "tencent",
]);

const DISCOVERY_SOURCE_STYLES: Record<DiscoverySource, BadgeStyleSpec> = {
  k8s: {
    className:
      "border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
    icon: Boxes,
  },
  host: {
    className:
      "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    icon: Server,
  },
  cloud: {
    className:
      "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300",
    icon: Cloud,
  },
  collector: {
    className:
      "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300",
    icon: Radar,
  },
  manual: {
    className: "border-border bg-muted text-muted-foreground",
    icon: UserPen,
  },
};

const CLOUD_VENDOR_STYLES: Record<CloudVendor, string> = {
  aws: "border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300",
  aliyun:
    "border-orange-500/45 bg-orange-500/12 text-orange-800 dark:text-orange-300",
  tencent:
    "border-blue-500/45 bg-blue-500/12 text-blue-700 dark:text-blue-300",
};

const FALLBACK_STYLE = "border-border bg-muted text-muted-foreground";

function normalizeProviderKey(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function formatFallbackLabel(value: string): string {
  const cleaned = value.trim();
  if (!cleaned) return "—";
  return cleaned.replaceAll("_", " ");
}

/** Accessible badge for enterprise IM providers (`slack`, `feishu`, `wecom`, `dingtalk`). */
export function ImProviderBadge({
  provider,
  identityLabel,
  verified = false,
  size = "sm",
  showIcon = true,
  className,
  testId,
}: ImProviderBadgeProps) {
  const t = useTranslations("ops.providers");
  const normalized = normalizeProviderKey(provider);
  const isKnown = KNOWN_IM_PROVIDERS.has(normalized as ImProvider);
  const spec = isKnown
    ? IM_PROVIDER_STYLES[normalized as ImProvider]
    : { className: FALLBACK_STYLE, icon: MessageSquare };
  const Icon = spec.icon;
  const label = isKnown
    ? t(`im.${normalized as ImProvider}`)
    : formatFallbackLabel(provider);
  const trimmedIdentity = identityLabel?.trim() || null;

  const baseAriaLabel = trimmedIdentity
    ? t("imIdentityAria", { label, identity: trimmedIdentity })
    : t("imAria", { label });
  const ariaLabel = verified
    ? `${baseAriaLabel} (${t("verifiedLabel")})`
    : baseAriaLabel;

  return (
    <Badge
      variant="outline"
      role="img"
      aria-label={ariaLabel}
      data-testid={testId ?? `im-provider-badge-${normalized || "unknown"}`}
      data-provider={normalized || "unknown"}
      data-verified={verified ? "true" : undefined}
      className={cn(
        "gap-1 font-medium",
        SIZE_CLASSES[size],
        spec.className,
        className,
      )}
    >
      {showIcon ? <Icon className="size-3 shrink-0" aria-hidden={true} /> : null}
      <span>{label}</span>
      {trimmedIdentity ? (
        <span className="font-mono text-[10px] opacity-85">
          {trimmedIdentity}
        </span>
      ) : null}
      {verified ? (
        <Check
          className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400"
          aria-hidden={true}
        />
      ) : null}
    </Badge>
  );
}

/** Accessible badge for CI/CD integration providers (`github_actions`, `gitlab_ci`, `argocd`, `generic`). */
export function CiProviderBadge({
  provider,
  size = "sm",
  showIcon = true,
  className,
  testId,
}: CiProviderBadgeProps) {
  const t = useTranslations("ops.providers");
  const normalized = normalizeProviderKey(provider);
  const isKnown = KNOWN_CI_PROVIDERS.has(normalized as CiProvider);
  const spec = isKnown
    ? CI_PROVIDER_STYLES[normalized as CiProvider]
    : { className: FALLBACK_STYLE, icon: Webhook };
  const Icon = spec.icon;
  const label = isKnown
    ? t(`ci.${normalized as CiProvider}`)
    : formatFallbackLabel(provider);

  return (
    <Badge
      variant="outline"
      role="img"
      aria-label={t("ciAria", { label })}
      data-testid={testId ?? `ci-provider-badge-${normalized || "unknown"}`}
      data-provider={normalized || "unknown"}
      className={cn(
        "gap-1 font-medium",
        SIZE_CLASSES[size],
        spec.className,
        className,
      )}
    >
      {showIcon ? <Icon className="size-3 shrink-0" aria-hidden={true} /> : null}
      <span>{label}</span>
    </Badge>
  );
}

/**
 * Accessible badge for Auto-Discovery & Cloud sources:
 * `k8s`, `host`, `cloud` (with optional `aws` / `aliyun` / `tencent` vendor),
 * `collector`, and `manual`.
 */
export function CloudProviderBadge({
  source,
  vendor,
  size = "sm",
  showIcon = true,
  className,
  testId,
}: CloudProviderBadgeProps) {
  const t = useTranslations("ops.providers");
  const normalizedSource = normalizeProviderKey(source);
  const normalizedVendor = normalizeProviderKey(vendor);

  const directVendor = KNOWN_CLOUD_VENDORS.has(normalizedSource as CloudVendor)
    ? (normalizedSource as CloudVendor)
    : null;
  const effectiveSource: string = directVendor
    ? "cloud"
    : normalizedSource || "unknown";
  const effectiveVendor: string | null =
    directVendor ?? (normalizedVendor || null);

  const isKnownSource = KNOWN_DISCOVERY_SOURCES.has(
    effectiveSource as DiscoverySource,
  );
  const isKnownVendor =
    effectiveVendor !== null &&
    KNOWN_CLOUD_VENDORS.has(effectiveVendor as CloudVendor);

  const baseSpec = isKnownSource
    ? DISCOVERY_SOURCE_STYLES[effectiveSource as DiscoverySource]
    : { className: FALLBACK_STYLE, icon: Cloud };
  const Icon = baseSpec.icon;

  const styleClass =
    effectiveSource === "cloud" && isKnownVendor
      ? CLOUD_VENDOR_STYLES[effectiveVendor as CloudVendor]
      : baseSpec.className;

  const sourceLabel = isKnownSource
    ? t(`discovery.${effectiveSource as DiscoverySource}`)
    : formatFallbackLabel(source);
  const vendorLabel = effectiveVendor
    ? isKnownVendor
      ? t(`cloudVendors.${effectiveVendor as CloudVendor}`)
      : formatFallbackLabel(vendor ?? effectiveVendor)
    : null;

  const displayLabel = directVendor
    ? (vendorLabel ?? sourceLabel)
    : vendorLabel
      ? `${sourceLabel} · ${vendorLabel}`
      : sourceLabel;

  const defaultTestId = effectiveVendor
    ? `cloud-provider-badge-${effectiveSource}-${effectiveVendor}`
    : `cloud-provider-badge-${effectiveSource}`;

  return (
    <Badge
      variant="outline"
      role="img"
      aria-label={t("cloudAria", { label: displayLabel })}
      data-testid={testId ?? defaultTestId}
      data-source={effectiveSource}
      data-vendor={effectiveVendor ?? undefined}
      className={cn(
        "gap-1 font-medium",
        SIZE_CLASSES[size],
        styleClass,
        className,
      )}
    >
      {showIcon ? <Icon className="size-3 shrink-0" aria-hidden={true} /> : null}
      <span>{displayLabel}</span>
    </Badge>
  );
}
