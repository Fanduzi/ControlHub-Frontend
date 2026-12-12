const MAX_JSON_MINIFY_LENGTH = 65_536;
const MAX_LCS_LINES = 400;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_8601_PATTERN =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

export type CellTextStats = {
  readonly bytes: number;
  readonly chars: number;
  readonly lines: number;
};

export type CellStructuralHint =
  | "json_object"
  | "json_array"
  | "uuid"
  | "iso8601";

export type CellDiffLine = {
  readonly kind: "same" | "added" | "removed";
  readonly leftLine: number | null;
  readonly rightLine: number | null;
  readonly text: string;
};

export type CellDiffResult = {
  readonly lines: readonly CellDiffLine[];
  readonly added: number;
  readonly removed: number;
  readonly unchanged: number;
  readonly identical: boolean;
};

export function computeCellTextStats(text: string): CellTextStats {
  const bytes = new TextEncoder().encode(text).length;
  const chars = Array.from(text).length;
  const lines = text.length === 0 ? 0 : text.split(/\r\n?|\n/).length;
  return { bytes, chars, lines };
}

export function detectCellStructuralHints(text: string): CellStructuralHint[] {
  const trimmed = text.trim();
  if (trimmed.length === 0) return [];

  const hints: CellStructuralHint[] = [];

  if (
    trimmed.length <= MAX_JSON_MINIFY_LENGTH &&
    (trimmed.startsWith("{") || trimmed.startsWith("["))
  ) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        hints.push("json_array");
      } else if (parsed !== null && typeof parsed === "object") {
        hints.push("json_object");
      }
    } catch {
      // Not valid JSON; skip JSON hint.
    }
  }

  if (UUID_PATTERN.test(trimmed)) {
    hints.push("uuid");
  }

  if (ISO_8601_PATTERN.test(trimmed)) {
    const parsedTime = Date.parse(trimmed.replace(" ", "T"));
    if (Number.isFinite(parsedTime)) {
      hints.push("iso8601");
    }
  }

  return hints;
}

/**
 * Minifies a valid JSON object/array cell by stripping inter-token whitespace
 * while preserving original number lexemes and key ordering verbatim.
 */
export function minifyResultJson(text: string): string | null {
  if (
    text.length === 0 ||
    text.length > MAX_JSON_MINIFY_LENGTH ||
    !/^[\x20\t\r\n]*[{[]/.test(text)
  ) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed === null || typeof parsed !== "object") return null;
  } catch {
    return null;
  }
  const tokens =
    text.match(/"(?:[^"\\]|\\[\s\S])*"|[{}[\],:]|[^\s{}[\],:"]+/g) ?? [];
  return tokens.join("");
}

/**
 * Pure in-memory line-level diff between two delivered cell texts.
 * Bounded to prevent quadratic blowups on huge texts; never persists anywhere.
 */
export function computeCellTextDiff(
  leftText: string,
  rightText: string,
): CellDiffResult {
  const leftLines = leftText.length === 0 ? [] : leftText.split(/\r\n?|\n/);
  const rightLines = rightText.length === 0 ? [] : rightText.split(/\r\n?|\n/);

  if (leftText === rightText) {
    return {
      lines: leftLines.map((line, index) => ({
        kind: "same",
        leftLine: index + 1,
        rightLine: index + 1,
        text: line,
      })),
      added: 0,
      removed: 0,
      unchanged: leftLines.length,
      identical: true,
    };
  }

  if (leftLines.length > MAX_LCS_LINES || rightLines.length > MAX_LCS_LINES) {
    return computeLinearFallbackDiff(leftLines, rightLines);
  }

  const m = leftLines.length;
  const n = rightLines.length;
  const dp: Uint16Array[] = Array.from(
    { length: m + 1 },
    () => new Uint16Array(n + 1),
  );

  for (let i = m - 1; i >= 0; i--) {
    const row = dp[i]!;
    const nextRow = dp[i + 1]!;
    for (let j = n - 1; j >= 0; j--) {
      if (leftLines[i] === rightLines[j]) {
        row[j] = nextRow[j + 1]! + 1;
      } else {
        row[j] = Math.max(nextRow[j]!, row[j + 1]!);
      }
    }
  }

  const result: CellDiffLine[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  while (i < m && j < n) {
    if (leftLines[i] === rightLines[j]) {
      result.push({
        kind: "same",
        leftLine: i + 1,
        rightLine: j + 1,
        text: leftLines[i]!,
      });
      unchanged += 1;
      i += 1;
      j += 1;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      result.push({
        kind: "removed",
        leftLine: i + 1,
        rightLine: null,
        text: leftLines[i]!,
      });
      removed += 1;
      i += 1;
    } else {
      result.push({
        kind: "added",
        leftLine: null,
        rightLine: j + 1,
        text: rightLines[j]!,
      });
      added += 1;
      j += 1;
    }
  }

  while (i < m) {
    result.push({
      kind: "removed",
      leftLine: i + 1,
      rightLine: null,
      text: leftLines[i]!,
    });
    removed += 1;
    i += 1;
  }

  while (j < n) {
    result.push({
      kind: "added",
      leftLine: null,
      rightLine: j + 1,
      text: rightLines[j]!,
    });
    added += 1;
    j += 1;
  }

  return {
    lines: result,
    added,
    removed,
    unchanged,
    identical: added === 0 && removed === 0,
  };
}

function computeLinearFallbackDiff(
  leftLines: readonly string[],
  rightLines: readonly string[],
): CellDiffResult {
  const maxLen = Math.max(leftLines.length, rightLines.length);
  const lines: CellDiffLine[] = [];
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  for (let idx = 0; idx < maxLen; idx++) {
    const hasLeft = idx < leftLines.length;
    const hasRight = idx < rightLines.length;
    if (hasLeft && hasRight && leftLines[idx] === rightLines[idx]) {
      lines.push({
        kind: "same",
        leftLine: idx + 1,
        rightLine: idx + 1,
        text: leftLines[idx]!,
      });
      unchanged += 1;
    } else {
      if (hasLeft) {
        lines.push({
          kind: "removed",
          leftLine: idx + 1,
          rightLine: null,
          text: leftLines[idx]!,
        });
        removed += 1;
      }
      if (hasRight) {
        lines.push({
          kind: "added",
          leftLine: null,
          rightLine: idx + 1,
          text: rightLines[idx]!,
        });
        added += 1;
      }
    }
  }

  return {
    lines,
    added,
    removed,
    unchanged,
    identical: added === 0 && removed === 0,
  };
}
