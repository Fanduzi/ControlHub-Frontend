import fs from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { IntlProvider, type AbstractIntlMessages } from "use-intl";
import { describe, expect, it } from "vitest";

import {
  CiProviderBadge,
  CloudProviderBadge,
  ImProviderBadge,
  type CiProvider,
  type CloudVendor,
  type DiscoverySource,
  type ImProvider,
} from "@/components/ops/integration-provider-badges";
import type { AppLocale } from "@/i18n/locales";
import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";

const MESSAGES: Record<AppLocale, AbstractIntlMessages> = {
  en: en as unknown as AbstractIntlMessages,
  "zh-CN": zhCN as unknown as AbstractIntlMessages,
};

function renderWithIntl(ui: React.ReactElement, locale: AppLocale = "en") {
  return render(
    <IntlProvider locale={locale} messages={MESSAGES[locale]} timeZone="UTC">
      {ui}
    </IntlProvider>,
  );
}

describe("v1.4.0 ops primitives: ImProviderBadge, CiProviderBadge & CloudProviderBadge", () => {
  it("renders all IM providers in en and zh-CN with accessible labels and optional verified identity", () => {
    const providers: readonly ImProvider[] = [
      "slack",
      "feishu",
      "wecom",
      "dingtalk",
    ];

    const { rerender } = renderWithIntl(
      <div>
        {providers.map((provider) => (
          <ImProviderBadge key={provider} provider={provider} />
        ))}
        <ImProviderBadge
          provider="FEISHU"
          identityLabel="ou_ops_lead"
          verified
          testId="im-verified-feishu"
        />
        <ImProviderBadge provider="custom_im" testId="im-unknown" />
      </div>,
    );

    expect(screen.getByTestId("im-provider-badge-slack")).toHaveTextContent(
      "Slack",
    );
    expect(screen.getByTestId("im-provider-badge-feishu")).toHaveTextContent(
      "Feishu",
    );
    expect(screen.getByTestId("im-provider-badge-wecom")).toHaveTextContent(
      "WeCom",
    );
    expect(screen.getByTestId("im-provider-badge-dingtalk")).toHaveTextContent(
      "DingTalk",
    );

    const verifiedBadge = screen.getByTestId("im-verified-feishu");
    expect(verifiedBadge).toHaveAttribute("data-provider", "feishu");
    expect(verifiedBadge).toHaveAttribute("data-verified", "true");
    expect(verifiedBadge).toHaveTextContent("ou_ops_lead");
    expect(verifiedBadge).toHaveAttribute(
      "aria-label",
      "IM provider: Feishu (ou_ops_lead) (Verified)",
    );

    expect(screen.getByTestId("im-unknown")).toHaveTextContent("custom im");

    rerender(
      <IntlProvider locale="zh-CN" messages={MESSAGES["zh-CN"]} timeZone="UTC">
        <div>
          {providers.map((provider) => (
            <ImProviderBadge key={provider} provider={provider} />
          ))}
        </div>
      </IntlProvider>,
    );

    expect(screen.getByTestId("im-provider-badge-feishu")).toHaveTextContent(
      "飞书",
    );
    expect(screen.getByTestId("im-provider-badge-wecom")).toHaveTextContent(
      "企业微信",
    );
    expect(screen.getByTestId("im-provider-badge-dingtalk")).toHaveTextContent(
      "钉钉",
    );
  });

  it("renders all CI/CD providers in en and zh-CN with accessible labels", () => {
    const providers: readonly CiProvider[] = [
      "github_actions",
      "gitlab_ci",
      "argocd",
      "generic",
    ];

    const { rerender } = renderWithIntl(
      <div>
        {providers.map((provider) => (
          <CiProviderBadge key={provider} provider={provider} />
        ))}
        <CiProviderBadge provider="jenkins_custom" testId="ci-unknown" />
      </div>,
    );

    expect(
      screen.getByTestId("ci-provider-badge-github_actions"),
    ).toHaveAttribute("aria-label", "CI/CD provider: GitHub Actions");
    expect(screen.getByTestId("ci-provider-badge-gitlab_ci")).toHaveTextContent(
      "GitLab CI",
    );
    expect(screen.getByTestId("ci-provider-badge-argocd")).toHaveTextContent(
      "ArgoCD",
    );
    expect(screen.getByTestId("ci-provider-badge-generic")).toHaveTextContent(
      "Generic CI",
    );
    expect(screen.getByTestId("ci-unknown")).toHaveTextContent(
      "jenkins custom",
    );

    rerender(
      <IntlProvider locale="zh-CN" messages={MESSAGES["zh-CN"]} timeZone="UTC">
        <CiProviderBadge provider="generic" />
      </IntlProvider>,
    );
    expect(screen.getByTestId("ci-provider-badge-generic")).toHaveTextContent(
      "通用 CI",
    );
  });

  it("renders all Discovery and Cloud source/vendor combinations in en and zh-CN", () => {
    const sources: readonly DiscoverySource[] = [
      "k8s",
      "host",
      "cloud",
      "collector",
      "manual",
    ];
    const vendors: readonly CloudVendor[] = ["aws", "aliyun", "tencent"];

    const { rerender } = renderWithIntl(
      <div>
        {sources.map((source) => (
          <CloudProviderBadge key={source} source={source} />
        ))}
        {vendors.map((vendor) => (
          <CloudProviderBadge
            key={`cloud-${vendor}`}
            source="cloud"
            vendor={vendor}
          />
        ))}
        <CloudProviderBadge source="aws" testId="direct-aws" />
        <CloudProviderBadge source="aliyun" testId="direct-aliyun" />
        <CloudProviderBadge source="tencent" testId="direct-tencent" />
      </div>,
    );

    expect(screen.getByTestId("cloud-provider-badge-k8s")).toHaveTextContent(
      "Kubernetes",
    );
    expect(screen.getByTestId("cloud-provider-badge-host")).toHaveTextContent(
      "Host",
    );
    expect(screen.getByTestId("cloud-provider-badge-cloud")).toHaveTextContent(
      "Cloud",
    );
    expect(
      screen.getByTestId("cloud-provider-badge-collector"),
    ).toHaveTextContent("Collector");
    expect(screen.getByTestId("cloud-provider-badge-manual")).toHaveTextContent(
      "Manual",
    );

    expect(
      screen.getByTestId("cloud-provider-badge-cloud-aws"),
    ).toHaveAttribute("aria-label", "Discovery source: Cloud · AWS");
    expect(
      screen.getByTestId("cloud-provider-badge-cloud-aliyun"),
    ).toHaveTextContent("Cloud · Aliyun");
    expect(
      screen.getByTestId("cloud-provider-badge-cloud-tencent"),
    ).toHaveTextContent("Cloud · Tencent Cloud");

    expect(screen.getByTestId("direct-aws")).toHaveAttribute(
      "data-source",
      "cloud",
    );
    expect(screen.getByTestId("direct-aws")).toHaveAttribute(
      "data-vendor",
      "aws",
    );
    expect(screen.getByTestId("direct-aws")).toHaveTextContent("AWS");
    expect(screen.getByTestId("direct-aliyun")).toHaveTextContent("Aliyun");
    expect(screen.getByTestId("direct-tencent")).toHaveTextContent(
      "Tencent Cloud",
    );

    rerender(
      <IntlProvider locale="zh-CN" messages={MESSAGES["zh-CN"]} timeZone="UTC">
        <div>
          <CloudProviderBadge source="host" />
          <CloudProviderBadge source="cloud" vendor="aliyun" />
          <CloudProviderBadge source="cloud" vendor="tencent" />
          <CloudProviderBadge source="collector" />
          <CloudProviderBadge source="manual" />
        </div>
      </IntlProvider>,
    );

    expect(screen.getByTestId("cloud-provider-badge-host")).toHaveTextContent(
      "主机",
    );
    expect(
      screen.getByTestId("cloud-provider-badge-cloud-aliyun"),
    ).toHaveTextContent("云平台 · 阿里云");
    expect(
      screen.getByTestId("cloud-provider-badge-cloud-tencent"),
    ).toHaveTextContent("云平台 · 腾讯云");
    expect(
      screen.getByTestId("cloud-provider-badge-collector"),
    ).toHaveTextContent("采集器");
    expect(screen.getByTestId("cloud-provider-badge-manual")).toHaveTextContent(
      "手工导入",
    );
  });

  it("enforces zero dangerouslySetInnerHTML across all components/ops source files", () => {
    const opsDir = path.resolve(process.cwd(), "components/ops");
    const files = fs
      .readdirSync(opsDir)
      .filter((name) => name.endsWith(".ts") || name.endsWith(".tsx"));

    expect(files.length).toBeGreaterThanOrEqual(4);
    for (const file of files) {
      const content = fs.readFileSync(path.join(opsDir, file), "utf8");
      expect(content).not.toContain("dangerouslySetInnerHTML");
    }
  });
});
