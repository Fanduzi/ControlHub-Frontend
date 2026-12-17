import { describe, expect, it, vi, beforeEach } from "vitest";
import { sqlWorksheetState } from "@/lib/sql-run-scope";
import {
  APPROVED_KEYWORDS,
  FORBIDDEN_KEYWORDS,
  buildKeywordCompletions,
  buildTableCompletions,
  buildDatabaseQualifiedCompletions,
  buildColumnCompletionsForDot,
  parseActiveStatement,
  extractTableAliases,
  extractTableReferences,
  normalizeQuotedIdentifier,
  type SchemaNamespace,
  type TableColumnFetcher,
} from "@/lib/query-sql-completion";

// ────────────────────────────────────────────────────────────
// Approved read-only keyword vocabulary
// ────────────────────────────────────────────────────────────

describe("APPROVED_KEYWORDS", () => {
  it("includes SELECT", () => {
    expect(APPROVED_KEYWORDS).toContain("SELECT");
  });

  it("includes SHOW", () => {
    expect(APPROVED_KEYWORDS).toContain("SHOW");
  });

  it("includes DESCRIBE", () => {
    expect(APPROVED_KEYWORDS).toContain("DESCRIBE");
  });

  it("includes DESC", () => {
    expect(APPROVED_KEYWORDS).toContain("DESC");
  });

  it("includes EXPLAIN", () => {
    expect(APPROVED_KEYWORDS).toContain("EXPLAIN");
  });

  it("includes read-only clauses: FROM, JOIN, ON, WHERE, GROUP BY, HAVING, ORDER BY, LIMIT, OFFSET, WITH, AS, UNION, INTERSECT, EXCEPT", () => {
    for (const kw of [
      "FROM", "JOIN", "ON", "WHERE", "GROUP BY", "HAVING",
      "ORDER BY", "LIMIT", "OFFSET", "WITH", "AS",
      "UNION", "INTERSECT", "EXCEPT",
    ]) {
      expect(APPROVED_KEYWORDS).toContain(kw);
    }
  });

  it("includes safe built-in functions like COUNT, SUM, AVG, MIN, MAX, COALESCE, IF, IFNULL, CONCAT", () => {
    for (const fn of ["COUNT", "SUM", "AVG", "MIN", "MAX", "COALESCE", "IF", "IFNULL", "CONCAT"]) {
      expect(APPROVED_KEYWORDS).toContain(fn);
    }
  });
});

// ────────────────────────────────────────────────────────────
// Forbidden keywords must never appear in suggestions
// ────────────────────────────────────────────────────────────

describe("FORBIDDEN_KEYWORDS", () => {
  it("includes write keywords: INSERT, UPDATE, DELETE", () => {
    expect(FORBIDDEN_KEYWORDS).toContain("INSERT");
    expect(FORBIDDEN_KEYWORDS).toContain("UPDATE");
    expect(FORBIDDEN_KEYWORDS).toContain("DELETE");
  });

  it("includes DDL keywords: CREATE, ALTER, DROP, TRUNCATE", () => {
    expect(FORBIDDEN_KEYWORDS).toContain("CREATE");
    expect(FORBIDDEN_KEYWORDS).toContain("ALTER");
    expect(FORBIDDEN_KEYWORDS).toContain("DROP");
    expect(FORBIDDEN_KEYWORDS).toContain("TRUNCATE");
  });

  it("includes session keywords: CALL, SET, USE, GRANT", () => {
    expect(FORBIDDEN_KEYWORDS).toContain("CALL");
    expect(FORBIDDEN_KEYWORDS).toContain("SET");
    expect(FORBIDDEN_KEYWORDS).toContain("USE");
    expect(FORBIDDEN_KEYWORDS).toContain("GRANT");
  });

  it("includes transaction keywords: BEGIN, COMMIT, ROLLBACK", () => {
    expect(FORBIDDEN_KEYWORDS).toContain("BEGIN");
    expect(FORBIDDEN_KEYWORDS).toContain("COMMIT");
    expect(FORBIDDEN_KEYWORDS).toContain("ROLLBACK");
  });

  it("includes locking keywords: LOCK, UNLOCK", () => {
    expect(FORBIDDEN_KEYWORDS).toContain("LOCK");
    expect(FORBIDDEN_KEYWORDS).toContain("UNLOCK");
  });

  it("no forbidden keyword appears in APPROVED_KEYWORDS", () => {
    for (const kw of FORBIDDEN_KEYWORDS) {
      expect(APPROVED_KEYWORDS).not.toContain(kw);
    }
  });
});

