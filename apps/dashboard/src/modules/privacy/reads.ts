import { createClient } from "@spoar/client";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { ProjectID } from "@spoar/shared/semantic";
import { cacheLife, cacheTag } from "next/cache";

import { apiEndpoint } from "@/shared/api/endpoint";
import { privacyTag } from "./facts";
import { readStateOf } from "./read-state";
import type { PrivacyRead } from "./read-state";

async function readMarkdown(project: ProjectID): Promise<Result<string, string>> {
  const url = `${apiEndpoint()}/v2/projects/${encodeURIComponent(project)}/privacy?format=md`;
  try {
    const response = await fetch(url, { headers: { accept: "text/markdown" } });
    return response.ok
      ? ok(await response.text())
      : err(`The API answered ${response.status} for the Markdown copy`);
  } catch {
    return err("Could not reach the API for the Markdown copy");
  }
}

/**
 * @name readPrivacy
 * @description Reads a project's public privacy facts and the same facts as Markdown, without a
 * cookie, cached for an hour and shared by every visitor. A project with the switch off, or one
 * that does not exist, reads as `missing`; a failed read is cached for seconds only.
 *
 * @example
 * const read = await readPrivacy("example.com");
 * if (read.state === "missing") notFound();
 */
export async function readPrivacy(project: ProjectID): Promise<PrivacyRead> {
  "use cache";
  cacheTag(privacyTag(project));
  const page = await createClient({ endpoint: apiEndpoint() }).project(project).privacy();
  const read = readStateOf(page, page.ok ? await readMarkdown(project) : null);
  if (read.state === "failed") cacheLife("seconds");
  else cacheLife("hours");
  return read;
}
