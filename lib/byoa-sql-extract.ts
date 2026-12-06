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

export type ByoaSqlDialect = "mysql" | "postgresql" | "clickhouse" | "tidb" | "generic";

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
