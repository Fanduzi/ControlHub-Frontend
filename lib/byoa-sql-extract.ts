const SUPPORTED_SQL_FENCE_LANGUAGES = new Set([
  "sql",
  "mysql",
  "postgresql",
  "postgres",
  "psql",
  "clickhouse",
  "tidb",
]);

const MAX_PROPOSAL_UTF8_BYTES = 16 * 1024;

const FORBIDDEN_MUTATION_KEYWORDS = new Set([
  "INSERT",
  "UPDATE",
  "DELETE",
  "DROP",
  "ALTER",
  "TRUNCATE",
  "CREATE",
  "GRANT",
  "REVOKE",
  "MERGE",
  "REPLACE",
  "UPSERT",
  "CALL",
  "EXEC",
  "EXECUTE",
  "COPY",
  "LOAD",
  "IMPORT",
  "LOCK",
  "UNLOCK",
  "DO",
  "VACUUM",
  "KILL",
  "FLUSH",
  "PURGE",
  "RENAME",
  "ATTACH",
  "DETACH",
  "REINDEX",
  "COMMIT",
  "ROLLBACK",
  "SAVEPOINT",
  "INTO",
  "SET",
  "USE",
]);

const FORBIDDEN_FUNCTIONS = new Set([
  "PG_TERMINATE_BACKEND",
  "PG_CANCEL_BACKEND",
  "PG_RELOAD_CONF",
  "PG_ROTATE_LOGFILE",
  "SET_CONFIG",
  "LO_IMPORT",
  "LO_EXPORT",
  "PG_READ_FILE",
  "PG_WRITE_FILE",
  "DBLINK_EXEC",
]);

const NON_SELECT_STATEMENTS = new Set(["VALUES", "TABLE", "SHOW", "DESCRIBE", "DESC", "EXPLAIN"]);

// The governed ClickHouse worksheet only exposes a single-table SELECT subset.
const CLICKHOUSE_UNSUPPORTED_KEYWORDS = new Set([
  "UNION", "INTERSECT", "EXCEPT", "DISTINCT", "WINDOW", "PREWHERE", "HAVING",
  "SETTINGS", "FORMAT", "JOIN", "FINAL", "SAMPLE",
]);

export type ByoaSqlDialect = "mysql" | "postgresql" | "clickhouse" | "tidb" | "generic";

type SqlToken =
  | { kind: "word"; value: string; dotPrefixed: boolean }
  | { kind: "identifier"; value: string }
  | { kind: "lparen" }
  | { kind: "rparen" }
  | { kind: "semicolon" }
  | { kind: "other" };

function matchDollarTag(source: string, index: number): string | null {
  if (source[index] !== "$") return null;
  if (source[index + 1] === "$") return "$$";
  // PostgreSQL tags start with a letter or non-ASCII character, never an ASCII digit.
  if (!/[A-Za-z_\u0080-\uFFFF]/.test(source[index + 1] ?? "")) return null;
  let end = index + 2;
  while (end < source.length && /[A-Za-z0-9_\u0080-\uFFFF]/.test(source[end]!)) {
    end += 1;
  }
  if (end < source.length && source[end] === "$") {
    return source.slice(index, end + 1);
  }
  return null;
}

function scanPostgresQuoteContinuation(sql: string, start: number): number {
  let idx = start;
  let sawNewline = false;
  while (idx < sql.length) {
    const c = sql[idx]!;
    if (c === "\r" || c === "\n") {
      sawNewline = true;
      idx += 1;
    } else if (c === " " || c === "\t" || c === "\f" || c === "\v") {
      idx += 1;
    } else if (c === "-" && sql[idx + 1] === "-") {
      idx += 2;
      while (idx < sql.length && sql[idx] !== "\n" && sql[idx] !== "\r") {
        idx += 1;
      }
    } else {
      break;
    }
  }
  return sawNewline && sql[idx] === "'" ? idx + 1 : -1;
}

