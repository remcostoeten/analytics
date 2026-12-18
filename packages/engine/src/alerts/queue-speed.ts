import { isOneOf, VitalMetric } from "@spoar/contract";
import type { SpeedAlert } from "@spoar/contract";
import { ok } from "@spoar/shared/result";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";
import type { AlertStore, QueuedEvent } from "../ports/alerts";
import type { SpeedScope, SpeedStore } from "../ports/speed";
import { rawVitalsFrom } from "../speed/retention";
import { scoreRating, statsScore } from "../speed/score";
import type { VitalScores } from "../speed/score";
import { dayMs, dayOf, startOfDay } from "../utilities/days";
import { enqueue, subscribedEvents } from "./queue";
import type { QueueOptions, QueueRun } from "./queue";

export type SpeedDrop = { points: number; below: number; baselineDays: number };

const minSamples = 20;
const percentile = 75;

/**
 * @name defaultSpeedDrop
 * @description When a `speed.drop` fires: yesterday's Real Experience Score is at least 10 points
 * under the 7 days before it, and under 90.
 *
 * @example
 * alerts({ channels, speedDrop: { ...defaultSpeedDrop, points: 15 } });
 */
export const defaultSpeedDrop: SpeedDrop = { points: 10, below: 90, baselineDays: 7 };

function scopeOf(project: ProjectID, from: Date, to: Date, now: Date): SpeedScope {
  return {
    projectIds: [project],
    from,
    to,
    device: "all",
    environment: "production",
    route: null,
    path: null,
    country: null,
    release: null,
    rawFrom: rawVitalsFrom(now),
  };
}

const isVitalMetric = isOneOf(VitalMetric);

function worstMetric(before: VitalScores, after: VitalScores): Nullable<VitalMetric> {
  let worst: Nullable<VitalMetric> = null;
  let largest = 0;
  for (const metric of Object.keys(after).filter(isVitalMetric)) {
    const score = after[metric];
    const previous = before[metric];
    if (typeof score !== "number" || typeof previous !== "number") continue;
    if (previous - score > largest) {
      largest = previous - score;
      worst = metric;
    }
  }
  return worst;
}

async function projectDrop(
  speed: SpeedStore,
  project: ProjectID,
  options: QueueOptions<{ drop: SpeedDrop }>,
): EngineReply<QueuedEvent[]> {
  const { now, drop } = options;
  const to = startOfDay(now);
  const from = new Date(to.getTime() - dayMs);
  const baselineFrom = new Date(from.getTime() - drop.baselineDays * dayMs);
  const [current, baseline] = await Promise.all([
    speed.summary(scopeOf(project, from, to, now), percentile),
    speed.summary(scopeOf(project, baselineFrom, from, now), percentile),
  ]);
  if (!current.ok) return current;
  if (!baseline.ok) return baseline;
  const after = statsScore(current.value, minSamples);
  const before = statsScore(baseline.value, minSamples);
  if (after.score === null || before.score === null) return ok([]);
  if (after.score >= drop.below || before.score - after.score < drop.points) return ok([]);
  const event: SpeedAlert = {
    name: "speed.drop",
    project,
    speed: {
      score: after.score,
      previous: before.score,
      rating: scoreRating(after.score),
      worst: worstMetric(before.scores, after.scores),
      samples: Math.max(0, ...current.value.map((stat) => stat.samples)),
      from: from.toISOString(),
      to: to.toISOString(),
      url: options.links.speed(project),
    },
  };
  return ok([{ event, subject: `${project}@${dayOf(from)}` }]);
}

/**
 * @name queueSpeedAlerts
 * @description For each project with an enabled target subscribed to `speed.drop`, compares
 * yesterday's Real Experience Score (UTC, production, all devices, p75, metrics with at least 20
 * samples) with the days before it, and queues a `speed.drop` when it fell by the configured
 * points to under the configured score. The subject is the project and the day, so each drop
 * alerts once however often the job runs.
 *
 * @example
 * await queueSpeedAlerts(speed, alerts, { links, channels: ["mail"], now, drop: defaultSpeedDrop });
 */
export async function queueSpeedAlerts(
  speed: SpeedStore,
  alerts: AlertStore,
  options: QueueOptions<{ drop: SpeedDrop }>,
): EngineReply<QueueRun> {
  const events = await subscribedEvents(alerts, "speed.drop", options.channels, (project) =>
    projectDrop(speed, project, options),
  );
  if (!events.ok) return events;
  return enqueue(alerts, events.value, options);
}
