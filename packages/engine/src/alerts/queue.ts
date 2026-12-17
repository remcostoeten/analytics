import type { AlertEventName, ChannelName } from "@spoar/contract";
import { ok } from "@spoar/shared/result";
import type { ProjectID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";
import type { AlertStore, QueuedEvent } from "../ports/alerts";
import type { AlertLinks } from "./links";

export type QueueOptions<Extra = Record<never, never>> = {
  links: AlertLinks;
  channels: ChannelName[];
  now: Date;
} & Extra;

export type QueueRun = { queued: number; events: number };

/**
 * @name enqueue
 * @description Queues the events for every enabled target subscribed to them on the enabled
 * channels, and counts the deliveries queued and the events they came from.
 *
 * @example
 * await enqueue(alerts, events, { links, channels: ["mail"], now });
 */
export async function enqueue(
  alerts: AlertStore,
  events: QueuedEvent[],
  options: QueueOptions,
): EngineReply<QueueRun> {
  if (events.length === 0) return ok({ queued: 0, events: 0 });
  const queued = await alerts.queue(events, options.channels, options.now);
  if (!queued.ok) return queued;
  return ok({ queued: queued.value.queued, events: events.length });
}

/**
 * @name subscribedEvents
 * @description Collects the events of every project with an enabled target subscribed to the
 * event name on the enabled channels, one project after another, and stops at the first failure.
 *
 * @example
 * await subscribedEvents(alerts, "speed.drop", ["mail"], (project) => projectDrop(speed, project, options));
 */
export async function subscribedEvents(
  alerts: AlertStore,
  name: AlertEventName,
  channels: ChannelName[],
  eventsOf: (project: ProjectID) => EngineReply<QueuedEvent[]>,
): EngineReply<QueuedEvent[]> {
  const projects = await alerts.subscribed(name, channels);
  if (!projects.ok) return projects;
  const events: QueuedEvent[] = [];
  for (const project of projects.value) {
    const found = await eventsOf(project);
    if (!found.ok) return found;
    events.push(...found.value);
  }
  return ok(events);
}
