"use client";

import { notFound } from "next/navigation";

import { ProjectHeading } from "@/modules/shell/components/project-heading";
import { browserClient } from "@/shared/api/browser-client";
import { Link } from "@/shared/ui/link";

import { seoPath, seoTab, seoTabs } from "../seo";
import { useProjectView } from "../use-view";
import { viewQuery } from "../view-state";
import { PeriodSelect } from "./period-select";
import { SearchConsoleSections } from "./search-console-sections";
import { SiteCheckSections } from "./site-check-sections";

export function SeoView() {
  const { project, params, state: urlState, base } = useProjectView();
  const segments = params.tab;
  const tab = seoTab(segments?.[0]);
  if (tab === null || (segments && segments.length > 1)) notFound();
  const state = { ...urlState, bots: false, split: null, filters: {} };
  const scope = browserClient().project(project);

  return (
    <div className="mx-auto grid max-w-[1200px] gap-6">
      <div className="panel">
        <ProjectHeading project={project} title="SEO for">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav aria-label="SEO" className="segmented">
              {seoTabs.map((entry) => (
                <Link
                  key={entry.value}
                  href={`${seoPath(base, entry.value)}${viewQuery(state)}`}
                  aria-current={entry.value === tab ? "page" : undefined}
                  className="segment"
                >
                  {entry.label}
                </Link>
              ))}
            </nav>
            {tab === "search" ? (
              <PeriodSelect path={seoPath(base, "search")} state={state} />
            ) : null}
          </div>
        </ProjectHeading>
        {tab === "check" ? (
          <SiteCheckSections scope={scope} />
        ) : (
          <SearchConsoleSections scope={scope.period(state.period)} pages={scope} />
        )}
      </div>
    </div>
  );
}
