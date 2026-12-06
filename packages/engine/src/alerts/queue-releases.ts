import type { ChannelName, ReleaseAlert } from "@spoar/contract";
import { ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import type { EngineError } from "../errors";
import type { AlertStore, QueuedEvent } from "../ports/alerts";
import type { ReleaseFacts, ReleaseStore } from "../ports/releases";
import { statsScore } from "../speed/score";
import type { AlertLinks } from "./links";

export type ReleaseRegression = {
  points: number;
  errorFactor: number;
  minErrors: number;
  newIssues: number;
  liveHours: number;
  pageviews: number;
};

type Reasons = ReleaseAlert["release"]["reasons"];

const hourMs = 3_600_000;
const dayMs = 24 * hourMs;
const minSamples = 20;
const readDays = 90;
const recentDays = 7;
const maxReleases = 100;

/**
 * @name defaultReleaseRegression
 * @description When a `release.regression` fires: once a release has been live for 24 hours or
 * has 500 pageviews, its Real Experience Score fell by at least 10 points against the release
 * before it, its error rate at least doubled with at least 10 errors, or at least 3 new issues
 * appeared.
 *
 * @example
 * alerts({ channels, releaseRegression: { ...defaultReleaseRegression, points: 15 } });
 */
export const defaultReleaseRegression: ReleaseRegression = {
  points: 10,
  errorFactor: 2,
  minErrors: 10,
  newIssues: 3,
  liveHours: 24,
  pageviews: 500,
};

function scoreOf(facts: ReleaseFacts) {
  return statsScore(facts.vitals, minSamples).score;
}

function errorRate(facts: ReleaseFacts) {
  return facts.pageviews > 0 ? Math.round((facts.errors / facts.pageviews) * 100_000) / 100 : null;
}

function hasData(facts: ReleaseFacts, now: Date, rules: ReleaseRegression) {
  return (
    now.getTime() - facts.firstSeen.getTime() >= rules.liveHours * hourMs ||
    facts.pageviews >= rules.pageviews
  );
}

function reasonsOf(base: ReleaseFacts, head: ReleaseFacts, rules: ReleaseRegression): Reasons {
  const reasons: Reasons = [];
  const before = scoreOf(base);
  const after = scoreOf(head);
  if (before !== null && after !== null && before - after >= rules.points) {
    reasons.push({ reason: "score", before, after });
  }
  const baseRate = errorRate(base);
  const headRate = errorRate(head);
  if (
    baseRate !== null &&
    headRate !== null &&
    head.errors >= rules.minErrors &&
    headRate >= baseRate * rules.errorFactor
  ) {
    reasons.push({ reason: "errors", before: baseRate, after: headRate });
  }
  if (head.newIssues >= rules.newIssues) {
    reasons.push({ reason: "issues", before: base.newIssues, after: head.newIssues });
  }
  return reasons;
}

async function projectRegressions(
  releases: ReleaseStore,
  project: ProjectID,
  options: { links: AlertLinks; now: Date; rules: ReleaseRegression },
): Promise<Result<QueuedEvent[], EngineError>> {
  const { now, rules } = options;
  const listed = await releases.list(
    { projectIds: [project], from: new Date(now.getTime() - readDays * dayMs), to: now },
    { limit: maxReleases, offset: 0 },
  );
  if (!listed.ok) return listed;
  const recentFrom = now.getTime() - recentDays * dayMs;
  const events: QueuedEvent[] = [];
  listed.value.rows.forEach((head, index) => {
    const base: Nullable<ReleaseFacts> = listed.value.rows[index + 1] ?? null;
    if (!base || head.firstSeen.getTime() < recentFrom || !hasData(head, now, rules)) return;
    const reasons = reasonsOf(base, head, rules);
    if (reasons.length === 0) return;
    const event: ReleaseAlert = {
      name: "release.regression",
      project,
      release: {
        name: head.name,
        previous: base.name,
        firstSeen: head.firstSeen.toISOString(),
        reasons,
        url: options.links.release(project, base.name, head.name),
      },
    };
    events.push({ event, subject: `${project}@${head.name}` });
  });
  return ok(events);
}

/**
 * @name queueReleaseAlerts
 * @description For each project with an enabled target subscribed to `release.regression`, takes
 * the releases first seen in the last 7 days that have enough data (live for the configured hours
 * or past the configured pageviews), compares each with the release first seen just before it,
 * and queues a `release.regression` when the score fell, the error rate grew or new issues
 * appeared past the thresholds. Releases are read over 90 days, production and human traffic
 * only. The subject is the project and the release, so each release alerts once.
 *
 * @example
 * await queueReleaseAlerts(releases, alerts, { links, channels: ["mail"], now, rules: defaultReleaseRegression });
 */
export async function queueReleaseAlerts(
  releases: ReleaseStore,
  alerts: AlertStore,
  options: { links: AlertLinks; channels: ChannelName[]; now: Date; rules: ReleaseRegression },
): Promise<Result<{ queued: number; events: number }, EngineError>> {
  const projects = await alerts.subscribed("release.regression", options.channels);
  if (!projects.ok) return projects;
  const events: QueuedEvent[] = [];
  for (const project of projects.value) {
    const found = await projectRegressions(releases, project, options);
    if (!found.ok) return found;
    events.push(...found.value);
  }
  if (events.length === 0) return ok({ queued: 0, events: 0 });
  const queued = await alerts.queue(events, options.channels, options.now);
  if (!queued.ok) return queued;
  return ok({ queued: queued.value.queued, events: events.length });
}
