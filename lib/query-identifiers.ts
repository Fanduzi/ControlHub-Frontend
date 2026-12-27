export type IdentifierDialect = "mysql" | "postgresql";

export type ObjectIdentifierInput = {
  readonly database: string;
  readonly name: string;
  readonly activeDatabase: string | null;
  /** Object's own PostgreSQL namespace (from ObjectSummary.schema). */
  readonly schema?: string;
  /** Worksheet-pinned PostgreSQL namespace; objects there insert unqualified. */
  readonly activeSchema?: string | null;
  /** Defaults to MySQL backtick quoting for backward compatibility. */
  readonly dialect?: IdentifierDialect;
};

export function quoteQueryIdentifier(name: string, dialect: IdentifierDialect = "mysql"): string {
  if (dialect === "postgresql") {
    return `"${name.replaceAll('"', '""')}"`;
  }
  return `\`${name.replaceAll("`", "``")}\``;
}

export function objectIdentifier({
  database,
  name,
  activeDatabase,
  schema,
  activeSchema,
  dialect = "mysql",
}: ObjectIdentifierInput): string {
  const quotedName = quoteQueryIdentifier(name, dialect);
  if (dialect === "postgresql") {
    // PostgreSQL cannot cross database boundaries inside one statement; the
    // schema qualifier disambiguates namespaces outside the pinned context.
    if (schema !== undefined && schema !== "" && schema !== activeSchema) {
      return `${quoteQueryIdentifier(schema, dialect)}.${quotedName}`;
    }
    return quotedName;
  }
  return database === activeDatabase
    ? quotedName
    : `${quoteQueryIdentifier(database, dialect)}.${quotedName}`;
}

import type { EditorView } from "@codemirror/view";

const NEEDS_SPACE_BEFORE_RE = /[A-Za-z0-9_$"`'\])]/;
const NEEDS_SPACE_AFTER_RE = /[A-Za-z0-9_$"`'\[]/;
const STARTS_WITH_SEPARATOR_RE = /^[\s.,]/;
const ENDS_WITH_SEPARATOR_RE = /[\s.,]$/;

type ActiveQuote = "'" | '"' | "`" | null;

/**
 * Single linear scan up to `offset` tracking whether the insertion point sits
 * inside an open SQL quote (`'...'`, `"..."`, or `` `...` ``). Handles doubled
 * quote escapes (`''`, `""`, `` `` ``), backslash escapes (`\'`, `\"`, `\\`)
 * inside single/double quotes, and SQL `--` / `/* ... *\/` comments outside quotes.
 */
export function isInsideQuotedSpan(doc: string, offset: number): boolean {
  const limit = Math.max(0, Math.min(offset, doc.length));
  let quote: ActiveQuote = null;

  for (let i = 0; i < limit; i += 1) {
    const ch = doc[i]!;
    if (quote === null) {
      if (ch === "-" && i + 1 < doc.length && doc[i + 1] === "-") {
        i += 2;
        while (i < limit && doc[i] !== "\n") {
          i += 1;
        }
        continue;
      }
      if (ch === "/" && i + 1 < doc.length && doc[i + 1] === "*") {
        i += 2;
        while (i < limit && !(doc[i] === "*" && doc[i + 1] === "/")) {
          i += 1;
        }
        if (i < limit) {
          i += 1;
        }
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        quote = ch;
      }
      continue;
    }

    if ((quote === "'" || quote === '"') && ch === "\\") {
      i += 1;
      continue;
    }
    if (ch === quote) {
      if (i + 1 < doc.length && doc[i + 1] === quote) {
        i += 1;
        continue;
      }
      quote = null;
    }
  }

  return quote !== null;
}

export function formatSmartIdentifierInsert(
  doc: string,
  from: number,
  to: number,
  identifier: string,
): { readonly insert: string; readonly cursorOffset: number } {
  if (identifier.length === 0) {
    return { insert: "", cursorOffset: 0 };
  }
  const safeFrom = Math.max(0, Math.min(from, doc.length));
  const safeTo = Math.max(safeFrom, Math.min(to, doc.length));
  if (isInsideQuotedSpan(doc, safeFrom)) {
    return {
      insert: identifier,
      cursorOffset: identifier.length,
    };
  }
  const prevChar = safeFrom > 0 ? doc[safeFrom - 1]! : "";
  const nextChar = safeTo < doc.length ? doc[safeTo]! : "";
  const prependSpace =
    prevChar.length > 0 &&
    NEEDS_SPACE_BEFORE_RE.test(prevChar) &&
    !STARTS_WITH_SEPARATOR_RE.test(identifier);
  const appendSpace =
    nextChar.length > 0 &&
    NEEDS_SPACE_AFTER_RE.test(nextChar) &&
    !ENDS_WITH_SEPARATOR_RE.test(identifier);
  const prefix = prependSpace ? " " : "";
  const suffix = appendSpace ? " " : "";
  return {
    insert: `${prefix}${identifier}${suffix}`,
    cursorOffset: prefix.length + identifier.length,
  };
}

export function insertIdentifierAtSelection(view: EditorView, identifier: string): void {
  const { doc, selection: sel } = view.state;
  const selection = sel.main;
  const { insert, cursorOffset } = formatSmartIdentifierInsert(
    doc.toString(),
    selection.from,
    selection.to,
    identifier,
  );
  view.dispatch({
    changes: { from: selection.from, to: selection.to, insert },
    selection: { anchor: selection.from + cursorOffset },
  });
}
