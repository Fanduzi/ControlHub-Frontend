import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/services/api-client";
import { renderWithPageProviders } from "@/tests/test-page-wrapper";

const {
  resolveEnvironmentSlugToIdMock,
  parseAuditListSearchParamsMock,
  listAuditEventViewModelsMock,
} = vi.hoisted(() => ({
  resolveEnvironmentSlugToIdMock: vi.fn(),
  parseAuditListSearchParamsMock: vi.fn(),
  listAuditEventViewModelsMock: vi.fn(),
}));

vi.mock("@/lib/environment-params", () => ({
  resolveEnvironmentSlugToId: resolveEnvironmentSlugToIdMock,
}));
vi.mock("@/lib/list-page-search-params", () => ({
  parseAuditListSearchParams: parseAuditListSearchParamsMock,
}));
vi.mock("@/lib/view-models", () => ({
  listAuditEventViewModels: listAuditEventViewModelsMock,
}));
vi.mock("@/components/blocks/page-header", () => ({
  PageHeader: () => null,
}));
vi.mock("@/components/audits/audit-table", () => ({
  AuditTable: () => null,
}));

import AuditsPage from "@/app/(console)/audits/page";
import en from "@/messages/en.json";

function setupResolvedParams() {
  parseAuditListSearchParamsMock.mockResolvedValue({
    environmentSlug: "dev",
    page: 1,
    pageSize: 10,
  });
  resolveEnvironmentSlugToIdMock.mockResolvedValue({
    environmentId: 3,
    page: 1,
    pageSize: 10,
  });
}

describe("/audits page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.cookie = "controlhub.environmentId=; path=/; max-age=0";
  });

  it("renders a localized forbidden notice when audit reads are denied", async () => {
    setupResolvedParams();
    listAuditEventViewModelsMock.mockRejectedValue(
      new ApiError(403, "admin role is required", undefined, "forbidden"),
    );

    renderWithPageProviders(<AuditsPage />, { route: "/audits?environment=dev" });

    expect(await screen.findByText(en.errors.forbidden)).toBeInTheDocument();
  });

  it("rethrows non-403 failures to the error boundary", async () => {
    setupResolvedParams();
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const caught: Error[] = [];
    listAuditEventViewModelsMock.mockRejectedValue(
      new ApiError(503, "upstream unavailable"),
    );

    renderWithPageProviders(<AuditsPage />, {
      route: "/audits?environment=dev",
      onError: (err) => caught.push(err),
    });

    await waitFor(() => expect(caught).toHaveLength(1));
    expect(caught[0]).toMatchObject({ status: 503 });
    consoleErrorSpy.mockRestore();
  });
});
