import type { ReactNode } from "react";
import { waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithPageProviders } from "@/tests/test-page-wrapper";
import type {
  AuditEventViewModel,
  AuditEventViewModelListResponse,
  ResourceListViewModel,
  ResourceListViewModelResponse,
} from "@/types/view-models";

const {
  listResourceViewModelsMock,
  listDatabaseResourceViewModelsMock,
  listAuditEventViewModelsMock,
  listRecentAuditEventViewModelsMock,
  getDatabasePostureCountsMock,
  listResourceTypesMock,
  listLifecycleStatusesMock,
  listHealthStatusesMock,
  listEnvironmentsMock,
  listOwnersMock,
  resourceTableMock,
  databaseTableMock,
  auditTableMock,
} = vi.hoisted(() => ({
  listResourceViewModelsMock: vi.fn(),
  listDatabaseResourceViewModelsMock: vi.fn(),
  listAuditEventViewModelsMock: vi.fn(),
  listRecentAuditEventViewModelsMock: vi.fn(),
  getDatabasePostureCountsMock: vi.fn(),
  listResourceTypesMock: vi.fn(),
  listLifecycleStatusesMock: vi.fn(),
  listHealthStatusesMock: vi.fn(),
  listEnvironmentsMock: vi.fn(),
  listOwnersMock: vi.fn(),
  resourceTableMock: vi.fn(),
  databaseTableMock: vi.fn(),
  auditTableMock: vi.fn(),
}));

vi.mock("@/lib/view-models", () => ({
  listResourceViewModels: listResourceViewModelsMock,
  listDatabaseResourceViewModels: listDatabaseResourceViewModelsMock,
  listAuditEventViewModels: listAuditEventViewModelsMock,
  listRecentAuditEventViewModels: listRecentAuditEventViewModelsMock,
  getDatabasePostureCounts: getDatabasePostureCountsMock,
}));

vi.mock("@/services/settings", () => ({
  listResourceTypes: listResourceTypesMock,
  listLifecycleStatuses: listLifecycleStatusesMock,
  listHealthStatuses: listHealthStatusesMock,
  listEnvironments: listEnvironmentsMock,
  listOwners: listOwnersMock,
}));

vi.mock("@/components/blocks/page-header", () => ({
  PageHeader: () => <div>page-header</div>,
}));

vi.mock("@/components/resources/resource-table", () => ({
  ResourceTable: (props: unknown) => {
    resourceTableMock(props);
    return <div>resource-table</div>;
  },
}));

vi.mock("@/components/databases/database-table", () => ({
  DatabaseTable: (props: unknown) => {
    databaseTableMock(props);
    return <div>database-table</div>;
  },
}));

vi.mock("@/components/audits/audit-table", () => ({
  AuditTable: (props: unknown) => {
    auditTableMock(props);
    return <div>audit-table</div>;
  },
}));

vi.mock("@/components/blocks/detail-panel", () => ({
  DetailPanel: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/components/blocks/activity-timeline", () => ({
  ActivityTimeline: () => <div>activity-timeline</div>,
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({ children }: { children?: ReactNode }) => <button>{children}</button>,
}));

import AuditsPage from "@/app/(console)/audits/page";
import DatabasesPage from "@/app/(console)/databases/page";
import ResourcesPage from "@/app/(console)/resources/page";

function buildResource(page = 1): ResourceListViewModelResponse {
  const items: ResourceListViewModel[] = [
    {
      id: page,
      resourceType: "service",
      resourceSubtype: "api",
      name: `orders-api-${page}`,
      displayName: `Orders API ${page}`,
      environmentId: 1,
      ownerId: 1,
      ownerName: "Applications",
      environmentName: "Production",
      lifecycleStatus: "running",
      healthStatus: "warning",
      source: "manual",
      externalId: `svc:orders-api:${page}`,
      labels: {},
      createdAt: "2026-04-14T10:00:00Z",
      updatedAt: "2026-04-14T10:00:00Z",
      archivedAt: null,
      archivedBy: null,
      archiveReason: null,
      isArchived: false,
    },
  ];

  return {
    items,
    pageInfo: {
      page,
      pageSize: 10,
      totalItems: 40,
      totalPages: 2,
      hasNextPage: page < 2,
      hasPreviousPage: page > 1,
    },
  };
}

