import { splitCellViewerMatches } from "@/lib/query-result-cell-json";

export const JSON_TREE_DEFAULT_EXPAND_DEPTH = 2;
export const JSON_TREE_SIBLING_PAGE_SIZE = 200;

const MAX_JSON_TREE_LENGTH = 512_000;
const MAX_JSON_TREE_DEPTH = 32;
const MAX_JSON_TREE_NODES = 20_000;
const SIMPLE_IDENTIFIER_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

export type JsonTreeNodeKind = "object" | "array" | "string" | "number" | "boolean" | "null";

export type JsonTreeNode = {
  /** Deterministic JSONPath starting at `$` (e.g. `$`, `$.user`, `$.items[0].id`, `$["a.b"]`). */
  readonly path: string;
  /** Parent JSONPath, or null for root `$`. */
  readonly parentPath: string | null;
  /** Object property name, array index, or null for the root node. */
  readonly key: string | number | null;
  readonly depth: number;
  readonly kind: JsonTreeNodeKind;
  /** Original parsed JSON value reference (used for on-demand copy serialization). */
  readonly rawValue: unknown;
  /** Display text for primitive nodes; empty string for containers. */
  readonly displayValue: string;
  readonly children: readonly JsonTreeNode[];
  readonly childCount: number;
};

export type JsonTreeParseResult = {
  readonly root: JsonTreeNode;
  readonly allContainerPaths: readonly string[];
  readonly defaultExpandedPaths: readonly string[];
  readonly nodeCount: number;
};

export type JsonTreeSearchResult = {
  /** Paths of nodes whose own object key or primitive value matched the query. */
  readonly matchingPaths: ReadonlySet<string>;
  /** Ancestor container paths that must be expanded to reveal every match. */
  readonly autoExpandPaths: ReadonlySet<string>;
  /** Total case-insensitive substring match count across keys and primitive values. */
  readonly totalMatchCount: number;
};

/**
 * Format a deterministic JSONPath child segment:
 * - array indices use `[0]`
 * - simple identifier object keys use `.key`
 * - keys with dots, spaces, hyphens, quotes, or leading digits use `["key"]`
 */
export function formatJsonPathSegment(parentPath: string, key: string | number): string {
  if (typeof key === "number") {
    return `${parentPath}[${key}]`;
  }
  if (SIMPLE_IDENTIFIER_KEY.test(key)) {
    return `${parentPath}.${key}`;
  }
  return `${parentPath}[${JSON.stringify(key)}]`;
}

/**
 * Return the clipboard text for a JSON tree node:
 * - strings copy their raw unquoted scalar text
 * - numbers, booleans, and null copy their literal scalar representation
 * - objects and arrays copy pretty-printed JSON
 */
export function getJsonTreeNodeCopyText(node: JsonTreeNode): string {
  switch (node.kind) {
    case "string":
      return String(node.rawValue);
    case "number":
      return String(node.rawValue);
    case "boolean":
      return node.rawValue ? "true" : "false";
    case "null":
      return "null";
    case "object":
    case "array":
      return JSON.stringify(node.rawValue, null, 2);
  }
}

export function isJsonTreeContainer(node: JsonTreeNode): boolean {
  return node.kind === "object" || node.kind === "array";
}

function classifyKind(value: unknown): JsonTreeNodeKind {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  switch (typeof value) {
    case "object":
      return "object";
    case "string":
      return "string";
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    default:
      return "null";
  }
}

/**
 * Parse a delivered JSON string representing an object or array into an
 * inspectable tree with deterministic JSONPaths. Plain JSON primitives,
 * invalid JSON, and inputs exceeding safety bounds return `null`.
 */
