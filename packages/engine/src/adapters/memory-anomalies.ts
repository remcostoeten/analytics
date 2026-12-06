import { ok } from "@spoar/shared/result";
import type { Day, ProjectID, VisitorID } from "@spoar/shared/semantic";

import { shiftDay } from "../anomalies/days";
import type { AnomalyDimension, AnomalySource, ValueCounts } from "../ports/anomalies";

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
 * bot share as the share of all visitors that are not human.
 *
 * @example
 * const source = memoryAnomalies([{ project: "demo", day: "2026-12-05", visitor: "v1", type: "pageview", bot: false, values: { country: "NL" } }]);
 */
export function memoryAnomalies(events: AnomalyEvent[]): AnomalySource {
  return {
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
