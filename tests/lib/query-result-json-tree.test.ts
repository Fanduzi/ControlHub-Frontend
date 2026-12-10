import { describe, expect, it } from "vitest";

import {
  formatJsonPathSegment,
  getJsonTreeNodeCopyText,
  parseResultJsonTree,
  searchJsonTree,
} from "@/lib/query-result-json-tree";

describe("query-result-json-tree", () => {
  it("formats deterministic JSONPath segments for identifiers, arrays, and special keys", () => {
    expect(formatJsonPathSegment("$", "user")).toBe("$.user");
    expect(formatJsonPathSegment("$.user", "order_id")).toBe("$.user.order_id");
    expect(formatJsonPathSegment("$.items", 0)).toBe("$.items[0]");
    expect(formatJsonPathSegment("$.items[0]", "id")).toBe("$.items[0].id");
    expect(formatJsonPathSegment("$", "a.b")).toBe('$["a.b"]');
    expect(formatJsonPathSegment("$", "first name")).toBe('$["first name"]');
    expect(formatJsonPathSegment("$", "x-trace-id")).toBe('$["x-trace-id"]');
    expect(formatJsonPathSegment("$", 'a"b')).toBe('$["a\\"b"]');
    expect(formatJsonPathSegment("$", "0")).toBe('$["0"]');
    expect(formatJsonPathSegment("$", "")).toBe('$[""]');
  });

  it("parses nested objects and arrays with depth<=2 expanded by default", () => {
    const raw = JSON.stringify({
      user: {
        name: "Alice",
        meta: {
          deep: {
            secretFlag: true,
          },
        },
      },
      items: [{ id: 101 }, { id: 202 }],
      "a.b": null,
    });

    const result = parseResultJsonTree(raw);
    expect(result).not.toBeNull();
    expect(result!.root.path).toBe("$");
    expect(result!.root.kind).toBe("object");
    expect(result!.root.childCount).toBe(3);

    // Depth 0 ($), depth 1 ($.user, $.items), depth 2 ($.user.meta, $.items[0], $.items[1]) are expanded.
    expect(result!.defaultExpandedPaths).toContain("$");
    expect(result!.defaultExpandedPaths).toContain("$.user");
    expect(result!.defaultExpandedPaths).toContain("$.user.meta");
    expect(result!.defaultExpandedPaths).toContain("$.items");
    expect(result!.defaultExpandedPaths).toContain("$.items[0]");
    // Depth 3 ($.user.meta.deep) is collapsed by default.
    expect(result!.allContainerPaths).toContain("$.user.meta.deep");
    expect(result!.defaultExpandedPaths).not.toContain("$.user.meta.deep");

    const dotted = result!.root.children.find((child) => child.key === "a.b");
    expect(dotted?.path).toBe('$["a.b"]');
    expect(dotted?.kind).toBe("null");
    expect(dotted?.displayValue).toBe("null");

    const firstItemId = result!.root.children[1]?.children[0]?.children[0];
    expect(firstItemId?.path).toBe("$.items[0].id");
    expect(firstItemId?.kind).toBe("number");
    expect(firstItemId?.displayValue).toBe("101");
  });

  it("returns null for plain JSON primitives, invalid JSON, or oversized nesting", () => {
    expect(parseResultJsonTree("")).toBeNull();
    expect(parseResultJsonTree('"hello"')).toBeNull();
    expect(parseResultJsonTree("42")).toBeNull();
    expect(parseResultJsonTree("true")).toBeNull();
    expect(parseResultJsonTree("null")).toBeNull();
    expect(parseResultJsonTree("{invalid")).toBeNull();

    // Depth 35 exceeds MAX_JSON_TREE_DEPTH (32).
    let deep: unknown = { leaf: 1 };
    for (let i = 0; i < 35; i++) {
      deep = { next: deep };
    }
    expect(parseResultJsonTree(JSON.stringify(deep))).toBeNull();
  });

  it("serializes scalar values cleanly and container nodes as formatted JSON for copy", () => {
    const result = parseResultJsonTree(
      JSON.stringify({
        str: "hello world",
        num: 42,
        bool: false,
        empty: null,
        nested: { a: 1 },
      }),
    )!;
    const byKey = new Map(result.root.children.map((node) => [node.key, node]));

    expect(getJsonTreeNodeCopyText(byKey.get("str")!)).toBe("hello world");
    expect(getJsonTreeNodeCopyText(byKey.get("num")!)).toBe("42");
    expect(getJsonTreeNodeCopyText(byKey.get("bool")!)).toBe("false");
    expect(getJsonTreeNodeCopyText(byKey.get("empty")!)).toBe("null");
    expect(getJsonTreeNodeCopyText(byKey.get("nested")!)).toBe('{\n  "a": 1\n}');
  });

  it("searches keys and primitive values case-insensitively and collects ancestor expand paths", () => {
    const result = parseResultJsonTree(
      JSON.stringify({
        level1: {
          level2: {
            level3: {
              targetKey: "TargetValue",
            },
          },
        },
        other: "plain",
      }),
    )!;

    const search = searchJsonTree(result.root, "TARGET");
    expect(search.totalMatchCount).toBe(2);
    expect(search.matchingPaths.has("$.level1.level2.level3.targetKey")).toBe(true);
    expect([...search.autoExpandPaths]).toEqual([
      "$",
      "$.level1",
      "$.level1.level2",
      "$.level1.level2.level3",
    ]);

    const empty = searchJsonTree(result.root, "");
    expect(empty.totalMatchCount).toBe(0);
    expect(empty.autoExpandPaths.size).toBe(0);
  });
});
