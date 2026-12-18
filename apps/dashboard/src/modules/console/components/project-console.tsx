"use client";

import { Debugtools } from "@spoar/debugtools/next";
import type { ProjectID } from "@spoar/shared/semantic";

import { apiEndpoint } from "@/shared/api/endpoint";

type Props = { project: ProjectID };

export function ProjectConsole({ project }: Props) {
  return (
    <Debugtools
      endpoint={apiEndpoint()}
      project={project}
      auth="session"
      launcher="right"
      tabs={["sql"]}
    />
  );
}
