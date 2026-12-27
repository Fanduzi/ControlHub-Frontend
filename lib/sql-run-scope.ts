/**
 * Statement-boundary resolution for the governed worksheet editor.
 *
 * Boundaries come from the CodeMirror lang-sql syntax tree for the editor's
 * configured dialect, so quoted strings, comments, dollar-quoted bodies and
 * escaped quotes never read as `;` separators. This module is a UX layer only:
 * the backend guard remains the authoritative single-statement check.
 */

import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { ensureSyntaxTree } from "@codemirror/language";
import {
  sql,
  MySQL,
  PostgreSQL,
  StandardSQL,
  SQLDialect,
} from "@codemirror/lang-sql";

/** Engines whose worksheet holds a native command, not splittable SQL. */
export function isNativeCommandEngine(engine: string | undefined): boolean {
  const normalized = engine?.trim().toLowerCase();
  return normalized === "redis" || normalized === "mongodb";
}

// The stock MySQL dialect tokenizes `\'` as a string end; real MySQL treats
// backslash escapes as part of the literal. One shared instance keeps the
// editor highlighting and the boundary splitter on identical rules.
const worksheetMySQLDialect = SQLDialect.define({
  ...MySQL.spec,
  backslashEscapes: true,
});

// CodeMirror supplies token boundaries (including quoted identifiers, strings
// and comments). ClickHouse execution and disclosure stay on the backend.
export const clickHouseEditorDialect = SQLDialect.define({
  ...StandardSQL.spec,
  identifierQuotes: '`"',
  backslashEscapes: true,
});

/** The SQL dialect the worksheet editor configures for an engine. */
export function sqlDialectForEngine(engine: string | undefined): SQLDialect {
  const normalized = engine?.trim().toLowerCase();
  if (normalized === "mysql" || normalized === "tidb") return worksheetMySQLDialect;
  if (normalized === "postgresql") return PostgreSQL;
  if (normalized === "clickhouse") return clickHouseEditorDialect;
  return StandardSQL;
}

/** EditorState carrying the worksheet SQL extension for an engine. */
export function sqlWorksheetState(doc: string, engine: string | undefined): EditorState {
  return EditorState.create({
    doc,
    extensions: [sql({ dialect: sqlDialectForEngine(engine) })],
  });
}

export type SqlStatementRange = {
  readonly from: number;
  readonly to: number;
};

function isExecutableStatement(state: EditorState, range: SqlStatementRange): boolean {
  const text = state.sliceDoc(range.from, range.to).trim();
  return text.replace(/^;+|;+$/g, "").trim() !== "";
}

/**
 * Non-empty top-level Statement ranges under the Script root, in document
 * order. `;`-only statements are skipped: they carry no executable text, so
 * the cursor rule must not resolve to them.
 */
export function sqlStatementRanges(state: EditorState): SqlStatementRange[] {
  // Never split on a partial parse: a prefix-only tree would pick a fragment
  // as the "current" statement, so fall back to the whole-document behavior.
  const tree = ensureSyntaxTree(state, state.doc.length, 100);
  if (!tree || tree.length !== state.doc.length) return [];
  const ranges: SqlStatementRange[] = [];
  for (let node = tree.topNode.firstChild; node; node = node.nextSibling) {
    if (node.name !== "Statement") continue;
    const range = { from: node.from, to: node.to };
    if (isExecutableStatement(state, range)) ranges.push(range);
  }
  return ranges;
}

/**
 * Cursor rule: inside a statement's range (trailing `;` included) resolves to
 * that statement; whitespace/comments between statements resolve to the
 * preceding one; before the first resolves to the first.
 */
export function sqlStatementAtPosition(
  ranges: readonly SqlStatementRange[],
  pos: number,
): SqlStatementRange | null {
  if (ranges.length === 0) return null;
  let chosen = ranges[0]!;
  if (pos <= chosen.from) return chosen;
  for (const range of ranges) {
    if (range.from <= pos) chosen = range;
    else break;
  }
  return chosen;
}

