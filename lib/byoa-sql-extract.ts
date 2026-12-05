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

export type ByoaSqlDialect = "mysql" | "postgresql" | "clickhouse" | "tidb" | "generic";

type SqlToken =
  | { kind: "word"; value: string; name: string; dotPrefixed: boolean }
  | { kind: "identifier"; value: string }
  | { kind: "lparen" }
  | { kind: "rparen" }
  | { kind: "semicolon" }
  | { kind: "comma" }
  | { kind: "star" }
  | { kind: "dot" }
  | { kind: "digits"; value: string }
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

    if (ch === ";" || ch === "," || ch === "*") {
      tokens.push({ kind: ch === ";" ? "semicolon" : ch === "," ? "comma" : "star" });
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
      if (dialect === "clickhouse") tokens.push({ kind: "dot" });
      prevWasDot = true;
      i += 1;
      continue;
    }

    if (dialect === "clickhouse" && /[0-9]/.test(ch)) {
      let end = i + 1;
      while (end < sql.length && /[0-9]/.test(sql[end]!)) end += 1;
      tokens.push({ kind: "digits", value: sql.slice(i, end) });
      prevWasDot = false;
      i = end;
      continue;
    }

    if (/[A-Za-z_\u0080-\uFFFF]/.test(ch)) {
      let end = i + 1;
      while (end < sql.length && /[A-Za-z0-9_$\u0080-\uFFFF]/.test(sql[end]!)) {
        end += 1;
      }
      const name = sql.slice(i, end);
      tokens.push({ kind: "word", value: name.toUpperCase(), name, dotPrefixed: prevWasDot });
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

const CLICKHOUSE_UNSUPPORTED_KEYWORDS = new Set([
  "SELECT", "DISTINCT", "UNION", "INTERSECT", "EXCEPT", "WITH", "WINDOW", "PREWHERE", "HAVING",
  "SETTINGS", "FORMAT", "JOIN", "FINAL", "SAMPLE", "OFFSET", "CUBE", "ROLLUP", "TOTALS",
  "FILL", "INTERPOLATE", "TOP",
]);
const CLICKHOUSE_CLAUSE_KEYWORDS = new Set(["WHERE", "GROUP", "ORDER", "LIMIT"]);

function sqlKeyword(token: SqlToken | undefined): string | undefined {
  return token?.kind === "word" && !token.dotPrefixed ? token.value : undefined;
}

function skipSqlParentheses(tokens: readonly SqlToken[], start: number): number {
  if (tokens[start]?.kind !== "lparen") return -1;
  let depth = 1;
  for (let index = start + 1; index < tokens.length; index += 1) {
    if (tokens[index]!.kind === "lparen") depth += 1;
    if (tokens[index]!.kind === "rparen") {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
  }
  return -1;
}

function hasForbiddenSqlTokens(tokens: readonly SqlToken[]): boolean {
  return tokens.some((token, index) => {
    if (token.kind !== "word" && token.kind !== "identifier") return false;
    return (FORBIDDEN_FUNCTIONS.has(token.value) && tokens[index + 1]?.kind === "lparen") ||
      (token.kind === "word" && !token.dotPrefixed && FORBIDDEN_MUTATION_KEYWORDS.has(token.value));
  });
}

function hasValidWithOuterSelect(tokens: readonly SqlToken[]): boolean {
  let index = sqlKeyword(tokens[1]) === "RECURSIVE" ? 2 : 1;
  while (true) {
    const name = tokens[index];
    if (name?.kind !== "identifier" && sqlKeyword(name) === undefined) return false;
    index += 1;
    const headerStart = index;
    if (tokens[index]?.kind === "lparen") {
      index = skipSqlParentheses(tokens, index);
      if (index === -1) return false;
    }
    if (sqlKeyword(tokens[index]) !== "AS") return false;
    index += 1;
    if (sqlKeyword(tokens[index]) === "NOT") {
      index += 1;
      if (sqlKeyword(tokens[index]) !== "MATERIALIZED") return false;
    }
    if (sqlKeyword(tokens[index]) === "MATERIALIZED") index += 1;
    index = skipSqlParentheses(tokens, index);
    if (index === -1 || hasForbiddenSqlTokens(tokens.slice(headerStart, index))) return false;
    if (tokens[index]?.kind !== "comma") break;
    index += 1;
  }
  return sqlKeyword(tokens[index]) === "SELECT" && !hasForbiddenSqlTokens(tokens.slice(index));
}

function clickHouseIdentifier(token: SqlToken | undefined): string | undefined {
  if (token?.kind !== "word" || token.dotPrefixed || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(token.name)) {
    return undefined;
  }
  if (CLICKHOUSE_CLAUSE_KEYWORDS.has(token.value) || ["FROM", "BY", "AS", "ASC", "DESC"].includes(token.value)) {
    return undefined;
  }
  return token.name;
}

function isValidGovernedClickHouseSelect(tokens: readonly SqlToken[]): boolean {
  if (tokens.some((token, index) => index > 0 && token.kind === "word" &&
    CLICKHOUSE_UNSUPPORTED_KEYWORDS.has(token.value))) return false;

  const columns = new Set<string>();
  let countAlias: string | undefined;
  let hasExplicitCountAlias = false;
  let index = 1;
  while (true) {
    let name = clickHouseIdentifier(tokens[index]);
    if (!name || columns.size === 8) return false;
    const isCount = sqlKeyword(tokens[index]) === "COUNT" && tokens[index + 1]?.kind === "lparen";
    index += 1;
    if (isCount) {
      if (countAlias) return false;
      index += 1;
      if (tokens[index]?.kind === "star") index += 1;
      if (tokens[index]?.kind !== "rparen") return false;
      index += 1;
      name = "count";
      if (sqlKeyword(tokens[index]) === "AS") {
        name = clickHouseIdentifier(tokens[index + 1]);
        if (!name) return false;
        hasExplicitCountAlias = true;
        index += 2;
      }
      countAlias = name;
    }
    if (columns.has(name)) return false;
    columns.add(name);
    if (tokens[index]?.kind !== "comma") break;
    index += 1;
  }

  if (sqlKeyword(tokens[index]) !== "FROM" || !clickHouseIdentifier(tokens[index + 1])) return false;
  index += 2;
  if (sqlKeyword(tokens[index]) === "WHERE") {
    const start = ++index;
    while (index < tokens.length && !CLICKHOUSE_CLAUSE_KEYWORDS.has(sqlKeyword(tokens[index]) ?? "")) {
      const token = tokens[index]!;
      if (token.kind === "lparen") {
        index = skipSqlParentheses(tokens, index);
        if (index === -1) return false;
      } else {
        if (token.kind === "comma" || token.kind === "rparen" || sqlKeyword(token) === "FROM") return false;
        index += 1;
      }
    }
    if (index === start) return false;
  }

  let grouped = false;
  if (sqlKeyword(tokens[index]) === "GROUP") {
    const group = clickHouseIdentifier(tokens[index + 2]);
    if (sqlKeyword(tokens[index + 1]) !== "BY" || !hasExplicitCountAlias ||
      !group || group === countAlias || !columns.has(group)) return false;
    grouped = true;
    index += 3;
  }
  if (countAlias && columns.size !== (grouped ? 2 : 1)) return false;

  if (sqlKeyword(tokens[index]) === "ORDER") {
    const order = clickHouseIdentifier(tokens[index + 2]);
    if (sqlKeyword(tokens[index + 1]) !== "BY" || !order || !columns.has(order)) return false;
    index += 3;
    const direction = sqlKeyword(tokens[index]);
    if (direction === "ASC" || direction === "DESC") index += 1;
  }
  if (sqlKeyword(tokens[index]) === "LIMIT") {
    const limit = tokens[index + 1];
    if (limit?.kind !== "digits" || BigInt(limit.value) > BigInt("18446744073709551615")) return false;
    index += 2;
  }
  return index === tokens.length;
}

function isStatementReadOnly(tokens: readonly SqlToken[], dialect: ByoaSqlDialect): boolean {
  if (dialect === "clickhouse") {
    return sqlKeyword(tokens[0]) === "SELECT" && !hasForbiddenSqlTokens(tokens) &&
      isValidGovernedClickHouseSelect(tokens);
  }

  let startIndex = 0;
  while (tokens[startIndex]?.kind === "lparen") startIndex += 1;
  const first = sqlKeyword(tokens[startIndex]);
  if (first === "WITH") return hasValidWithOuterSelect(tokens.slice(startIndex));
  return first === "SELECT" && !hasForbiddenSqlTokens(tokens);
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