function tokenizeSqlForSafety(sql: string, dialect: ByoaSqlDialect): SqlToken[] | null {
  const tokens: SqlToken[] = [];
  const mySqlFamily = dialect === "mysql" || dialect === "tidb";
  // The parser used by the governed ClickHouse worksheet (internal/service/clickhouse_select.go)
  // closes block comments at the first `*/`. Match that policy even though ClickHouse supports nesting.
  const postgres = dialect === "postgresql";
  const backslashEscapesStrings = mySqlFamily || dialect === "clickhouse";
  let i = 0;
  let prevWasDot = false;

  while (i < sql.length) {
    const ch = sql[i]!;
    const next = sql[i + 1];

    // Whitespace
    // PostgreSQL scan.l treats only ASCII whitespace as whitespace; U+00A0 is an identifier character.
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f" || ch === "\v") {
      i += 1;
      continue;
    }

    const thirdCode = sql.charCodeAt(i + 2);
    const dashComment = ch === "-" && next === "-" && (
      !mySqlFamily || i + 2 === sql.length || thirdCode <= 32 || thirdCode === 127
    );
    if (dashComment || (mySqlFamily && ch === "#")) {
      i += dashComment ? 2 : 1;
      while (i < sql.length && sql[i] !== "\n" && sql[i] !== "\r") i += 1;
      continue;
    }

    // MySQL version comments contain executable SQL.
    if (ch === "/" && next === "*") {
      if (sql[i + 2] === "!") return null;
      i += 2;
      let depth = 1;
      while (i < sql.length && depth > 0) {
        if (postgres && sql[i] === "/" && sql[i + 1] === "*") {
          if (sql[i + 2] === "!") return null;
          depth += 1;
          i += 2;
        } else if (sql[i] === "*" && sql[i + 1] === "/") {
          depth -= 1;
          i += 2;
        } else {
          i += 1;
        }
      }
      continue;
    }

    // E'...' requires an adjacent prefix at an identifier boundary.
    if (ch === "'") {
      const escapePrefix = (sql[i - 1] === "E" || sql[i - 1] === "e") &&
        !/[A-Za-z0-9_$\u0080-\uFFFF]/.test(sql[i - 2] ?? "");
      const backslashEscapes = backslashEscapesStrings || escapePrefix;
      i += 1;
      while (i < sql.length) {
        if (backslashEscapes && sql[i] === "\\" && i + 1 < sql.length) {
          i += 2;
        } else if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
        } else if (sql[i] === "'") {
          // A newline can continue this literal, including its original escape mode.
          const nextStart = postgres ? scanPostgresQuoteContinuation(sql, i + 1) : -1;
          if (nextStart === -1) break;
          i = nextStart;
        } else {
          i += 1;
        }
      }
      if (i === sql.length) return null;
      i += 1;
      prevWasDot = false;
      tokens.push({ kind: "other" });
      continue;
    }

    // Double-quoted or backtick-quoted identifier
    if (ch === '"' || ch === "`") {
      const quote = ch;
      const start = ++i;
      while (i < sql.length) {
        if (sql[i] === quote && sql[i + 1] === quote) {
          i += 2;
        } else if (sql[i] === quote) {
          break;
        } else {
          i += 1;
        }
      }
      if (i === sql.length) return null;
      tokens.push({ kind: "identifier", value: sql.slice(start, i).toUpperCase() });
      i += 1;
      prevWasDot = false;
      continue;
    }

    // PostgreSQL dollar-quoted string ($tag$...$tag$).
    if (ch === "$" && postgres) {
      const tag = matchDollarTag(sql, i);
      if (tag) {
        const closeIdx = sql.indexOf(tag, i + tag.length);
        if (closeIdx === -1) return null;
        i = closeIdx + tag.length;
        prevWasDot = false;
        tokens.push({ kind: "other" });
        continue;
      }
    }

    if (ch === ";") {
      tokens.push({ kind: "semicolon" });
      prevWasDot = false;
      i += 1;
      continue;
    }

    if (ch === "(" || ch === ")") {
      tokens.push({ kind: ch === "(" ? "lparen" : "rparen" });
      prevWasDot = false;
      i += 1;
      continue;
    }

    if (ch === ".") {
      prevWasDot = true;
      i += 1;
      continue;
    }

    if (/[A-Za-z_\u0080-\uFFFF]/.test(ch)) {
      let end = i + 1;
      while (end < sql.length && /[A-Za-z0-9_$\u0080-\uFFFF]/.test(sql[end]!)) {
        end += 1;
      }
      tokens.push({
        kind: "word",
        value: sql.slice(i, end).toUpperCase(),
        dotPrefixed: prevWasDot,
      });
      prevWasDot = false;
      i = end;
      continue;
    }

    prevWasDot = false;
    tokens.push({ kind: "other" });
    i += 1;
  }

  return tokens;
}

