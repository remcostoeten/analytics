"use client";

import type { QueryResult, RetentionResponse, StickinessResponse } from "@spoar/contract";

import { SeriesChart } from "@/modules/analytics/components/series-chart";
import { formatDay } from "@/modules/admin/token-form";

import { metricOptions } from "../insight";
import type { InsightData } from "../insight";

type Props = { head: string[]; rows: (string | number | null)[][] };

const percentMetrics = new Set(["bounce_rate", "conversion_rate"]);
const durationMetrics = new Set(["session_duration", "time_on_page"]);

function labelOfMetric(name: string) {
  return metricOptions.find((metric) => metric.value === name)?.label ?? name;
}

function formatOf(metric: string) {
  if (percentMetrics.has(metric)) return "percent";
  return durationMetrics.has(metric) ? "duration" : "count";
}

function share(value: number) {
  return `${Math.round(value * 100)}%`;
}

function Table({ head, rows }: Props) {
  if (rows.length === 0) return <p className="text-sm text-muted">No data in this range.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="text-xs text-muted">
            {head.map((name) => (
              <th key={name} className="py-1 pr-3 font-normal">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="border-t border-line">
              {row.map((cell, at) => (
                <td key={at} className="py-1 pr-3 tabular-nums">
                  {cell ?? ""}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function retentionTable(response: RetentionResponse): Props {
  const longest = Math.max(0, ...response.data.map((cohort) => cohort.periods.length));
  return {
    head: ["Cohort", "Visitors", ...Array.from({ length: longest }, (_, offset) => `+${offset}`)],
    rows: response.data.map((cohort) => [
      formatDay(cohort.cohort),
      cohort.visitors,
      ...cohort.periods.map((period) => share(period.share)),
    ]),
  };
}

function stickinessTable(response: StickinessResponse): Props {
  return {
    head: ["Days active", "Visitors", "Share"],
    rows: response.data.map((row) => [row.days, row.visitors, share(row.share)]),
  };
}

function sqlTable(response: QueryResult): Props {
  return {
    head: response.columns,
    rows: response.rows
      .slice(0, 50)
      .map((row) => row.map((cell) => (cell === null ? null : String(cell)))),
  };
}

export function InsightResult({ data, chart }: { data: InsightData; chart: string | null }) {
  if (data.kind === "trend") {
    const { response } = data;
    const points = response.data.map((point) => ({ bucket: point.bucket, value: point.value }));
    if (chart === "table") {
      return (
        <Table
          head={["When", labelOfMetric(response.metric)]}
          rows={points.map((point) => [formatDay(point.bucket), point.value])}
        />
      );
    }
    return (
      <SeriesChart
        series={[{ label: labelOfMetric(response.metric), points }]}
        format={formatOf(response.metric)}
        interval={response.interval}
        label={labelOfMetric(response.metric)}
      />
    );
  }
  if (data.kind === "breakdown") {
    const rows = data.response.data.map((row) => {
      const [, value] = Object.entries(row).find(([key]) => key !== "value") ?? [];
      return [String(row.value ?? "(none)"), typeof value === "number" ? value : null];
    });
    return <Table head={["Value", "Count"]} rows={rows} />;
  }
  if (data.kind === "paths") {
    const rows = data.response.data.map((step) => [step.path, step.count, share(step.share)]);
    return <Table head={["Page", "Views", "Share"]} rows={rows} />;
  }
  if (data.kind === "retention") return <Table {...retentionTable(data.response)} />;
  if (data.kind === "stickiness") return <Table {...stickinessTable(data.response)} />;
  if (data.kind === "lifecycle") {
    const rows = data.response.data.map((period) => [
      formatDay(period.period),
      period.new,
      period.returning,
      period.resurrected,
      period.dormant,
    ]);
    return <Table head={["Period", "New", "Returning", "Back again", "Gone quiet"]} rows={rows} />;
  }
  return <Table {...sqlTable(data.response)} />;
}
