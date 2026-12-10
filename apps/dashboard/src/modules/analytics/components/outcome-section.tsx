"use client";

import type { ProjectScope } from "@spoar/client";

import { ghostSizes } from "@/modules/shell/components/ghost-sizes";
import { GhostSection } from "@/modules/shell/components/ghost";
import { ReadFailure } from "@/modules/session/components/read-failure";

import { formatMetric } from "../format";
import { sumPoints } from "../logs";
import { ChartIllustration, EmptyState } from "@/shared/ui/empty-state";
import { useOutcomes } from "./overview-sections";
import { SeriesChart } from "./series-chart";

type Props = { scope: ProjectScope };

export function OutcomeSection({ scope }: Props) {
  const outcomes = useOutcomes(scope);
  if (outcomes.status === "loading")
    return <GhostSection kind="chart" height={ghostSizes.logsChart} />;
  const read = outcomes;
  return (
    <section className="panel-section grid gap-3">
      <h2 className="text-sm font-medium">Page views by outcome over time</h2>
      {read.status === "failed" ? (
        <ReadFailure read={read} what="page views by outcome" />
      ) : read.value.series.every((entry) => sumPoints(entry.points) === 0) ? (
        <EmptyState
          title="No page views in this range"
          description="Widen the time range or remove a filter."
          illustration={<ChartIllustration />}
        />
      ) : (
        <>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Legend">
            {read.value.series.map((entry, order) => (
              <li key={entry.outcome} className="flex items-center gap-1.5">
                <span
                  className="size-2 rounded-full"
                  style={{ background: `var(--series-${order + 1})` }}
                />
                <span className="text-muted">{entry.label}</span>
                <span className="font-medium tabular-nums">
                  {formatMetric(sumPoints(entry.points), "count")}
                </span>
              </li>
            ))}
          </ul>
          <SeriesChart
            series={read.value.series.map((entry) => ({
              label: entry.label,
              points: entry.points,
            }))}
            format="count"
            interval={read.value.interval}
            label="Page views"
          />
        </>
      )}
    </section>
  );
}
