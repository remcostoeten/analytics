import { ok } from "@spoar/shared/result";
import type { Day, ProjectID, VisitorID } from "@spoar/shared/semantic";

import { shiftDay } from "../anomalies/days";
import type {
  AnomalyDimension,
  AnomalyRecord,
  AnomalySource,
  AnomalyStore,
  ValueCounts,
} from "../ports/anomalies";

export type AnomalyEvent = {
  project: ProjectID;
  day: Day;
  visitor: VisitorID;
  type: "pageview" | "event";
  bot: boolean;
  values: { [Name in AnomalyDimension]?: string };
};

const valueLimit = 50;

function counts(events: AnomalyEvent[]) {
  return {
    visitors: new Set(events.map((event) => event.visitor)).size,
    pageviews: events.filter((event) => event.type === "pageview").length,
  };
}

function grouped(events: AnomalyEvent[], key: (event: AnomalyEvent) => string | undefined) {
  const groups = new Map<string, AnomalyEvent[]>();
  for (const event of events) {
    const value = key(event);
    if (value !== undefined) groups.set(value, [...(groups.get(value) ?? []), event]);
  }
  return groups;
}

function picked(rows: ValueCounts[]) {
  const peaks = new Map<string, { visitors: number; pageviews: number }>();
  for (const row of rows) {
    const peak = peaks.get(row.value) ?? { visitors: 0, pageviews: 0 };
    peaks.set(row.value, {
      visitors: Math.max(peak.visitors, row.visitors),
      pageviews: Math.max(peak.pageviews, row.pageviews),
    });
  }
  return new Set(
    [...peaks]
      .sort(
        ([leftValue, left], [rightValue, right]) =>
          right.visitors - left.visitors ||
          right.pageviews - left.pageviews ||
          (leftValue < rightValue ? -1 : 1),
      )
      .slice(0, valueLimit)
      .map(([value]) => value),
  );
}

/**
 * @name memoryAnomalies
 * @description An `AnomalySource` over a fixed list of production events, each on a UTC day with
 * its dimension values, counted the way the Drizzle adapter counts them: visitors as distinct
 * visitors, pageviews as pageview events, human traffic as the events not scored as bots, and the
 * bot share as the share of all visitors that are not human. `activeProjects` lists the projects
 * with any event between two UTC days, both included.
 *
 * @example
 * const source = memoryAnomalies([{ project: "demo", day: "2026-12-05", visitor: "v1", type: "pageview", bot: false, values: { country: "NL" } }]);
 */
export function memoryAnomalies(events: AnomalyEvent[]): AnomalySource {
  return {
    activeProjects: async (from, to) =>
      ok(
        [
          ...new Set(
            events
              .filter((event) => event.day >= from && event.day <= to)
              .map((event) => event.project),
          ),
        ].sort(),
      ),
    dailySeries: async (project, from, to) => {
      const byDay = grouped(
        events.filter((event) => event.project === project),
        (event) => event.day,
      );
      const series = [];
      for (let day = from; day <= to; day = shiftDay(day, 1)) {
        const all = byDay.get(day) ?? [];
        const human = counts(all.filter((event) => !event.bot));
        const total = counts(all).visitors;
        series.push({
          day,
          ...human,
          botShare: total === 0 ? 0 : (total - human.visitors) / total,
        });
      }
      return ok(series);
    },
    breakdown: async (project, dimension, days) => {
      const wanted = new Set(days);
      const human = events.filter(
        (event) => event.project === project && wanted.has(event.day) && !event.bot,
      );
      const groups = grouped(human, (event) => {
        const value = event.values[dimension];
        return value === undefined ? undefined : `${event.day}|${value}`;
      });
      const rows = [...groups].map(([key, group]) => ({
        day: key.slice(0, 10),
        value: key.slice(11),
        ...counts(group),
      }));
      const kept = picked(rows);
      return ok(rows.filter((row) => kept.has(row.value)));
    },
  };
}

/**
 * @name memoryAnomalyStore
 * @description An `AnomalyStore` in memory with the rules of the Drizzle store: `save` updates the
 * row for the same project, day and metric and keeps its status, with `created` false for it, `list` answers newest day first,
 * and ids read `anm_` plus a random UUID.
 *
 * @example
 * const store = memoryAnomalyStore(() => new Date());
 * await store.save("demo", anomalies);
 */
export function memoryAnomalyStore(now: () => Date): AnomalyStore {
  const rows: AnomalyRecord[] = [];

  function byDayDesc(left: AnomalyRecord, right: AnomalyRecord) {
    if (left.day !== right.day) return left.day < right.day ? 1 : -1;
    return left.metric.localeCompare(right.metric) || left.id.localeCompare(right.id);
  }

  return {
    save: async (project, anomalies) =>
      ok(
        anomalies.map((anomaly) => {
          const index = rows.findIndex(
            (row) =>
              row.projectId === project && row.day === anomaly.day && row.metric === anomaly.metric,
          );
          const current = rows[index];
          const saved: AnomalyRecord = current
            ? { ...current, ...anomaly }
            : {
                ...anomaly,
                id: `anm_${crypto.randomUUID()}`,
                projectId: project,
                status: "open",
                dismissedAt: null,
                createdAt: now(),
              };
          if (current) rows[index] = saved;
          else rows.push(saved);
          return { ...saved, created: !current };
        }),
      ),
    list: async (project, window) => {
      const matching = rows
        .filter(
          (row) =>
            row.projectId === project &&
            row.day >= window.from &&
            row.day <= window.to &&
            (window.status === "all" || row.status === window.status),
        )
        .sort(byDayDesc);
      return ok({
        rows: matching.slice(window.offset, window.offset + window.limit),
        total: matching.length,
      });
    },
    setStatus: async (project, id, status) => {
      const index = rows.findIndex((row) => row.projectId === project && row.id === id);
      const current = rows[index];
      if (!current) return ok(null);
      const changed: AnomalyRecord = {
        ...current,
        status,
        dismissedAt: status === "dismissed" ? (current.dismissedAt ?? now()) : null,
      };
      rows[index] = changed;
      return ok(changed);
    },
  };
}
