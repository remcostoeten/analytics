import type { Json, JsonRecord } from "./types";

/**
 * @name isRecord
 * @description Whether a parsed JSON value is a plain object, so its fields can be read by name.
 * Arrays and `null` are not.
 *
 * @example
 * isRecord(JSON.parse('{"error":{}}')); // true
 * isRecord([]); // false
 */
export function isRecord(value: Json | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
