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
const MAX_CLICKHOUSE_PROPOSAL_UTF8_BYTES = 8 * 1024;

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

// Mirrors the Backend guard's function denylist (internal/pgsql/guard.go) so the
// drawer never offers a draft that Run would refuse.
const FORBIDDEN_FUNCTIONS = new Set([
  "PG_SLEEP",
  "SET_CONFIG",
  "NEXTVAL",
  "SETVAL",
  "CURRVAL",
  "PG_TERMINATE_BACKEND",
  "PG_CANCEL_BACKEND",
  "PG_RELOAD_CONF",
  "PG_ROTATE_LOGFILE",
  "PG_CREATE_RESTORE_POINT",
  "PG_SWITCH_WAL",
  "PG_BACKUP_START",
  "PG_BACKUP_STOP",
  "PG_PROMOTE",
  "LO_IMPORT",
  "LO_EXPORT",
  "LO_FROM_BYTEA",
  "LO_PUT",
  "LO_UNLINK",
  "PG_READ_FILE",
  "PG_READ_BINARY_FILE",
  "PG_STAT_FILE",
  "PG_WRITE_FILE",
  "PG_LS_DIR",
  "PG_LS_LOGDIR",
  "PG_LS_WALDIR",
  "PG_LOGDIR_LS",
  "PG_LS_ARCHIVE_STATUSDIR",
  "PG_LS_TMPDIR",
  "DBLINK",
  "DBLINK_CONNECT",
  "DBLINK_EXEC",
  "DBLINK_SEND_QUERY",
  "PG_ADVISORY_LOCK",
  "PG_ADVISORY_LOCK_SHARED",
  "PG_ADVISORY_XACT_LOCK",
  "PG_ADVISORY_XACT_LOCK_SHARED",
  "PG_ADVISORY_UNLOCK",
  "PG_ADVISORY_UNLOCK_ALL",
  "PG_NOTIFY",
  "SETSEED",
  "PG_STAT_GET_BACKEND_PID",
  "PG_COLUMN_SIZE",
  "QUERY_TO_XML",
  "DATABASE_TO_XML",
  "SCHEMA_TO_XML",
  "TABLE_TO_XML",
  "TXID_CURRENT",
  // Mirrors the MySQL/TiDB guard's forbiddenFunctions in internal/service/query_guard.go.
  "SLEEP",
  "BENCHMARK",
  "LOAD_FILE",
  "GET_LOCK",
  "RELEASE_LOCK",
  "RELEASE_ALL_LOCKS",
  "IS_FREE_LOCK",
  "IS_USED_LOCK",
]);

export type ByoaSqlDialect = "mysql" | "postgresql" | "clickhouse" | "tidb" | "generic";

type SqlToken =
  | { kind: "word"; value: string; name: string; dotPrefixed: boolean }
  | { kind: "identifier"; value: string; name: string }
  | { kind: "lparen" }
  | { kind: "rparen" }
  | { kind: "semicolon" }
  | { kind: "comma" }
  | { kind: "star" }
  | { kind: "dot" }
  | { kind: "digits"; value: string }
  | { kind: "string"; value: string }
  | { kind: "compare"; value: string }
  | { kind: "assign" }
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

const POSTGRES_IDENTIFIER_PART = /[A-Za-z0-9_$\u0080-\uFFFF]/;
const POSTGRES_HEX4 = /^[0-9A-Fa-f]{4}$/;
const POSTGRES_HEX6 = /^[0-9A-Fa-f]{6}$/;
const POSTGRES_NUMERIC_STRING_ESCAPE = /^(?:u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|x[0-9A-Fa-f]{1,2}|[0-7]{1,3})/;
const POSTGRES_SIMPLE_STRING_ESCAPES: Readonly<Record<string, string>> = {
  b: "\b", f: "\f", n: "\n", r: "\r", t: "\t",
};

function skipPostgresSqlTrivia(sql: string, start: number): number {
  let idx = start;
  while (idx < sql.length) {
    const c = sql[idx]!;
    if (c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f" || c === "\v") {
      idx += 1;
    } else if (c === "-" && sql[idx + 1] === "-") {
      idx += 2;
      while (idx < sql.length && sql[idx] !== "\n" && sql[idx] !== "\r") idx += 1;
    } else if (c === "/" && sql[idx + 1] === "*") {
      let depth = 1;
      idx += 2;
      while (idx < sql.length && depth > 0) {
        if (sql[idx] === "/" && sql[idx + 1] === "*") {
          depth += 1;
          idx += 2;
        } else if (sql[idx] === "*" && sql[idx + 1] === "/") {
          depth -= 1;
          idx += 2;
        } else {
          idx += 1;
        }
      }
      if (depth > 0) return sql.length;
    } else {
      break;
    }
  }
  return idx;
}

