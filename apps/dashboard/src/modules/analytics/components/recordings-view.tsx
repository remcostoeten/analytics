"use client";

import type { ReplaySummary } from "@spoar/contract";
import type { CSSProperties } from "react";

import { ReadSection } from "@/modules/session/components/read-section";
import { GhostSection } from "@/modules/shell/components/ghost";
import { ghostSizes } from "@/modules/shell/components/ghost-sizes";
import { ProjectHeading } from "@/modules/shell/components/project-heading";
import { useReadOf } from "@/shared/query/read";
import { EmptyState, SearchIllustration } from "@/shared/ui/empty-state";
import { Link } from "@/shared/ui/link";

import { formatDateTime, formatRelative } from "../format";
import { recordingsQuery } from "../queries";
import { recordingLength } from "../replay";
import { useProject } from "../use-projects";
import { useProjectView } from "../use-view";
import { viewQuery } from "../view-state";
import { visitorHue } from "../visitor-presentation";
import { NextPage } from "./next-page";

type Props = { row: ReplaySummary; href: string };

const columns = "grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_4.5rem] items-center gap-4 px-3";

function Row({ row, href }: Props) {
  return (
    <li>
      <Link
        href={href}
        className={`${columns} rounded-lg py-2 text-xs transition-colors hover:bg-raised focus-visible:bg-raised focus-visible:outline-none`}
      >
        <span className="grid min-w-0 gap-0.5">
          <span className="truncate">{formatDateTime(row.startedAt)} UTC</span>
          <span className="text-muted">{formatRelative(row.startedAt)}</span>
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <span
            className="visitor-avatar"
            style={{ "--hue": visitorHue(row.visitor) } as CSSProperties}
            aria-hidden="true"
          >
            {row.visitor.slice(-2)}
          </span>
          <span className="truncate font-mono">{row.visitor.slice(0, 8)}</span>
        </span>
        <span className="text-right tabular-nums">{recordingLength(row)}</span>
      </Link>
    </li>
  );
}

export function RecordingsView() {
  const { project, state, cursor, base, scope } = useProjectView();
  const found = useProject(project);
  const recordings = useReadOf(recordingsQuery(scope, cursor));
  const off =
    found.status === "ok" && "replayEnabled" in found.project && !found.project.replayEnabled;
  const query = viewQuery(state);

  return (
    <div className="mx-auto grid max-w-[1200px] gap-6">
      <div className="panel">
        <ProjectHeading project={project} title="Recordings of">
          <p className="text-muted text-sm">Newest first. Open a recording to watch the visit.</p>
        </ProjectHeading>
        <ReadSection
          read={recordings}
          ghost={<GhostSection kind="list" height={ghostSizes.recordingList} rows={7} />}
          what="recordings"
        >
          {(page) => (
            <section className="panel-section grid gap-4">
              {page.data.length > 0 ? (
                <div className="grid gap-0.5">
                  <div
                    className={`${columns} border-line border-b pb-1.5 font-medium text-[0.6875rem] text-muted`}
                    aria-hidden="true"
                  >
                    <span>Recorded</span>
                    <span>Visitor</span>
                    <span className="text-right">Length</span>
                  </div>
                  <ul className="grid gap-0.5">
                    {page.data.map((row) => (
                      <Row
                        key={row.session}
                        row={row}
                        href={`${base}/sessions/${encodeURIComponent(row.session)}${query}`}
                      />
                    ))}
                  </ul>
                </div>
              ) : off ? (
                <EmptyState
                  title="Session replay is off"
                  description="Turn it on in the project settings to record visits."
                  illustration={<SearchIllustration />}
                >
                  <Link
                    href={`/admin/projects/${encodeURIComponent(project)}`}
                    className="ghost-button"
                  >
                    Open settings
                  </Link>
                </EmptyState>
              ) : (
                <EmptyState
                  title="No recordings yet"
                  description="A visit appears here after the visitor allows recording. Browsers that send Global Privacy Control or Do Not Track, such as Brave, are not recorded."
                  illustration={<SearchIllustration />}
                />
              )}
              {page.nextCursor ? (
                <div className="flex justify-end">
                  <NextPage path={`${base}/recordings`} query={query} cursor={page.nextCursor} />
                </div>
              ) : null}
            </section>
          )}
        </ReadSection>
      </div>
    </div>
  );
}
