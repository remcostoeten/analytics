"use client";

import type { ClientError } from "@spoar/client";
import type { PublicProject } from "@spoar/contract";
import type { Result } from "@spoar/shared/result";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { projectsKey } from "../use-projects";

type Props = { projects: Result<PublicProject[], ClientError> };

/**
 * @name ProjectsSync
 * @description Puts a project list a server page just read into the browser's query cache, so
 * the sidebar shows a project that was created, renamed or deleted without asking again. A failed
 * read leaves the cache alone, so the browser keeps its own answer.
 *
 * @example
 * <ProjectsSync projects={listed} />
 */
export function ProjectsSync({ projects }: Props) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (projects.ok) queryClient.setQueryData(projectsKey, projects.value);
  }, [queryClient, projects]);
  return null;
}
