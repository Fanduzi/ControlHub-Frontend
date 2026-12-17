/**
 * Read-only SQL completion source for CodeMirror.
 *
 * Provides a governed vocabulary matching the backend SQL guard:
 * - Approved read-only keywords and safe built-in functions
 * - Schema-aware completions from loaded metadata
 * - Async column fetching (concurrency belongs to schema catalog)
 * - Conservative statement-boundary parser (UX-only, not security boundary)
 *
 * This module is NOT a security boundary. The backend guard is authoritative.
 */

import type { Completion } from "@codemirror/autocomplete";
import type { EditorState } from "@codemirror/state";

import {
  sqlStatementAtPosition,
  sqlStatementRanges,
} from "@/lib/sql-run-scope";

// ────────────────────────────────────────────────────────────
// Types
// ────────────────────────────────────────────────────────────

/** Metadata attached to a table/view completion from team business notes or DB comments. */
export type SchemaTableNote = {
  readonly businessNote: string;
  readonly tags?: readonly string[];
  readonly comment?: string;
};

/** Metadata attached to a column completion from DB metadata and/or team business notes. */
export type SchemaColumnNote = {
  readonly businessNote?: string;
  readonly tags?: readonly string[];
  readonly comment?: string;
  readonly dataType?: string;
};

/** Schema namespace fed into the completion system. */
export type SchemaNamespace = {
  readonly tables: ReadonlyArray<{ readonly name: string; readonly kind: "table" | "view" }>;
  readonly databases?: readonly string[];
  readonly loadedColumns?: Readonly<Record<string, readonly string[]>>;
  readonly tableNotes?: Readonly<Record<string, SchemaTableNote>>;
  readonly columnNotes?: Readonly<Record<string, Readonly<Record<string, SchemaColumnNote>>>>;
};

/** Async column fetcher signature. */
export type TableColumnFetcher = (table: string) => Promise<readonly string[]>;

// ────────────────────────────────────────────────────────────
// Approved read-only vocabulary
// ────────────────────────────────────────────────────────────

/** Read-only SQL keywords approved for autocompletion. */
export const APPROVED_KEYWORDS: readonly string[] = [
  // Query commands
  "SELECT", "SHOW", "DESCRIBE", "DESC", "EXPLAIN",
  // Read-only clauses
  "FROM", "JOIN", "INNER JOIN", "LEFT JOIN", "RIGHT JOIN", "CROSS JOIN",
  "ON", "WHERE", "GROUP BY", "HAVING", "ORDER BY", "LIMIT", "OFFSET",
  "WITH", "AS", "UNION", "INTERSECT", "EXCEPT",
  // Additional read-only clauses
  "DISTINCT", "ALL", "BETWEEN", "IN", "LIKE", "IS", "NOT", "NULL",
  "AND", "OR", "CASE", "WHEN", "THEN", "ELSE", "END",
  "ASC", "DESC", "TOP", "INTO", "VALUES",
  // Safe built-in functions
  "COUNT", "SUM", "AVG", "MIN", "MAX",
  "COALESCE", "IF", "IFNULL", "CONCAT", "LENGTH", "UPPER", "LOWER",
  "TRIM", "LTRIM", "RTRIM", "SUBSTRING", "REPLACE",
  "NOW", "CURDATE", "CURTIME", "DATE", "YEAR", "MONTH", "DAY",
  "CAST", "CONVERT", "ROUND", "FLOOR", "CEIL", "ABS",
  "JSON_EXTRACT", "JSON_LENGTH", "JSON_CONTAINS",
  "GROUP_CONCAT", "DISTINCT",
];

/** Keywords forbidden from autocompletion (write/DDL/session/transaction/locking). */
export const FORBIDDEN_KEYWORDS: readonly string[] = [
  // Write
  "INSERT", "UPDATE", "DELETE",
  // DDL
  "CREATE", "ALTER", "DROP", "TRUNCATE",
  // Session
  "CALL", "SET", "USE", "GRANT",
  // Transaction
  "BEGIN", "COMMIT", "ROLLBACK",
  // Locking
  "LOCK", "UNLOCK",
];