function isStatementReadOnly(tokens: readonly SqlToken[], dialect: ByoaSqlDialect): boolean {
  let startIndex = 0;
  while (startIndex < tokens.length && tokens[startIndex]!.kind === "lparen") {
    startIndex += 1;
  }

  const first = tokens[startIndex];
  if (!first || first.kind !== "word" || first.dotPrefixed) {
    return false;
  }
  const clickhouse = dialect === "clickhouse";
  if (first.value !== "SELECT" && (first.value !== "WITH" || clickhouse)) return false;
  if (clickhouse && startIndex !== 0) return false;

  let parenDepth = 0;
  let hasOuterSelect = first.value === "SELECT";
  let hasFrom = false;
  for (let index = startIndex + 1; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    if (token.kind === "lparen") parenDepth += 1;
    if (token.kind === "rparen") parenDepth -= 1;
    if ((token.kind === "word" || token.kind === "identifier") &&
      FORBIDDEN_FUNCTIONS.has(token.value) && tokens[index + 1]?.kind === "lparen") return false;
    if (token.kind !== "word" || token.dotPrefixed) continue;
    if (FORBIDDEN_MUTATION_KEYWORDS.has(token.value)) return false;
    if (parenDepth !== 0) continue;

    if (!hasOuterSelect) {
      if (NON_SELECT_STATEMENTS.has(token.value)) return false;
      if (token.value === "SELECT") hasOuterSelect = true;
    }
    if (clickhouse) {
      if (CLICKHOUSE_UNSUPPORTED_KEYWORDS.has(token.value)) return false;
      if (token.value === "FROM") hasFrom = true;
    }
  }
  return hasOuterSelect && (!clickhouse || hasFrom);
}

function trimAsciiWhitespace(value: string): string {
  return value.replace(/^[ \t\n\r\f\v]+|[ \t\n\r\f\v]+$/g, "");
}

/**
 * Deterministic client-side pre-filter for SQL proposals offered as one-click
 * worksheet draft inserts. Rejects obvious mutations, multiple statements,
 * and empty or oversized blocks. The backend still enforces
 * authoritative read-only governance whenever an operator manually clicks Run.
 */
export function isReadOnlySqlProposal(sql: string, dialect: ByoaSqlDialect = "generic"): boolean {
  if (typeof sql !== "string") return false;
  const trimmed = trimAsciiWhitespace(sql);
  if (!trimmed) return false;
  if (new TextEncoder().encode(trimmed).byteLength > MAX_PROPOSAL_UTF8_BYTES) {
    return false;
  }

  const tokens = tokenizeSqlForSafety(trimmed, dialect);
  if (!tokens) return false;
  const start = tokens.findIndex((token) => token.kind !== "semicolon");
  if (start === -1) return false;
  const end = tokens.findIndex((token, index) => index > start && token.kind === "semicolon");
  if (end === -1) return isStatementReadOnly(tokens.slice(start), dialect);
  return tokens.slice(end).every((token) => token.kind === "semicolon") &&
    isStatementReadOnly(tokens.slice(start, end), dialect);
}

function normalizeBlockSql(lines: readonly string[], fenceIndent: number): string {
  const dedented = lines.map((line) => line.replace(/^ {0,3}/, (indent) => indent.slice(fenceIndent)));
  return trimAsciiWhitespace(dedented.join("\n"));
}

/**
 * Extracts deduplicated, trimmed, read-only SQL proposals from fenced
 * Markdown code blocks (`sql`, `mysql`, `postgresql`, `postgres`, `psql`,
 * `clickhouse`, `tidb`).
 */
export function extractSqlProposals(markdown: string, dialect: ByoaSqlDialect = "generic"): string[] {
  if (typeof markdown !== "string" || markdown.trim().length === 0) {
    return [];
  }

  const normalized = markdown.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const seen = new Set<string>();
  const proposals: string[] = [];

  let inFence = false;
  let fenceChar: "`" | "~" = "`";
  let fenceLen = 0;
  let fenceIndent = 0;
  let fenceMatchesSql = false;
  let blockLines: string[] = [];

  const openFenceRe = /^( {0,3})(`{3,}|~{3,})([^\n]*)$/;

  for (const line of lines) {
    if (!inFence) {
      const match = openFenceRe.exec(line);
      if (match) {
        const marker = match[2]!;
        const info = match[3]!.trim();
        // Per CommonMark, backtick info strings cannot contain backticks.
        if (marker[0] === "`" && info.includes("`")) {
          continue;
        }
        inFence = true;
        fenceChar = marker[0] as "`" | "~";
        fenceLen = marker.length;
        fenceIndent = match[1]!.length;
        const language = (info.split(/\s+/)[0] ?? "").toLowerCase();
        fenceMatchesSql = SUPPORTED_SQL_FENCE_LANGUAGES.has(language);
        blockLines = [];
      }
      continue;
    }

    const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}[ \\t]*$`);
    if (closeRe.test(line)) {
      if (fenceMatchesSql) {
        const sql = normalizeBlockSql(blockLines, fenceIndent);
        if (sql && !seen.has(sql) && isReadOnlySqlProposal(sql, dialect)) {
          seen.add(sql);
          proposals.push(sql);
        }
      }
      inFence = false;
      fenceMatchesSql = false;
      blockLines = [];
      continue;
    }

    if (fenceMatchesSql) {
      blockLines.push(line);
    }
  }

  return proposals;
}
