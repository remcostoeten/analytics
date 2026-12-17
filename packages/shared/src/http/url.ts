import type { Query } from "./types";

/**
 * @name withQuery
 * @description Parses `url` and appends every defined value in `query` as a search parameter,
 * repeating the name for array values. `null` and `undefined` values are left out. It throws when
 * `url` is not a valid URL, so callers parse inside their own `try`.
 *
 * @example
 * withQuery("https://api.example.com/v2/events", { limit: 10, tag: ["a", "b"] }).toString();
 * // "https://api.example.com/v2/events?limit=10&tag=a&tag=b"
 */
export function withQuery(url: string, query: Query | undefined) {
  const target = new URL(url);
  for (const [name, value] of Object.entries(query ?? {})) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== null && item !== undefined) target.searchParams.append(name, String(item));
    }
  }
  return target;
}
