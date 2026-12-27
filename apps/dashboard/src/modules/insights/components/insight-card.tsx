"use client";

import type { Insight, InsightQuery } from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";
import type { ReactNode } from "react";

import { ReadFailure } from "@/modules/session/components/read-failure";
import { useReadOf } from "@/shared/query/read";

import { insightQuery } from "../queries";
import type { Runnable } from "../insight";
import { InsightResult } from "./insight-result";

type Props = {
  project: ProjectID;
  insight: Runnable & Pick<Insight, "chart">;
  override?: InsightQuery;
  title: ReactNode;
  problem?: string | null;
  actions?: ReactNode;
};

function Result({
  project,
  insight,
  override = {},
}: Pick<Props, "project" | "insight" | "override">) {
  const read = useReadOf(insightQuery(project, insight, override));
  if (read.status === "loading") return <div className="skeleton h-40" aria-hidden="true" />;
  if (read.status === "failed")
    return <ReadFailure read={read} what="this insight" layout="inline" />;
  return <InsightResult data={read.value} chart={insight.chart} />;
}

export function InsightCard({ project, insight, override, title, problem, actions }: Props) {
  return (
    <article className="grid content-start gap-3 rounded-lg border border-line p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {actions}
      </header>
      {problem ? (
        <p className="text-sm text-err">Not run: {problem}</p>
      ) : (
        <Result project={project} insight={insight} override={override} />
      )}
    </article>
  );
}
