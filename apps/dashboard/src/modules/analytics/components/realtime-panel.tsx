"use client";

import type { ActiveVisitor, LiveEvent, LiveEvents, LiveSession } from "@spoar/contract";
import { ok } from "@spoar/shared/result";
import type { ProjectID } from "@spoar/shared/semantic";
import { focusManager, useQueryClient } from "@tanstack/react-query";
import { Link } from "@/shared/ui/link";
import { useEffect, useState, useSyncExternalStore } from "react";

import { RealtimeBodySkeleton } from "@/modules/shell/components/skeletons";
import { browserClient } from "@/shared/api/browser-client";
import { ReadFailure, RefreshNote } from "@/modules/session/components/read-failure";
import { liveIntervalMs, livePolling, readyValue, useRead } from "@/shared/query/read";
import { ActivityIllustration, EmptyState, IconStack } from "@/shared/ui/empty-state";
import { PulseIcon, UsersIcon } from "@/shared/ui/icons";

import {
  formatDevice,
  formatDimensionValue,
  formatDuration,
  formatMetric,
  formatRelative,
  formatTime,
} from "../format";
import { feedKeep, feedLimit, mergeEvents } from "../realtime";

type Props = {
  project: ProjectID;
  base: string;
  canFollow: boolean;
};

type HrefFor = (id: string) => string;

const detailLimit = 50;

function subscribeFocus(listener: () => void) {
  return focusManager.subscribe(listener);
}

function readFocus() {
  return focusManager.isFocused();
}

type CardProps = { label: string; value: string; hint: string };

function Card({ label, value, hint }: CardProps) {
  return (
    <div className="metric-card metric-static">
      <span className="metric-label text-sm">{label}</span>
      <span className="metric-value">{value}</span>
      <span className="text-xs text-muted">{hint}</span>
    </div>
  );
}

function botTone(score: number) {
  if (score >= 50) return "rating rating-poor";
  return score >= 25 ? "rating rating-needs-improvement" : "rating rating-good";
}

type FeedProps = { events: LiveEvent[] };