const SQL_BATCH_MAX_STATEMENTS = 5;
const SQL_BATCH_MAX_BYTES = 16 * 1024;

/** Explicit batch only; the backend still guards each statement. */
export function selectedSqlBatchStatements(state: EditorState, engine: "mysql" | "postgresql" | "clickhouse"): string[] | null {
  const { from, to, empty } = state.selection.main;
  if (empty || state.selection.ranges.length !== 1 || to - from > SQL_BATCH_MAX_BYTES) return null;
  const selected = state.sliceDoc(from, to);
  const utf8 = new TextEncoder();
  if (utf8.encode(selected).length > SQL_BATCH_MAX_BYTES ||
    (engine === "mysql" && /\/\*(?:!|M!)|\bDELIMITER\b/i.test(selected))) return null;
  // shortcut: refuse ambiguous ClickHouse comment/heredoc markers until the editor models their full syntax.
  if (engine === "clickhouse" && /\/\*|\/\/|#|\$/.test(state.doc.toString())) return null;
  // Parsing the selection in isolation could turn text inside a string or comment into SQL.
  const tree = ensureSyntaxTree(state, state.doc.length, 100);
  if (!tree || tree.length !== state.doc.length) return null;

  const statements: string[] = [];
  let partStart = from;
  let scannedTo = from;
  for (let node = tree.topNode.firstChild; node; node = node.nextSibling) {
    if (node.to <= from) continue;
    if (node.from >= to) break;
    if (node.from < from || node.to > to || state.sliceDoc(scannedTo, node.from).trim() !== "") return null;
    scannedTo = node.to;
    if (node.name === "LineComment" || node.name === "BlockComment") continue;
    if (node.name !== "Statement" || node.lastChild?.name !== ";" || !isExecutableStatement(state, node)) return null;
    let ambiguous = false;
    node.toTree().iterate({ enter(child) { if (child.type.isError) ambiguous = true; } });
    if (ambiguous || statements.length === SQL_BATCH_MAX_STATEMENTS) return null;
    const statement = state.sliceDoc(partStart, node.to).trim();
    if (engine === "clickhouse" && utf8.encode(statement).length > 8192) return null;
    statements.push(statement);
    partStart = node.to;
  }
  return statements.length >= 2 && state.sliceDoc(partStart, to).trim() === "" ? statements : null;
}

export type WorksheetRunScope = "selection" | "statement" | "document";

export type ResolvedRunScope = {
  /** Exact text a Run should send. */
  readonly text: string;
  readonly scope: WorksheetRunScope;
  /** Highlightable statement range; null when the scope is not a statement. */
  readonly statementRange: SqlStatementRange | null;
};

export const MONGO_VALUE_PLACEHOLDER = "<value>";

/**
 * Locate the interior character range of the generated `"<value>"` placeholder
 * inside a MongoDB worksheet draft, or null when absent.
 */
export function findMongoValuePlaceholderRange(
  statement: string,
): { readonly from: number; readonly to: number } | null {
  const quoted = `"${MONGO_VALUE_PLACEHOLDER}"`;
  const idx = statement.indexOf(quoted);
  if (idx < 0) return null;
  return {
    from: idx + 1,
    to: idx + 1 + MONGO_VALUE_PLACEHOLDER.length,
  };
}

/**
 * True when a MongoDB editor selection covers strictly the interior `<value>`
 * token of a quoted `"<value>"` placeholder (auto-selected on explorer prefill).
 * Executing bare `<value>` fails MongoDB grammar, so Run ignores this
 * placeholder selection while preserving all deliberate user selections.
 */
export function isMongoValuePlaceholderSelection(
  doc: string,
  from: number,
  to: number,
  engine: string | undefined,
): boolean {
  if (engine?.trim().toLowerCase() !== "mongodb") return false;
  if (
    from <= 0 ||
    to >= doc.length ||
    to - from !== MONGO_VALUE_PLACEHOLDER.length
  ) {
    return false;
  }
  return (
    doc.slice(from, to) === MONGO_VALUE_PLACEHOLDER &&
    doc[from - 1] === '"' &&
    doc[to] === '"'
  );
}

/**
 * Resolve what Run sends for an editor state:
 * 1. a non-whitespace selection sends exactly the selected text (except an
 *    auto-selected MongoDB `"<value>"` placeholder interior, which falls back
 *    to the full valid MongoDB expression);
 * 2. SQL engines send the statement containing the cursor;
 * 3. native engines never split — the whole document (selection aside);
 * 4. a document with at most one statement sends the doc verbatim so a
 *    single-statement worksheet stays byte-identical to the unscoped path.
 */
export function resolveWorksheetRunScope(
  state: EditorState,
  engine: string | undefined,
): ResolvedRunScope {
  const doc = state.doc.toString();
  const selection = state.selection.main;
  if (!selection.empty) {
    const selected = doc.slice(selection.from, selection.to);
    if (
      selected.trim() !== "" &&
      !isMongoValuePlaceholderSelection(doc, selection.from, selection.to, engine)
    ) {
      return { text: selected, scope: "selection", statementRange: null };
    }
  }
  if (isNativeCommandEngine(engine)) {
    return { text: doc, scope: "document", statementRange: null };
  }
  const ranges = sqlStatementRanges(state);
  if (ranges.length <= 1) {
    return { text: doc, scope: "document", statementRange: ranges[0] ?? null };
  }
  const range = sqlStatementAtPosition(ranges, selection.head)!;
  return {
    text: doc.slice(range.from, range.to).trim(),
    scope: "statement",
    statementRange: range,
  };
}

export type SqlStatementPosition = {
  readonly index: number;
  readonly total: number;
};

/**
 * 1-based cursor statement position for multi-statement SQL drafts.
 * Returns null for native command engines or drafts with fewer than 2 statements.
 */
export function sqlStatementPositionSummary(
  state: EditorState,
  engine: string | undefined,
): SqlStatementPosition | null {
  if (isNativeCommandEngine(engine)) return null;
  const ranges = sqlStatementRanges(state);
  if (ranges.length < 2) return null;
  const current = sqlStatementAtPosition(ranges, state.selection.main.head);
  if (!current) return null;
  const idx = ranges.indexOf(current);
  if (idx === -1) return null;
  return { index: idx + 1, total: ranges.length };
}

/**
 * Resolve the previous or next executable SQL statement relative to the cursor.
 * Returns null at bounds, for native engines, or when fewer than 2 statements exist.
 */
export function adjacentSqlStatementRange(
  state: EditorState,
  engine: string | undefined,
  direction: "previous" | "next",
): SqlStatementRange | null {
  if (isNativeCommandEngine(engine)) return null;
  const ranges = sqlStatementRanges(state);
  if (ranges.length < 2) return null;
  const current = sqlStatementAtPosition(ranges, state.selection.main.head);
  if (!current) return null;
  const currentIdx = ranges.indexOf(current);
  if (currentIdx === -1) return null;
  const targetIdx = direction === "previous" ? currentIdx - 1 : currentIdx + 1;
  if (targetIdx < 0 || targetIdx >= ranges.length) return null;
  return ranges[targetIdx]!;
}

/** Move the CodeMirror cursor to the start of the adjacent SQL statement. */
export function jumpToAdjacentSqlStatement(
  view: EditorView,
  engine: string | undefined,
  direction: "previous" | "next",
): boolean {
  const target = adjacentSqlStatementRange(view.state, engine, direction);
  if (!target) return false;
  view.dispatch({
    selection: { anchor: target.from },
    scrollIntoView: true,
  });
  view.focus();
  return true;
}
