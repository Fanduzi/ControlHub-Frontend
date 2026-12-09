import { IntlProvider } from "use-intl";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ResourceTable } from "@/components/resources/resource-table";
import messages from "@/messages/en.json";

vi.mock("@/lib/auth-role", () => ({ useAdminRole: () => false }));
vi.mock("@/lib/router", () => ({
  usePathname: () => "/resources",
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/resources/resource-detail-sheet-loader", () => ({ ResourceDetailSheetLoader: () => null }));

describe("ResourceTable ingestion control", () => {
  it("hides the inventory import control for editors while the server remains authoritative", () => {
    render(
      <IntlProvider locale="en" messages={messages}>
        <ResourceTable resources={[]} pageInfo={{ page: 1, pageSize: 20, totalItems: 0, totalPages: 0, hasNextPage: false, hasPreviousPage: false }} resourceTypes={[]} lifecycleStatuses={[]} healthStatuses={[]} />
      </IntlProvider>,
    );

    expect(screen.queryByRole("button", { name: "Import inventory" })).toBeNull();
  });
});
