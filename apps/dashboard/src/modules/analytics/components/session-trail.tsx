import type { SessionEvents } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import { ActivityIllustration, EmptyState } from "@/shared/ui/empty-state";

import { formatDuration, formatTime } from "../format";
import { describeEvent, visitStory } from "../story";
import { countSteps, trailSteps } from "../trail";
import type { TrailStep } from "../trail";
import { useProjectView } from "../use-view";
import { CreateActionLink } from "./create-action-link";

type Seek = (ts: string) => void;

type Props = { events: SessionEvents; domain: Nullable<string> };

function EventStep({ step }: { step: TrailStep }) {
  const { title, detail } = describeEvent(step.name, step.props);
  const { base } = useProjectView();
  return (
    <>
      <span className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className={`min-w-0 break-words ${step.name === "error" ? "text-err" : ""}`}>
          {title}
        </span>
        <span className="font-mono text-xs text-muted">{step.path}</span>
      </span>
      {detail ? <span className="break-words font-mono text-xs text-muted">{detail}</span> : null}
      <CreateActionLink
        base={base}
        source={{ name: step.name, path: step.path, props: step.props }}
        className="justify-self-start text-xs"
      />
    </>
  );
}

export function VisitStory({ events, domain }: Props) {
  const story = visitStory(events.data, { domain, complete: events.nextCursor === null });
  if (story.length === 0) return null;
  return (
    <section className="panel-section grid gap-2">
      <h2 className="text-base font-semibold">What happened</h2>
      <p className="max-w-prose break-words text-sm leading-relaxed">{story.join(" ")}</p>
    </section>
  );
}

function StepTime({ step, onSeek }: { step: TrailStep; onSeek: Nullable<Seek> }) {
  const time = (
    <>
      {formatTime(step.ts)}
      <span className="block text-[10px]">+{formatDuration(step.offsetMs)}</span>
    </>
  );
  if (!onSeek)
    return (
      <span className="timeline-time font-mono text-xs text-muted" title={step.ts}>
        {time}
      </span>
    );
  return (
    <button
      type="button"
      className="timeline-time timeline-seek font-mono text-xs text-muted"
      title="Show this moment in the recording"
      onClick={() => onSeek(step.ts)}
    >
      {time}
    </button>
  );
}

export function SessionTrail({
  events,
  onSeek,
}: Pick<Props, "events"> & { onSeek: Nullable<Seek> }) {
  const steps = trailSteps(events.data);
  const counts = countSteps(steps);
  return (
    <section className="panel-section grid gap-4">
      <header className="grid gap-1">
        <h2 className="text-base font-semibold">Trail</h2>
        <p className="text-sm text-muted">
          {counts.pageviews} pageviews and {counts.events} events over{" "}
          {formatDuration(events.session.durationMs)}, oldest first.
        </p>
      </header>
      {steps.length === 0 ? (
        <EmptyState
          title="No stored events"
          description="This session has no stored events."
          illustration={<ActivityIllustration />}
        />
      ) : (
        <ol className="timeline">
          {steps.map((step) => (
            <li key={step.id} className={`timeline-step timeline-${step.kind}`}>
              <StepTime step={step} onSeek={onSeek} />
              <span className="timeline-dot" aria-hidden="true" />
              <span className="grid min-w-0 gap-0.5">
                {step.kind === "event" ? (
                  <EventStep step={step} />
                ) : (
                  <>
                    <span className="font-mono text-sm">{step.path}</span>
                    <span className="text-xs text-muted">
                      {step.title ? `${step.title} · ` : ""}
                      {step.dwellMs === null
                        ? "last page"
                        : `${formatDuration(step.dwellMs)} on page`}
                    </span>
                  </>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
      {events.nextCursor ? (
        <p className="text-xs text-muted">
          Showing the first {events.data.length} events; the session has more.
        </p>
      ) : null}
    </section>
  );
}
