import { describe, expect, it } from "vitest";

import { extractSqlProposals, isReadOnlySqlProposal } from "@/lib/byoa-sql-extract";

describe("lib/byoa-sql-extract", () => {
  describe("isReadOnlySqlProposal", () => {
    it.each([
      "SELECT 1 AS byoa_draft_check",
      "SELECT id, status FROM public.orders WHERE status = 'open' LIMIT 10;",
      "/* leading comment */\n-- another comment\nSELECT * FROM orders",
      "WITH recent AS (SELECT id FROM orders WHERE created_at > NOW()) SELECT * FROM recent",
      "EXPLAIN SELECT * FROM orders WHERE id = 1",
      "SHOW TABLES",
      "DESCRIBE orders",
      "DESC orders",
      "SELECT id FROM orders WHERE note = 'DROP TABLE users; DELETE FROM orders'",
      'SELECT "delete", "update" FROM orders WHERE tag = $$INSERT INTO x$$',
      "SELECT `create`, `set` FROM orders WHERE note = 'it''s UPDATE safe'",
      "SELECT id, updated_at, created_at, deleted_at FROM orders",
    ])("allows read-only SQL draft: %s", (sql) => {
      expect(isReadOnlySqlProposal(sql)).toBe(true);
    });

    it.each([
      "",
      "   \n  ",
      "INSERT INTO orders (id) VALUES (1)",
      "UPDATE orders SET status = 'closed' WHERE id = 1",
      "DELETE FROM orders WHERE id = 1",
      "DROP TABLE orders",
      "ALTER TABLE orders ADD COLUMN x INT",
      "CREATE TABLE evil (id INT)",
      "TRUNCATE TABLE orders",
      "GRANT ALL ON orders TO app",
      "REVOKE SELECT ON orders FROM app",
      "CALL dangerous_proc()",
      "EXEC dangerous_proc",
      "EXECUTE stmt",
      "MERGE INTO orders USING tmp ON orders.id = tmp.id WHEN MATCHED THEN DELETE",
      "REPLACE INTO orders VALUES (1)",
      "SET statement_timeout = 0",
      "USE production",
      "COPY orders TO '/tmp/dump.csv'",
      "LOAD DATA INFILE '/etc/passwd' INTO TABLE orders",
      "SELECT * FROM orders INTO OUTFILE '/tmp/out.csv'",
      "WITH deleted AS (DELETE FROM orders RETURNING *) SELECT * FROM deleted",
      "SELECT 1; DROP TABLE orders",
      "SELECT 1; SELECT 2",
      "/*!50000 DROP TABLE orders */ SELECT 1",
      "SELECT 'unterminated string",
      "SELECT /* unclosed comment 1",
      `SELECT '${"a".repeat(17 * 1024)}'`,
    ])("rejects unsafe or malformed SQL: %s", (sql) => {
      expect(isReadOnlySqlProposal(sql)).toBe(false);
    });
  });

  describe("extractSqlProposals", () => {
    it("extracts deduplicated read-only SQL across supported fence languages and ignores writes or non-SQL blocks", () => {
      const markdown = [
        "Try inspecting active orders:",
        "```sql",
        "SELECT id FROM orders LIMIT 10;",
        "```",
        "Or on PostgreSQL:",
        "~~~postgresql",
        "WITH open_orders AS (SELECT id FROM orders) SELECT * FROM open_orders",
        "~~~",
        "Duplicate should be deduplicated:",
        "```mysql",
        "SELECT id FROM orders LIMIT 10;",
        "```",
        "Unsafe mutation must not get an Insert card:",
        "```sql",
        "DELETE FROM orders WHERE id = 1;",
        "```",
        "Non-SQL fence ignored:",
        "```bash",
        "SELECT 1",
        "```",
        "Unclosed fence ignored:",
        "```sql",
        "SELECT 999",
      ].join("\n");

      expect(extractSqlProposals(markdown, "postgresql")).toEqual([
        "SELECT id FROM orders LIMIT 10;",
        "WITH open_orders AS (SELECT id FROM orders) SELECT * FROM open_orders",
      ]);
    });

    it("supports indented fences and dialect aliases (clickhouse, tidb, psql, postgres)", () => {
      const md = [
        "  ```clickhouse",
        "  SELECT count() FROM events",
        "  ```",
        "```tidb",
        "EXPLAIN SELECT 1",
        "```",
        "```psql",
        "SHOW search_path",
        "```",
        "```postgres",
        "DESC orders",
        "```",
      ].join("\n");

      expect(extractSqlProposals(md)).toEqual([
        "SELECT count() FROM events",
        "EXPLAIN SELECT 1",
        "SHOW search_path",
        "DESC orders",
      ]);
    });
  });
});
