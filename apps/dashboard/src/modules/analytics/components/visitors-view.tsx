"use client";

import type { ProjectScope } from "@spoar/client";
import { useReadOf } from "@/shared/query/read";
import { ReadFailure } from "@/modules/session/components/read-failure";
import { Link } from "@/shared/ui/link";
import { formatDateTime } from "../format";
import { viewQuery } from "../view-state";
import { ProjectHeading } from "@/modules/shell/components/project-heading";

import { useProjectView } from "../use-view";
import { AddFilter } from "./add-filter";
import { FilterChips } from "./filter-chips";
import { PeriodSelect } from "./period-select";
import { VisitorList } from "./visitor-list";
import { VisitorMap } from "./visitor-map";
import { VisitorSummary } from "./visitor-summary";

function MatchingSessions({
  scope,
  base,
  query,
}: {
  scope: ProjectScope;
  base: string;
  query: string;
}) {
  const options = { limit: 50 };
  const read = useReadOf({
    queryKey: scope.key("sessions", options),
    queryFn: () => scope.sessions(options),
  });
  if (read.status === "loading") return <p className="panel-section">Loading sessions…</p>;
  if (read.status === "failed") return <ReadFailure read={read} what="sessions" />;
  return (
    <details className="panel-section">
      <summary className="cursor-pointer">
        Matching sessions ({read.value.data.length}
        {read.value.nextCursor ? "+" : ""})
      </summary>
      {read.value.data.map((row) => (
        <Link
          className="top-row top-row-link"
          key={row.id}
          href={base + "/sessions/" + encodeURIComponent(row.id) + query}
        >
          {formatDateTime(row.startedAt)} · {row.entryPath} · {row.pageviews} views
        </Link>
      ))}
    </details>
  );
}
export function VisitorsView() {
  const { project, state, cursor, base, scope } = useProjectView();
  const path = `${base}/visitors`;

  return (
    <div className="mx-auto grid max-w-[1200px] gap-6">
      <div className="panel">
        <ProjectHeading project={project} title="Visitors of">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <AddFilter path={path} state={state} />
            <PeriodSelect path={path} state={state} />
          </div>
          <FilterChips path={path} state={state} />
        </ProjectHeading>
        <VisitorSummary scope={scope} state={state} path={path} />
        <VisitorMap scope={scope} state={state} path={path} />
        {state.range ? (
          <MatchingSessions scope={scope} base={base} query={viewQuery(state)} />
        ) : null}
        <VisitorList scope={scope} state={state} path={path} cursor={cursor} />
      </div>
    </div>
  );
}
