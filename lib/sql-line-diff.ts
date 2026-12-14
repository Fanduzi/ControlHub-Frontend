export type InlineDiffSegment = {
  text: string;
  changed: boolean;
};

export type SplitDiffRow =
  | {
      rowKind: "context";
      leftLineNo: number;
      rightLineNo: number;
      text: string;
    }
  | {
      rowKind: "modified";
      leftLineNo: number;
      rightLineNo: number;
      leftSegments: InlineDiffSegment[];
      rightSegments: InlineDiffSegment[];
    }
  | {
      rowKind: "removed";
      leftLineNo: number;
      text: string;
    }
  | {
      rowKind: "added";
      rightLineNo: number;
      text: string;
    };

export type UnifiedDiffRow =
  | {
      kind: "context";
      leftLineNo: number;
      rightLineNo: number;
      text: string;
    }
  | {
      kind: "removed";
      leftLineNo: number;
      segments: InlineDiffSegment[];
    }
  | {
      kind: "added";
      rightLineNo: number;
      segments: InlineDiffSegment[];
    };

export type SqlCodeDiffModel = {
  splitRows: SplitDiffRow[];
  unifiedRows: UnifiedDiffRow[];
  additions: number;
  deletions: number;
};

type RawLineOp =
  | { op: "eq"; leftLineNo: number; rightLineNo: number; text: string }
  | { op: "del"; leftLineNo: number; text: string }
  | { op: "add"; rightLineNo: number; text: string };

const MAX_LCS_CELLS = 400_000;
const MAX_INLINE_TOKENS = 200;

function splitLines(text?: string): string[] {
  if (!text) return [];
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (normalized === "") return [];
  const lines = normalized.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines;
}

