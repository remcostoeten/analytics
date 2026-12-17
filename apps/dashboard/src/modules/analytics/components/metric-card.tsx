"use client";

import type { StatsResponse, TimeseriesPoint } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import { Link } from "@/shared/ui/link";

import type { MetricView } from "../metrics";
import { AnimatedNumber } from "./animated-number";
import { ChangeBadge } from "./change-badge";
import { Sparkline } from "./sparkline";

type Props = {
  view: MetricView;
  stats: Nullable<StatsResponse["data"]>;
  points: TimeseriesPoint[];
  href: string;
  selected: boolean;
  scroll?: boolean;
};

export function MetricCard({ view, stats, points, href, selected, scroll }: Props) {
  const stat = stats?.[view.stat];
  return (
    <Link
      href={href}
      scroll={scroll}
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
      <Sparkline points={points} />
    </Link>
  );
}
