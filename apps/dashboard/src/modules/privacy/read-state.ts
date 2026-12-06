import type { ClientError } from "@spoar/client";
import type { PrivacyPage } from "@spoar/contract";
import type { Result } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";

export type PrivacyRead =
  | { state: "found"; page: PrivacyPage; markdown: string }
  | { state: "missing" }
  | { state: "failed"; message: string };

/**
 * @name readStateOf
 * @description Turns the API's answers for the facts and their Markdown copy into what the page
 * shows: the facts, a 404 when the API answers `NOT_FOUND` (switch off or no such project), or a
 * failure message. `markdown` is `null` when it was not asked for because the facts failed.
 *
 * @example
 * const read = readStateOf(await scope.privacy(), page.ok ? await readMarkdown(id) : null);
 */
export function readStateOf(
  page: Result<PrivacyPage, ClientError>,
  markdown: Nullable<Result<string, string>>,
): PrivacyRead {
  if (!page.ok) {
    return page.error.code === "NOT_FOUND"
      ? { state: "missing" }
      : { state: "failed", message: page.error.message };
  }
  if (markdown === null) return { state: "failed", message: "The Markdown copy was not read" };
  if (!markdown.ok) return { state: "failed", message: markdown.error };
  return { state: "found", page: page.value, markdown: markdown.value };
}