function buildAuditResponse(page = 1): AuditEventViewModelListResponse {
  const items: AuditEventViewModel[] = [
    {
      id: page,
      actorUserId: 1,
      targetResourceId: 1,
      eventType: "resource.updated",
      result: "success",
      createdAt: "2026-04-14T10:00:00Z",
      actorLabel: "ControlHub Admin",
      targetResourceName: "Orders API",
      environmentLabel: "Production",
    },
  ];

  return {
    items,
    pageInfo: {
      page,
      pageSize: 10,
      totalItems: 30,
      totalPages: 2,
      hasNextPage: page < 2,
      hasPreviousPage: page > 1,
    },
  };
}

function toRoute(base: string, params: Record<string, string>) {
  const search = new URLSearchParams(params).toString();
  return search ? `${base}?${search}` : base;
}

describe("list pages pagination contracts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.cookie = "controlhub.environmentId=; path=/; max-age=0";
    listResourceTypesMock.mockResolvedValue([]);
    listLifecycleStatusesMock.mockResolvedValue([]);
    listHealthStatusesMock.mockResolvedValue([]);
    listEnvironmentsMock.mockResolvedValue([
      {
        id: "env-prod",
        name: "Production",
        slug: "prod",
        description: "",
        createdAt: "",
      },
    ]);
    listOwnersMock.mockResolvedValue([
      {
        id: 2,
        name: "Platform",
        email: "platform@example.com",
        createdAt: "",
      },
    ]);
    listResourceViewModelsMock.mockResolvedValue(buildResource());
    listDatabaseResourceViewModelsMock.mockResolvedValue(buildResource());
    listAuditEventViewModelsMock.mockResolvedValue(buildAuditResponse());
    listRecentAuditEventViewModelsMock.mockResolvedValue([]);
    getDatabasePostureCountsMock.mockResolvedValue({
      clusters: 2,
      instances: 2,
    });
    resourceTableMock.mockClear();
    databaseTableMock.mockClear();
    auditTableMock.mockClear();
  });

  it("normalizes resources page search params and ignores legacy type", async () => {
    renderWithPageProviders(<ResourcesPage />, {
      route: toRoute("/resources", {
        page: "0",
        pageSize: "abc",
        resourceType: "service",
        type: "host",
        lifecycleStatus: "running",
        healthStatus: "warning",
        environment: "prod",
        q: "  orders  ",
      }),
    });

    await waitFor(() =>
      expect(listResourceViewModelsMock).toHaveBeenNthCalledWith(1, {
        page: 1,
        pageSize: 10,
        resourceType: "service",
        lifecycleStatus: "running",
        healthStatus: "warning",
        environmentId: "env-prod",
        environmentSlug: "prod",
        q: "orders",
      }),
    );
  });

  it("uses broad resource scope for subtype options instead of active narrowing filters", async () => {
    renderWithPageProviders(<ResourcesPage />, {
      route: toRoute("/resources", {
        page: "2",
        pageSize: "25",
        resourceType: "service",
        resourceSubtype: "api",
        lifecycleStatus: "running",
        healthStatus: "warning",
        archiveFilter: "archivedOnly",
        environment: "prod",
        q: "  orders  ",
      }),
    });

    await waitFor(() =>
      expect(listResourceViewModelsMock).toHaveBeenNthCalledWith(2, {
        page: 1,
        pageSize: 500,
        resourceType: "service",
        environmentId: "env-prod",
        environmentSlug: "prod",
      }),
    );
  });

  it("renders empty inventory for an unknown environment without querying unscoped data", async () => {
    const first = renderWithPageProviders(<ResourcesPage />, {
      route: "/resources?environment=missing",
    });

    await waitFor(() =>
      expect(resourceTableMock).toHaveBeenCalledWith(
        expect.objectContaining({
          resources: [],
          availableSubtypes: [],
          pageInfo: expect.objectContaining({ totalItems: 0, totalPages: 0 }),
        }),
      ),
    );
    expect(listResourceViewModelsMock).not.toHaveBeenCalled();
    first.unmount();

    renderWithPageProviders(<DatabasesPage />, {
      route: "/databases?environment=missing",
    });

    await waitFor(() =>
      expect(databaseTableMock).toHaveBeenCalledWith({
        resources: [],
      }),
    );
    expect(listDatabaseResourceViewModelsMock).not.toHaveBeenCalled();
    expect(getDatabasePostureCountsMock).not.toHaveBeenCalled();
  });

  it("passes normalized URL search, page, and environment scope to databases", async () => {
    renderWithPageProviders(<DatabasesPage />, {
      route: toRoute("/databases", {
        page: "3",
        pageSize: "10",
        environmentId: "42",
        q: "  mysql  ",
      }),
    });

    await waitFor(() =>
      expect(listDatabaseResourceViewModelsMock).toHaveBeenCalledWith({
        page: 3,
        pageSize: 10,
        environmentId: 42,
        q: "mysql",
      }),
    );
  });

  it("reloads the scoped result when browser navigation restores a database URL", async () => {
    const first = renderWithPageProviders(<DatabasesPage />, {
      route: toRoute("/databases", {
        environment: "prod",
        page: "21",
        pageSize: "10",
        q: "db-201",
      }),
    });
    await waitFor(() =>
      expect(listDatabaseResourceViewModelsMock).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          environmentSlug: "prod",
          environmentId: "env-prod",
          page: 21,
          pageSize: 10,
          q: "db-201",
        }),
      ),
    );
    first.unmount();

    renderWithPageProviders(<DatabasesPage />, {
      route: toRoute("/databases", {
        environment: "prod",
        page: "1",
        pageSize: "10",
        q: "orders",
      }),
    });

    await waitFor(() =>
      expect(listDatabaseResourceViewModelsMock).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          environmentSlug: "prod",
          environmentId: "env-prod",
          page: 1,
          pageSize: 10,
          q: "orders",
        }),
      ),
    );
  });

  it("passes normalized audit filters and page params", async () => {
    renderWithPageProviders(<AuditsPage />, {
      route: toRoute("/audits", {
        page: "4",
        pageSize: "25",
        targetResourceId: "2",
        eventType: "resource.updated",
        result: "success",
      }),
    });

    await waitFor(() =>
      expect(listAuditEventViewModelsMock).toHaveBeenCalledWith({
        page: 4,
        pageSize: 25,
        targetResourceId: 2,
        eventType: "resource.updated",
        result: "success",
      }),
    );
  });

  it("uses the persisted environment when audits has no URL environment", async () => {
    document.cookie = "controlhub.environmentId=42; path=/";

    renderWithPageProviders(<AuditsPage />, { route: "/audits" });

    await waitFor(() =>
      expect(listAuditEventViewModelsMock).toHaveBeenCalledWith({
        page: 1,
        pageSize: 10,
        environmentId: 42,
      }),
    );
  });

  it("resolves an audit environment slug before requesting the filtered table", async () => {
    listEnvironmentsMock.mockResolvedValueOnce([
      {
        id: 42,
        name: "Production",
        slug: "prod",
        description: "",
        createdAt: "",
      },
    ]);

    renderWithPageProviders(<AuditsPage />, {
      route: toRoute("/audits", {
        environment: "prod",
        page: "4",
        pageSize: "25",
        targetResourceId: "2",
        eventType: "resource.updated",
        result: "success",
      }),
    });

    await waitFor(() =>
      expect(listAuditEventViewModelsMock).toHaveBeenCalledWith({
        environmentSlug: "prod",
        environmentId: 42,
        page: 4,
        pageSize: 25,
        targetResourceId: 2,
        eventType: "resource.updated",
        result: "success",
      }),
    );
  });

  it("renders an empty audit table for an unknown environment without an unscoped request", async () => {
    const { container } = renderWithPageProviders(<AuditsPage />, {
      route: "/audits?environment=missing",
    });

    await waitFor(() =>
      expect(auditTableMock).toHaveBeenCalledWith(
        expect.objectContaining({
          events: [],
          pageInfo: expect.objectContaining({ totalItems: 0, totalPages: 0 }),
        }),
      ),
    );
    expect(container).toHaveTextContent("page-header");
    expect(listAuditEventViewModelsMock).not.toHaveBeenCalled();
  });

  it("passes normalized audit URL search to the paginated data request", async () => {
    renderWithPageProviders(<AuditsPage />, {
      route: toRoute("/audits", {
        page: "2",
        pageSize: "25",
        q: "  Admin  ",
        eventType: "resource.updated",
        result: "success",
      }),
    });

    await waitFor(() =>
      expect(listAuditEventViewModelsMock).toHaveBeenCalledWith({
        page: 2,
        pageSize: 25,
        q: "Admin",
        eventType: "resource.updated",
        result: "success",
      }),
    );
  });

  it("passes paginated resource response shape into the resources table", async () => {
    const response = buildResource(2);
    listResourceViewModelsMock
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce({
        ...response,
        items: [
          ...response.items,
          {
            ...response.items[0],
            id: 99,
            resourceSubtype: "postgres",
            name: "orders-postgres-2",
            displayName: "Orders Postgres 2",
            externalId: "svc:orders-postgres:2",
          },
        ],
      });

    renderWithPageProviders(<ResourcesPage />, { route: "/resources?page=2" });

    await waitFor(() =>
      expect(resourceTableMock).toHaveBeenCalledWith(
        expect.objectContaining({
          resources: response.items,
          pageInfo: response.pageInfo,
          availableSubtypes: ["api", "postgres"],
          environments: expect.any(Array),
          owners: [
            {
              id: 2,
              name: "Platform",
              email: "platform@example.com",
              createdAt: "",
            },
          ],
        }),
      ),
    );
  });

  it("passes paginated resource response shape into the databases table", async () => {
    const response = buildResource(4);
    listDatabaseResourceViewModelsMock.mockResolvedValueOnce(response);

    renderWithPageProviders(<DatabasesPage />, { route: "/databases?page=4" });

    await waitFor(() =>
      expect(databaseTableMock).toHaveBeenCalledWith(
        expect.objectContaining({
          resources: response.items,
          pageInfo: response.pageInfo,
        }),
      ),
    );
  });

  it("uses dedicated posture totals instead of the current paginated database slice", async () => {
    listDatabaseResourceViewModelsMock.mockResolvedValueOnce({
      items: [
        {
          ...buildResource(1).items[0],
          resourceType: "database_instance",
          displayName: "Orders DB Primary",
        },
      ],
      pageInfo: {
        page: 2,
        pageSize: 1,
        totalItems: 4,
        totalPages: 4,
      },
    });

    const { container } = renderWithPageProviders(<DatabasesPage />, {
      route: "/databases?page=2&pageSize=1",
    });

    await waitFor(() =>
      expect(getDatabasePostureCountsMock).toHaveBeenCalledWith({
        page: 2,
        pageSize: 1,
      }),
    );
    await waitFor(() => expect(container).toHaveTextContent("2"));
  });

  it("passes paginated audit response shape into the audits table", async () => {
    const response = buildAuditResponse(5);
    listAuditEventViewModelsMock.mockResolvedValueOnce(response);

    const { container } = renderWithPageProviders(<AuditsPage />, {
      route: "/audits?page=5",
    });

    await waitFor(() =>
      expect(auditTableMock).toHaveBeenCalledWith(
        expect.objectContaining({
          events: response.items,
          pageInfo: response.pageInfo,
        }),
      ),
    );
    expect(container.textContent).toContain("audit-table");
  });

  it("renders audits page with page header and audit table", async () => {
    const { container } = renderWithPageProviders(<AuditsPage />, {
      route: "/audits?page=1",
    });

    await waitFor(() =>
      expect(container.textContent).toContain("audit-table"),
    );
  });
});
