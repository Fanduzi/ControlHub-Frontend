import { describe, expect, it } from "vitest";

import en from "@/messages/en.json";
import zhCN from "@/messages/zh-CN.json";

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
