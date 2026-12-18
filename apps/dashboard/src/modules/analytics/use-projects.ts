import type { PublicProject } from "@spoar/contract";
import { ok } from "@spoar/shared/result";
import type { ProjectID } from "@spoar/shared/semantic";

import { browserClient } from "@/shared/api/browser-client";
import { useHydrated } from "@/shared/query/hydrated";
import { useReadOf } from "@/shared/query/read";
import type { ReadState } from "@/shared/query/read";

export const projectsKey = ["spoar", "projects"] as const;

const projectsStaleMs = 5 * 60_000;

function projectsQuery() {
  return {
    queryKey: projectsKey,
    queryFn: async () => {
      const listed = await browserClient().projects.list();
      return listed.ok ? ok(listed.value.data) : listed;
    },
  };
}

/**
 * @name useProjects
 * @description Every project the browser may read, asked from the browser and refreshed every
 * five minutes. The sidebar and every view share the one answer. Before hydration it reads as
 * loading, so the server render and the first browser render match.
 *
 * @example
 * const projects = useProjects();
 * if (projects.status === "ready") list(projects.value);
 */
export function useProjects(): ReadState<PublicProject[]> {
  const read = useReadOf(projectsQuery(), { staleTime: projectsStaleMs });
  const hydrated = useHydrated();
  return hydrated ? read : { status: "loading" };
}

export type ProjectRead =
  | { status: "loading" }
  | Extract<ReadState<PublicProject[]>, { status: "failed" }>
  | { status: "missing" }
  | { status: "ok"; project: PublicProject };

/**
 * @name useProject
 * @description One project out of the readable list: loading until the list is known, failed
 * when the list could not be read, missing when it is not in it, which a page turns into its
 * not-found view.
 *
 * @example
 * const found = useProject("skriuw");
 * if (found.status === "missing") notFound();
 */
export function useProject(id: ProjectID): ProjectRead {
  const projects = useProjects();
  if (projects.status !== "ready") return projects;
  const project = projects.value.find((entry) => entry.id === id);
  return project ? { status: "ok", project } : { status: "missing" };
}
