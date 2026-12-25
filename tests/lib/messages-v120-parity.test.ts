import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";

function findDuplicateJsonKeys(source: string): string[] {
  let i = 0;
  const duplicates: string[] = [];

  function skipWs() {
    while (i < source.length && /\s/.test(source[i])) i += 1;
  }

  function parseString(): string {
    if (source[i] !== '"') {
      throw new Error(`Expected '"' at offset ${i}`);
    }
    i += 1;
    let out = "";
    while (i < source.length) {
      const ch = source[i++];
      if (ch === "\\") {
        const esc = source[i++];
        if (esc === "u") {
          out += String.fromCharCode(parseInt(source.slice(i, i + 4), 16));
          i += 4;
        } else {
          out += esc;
        }
      } else if (ch === '"') {
        return out;
      } else {
        out += ch;
      }
    }
    throw new Error("Unterminated JSON string");
  }

  function parseValue(keyPath: string) {
    skipWs();
    const ch = source[i];
    if (ch === "{") {
      i += 1;
      const seen = new Set<string>();
      skipWs();
      if (source[i] === "}") {
        i += 1;
        return;
      }
      while (true) {
        skipWs();
        const key = parseString();
        const full = keyPath ? `${keyPath}.${key}` : key;
        if (seen.has(key)) duplicates.push(full);
        seen.add(key);
        skipWs();
        if (source[i++] !== ":") {
          throw new Error(`Expected ':' at offset ${i}`);
        }
        parseValue(full);
        skipWs();
        if (source[i] === ",") {
          i += 1;
          continue;
        }
        if (source[i] === "}") {
          i += 1;
          return;
        }
        throw new Error(`Expected ',' or '}' at offset ${i}`);
      }
    } else if (ch === "[") {
      i += 1;
      skipWs();
      if (source[i] === "]") {
        i += 1;
        return;
      }
      let idx = 0;
      while (true) {
        parseValue(`${keyPath}[${idx++}]`);
        skipWs();
        if (source[i] === ",") {
          i += 1;
          continue;
        }
        if (source[i] === "]") {
          i += 1;
          return;
        }
        throw new Error(`Expected ',' or ']' at offset ${i}`);
      }
    } else if (ch === '"') {
      parseString();
    } else {
      while (i < source.length && !/[\s,}\]]/.test(source[i])) i += 1;
    }
  }

  parseValue("");
  return duplicates;
}

function flattenMessages(
  node: Record<string, unknown>,
  prefix = "",
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(node)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      Object.assign(
        out,
        flattenMessages(value as Record<string, unknown>, fullKey),
      );
    } else {
      out[fullKey] = String(value);
    }
  }
  return out;
}

function extractPlaceholders(value: string): string[] {
  return [...value.matchAll(/\{([a-zA-Z0-9_]+)(?:,|\})/g)]
    .map((m) => m[1])
    .sort();
}

describe("bilingual message catalog ICU parity", () => {
  it("contains zero duplicate object keys in en.json and zh-CN.json", () => {
    const enRaw = fs.readFileSync(
      path.resolve(process.cwd(), "messages/en.json"),
      "utf8",
    );
    const zhRaw = fs.readFileSync(
      path.resolve(process.cwd(), "messages/zh-CN.json"),
      "utf8",
    );

    expect(findDuplicateJsonKeys(enRaw)).toEqual([]);
    expect(findDuplicateJsonKeys(zhRaw)).toEqual([]);
  });

  it("keeps en.json and zh-CN.json in 100% key and ICU placeholder parity", () => {
    const enFlat = flattenMessages(en as unknown as Record<string, unknown>);
    const zhFlat = flattenMessages(zhCN as unknown as Record<string, unknown>);

    const missingInZh = Object.keys(enFlat).filter((k) => !(k in zhFlat));
    const missingInEn = Object.keys(zhFlat).filter((k) => !(k in enFlat));

    expect(missingInZh).toEqual([]);
    expect(missingInEn).toEqual([]);

    const mismatches: string[] = [];
    for (const key of Object.keys(enFlat)) {
      const enVars = extractPlaceholders(enFlat[key]).join(",");
      const zhVars = extractPlaceholders(zhFlat[key]).join(",");
      if (enVars !== zhVars) {
        mismatches.push(`${key}: en=[${enVars}] zh=[${zhVars}]`);
      }
    }
    expect(mismatches).toEqual([]);
  });
});