// ────────────────────────────────────────────────────────────
// Completion builders
// ────────────────────────────────────────────────────────────

export const DEFAULT_BUSINESS_NOTE_PREFIX = "Business note: ";

export type CompletionFormatOptions = {
  readonly businessNotePrefix?: string;
};

/**
 * Format SQL comment, team business note, and tags into a single completion info string.
 * Returns undefined when no non-empty metadata is available.
 */
export function formatCompletionNoteInfo(
  meta:
    | {
        readonly dataType?: string;
        readonly comment?: string;
        readonly businessNote?: string;
        readonly tags?: readonly string[];
      }
    | undefined,
  options?: CompletionFormatOptions,
): string | undefined {
  if (!meta) return undefined;
  const dataType = meta.dataType?.trim() ?? "";
  const comment = meta.comment?.trim() ?? "";
  const businessNote = meta.businessNote?.trim() ?? "";
  const tags = (meta.tags ?? []).map((tag) => tag.trim()).filter(Boolean);
  const notePrefix = options?.businessNotePrefix ?? DEFAULT_BUSINESS_NOTE_PREFIX;

  const headerParts: string[] = [];
  if (dataType) headerParts.push(dataType);
  if (comment) headerParts.push(comment);
  const headerLine = headerParts.join(" — ");

  const teamParts: string[] = [];
  if (businessNote) {
    teamParts.push(`${notePrefix}${businessNote}`);
  }
  if (tags.length > 0) {
    teamParts.push(tags.map((tag) => `[${tag}]`).join(" "));
  }
  const teamLine = teamParts.join(" · ");

  if (headerLine && teamLine) {
    return `${headerLine}\n${teamLine}`;
  }
  if (teamLine) return teamLine;
  if (headerLine) return headerLine;
  return undefined;
}

/** Build a column completion item enriched with optional data type, DB comment, and team business note. */
export function buildColumnCompletion(
  columnName: string,
  meta?: SchemaColumnNote,
  overrides?: Partial<Completion>,
  options?: CompletionFormatOptions,
): Completion {
  const info = formatCompletionNoteInfo(meta, options);
  return {
    label: columnName,
    type: "field",
    ...(info ? { info } : {}),
    ...overrides,
  };
}

/** Build keyword completions from the approved vocabulary. */
export function buildKeywordCompletions(): Completion[] {
  return APPROVED_KEYWORDS.map((kw) => ({
    label: kw,
    type: "keyword",
  }));
}

/** Build table/view completions from schema namespace. */
export function buildTableCompletions(
  ns: SchemaNamespace,
  options?: CompletionFormatOptions,
): Completion[] {
  return ns.tables.map((t) => {
    const meta =
      ns.tableNotes && Object.hasOwn(ns.tableNotes, t.name)
        ? ns.tableNotes[t.name]
        : undefined;
    const info = formatCompletionNoteInfo(meta, options);
    return {
      label: t.name,
      type: t.kind === "view" ? "view" : "table",
      ...(info ? { info } : {}),
    };
  });
}

/** Build database-qualified completions. */
export function buildDatabaseQualifiedCompletions(ns: SchemaNamespace): Completion[] {
  if (!ns.databases || ns.databases.length === 0) {
    return [];
  }
  return ns.databases.map((db) => ({
    label: db,
    type: "database",
  }));
}

/**
 * Build column completions for a dot-triggered `table.` or `alias.` reference.
 *
 * If columns are already loaded in the namespace, returns them immediately.
 * Otherwise calls the fetcher. Failure degrades to an empty list.
 */
export async function buildColumnCompletionsForDot(
  prefix: string,
  ns: SchemaNamespace,
  fetcher: TableColumnFetcher,
  aliases?: Readonly<Record<string, string>>,
  options?: CompletionFormatOptions,
): Promise<readonly Completion[]> {
  const tableName = aliases?.[prefix] ?? prefix;
  const tableColumnsMeta =
    ns.columnNotes && Object.hasOwn(ns.columnNotes, tableName)
      ? ns.columnNotes[tableName]
      : undefined;
  const toCompletion = (col: string): Completion =>
    buildColumnCompletion(
      col,
      tableColumnsMeta && Object.hasOwn(tableColumnsMeta, col)
        ? tableColumnsMeta[col]
        : undefined,
      undefined,
      options,
    );

  const loaded = ns.loadedColumns?.[tableName];
  if (loaded) {
    return loaded.map(toCompletion);
  }
  try {
    const columns = await fetcher(tableName);
    return columns.map(toCompletion);
  } catch {
    return [];
  }
}