// ────────────────────────────────────────────────────────────
// buildKeywordCompletions
// ────────────────────────────────────────────────────────────

describe("buildKeywordCompletions", () => {
  it("returns completions for each approved keyword", () => {
    const completions = buildKeywordCompletions();
    expect(completions.length).toBe(APPROVED_KEYWORDS.length);
  });

  it("each completion has label and type keyword", () => {
    const completions = buildKeywordCompletions();
    for (const c of completions) {
      expect(c).toHaveProperty("label");
      expect(c).toHaveProperty("type", "keyword");
    }
  });

  it("never includes forbidden keywords", () => {
    const completions = buildKeywordCompletions();
    const labels = completions.map((c) => c.label);
    for (const kw of FORBIDDEN_KEYWORDS) {
      expect(labels).not.toContain(kw);
    }
  });
});

// ────────────────────────────────────────────────────────────
// buildTableCompletions — tables/views in active database
// ────────────────────────────────────────────────────────────

describe("buildTableCompletions", () => {
  it("returns completions for tables and views", () => {
    const ns: SchemaNamespace = {
      tables: [
        { name: "users", kind: "table" },
        { name: "active_users_view", kind: "view" },
      ],
    };
    const completions = buildTableCompletions(ns);
    expect(completions).toHaveLength(2);
  });

  it("table completions have type table", () => {
    const ns: SchemaNamespace = {
      tables: [{ name: "orders", kind: "table" }],
    };
    const completions = buildTableCompletions(ns);
    expect(completions[0]).toMatchObject({ label: "orders", type: "table" });
  });

  it("view completions have type view", () => {
    const ns: SchemaNamespace = {
      tables: [{ name: "v_sales", kind: "view" }],
    };
    const completions = buildTableCompletions(ns);
    expect(completions[0]).toMatchObject({ label: "v_sales", type: "view" });
  });

  it("returns empty array for empty namespace", () => {
    const completions = buildTableCompletions({ tables: [] });
    expect(completions).toHaveLength(0);
  });
});

// ────────────────────────────────────────────────────────────
// buildDatabaseQualifiedCompletions
// ────────────────────────────────────────────────────────────

describe("buildDatabaseQualifiedCompletions", () => {
  it("returns database.table completions", () => {
    const ns: SchemaNamespace = {
      databases: ["mydb", "analytics"],
      tables: [{ name: "users", kind: "table" }],
    };
    const completions = buildDatabaseQualifiedCompletions(ns);
    const labels = completions.map((c) => c.label);
    expect(labels).toContain("mydb");
    expect(labels).toContain("analytics");
  });

  it("database completions have type database", () => {
    const ns: SchemaNamespace = {
      databases: ["mydb"],
      tables: [],
    };
    const completions = buildDatabaseQualifiedCompletions(ns);
    expect(completions[0]).toMatchObject({ label: "mydb", type: "database" });
  });

  it("returns empty when no databases", () => {
    const completions = buildDatabaseQualifiedCompletions({ tables: [] });
    expect(completions).toHaveLength(0);
  });
});

// ────────────────────────────────────────────────────────────
// buildColumnCompletionsForDot — table./alias. column resolution
// ────────────────────────────────────────────────────────────

