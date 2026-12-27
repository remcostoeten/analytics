import type { ActionAlert } from "@spoar/contract";
import { ok } from "@spoar/shared/result";

import type { EngineReply } from "../errors";
import type { ActionRecord, ActionStore } from "../ports/actions";
import type { AlertStore, QueuedEvent } from "../ports/alerts";
import { dayOf, startOfDay } from "../utilities/days";
import { enqueue, subscribedEvents } from "./queue";
import type { QueueOptions, QueueRun } from "./queue";

const hourMs = 3_600_000;

// The last full hour for `hourly`; for `daily` the day that hour is in, up to now.
function windowOf(mode: "daily" | "hourly", now: Date) {
  const hour = new Date(Math.floor(now.getTime() / hourMs) * hourMs);
  const from = new Date(hour.getTime() - hourMs);
  return mode === "hourly" ? { from, to: hour } : { from: startOfDay(from), to: now };
}

async function actionEvent(
  actions: ActionStore,
  action: ActionRecord,
  options: QueueOptions,
): EngineReply<QueuedEvent | null> {
  const { trigger } = action;
  if (!trigger) return ok(null);
  const { from, to } = windowOf(trigger.mode, options.now);
  const counted = await actions.countMatches(action.projectId, action.matchers, from, to);
  if (!counted.ok) return counted;
  const needed = trigger.mode === "daily" ? 0 : trigger.threshold;
  if (counted.value <= needed) return ok(null);
  const event: ActionAlert = {
    name: "action.triggered",
    project: action.projectId,
    action: {
      id: action.id,
      name: action.name,
      mode: trigger.mode,
      matches: counted.value,
      from: from.toISOString(),
      to: to.toISOString(),
      url: options.links.action(action.projectId, action.name, from, to),
    },
  };
  const period = trigger.mode === "daily" ? dayOf(from) : from.toISOString();
  return ok({ event, subject: `${action.id}@${period}` });
}

/**
 * @name queueActionAlerts
 * @description Queues an `action.triggered` for each action with a trigger in a project with a
 * subscribed target: a `daily` one on the first run that sees a match that UTC day, an `hourly`
 * one when the last full hour held more than its threshold. The subject holds the day or hour, so
 * each alerts once however often the job runs. Only events with the matchers' names in the window
 * are read.
 *
 * @example
 * await queueActionAlerts(actions, alerts, { links, channels: ["mail"], now });
 */
export async function queueActionAlerts(
  actions: ActionStore,
  alerts: AlertStore,
  options: QueueOptions,
): EngineReply<QueueRun> {
  const events = await subscribedEvents(
    alerts,
    "action.triggered",
    options.channels,
    async (project) => {
      const listed = await actions.triggered([project]);
      if (!listed.ok) return listed;
      const found: QueuedEvent[] = [];
      for (const action of listed.value) {
        const event = await actionEvent(actions, action, options);
        if (!event.ok) return event;
        if (event.value) found.push(event.value);
      }
      return ok(found);
    },
  );
  if (!events.ok) return events;
  return enqueue(alerts, events.value, options);
}
