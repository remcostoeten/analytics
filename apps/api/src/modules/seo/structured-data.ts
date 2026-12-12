import type { Json } from "@spoar/shared/http";
import { noop } from "@spoar/shared/noop";

function typesIn(value: Json | undefined): string[] {
  if (Array.isArray(value)) return value.flatMap(typesIn);
  if (typeof value !== "object" || value === null) return [];
  const own = Array.isArray(value["@type"]) ? value["@type"] : [value["@type"]];
  return [
    ...own.filter((entry): entry is string => typeof entry === "string"),
    ...typesIn(value["@graph"]),
  ];
}

/**
 * @name readStructuredData
 * @description The schema.org types in a page's JSON-LD blocks, and how many blocks are not valid
 * JSON.
 *
 * @example
 * readStructuredData(['{"@type":"WebSite"}']); // { types: ["WebSite"], broken: 0 }
 */
export function readStructuredData(blocks: string[]): { types: string[]; broken: number } {
  const types = new Set<string>();
  let broken = 0;
  for (const block of blocks) {
    try {
      const value: Json = JSON.parse(block);
      for (const type of typesIn(value)) types.add(type);
      continue;
    } catch {
      noop();
    }
    broken += 1;
  }
  return { types: [...types], broken };
}
