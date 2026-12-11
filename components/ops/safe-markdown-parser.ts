export type SopInlineNode =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "strong"; children: SopInlineNode[] }
  | { type: "em"; children: SopInlineNode[] }
  | { type: "link"; label: string; href: string }
  | { type: "blocked_link"; label: string };

export type SopBlockNode =
  | { type: "heading"; level: 1 | 2 | 3; inlines: SopInlineNode[] }
  | { type: "paragraph"; inlines: SopInlineNode[] }
  | { type: "unordered_list"; items: SopInlineNode[][] }
  | { type: "ordered_list"; start: number; items: SopInlineNode[][] }
  | { type: "code_block"; language: string; code: string }
  | { type: "blockquote"; lines: SopInlineNode[][] }
  | { type: "hr" };

const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;
const HTTP_SCHEME_REGEX = /^https?:\/\//i;
const WORD_CHAR_REGEX = /[a-zA-Z0-9_]/;

/**
 * Strictly validates SOP Markdown link URLs.
 * Only `http://` and `https://` URLs with a non-empty hostname are permitted.
 * Explicitly drops `javascript:`, `data:`, `vbscript:`, `file:`, relative `//`, etc.
 */
export function sanitizeSopUrl(raw: string): string | null {
  if (!raw) return null;
  if (CONTROL_CHAR_REGEX.test(raw)) return null;
  const trimmed = raw.trim();
  if (!HTTP_SCHEME_REGEX.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.hostname.length > 0
    ) {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

function pushText(nodes: SopInlineNode[], text: string) {
  if (!text) return;
  const last = nodes[nodes.length - 1];
  if (last && last.type === "text") {
    last.text += text;
  } else {
    nodes.push({ type: "text", text });
  }
}

function isWordBoundaryBefore(input: string, index: number): boolean {
  if (index <= 0) return true;
  return !WORD_CHAR_REGEX.test(input[index - 1]);
}

function isWordBoundaryAfter(input: string, index: number): boolean {
  if (index >= input.length) return true;
  return !WORD_CHAR_REGEX.test(input[index]);
}

function findClosingDelimiter(
  input: string,
  from: number,
  delimiter: string,
  requireBoundary: boolean,
): number {
  let cursor = from;
  while (cursor < input.length) {
    const idx = input.indexOf(delimiter, cursor);
    if (idx === -1) return -1;
    const contentNotEmpty = idx > from;
    const prevChar = input[idx - 1];
    const notEscaped = prevChar !== "\\";
    const boundaryOk =
      !requireBoundary ||
      isWordBoundaryAfter(input, idx + delimiter.length);
    if (contentNotEmpty && notEscaped && boundaryOk) {
      return idx;
    }
    cursor = idx + 1;
  }
  return -1;
}

function findClosingLinkParen(input: string, from: number): number {
  let depth = 1;
  let firstClose = -1;
  for (let idx = from; idx < input.length; idx += 1) {
    const ch = input[idx];
    if (ch === "\n") break;
    if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      if (firstClose === -1) firstClose = idx;
      depth -= 1;
      if (depth === 0) return idx;
    }
  }
  return firstClose;
}

/**
 * Parses inline Markdown (inline code, bold, italic, safe http/https links)
 * into a pure data AST. Never interprets HTML tags.
 */
export function parseInlineMarkdown(
  input: string,
  depth = 0,
): SopInlineNode[] {
  const nodes: SopInlineNode[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    // Backslash escape for Markdown punctuation
    if (ch === "\\" && i + 1 < input.length) {
      const next = input[i + 1];
      if ("\\`*_{}[]()#+-.!".includes(next)) {
        pushText(nodes, next);
        i += 2;
        continue;
      }
    }

    // Inline code (`...`)
    if (ch === "`") {
      const close = input.indexOf("`", i + 1);
      if (close > i + 1) {
        nodes.push({ type: "code", text: input.slice(i + 1, close) });
        i = close + 1;
        continue;
      }
    }

    // Markdown image syntax ![alt](url): never emit <img>; preserve alt text safely
    if (ch === "!" && input[i + 1] === "[") {
      const closeBracket = input.indexOf("]", i + 2);
      if (closeBracket !== -1 && input[closeBracket + 1] === "(") {
        const closeParen = findClosingLinkParen(input, closeBracket + 2);
        if (closeParen !== -1) {
          const alt = input.slice(i + 2, closeBracket);
          pushText(nodes, alt);
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Links: [label](url)
    if (ch === "[") {
      const closeBracket = input.indexOf("]", i + 1);
      if (closeBracket > i + 1 && input[closeBracket + 1] === "(") {
        const closeParen = findClosingLinkParen(input, closeBracket + 2);
        if (closeParen !== -1) {
          const label = input.slice(i + 1, closeBracket);
          const rawUrl = input.slice(closeBracket + 2, closeParen);
          const safeHref = sanitizeSopUrl(rawUrl);
          if (safeHref) {
            nodes.push({ type: "link", label, href: safeHref });
          } else {
            nodes.push({ type: "blocked_link", label });
          }
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Bold + Italic (***...***)
    if (depth < 4 && input.startsWith("***", i)) {
      const close = findClosingDelimiter(input, i + 3, "***", false);
      if (close !== -1) {
        const inner = input.slice(i + 3, close);
        nodes.push({
          type: "strong",
          children: [
            {
              type: "em",
              children: parseInlineMarkdown(inner, depth + 1),
            },
          ],
        });
        i = close + 3;
        continue;
      }
    }

    // Bold (**...** or __...__)
    if (
      depth < 4 &&
      (input.startsWith("**", i) ||
        (input.startsWith("__", i) && isWordBoundaryBefore(input, i)))
    ) {
      const delim = input.slice(i, i + 2);
      const close = findClosingDelimiter(
        input,
        i + 2,
        delim,
        delim === "__",
      );
      if (close !== -1) {
        const inner = input.slice(i + 2, close);
        nodes.push({
          type: "strong",
          children: parseInlineMarkdown(inner, depth + 1),
        });
        i = close + 2;
        continue;
      }
    }

    // Italic (*...* or _..._ with word boundaries so snake_case stays intact)
    if (
      depth < 4 &&
      ((ch === "*" && input[i + 1] !== "*" && input[i + 1] !== " ") ||
        (ch === "_" &&
          input[i + 1] !== "_" &&
          input[i + 1] !== " " &&
          isWordBoundaryBefore(input, i)))
    ) {
      const close = findClosingDelimiter(input, i + 1, ch, ch === "_");
      if (close !== -1 && input[close - 1] !== " ") {
        const inner = input.slice(i + 1, close);
        nodes.push({
          type: "em",
          children: parseInlineMarkdown(inner, depth + 1),
        });
        i = close + 1;
        continue;
      }
    }

    // Default: consume literal character
    pushText(nodes, ch);
    i += 1;
  }

  return nodes;
}

const FENCE_OPEN_REGEX = /^\s*(```|~~~)([a-zA-Z0-9_+-]*)\s*$/;
const HEADING_REGEX = /^\s*(#{1,6})\s+(.+?)\s*#*\s*$/;
const HR_REGEX = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const UL_ITEM_REGEX = /^\s*[-*+]\s+(.+)$/;
const OL_ITEM_REGEX = /^\s*(\d+)\.\s+(.+)$/;
const BLOCKQUOTE_REGEX = /^\s*>\s?(.*)$/;

function isBlockStarter(line: string): boolean {
  return (
    FENCE_OPEN_REGEX.test(line) ||
    HEADING_REGEX.test(line) ||
    HR_REGEX.test(line) ||
    UL_ITEM_REGEX.test(line) ||
    OL_ITEM_REGEX.test(line) ||
    BLOCKQUOTE_REGEX.test(line)
  );
}

/**
 * Parses a Markdown SOP string into a safe block/inline AST.
 * Raw HTML is never interpreted and remains literal text for React escaping.
 */
export function parseSafeMarkdown(markdown: string): SopBlockNode[] {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const blocks: SopBlockNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip blank lines
    if (line.trim() === "") {
      i += 1;
      continue;
    }

    // Fenced code block
    const fenceMatch = FENCE_OPEN_REGEX.exec(line);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const language = fenceMatch[2] ?? "";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) {
        i += 1; // consume closing fence
      }
      blocks.push({
        type: "code_block",
        language,
        code: codeLines.join("\n"),
      });
      continue;
    }

    // Horizontal rule
    if (HR_REGEX.test(line)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Headings (#, ##, ###)
    const headingMatch = HEADING_REGEX.exec(line);
    if (headingMatch) {
      const rawLevel = headingMatch[1].length;
      const level = (rawLevel <= 1 ? 1 : rawLevel === 2 ? 2 : 3) as 1 | 2 | 3;
      blocks.push({
        type: "heading",
        level,
        inlines: parseInlineMarkdown(headingMatch[2]),
      });
      i += 1;
      continue;
    }

    // Blockquote
    if (BLOCKQUOTE_REGEX.test(line)) {
      const quoteLines: SopInlineNode[][] = [];
      while (i < lines.length) {
        const qm = BLOCKQUOTE_REGEX.exec(lines[i]);
        if (!qm) break;
        if (qm[1].trim().length > 0) {
          quoteLines.push(parseInlineMarkdown(qm[1]));
        }
        i += 1;
      }
      if (quoteLines.length > 0) {
        blocks.push({ type: "blockquote", lines: quoteLines });
      }
      continue;
    }

    // Unordered list
    if (UL_ITEM_REGEX.test(line)) {
      const items: SopInlineNode[][] = [];
      while (i < lines.length) {
        const um = UL_ITEM_REGEX.exec(lines[i]);
        if (!um) break;
        items.push(parseInlineMarkdown(um[1]));
        i += 1;
      }
      blocks.push({ type: "unordered_list", items });
      continue;
    }

    // Ordered list
    const olFirst = OL_ITEM_REGEX.exec(line);
    if (olFirst) {
      const start = Number.parseInt(olFirst[1], 10) || 1;
      const items: SopInlineNode[][] = [];
      while (i < lines.length) {
        const om = OL_ITEM_REGEX.exec(lines[i]);
        if (!om) break;
        items.push(parseInlineMarkdown(om[2]));
        i += 1;
      }
      blocks.push({ type: "ordered_list", start, items });
      continue;
    }

    // Paragraph: merge consecutive plain lines
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !isBlockStarter(lines[i])
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({
        type: "paragraph",
        inlines: parseInlineMarkdown(paraLines.join(" ")),
      });
    } else {
      // Defensive advance to guarantee termination
      i += 1;
    }
  }

  return blocks;
}