// ────────────────────────────────────────────────────────────
// Statement parser (UX-only, not security boundary)
// ────────────────────────────────────────────────────────────

/**
 * Parse the active statement from multi-statement input.
 * Returns the statement containing the cursor position.
 * Boundaries come from the shared lang-sql splitter, so `;` inside strings,
 * comments, quoted identifiers or dollar-quoted bodies never splits.
 */
export function parseActiveStatement(state: EditorState, cursorPos: number): string {
  const range = sqlStatementAtPosition(sqlStatementRanges(state), cursorPos);
  if (!range) return "";
  return state.sliceDoc(range.from, range.to).trim();
}

// ────────────────────────────────────────────────────────────
// Alias extraction
// ────────────────────────────────────────────────────────────

/**
 * Extract table aliases from a single SQL statement.
 * Handles: `FROM users u`, `FROM users AS u`, `JOIN orders o`.
 * Returns a map of alias → table name.
 */
export function extractTableAliases(
  statement: string,
): Record<string, string> {
  const aliases: Record<string, string> = {};

  // Match: (FROM|JOIN) [backtick-quoted or word] [AS] [alias]
  // This is a conservative UX parser, not a SQL parser.
  const pattern =
    /(?:FROM|JOIN)\s+(?:`([^`]+)`|(\w+))(?:\s+(?:AS\s+)?(\w+))?/gi;

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(statement)) !== null) {
    const tableName = match[1] ?? match[2]; // backtick-quoted or plain
    const alias = match[3];

    if (tableName && alias) {
      // Exclude common SQL keywords that might be误 captured as aliases
      const upperAlias = alias.toUpperCase();
      if (
        !["ON", "WHERE", "GROUP", "HAVING", "ORDER", "LIMIT", "OFFSET", "SET", "VALUES", "AS"].includes(
          upperAlias,
        )
      ) {
        aliases[alias] = tableName;
      }
    }
  }

  return aliases;
}

/**
 * Extract table references from a single SQL statement.
 * Returns table names (not aliases) from FROM and JOIN clauses.
 * Excludes subquery aliases. Handles `db.table` qualified references.
 */
export function extractTableReferences(statement: string): readonly string[] {
  const refs: string[] = [];
  const seen = new Set<string>();

  // Match: FROM/JOIN followed by a table reference which may be:
  // - `db`.`table` (backtick-quoted, database-qualified)
  // - `table` (backtick-quoted)
  // - db.table (plain, database-qualified)
  // - table (plain)
  const pattern =
    /(?:FROM|JOIN)\s+(?:`[^`]+`\.`([^`]+)`|`([^`]+)`|(\w+)\.(\w+)|(\w+))/gi;

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(statement)) !== null) {
    // Group 1: `db`.`table` → table name
    // Group 2: `table` → table name
    // Group 3+4: db.table → table is group 4
    // Group 5: plain table
    const tableName = match[1] ?? match[2] ?? match[4] ?? match[5];
    if (tableName && !seen.has(tableName)) {
      // Skip if preceded by opening paren (subquery)
      const before = statement.slice(Math.max(0, match.index - 1), match.index);
      if (before === "(") continue;

      seen.add(tableName);
      refs.push(tableName);
    }
  }

  return refs;
}

// ────────────────────────────────────────────────────────────
// Identifier quoting
// ────────────────────────────────────────────────────────────

/**
 * Wrap an identifier in backticks. Does not double-wrap.
 */
export function normalizeQuotedIdentifier(identifier: string): string {
  if (identifier.startsWith("`") && identifier.endsWith("`")) {
    return identifier;
  }
  return `\`${identifier}\``;
}
