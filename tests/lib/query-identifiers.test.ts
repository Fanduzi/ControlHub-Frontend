import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import {
  formatSmartIdentifierInsert,
  insertIdentifierAtSelection,
  isInsideQuotedSpan,
  objectIdentifier,
  quoteQueryIdentifier,
} from "@/lib/query-identifiers";

function createEditor(doc: string, anchor: number, head = anchor): EditorView {
  const host = document.createElement("div");
  const state = EditorState.create({
    doc,
    selection: { anchor, head },
  });
  return new EditorView({ state, parent: host });
}

describe("query identifiers", () => {
  it("quotes special identifier names", () => {
    expect(quoteQueryIdentifier("order`items")).toBe("`order``items`");
  });

  it("uses an unqualified name for active database objects", () => {
    expect(objectIdentifier({ database: "app", name: "orders", activeDatabase: "app" })).toBe("`orders`");
  });

  it("qualifies objects outside the active database", () => {
    expect(objectIdentifier({ database: "audit", name: "order items", activeDatabase: "app" })).toBe("`audit`.`order items`");
  });

  it("adds smart whitespace when inserting an identifier at position 0 before existing SQL", () => {
    const view = createEditor("SELECT event_date FROM t", 0);
    try {
      insertIdentifierAtSelection(view, "http_events");
      expect(view.state.doc.toString()).toBe("http_events SELECT event_date FROM t");
      expect(view.state.selection.main.anchor).toBe("http_events".length);
    } finally {
      view.destroy();
    }
  });

  it("avoids double spaces in empty editor or after existing trailing whitespace", () => {
    const emptyView = createEditor("", 0);
    try {
      insertIdentifierAtSelection(emptyView, "http_events");
      expect(emptyView.state.doc.toString()).toBe("http_events");
    } finally {
      emptyView.destroy();
    }

    const spacedView = createEditor("SELECT ", 7);
    try {
      insertIdentifierAtSelection(spacedView, "http_events");
      expect(spacedView.state.doc.toString()).toBe("SELECT http_events");
    } finally {
      spacedView.destroy();
    }
  });

  it("inserts surrounding spaces between adjacent tokens without mangling dot/comma prefixes", () => {
    const betweenView = createEditor("SELECTWHERE", 6);
    try {
      insertIdentifierAtSelection(betweenView, "http_events");
      expect(betweenView.state.doc.toString()).toBe("SELECT http_events WHERE");
    } finally {
      betweenView.destroy();
    }

    expect(formatSmartIdentifierInsert("SELECT `db`", 11, 11, "`orders`")).toEqual({
      insert: " `orders`",
      cursorOffset: 9,
    });
    expect(formatSmartIdentifierInsert("SELECT t", 8, 8, ".event_date")).toEqual({
      insert: ".event_date",
      cursorOffset: 11,
    });
  });

  it("keeps smart spacing outside quotes (after db., inside (), after closing quote, before opening quote)", () => {
    const afterDot = createEditor("SELECT db.", 10);
    try {
      insertIdentifierAtSelection(afterDot, "http_events");
      expect(afterDot.state.doc.toString()).toBe("SELECT db.http_events");
    } finally {
      afterDot.destroy();
    }

    const insideParens = createEditor("SELECT COUNT()", 13);
    try {
      insertIdentifierAtSelection(insideParens, "http_events");
      expect(insideParens.state.doc.toString()).toBe("SELECT COUNT(http_events)");
    } finally {
      insideParens.destroy();
    }

    const afterClosedLiteral = createEditor("SELECT 'foo'", 12);
    try {
      insertIdentifierAtSelection(afterClosedLiteral, "events");
      expect(afterClosedLiteral.state.doc.toString()).toBe("SELECT 'foo' events");
    } finally {
      afterClosedLiteral.destroy();
    }

    const afterEmptyLiteral = createEditor("SELECT ''", 9);
    try {
      insertIdentifierAtSelection(afterEmptyLiteral, "events");
      expect(afterEmptyLiteral.state.doc.toString()).toBe("SELECT '' events");
    } finally {
      afterEmptyLiteral.destroy();
    }

    const beforeOpeningQuote = createEditor("SELECT'foo'", 6);
    try {
      insertIdentifierAtSelection(beforeOpeningQuote, "events");
      expect(beforeOpeningQuote.state.doc.toString()).toBe("SELECT events 'foo'");
    } finally {
      beforeOpeningQuote.destroy();
    }

    const replaceWholeQuotedToken = createEditor("SELECT'old'FROM", 6, 11);
    try {
      insertIdentifierAtSelection(replaceWholeQuotedToken, "events");
      expect(replaceWholeQuotedToken.state.doc.toString()).toBe("SELECT events FROM");
    } finally {
      replaceWholeQuotedToken.destroy();
    }
  });

  it("suppresses padding inside empty quoted spans for single quotes, double quotes, and backticks", () => {
    const cases: Array<[string, number, string]> = [
      ["SELECT ''", 8, "SELECT 'events'"],
      ['SELECT ""', 8, 'SELECT "events"'],
      ["SELECT ``", 8, "SELECT `events`"],
    ];
    for (const [doc, caret, expected] of cases) {
      const view = createEditor(doc, caret);
      try {
        insertIdentifierAtSelection(view, "events");
        expect(view.state.doc.toString()).toBe(expected);
        expect(view.state.selection.main.anchor).toBe(caret + "events".length);
      } finally {
        view.destroy();
      }
    }
  });

  it("suppresses padding when replacing selected interiors inside single quotes, double quotes, and backticks", () => {
    const cases: Array<[string, number, number, string]> = [
      ["SELECT 'old'", 8, 11, "SELECT 'events'"],
      ['SELECT "old"', 8, 11, 'SELECT "events"'],
      ["SELECT `old`", 8, 11, "SELECT `events`"],
      ["SELECT 'prefix_old_suffix'", 15, 18, "SELECT 'prefix_events_suffix'"],
    ];
    for (const [doc, from, to, expected] of cases) {
      const view = createEditor(doc, from, to);
      try {
        insertIdentifierAtSelection(view, "events");
        expect(view.state.doc.toString()).toBe(expected);
        expect(view.state.selection.main.anchor).toBe(from + "events".length);
      } finally {
        view.destroy();
      }
    }
  });

  it("handles doubled quotes, backslash escapes inside single/double quotes, literal backslashes in backticks, and comments", () => {
    // Doubled escape quotes stay inside the open span
    expect(isInsideQuotedSpan("SELECT 'a'''", 11)).toBe(true);
    expect(formatSmartIdentifierInsert("SELECT 'a'''", 11, 11, "events").insert).toBe("events");

    expect(isInsideQuotedSpan('SELECT "a"""', 11)).toBe(true);
    expect(formatSmartIdentifierInsert('SELECT "a"""', 11, 11, "events").insert).toBe("events");

    expect(isInsideQuotedSpan("SELECT `a```", 11)).toBe(true);
    expect(formatSmartIdentifierInsert("SELECT `a```", 11, 11, "events").insert).toBe("events");

    // Backslash escapes inside single and double quotes stay inside the open span
    expect(isInsideQuotedSpan("SELECT 'it\\''", 12)).toBe(true);
    expect(formatSmartIdentifierInsert("SELECT 'it\\''", 12, 12, "events").insert).toBe("events");

    expect(isInsideQuotedSpan('SELECT "a\\""', 11)).toBe(true);
    expect(formatSmartIdentifierInsert('SELECT "a\\""', 11, 11, "events").insert).toBe("events");

    // Escaped backslash before closing quote exits the quoted span
    expect(isInsideQuotedSpan("SELECT 'a\\\\'", 12)).toBe(false);
    expect(formatSmartIdentifierInsert("SELECT 'a\\\\'", 12, 12, "events").insert).toBe(" events");

    // Backslash inside backticks is literal (not an escape), so closing backtick exits the span
    expect(isInsideQuotedSpan("SELECT `a\\`", 11)).toBe(false);
    expect(formatSmartIdentifierInsert("SELECT `a\\`", 11, 11, "events").insert).toBe(" events");

    // Apostrophes inside SQL comments never corrupt quote state for subsequent SQL
    const lineCommentDoc = "-- don't break\nSELECTWHERE";
    const lineCaret = lineCommentDoc.indexOf("WHERE");
    expect(isInsideQuotedSpan(lineCommentDoc, lineCaret)).toBe(false);
    expect(formatSmartIdentifierInsert(lineCommentDoc, lineCaret, lineCaret, "events").insert).toBe(
      " events ",
    );

    const blockCommentDoc = "/* it's fine */ SELECT ''";
    expect(isInsideQuotedSpan(blockCommentDoc, blockCommentDoc.length - 1)).toBe(true);
    expect(
      formatSmartIdentifierInsert(
        blockCommentDoc,
        blockCommentDoc.length - 1,
        blockCommentDoc.length - 1,
        "events",
      ).insert,
    ).toBe("events");
  });
});
