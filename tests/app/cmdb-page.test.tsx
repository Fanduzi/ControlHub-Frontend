import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import CmdbPage from "@/app/(console)/cmdb/page";
import en from "@/messages/en.json";
import { renderWithPageProviders } from "@/tests/test-page-wrapper";

describe("/cmdb page", () => {
  it("shows the new Resources location instead of redirecting bookmarked users", () => {
    renderWithPageProviders(<CmdbPage />, { route: "/cmdb", locale: "en" });

    expect(
      screen.getByRole("heading", { name: en.pages.cmdb.title }),
    ).toBeInTheDocument();
    expect(screen.getByText(en.pages.cmdb.message)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: en.pages.cmdb.openResources }),
    ).toHaveAttribute("href", "/resources");
  });
});
