import type { ReportAlert } from "@spoar/contract";
import { ok } from "@spoar/shared/result";
import type { ProjectID } from "@spoar/shared/semantic";

import { findDimension } from "../dimensions";
import type { EngineReply } from "../errors";
import type { AlertStore, QueuedEvent } from "../ports/alerts";
import type { ReadScope, ReadStore } from "../ports/reads";
import { dayMs, dayOf, startOfDay } from "../utilities/days";
import { enqueue, subscribedEvents } from "./queue";
import type { QueueOptions, QueueRun } from "./queue";

const topRows = 5;
const monday = 1;

type Name = ReportAlert["name"];

function scopeOf(project: ProjectID, from: Date, to: Date): ReadScope {
  return {
    projectIds: [project],
    from,
    to,
    traffic: "human",
    environment: "production",
    filters: [],
  };
}

async function top(reads: ReadStore, scope: ReadScope, dimension: string) {
  const found = findDimension(dimension);
  if (!found) return ok([]);
  const page = await reads.breakdown(scope, found, [{ kind: "built-in", name: "visitors" }], {
    limit: topRows,
    offset: 0,
  });
  if (!page.ok) return page;
  return ok(
    page.value.rows.map((row) => ({ value: row.value || "(none)", visitors: row.visitors })),
  );
}

async function reportOf(
  reads: ReadStore,
  project: ProjectID,
  name: Name,
  options: QueueOptions,
): EngineReply<QueuedEvent[]> {
  const to = startOfDay(options.now);
  const span = name === "report.daily" ? dayMs : 7 * dayMs;
  const from = new Date(to.getTime() - span);
  const scope = scopeOf(project, from, to);
  const [now, before, pages, referrers] = await Promise.all([
    reads.headline(scope),
    reads.headline(scopeOf(project, new Date(from.getTime() - span), from)),
    top(reads, scope, "page"),
    top(reads, scope, "referrer_domain"),
  ]);
  if (!now.ok) return now;
  if (!before.ok) return before;
  if (!pages.ok) return pages;
  if (!referrers.ok) return referrers;
  const event: ReportAlert = {
    name,
    project,
    report: {
      from: from.toISOString(),
      to: to.toISOString(),
      visitors: now.value.visitors,
      pageviews: now.value.pageviews,
      sessions: now.value.sessions,
      bounceRate: now.value.bounceRate,
      previousVisitors: before.value.visitors,
      previousPageviews: before.value.pageviews,
      pages: pages.value,
      referrers: referrers.value,
      url: options.links.report(project, from, to),
    },
  };
  return ok([{ event, subject: `${project}@${dayOf(from)}` }]);
}

async function queueOne(reads: ReadStore, alerts: AlertStore, name: Name, options: QueueOptions) {
  const events = await subscribedEvents(alerts, name, options.channels, (project) =>
    reportOf(reads, project, name, options),
  );
  return events.ok ? enqueue(alerts, events.value, options) : events;
}

/**
 * @name queueReports
 * @description Queues a `report.daily` over yesterday for each project with a subscribed target,
 * and on Mondays a `report.weekly` over the seven days before, each with the change against the
 * period before and the top pages and referrers. The subject is the project and first day, so a
 * report goes out once.
 *
 * @example
 * await queueReports(reads, alerts, { links, channels: ["mail"], now });
 */
export async function queueReports(
  reads: ReadStore,
  alerts: AlertStore,
  options: QueueOptions,
): EngineReply<QueueRun> {
  const daily = await queueOne(reads, alerts, "report.daily", options);
  if (!daily.ok || options.now.getUTCDay() !== monday) return daily;
  const weekly = await queueOne(reads, alerts, "report.weekly", options);
  if (!weekly.ok) return weekly;
  return ok({
    queued: daily.value.queued + weekly.value.queued,
    events: daily.value.events + weekly.value.events,
  });
}
