"use client";

import type { SessionEvents } from "@spoar/contract";
import { ghostSizes } from "@/modules/shell/components/ghost-sizes";
import { GhostSection } from "@/modules/shell/components/ghost";
import { Link } from "@/shared/ui/link";
import { notify } from "@remcostoeten/notifier";
import { useQueryClient } from "@tanstack/react-query";
import { notFound } from "next/navigation";
import { useRef } from "react";

import { ReadSection } from "@/modules/session/components/read-section";
import { FactsSkeleton } from "@/modules/shell/components/skeletons";
import { useSession } from "@/modules/session/use-session";
import { failureMessage } from "@/shared/api/failure";
import { invalidateRoute, readyValue, useRead, useReadOf } from "@/shared/query/read";

import { formatDateTime, formatDuration } from "../format";
import { collectTrail, trailMaxPages, trailPageSize } from "../trail";
import { useProject } from "../use-projects";
import { useProjectView } from "../use-view";
import { viewQuery } from "../view-state";
import { replayQuery } from "../replay";
import { ReplayPlayer } from "./replay-player";
import type { PlayerHandle } from "./replay-player";
import { SessionTrail, VisitStory } from "./session-trail";

type Props = { session: SessionEvents["session"]; base: string; query: string };

function SessionFacts({ session, base, query }: Props) {
  return (
    <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
      <div className="grid gap-0.5">
        <dt className="text-xs text-muted">Visitor</dt>
        <dd className="text-sm">
          <Link
            href={`${base}/visitors/${encodeURIComponent(session.visitor)}${query}`}
            className="font-mono hover:underline"
          >
            {session.visitor.slice(0, 8)}
          </Link>
        </dd>
      </div>
      <div className="grid gap-0.5">
        <dt className="text-xs text-muted">Started</dt>
        <dd className="text-sm tabular-nums">{formatDateTime(session.startedAt)} UTC</dd>
      </div>
      <div className="grid gap-0.5">
        <dt className="text-xs text-muted">Duration</dt>
        <dd className="text-sm tabular-nums">{formatDuration(session.durationMs)}</dd>
      </div>
      <div className="grid gap-0.5">
        <dt className="text-xs text-muted">Bot score</dt>
        <dd className="text-sm">
          <span
            className={`rating ${session.bot.score >= 50 ? "rating-poor" : session.bot.score >= 25 ? "rating-needs-improvement" : "rating-good"}`}
          >
            {session.bot.score}
            {session.bot.reasons.length > 0 ? ` · ${session.bot.reasons.join(", ")}` : ""}
          </span>
        </dd>
      </div>
    </dl>
  );
}

export function SessionView() {
  const { project, params, state, base, scope } = useProjectView();
  const session = decodeURIComponent(params.session ?? "");
  const found = useProject(project);
  const trail = useRead(
    [...scope.key("sessionEvents", session, { limit: trailPageSize }), "trail"],
    () =>
      collectTrail(
        (cursor) => scope.sessionEvents(session, { limit: trailPageSize, cursor }),
        trailMaxPages,
      ),
  );
  const player = useRef<PlayerHandle>(null);
  const queryClient = useQueryClient();
  const { isAdmin } = useSession();
  const recording = readyValue(useReadOf(replayQuery(scope, session)));
  if (found.status === "missing") notFound();
  const read = trail;
  if (read.status === "failed" && read.error.code === "NOT_FOUND") notFound();
  const query = viewQuery(state);

  async function removeRecording() {
    const removed = await scope.deleteReplay(session);
    if (!removed.ok) {
      notify.error(failureMessage(removed.error, "delete the recording"));
      return;
    }
    notify.success("Deleted the recording");
    await invalidateRoute(queryClient, "replay");
    await invalidateRoute(queryClient, "replays");
  }

  return (
    <div className="mx-auto grid max-w-[1200px] gap-6">
      <div className="panel">
        <header className="panel-section grid gap-4">
          <Link href={`${base}/visitors${query}`} className="text-xs text-link underline">
            Back to visitors
          </Link>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="font-serif text-2xl tracking-tight">
              Session <span className="font-mono">{session.slice(0, 8)}</span>
            </h1>
            {found.status === "ok" ? (
              <span className="font-mono text-xs text-muted">{found.project.domain}</span>
            ) : null}
          </div>
          {read.status === "loading" ? (
            <FactsSkeleton facts={4} />
          ) : read.status === "ready" ? (
            <SessionFacts session={read.value.session} base={base} query={query} />
          ) : null}
        </header>
        <ReadSection
          read={read}
          ghost={<GhostSection kind="list" height={ghostSizes.sessionTrail} rows={7} />}
          what="this session"
        >
          {(events) => (
            <>
              <VisitStory
                events={events}
                domain={found.status === "ok" ? found.project.domain : null}
              />
              {recording ? (
                <ReplayPlayer
                  key={session}
                  ref={player}
                  scope={scope}
                  replay={recording}
                  canDelete={isAdmin}
                  onDelete={removeRecording}
                />
              ) : null}
              <SessionTrail
                events={events}
                onSeek={recording ? (ts) => player.current?.seek(ts) : null}
              />
            </>
          )}
        </ReadSection>
      </div>
    </div>
  );
}
