import type { Nullable } from "@spoar/shared/semantic";

/**
 * @name filledText
 * @description A value as a string when it is a non-empty one, otherwise null.
 *
 * @example
 * filledText(""); // null
 */
export function filledText(value: unknown): Nullable<string> {
  return typeof value === "string" && value.length > 0 ? value : null;
}
