const MAX_JSON_FORMAT_LENGTH = 16_384;
const MAX_JSON_FORMAT_DEPTH = 32;

export function formatResultJson(text: string): string | null {
  if (text.length > MAX_JSON_FORMAT_LENGTH || !/^[\x20\t\r\n]*[\[{]/.test(text)) return null;
  try {
    JSON.parse(text);
  } catch {
    return null;
  }

  // Indent tokens rather than stringifying parsed values: keep number lexemes,
  // duplicate keys, key order, and string escapes exactly as delivered.
  const tokens = text.match(/"(?:[^"\\]|\\[\s\S])*"|[{}\[\],:]|[^\s{}\[\],:"]+/g) ?? [];
  const lines: string[] = [];
  let depth = 0;
  const indent = () => "\n" + "  ".repeat(depth);
  for (const [index, token] of tokens.entries()) {
    switch (token) {
      case "{":
      case "[":
        if (++depth > MAX_JSON_FORMAT_DEPTH) return null;
        lines.push(token);
        if (tokens[index + 1] !== (token === "{" ? "}" : "]")) lines.push(indent());
        break;
      case "}":
      case "]":
        depth--;
        if (tokens[index - 1] !== (token === "}" ? "{" : "[")) lines.push(indent());
        lines.push(token);
        break;
      case ",":
        lines.push(token, indent());
        break;
      case ":":
        lines.push(": ");
        break;
      default:
        lines.push(token);
    }
  }
  return lines.join("");
}

export type CellViewerMatchSegment = {
  readonly text: string;
  readonly match: boolean;
};

export type CellViewerMatchResult = {
  readonly segments: readonly CellViewerMatchSegment[];
  readonly matchCount: number;
};

const MAX_HIGHLIGHTED_MATCHES = 500;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Case-insensitive substring matcher for the cell viewer. Concatenating all
 * returned segment texts always reproduces `text` verbatim so `<mark>` nodes
 * never alter `textContent`, while capping rendered highlights on huge blobs.
 */
export function splitCellViewerMatches(text: string, query: string): CellViewerMatchResult {
  if (query.length === 0 || text.length === 0) {
    return { segments: [{ text, match: false }], matchCount: 0 };
  }

  const pattern = new RegExp(escapeRegExp(query), "gi");
  const segments: CellViewerMatchSegment[] = [];
  let matchCount = 0;
  let cursor = 0;

  for (const hit of text.matchAll(pattern)) {
    const index = hit.index;
    const matchedText = hit[0];
    if (index === undefined || matchedText.length === 0) continue;
    matchCount += 1;
    if (matchCount <= MAX_HIGHLIGHTED_MATCHES) {
      if (index > cursor) {
        segments.push({ text: text.slice(cursor, index), match: false });
      }
      segments.push({ text: matchedText, match: true });
      cursor = index + matchedText.length;
    }
  }

  if (matchCount === 0) {
    return { segments: [{ text, match: false }], matchCount: 0 };
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), match: false });
  }

  return { segments, matchCount };
}
