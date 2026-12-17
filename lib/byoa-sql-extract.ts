const SQL_FENCE_LANGS = new Set(["sql", "mysql", "postgresql", "postgres", "psql", "clickhouse", "tidb"]);
const MAX_PROPOSAL_UTF8_BYTES = 16 * 1024;
const ALLOWED_START = new Set(["SELECT", "WITH", "EXPLAIN", "SHOW", "DESCRIBE", "DESC"]);
const FORBIDDEN_KEYWORDS = new Set([
  "INSERT", "UPDATE", "DELETE", "DROP", "ALTER", "CREATE", "TRUNCATE",
  "GRANT", "REVOKE", "CALL", "EXEC", "EXECUTE", "MERGE", "REPLACE",
  "SET", "USE", "COPY", "LOAD", "INTO",
]);
const COMMENT_OR_LITERAL_RE =
  /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|''|[^'\\])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\$([A-Za-z_][A-Za-z0-9_]*)?\$[\s\S]*?\$\1\$/g;

const DDL_START_KEYWORDS = new Set([
  "ALTER",
  "CREATE",
  "DROP",
  "TRUNCATE",
  "RENAME",
  "VACUUM",
  "ANALYZE",
  "REPACK",
]);
const DML_OR_CHANGE_START_KEYWORDS = new Set([
  "INSERT", "UPDATE", "DELETE", "MERGE", "REPLACE", "ALTER", "CREATE", "DROP", "TRUNCATE", "RENAME", "WITH",
]);
const SQL_DRAFT_TAG_RE = /\[\[SQL_DRAFT:([\s\S]+?)\]\]/g;

export type ByoaSqlDialect = "mysql" | "postgresql" | "clickhouse" | "tidb" | "generic";
export type ByoaSqlDraftKind = "readonly" | "change";
export interface ByoaSqlDraftBlock {
  sql: string;
  kind: ByoaSqlDraftKind;
}

export function isReadOnlySqlProposal(sql: string, _dialect: ByoaSqlDialect = "generic"): boolean {
  void _dialect;
  if (typeof sql !== "string") return false;
  const trimmed = sql.trim();
  if (!trimmed || new TextEncoder().encode(trimmed).byteLength > MAX_PROPOSAL_UTF8_BYTES) return false;

  let executableComment = false;
  const scrubbed = trimmed.replace(COMMENT_OR_LITERAL_RE, (match) => {
    if (match.startsWith("/*!")) executableComment = true;
    return " ";
  });
  if (executableComment || /['"`]|\/\*/.test(scrubbed)) return false;

  const body = scrubbed.trim().replace(/;+\s*$/, "").trim();
  if (!body || body.includes(";")) return false;

  const words = body.match(/\b[A-Za-z_][A-Za-z0-9_]*\b/g);
  if (!words?.length || !ALLOWED_START.has(words[0]!.toUpperCase())) return false;
  return words.every((w) => !FORBIDDEN_KEYWORDS.has(w.toUpperCase()));
}

function extractSqlLeadingKeyword(sql: string): string | null {
  const scrubbed = sql.trim().replace(COMMENT_OR_LITERAL_RE, " ").trim();
  const match = /^([A-Za-z_][A-Za-z0-9_]*)\b/.exec(scrubbed);
  return match ? match[1]!.toUpperCase() : null;
}

export function inferSqlChangeType(sql: string): "database_ddl" | "database_dml" {
  const first = extractSqlLeadingKeyword(sql);
  if (first && DDL_START_KEYWORDS.has(first)) {
    return "database_ddl";
  }
  return "database_dml";
}

export function isChangeSqlProposal(sql: string): boolean {
  if (typeof sql !== "string") return false;
  const trimmed = sql.trim();
  if (!trimmed || new TextEncoder().encode(trimmed).byteLength > MAX_PROPOSAL_UTF8_BYTES) {
    return false;
  }
  const first = extractSqlLeadingKeyword(trimmed);
  if (!first) return false;
  return DML_OR_CHANGE_START_KEYWORDS.has(first);
}

function classifySqlDraft(sql: string, dialect: ByoaSqlDialect): ByoaSqlDraftBlock | null {
  const trimmed = sql.trim();
  if (!trimmed || new TextEncoder().encode(trimmed).byteLength > MAX_PROPOSAL_UTF8_BYTES) {
    return null;
  }
  if (isReadOnlySqlProposal(trimmed, dialect)) {
    return { sql: trimmed, kind: "readonly" };
  }
  if (isChangeSqlProposal(trimmed)) {
    return { sql: trimmed, kind: "change" };
  }
  return null;
}

export function extractSqlDraftBlocks(
  markdown: string,
  options?: { dialect?: ByoaSqlDialect; extraSqlDrafts?: readonly string[] },
): ByoaSqlDraftBlock[] {
  const dialect = options?.dialect ?? "generic";
  const seen = new Set<string>();
  const blocks: ByoaSqlDraftBlock[] = [];

  const pushCandidate = (rawSql: string) => {
    const classified = classifySqlDraft(rawSql, dialect);
    if (classified && !seen.has(classified.sql)) {
      seen.add(classified.sql);
      blocks.push(classified);
    }
  };

  for (const extra of options?.extraSqlDrafts ?? []) {
    pushCandidate(extra);
  }

  if (typeof markdown === "string" && markdown.trim()) {
    for (const match of markdown.matchAll(SQL_DRAFT_TAG_RE)) {
      if (match[1]) pushCandidate(match[1]);
    }

    let fence: { char: "`" | "~"; len: number; indent: number; isSql: boolean } | null = null;
    let blockLines: string[] = [];

    for (const line of markdown.replace(/\r\n?/g, "\n").split("\n")) {
      if (!fence) {
        const open = /^( {0,3})(`{3,}|~{3,})([^\n]*)$/.exec(line);
        if (!open) continue;
        const [, indent, marker, rawInfo] = open;
        const info = rawInfo!.trim();
        if (marker![0] === "`" && info.includes("`")) continue;
        const lang = (info.split(/\s+/)[0] ?? "").toLowerCase();
        fence = {
          char: marker![0] as "`" | "~",
          len: marker!.length,
          indent: indent!.length,
          isSql: SQL_FENCE_LANGS.has(lang),
        };
        blockLines = [];
      } else if (new RegExp(`^ {0,3}${fence.char}{${fence.len},}[ \\t]*$`).test(line)) {
        if (fence.isSql) {
          const sql = blockLines
            .map((row) => row.replace(/^ {0,3}/, (sp) => sp.slice(fence!.indent)))
            .join("\n")
            .trim();
          pushCandidate(sql);
        }
        fence = null;
        blockLines = [];
      } else if (fence.isSql) {
        blockLines.push(line);
      }
    }
  }

  return blocks;
}

export function extractSqlProposals(markdown: string, dialect: ByoaSqlDialect = "generic"): string[] {
  if (typeof markdown !== "string" || !markdown.trim()) return [];
  const seen = new Set<string>();
  const proposals: string[] = [];
  let fence: { char: "`" | "~"; len: number; indent: number; isSql: boolean } | null = null;
  let blockLines: string[] = [];

  for (const line of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    if (!fence) {
      const open = /^( {0,3})(`{3,}|~{3,})([^\n]*)$/.exec(line);
      if (!open) continue;
      const [, indent, marker, rawInfo] = open;
      const info = rawInfo!.trim();
      if (marker![0] === "`" && info.includes("`")) continue;
      const lang = (info.split(/\s+/)[0] ?? "").toLowerCase();
      fence = { char: marker![0] as "`" | "~", len: marker!.length, indent: indent!.length, isSql: SQL_FENCE_LANGS.has(lang) };
      blockLines = [];
    } else if (new RegExp(`^ {0,3}${fence.char}{${fence.len},}[ \\t]*$`).test(line)) {
      if (fence.isSql) {
        const sql = blockLines
          .map((row) => row.replace(/^ {0,3}/, (sp) => sp.slice(fence!.indent)))
          .join("\n")
          .trim();
        if (sql && !seen.has(sql) && isReadOnlySqlProposal(sql, dialect)) {
          seen.add(sql);
          proposals.push(sql);
        }
      }
      fence = null;
      blockLines = [];
    } else if (fence.isSql) {
      blockLines.push(line);
    }
  }
  return proposals;
}
