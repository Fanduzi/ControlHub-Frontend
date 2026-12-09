export type SearchParamsRecord = Record<string, string | string[] | undefined>;

export function searchParamsToRecord(
  params: URLSearchParams,
): SearchParamsRecord {
  const record: SearchParamsRecord = {};
  for (const key of new Set(params.keys())) {
    const all = params.getAll(key);
    if (all.length === 1) {
      record[key] = all[0];
    } else if (all.length > 1) {
      record[key] = all;
    }
  }
  return record;
}

export function readCookieValue(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]+)`));
  return match?.[1];
}
