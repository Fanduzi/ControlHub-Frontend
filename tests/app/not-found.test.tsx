import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import NotFound from "@/app/not-found";
import ResourceNotFound from "@/app/(console)/resources/[id]/not-found";
import { renderWithPageProviders } from "@/tests/test-page-wrapper";

describe("localized not-found boundaries", () => {
  it.each([
    ["en", "Page not found", "/overview"],
    ["zh-CN", "页面未找到", "/overview"],
  ] as const)("renders the generic %s boundary", (locale, title, href) => {
    renderWithPageProviders(<NotFound />, { locale });

    expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    expect(screen.getByRole("link")).toHaveAttribute("href", href);
  });

  it.each([
    ["en", "Resource not found", "/resources"],
    ["zh-CN", "未找到资源", "/resources"],
  ] as const)(
    "renders the resource-specific %s boundary",
    (locale, title, href) => {
      renderWithPageProviders(<ResourceNotFound />, { locale });

      expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
      expect(
        screen.getByText(
          locale === "en"
            ? "This resource doesn't exist or has been archived."
            : "此资源不存在或已归档。",
        ),
      ).toBeInTheDocument();
      expect(screen.getByRole("link")).toHaveAttribute("href", href);
    },
  );
});