describe("buildColumnCompletionsForDot", () => {
  const fetcher: TableColumnFetcher = vi.fn();

  beforeEach(() => {
    vi.mocked(fetcher).mockReset();
  });

  it("returns columns from loaded metadata when table is in namespace", async () => {
    const ns: SchemaNamespace = {
      tables: [{ name: "users", kind: "table" }],
      loadedColumns: {
        users: ["id", "name", "email"],
      },
    };
    const result = await buildColumnCompletionsForDot("users", ns, fetcher);
    const labels = result.map((c) => c.label);
    expect(labels).toEqual(["id", "name", "email"]);
    // Should NOT call the fetcher since columns are already loaded
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("calls fetcher for unknown table and returns fetched columns", async () => {
    const ns: SchemaNamespace = {
      tables: [],
      loadedColumns: {},
    };
    vi.mocked(fetcher).mockResolvedValueOnce(["col_a", "col_b"]);
    const result = await buildColumnCompletionsForDot("unknown_table", ns, fetcher);
    expect(fetcher).toHaveBeenCalledWith("unknown_table");
    const labels = result.map((c) => c.label);
    expect(labels).toEqual(["col_a", "col_b"]);
  });

  it("returns empty array when fetcher returns empty", async () => {
    const ns: SchemaNamespace = { tables: [], loadedColumns: {} };
    vi.mocked(fetcher).mockResolvedValueOnce([]);
    const result = await buildColumnCompletionsForDot("ghost", ns, fetcher);
    expect(result).toHaveLength(0);
  });

  it("returns column completions with type property", async () => {
    const ns: SchemaNamespace = {
      tables: [{ name: "t", kind: "table" }],
      loadedColumns: { t: ["a"] },
    };
    const result = await buildColumnCompletionsForDot("t", ns, fetcher);
    expect(result[0]).toMatchObject({ label: "a", type: "field" });
  });

  it("resolves alias to its table name and returns those columns", async () => {
    const ns: SchemaNamespace = {
      tables: [{ name: "users", kind: "table" }],
      loadedColumns: { users: ["id", "name"] },
    };
    const result = await buildColumnCompletionsForDot("u", ns, fetcher, { u: "users" });
    const labels = result.map((c) => c.label);
    expect(labels).toEqual(["id", "name"]);
  });
});

// ────────────────────────────────────────────────────────────
// parseActiveStatement — conservative statement boundary parser
// ────────────────────────────────────────────────────────────

describe("parseActiveStatement", () => {
  it("returns the full text for a single statement", () => {
    const result = parseActiveStatement(sqlWorksheetState("SELECT * FROM users", "mysql"), 5);
    expect(result).toBe("SELECT * FROM users");
  });

  it("returns the statement containing the cursor for multi-statement input", () => {
    const text = "SELECT 1;\nSELECT * FROM orders;\nSELECT 2;";
    // Cursor at position inside "SELECT * FROM orders"
    const secondStmtStart = text.indexOf("SELECT * FROM orders");
    const result = parseActiveStatement(sqlWorksheetState(text, "mysql"), secondStmtStart + 5);
    expect(result).toBe("SELECT * FROM orders;");
  });

  it("returns empty string for empty input", () => {
    expect(parseActiveStatement(sqlWorksheetState("", "mysql"), 0)).toBe("");
  });

  it("handles cursor at statement boundary", () => {
    const text = "SELECT 1;\nSELECT 2";
    const result = parseActiveStatement(sqlWorksheetState(text, "mysql"), text.length);
    expect(result).toBe("SELECT 2");
  });

  it("does not split on semicolons inside strings", () => {
    const text = "SELECT 'a;b' AS s;\nSELECT 2";
    const result = parseActiveStatement(sqlWorksheetState(text, "mysql"), 9);
    expect(result).toBe("SELECT 'a;b' AS s;");
  });
});

// ────────────────────────────────────────────────────────────
// extractTableAliases — alias detection within a single statement
// ────────────────────────────────────────────────────────────

describe("extractTableAliases", () => {
  it("extracts simple alias: FROM users u", () => {
    const aliases = extractTableAliases("SELECT * FROM users u");
    expect(aliases).toEqual({ u: "users" });
  });

  it("extracts AS alias: FROM users AS u", () => {
    const aliases = extractTableAliases("SELECT * FROM users AS u");
    expect(aliases).toEqual({ u: "users" });
  });

  it("extracts multiple aliases from JOINs", () => {
    const sql = "SELECT * FROM users u JOIN orders o ON u.id = o.user_id";
    const aliases = extractTableAliases(sql);
    expect(aliases).toEqual({ u: "users", o: "orders" });
  });

  it("returns empty for no aliases", () => {
    const aliases = extractTableAliases("SELECT * FROM users");
    expect(aliases).toEqual({});
  });

  it("handles backtick-quoted table names", () => {
    const aliases = extractTableAliases("SELECT * FROM `my table` t");
    expect(aliases).toEqual({ t: "my table" });
  });
});

// ────────────────────────────────────────────────────────────
// extractTableReferences — tables referenced in active statement
// ────────────────────────────────────────────────────────────

describe("extractTableReferences", () => {
  it("extracts table from FROM clause", () => {
    const refs = extractTableReferences("SELECT * FROM users");
    expect(refs).toContain("users");
  });

  it("extracts tables from FROM and JOIN", () => {
    const refs = extractTableReferences("SELECT * FROM users u JOIN orders o ON u.id = o.user_id");
    expect(refs).toContain("users");
    expect(refs).toContain("orders");
  });

  it("extracts subquery alias as reference", () => {
    const refs = extractTableReferences("SELECT * FROM (SELECT 1) sub");
    // Subquery aliases should not be treated as real table references
    // for column fetching purposes
    expect(refs).not.toContain("sub");
  });

  it("returns empty for no table references", () => {
    const refs = extractTableReferences("SELECT 1");
    expect(refs).toEqual([]);
  });

  it("handles backtick-quoted table names", () => {
    const refs = extractTableReferences("SELECT * FROM `my-database`.`my-table`");
    expect(refs).toContain("my-table");
  });
});

// ────────────────────────────────────────────────────────────
// Alias boundaries do not cross statements
// ────────────────────────────────────────────────────────────

describe("alias isolation across statements", () => {
  it("aliases from one statement do not leak into another", () => {
    const stmt1 = "SELECT * FROM users u";
    const stmt2 = "SELECT * FROM orders o";

    const aliases1 = extractTableAliases(stmt1);
    const aliases2 = extractTableAliases(stmt2);

    expect(aliases1).toEqual({ u: "users" });
    expect(aliases2).toEqual({ o: "orders" });
    expect(aliases2).not.toHaveProperty("u");
  });
});

// ────────────────────────────────────────────────────────────
// normalizeQuotedIdentifier — backtick wrapping
// ────────────────────────────────────────────────────────────

describe("normalizeQuotedIdentifier", () => {
  it("wraps identifier in backticks", () => {
    expect(normalizeQuotedIdentifier("users")).toBe("`users`");
  });

  it("does not double-wrap already backticked identifier", () => {
    expect(normalizeQuotedIdentifier("`users`")).toBe("`users`");
  });

  it("wraps identifier with special characters", () => {
    expect(normalizeQuotedIdentifier("my table")).toBe("`my table`");
  });

  it("wraps reserved word identifiers", () => {
    expect(normalizeQuotedIdentifier("order")).toBe("`order`");
  });
});

// ────────────────────────────────────────────────────────────
// Concurrent detail fetch cap
// ────────────────────────────────────────────────────────────

// ────────────────────────────────────────────────────────────
// Completion failure falls back to keywords/loaded metadata
// ────────────────────────────────────────────────────────────

describe("completion failure fallback", () => {
  it("returns keyword completions when fetcher throws", async () => {
    const failingFetcher: TableColumnFetcher = async () => {
      throw new Error("network error");
    };

    const ns: SchemaNamespace = { tables: [], loadedColumns: {} };
    // The function should not throw; it should return empty (graceful degradation)
    const result = await buildColumnCompletionsForDot("broken_table", ns, failingFetcher);
    expect(result).toEqual([]);
  });

  it("returns loaded columns even when fetcher fails for other tables", async () => {
    const ns: SchemaNamespace = {
      tables: [{ name: "users", kind: "table" }],
      loadedColumns: { users: ["id"] },
    };
    const result = await buildColumnCompletionsForDot("users", ns, async () => {
      throw new Error("should not be called");
    });
    expect(result).toHaveLength(1);
    expect(result[0].label).toBe("id");
  });
});

// ────────────────────────────────────────────────────────────
// DSN/credential leak prevention
// ────────────────────────────────────────────────────────────

describe("credential leak prevention", () => {
  it("keyword completions never contain DSN fragments", () => {
    const completions = buildKeywordCompletions();
    const labels = completions.map((c) => c.label).join(" ");
    expect(labels).not.toMatch(/password/i);
    expect(labels).not.toMatch(/dsn/i);
    expect(labels).not.toMatch(/credential/i);
    expect(labels).not.toMatch(/secret/i);
    expect(labels).not.toMatch(/mysql:\/\//i);
  });

  it("table completions never contain credential references", () => {
    const ns: SchemaNamespace = {
      tables: [{ name: "users", kind: "table" }],
    };
    const completions = buildTableCompletions(ns);
    const labels = completions.map((c) => c.label).join(" ");
    expect(labels).not.toMatch(/password/i);
    expect(labels).not.toMatch(/dsn/i);
  });
});

// ────────────────────────────────────────────────────────────
// v1.17.0: Business notes & DB comments enrichment
// ────────────────────────────────────────────────────────────

describe("business notes & DB comment enrichment (v1.17.0)", () => {
  it("enriches table and view completions with team businessNote + tags info without altering option label", () => {
    const ns: SchemaNamespace = {
      tables: [
        { name: "orders", kind: "table" },
        { name: "v_active_orders", kind: "view" },
      ],
      tableNotes: {
        orders: {
          businessNote: "核心交易订单主表，按月归档",
          tags: ["核心业务", "交易"],
        },
      },
    };
    const completions = buildTableCompletions(ns);
    const orders = completions.find((c) => c.label === "orders");
    const view = completions.find((c) => c.label === "v_active_orders");

    expect(orders).toMatchObject({
      label: "orders",
      type: "table",
      info: "Business note: 核心交易订单主表，按月归档 · [核心业务] [交易]",
    });
    expect(orders?.detail).toBeUndefined();
    expect(view).toMatchObject({
      label: "v_active_orders",
      type: "view",
    });
    expect(view?.detail).toBeUndefined();
    expect(view?.info).toBeUndefined();

    // Localized Chinese prefix
    const zhCompletions = buildTableCompletions(ns, { businessNotePrefix: "业务备注：" });
    expect(zhCompletions.find((c) => c.label === "orders")).toMatchObject({
      info: "业务备注：核心交易订单主表，按月归档 · [核心业务] [交易]",
    });
  });

  it("enriches column completions for table. and alias. with dataType, SQL comment, businessNote, and tags", async () => {
    const ns: SchemaNamespace = {
      tables: [{ name: "orders", kind: "table" }],
      loadedColumns: { orders: ["id", "status", "total_cents"] },
      columnNotes: {
        orders: {
          id: { dataType: "BIGINT" },
          status: {
            dataType: "TINYINT",
            comment: "Order status code",
            businessNote: "0=待支付, 1=已支付, 2=已退款",
            tags: ["核心业务"],
          },
          total_cents: {
            businessNote: "订单总金额（分）",
          },
        },
      },
    };
    const fetcher = vi.fn(async () => []);
    const byAlias = await buildColumnCompletionsForDot("o", ns, fetcher, { o: "orders" });
    expect(fetcher).not.toHaveBeenCalled();

    const idOpt = byAlias.find((c) => c.label === "id");
    const statusOpt = byAlias.find((c) => c.label === "status");
    const totalOpt = byAlias.find((c) => c.label === "total_cents");

    expect(idOpt).toMatchObject({ label: "id", type: "field", info: "BIGINT" });
    expect(idOpt?.detail).toBeUndefined();
    expect(statusOpt).toMatchObject({
      label: "status",
      type: "field",
      info: "TINYINT — Order status code\nBusiness note: 0=待支付, 1=已支付, 2=已退款 · [核心业务]",
    });
    expect(statusOpt?.detail).toBeUndefined();
    expect(totalOpt).toMatchObject({
      label: "total_cents",
      type: "field",
      info: "Business note: 订单总金额（分）",
    });
    expect(totalOpt?.detail).toBeUndefined();
  });

  it("applies columnNotes even when column names arrive asynchronously via fetcher", async () => {
    const ns: SchemaNamespace = {
      tables: [{ name: "orders", kind: "table" }],
      loadedColumns: {},
      columnNotes: {
        orders: {
          status: {
            businessNote: "0=待支付, 1=已支付",
            tags: ["核心业务"],
          },
        },
      },
    };
    const fetcher = vi.fn(async () => ["status", "created_at"]);
    const cols = await buildColumnCompletionsForDot("orders", ns, fetcher, undefined, {
      businessNotePrefix: "业务备注：",
    });
    expect(cols.find((c) => c.label === "status")).toMatchObject({
      label: "status",
      info: "业务备注：0=待支付, 1=已支付 · [核心业务]",
    });
    expect(cols.find((c) => c.label === "status")?.detail).toBeUndefined();
    expect(cols.find((c) => c.label === "created_at")?.info).toBeUndefined();
  });
});
