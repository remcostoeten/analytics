import type { AnomalyAlert, ChannelName } from "@spoar/contract";
import { ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";

import type { EngineError } from "../errors";
import type { AlertStore, QueuedEvent } from "../ports/alerts";
import type { SavedAnomaly } from "../ports/anomalies";
import type { AlertLinks } from "./links";

function anomalyEvent(anomaly: SavedAnomaly, links: AlertLinks): QueuedEvent {
  const event: AnomalyAlert = {
    name: "traffic.anomaly",
    project: anomaly.projectId,
    anomaly: {
      id: anomaly.id,
      day: anomaly.day,
      metric: anomaly.metric,
      direction: anomaly.direction,
      observed: anomaly.observed,
      expected: anomaly.expected,
      explanation: anomaly.explanation,
      botShareBefore: anomaly.botShareBefore,
      botShareAfter: anomaly.botShareAfter,
      url: links.anomalies(anomaly.projectId, anomaly.day),
    },
  };
  return { event, subject: anomaly.id };
}

/**
 * @name queueAnomalyAlerts
 * @description Queues a `traffic.anomaly` for each anomaly the rollup job just created that is
 * still open, to every enabled target of its project subscribed to the event. A row a rerun only
 * updated queues nothing, and the subject is the anomaly id, so an anomaly alerts once.
 *
 * @example
 * await queueAnomalyAlerts(saved, alerts, { links, channels: ["mail"], now });
 */
export async function queueAnomalyAlerts(
  saved: SavedAnomaly[],
  alerts: AlertStore,
  options: { links: AlertLinks; channels: ChannelName[]; now: Date },
): Promise<Result<{ queued: number; events: number }, EngineError>> {
  const events = saved
    .filter((anomaly) => anomaly.created && anomaly.status === "open")
    .map((anomaly) => anomalyEvent(anomaly, options.links));
  if (events.length === 0) return ok({ queued: 0, events: 0 });
  const queued = await alerts.queue(events, options.channels, options.now);
  if (!queued.ok) return queued;
  return ok({ queued: queued.value.queued, events: events.length });
}