function Feed({ events }: FeedProps) {
  if (events.length === 0) {
    return (
      <EmptyState
        title="No events yet"
        description="New events appear here as they arrive."
        illustration={<ActivityIllustration />}
      />
    );
  }
  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Time</th>
            <th scope="col">Event</th>
            <th scope="col">Path</th>
            <th scope="col">Country</th>
            <th scope="col">Device</th>
          </tr>
        </thead>
        <tbody>
          {events.map((event) => (
            <tr key={event.id}>
              <td className="font-mono text-xs text-muted">{formatTime(event.ts)}</td>
              <td className="font-medium">{event.name}</td>
              <td className="max-w-[32ch] truncate font-mono text-xs">{event.path ?? "–"}</td>
              <td className="text-xs">
                {event.country ? formatDimensionValue("country", event.country) : "–"}
              </td>
              <td className="text-xs text-muted">{formatDevice(event.device)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type VisitorsProps = { visitors: ActiveVisitor[]; hrefFor: HrefFor; canFollow: boolean };

function Visitors({ visitors, hrefFor, canFollow }: VisitorsProps) {
  if (visitors.length === 0) {
    return (
      <EmptyState
        title="Nobody active"
        description="No visitor sent an event in the last five minutes."
        illustration={<IconStack icon={<UsersIcon />} />}
      />
    );
  }
  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Visitor</th>
            <th scope="col">Current page</th>
            <th scope="col">Place</th>
            <th scope="col">Device</th>
            <th scope="col" className="text-right">
              Pages
            </th>
            <th scope="col" className="text-right">
              Duration
            </th>
            <th scope="col">Bot score</th>
          </tr>
        </thead>
        <tbody>
          {visitors.map((row) => (
            <tr key={row.visitor}>
              <td className="font-mono text-xs">
                {canFollow ? (
                  <Link href={hrefFor(row.visitor)} className="hover:underline">
                    {row.visitor.slice(0, 8)}
                  </Link>
                ) : (
                  row.visitor.slice(0, 8)
                )}
                {row.identified ? <span className="ml-1 text-muted">identified</span> : null}
              </td>
              <td className="max-w-[28ch] truncate font-mono text-xs">{row.path ?? "–"}</td>
              <td className="text-xs">
                {[row.city, row.country ? formatDimensionValue("country", row.country) : null]
                  .filter(Boolean)
                  .join(", ") || "–"}
              </td>
              <td className="text-xs text-muted">
                {[row.browser, row.os].filter(Boolean).join(" on ") || formatDevice(row.device)}
              </td>
              <td className="text-right tabular-nums">{row.pages}</td>
              <td className="text-right tabular-nums">{formatDuration(row.duration * 1000)}</td>
              <td>
                <span className={botTone(row.botScore)}>{row.botScore}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type SessionsProps = { sessions: LiveSession[]; hrefFor: HrefFor; canFollow: boolean };

function Sessions({ sessions, hrefFor, canFollow }: SessionsProps) {
  if (sessions.length === 0) {
    return (
      <EmptyState
        title="No active sessions"
        description="No session had an event in the last five minutes."
        illustration={<IconStack icon={<PulseIcon />} />}
      />
    );
  }
  return (
    <ul className="grid gap-2">
      {sessions.map((session) => (
        <li key={session.id} className="card grid gap-2 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex flex-wrap items-center gap-2">
              {canFollow ? (
                <Link href={hrefFor(session.id)} className="font-mono hover:underline">
                  {session.id.slice(0, 8)}
                </Link>
              ) : (
                <span className="font-mono">{session.id.slice(0, 8)}</span>
              )}
              <span
                className={`rating ${session.signal === "bot" ? "rating-poor" : session.signal === "suspect" ? "rating-needs-improvement" : "rating-good"}`}
              >
                {session.signal}
              </span>
              <span className="text-muted">
                {session.country ? formatDimensionValue("country", session.country) : "Unknown"} ·{" "}
                {formatDevice(session.device)}
              </span>
            </span>
            <span className="text-muted">
              {session.pages} pages · {formatDuration(session.durationMs)} · last seen{" "}
              {formatRelative(session.lastSeen)}
            </span>
          </div>
          <ol className="flex flex-wrap gap-x-1.5 gap-y-1 font-mono">
            {session.trail.map((path, index) => (
              <li key={`${index} ${path}`} className="flex items-center gap-1.5">
                {index > 0 ? <span className="text-muted">›</span> : null}
                <span>{path}</span>
              </li>
            ))}
          </ol>
        </li>
      ))}
    </ul>
  );
}

export function RealtimePanel({ project, base, canFollow }: Props) {
  const scope = browserClient().project(project);
  const queryClient = useQueryClient();
  const polling = { ...livePolling, refetchOnWindowFocus: true };

  function detailHref(visitor: string) {
    return `${base}/visitors/${encodeURIComponent(visitor)}`;
  }

  function sessionHref(session: string) {
    return `${base}/sessions/${encodeURIComponent(session)}`;
  }

  const eventsKey = scope.key("realtimeEvents", { limit: feedLimit });
  const summaryRead = useRead(scope.key("realtime"), () => scope.realtime(), polling);
  const eventsRead = useRead(
    eventsKey,
    async () => {
      const read = await scope.realtimeEvents({ limit: feedLimit });
      if (!read.ok) return read;
      const previous = queryClient.getQueryData<LiveEvents>(eventsKey)?.data ?? [];
      return ok({ ...read.value, data: mergeEvents(previous, read.value.data, feedKeep) });
    },
    polling,
  );
  const visitorsRead = useRead(
    scope.key("realtimeVisitors", { limit: detailLimit }),
    () => scope.realtimeVisitors({ limit: detailLimit }),
    polling,
  );
  const sessionsRead = useRead(
    scope.key("realtimeSessions", { limit: detailLimit }),
    () => scope.realtimeSessions({ limit: detailLimit }),
    polling,
  );

  const paused = !useSyncExternalStore(subscribeFocus, readFocus, () => true);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (paused) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [paused]);

  const reads = [summaryRead, eventsRead, visitorsRead, sessionsRead];
  const updatedAt = Math.max(
    ...reads.map((read) => (read.status === "ready" ? read.updatedAt : 0)),
  );
  const secondsLeft = Math.min(
    liveIntervalMs / 1000,
    Math.max(0, Math.ceil((updatedAt + liveIntervalMs - now) / 1000)),
  );
  if (reads.some((read) => read.status === "loading")) return <RealtimeBodySkeleton />;

  const summary = readyValue(summaryRead)?.data ?? null;
  const visitors = readyValue(visitorsRead)?.data ?? null;
  const sessions = readyValue(sessionsRead)?.data ?? null;
  const sessionsHint =
    sessions !== null
      ? "Sessions with an event in the last five minutes"
      : sessionsRead.status === "failed" && sessionsRead.error.code === "UNAUTHORIZED"
        ? "Needs sign-in"
        : "Couldn't load";

  return (
    <div className="mx-auto grid w-full max-w-[1200px] items-start gap-6 lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="rail">
        <Card
          label="Visitors now"
          value={summary ? formatMetric(summary.visitors, "count") : "–"}
          hint="Unique human visitors in the last five minutes"
        />
        <Card
          label="Pageviews per minute"
          value={summary ? summary.pageviewsPerMinute.toFixed(1) : "–"}
          hint="Over the last five minutes"
        />
        <Card
          label="Active sessions"
          value={sessions ? formatMetric(sessions.length, "count") : "–"}
          hint={sessionsHint}
        />
        <div className="grid gap-1 px-1">
          <p className="text-xs text-muted" aria-live="polite">
            {paused
              ? "Paused while the tab is hidden"
              : updatedAt === 0
                ? `Next try in ${secondsLeft}s`
                : `Updated ${formatRelative(new Date(updatedAt).toISOString())} · next in ${secondsLeft}s`}
          </p>
          <RefreshNote reads={reads} />
        </div>
      </aside>

      <div className="panel">
        <section className="panel-section grid gap-4">
          <header className="grid gap-1">
            <h2 className="text-base font-semibold">Live events</h2>
            <p className="text-sm text-muted">
              Every event as it arrives, newest first. The feed keeps the last {feedKeep}.
            </p>
          </header>
          {eventsRead.status === "ready" ? (
            <Feed events={eventsRead.value.data} />
          ) : eventsRead.status === "failed" ? (
            <ReadFailure read={eventsRead} what="live events" />
          ) : null}
        </section>

        <section className="panel-section grid gap-4">
          <h2 className="text-base font-semibold">Right now</h2>
          {summaryRead.status === "failed" ? (
            <ReadFailure read={summaryRead} what="who is on the site" />
          ) : (
            <div className="grid gap-6 md:grid-cols-2">
              <div className="grid content-start gap-2">
                <h3 className="text-sm font-semibold">Top pages</h3>
                {summary && summary.pages.length > 0 ? (
                  <ul className="grid gap-0.5">
                    {summary.pages.map((row) => (
                      <li key={row.value} className="top-row">
                        <span className="min-w-0 flex-1 truncate font-mono text-xs">
                          {row.value}
                        </span>
                        <span className="tabular-nums">{row.visitors}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="py-2 text-sm text-muted">No pageviews in the last five minutes</p>
                )}
              </div>
              <div className="grid content-start gap-2">
                <h3 className="text-sm font-semibold">Top countries</h3>
                {summary && summary.countries.length > 0 ? (
                  <ul className="grid gap-0.5">
                    {summary.countries.map((row) => (
                      <li key={row.value} className="top-row">
                        <span className="min-w-0 flex-1 truncate">
                          {formatDimensionValue("country", row.value)}
                        </span>
                        <span className="tabular-nums">{row.visitors}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="py-2 text-sm text-muted">No visitors in the last five minutes</p>
                )}
              </div>
            </div>
          )}
        </section>

        <section className="panel-section grid gap-4">
          <header className="grid gap-1">
            <h2 className="text-base font-semibold">Active visitors</h2>
            <p className="text-sm text-muted">Who is on the site now, newest activity first.</p>
          </header>
          {visitors ? (
            <Visitors visitors={visitors} hrefFor={detailHref} canFollow={canFollow} />
          ) : visitorsRead.status === "failed" ? (
            <ReadFailure read={visitorsRead} what="active visitors" />
          ) : null}
        </section>

        <section className="panel-section grid gap-4">
          <header className="grid gap-1">
            <h2 className="text-base font-semibold">Active sessions</h2>
            <p className="text-sm text-muted">
              The pages each live session walked through, in order.
            </p>
          </header>
          {sessions ? (
            <Sessions sessions={sessions} hrefFor={sessionHref} canFollow={canFollow} />
          ) : sessionsRead.status === "failed" ? (
            <ReadFailure read={sessionsRead} what="active sessions" />
          ) : null}
        </section>
      </div>
    </div>
  );
}
