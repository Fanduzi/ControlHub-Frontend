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

const ALLOWED_LEADING_KEYWORDS = new Set([
  "SELECT",
  "WITH",
  "SHOW",
  "DESCRIBE",
  "DESC",
  "EXPLAIN",
  "VALUES",
  "TABLE",
]);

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
]);

type SqlToken =
  | { kind: "word"; value: string; dotPrefixed: boolean }
  | { kind: "lparen" }
  | { kind: "semicolon" }
  | { kind: "other" };

function matchDollarTag(source: string, index: number): string | null {
  if (source[index] !== "$") return null;
  let end = index + 1;
  while (end < source.length && /[A-Za-z0-9_]/.test(source[end]!)) {
    end += 1;
  }
  if (end < source.length && source[end] === "$") {
    return source.slice(index, end + 1);
  }
  return null;
}

function tokenizeSqlForSafety(sql: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  let i = 0;
  let prevWasDot = false;

  while (i < sql.length) {
    const ch = sql[i]!;
    const next = sql[i + 1];

    // Whitespace
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // Line comment (-- ...)
    if (ch === "-" && next === "-") {
      i += 2;
      while (i < sql.length && sql[i] !== "\n") i += 1;
      continue;
    }

    // MySQL line comment (# ...)
    if (ch === "#") {
      i += 1;
      while (i < sql.length && sql[i] !== "\n") i += 1;
      continue;
    }

    // Block comment (/* ... */), handling nested comments conservatively
    if (ch === "/" && next === "*") {
      i += 2;
      let depth = 1;
      while (i < sql.length && depth > 0) {
        if (sql[i] === "/" && sql[i + 1] === "*") {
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

    // Single-quoted string literal
    if (ch === "'") {
      i += 1;
      while (i < sql.length) {
        if (sql[i] === "\\" && i + 1 < sql.length) {
          i += 2;
        } else if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
        } else if (sql[i] === "'") {
          i += 1;
          break;
        } else {
          i += 1;
        }
      }
      prevWasDot = false;
      tokens.push({ kind: "other" });
      continue;
    }

    // Double-quoted or backtick-quoted identifier
    if (ch === '"' || ch === "`") {
      const quote = ch;
      i += 1;
      while (i < sql.length) {
        if (sql[i] === quote && sql[i + 1] === quote) {
          i += 2;
        } else if (sql[i] === quote) {
          i += 1;
          break;
        } else {
          i += 1;
        }
      }
      prevWasDot = false;
      tokens.push({ kind: "other" });
      continue;
    }

    // PostgreSQL dollar-quoted string ($tag$...$tag$)
    if (ch === "$") {
      const tag = matchDollarTag(sql, i);
      if (tag) {
        const closeIdx = sql.indexOf(tag, i + tag.length);
        i = closeIdx === -1 ? sql.length : closeIdx + tag.length;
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

    if (ch === "(") {
      tokens.push({ kind: "lparen" });
      prevWasDot = false;
      i += 1;
      continue;
    }

    if (ch === ".") {
      prevWasDot = true;
      i += 1;
      continue;
    }

    if (/[A-Za-z_]/.test(ch)) {
      let end = i + 1;
      while (end < sql.length && /[A-Za-z0-9_$]/.test(sql[end]!)) {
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

function isStatementReadOnly(tokens: readonly SqlToken[]): boolean {
  let startIndex = 0;
  while (startIndex < tokens.length && tokens[startIndex]!.kind === "lparen") {
    startIndex += 1;
  }

  const first = tokens[startIndex];
  if (!first || first.kind !== "word" || first.dotPrefixed) {
    return false;
  }
  if (!ALLOWED_LEADING_KEYWORDS.has(first.value)) {
    return false;
  }

  let prevWord: string | null = null;
  for (const token of tokens) {
    if (token.kind !== "word") {
      prevWord = null;
      continue;
    }
    if (!token.dotPrefixed) {
      if (FORBIDDEN_MUTATION_KEYWORDS.has(token.value)) {
        return false;
      }
      if (
        prevWord === "INTO" &&
        (token.value === "OUTFILE" || token.value === "DUMPFILE")
      ) {
        return false;
      }
      prevWord = token.value;
    } else {
      prevWord = null;
    }
  }

  return true;
}

/**
 * Deterministic client-side pre-filter for SQL proposals offered as one-click
 * worksheet draft inserts. Rejects obvious mutations/DDL/DCL, multi-statement
 * mutation payloads, and empty or oversized blocks. The backend still enforces
 * authoritative read-only governance whenever an operator manually clicks Run.
 */
export function isReadOnlySqlProposal(sql: string): boolean {
  if (typeof sql !== "string") return false;
  const trimmed = sql.trim();
  if (!trimmed) return false;
  if (new TextEncoder().encode(trimmed).byteLength > MAX_PROPOSAL_UTF8_BYTES) {
    return false;
  }

  const tokens = tokenizeSqlForSafety(trimmed);
  const statements: SqlToken[][] = [];
  let current: SqlToken[] = [];
  for (const token of tokens) {
    if (token.kind === "semicolon") {
      if (current.length > 0) {
        statements.push(current);
        current = [];
      }
    } else {
      current.push(token);
    }
  }
  if (current.length > 0) {
    statements.push(current);
  }

  if (statements.length === 0) {
    return false;
  }
  return statements.every(isStatementReadOnly);
}

function normalizeBlockSql(lines: readonly string[]): string {
  const nonEmpty = lines.filter((line) => line.trim().length > 0);
  if (nonEmpty.length === 0) return "";
  let minIndent = Infinity;
  for (const line of nonEmpty) {
    const match = /^[ \t]*/.exec(line);
    const indent = match ? match[0].length : 0;
    if (indent < minIndent) minIndent = indent;
  }
  const dedented =
    minIndent > 0 && Number.isFinite(minIndent)
      ? lines.map((line) => line.slice(Math.min(minIndent, line.length)))
      : lines;
  return dedented.join("\n").trim();
}

/**
 * Extracts deduplicated, trimmed, read-only SQL proposals from fenced
 * Markdown code blocks (`sql`, `mysql`, `postgresql`, `postgres`, `psql`,
 * `clickhouse`, `tidb`).
 */
export function extractSqlProposals(markdown: string): string[] {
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
  let fenceMatchesSql = false;
  let blockLines: string[] = [];

  const openFenceRe = /^ {0,3}(`{3,}|~{3,})([^\n]*)$/;

  for (const line of lines) {
    if (!inFence) {
      const match = openFenceRe.exec(line);
      if (match) {
        const marker = match[1]!;
        const info = match[2]!.trim();
        // Per CommonMark, backtick info strings cannot contain backticks.
        if (marker[0] === "`" && info.includes("`")) {
          continue;
        }
        inFence = true;
        fenceChar = marker[0] as "`" | "~";
        fenceLen = marker.length;
        const language = (info.split(/\s+/)[0] ?? "").toLowerCase();
        fenceMatchesSql = SUPPORTED_SQL_FENCE_LANGUAGES.has(language);
        blockLines = [];
      }
      continue;
    }

    const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}[ \\t]*$`);
    if (closeRe.test(line)) {
      if (fenceMatchesSql) {
        const sql = normalizeBlockSql(blockLines);
        if (sql && !seen.has(sql) && isReadOnlySqlProposal(sql)) {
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