function readPostgresUescapeChar(sql: string, start: number): { escapeChar: string; end: number } | null {
  const literalStart = skipPostgresSqlTrivia(sql, start);
  const tag = matchDollarTag(sql, literalStart);
  let literal = "";
  let end: number;
  if (tag) {
    // Dollar-quoted markers use their literal contents as the escape character.
    const bodyStart = literalStart + tag.length;
    const bodyEnd = sql.indexOf(tag, bodyStart);
    if (bodyEnd === -1) return null;
    literal = sql.slice(bodyStart, bodyEnd);
    end = bodyEnd + tag.length;
  } else {
    const isEscapeString = (sql[literalStart] === "E" || sql[literalStart] === "e") && sql[literalStart + 1] === "'";
    const quoteStart = literalStart + (isEscapeString ? 1 : 0);
    if (sql[quoteStart] !== "'") return null;
    end = quoteStart + 1;
    while (end < sql.length) {
      if (sql[end] === "'" && sql[end + 1] === "'") {
        literal += "'";
        end += 2;
      } else if (sql[end] === "'") {
        const continuation = scanPostgresQuoteContinuation(sql, end + 1);
        if (continuation === -1) break;
        end = continuation;
      } else if (isEscapeString && sql[end] === "\\") {
        const next = sql[end + 1];
        if (next === undefined) return null;
        const numeric = POSTGRES_NUMERIC_STRING_ESCAPE.exec(sql.slice(end + 1, end + 10))?.[0];
        if (numeric) {
          // PostgreSQL casts octal escapes to an unsigned byte.
          const code = /^[0-7]/.test(numeric) ? Number.parseInt(numeric, 8) & 0xff : Number.parseInt(numeric.slice(1), 16);
          if (code === 0 || code >= 128) return null;
          literal += String.fromCharCode(code);
          end += numeric.length + 1;
        } else {
          if (next === "u" || next === "U") return null;
          literal += POSTGRES_SIMPLE_STRING_ESCAPES[next] ?? next;
          end += 2;
        }
      } else {
        literal += sql[end];
        end += 1;
      }
    }
    if (end === sql.length) return null;
    end += 1;
  }
  // UESCAPE must be a single non-NUL ASCII character outside these reserved characters.
  const code = literal.charCodeAt(0);
  if (literal.length !== 1 || !(code > 0 && code < 128) || /[0-9A-Fa-f+'" \t\n\r\f\v]/.test(literal)) return null;
  return { escapeChar: literal, end };
}

function readPostgresUnicodeCodePoint(body: string, start: number): { code: number; end: number } | null {
  const longEscape = body[start] === "+";
  const digitsStart = longEscape ? start + 1 : start;
  const end = digitsStart + (longEscape ? 6 : 4);
  const hex = body.slice(digitsStart, end);
  if (!(longEscape ? POSTGRES_HEX6 : POSTGRES_HEX4).test(hex)) return null;
  const code = Number.parseInt(hex, 16);
  return code === 0 || code > 0x10ffff ? null : { code, end };
}

function decodePostgresUnicodeEscapes(body: string, escapeChar: string): string | null {
  // Unicode-mode matching sees valid UTF-16 pairs as supplementary code points.
  if (/[\0\p{Cs}]/u.test(body)) return null;
  let decoded = "";
  let idx = 0;
  while (idx < body.length) {
    const escapedAt = body.indexOf(escapeChar, idx);
    if (escapedAt === -1) {
      decoded += body.slice(idx);
      break;
    }
    decoded += body.slice(idx, escapedAt);
    const after = escapedAt + 1;
    if (body[after] === escapeChar) {
      decoded += escapeChar;
      idx = after + 1;
      continue;
    }
    const escape = readPostgresUnicodeCodePoint(body, after);
    if (!escape) return null;
    const { code, end } = escape;
    if (code >= 0xd800 && code <= 0xdbff) {
      if (body[end] !== escapeChar) return null;
      const low = readPostgresUnicodeCodePoint(body, end + 1);
      if (!low || low.code < 0xdc00 || low.code > 0xdfff) return null;
      decoded += String.fromCodePoint(0x10000 + ((code - 0xd800) << 10) + (low.code - 0xdc00));
      idx = low.end;
    } else {
      if (code >= 0xdc00 && code <= 0xdfff) return null;
      decoded += String.fromCodePoint(code);
      idx = end;
    }
  }
  return decoded;
}

// Resolves the optional UESCAPE marker, or defaults to a backslash when none is present.
function readPostgresUescapeMarker(sql: string, end: number): { escapeChar: string; end: number } | null {
  const keywordStart = skipPostgresSqlTrivia(sql, end);
  if (
    sql.slice(keywordStart, keywordStart + 7).toUpperCase() !== "UESCAPE" ||
    POSTGRES_IDENTIFIER_PART.test(sql[keywordStart + 7] ?? "")
  ) return { escapeChar: "\\", end };
  return readPostgresUescapeChar(sql, keywordStart + 7);
}

function scanPostgresUnicodeQuoted(
  sql: string,
  start: number,
  quote: '"' | "'",
): { value: string; end: number } | null {
  let end = start + 3;
  let body = "";
  while (end < sql.length) {
    const ch = sql[end++]!;
    if (ch === quote) {
      if (sql[end] === quote) {
        end += 1;
      } else {
        const continuation = quote === "'" ? scanPostgresQuoteContinuation(sql, end) : -1;
        if (continuation !== -1) {
          end = continuation;
          continue;
        }
        const marker = readPostgresUescapeMarker(sql, end);
        if (!marker) return null;
        const value = decodePostgresUnicodeEscapes(body, marker.escapeChar);
        return value === null ? null : { value, end: marker.end };
      }
    }
    body += ch;
  }
  return null;
}

function tokenizeSqlForSafety(sql: string, dialect: ByoaSqlDialect): SqlToken[] | null {
  const tokens: SqlToken[] = [];
  const mySqlFamily = dialect === "mysql" || dialect === "tidb";
  const clickhouse = dialect === "clickhouse";
  // The parser used by the governed ClickHouse worksheet (internal/service/clickhouse_select.go)
  // closes block comments at the first `*/`. Match that policy even though ClickHouse supports nesting.
  const postgres = dialect === "postgresql";
  const postgresUnicodeQuotes = postgres || dialect === "generic";
  const backslashEscapesStrings = mySqlFamily || clickhouse;
  const wordStart = clickhouse ? /[A-Za-z_]/ : /[A-Za-z_\u0080-\uFFFF]/;
  const wordPart = clickhouse ? /[A-Za-z0-9_$]/ : /[A-Za-z0-9_$\u0080-\uFFFF]/;
  let i = 0;
  let prevWasDot = false;

  while (i < sql.length) {
    const ch = sql[i]!;
    const next = sql[i + 1];

    // ClickHouse uses Unicode whitespace, while PostgreSQL treats NBSP as an identifier character.
    if (clickhouse ? /\p{White_Space}/u.test(ch) : /[ \t\n\r\f\v]/.test(ch)) {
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
      if (depth > 0) return null;
      continue;
    }

    // E'...' requires an adjacent prefix at an identifier boundary.
    if (ch === "'") {
      const escapePrefix = (sql[i - 1] === "E" || sql[i - 1] === "e") &&
        !/[A-Za-z0-9_$\u0080-\uFFFF]/.test(sql[i - 2] ?? "");
      const backslashEscapes = backslashEscapesStrings || escapePrefix;
      i += 1;
      const start = i;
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
      tokens.push({ kind: "string", value: sql.slice(start, i) });
      i += 1;
      prevWasDot = false;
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
      const raw = sql.slice(start, i);
      tokens.push({ kind: "identifier", value: raw.toUpperCase(), name: raw.split(quote + quote).join(quote) });
      i += 1;
      prevWasDot = false;
      continue;
    }

    // PostgreSQL Unicode strings and identifiers use the same optional UESCAPE clause.
    const unicodeQuote = sql[i + 2];
    if (
      postgresUnicodeQuotes && (ch === "U" || ch === "u") && next === "&" &&
      (unicodeQuote === '"' || unicodeQuote === "'") && !POSTGRES_IDENTIFIER_PART.test(sql[i - 1] ?? "")
    ) {
      const unicode = scanPostgresUnicodeQuoted(sql, i, unicodeQuote);
      if (!unicode) return null;
      if (unicodeQuote === '"') {
        if (!unicode.value) return null;
        // pg_query_go decodes these before the Backend checks function and keyword names.
        tokens.push({ kind: "identifier", value: unicode.value.toUpperCase(), name: unicode.value });
      } else {
        tokens.push({ kind: "string", value: unicode.value });
      }
      i = unicode.end;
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

    const comparison = /^(?:==|!=|<>|<=|>=|[=<>])/.exec(sql.slice(i, i + 2))?.[0];
    if (comparison) {
      tokens.push({ kind: "compare", value: comparison });
      prevWasDot = false;
      i += comparison.length;
      continue;
    }

    // Only PostgreSQL reuses `:=` for named arguments; every other dialect's guard rejects user-variable assignment.
    if (ch === ":" && next === "=") {
      tokens.push({ kind: "assign" });
      prevWasDot = false;
      i += 2;
      continue;
    }

    if (ch === "(" || ch === ")") {
      tokens.push({ kind: ch === "(" ? "lparen" : "rparen" });
      prevWasDot = false;
      i += 1;
      continue;
    }

    if (ch === ".") {
      tokens.push({ kind: "dot" });
      prevWasDot = true;
      i += 1;
      continue;
    }

    if (clickhouse && /[0-9]/.test(ch)) {
      let end = i + 1;
      while (end < sql.length && /[0-9]/.test(sql[end]!)) end += 1;
      if (sql[end] === "." && /[0-9]/.test(sql[end + 1] ?? "")) {
        end += 2;
        while (end < sql.length && /[0-9]/.test(sql[end]!)) end += 1;
      }
      tokens.push({ kind: "digits", value: sql.slice(i, end) });
      prevWasDot = false;
      i = end;
      continue;
    }

    if (wordStart.test(ch)) {
      let end = i + 1;
      while (end < sql.length && wordPart.test(sql[end]!)) {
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

// The parser reads these as modifiers or operators at the start of a SELECT list.
const CLICKHOUSE_FIRST_PROJECTION_KEYWORDS = new Set(["DISTINCT", "ON", "TOP"]);
const CLICKHOUSE_GROUP_BY_KEYWORDS = new Set(["ALL", "CUBE", "DISTINCT", "ROLLUP"]);
const CLICKHOUSE_ORDER_DIRECTIONS = new Set(["ASC", "DESC", "ASCENDING", "DESCENDING"]);
// Mirrors reservedKeywords in clickhouse-sql-parser v0.5.7. Most expressions can
// still use these names when the next token makes the identifier unambiguous.
const CLICKHOUSE_RESERVED_KEYWORDS = new Set([
  "ALTER", "AND", "AS", "BETWEEN", "BY", "CASE", "CREATE", "CROSS", "DESCRIBE", "DISTINCT", "DROP", "ELSE",
  "EXCEPT", "EXPLAIN", "FORMAT", "FROM", "GRANT", "GROUP", "HAVING", "ILIKE", "IN", "INNER", "INSERT",
  "INTERVAL", "INTO", "IS", "KILL", "LIKE", "LIMIT", "NOT", "OFFSET", "ON", "OPTIMIZE", "OR", "ORDER",
  "PREWHERE", "RENAME", "SELECT", "SETTINGS", "SHOW", "THEN", "TRUNCATE", "UNION", "USE", "USING",
  "WHEN", "WHERE", "WINDOW", "WITH",
]);
// These also begin operators or modifiers after count(), before a bare alias can be read.
const CLICKHOUSE_DISALLOWED_BARE_ALIASES = new Set([
  ...CLICKHOUSE_RESERVED_KEYWORDS, "APPLY", "GLOBAL", "OVER", "REGEXP", "REPLACE",
]);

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

const FROM_ITEM_TERMINATORS = new Set([
  "SELECT", "VALUES", "WHERE", "GROUP", "HAVING", "ORDER", "LIMIT", "OFFSET", "WINDOW",
  "UNION", "INTERSECT", "EXCEPT", "FETCH", "RETURNING", "FOR",
]);

// A comma before a CTE-named item starts another table reference only in the same query's FROM list.
function isCommaSeparatedFromItem(tokens: readonly SqlToken[], index: number): boolean {
  if (tokens[index - 1]?.kind !== "comma") return false;
  let depth = 0;
  for (let position = index - 2; position >= 0; position -= 1) {
    const token = tokens[position]!;
    if (token.kind === "rparen") {
      depth += 1;
    } else if (token.kind === "lparen") {
      if (depth === 0) return false;
      depth -= 1;
    } else if (depth === 0) {
      const keyword = sqlKeyword(token);
      if (keyword === "FROM") return true;
      if (keyword !== undefined && FROM_ITEM_TERMINATORS.has(keyword)) return false;
    }
  }
  return false;
}

type CteScope = {
  declarations: { name: string; nameIndex: number; visibleStart: number; visibleEnd: number }[];
  queryStart: number;
};

function hasForbiddenSqlTokens(
  tokens: readonly SqlToken[],
  dialect: ByoaSqlDialect,
  outerCte?: CteScope,
): boolean {
  const declarations = collectCteScopes(tokens, outerCte).flatMap((scope) => scope.declarations);
  const cteNameIndexes = new Set(declarations.map(({ nameIndex }) => nameIndex));
  const parenStack: ("call" | "group")[] = [];
  return tokens.some((token, index) => {
    if (token.kind === "lparen") {
      const previous = tokens[index - 1];
      const next = sqlKeyword(tokens[index + 1]);
      // Only SUBSTRING/OVERLAY use `... FROM ... FOR <length>`; all other parens,
      // including JSON_ARRAY(SELECT ...) and ARRAY(SELECT ...), stay grouped.
      const isCall = (sqlKeyword(previous) === "SUBSTRING" || sqlKeyword(previous) === "OVERLAY") &&
        next !== "SELECT" && next !== "WITH";
      parenStack.push(isCall ? "call" : "group");
    } else if (token.kind === "rparen") {
      parenStack.pop();
    }
    if (token.kind === "assign") return dialect !== "postgresql";
    if (token.kind !== "word" && token.kind !== "identifier") return false;
    if (cteNameIndexes.has(index)) return false;
    if (FORBIDDEN_FUNCTIONS.has(token.value) && tokens[index + 1]?.kind === "lparen") return true;
    if (sqlKeyword(token) === "FOR" && parenStack.at(-1) !== "call") {
      const mode = sqlKeyword(tokens[index + 1]);
      if (mode === "SHARE" || mode === "UPDATE" ||
        (mode === "KEY" && sqlKeyword(tokens[index + 2]) === "SHARE") ||
        (mode === "NO" && sqlKeyword(tokens[index + 2]) === "KEY" &&
          sqlKeyword(tokens[index + 3]) === "UPDATE")) return true;
    }
    if (token.kind !== "word" || token.dotPrefixed || !FORBIDDEN_MUTATION_KEYWORDS.has(token.value)) return false;
    // A declared CTE may be named like an UPDATE/DELETE keyword; only its declaration and its
    // table reference inside its own WITH scope are read-only, never a mutation statement.
    const previous = sqlKeyword(tokens[index - 1]);
    const next = tokens[index + 1];
    if (token.value === "REPLACE" && index > 0 && next?.kind === "lparen") return false;
    if (next?.kind === "lparen" || !declarations.some(({ name, visibleStart, visibleEnd }) =>
      name === token.value && index >= visibleStart && index < visibleEnd,
    )) return true;
    return !(previous === "FROM" || previous === "JOIN" || previous === "TABLE" ||
      next?.kind === "dot" || isCommaSeparatedFromItem(tokens, index));
  });
}

function readCteDeclarations(tokens: readonly SqlToken[], start: number, scopeEnd: number): CteScope | null {
  const recursive = sqlKeyword(tokens[start + 1]) === "RECURSIVE";
  const declarations: CteScope["declarations"] = [];
  let index = start + (recursive ? 2 : 1);
  while (true) {
    const nameIndex = index;
    const name = tokens[index];
    if (name?.kind !== "identifier" && (name?.kind !== "word" || name.dotPrefixed)) return null;
    index += 1;
    if (tokens[index]?.kind === "lparen") {
      index = skipSqlParentheses(tokens, index);
      if (index === -1) return null;
    }
    if (sqlKeyword(tokens[index]) !== "AS") return null;
    index += 1;
    if (sqlKeyword(tokens[index]) === "NOT") {
      index += 1;
      if (sqlKeyword(tokens[index]) !== "MATERIALIZED") return null;
    }
    if (sqlKeyword(tokens[index]) === "MATERIALIZED") index += 1;
    const bodyStart = index + 1;
    index = skipSqlParentheses(tokens, index);
    if (index === -1) return null;
    // Non-recursive CTEs cannot name themselves, so they start after their own body.
    declarations.push({ name: name.value, nameIndex, visibleStart: recursive ? bodyStart : index, visibleEnd: scopeEnd });
    if (tokens[index]?.kind !== "comma") break;
    index += 1;
  }
  return index < scopeEnd ? { declarations, queryStart: index } : null;
}

function collectCteScopes(tokens: readonly SqlToken[], outerCte?: CteScope): CteScope[] {
  const scopes = outerCte ? [outerCte] : [];
  const opens: number[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    if (tokens[index]?.kind === "lparen") opens.push(index);
    if (tokens[index]?.kind !== "rparen") continue;
    const open = opens.pop();
    if (open === undefined || sqlKeyword(tokens[open + 1]) !== "WITH") continue;
    const nested = readCteDeclarations(tokens, open + 1, index);
    if (!nested) continue;
    const body = tokens[nested.queryStart];
    const keyword = sqlKeyword(body);
    if (body?.kind !== "lparen" && keyword !== "SELECT" && keyword !== "TABLE" && keyword !== "VALUES") continue;
    scopes.push(nested);
  }
  return scopes;
}

function clickHouseAliasName(token: SqlToken | undefined): string | undefined {
  // After AS, the parser accepts any keyword. chColumnName still enforces the identifier format.
  if (token?.kind === "identifier" || (token?.kind === "word" && !token.dotPrefixed)) {
    return CLICKHOUSE_IDENTIFIER.test(token.name) ? token.name : undefined;
  }
  return undefined;
}

function clickHouseTableName(token: SqlToken | undefined): string | undefined {
  if (CLICKHOUSE_RESERVED_KEYWORDS.has(sqlKeyword(token) ?? "")) return undefined;
  return clickHouseAliasName(token);
}

function clickHouseFromTableName(token: SqlToken | undefined): string | undefined {
  if (token?.kind === "string") {
    return CLICKHOUSE_IDENTIFIER.test(token.value) ? token.value : undefined;
  }
  return clickHouseTableName(token);
}

function clickHouseColumnName(token: SqlToken | undefined): string | undefined {
  // NOT starts a unary expression before the parser considers identifier lookahead.
  return sqlKeyword(token) === "NOT" ? undefined : clickHouseAliasName(token);
}

const CLICKHOUSE_COMPARISON_OPERATORS = new Set(["=", "==", "!=", "<>", "<", "<=", ">", ">="]);
const CLICKHOUSE_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const CLICKHOUSE_MAX_PREDICATE_DEPTH = 32;
const CLICKHOUSE_MAX_PREDICATE_LITERALS = 32;
const CLICKHOUSE_MAX_UINT64 = BigInt("18446744073709551615");
const CLICKHOUSE_MAX_STRING_BYTES = 1024;

// Mirrors internal/service/clickhouse_predicate.go: AND binds tighter than OR, NOT is only
// accepted inside BETWEEN, and the aggregate alias cannot be filtered.
function isValidClickHousePredicate(
  tokens: readonly SqlToken[],
  countAlias: string | undefined,
): boolean {
  let position = 0;
  let literals = 0;

  const atKeyword = (value: string) => sqlKeyword(tokens[position]) === value;
  function acceptKeyword(value: string): boolean {
    if (!atKeyword(value)) return false;
    position += 1;
    return true;
  }

  function literal(): boolean {
    const token = tokens[position];
    if (literals >= CLICKHOUSE_MAX_PREDICATE_LITERALS) return false;
    const valid = token?.kind === "digits"
      // Mirrors chFilterValue: base-10 unsigned integers only, bounded by UInt64.
      ? /^\d+$/.test(token.value) && BigInt(token.value) <= CLICKHOUSE_MAX_UINT64
      : token?.kind === "string" && !/[\\\r\n\0]/.test(token.value) &&
        new TextEncoder().encode(token.value.replaceAll("''", "'")).length <= CLICKHOUSE_MAX_STRING_BYTES;
    if (!valid) return false;
    position += 1;
    literals += 1;
    return true;
  }

  function column(): boolean {
    const name = clickHouseColumnName(tokens[position]);
    if (name === undefined || name === countAlias) return false;
    position += 1;
    return true;
  }

  // Returns the AST height of the parsed predicate: the number of binary or parenthesized
  // ancestors above a comparison. This equals the depth Go's compile() reaches.
  function atom(depth: number): number | null {
    if (tokens[position]?.kind === "lparen") {
      position += 1;
      // The parser tries a DISTINCT list or a subquery at this position.
      if (depth >= CLICKHOUSE_MAX_PREDICATE_DEPTH || atKeyword("DISTINCT") || atKeyword("SELECT")) return null;
      const inner = disjunction(depth + 1);
      if (inner === null || tokens[position]?.kind !== "rparen") return null;
      position += 1;
      return inner + 1;
    }
    if (!column()) return null;
    if (atKeyword("NOT")) {
      position += 1;
      return acceptKeyword("BETWEEN") && literal() && acceptKeyword("AND") && literal() ? 0 : null;
    }
    if (acceptKeyword("BETWEEN")) return literal() && acceptKeyword("AND") && literal() ? 0 : null;
    const comparison = tokens[position];
    if (comparison?.kind !== "compare" || !CLICKHOUSE_COMPARISON_OPERATORS.has(comparison.value)) return null;
    position += 1;
    return literal() ? 0 : null;
  }

  function conjunction(depth: number): number | null {
    let height = atom(depth);
    if (height === null) return null;
    while (acceptKeyword("AND")) {
      const right = atom(depth);
      if (right === null) return null;
      height = Math.max(height, right) + 1;
    }
    return height;
  }

  function disjunction(depth: number): number | null {
    let height = conjunction(depth);
    if (height === null) return null;
    while (acceptKeyword("OR")) {
      const right = conjunction(depth);
      if (right === null) return null;
      height = Math.max(height, right) + 1;
    }
    return height;
  }

  const height = disjunction(0);
  return height !== null && height <= CLICKHOUSE_MAX_PREDICATE_DEPTH && position === tokens.length;
}

function isValidGovernedClickHouseSelect(tokens: readonly SqlToken[]): boolean {
  const columns = new Set<string>();
  let countAlias: string | undefined;
  let index = 1;
  while (true) {
    let name = clickHouseColumnName(tokens[index]);
    const keyword = sqlKeyword(tokens[index]);
    if (!name || columns.size === 8 ||
      (columns.size === 0 && CLICKHOUSE_FIRST_PROJECTION_KEYWORDS.has(keyword ?? ""))) return false;
    const isCount = name.toUpperCase() === "COUNT" && tokens[index + 1]?.kind === "lparen";
    index += 1;
    if (isCount) {
      if (countAlias) return false;
      index += 1;
      if (tokens[index]?.kind === "star") index += 1;
      if (tokens[index]?.kind !== "rparen") return false;
      index += 1;
      name = "count";
      const aliasKeyword = sqlKeyword(tokens[index]);
      if (aliasKeyword === "AS") {
        const alias = clickHouseAliasName(tokens[index + 1]);
        if (!alias) return false;
        name = alias;
        index += 2;
      } else if (!CLICKHOUSE_DISALLOWED_BARE_ALIASES.has(aliasKeyword ?? "")) {
        const alias = clickHouseAliasName(tokens[index]);
        if (alias) {
          name = alias;
          index += 1;
        }
      }
      countAlias = name;
    }
    if (columns.has(name)) return false;
    columns.add(name);
    if (tokens[index]?.kind !== "comma") break;
    index += 1;
  }

  if (sqlKeyword(tokens[index]) !== "FROM" || !clickHouseFromTableName(tokens[index + 1])) return false;
  index += 2;
  if (sqlKeyword(tokens[index]) === "WHERE") {
    const start = ++index;
    while (index < tokens.length) {
      const keyword = sqlKeyword(tokens[index]);
      // The clause names can also be predicate columns, as in WHERE order = 1.
      if (((keyword === "GROUP" || keyword === "ORDER") && sqlKeyword(tokens[index + 1]) === "BY") ||
        (keyword === "LIMIT" && tokens[index + 1]?.kind === "digits")) break;
      index += 1;
    }
    if (!isValidClickHousePredicate(tokens.slice(start, index), countAlias)) return false;
  }

  let grouped = false;
  if (sqlKeyword(tokens[index]) === "GROUP") {
    const groupToken = tokens[index + 2];
    const group = clickHouseColumnName(groupToken);
    if (sqlKeyword(tokens[index + 1]) !== "BY" || !countAlias ||
      !group || group === countAlias || !columns.has(group) ||
      CLICKHOUSE_GROUP_BY_KEYWORDS.has(sqlKeyword(groupToken) ?? "")) return false;
    grouped = true;
    index += 3;
  }
  if (countAlias && columns.size !== (grouped ? 2 : 1)) return false;

  if (sqlKeyword(tokens[index]) === "ORDER") {
    const orderToken = tokens[index + 2];
    const order = clickHouseColumnName(orderToken);
    if (sqlKeyword(tokens[index + 1]) !== "BY" || !order || !columns.has(order)) return false;
    index += 3;
    if (CLICKHOUSE_ORDER_DIRECTIONS.has(sqlKeyword(tokens[index]) ?? "")) {
      const keyword = sqlKeyword(orderToken);
      // A direction does not disambiguate a reserved name. INTERVAL falls back
      // to an identifier, while CAST and EXTRACT start dedicated expressions.
      if (keyword !== "INTERVAL" &&
        (!clickHouseTableName(orderToken) || keyword === "CAST" || keyword === "EXTRACT")) return false;
      index += 1;
    }
  }
  if (sqlKeyword(tokens[index]) === "LIMIT") {
    const limit = tokens[index + 1];
    if (limit?.kind !== "digits" || !/^\d+$/.test(limit.value) ||
      BigInt(limit.value) > BigInt("18446744073709551615")) return false;
    index += 2;
  }
  return index === tokens.length;
}

function isStatementReadOnly(tokens: readonly SqlToken[], dialect: ByoaSqlDialect): boolean {
  if (dialect === "clickhouse") {
    // The governed grammar consumes the entire SELECT and allows mutation words as identifiers.
    return sqlKeyword(tokens[0]) === "SELECT" && isValidGovernedClickHouseSelect(tokens);
  }

  let startIndex = 0;
  while (tokens[startIndex]?.kind === "lparen") startIndex += 1;
  const first = sqlKeyword(tokens[startIndex]);
  if (first === "WITH") {
    const statement = tokens.slice(startIndex);
    const scopeEnd = startIndex === 0 ? statement.length : skipSqlParentheses(tokens, startIndex - 1) - startIndex - 1;
    const outer = readCteDeclarations(statement, 0, scopeEnd);
    return outer !== null && sqlKeyword(statement[outer.queryStart]) === "SELECT" &&
      !hasForbiddenSqlTokens(statement, dialect, outer);
  }
  return first === "SELECT" && !hasForbiddenSqlTokens(tokens, dialect);
}

function trimSqlBoundaryWhitespace(value: string, dialect: ByoaSqlDialect): string {
  return dialect === "clickhouse"
    ? value.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "")
    : value.replace(/^[ \t\n\r\f\v]+|[ \t\n\r\f\v]+$/g, "");
}

/**
 * Deterministic client-side pre-filter for SQL proposals offered as one-click
 * worksheet draft inserts. Rejects obvious mutations, multiple statements,
 * and empty or oversized blocks. The backend still enforces
 * authoritative read-only governance whenever an operator manually clicks Run.
 */
export function isReadOnlySqlProposal(sql: string, dialect: ByoaSqlDialect = "generic"): boolean {
  if (typeof sql !== "string") return false;
  const trimmed = trimSqlBoundaryWhitespace(sql, dialect);
  if (!trimmed) return false;
  const maxBytes = dialect === "clickhouse" ? MAX_CLICKHOUSE_PROPOSAL_UTF8_BYTES : MAX_PROPOSAL_UTF8_BYTES;
  if (new TextEncoder().encode(trimmed).byteLength > maxBytes) {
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

function normalizeBlockSql(lines: readonly string[], fenceIndent: number, dialect: ByoaSqlDialect): string {
  const dedented = lines.map((line) => line.replace(/^ {0,3}/, (indent) => indent.slice(fenceIndent)));
  return trimSqlBoundaryWhitespace(dedented.join("\n"), dialect);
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
        const sql = normalizeBlockSql(blockLines, fenceIndent, dialect);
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
