"use client";

import { notFound } from "next/navigation";
import type { ComponentProps, ReactNode } from "react";
import type { ProjectID } from "@spoar/shared/semantic";

import { useProject } from "@/modules/analytics/use-projects";

import { ProjectHeader } from "./project-header";

type Props = {
  project: ProjectID;
  title: string;
  live?: ComponentProps<typeof ProjectHeader>["live"];
  children: ReactNode;
};

export function ProjectHeading({ project, title, live, children }: Props) {
  const found = useProject(project);
  if (found.status === "missing") notFound();
  if (found.status === "loading") {
    return (
      <header className="panel-section panel-head grid gap-3">
        <div className="skeleton h-9 w-72 max-w-full" aria-hidden="true" />
        {children}
      </header>
    );
  }
  if (found.status === "failed") {
    return (
      <ProjectHeader title={`${title} ${project}`} domain="" live={live}>
        {children}
      </ProjectHeader>
    );
  }
  return (
    <ProjectHeader
      title={`${title} ${found.project.name}`}
      domain={found.project.domain}
      live={live}
    >
      {children}
    </ProjectHeader>
  );
}
