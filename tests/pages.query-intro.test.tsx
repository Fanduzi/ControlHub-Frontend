import { screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { buildQueryTarget } from "@/tests/fixtures/query-targets";
import { renderWithPageProviders } from "@/tests/test-page-wrapper";

const { getQueryTargetsMock } = vi.hoisted(() => ({
  getQueryTargetsMock: vi.fn(),
}));

vi.mock("@/services/query-targets", () => ({
  getQueryTargets: getQueryTargetsMock,
}));

vi.mock("@/components/blocks/page-header", () => ({
  PageHeader: ({ description }: { description: ReactNode }) => <p>{description}</p>,
}));

vi.mock("@/components/query/query-workbench", () => ({
  QueryWorkbench: () => <div data-testid="workbench-mounted" />,
}));

import QueryWorkbenchPage from "@/app/(console)/query/page";

describe("/query page intro", () => {
  it("renders the workbench directly without a hero description", async () => {
    getQueryTargetsMock.mockResolvedValue({
      items: [buildQueryTarget({ resourceId: 1 })],
      pageInfo: { page: 1, pageSize: 50, totalItems: 1, totalPages: 1 },
    });

    renderWithPageProviders(<QueryWorkbenchPage />, { route: "/query" });

    await waitFor(() =>
      expect(screen.getByTestId("workbench-mounted")).toBeInTheDocument(),
    );
    expect(screen.queryByText("只读凭据")).toBeNull();
  });
});
