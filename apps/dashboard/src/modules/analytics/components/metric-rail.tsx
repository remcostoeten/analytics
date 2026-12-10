"use client";

import type { ProjectScope } from "@spoar/client";
import { ghostSizes } from "@/modules/shell/components/ghost-sizes";
import { GhostTile } from "@/modules/shell/components/ghost";
import { Link } from "@/shared/ui/link";

import { ReadFailure, RefreshNote } from "@/modules/session/components/read-failure";
import { readyValue, useReadOf, useReads } from "@/shared/query/read";
import type { Prefetchable } from "@/shared/query/read";

import { metricPath, metricViews } from "../metrics";
import { statsQuery, timeseriesQuery } from "../queries";
import type { MetricView } from "../metrics";
import { viewQuery } from "../view-state";
import type { ViewState } from "../view-state";
import { AnimatedNumber } from "./animated-number";
import { ChangeBadge } from "./change-badge";
import { Sparkline } from "./sparkline";

type Props = {
  scope: ProjectScope;
  state: ViewState;
  base: string;
  current: MetricView;
};

// A period ends at the start of the current UTC hour, so the answer only changes on the hour.
const railIntervalMs = 5 * 60_000;

const polling = { refetchInterval: railIntervalMs, staleTime: railIntervalMs };

/**
 * @name railReads
 * @description The metric rail's reads on a scope: the stats and one sparkline series per metric,
 * for warming the cache before a navigation.
 *
 * @example
 * prefetchReads(queryClient, railReads(scope));
 */
export function railReads(scope: ProjectScope): Prefetchable[] {
  return [statsQuery(scope), ...metricViews.map((view) => timeseriesQuery(scope, view.series))];
}

function RailSkeleton() {
  return (
    <div className="rail" aria-hidden="true">
      {metricViews.map((view) => (
        <GhostTile key={view.slug} height={ghostSizes.railTile} />
      ))}
    </div>
  );
}

export function MetricRail({ scope, state, base, current }: Props) {
  const stats = useReadOf(statsQuery(scope), polling);
  const sparklines = useReads(
    metricViews.map((view) => timeseriesQuery(scope, view.series)),
    polling,
  );
  if (stats.status === "loading") return <RailSkeleton />;
  const data = readyValue(stats)?.data ?? null;

  return (
    <div className="grid min-w-0 gap-2">
      <nav aria-label="Metrics" className="rail">
        {metricViews.map((view, index) => {
          const stat = data?.[view.stat];
          const sparkline = readyValue(sparklines[index]);
          const selected = view.slug === current.slug;
          return (
            <Link
              key={view.slug}
              href={`${metricPath(base, view)}${viewQuery(state)}`}
              aria-current={selected ? "page" : undefined}
              className="metric-card"
            >
              <span className="metric-head">
                <span className="metric-label text-sm">{view.label}</span>
                <ChangeBadge change={stat?.change ?? null} lowerIsBetter={view.lowerIsBetter} />
              </span>
              {stat ? (
                <AnimatedNumber value={stat.value} format={view.format} className="metric-value" />
              ) : (
                <span className="metric-value">–</span>
              )}
              <Sparkline points={sparkline?.data ?? []} />
            </Link>
          );
        })}
      </nav>
      {stats.status === "failed" ? (
        <ReadFailure read={stats} what="the totals" layout="inline" className="px-1" />
      ) : (
        <RefreshNote reads={[stats]} />
      )}
    </div>
  );
}
