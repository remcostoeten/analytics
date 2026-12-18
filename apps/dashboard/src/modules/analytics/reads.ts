import type { ProjectList } from "@spoar/contract";
import { createClient } from "@spoar/client";
import type { Client, ClientError } from "@spoar/client";
import { ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { ProjectID } from "@spoar/shared/semantic";
import { cacheLife } from "next/cache";
import { cookies } from "next/headers";

import { apiEndpoint } from "@/shared/api/endpoint";
import { serverClient } from "@/shared/api/server-client";
import { hasSessionCookie } from "@/shared/api/session-cookie";

type Projects = Result<ProjectList["data"], ClientError>;

function projectsOf(listed: Awaited<ReturnType<Client<ProjectID>["projects"]["list"]>>): Projects {
  return listed.ok ? ok(listed.value.data) : listed;
}

async function listPublicProjects(): Promise<Projects> {
  "use cache";
  const listed = projectsOf(await createClient({ endpoint: apiEndpoint() }).projects.list());
  if (listed.ok) cacheLife("minutes");
  else cacheLife("seconds");
  return listed;
}

async function listMemberProjects(): Promise<Projects> {
  "use cache: private";
  const api = await serverClient();
  const listed = projectsOf(await api.projects.list());
  if (listed.ok) cacheLife("minutes");
  else cacheLife("seconds");
  return listed;
}

/**
 * @name listProjects
 * @description Every project the caller may read: public ones when signed out, private ones too
 * for members, with every setting for admins. The public list is read without a cookie and shared
 * by every anonymous visitor for a minute, so a crawler walking the public pages does not list the
 * projects once per page. A member's list is cached per session for five minutes in the browser.
 * Only the admin pages read it here; the sidebar and the analytics views ask from the browser
 * through `useProjects`. A failed read is kept for seconds only, so one failure is not served for
 * minutes. A server action that revalidates clears it.
 *
 * @example
 * const projects = await listProjects();
 */
export async function listProjects(): Promise<Projects> {
  const jar = await cookies();
  return hasSessionCookie(jar.toString()) ? listMemberProjects() : listPublicProjects();
}