export function parseResultJsonTree(text: string): JsonTreeParseResult | null {
  if (text.length === 0 || text.length > MAX_JSON_TREE_LENGTH || !/^[\x20\t\r\n]*[\[{]/.test(text)) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }

  if (parsed === null || typeof parsed !== "object") {
    return null;
  }

  const allContainerPaths: string[] = [];
  const defaultExpandedPaths: string[] = [];
  let nodeCount = 0;
  let exceededLimit = false;

  function buildNode(
    value: unknown,
    path: string,
    parentPath: string | null,
    key: string | number | null,
    depth: number,
  ): JsonTreeNode {
    nodeCount += 1;
    if (nodeCount > MAX_JSON_TREE_NODES || depth > MAX_JSON_TREE_DEPTH) {
      exceededLimit = true;
      return {
        path,
        parentPath,
        key,
        depth,
        kind: "null",
        rawValue: null,
        displayValue: "null",
        children: [],
        childCount: 0,
      };
    }

    const kind = classifyKind(value);
    if (kind === "array") {
      const arrayValue = value as unknown[];
      allContainerPaths.push(path);
      if (depth <= JSON_TREE_DEFAULT_EXPAND_DEPTH) {
        defaultExpandedPaths.push(path);
      }
      const children: JsonTreeNode[] = [];
      for (let index = 0; index < arrayValue.length; index++) {
        if (exceededLimit) break;
        const childPath = formatJsonPathSegment(path, index);
        children.push(buildNode(arrayValue[index], childPath, path, index, depth + 1));
      }
      return {
        path,
        parentPath,
        key,
        depth,
        kind,
        rawValue: value,
        displayValue: "",
        children,
        childCount: arrayValue.length,
      };
    }

    if (kind === "object") {
      const entries = Object.entries(value as Record<string, unknown>);
      allContainerPaths.push(path);
      if (depth <= JSON_TREE_DEFAULT_EXPAND_DEPTH) {
        defaultExpandedPaths.push(path);
      }
      const children: JsonTreeNode[] = [];
      for (const [propKey, propValue] of entries) {
        if (exceededLimit) break;
        const childPath = formatJsonPathSegment(path, propKey);
        children.push(buildNode(propValue, childPath, path, propKey, depth + 1));
      }
      return {
        path,
        parentPath,
        key,
        depth,
        kind,
        rawValue: value,
        displayValue: "",
        children,
        childCount: entries.length,
      };
    }

    const displayValue =
      kind === "null"
        ? "null"
        : kind === "boolean"
          ? value
            ? "true"
            : "false"
          : String(value);

    return {
      path,
      parentPath,
      key,
      depth,
      kind,
      rawValue: value,
      displayValue,
      children: [],
      childCount: 0,
    };
  }

  const root = buildNode(parsed, "$", null, null, 0);
  if (exceededLimit) {
    return null;
  }

  return {
    root,
    allContainerPaths,
    defaultExpandedPaths,
    nodeCount,
  };
}

/**
 * Case-insensitive substring search across all object keys and primitive values
 * in a parsed JSON tree. Collects matching node paths and every ancestor
 * container path so the UI can auto-expand matching branches.
 */
export function searchJsonTree(root: JsonTreeNode, query: string): JsonTreeSearchResult {
  const matchingPaths = new Set<string>();
  const autoExpandPaths = new Set<string>();
  if (query.length === 0) {
    return { matchingPaths, autoExpandPaths, totalMatchCount: 0 };
  }

  let totalMatchCount = 0;
  const ancestors: string[] = [];

  function visit(node: JsonTreeNode) {
    let nodeMatches = 0;
    if (typeof node.key === "string") {
      nodeMatches += splitCellViewerMatches(node.key, query).matchCount;
    }
    if (!isJsonTreeContainer(node)) {
      nodeMatches += splitCellViewerMatches(node.displayValue, query).matchCount;
    }

    if (nodeMatches > 0) {
      totalMatchCount += nodeMatches;
      matchingPaths.add(node.path);
      for (const ancestor of ancestors) {
        autoExpandPaths.add(ancestor);
      }
    }

    if (node.children.length > 0) {
      ancestors.push(node.path);
      for (const child of node.children) {
        visit(child);
      }
      ancestors.pop();
    }
  }

  visit(root);
  return { matchingPaths, autoExpandPaths, totalMatchCount };
}
