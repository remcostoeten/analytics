"use client";

import type { ProjectScope } from "@spoar/client";
import type { IssueEvent } from "@spoar/contract";
import type { IssueID } from "@spoar/shared/semantic";

import { ReadSection } from "@/modules/session/components/read-section";
import { ghostSizes } from "@/modules/shell/components/ghost-sizes";
import { GhostSection } from "@/modules/shell/components/ghost";
import { readyValue, useRead } from "@/shared/query/read";
import { Link } from "@/shared/ui/link";
import { ActivityIllustration, EmptyState } from "@/shared/ui/empty-state";

import { formatDateTime, formatDevice, formatTime } from "../format";
import { frameLocation } from "../issues";
import { useProjectView } from "../use-view";

type Props = { scope: ProjectScope; issue: IssueID };

const eventLimit = 20;

function Stack({ event }: { event: IssueEvent }) {
  if (event.error.stack.length === 0) {
    return <p className="text-xs text-muted">No stack frames were sent.</p>;
  }
  return (
    <ol className="grid gap-0.5 font-mono text-[11px]">
      {event.error.stack.map((frame, index) => (
        <li
          key={`${index} ${frame.file} ${frame.line} ${frame.column}`}
          className={frame.inApp ? "text-fg" : "text-muted"}
        >
          <span className="text-muted">at </span>
          {frame.original?.function ?? frame.function ?? "<anonymous>"}
          <span className="text-muted">
            {" "}
            (
            {frame.original
              ? `${frame.original.file}:${frame.original.line}:${frame.original.column}`
              : frameLocation(frame)}
            )
          </span>
        </li>
      ))}
    </ol>
  );
}

function Breadcrumbs({ event }: { event: IssueEvent }) {
  if (event.breadcrumbs.length === 0) return null;
  return (
    <ol className="grid gap-0.5 text-xs">
      {event.breadcrumbs.map((crumb, index) => (
        <li key={`${index} ${crumb.ts}`} className="flex gap-2">
          <span className="font-mono text-muted">{formatTime(crumb.ts)}</span>
          <span className="w-20 shrink-0 text-muted">{crumb.kind}</span>
          <span className="min-w-0 truncate">{crumb.message}</span>
        </li>
      ))}
    </ol>
  );
}

export function IssueEvents({ scope, issue }: Props) {
  const { base } = useProjectView();
  const events = useRead(scope.key("issueEvents", issue, { limit: eventLimit }), () =>
    scope.issueEvents(issue, { limit: eventLimit }),
  );
  const sessions = (readyValue(events)?.data ?? []).flatMap((event) =>
    event.session ? [event.session] : [],
  );
  const options = { sessions, limit: eventLimit };
  // Without replay access the read fails and no links are shown.
  const replays = useRead(scope.key("replays", options), () => scope.replays(options), {
    enabled: sessions.length > 0,
  });
  const recorded = new Set(readyValue(replays)?.data.map((replay) => replay.session));
  return (
    <ReadSection
      read={events}
      ghost={<GhostSection kind="list" height={ghostSizes.issueEvents} rows={6} />}
      what="this issue's events"
    >
      {(page) => {
        const rows = page.data;
        return (
          <section className="panel-section grid gap-4">
            <header className="grid gap-1">
              <h2 className="text-base font-semibold">Latest events</h2>
              <p className="text-sm text-muted">
                The most recent stored occurrences with their stack and what happened before them.
              </p>
            </header>
            {rows.length === 0 ? (
              <EmptyState
                title="No stored events"
                description="No occurrence of this issue is stored."
                illustration={<ActivityIllustration />}
              />
            ) : (
              <ul className="grid gap-3">
                {rows.map((event) => (
                  <li key={event.id} className="card grid gap-3 p-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                      <span className="flex flex-wrap gap-x-3 gap-y-1">
                        <span className="font-medium text-fg">{formatDateTime(event.ts)} UTC</span>
                        <span className="font-mono text-muted">{event.page.path}</span>
                      </span>
                      <span className="flex flex-wrap gap-x-3 text-muted">
                        {event.release ? <span>release {event.release}</span> : null}
                        {event.environment ? <span>{event.environment}</span> : null}
                        <span>
                          {[event.device.browser, event.device.os].filter(Boolean).join(" on ") ||
                            formatDevice(event.device.type)}
                        </span>
                        <span title="Anonymous visitor id" className="font-mono">
                          {event.visitor.slice(0, 8)}
                        </span>
                      </span>
                    </div>
                    <p className="text-sm">
                      <span className="font-medium">{event.error.type}</span>
                      {event.error.message ? `: ${event.error.message}` : ""}
                    </p>
                    <Stack event={event} />
                    {event.session && recorded.has(event.session) ? (
                      <Link
                        href={`${base}/sessions/${encodeURIComponent(event.session)}`}
                        className="text-link justify-self-start text-xs underline"
                      >
                        Watch the recording
                      </Link>
                    ) : null}
                    <Breadcrumbs event={event} />
                  </li>
                ))}
              </ul>
            )}
            {page.nextCursor ? (
              <p className="text-xs text-muted">Showing the latest {rows.length} events.</p>
            ) : null}
          </section>
        );
      }}
    </ReadSection>
  );
}
