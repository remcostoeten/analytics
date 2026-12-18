"use client";

import { useSearchParams } from "next/navigation";

import { ReadSection } from "@/modules/session/components/read-section";
import { GhostSection } from "@/modules/shell/components/ghost";
import { ghostSizes } from "@/modules/shell/components/ghost-sizes";
import { ProjectHeading } from "@/modules/shell/components/project-heading";
import { browserClient } from "@/shared/api/browser-client";
import { useReadOf } from "@/shared/query/read";

import { readReleasePair, releaseQuery, releasesQuery } from "../releases";
import { releaseViewScope } from "../scope";
import { useProjectView } from "../use-view";
import { PeriodSelect } from "./period-select";
import { ReleaseComparison } from "./release-comparison";
import { ReleasesEmpty, ReleaseTable } from "./release-table";
import { NextPage } from "./next-page";

export function ReleasesView() {
  const { project, state, cursor, base } = useProjectView();
  const search = useSearchParams();
  const pair = readReleasePair(Object.fromEntries(search.entries()));
  const path = `${base}/releases`;
  const scope = releaseViewScope(browserClient(), project, state);
  const releases = useReadOf(releasesQuery(scope, cursor));

  return (
    <div className="mx-auto grid max-w-[1200px] gap-6">
      <div className="panel">
        <ProjectHeading project={project} title="Releases for">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">
              Releases of production traffic from real visitors, newest first. Speed covers the last
              30 days.
            </p>
            <PeriodSelect path={path} state={state} query={(next) => releaseQuery(next, pair)} />
          </div>
        </ProjectHeading>
        <ReadSection
          read={releases}
          ghost={<GhostSection kind="list" height={ghostSizes.releaseList} rows={6} />}
          what="releases"
        >
          {(page) =>
            page.data.length === 0 && cursor === undefined ? (
              <section className="panel-section">
                <ReleasesEmpty />
              </section>
            ) : (
              <>
                <section className="panel-section grid gap-4">
                  <ReleaseTable
                    releases={page.data}
                    base={base}
                    state={state}
                    current={pair.head}
                  />
                  {page.nextCursor ? (
                    <div className="flex justify-end">
                      <NextPage
                        path={path}
                        query={releaseQuery(state, pair)}
                        cursor={page.nextCursor}
                      />
                    </div>
                  ) : null}
                </section>
                <ReleaseComparison
                  scope={scope}
                  state={state}
                  base={base}
                  pair={pair}
                  releases={page.data}
                />
              </>
            )
          }
        </ReadSection>
      </div>
    </div>
  );
}
