import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/api-client", async () => {
  const actual = await vi.importActual("@/services/api-client");
  return {
    ...actual,
    apiClient: vi.fn(),
  };
});

import { apiClient } from "@/services/api-client";
import {
  addFavoriteTable,
  deleteCatalogNote,
  getDatabaseERGraph,
  listCatalogNotes,
  listFavoriteTables,
  removeFavoriteTable,
  searchDataDictionary,
  upsertCatalogNote,
} from "@/services/data-dictionary";

const mockApiClient = vi.mocked(apiClient);

describe("v1.15.0 data dictionary & ER graph service contracts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("searchDataDictionary", () => {
    it("calls GET /schema-catalog/search with trimmed q, optional environmentId, and AbortSignal", async () => {
      const controller = new AbortController();
      mockApiClient.mockResolvedValueOnce({
        items: [
          {
            targetId: 12,
            displayName: "Shop Prod",
            engine: "mysql",
            environment: "staging",
            readiness: "ready",
            database: "shop_demo",
            object: "orders",
            kind: "table",
            column: "status",
            businessNote: "0=待支付, 1=已支付",
            tags: ["核心业务"],
            isFavorite: true,
          },
        ],
        skipped: [],
        targetsChecked: 1,
        targetLimit: 20,
        truncated: false,
      });

      const res = await searchDataDictionary("  待支付  ", {
        environmentId: 3,
        signal: controller.signal,
      });

      expect(mockApiClient).toHaveBeenCalledWith(
        "/schema-catalog/search?q=%E5%BE%85%E6%94%AF%E4%BB%98&environmentId=3",
        { signal: controller.signal },
      );
      expect(res.items[0]?.businessNote).toBe("0=待支付, 1=已支付");
      expect(res.items[0]?.isFavorite).toBe(true);
    });

    it("rejects non-positive environmentId fail-closed before calling apiClient", async () => {
      await expect(
        searchDataDictionary("orders", { environmentId: 0 }),
      ).rejects.toThrow(RangeError);
      expect(mockApiClient).not.toHaveBeenCalled();
    });
  });

  describe("catalog notes", () => {
    it("lists notes via GET /schema-catalog/notes with scoped query params", async () => {
      const controller = new AbortController();
      mockApiClient.mockResolvedValueOnce({
        items: [
          {
            id: 5,
            resourceId: 12,
            database: "shop_demo",
            schema: "",
            table: "orders",
            column: "status",
            businessNote: "0=待支付",
            tags: null,
          },
        ],
      });

      const res = await listCatalogNotes(
        { resourceId: 12, database: "shop_demo", table: "orders", q: "待支付" },
        { signal: controller.signal },
      );

      expect(mockApiClient).toHaveBeenCalledWith(
        "/schema-catalog/notes?resourceId=12&database=shop_demo&table=orders&q=%E5%BE%85%E6%94%AF%E4%BB%98",
        { signal: controller.signal },
      );
      expect(res.items[0]?.tags).toEqual([]);
    });

    it("upserts a note via PUT /schema-catalog/notes with strict trimmed fields", async () => {
      mockApiClient.mockResolvedValueOnce({
        id: 8,
        resourceId: 12,
        database: "shop_demo",
        schema: "",
        table: "orders",
        column: "status",
        businessNote: "0=待支付, 1=已支付",
        tags: ["核心业务", "订单状态"],
      });

      const res = await upsertCatalogNote({
        resourceId: 12,
        database: " shop_demo ",
        table: " orders ",
        column: " status ",
        businessNote: " 0=待支付, 1=已支付 ",
        tags: [" 核心业务 ", "", " 订单状态 "],
      });

      expect(mockApiClient).toHaveBeenCalledWith("/schema-catalog/notes", {
        method: "PUT",
        body: JSON.stringify({
          resourceId: 12,
          database: "shop_demo",
          schema: "",
          table: "orders",
          column: "status",
          businessNote: "0=待支付, 1=已支付",
          tags: ["核心业务", "订单状态"],
        }),
      });
      expect(res.id).toBe(8);
    });

    it("deletes a note via DELETE /schema-catalog/notes/{id} and rejects invalid ids", async () => {
      mockApiClient.mockResolvedValueOnce(undefined);
      await deleteCatalogNote(8);

      expect(mockApiClient).toHaveBeenCalledWith("/schema-catalog/notes/8", {
        method: "DELETE",
      });

      await expect(deleteCatalogNote(-1)).rejects.toThrow(RangeError);
      await expect(deleteCatalogNote(1.5)).rejects.toThrow(RangeError);
    });
  });

  describe("favorite tables", () => {
    it("lists, adds, and removes favorite tables using /me/favorite-tables", async () => {
      mockApiClient.mockResolvedValueOnce({
        items: [
          {
            resourceId: 12,
            database: "shop_demo",
            schema: "",
            table: "orders",
            resourceDisplayName: "Shop Prod",
            engine: "mysql",
            environment: "staging",
          },
        ],
      });
      const listed = await listFavoriteTables();
      expect(mockApiClient).toHaveBeenCalledWith("/me/favorite-tables", undefined);
      expect(listed.items).toHaveLength(1);

      mockApiClient.mockResolvedValueOnce({
        resourceId: 12,
        database: "shop_demo",
        schema: "public",
        table: "orders",
      });
      await addFavoriteTable({
        resourceId: 12,
        database: "shop_demo",
        schema: "public",
        table: "orders",
      });
      expect(mockApiClient).toHaveBeenCalledWith("/me/favorite-tables", {
        method: "PUT",
        body: JSON.stringify({
          resourceId: 12,
          database: "shop_demo",
          schema: "public",
          table: "orders",
        }),
      });

      mockApiClient.mockResolvedValueOnce(undefined);
      await removeFavoriteTable({
        resourceId: 12,
        database: "shop_demo",
        schema: "public",
        table: "orders",
      });
      expect(mockApiClient).toHaveBeenCalledWith(
        "/me/favorite-tables?resourceId=12&database=shop_demo&schema=public&table=orders",
        { method: "DELETE" },
      );
    });
  });

  describe("getDatabaseERGraph", () => {
    it("calls GET /query-targets/{id}/er-graph with database, schema, maxTables, and normalizes null slices", async () => {
      const controller = new AbortController();
      mockApiClient.mockResolvedValueOnce({
        targetId: 12,
        engine: "postgresql",
        database: "analytics",
        schema: "sales",
        truncated: false,
        totalTables: 2,
        nodes: [
          {
            table: "orders",
            columns: null,
            tags: null,
          },
        ],
        edges: null,
      });

      const graph = await getDatabaseERGraph(
        12,
        { database: "analytics", schema: "sales", maxTables: 36 },
        { signal: controller.signal },
      );

      expect(mockApiClient).toHaveBeenCalledWith(
        "/query-targets/12/er-graph?database=analytics&schema=sales&maxTables=36",
        { signal: controller.signal },
      );
      expect(graph.nodes[0]?.columns).toEqual([]);
      expect(graph.nodes[0]?.tags).toEqual([]);
      expect(graph.edges).toEqual([]);
    });

    it("rejects out-of-range maxTables and invalid targetId fail-closed", async () => {
      await expect(getDatabaseERGraph(0)).rejects.toThrow(RangeError);
      await expect(
        getDatabaseERGraph(12, { maxTables: 61 }),
      ).rejects.toThrow(RangeError);
      await expect(
        getDatabaseERGraph(12, { maxTables: 0 }),
      ).rejects.toThrow(RangeError);
      expect(mockApiClient).not.toHaveBeenCalled();
    });
  });
});