function tokenizeSqlLine(line: string): string[] {
  const tokens = line.match(/`[^`]*`|'[^']*'|"[^"]*"|\w+|\s+|[^\w\s]/g);
  return tokens ?? (line ? [line] : []);
}

function coalesceSegments(segments: InlineDiffSegment[]): InlineDiffSegment[] {
  const out: InlineDiffSegment[] = [];
  for (const seg of segments) {
    if (!seg.text) continue;
    const prev = out[out.length - 1];
    if (prev && prev.changed === seg.changed) {
      prev.text += seg.text;
    } else {
      out.push({ text: seg.text, changed: seg.changed });
    }
  }
  return out;
}

export function computeInlineTokenDiff(
  before: string,
  after: string,
): { left: InlineDiffSegment[]; right: InlineDiffSegment[] } {
  if (before === after) {
    return {
      left: [{ text: before, changed: false }],
      right: [{ text: after, changed: false }],
    };
  }
  const a = tokenizeSqlLine(before);
  const b = tokenizeSqlLine(after);
  if (a.length > MAX_INLINE_TOKENS || b.length > MAX_INLINE_TOKENS) {
    return {
      left: [{ text: before, changed: true }],
      right: [{ text: after, changed: true }],
    };
  }

  const m = a.length;
  const n = b.length;
  const dp = new Int32Array((m + 1) * (n + 1));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        dp[i * (n + 1) + j] = dp[(i + 1) * (n + 1) + (j + 1)] + 1;
      } else {
        const down = dp[(i + 1) * (n + 1) + j];
        const right = dp[i * (n + 1) + (j + 1)];
        dp[i * (n + 1) + j] = down >= right ? down : right;
      }
    }
  }

  const left: InlineDiffSegment[] = [];
  const right: InlineDiffSegment[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      left.push({ text: a[i], changed: false });
      right.push({ text: b[j], changed: false });
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * (n + 1) + j] >= dp[i * (n + 1) + (j + 1)]) {
      left.push({ text: a[i], changed: true });
      i += 1;
    } else {
      right.push({ text: b[j], changed: true });
      j += 1;
    }
  }
  while (i < m) {
    left.push({ text: a[i], changed: true });
    i += 1;
  }
  while (j < n) {
    right.push({ text: b[j], changed: true });
    j += 1;
  }

  return {
    left: coalesceSegments(left),
    right: coalesceSegments(right),
  };
}

function diffLinesLCS(before: string[], after: string[]): RawLineOp[] {
  const m = before.length;
  const n = after.length;
  if (m === 0) {
    return after.map((text, idx) => ({ op: "add", rightLineNo: idx + 1, text }));
  }
  if (n === 0) {
    return before.map((text, idx) => ({ op: "del", leftLineNo: idx + 1, text }));
  }

  // Trim shared prefix and suffix to keep DP matrix tiny on typical DDL diffs.
  let prefix = 0;
  while (prefix < m && prefix < n && before[prefix] === after[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < m - prefix &&
    suffix < n - prefix &&
    before[m - 1 - suffix] === after[n - 1 - suffix]
  ) {
    suffix += 1;
  }

  const ops: RawLineOp[] = [];
  for (let p = 0; p < prefix; p += 1) {
    ops.push({ op: "eq", leftLineNo: p + 1, rightLineNo: p + 1, text: before[p] });
  }

  const aMid = before.slice(prefix, m - suffix);
  const bMid = after.slice(prefix, n - suffix);
  const am = aMid.length;
  const bn = bMid.length;

  if (am === 0) {
    for (let j = 0; j < bn; j += 1) {
      ops.push({ op: "add", rightLineNo: prefix + j + 1, text: bMid[j] });
    }
  } else if (bn === 0) {
    for (let i = 0; i < am; i += 1) {
      ops.push({ op: "del", leftLineNo: prefix + i + 1, text: aMid[i] });
    }
  } else if (am * bn > MAX_LCS_CELLS) {
    // Safe bounded fallback for unusually huge tables.
    for (let i = 0; i < am; i += 1) {
      ops.push({ op: "del", leftLineNo: prefix + i + 1, text: aMid[i] });
    }
    for (let j = 0; j < bn; j += 1) {
      ops.push({ op: "add", rightLineNo: prefix + j + 1, text: bMid[j] });
    }
  } else {
    const dp = new Int32Array((am + 1) * (bn + 1));
    for (let i = am - 1; i >= 0; i -= 1) {
      for (let j = bn - 1; j >= 0; j -= 1) {
        if (aMid[i] === bMid[j]) {
          dp[i * (bn + 1) + j] = dp[(i + 1) * (bn + 1) + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * (bn + 1) + j];
          const right = dp[i * (bn + 1) + (j + 1)];
          dp[i * (bn + 1) + j] = down >= right ? down : right;
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < am && j < bn) {
      if (aMid[i] === bMid[j]) {
        ops.push({
          op: "eq",
          leftLineNo: prefix + i + 1,
          rightLineNo: prefix + j + 1,
          text: aMid[i],
        });
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * (bn + 1) + j] >= dp[i * (bn + 1) + (j + 1)]) {
        ops.push({ op: "del", leftLineNo: prefix + i + 1, text: aMid[i] });
        i += 1;
      } else {
        ops.push({ op: "add", rightLineNo: prefix + j + 1, text: bMid[j] });
        j += 1;
      }
    }
    while (i < am) {
      ops.push({ op: "del", leftLineNo: prefix + i + 1, text: aMid[i] });
      i += 1;
    }
    while (j < bn) {
      ops.push({ op: "add", rightLineNo: prefix + j + 1, text: bMid[j] });
      j += 1;
    }
  }

  for (let s = 0; s < suffix; s += 1) {
    const li = m - suffix + s;
    const ri = n - suffix + s;
    ops.push({ op: "eq", leftLineNo: li + 1, rightLineNo: ri + 1, text: before[li] });
  }
  return ops;
}

/**
 * Computes GitHub-style Split and Unified DDL diffs from target (before) -> source (after).
 */
export function computeSqlCodeDiff(
  beforeSql?: string,
  afterSql?: string,
): SqlCodeDiffModel {
  const beforeLines = splitLines(beforeSql);
  const afterLines = splitLines(afterSql);
  const ops = diffLinesLCS(beforeLines, afterLines);

  const splitRows: SplitDiffRow[] = [];
  const unifiedRows: UnifiedDiffRow[] = [];
  let additions = 0;
  let deletions = 0;

  let idx = 0;
  while (idx < ops.length) {
    const cur = ops[idx];
    if (cur.op === "eq") {
      splitRows.push({
        rowKind: "context",
        leftLineNo: cur.leftLineNo,
        rightLineNo: cur.rightLineNo,
        text: cur.text,
      });
      unifiedRows.push({
        kind: "context",
        leftLineNo: cur.leftLineNo,
        rightLineNo: cur.rightLineNo,
        text: cur.text,
      });
      idx += 1;
      continue;
    }

    // Collect contiguous removed + added hunk and pair lines by SQL identifier
    // (column / index / comment / table footer) so insertions do not shift inline
    // highlights onto unrelated columns or keys.
    const dels: Array<{ leftLineNo: number; text: string }> = [];
    const adds: Array<{ rightLineNo: number; text: string }> = [];
    while (idx < ops.length && ops[idx].op !== "eq") {
      const item = ops[idx];
      if (item.op === "del") {
        dels.push({ leftLineNo: item.leftLineNo, text: item.text });
        deletions += 1;
      } else if (item.op === "add") {
        adds.push({ rightLineNo: item.rightLineNo, text: item.text });
        additions += 1;
      }
      idx += 1;
    }

    const anchors = pairHunkLines(dels, adds);
    const leftSegsByDel = new Map<number, InlineDiffSegment[]>();
    const rightSegsByAdd = new Map<number, InlineDiffSegment[]>();

    let dCursor = 0;
    let aCursor = 0;
    for (const [di, ai] of anchors) {
      while (dCursor < di) {
        splitRows.push({
          rowKind: "removed",
          leftLineNo: dels[dCursor].leftLineNo,
          text: dels[dCursor].text,
        });
        dCursor += 1;
      }
      while (aCursor < ai) {
        splitRows.push({
          rowKind: "added",
          rightLineNo: adds[aCursor].rightLineNo,
          text: adds[aCursor].text,
        });
        aCursor += 1;
      }
      const { left, right } = computeInlineTokenDiff(
        dels[di].text,
        adds[ai].text,
      );
      leftSegsByDel.set(di, left);
      rightSegsByAdd.set(ai, right);
      splitRows.push({
        rowKind: "modified",
        leftLineNo: dels[di].leftLineNo,
        rightLineNo: adds[ai].rightLineNo,
        leftSegments: left,
        rightSegments: right,
      });
      dCursor = di + 1;
      aCursor = ai + 1;
    }
    while (dCursor < dels.length) {
      splitRows.push({
        rowKind: "removed",
        leftLineNo: dels[dCursor].leftLineNo,
        text: dels[dCursor].text,
      });
      dCursor += 1;
    }
    while (aCursor < adds.length) {
      splitRows.push({
        rowKind: "added",
        rightLineNo: adds[aCursor].rightLineNo,
        text: adds[aCursor].text,
      });
      aCursor += 1;
    }

    for (let k = 0; k < dels.length; k += 1) {
      unifiedRows.push({
        kind: "removed",
        leftLineNo: dels[k].leftLineNo,
        segments: leftSegsByDel.get(k) ?? [{ text: dels[k].text, changed: false }],
      });
    }
    for (let k = 0; k < adds.length; k += 1) {
      unifiedRows.push({
        kind: "added",
        rightLineNo: adds[k].rightLineNo,
        segments: rightSegsByAdd.get(k) ?? [{ text: adds[k].text, changed: false }],
      });
    }
  }

  return { splitRows, unifiedRows, additions, deletions };
}

function extractSqlLineKey(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith(")")) return "table:footer";
  if (/^CREATE\s+TABLE\s+/i.test(trimmed)) return "table:header";
  if (/^PRIMARY\s+KEY\b/i.test(trimmed)) return "idx:primary";

  const inlineIdx = trimmed.match(
    /^(?:(?:UNIQUE|FULLTEXT|SPATIAL)\s+)?(?:KEY|INDEX)\s+(?:`((?:[^`]|``)+)`|"((?:[^"]|"")+)")/i,
  );
  if (inlineIdx) {
    const name = (inlineIdx[1] ?? inlineIdx[2] ?? "").toLowerCase();
    return name ? `idx:${name}` : null;
  }

  const createIdx = trimmed.match(
    /^CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:`((?:[^`]|``)+)`|"((?:[^"]|"")+)")/i,
  );
  if (createIdx) {
    const name = (createIdx[1] ?? createIdx[2] ?? "").toLowerCase();
    return name ? `idx:${name}` : null;
  }

  const pgColComment = trimmed.match(
    /^COMMENT\s+ON\s+COLUMN\s+.*?\.(?:`((?:[^`]|``)+)`|"((?:[^"]|"")+)")\s+IS\b/i,
  );
  if (pgColComment) {
    const col = (pgColComment[1] ?? pgColComment[2] ?? "").toLowerCase();
    return col ? `colcomment:${col}` : null;
  }
  if (/^COMMENT\s+ON\s+TABLE\b/i.test(trimmed)) return "table:comment";

  const colDef = trimmed.match(/^(?:`((?:[^`]|``)+)`|"((?:[^"]|"")+)")\s+/);
  if (colDef) {
    const col = (colDef[1] ?? colDef[2] ?? "").toLowerCase();
    return col ? `col:${col}` : null;
  }
  return null;
}

function pairHunkLines(
  dels: Array<{ text: string }>,
  adds: Array<{ text: string }>,
): Array<[number, number]> {
  if (dels.length === 0 || adds.length === 0) return [];
  const delKeys = dels.map((d) => extractSqlLineKey(d.text));
  const addKeys = adds.map((a) => extractSqlLineKey(a.text));

  // If this is a simple 1-to-1 unrecognized line edit, pair directly.
  if (
    dels.length === 1 &&
    adds.length === 1 &&
    delKeys[0] === null &&
    addKeys[0] === null
  ) {
    return [[0, 0]];
  }

  const m = delKeys.length;
  const n = addKeys.length;
  // Bounded DP for longest ordered identifier-key alignment within the hunk.
  if (m * n > MAX_LCS_CELLS) {
    const anchors: Array<[number, number]> = [];
    let nextAdd = 0;
    for (let i = 0; i < m && nextAdd < n; i += 1) {
      const k = delKeys[i];
      if (!k) continue;
      for (let j = nextAdd; j < n; j += 1) {
        if (addKeys[j] === k) {
          anchors.push([i, j]);
          nextAdd = j + 1;
          break;
        }
      }
    }
    return anchors;
  }

  const dp = new Int32Array((m + 1) * (n + 1));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      const k = delKeys[i];
      if (k !== null && k === addKeys[j]) {
        dp[i * (n + 1) + j] = dp[(i + 1) * (n + 1) + (j + 1)] + 1;
      } else {
        const down = dp[(i + 1) * (n + 1) + j];
        const right = dp[i * (n + 1) + (j + 1)];
        dp[i * (n + 1) + j] = down >= right ? down : right;
      }
    }
  }

  const anchors: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    const k = delKeys[i];
    if (k !== null && k === addKeys[j]) {
      anchors.push([i, j]);
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * (n + 1) + j] >= dp[i * (n + 1) + (j + 1)]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return anchors;
}
