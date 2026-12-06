import { describe, expect, it } from "vitest";

import { extractSqlProposals, isReadOnlySqlProposal } from "@/lib/byoa-sql-extract";

describe("lib/byoa-sql-extract", () => {
  it("extracts trimmed, deduplicated read-only SQL blocks across supported engine tags", () => {
    const markdown = [
      "Here are two diagnostic queries:",
      "  ```sql",
      "  -- check slow pending orders",
      "  SELECT id, status, created_at FROM orders WHERE status = 'pending' LIMIT 25;",
      "```",
      "",
      "Duplicate block should be skipped:",
      "```postgresql",
      "-- check slow pending orders",
      "SELECT id, status, created_at FROM orders WHERE status = 'pending' LIMIT 25;",
      "```",
      "",
      "Another dialect block:",
      "~~~clickhouse",
      "SELECT service_id, count() AS cnt FROM events GROUP BY service_id ORDER BY cnt DESC LIMIT 10",
      "~~~",
      "",
      "Non-SQL blocks must be ignored:",
      "```json",
      '{ "select": true }',
      "```",
      "```bash",
      "SELECT 1",
      "```",
    ].join("\n");

    const proposals = extractSqlProposals(markdown);
    expect(proposals).toEqual([
      "-- check slow pending orders\nSELECT id, status, created_at FROM orders WHERE status = 'pending' LIMIT 25;",
      "SELECT service_id, count() AS cnt FROM events GROUP BY service_id ORDER BY cnt DESC LIMIT 10",
    ]);
  });

  it("preserves non-ASCII whitespace in a PostgreSQL alias at the SQL block boundary", () => {
    expect(extractSqlProposals("```sql\nSELECT 1 AS label\u00a0\n```", "postgresql"))
      .toEqual(["SELECT 1 AS label\u00a0"]);
  });

  it("accepts SELECT proposals for every SQL dialect but rejects non-governed leading statements", () => {
    const sql = "SELECT id FROM orders";
    for (const dialect of ["mysql", "postgresql", "clickhouse", "tidb", "generic"] as const) {
      expect(extractSqlProposals(`\`\`\`sql\n${sql}\n\`\`\``, dialect), dialect).toEqual([sql]);
    }
    const markdown = ["```mysql", "SHOW INDEX FROM orders;", "```", "~~~postgres",
      "EXPLAIN (ANALYZE, BUFFERS) SELECT created_at FROM orders LIMIT 5;", "~~~"].join("\n");
    expect(extractSqlProposals(markdown)).toEqual([]);
  });

  it.each(["generic", "mysql", "postgresql", "tidb"] as const)("accepts scalar REPLACE calls but rejects REPLACE statements in %s", (dialect) => {
    const accepted = [
      "SELECT replace('hello', 'h', 'y')",
      "SELECT REPLACE(name, 'a', 'b') FROM users",
      "WITH x AS (SELECT replace('hello', 'h', 'y')) SELECT * FROM x",
    ];
    const rejected = [
      "REPLACE INTO users (id) VALUES (1)",
      "REPLACE users SET id = 1",
      "WITH x AS (REPLACE INTO t VALUES (1)) SELECT * FROM x",
      "SELECT 1; REPLACE INTO t VALUES (1)",
    ];
    const markdown = [...accepted, ...rejected].map((sql) => `\`\`\`sql\n${sql}\n\`\`\``).join("\n");
    expect(extractSqlProposals(markdown, dialect)).toEqual(accepted);
  });

  it("rejects worksheet drafts that ControlHub's governed result-disclosure policy refuses", () => {
    for (const sql of ["DESCRIBE query_e2e_items", "DESC users", "SHOW TABLES", "EXPLAIN SELECT 1", "VALUES (1)", "TABLE users"]) {
      expect(isReadOnlySqlProposal(sql), `must reject: ${sql}`).toBe(false);
      expect(extractSqlProposals(`\`\`\`sql\n${sql}\n\`\`\``), sql).toEqual([]);
    }
  });

  it("allows WITH only on dialects whose governed worksheet accepts CTEs", () => {
    const cte = "WITH cte AS (SELECT 1) SELECT * FROM cte";
    for (const dialect of ["postgresql", "mysql", "tidb", "generic"] as const) {
      expect(isReadOnlySqlProposal(cte, dialect), dialect).toBe(true);
      expect(extractSqlProposals(`\`\`\`sql\n${cte}\n\`\`\``, dialect), dialect).toEqual([cte]);
    }
    expect(isReadOnlySqlProposal(cte, "clickhouse")).toBe(false);
    expect(extractSqlProposals(`\`\`\`sql\n${cte}\n\`\`\``, "clickhouse")).toEqual([]);
  });

  it("only extracts drafts in the governed single-table ClickHouse SELECT grammar", () => {
    const accepted = [
      "SELECT id, total FROM orders WHERE total > 10 ORDER BY total DESC LIMIT 50",
      "SELECT status, count(*) AS cnt FROM orders GROUP BY status ORDER BY cnt DESC LIMIT 20",
      "SELECT count(*) cnt FROM events",
      "SELECT count() total FROM events",
      "SELECT status, count(*) cnt FROM events GROUP BY status ORDER BY cnt DESC LIMIT 10",
      "SELECT count(*) cnt, status FROM events GROUP BY status",
      'SELECT count(*) "cnt" FROM events',
      'SELECT count(*) "from" FROM events',
      "SELECT count(*) `cnt` FROM events",
      "SELECT count(*) AS cnt FROM events",
      "SELECT status, count(*) FROM events GROUP BY status",
      "SELECT count() FROM events ORDER BY count",
      "SELECT id, total FROM events WHERE (status = 'ok' AND total BETWEEN 10 AND 100) OR id >= 5 LIMIT 20",
      "SELECT id FROM events WHERE total NOT BETWEEN 10 AND 100 AND status <> 'it''s ready'",
      "SELECT id FROM events WHERE id = 18446744073709551615",
      "SELECT `id` FROM `events` WHERE `id` = 1 LIMIT 10",
      "SELECT `group`, count(*) FROM `events` GROUP BY `group`",
      "SELECT Count, count(*) FROM events WHERE Count > 5 GROUP BY Count",
      "select COUNT() from orders limit 0;",
      "SELECT id FROM orders WHERE (total > 10 AND status = 'DISTINCT') ORDER BY id ASC",
      "SELECT a,b,c,d,e,f,g,h FROM orders",
    ];
    const rejected = [
      "SELECT 1",
      "SELECT (SELECT id FROM events)",
      "SELECT DISTINCT id FROM events",
      "SELECT id FROM a, b",
      "SELECT id FROM (SELECT id FROM orders)",
      "SELECT count(DISTINCT id) FROM orders",
      "SELECT id FROM analytics.orders",
      "SELECT id FROM orders o",
      "SELECT id FROM orders.",
      "SELECT * FROM orders",
      "SELECT id AS order_id FROM orders",
      "SELECT id, id FROM orders",
      "SELECT id, FROM orders",
      "SELECT a,b,c,d,e,f,g,h,i FROM orders",
      "SELECT count(id) FROM orders",
      "SELECT count(), count(*) AS cnt FROM orders",
      "SELECT count, count(*) FROM events GROUP BY count",
      "SELECT status, count(*) FROM events GROUP BY count",
      "SELECT count(*) FROM events WHERE count = 1",
      "SELECT count(*) AS cnt FROM events WHERE cnt = 1",
      "SELECT status, count(*) AS cnt FROM orders",
      "SELECT id FROM orders GROUP BY id",
      "SELECT status, count(*) AS cnt FROM orders GROUP BY status, id",
      "SELECT status, count(*) AS cnt FROM orders GROUP BY id",
      "SELECT id FROM orders ORDER BY id, total",
      "SELECT id alias FROM events",
      "SELECT count(*) cnt extra FROM events",
      "SELECT count(*) FROM FROM events",
      "SELECT count(*) WHERE FROM events",
      "SELECT count(*) AND FROM events",
      "SELECT count(*) APPLY FROM events",
      "SELECT count(*) FROM events GROUP BY status",
      "SELECT id FROM orders ORDER BY total",
      "SELECT id FROM orders LIMIT -1",
      "SELECT id FROM orders LIMIT 10, 20",
      "SELECT id FROM orders LIMIT 1.0",
      "SELECT id FROM orders LIMIT 1 0",
      "SELECT id FROM orders LIMIT 18446744073709551616",
      "SELECT id FROM events WHERE id = 1.5",
      "SELECT id FROM events WHERE id = 18446744073709551616",
      "SELECT status, count(*) FROM events WHERE count > 5 GROUP BY status",
      "SELECT id FROM events WHERE id IN (1, 2)",
      "SELECT id FROM events WHERE status LIKE 'a%'",
      "SELECT id FROM events WHERE id = other_col",
      "SELECT id FROM events WHERE NOT id = 1",
      "SELECT id FROM events WHERE id BETWEEN 1 AND 2 OR",
      "SELECT id FROM events WHERE id NOT = 1",
      "SELECT id FROM events WHERE id = 0x10",
      "SELECT id FROM events WHERE id = 1 . 5",
      "SELECT id FROM events WHERE id = 1 extra",
      "SELECT id FROM events WHERE id = 1 AND src.id = 2",
      "SELECT id FROM orders WHERE (id IN (SELECT id FROM events))",
      "SELECT id FROM orders WHERE (id > 0) ORDER BY id LIMIT 1 OFFSET 1",
      ...[
        "UNION ALL SELECT id FROM events", "INTERSECT SELECT id FROM events", "EXCEPT SELECT id FROM events",
        "WINDOW w AS ()", "PREWHERE id > 0", "HAVING id > 0", "SETTINGS max_threads = 1",
        "FORMAT JSON", "JOIN other ON events.id = other.id", "FINAL", "SAMPLE 0.1",
        "GROUP BY id WITH CUBE", "GROUP BY id WITH ROLLUP", "GROUP BY id WITH TOTALS",
        "ORDER BY id WITH FILL", "ORDER BY id INTERPOLATE (id AS id)",
      ].map((clause) => `SELECT id FROM events ${clause}`),
    ];
    const markdown = [...rejected, ...accepted].map((sql) => `\`\`\`sql\n${sql}\n\`\`\``).join("\n");
    const proposals = extractSqlProposals(markdown, "clickhouse");
    expect(proposals.filter((sql) => !accepted.includes(sql))).toEqual([]);
    expect(proposals).toEqual(accepted);
  });

  it.each([
    ["SELECT count(*) AS settings FROM events", true],
    ["SELECT count(*) AS format FROM events", true],
    ["SELECT id FROM events SETTINGS max_threads = 1", false],
    ["SELECT id FROM events FORMAT JSON", false],
    ["SELECT DISTINCT id FROM events", false],
    ["SELECT TOP 10 id FROM events", false],
    ["SELECT id FROM events UNION ALL SELECT id FROM events", false],
    ["SELECT count(*) OVER FROM events", false],
    ["SELECT count(*) AS over FROM events", true],
  ] as const)("matches the governed ClickHouse grammar for %s (accepted: %s)", (sql, accepted) => {
    expect(isReadOnlySqlProposal(sql, "clickhouse")).toBe(accepted);
  });

  it.each([
    ["SELECT id FROM 'events'", true],
    ["SELECT id FROM 'settings'", true],
    ["SELECT id FROM 'select' WHERE id = 1", true],
    ["SELECT id FROM 'ev\\ents'", false],
    ["SELECT id FROM 'ev''ents'", false],
    ["SELECT id FROM ''", false],
    ["SELECT id FROM '123'", false],
    ["SELECT 'id' FROM events", false],
    ["SELECT count() AS 'total' FROM events", false],
    ["SELECT id FROM 'events' ORDER BY 'id'", false],
    ["SELECT id FROM 'events' ORDER BY 'id' ASC", false],
  ] as const)("matches ClickHouse single-quote rules for %s (accepted: %s)", (sql, accepted) => {
    expect(isReadOnlySqlProposal(sql, "clickhouse")).toBe(accepted);
  });

  it.each([
    "alter", "and", "as", "between", "by", "case", "create", "cross", "describe", "distinct", "drop",
    "else", "except", "explain", "format", "from", "grant", "group", "having", "ilike", "in", "inner",
    "insert", "interval", "into", "is", "kill", "like", "limit", "not", "offset", "on", "optimize", "or",
    "order", "prewhere", "rename", "select", "settings", "show", "then", "truncate", "union", "use",
    "using", "when", "where", "window", "with",
  ])("requires quoting for the ClickHouse table name %s", (name) => {
    expect(isReadOnlySqlProposal(`SELECT id FROM ${name}`, "clickhouse")).toBe(false);
    expect(isReadOnlySqlProposal(`SELECT id FROM \`${name}\``, "clickhouse")).toBe(true);
    expect(isReadOnlySqlProposal(`SELECT id FROM "${name}"`, "clickhouse")).toBe(true);
  });

  it.each(["where", "group", "order", "limit", "from", "settings", "format", "insert", "set", "update"])(
    "accepts %s as an explicit ClickHouse count alias and an ORDER BY reference",
    (alias) => {
      const sql = `SELECT count(*) AS ${alias} FROM events`;
      expect(isReadOnlySqlProposal(sql, "clickhouse")).toBe(true);
      expect(isReadOnlySqlProposal(`${sql} ORDER BY ${alias} LIMIT 10`, "clickhouse")).toBe(true);
      expect(isReadOnlySqlProposal(`${sql} WHERE ${alias} = 1`, "clickhouse")).toBe(false);
    },
  );

  it.each([
    ["SELECT count(*) AS not FROM events", true],
    ["SELECT count(*) AS not FROM events ORDER BY not LIMIT 10", false],
    ['SELECT count(*) AS not FROM events ORDER BY "not" DESC LIMIT 10', true],
    ["SELECT count(*) AS where FROM events ORDER BY where DESC", false],
    ["SELECT count(*) AS where FROM events ORDER BY `where` DESC", true],
    ["SELECT count(*) AS interval FROM events ORDER BY interval DESC", true],
    ["SELECT DISTINCT FROM events", false],
    ["SELECT id, distinct FROM events", true],
    ["SELECT drop FROM events WHERE where = 1 AND order NOT BETWEEN 2 AND 3 LIMIT 10", true],
    ["SELECT id FROM events WHERE (distinct = 1)", false],
    ["SELECT id FROM events WHERE (`distinct` = 1)", true],
    ["SELECT group, count(*) FROM events GROUP BY group ORDER BY group LIMIT 10", true],
    ["SELECT all, count(*) FROM events GROUP BY all", false],
    ["SELECT cube, count(*) FROM events GROUP BY cube", false],
    ["SELECT rollup, count(*) FROM events GROUP BY rollup", false],
    ["SELECT distinct, count(*) FROM events GROUP BY distinct", false],
    ['SELECT "all", count(*) FROM events GROUP BY "all"', true],
    ["SELECT id FROM replace", true],
    ["SELECT id FROM update", true],
    ["SELECT id FROM events; DROP TABLE events", false],
    ["SELECT id FROM events INTO OUTFILE 'data'", false],
    ["SELECT count(*) AS update FROM events WHERE update() = 1", false],
  ] as const)("applies ClickHouse keyword rules to %s (accepted: %s)", (sql, accepted) => {
    expect(isReadOnlySqlProposal(sql, "clickhouse")).toBe(accepted);
  });

  it("accepts only bare ClickHouse count aliases that the parser reads as identifiers", () => {
    for (const alias of ["OVER", "WINDOW", "GLOBAL", "REGEXP", "APPLY", "REPLACE"]) {
      expect(isReadOnlySqlProposal(`SELECT count(*) ${alias} FROM events`, "clickhouse"), alias).toBe(false);
    }
    for (const alias of ["cnt", "total", '"OVER"', "FILTER", "QUALIFY", "UPDATE"]) {
      expect(isReadOnlySqlProposal(`SELECT count(*) ${alias} FROM events`, "clickhouse"), alias).toBe(true);
    }
    expect(isReadOnlySqlProposal("SELECT count(*) FILTER (WHERE id = 1) FROM events", "clickhouse")).toBe(false);
    expect(isReadOnlySqlProposal("SELECT count(*) cnt FROM events QUALIFY cnt = 1", "clickhouse")).toBe(false);
  });

  it.each([
    ["SELECT over FROM events", true],
    ["SELECT count(*) AS over FROM events", true],
    ["SELECT count(*) OVER FROM events", false],
    ["SELECT count(*) OVER () FROM events", false],
    ["SELECT count(*) AS cnt OVER () FROM events", false],
  ] as const)("validates ClickHouse OVER in %s (accepted: %s)", (sql, accepted) => {
    expect(isReadOnlySqlProposal(sql, "clickhouse")).toBe(accepted);
  });

  it("matches ClickHouse predicate depth to the backend AST height", () => {
    const where = "SELECT id FROM events WHERE ";
    const wrapped = (expression: string, depth: number) =>
      `${where}${"(".repeat(depth)}${expression}${")".repeat(depth)}`;
    const chained = (terms: number) => `${where}${Array.from({ length: terms }, (_, index) => `id = ${index + 1}`).join(" AND ")}`;

    expect(isReadOnlySqlProposal(wrapped("id = 1", 32), "clickhouse")).toBe(true);
    expect(isReadOnlySqlProposal(wrapped("id = 1", 33), "clickhouse")).toBe(false);
    expect(isReadOnlySqlProposal(wrapped("id = 1 AND id = 2", 31), "clickhouse")).toBe(true);
    expect(isReadOnlySqlProposal(wrapped("id = 1 AND id = 2", 32), "clickhouse")).toBe(false);
    expect(isReadOnlySqlProposal(chained(32), "clickhouse")).toBe(true);
    expect(isReadOnlySqlProposal(chained(33), "clickhouse")).toBe(false);
    expect(isReadOnlySqlProposal(chained(34), "clickhouse")).toBe(false);
  });

  it.each([2_000, 7_000])("rejects %i nested ClickHouse parentheses without exhausting the stack", (depth) => {
    const sql = `SELECT id FROM events WHERE ${"(".repeat(depth)}id = 1${")".repeat(depth)}`;
    expect(extractSqlProposals(`\`\`\`sql\n${sql}\n\`\`\``, "clickhouse")).toEqual([]);
  });

  it("rejects standalone ! in ClickHouse predicates but accepts !=", () => {
    const where = "SELECT id FROM events WHERE ";
    expect(isReadOnlySqlProposal(`${where}id ! BETWEEN 1 AND 2`, "clickhouse")).toBe(false);
    expect(isReadOnlySqlProposal(`${where}id != 1`, "clickhouse")).toBe(true);
  });

  it("enforces ClickHouse base-10 UInt64 literals and 1,024-byte strings", () => {
    const where = "SELECT id FROM events WHERE ";
    expect(isReadOnlySqlProposal(`${where}id = 18446744073709551615`, "clickhouse")).toBe(true);
    expect(isReadOnlySqlProposal(`${where}id = 18446744073709551616`, "clickhouse")).toBe(false);
    expect(isReadOnlySqlProposal(`${where}id = 1.5`, "clickhouse")).toBe(false);
    const stringLiteral = (text: string) => where + "msg = '" + text + "'";
    expect(isReadOnlySqlProposal(stringLiteral("a".repeat(1024)), "clickhouse")).toBe(true);
    expect(isReadOnlySqlProposal(stringLiteral("a".repeat(1025)), "clickhouse")).toBe(false);
    expect(isReadOnlySqlProposal(stringLiteral("\u00e9".repeat(513)), "clickhouse")).toBe(false);
  });

  it.each([8193, 9020])("rejects %i-byte ClickHouse proposals while allowing the 8,192-byte boundary", (oversizedBytes) => {
    const selectOfBytes = (bytes: number) => {
      const statement = "SELECT id FROM events /* café */";
      const padding = " ".repeat(bytes - Buffer.byteLength(statement, "utf8"));
      return statement.replace("*/", `${padding}*/`);
    };
    const atLimit = selectOfBytes(8192);
    const overLimit = selectOfBytes(oversizedBytes);
    expect(isReadOnlySqlProposal(` \t${atLimit}\n `, "clickhouse")).toBe(true);
    expect(isReadOnlySqlProposal(overLimit, "clickhouse")).toBe(false);
    expect(extractSqlProposals(`\`\`\`sql\n${atLimit}\n\`\`\`\n\`\`\`sql\n${overLimit}\n\`\`\``, "clickhouse"))
      .toEqual([atLimit]);
    expect(isReadOnlySqlProposal(selectOfBytes(9020), "postgresql")).toBe(true);
    expect(isReadOnlySqlProposal(selectOfBytes(9020), "mysql")).toBe(true);
  });

  it("trims ClickHouse boundary NBSP before checking the byte limit and returning the draft", () => {
    const prefix = "SELECT\u00a0id FROM\u00a0events /*";
    const sql = `${prefix}${" ".repeat(8192 - Buffer.byteLength(prefix, "utf8") - 2)}*/`;
    const wrapped = `\u00a0${sql}\u00a0`;

    expect(Buffer.byteLength(sql, "utf8")).toBe(8192);
    expect(isReadOnlySqlProposal(wrapped, "clickhouse")).toBe(true);
    expect(extractSqlProposals(`\`\`\`clickhouse\n${wrapped}\n\`\`\``, "clickhouse")).toEqual([sql]);
  });

  it("trims ClickHouse boundary NEXT LINE before checking the byte limit and returning the draft", () => {
    const prefix = "SELECT\u0085id FROM\u0085events /*";
    const sql = `${prefix}${" ".repeat(8192 - Buffer.byteLength(prefix, "utf8") - 2)}*/`;
    const wrapped = `\u0085${sql}\u0085`;

    expect(Buffer.byteLength(sql, "utf8")).toBe(8192);
    expect(isReadOnlySqlProposal(wrapped, "clickhouse")).toBe(true);
    expect(extractSqlProposals(`\`\`\`clickhouse\n${wrapped}\n\`\`\``, "clickhouse")).toEqual([sql]);
  });

  it.each(["ASCENDING", "DESCENDING"])("accepts ClickHouse ORDER BY %s", (direction) => {
    const sql = `SELECT id FROM events ORDER BY id ${direction} LIMIT 10`;
    expect(isReadOnlySqlProposal(sql, "clickhouse")).toBe(true);
  });

  it("accepts quoted ClickHouse identifiers but keeps count-alias checks case-exact", () => {
    expect(isReadOnlySqlProposal("SELECT `id` FROM `events` WHERE `id` = 1 LIMIT 10", "clickhouse")).toBe(true);
    expect(isReadOnlySqlProposal('SELECT "id" FROM "events" WHERE "id" = 1', "clickhouse")).toBe(true);
    expect(isReadOnlySqlProposal("SELECT Count, count(*) FROM events WHERE Count > 5 GROUP BY Count", "clickhouse")).toBe(true);
    expect(isReadOnlySqlProposal("SELECT status, count(*) FROM events WHERE count > 5 GROUP BY status", "clickhouse")).toBe(false);
    expect(isReadOnlySqlProposal("SELECT `a.b` FROM events", "clickhouse")).toBe(false);
  });

  it("limits ClickHouse predicate depth and counts both BETWEEN literals", () => {
    const where = "SELECT id FROM events WHERE ";
    const nested = (depth: number) => where + "(".repeat(depth) + "id = 1" + ")".repeat(depth);
    expect(isReadOnlySqlProposal(nested(32), "clickhouse")).toBe(true);
    expect(isReadOnlySqlProposal(nested(33), "clickhouse")).toBe(false);
    expect(isReadOnlySqlProposal(`${where}${"id = 1 AND ".repeat(30)}id BETWEEN 2 AND 3`, "clickhouse")).toBe(true);
    expect(isReadOnlySqlProposal(`${where}${"id = 1 AND ".repeat(31)}id BETWEEN 2 AND 3`, "clickhouse")).toBe(false);
    expect(isReadOnlySqlProposal(`${where}((id = 2)${" AND id = 1".repeat(32)})`, "clickhouse")).toBe(false);
  });

  it.each(["\\", "\r", "\n", "\0"])("rejects %j in ClickHouse predicate strings", (character) => {
    expect(isReadOnlySqlProposal(`SELECT id FROM events WHERE status = 'a${character}b'`, "clickhouse")).toBe(false);
  });

  it.each(["postgresql", "mysql", "tidb", "generic"] as const)("requires an outer SELECT after WITH in %s", (dialect) => {
    const accepted = "WITH c AS (SELECT id FROM orders) SELECT id FROM c LIMIT 10";
    const rejected = ["VALUES (1)", "TABLE users", "SHOW TABLES", "DESCRIBE users", "DESC users", "EXPLAIN SELECT 1"];
    const markdown = [...rejected.map((outer) => `WITH c AS (SELECT 1) ${outer}`), accepted]
      .map((sql) => `\`\`\`sql\n${sql}\n\`\`\``).join("\n");
    expect(extractSqlProposals(markdown, dialect)).toEqual([accepted]);
  });

  it("walks PostgreSQL CTE headers with keyword names, column lists, and materialization", () => {
    const accepted = [
      "WITH show AS (SELECT 1 AS n) SELECT n FROM show",
      "WITH RECURSIVE values(n) AS MATERIALIZED (SELECT 1) SELECT n FROM values",
      'WITH "my_cte" AS NOT MATERIALIZED (SELECT (1) AS n), c AS (SELECT n FROM "my_cte") SELECT n FROM c',
      "WITH update AS (SELECT 1) SELECT 2",
      "WITH update AS (SELECT 1 AS n) SELECT n FROM update",
      "WITH base AS (SELECT 1 AS n), update AS (SELECT 2 AS n) SELECT n FROM base JOIN update ON base.n = n",
      "WITH update AS (SELECT 1 AS n) SELECT update.n FROM update",
      "WITH update AS (SELECT 1 AS n) SELECT orders.id, update.n FROM orders, update",
      "WITH update AS (SELECT 1 AS n) SELECT orders.id, update.* FROM orders, update",
    ];
    const rejected = [
      "WITH update AS (DELETE FROM orders RETURNING id) SELECT update.id FROM update",
      "WITH update AS (SELECT 1 AS n) SELECT n, update FROM orders",
      "WITH update AS (UPDATE users SET a = 1 RETURNING 1) SELECT n FROM update",
      "WITH update AS (SELECT 1 AS n) SELECT update FROM users",
      "WITH update AS (SELECT 1 AS n) SELECT n FROM update()",
      "WITH c AS (SELECT 1) VALUES (1)",
      "WITH c AS (SELECT 1) TABLE users",
      "WITH c AS (SELECT 1) unexpected SELECT 2",
      "WITH c AS (SELECT 1), SELECT 2",
      "WITH c AS NOT (SELECT 1) SELECT 2",
    ];
    const markdown = [...rejected, ...accepted].map((sql) => `\`\`\`sql\n${sql}\n\`\`\``).join("\n");
    expect(extractSqlProposals(markdown, "postgresql")).toEqual(accepted);
  });

  it("sees sibling and recursive PostgreSQL CTEs, plus comma-FROM items in descendants", () => {
    const accepted = [
      "SELECT * FROM (WITH update(id) AS (VALUES (1)) SELECT * FROM (SELECT 1) a, update) s",
      "WITH update(id) AS (VALUES (1)) SELECT * FROM (SELECT * FROM (SELECT 1) a, update) sub",
      "WITH update(id) AS (VALUES (1)), second AS (SELECT * FROM update) SELECT * FROM second",
      "SELECT * FROM (WITH update(id) AS (VALUES (1)), second AS (SELECT * FROM update) SELECT * FROM second) s",
      "WITH RECURSIVE update(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM update WHERE n < 2) SELECT * FROM update",
    ];
    for (const sql of accepted) {
      expect(isReadOnlySqlProposal(sql, "postgresql"), sql).toBe(true);
    }
    const rejected = [
      "WITH update(id) AS (UPDATE t SET id = 1 RETURNING id) SELECT * FROM update",
      "WITH update(id) AS (SELECT * FROM update) SELECT * FROM update",
      "WITH second AS (SELECT * FROM update), update(id) AS (VALUES (1)) SELECT * FROM second",
      "WITH update(id) AS (VALUES (1)) SELECT * FROM (SELECT 1, update) sub",
      "WITH update(id) AS (VALUES (1)) SELECT * FROM t WHERE id IN (1, update)",
      "WITH update(id) AS (SELECT 1) UPDATE t SET id = 1",
    ];
    for (const sql of rejected) {
      expect(isReadOnlySqlProposal(sql, "postgresql"), sql).toBe(false);
    }
  });

  it("allows nested VALUES inside a PostgreSQL CTE with an outer SELECT", () => {
    expect(isReadOnlySqlProposal("WITH c AS (SELECT * FROM (VALUES (1)) AS v(id)) SELECT id FROM c", "postgresql")).toBe(true);
  });

  it.each(["(SELECT * FROM nextval)", "TABLE nextval", "VALUES (1)"])("recognizes CTE declarations before nested %s", (body) => {
    const nested = (cte: string) => `SELECT * FROM (WITH nextval(id) AS (${cte}) ${body}) sub`;
    expect(isReadOnlySqlProposal(nested("SELECT 1"), "postgresql")).toBe(true);
    expect(isReadOnlySqlProposal(nested("SELECT nextval('s')"), "postgresql")).toBe(false);
    expect(isReadOnlySqlProposal(nested("DELETE FROM orders RETURNING id"), "postgresql")).toBe(false);
    expect(isReadOnlySqlProposal(`WITH nextval(id) AS (SELECT 1) ${body}`, "postgresql")).toBe(false);
  });

  it.each([
    ["SELECT * FROM (WITH update(id) AS (VALUES (1)) TABLE update) s", true],
    ["SELECT * FROM (WITH update(id) AS (SELECT 1) SELECT * FROM update) s", true],
    ["SELECT * FROM (WITH delete(id) AS (SELECT 1) SELECT delete.id FROM delete) s", true],
    ["WITH c AS (WITH update(id) AS (SELECT 1) SELECT update.id FROM c1, update) SELECT * FROM c", true],
    ["SELECT * FROM (WITH update(id) AS (UPDATE t SET a = 1 RETURNING id) TABLE update) s", false],
    ["SELECT * FROM (WITH x AS (SELECT 1) UPDATE t SET a = 1) s", false],
    ["SELECT * FROM (WITH update AS (SELECT 1) TABLE update) s JOIN update ON true", false],
    ["(WITH update AS (SELECT 1) SELECT * FROM update)", true],
    ["(WITH update AS (SELECT 1) SELECT * FROM update) UNION SELECT * FROM update", false],
    ["SELECT * FROM (WITH update AS (SELECT 1) SELECT * FROM update()) s", false],
  ])("applies the nested CTE scope to %s", (sql, allowed) => {
    expect(isReadOnlySqlProposal(sql, "postgresql")).toBe(allowed);
  });

  it.each(["postgresql", "generic"] as const)("rejects SELECT locking clauses and accepts ordinary identifiers in %s", (dialect) => {
    const lockingClauses = [
      "FOR SHARE",
      "FOR KEY SHARE",
      "FOR SHARE NOWAIT",
      "FOR KEY SHARE SKIP LOCKED",
      "FOR NO KEY UPDATE",
      "FOR UPDATE",
    ];
    for (const clause of lockingClauses) {
      const sql = `SELECT id FROM orders ${clause}`;
      expect(isReadOnlySqlProposal(sql, dialect), sql).toBe(false);
    }

    const identifiers = [
      "SELECT share FROM accounts",
      "SELECT id FROM share",
      'SELECT "for", "share" FROM t',
      "SELECT key, share FROM t",
      "SELECT share, key FROM accounts LIMIT 10",
    ];
    for (const sql of identifiers) {
      expect(isReadOnlySqlProposal(sql, dialect), sql).toBe(true);
    }
  });

  it.each([
    ["SELECT substring(name FROM 1 FOR share) FROM accounts", true],
    ["SELECT overlay(name PLACING 'x' FROM 1 FOR share) FROM accounts", true],
    ["SELECT id FROM orders FOR SHARE", false],
    ["SELECT * FROM (SELECT id FROM orders FOR SHARE) s", false],
    ["SELECT coalesce((SELECT id FROM orders FOR SHARE), 0)", false],
    ["WITH c AS MATERIALIZED (SELECT id FROM orders FOR SHARE) SELECT id FROM c", false],
    ["SELECT json_array(SELECT id FROM orders FOR SHARE)", false],
    ["SELECT json_array(SELECT id FROM orders FOR KEY SHARE)", false],
    ["SELECT array(SELECT id FROM orders FOR SHARE)", false],
    ["SELECT substring(name FROM 1 FOR (SELECT id FROM orders FOR SHARE)) FROM accounts", false],
    ["SELECT id FROM orders FOR KEY SHARE", false],
    ["SELECT id FROM orders FOR UPDATE", false],
    ["SELECT id FROM orders FOR NO KEY UPDATE", false],
  ] as const)("distinguishes function-call FOR from row-locking clauses in %s", (sql, accepted) => {
    expect(isReadOnlySqlProposal(sql, "postgresql"), sql).toBe(accepted);
  });

  it("rejects DML, DDL, DCL, data-modifying CTEs, and multi-statement mutations", () => {
    const unsafeStatements = [
      "INSERT INTO orders (id) VALUES (1);",
      "UPDATE orders SET status = 'done' WHERE id = 1;",
      "DELETE FROM orders WHERE id = 1;",
      "DROP TABLE orders;",
      "ALTER TABLE orders ADD COLUMN foo INT;",
      "TRUNCATE TABLE orders;",
      "CREATE INDEX idx_orders_status ON orders(status);",
      "GRANT SELECT ON orders TO public;",
      "REVOKE ALL ON orders FROM public;",
      "/* sneaky leading comment */ DELETE FROM orders;",
      "-- comment\nUPDATE orders SET status = 'x';",
      "WITH doomed AS (SELECT id FROM orders) DELETE FROM orders WHERE id IN (SELECT id FROM doomed);",
      "WITH removed AS (DELETE FROM orders RETURNING id) SELECT * FROM removed;",
      "SELECT 1; DROP TABLE orders;",
      "SELECT 1; SELECT 2;",
      "/*!40101 SET @x = 1 */ SELECT 1;",
      "SELECT 1 /*!50000 UNION SELECT 2 */;",
      "SELECT id INTO new_orders FROM orders;",
      "SELECT pg_catalog.pg_terminate_backend(1);",
      'SELECT pg_catalog."pg_cancel_backend"(1);',
      "SELECT pg_reload_conf();",
      "SELECT pg_rotate_logfile();",
      "SELECT set_config('search_path', 'other', false);",
      "SELECT lo_import('file');",
      "SELECT lo_export(123, 'file');",
      "SELECT pg_read_file('file');",
      "SELECT pg_write_file('file', 'text');",
      "SELECT dblink_exec('connection', '...');",
      "CALL refresh_orders();",
      "DO $$ BEGIN NULL; END $$;",
      "COPY orders TO STDOUT;",
      "LOCK TABLE orders;",
      "SET search_path TO orders;",
      "USE orders;",
      "SELECT * FROM orders INTO OUTFILE '/tmp/leak.csv';",
      "SELECT * FROM orders FOR UPDATE;",
      "-- comment only without statement",
      "   ",
    ];

    for (const stmt of unsafeStatements) {
      expect(isReadOnlySqlProposal(stmt), `must reject: ${stmt}`).toBe(false);
    }

    const markdown = unsafeStatements.map((s) => `\`\`\`sql\n${s}\n\`\`\``).join("\n\n");
    expect(extractSqlProposals(markdown)).toEqual([]);
  });

  it("only offers SQL drafts that avoid PostgreSQL's forbidden functions", () => {
    const allowed = "SELECT id, replace(name, 'a', 'b') FROM orders";
    const rejected = [
      "SELECT nextval('orders_id_seq')",
      "SELECT setval('orders_id_seq', 42)",
      "SELECT currval('orders_id_seq')",
      "SELECT pg_sleep(1)",
      "SELECT pg_notify('ch', 'hi')",
      "SELECT txid_current()",
      "SELECT pg_catalog.nextval('orders_id_seq')",
    ];
    const markdown = [...rejected, allowed].map((sql) => `\`\`\`sql\n${sql}\n\`\`\``).join("\n");
    expect(extractSqlProposals(markdown, "postgresql")).toEqual([allowed]);
  });

  it.each(["postgresql", "generic"] as const)("filters Unicode-escaped PostgreSQL identifiers in %s", (dialect) => {
    const rejected = [
      String.raw`SELECT U&"pg_\0073leep"(1)`,
      String.raw`SELECT U&"next\0076al"('seq')`,
      String.raw`SELECT U&"pg_\+000073leep"(1)`,
      `SELECT U&"pg_!0073leep" UESCAPE '!'(1)`,
      String.raw`SELECT pg_catalog.U&"next\0076al"('s')`,
    ];
    for (const sql of rejected) {
      expect(isReadOnlySqlProposal(sql, dialect), sql).toBe(false);
    }
    const allowed = [
      String.raw`SELECT U&"d\0061ta" FROM orders`,
      String.raw`SELECT u&"d""\0061ta\\\D83D\DE00\+01F601" FROM orders`,
      String.raw`SELECT U&"col_\+00D83D\+00DE00" FROM orders`,
      String.raw`SELECT U&"col_\D83D\+00DE00" FROM orders`,
      String.raw`SELECT U&"col_\+00D83D\DE00" FROM orders`,
      `SELECT U&"col_😀" FROM orders`,
      `SELECT U&"d!0061ta" /* outer /* inner */ */ uescape -- escape\n'!' FROM orders`,
    ];
    for (const sql of allowed) {
      expect(isReadOnlySqlProposal(sql, dialect), sql).toBe(true);
    }
  });

  it.each(["postgresql", "generic"] as const)("fails closed on malformed Unicode identifiers in %s", (dialect) => {
    const rejected = [
      'SELECT U&"data',
      'SELECT U&"" FROM orders',
      'SELECT U&"a\u0000b" FROM t',
      'SELECT U&"a\uD800b" FROM t',
      'SELECT U&"a\uDC00b" FROM t',
      `SELECT U&"data" UESCAPE '\u0000' FROM t`,
      String.raw`SELECT U&"col_\+00D83D" FROM orders`,
      String.raw`SELECT U&"d\00G1ta"`,
      String.raw`SELECT U&"d\0000ta"`,
      String.raw`SELECT U&"d\+000000ta"`,
      String.raw`SELECT U&"d\+110000ta"`,
      String.raw`SELECT U&"d\D83Dta"`,
      String.raw`SELECT U&"d\DE00ta"`,
      String.raw`SELECT U&"d\D83D\0061ta"`,
      String.raw`SELECT U&"d\+00D83Dta"`,
      ...["", "''", "'!!'", "'A'", "'+'", `'''`, `'"'`, "' '", "'\t'"].map((escape) => `SELECT U&"data" UESCAPE ${escape}`),
    ];
    for (const sql of rejected) {
      expect(isReadOnlySqlProposal(sql, dialect), sql).toBe(false);
    }
  });

  it.each(["postgresql", "generic"] as const)("validates UESCAPE markers on PostgreSQL Unicode strings in %s", (dialect) => {
    const rejected = [
      "SELECT U&'d!0061ta' UESCAPE $$!!$$",
      "SELECT U&'d!0061ta' UESCAPE '§§'",
      "SELECT U&'bad\\00' ",
      String.raw`SELECT U&'d\0000ta'`,
      String.raw`SELECT U&'d\00G1ta'`,
      String.raw`SELECT U&'d\D83Dta'`,
      "SELECT U&'unterminated UESCAPE $$",
      "SELECT U&'d!00'\n'G1ta' UESCAPE '!'",
    ];
    for (const sql of rejected) {
      expect(isReadOnlySqlProposal(sql, dialect), sql).toBe(false);
    }
    const accepted = [
      "SELECT U&'d!0061ta' UESCAPE $$!$$",
      String.raw`SELECT U&'d\0061ta'`,
      String.raw`SELECT U&'d\+01F601ta' UESCAPE $$!$$`,
      "SELECT u&'d!00' -- continued\n'61ta' UESCAPE E'\\041'",
      String.raw`SELECT U&'\D83D\DE00'`,
      "SELECT U&'it''s', U&''",
    ];
    for (const sql of accepted) {
      expect(isReadOnlySqlProposal(sql, dialect), sql).toBe(true);
    }
  });

  it.each(["postgresql", "generic"] as const)("reads PostgreSQL continued single-quoted UESCAPE literals in %s", (dialect) => {
    const rejected = [
      `SELECT U&"pg_!0073leep" UESCAPE '!'\n''(1)`,
      `SELECT U&"d!0061ta" UESCAPE '!'\n'!' FROM orders`,
      `SELECT U&"d§0061ta" UESCAPE '§' FROM orders`,
    ];
    for (const sql of rejected) {
      expect(isReadOnlySqlProposal(sql, dialect), sql).toBe(false);
    }
    const accepted = `SELECT U&"d!0061ta" UESCAPE '!'\n'' FROM orders`;
    expect(isReadOnlySqlProposal(accepted, dialect)).toBe(true);
  });

  it.each(["postgresql", "generic"] as const)("decodes PostgreSQL E-string UESCAPE markers in %s", (dialect) => {
    const sql = (marker: string) => `SELECT U&"d!0061ta" UESCAPE ${marker} FROM orders`;
    for (const marker of ["E'!'", "E'!'\n''", "E''\n'\\041'", String.raw`e'\x21'`, String.raw`E'\u0021'`,
      String.raw`E'\U00000021'`, String.raw`E'\441'`, String.raw`E'\!'`]) {
      expect(isReadOnlySqlProposal(sql(marker), dialect), marker).toBe(true);
    }
    expect(isReadOnlySqlProposal(String.raw`SELECT U&"d\0061ta" UESCAPE E'\\' FROM orders`, dialect)).toBe(true);
    expect(isReadOnlySqlProposal(String.raw`SELECT U&"dx0061ta" UESCAPE E'\x' FROM orders`, dialect)).toBe(true);
    expect(isReadOnlySqlProposal("SELECT U&\"d\b0061ta\" UESCAPE E'\\b' FROM orders", dialect)).toBe(true);

    for (const marker of ["E'!'\n'!'", String.raw`E'\0'`, String.raw`E'\x00'`, String.raw`E'\u0000'`,
      String.raw`E'\u021'`, String.raw`E'\U00110000'`, String.raw`E'\f'`,
      String.raw`E'\n'`, String.raw`E'\r'`, String.raw`E'\t'`, String.raw`E'\''`]) {
      expect(isReadOnlySqlProposal(sql(marker), dialect), marker).toBe(false);
    }
    expect(isReadOnlySqlProposal(`SELECT U&"pg_!0073leep" UESCAPE E'!'\n''(1)`, dialect)).toBe(false);
  });

  it.each(["postgresql", "generic"] as const)("reads raw PostgreSQL dollar-quoted UESCAPE markers in %s", (dialect) => {
    for (const marker of ["$$!$$", "$esc$!$esc$"]) {
      expect(isReadOnlySqlProposal(`SELECT U&"d!0061ta" UESCAPE ${marker} FROM orders`, dialect), marker).toBe(true);
    }
    for (const marker of ["$$$$", "$$!!$$", "$$!", "$esc$!$$", "$$!\n$$", String.raw`$$\!$$`, "$$A$$", "$$+$$"]) {
      expect(isReadOnlySqlProposal(`SELECT U&"data" UESCAPE ${marker} FROM orders`, dialect), marker).toBe(false);
    }
    expect(isReadOnlySqlProposal(`SELECT U&"pg_!0073leep" UESCAPE $$!$$(1)`, dialect)).toBe(false);
  });

  it.each(["mysql", "tidb", "generic"] as const)("rejects governed functions and assignments in %s", (dialect) => {
    const rejected = [
      "SELECT SLEEP(0)",
      "SELECT BENCHMARK(10, 1+1)",
      "SELECT LOAD_FILE('/etc/passwd')",
      "SELECT GET_LOCK('k', 1)",
      "SELECT RELEASE_LOCK('k')",
      "SELECT RELEASE_ALL_LOCKS()",
      "SELECT IS_FREE_LOCK('k')",
      "SELECT IS_USED_LOCK('k')",
      "SELECT @a := 1",
      "WITH c AS (SELECT @x := id FROM users) SELECT * FROM c",
    ];
    for (const sql of rejected) {
      expect(isReadOnlySqlProposal(sql, dialect), sql).toBe(false);
    }
    expect(isReadOnlySqlProposal("SELECT ':='", dialect)).toBe(true);
  });

  it("allows PostgreSQL named function arguments in SELECTs and CTEs", () => {
    expect(isReadOnlySqlProposal("SELECT make_interval(days := 1)", "postgresql")).toBe(true);
    expect(isReadOnlySqlProposal("WITH c AS (SELECT make_interval(days := 1)) SELECT * FROM c", "postgresql")).toBe(true);
  });

  it("allows CTE declarations named after denied functions while rejecting actual calls", () => {
    expect(isReadOnlySqlProposal("WITH nextval(id) AS (SELECT 1) SELECT * FROM nextval", "postgresql")).toBe(true);
    expect(isReadOnlySqlProposal("WITH sleep(v) AS (SELECT 1) SELECT * FROM sleep", "mysql")).toBe(true);
    expect(isReadOnlySqlProposal("WITH nextval(id) AS (SELECT nextval('s')) SELECT * FROM nextval", "postgresql")).toBe(false);
    expect(isReadOnlySqlProposal("WITH sleep(v) AS (SELECT 1) SELECT sleep(0) FROM sleep", "mysql")).toBe(false);
    expect(isReadOnlySqlProposal("WITH outer_cte AS (WITH nextval(id) AS (SELECT 1) SELECT * FROM nextval) SELECT * FROM outer_cte", "postgresql")).toBe(true);
    expect(isReadOnlySqlProposal("SELECT * FROM (WITH nextval(id) AS (SELECT 1) SELECT * FROM nextval) sub", "postgresql")).toBe(true);
    expect(isReadOnlySqlProposal("WITH outer_cte AS (WITH nextval(id) AS (SELECT nextval('s')) SELECT * FROM nextval) SELECT * FROM outer_cte", "postgresql")).toBe(false);
  });

  it("allows string literals and qualified columns that resemble keywords without false positives", () => {
    expect(
      isReadOnlySqlProposal(
        `SELECT o.delete, "update", \`create\`, 'DROP TABLE users' AS sample FROM orders o WHERE o.status = 'active'`,
      ),
    ).toBe(true);
    expect(isReadOnlySqlProposal("(SELECT 1) UNION ALL (SELECT 2)")).toBe(true);
    expect(isReadOnlySqlProposal("SELECT 'INTO /*! literal; */', $$a;b$$; /* ; */", "postgresql")).toBe(true);
  });

  it.each([
    ["postgresql", "SELECT a # b; SELECT 2"],
    ["postgresql", "SELECT a #> b; SELECT 2"],
    ["generic", "SELECT a # b; SELECT 2"],
    ["mysql", "SELECT 1--x; SELECT 2"],
    ["tidb", "SELECT 1--x; SELECT 2"],
    ["mysql", "SELECT 1 # comment\r; SELECT 2"],
  ] as const)("rejects multiple statements in %s for %s", (dialect, sql) => {
    expect(isReadOnlySqlProposal(sql, dialect)).toBe(false);
    expect(extractSqlProposals(`\`\`\`sql\n${sql}\n\`\`\``, dialect)).toEqual([]);
  });

  it.each(["mysql", "postgresql", "clickhouse", "tidb", "generic"] as const)("rejects unterminated block comments in %s", (dialect) => {
    const sql = "SELECT id FROM events /* unclosed";
    expect(extractSqlProposals(`\`\`\`sql\n${sql}\n\`\`\``, dialect)).toEqual([]);
  });

  it("accepts comments with the bound dialect's syntax", () => {
    expect(isReadOnlySqlProposal("SELECT 1 # comment; ignored", "mysql")).toBe(true);
    expect(isReadOnlySqlProposal("SELECT id FROM orders--x; ignored", "clickhouse")).toBe(true);
    for (const sql of ["SELECT 1-- ; ignored", "SELECT 1--\t; ignored", "SELECT 1--\x01; ignored",
      "SELECT 1--\n;", "SELECT 1--\r;", "SELECT 1--"]) {
      expect(isReadOnlySqlProposal(sql, "tidb")).toBe(true);
    }
  });

  it.each([
    ["postgresql", "SELECT 'foo\\'; SELECT 2"],
    ["generic", "SELECT 'foo\\'; SELECT 2"],
    ["postgresql", "SELECT E 'foo\\'; SELECT 2"],
    ["postgresql", "SELECT nameE'foo\\'; SELECT 2"],
    ["postgresql", "SELECT éE'foo\\'; SELECT 2"],
    ["mysql", "SELECT /* /* */ 1; SELECT 2"],
    ["tidb", "SELECT /* /* */ 1; SELECT 2"],
    ["clickhouse", "SELECT /* /* */ 1; SELECT 2"],
    ["generic", "SELECT /* /* */ 1; SELECT 2"],
  ] as const)("splits and rejects dialect-exact escapes and comment nesting in %s: %s", (dialect, sql) => {
    expect(isReadOnlySqlProposal(sql, dialect)).toBe(false);
    expect(extractSqlProposals(`\`\`\`sql\n${sql}\n\`\`\``, dialect)).toEqual([]);
  });

  it("accepts PostgreSQL E-strings and nested block comments", () => {
    expect(isReadOnlySqlProposal("SELECT E'foo\\'bar'", "postgresql")).toBe(true);
    expect(isReadOnlySqlProposal("SELECT e'foo\\'bar; SELECT 2'", "generic")).toBe(true);
    expect(isReadOnlySqlProposal("SELECT /* /* nested */ */ 1", "postgresql")).toBe(true);
    expect(extractSqlProposals("```postgresql\nSELECT /* /* nested */ */ 1\n```", "postgresql"))
      .toEqual(["SELECT /* /* nested */ */ 1"]);
    for (const dialect of ["mysql", "tidb"] as const) {
      expect(isReadOnlySqlProposal("SELECT 'foo\\'bar; SELECT 2'", dialect)).toBe(true);
    }
  });

  it("only removes the opening fence's indentation from multiline literals", () => {
    const markdown = [
      "  ```postgresql",
      "    SELECT $$a",
      "      dollar continuation",
      "    $$, 'b",
      "      string continuation",
      "    ';",
      "  ```",
    ].join("\n");
    expect(extractSqlProposals(markdown, "postgresql")).toEqual([
      "SELECT $$a\n    dollar continuation\n  $$, 'b\n    string continuation\n  ';",
    ]);
  });

  it("accepts an apostrophe inside a PostgreSQL line comment after a string", () => {
    const query = "SELECT 'ok'\n-- don't treat this apostrophe as continuation\nFROM orders";
    expect(isReadOnlySqlProposal(query, "postgresql")).toBe(true);
  });

  it("accepts many consecutive PostgreSQL line comments after a string", () => {
    const query = `SELECT 'ok'\n${"--   \n".repeat(40)}FROM orders`;
    expect(isReadOnlySqlProposal(query, "postgresql")).toBe(true);
  });

  it.each(["\n", "\r"])("preserves escape mode in continued PostgreSQL E-strings (%j)", (newline) => {
    for (const gap of [newline, ` -- first comment${newline}-- second comment${newline}`, `${newline}-- comment${newline}`]) {
      const query = `SELECT E'a'${gap}'b\\'c; SELECT 2'`;
      expect(isReadOnlySqlProposal(query, "postgresql")).toBe(true);
      expect(isReadOnlySqlProposal(`${query}; SELECT 2`, "postgresql")).toBe(false);
      expect(isReadOnlySqlProposal(query.slice(0, -1), "postgresql")).toBe(false);
    }
  });

  it("recognizes Unicode PostgreSQL dollar tags and leaves digit-first tags unquoted", () => {
    expect(isReadOnlySqlProposal("SELECT $标签$SELECT 1; DROP TABLE x$标签$", "postgresql")).toBe(true);
    expect(isReadOnlySqlProposal("SELECT $1$ + $2$", "postgresql")).toBe(true);
    expect(isReadOnlySqlProposal("SELECT $1$; DROP TABLE x; SELECT $1$", "postgresql")).toBe(false);
  });

  it("rejects an unterminated PostgreSQL dollar-quoted literal", () => {
    expect(isReadOnlySqlProposal("SELECT $tag$hello", "postgresql")).toBe(false);
  });

  it.each(["标签$tag$", "café$tag$", "\u00a0$tag$"])("recognizes %j as a PostgreSQL identifier", (identifier) => {
    const query = `SELECT ${identifier} FROM t`;
    expect(isReadOnlySqlProposal(query, "postgresql")).toBe(true);
    expect(isReadOnlySqlProposal(`${query}; DROP TABLE x`, "postgresql")).toBe(false);
  });

  it("keeps dollar quoting PostgreSQL-only and rejects multi-statement user variables", () => {
    for (const dialect of ["mysql", "tidb", "clickhouse", "generic"] as const) {
      for (const sql of ["SELECT @a$1, @b$1; SELECT 2", "SELECT $1; SELECT 2", "SELECT $a$; SELECT $a$"]) {
        expect(isReadOnlySqlProposal(sql, dialect), `must reject in ${dialect}: ${sql}`).toBe(false);
        expect(extractSqlProposals(`\`\`\`sql\n${sql}\n\`\`\``, dialect)).toEqual([]);
      }
    }
    expect(isReadOnlySqlProposal("SELECT @a$1, @b$1", "mysql")).toBe(true);
    expect(isReadOnlySqlProposal("SELECT $tag$a;b$tag$; SELECT 2", "postgresql")).toBe(false);
    expect(isReadOnlySqlProposal("SELECT $$a;b$$", "postgresql")).toBe(true);
  });
});
