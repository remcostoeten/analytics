import type { ApiToken, Member, ProjectResponse } from "@spoar/contract";
import type { ClientError } from "@spoar/client";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { ProjectID } from "@spoar/shared/semantic";
import { cacheLife } from "next/cache";

import { serverClient } from "@/shared/api/server-client";

/**
 * @name listTokens
 * @description The API tokens the admin may see. Cached per session for five minutes in the
 * browser, so the tokens page renders with its prefetched shell; creating or revoking a token
 * revalidates and clears it. A failed read is kept for seconds only.
 *
 * @example
 * const tokens = await listTokens();
 * if (tokens.ok) render(tokens.value);
 */
export async function listTokens(): Promise<Result<ApiToken[], ClientError>> {
  "use cache: private";
  const api = await serverClient();
  const listed = await api.tokens.list();
  if (listed.ok) cacheLife("minutes");
  else cacheLife("seconds");
  return listed.ok ? ok(listed.value.data) : err(listed.error);
}

/**
 * @name listMembers
 * @description The GitHub logins on the sign-in list, owner only. Cached per session for five
 * minutes in the browser; adding, changing or removing a member revalidates and clears it. A failed read is kept for seconds only.
 *
 * @example
 * const members = await listMembers();
 * if (members.ok) render(members.value);
 */
export async function listMembers(): Promise<Result<Member[], ClientError>> {
  "use cache: private";
  const api = await serverClient();
  const listed = await api.members.list();
  if (listed.ok) cacheLife("minutes");
  else cacheLife("seconds");
  return listed.ok ? ok(listed.value.data) : err(listed.error);
}

/**
 * @name readProject
 * @description One project with its settings when the caller may change them. Cached per session
 * for five minutes in the browser, so a link that prefetches the settings page shows the form at
 * once; saving, rotating a key or deleting revalidates and clears it. A failed read is kept for seconds only.
 *
 * @example
 * const found = await readProject("example.com");
 * if (found.ok) render(found.value);
 */
export async function readProject(
  project: ProjectID,
): Promise<Result<ProjectResponse["data"], ClientError>> {
  "use cache: private";
  const api = await serverClient();
  const found = await api.projects.get(project);
  if (found.ok) cacheLife("minutes");
  else cacheLife("seconds");
  return found.ok ? ok(found.value.data) : err(found.error);
}

/**
 * @name readReplaySupport
 * @description Whether this install has a bucket for session replay, so the settings only offer a
 * switch that works. False when the API cannot be read.
 *
 * @example
 * const canReplay = await readReplaySupport();
 */
export async function readReplaySupport(): Promise<boolean> {
  "use cache: private";
  const api = await serverClient();
  const health = await api.system.health();
  if (health.ok) cacheLife("minutes");
  else cacheLife("seconds");
  return health.ok && health.value.replay === true;
}
