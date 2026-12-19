"use client";

import { notify } from "@remcostoeten/notifier";
import type { Annotation, AnomalyMetric, Interval, TrafficAnomaly } from "@spoar/contract";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";

import { browserClient } from "@/shared/api/browser-client";
import { invalidateRoute } from "@/shared/query/read";

import { kindLabels, placeAnnotations } from "../annotations";
import { placeAnomalies } from "../anomalies";
import type { PlacedAnnotation } from "../annotations";
import { formatDateTime, formatMetric } from "../format";
import type { MetricFormat } from "../metrics";
import { failureMessage } from "@/shared/api/failure";

export type ChartPoint = { bucket: string; value: Nullable<number> };

export type ChartSeries = { filterValue?: string; label: string; points: ChartPoint[] };

type ChartThreshold = { value: number; label: string };

type Props = {
  series: ChartSeries[];
  format: MetricFormat;
  interval: Interval;
  label: string;
  thresholds?: ChartThreshold[];
  previous?: ChartPoint[];
  annotations?: Annotation[];
  project?: ProjectID;
  editable?: boolean;
  anomalies?: TrafficAnomaly[];
  anomalyMetric?: Nullable<AnomalyMetric>;
  activeAnomaly?: Nullable<string>;
  comparisonLabel?: string;
  onBucket?: ((bucket: string) => void) | undefined;
  onAnomaly?: (anomaly: TrafficAnomaly) => void;
};

const height = 240;
const pad = { top: 12, right: 12, bottom: 28, left: 52 };

function niceStep(peak: number, format: MetricFormat) {
  const raw = Math.max(peak / 4, format === "count" ? 1 : Number.EPSILON);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const factor = [1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= raw) ?? 10;
  const step = factor * magnitude;
  return format === "count" ? Math.max(1, Math.round(step)) : step;
}

function bucketLabel(bucket: string, interval: Interval, long: boolean) {
  const date = new Date(bucket);
  if (interval === "hour") {
    const time = date.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    return long
      ? `${date.toLocaleDateString("en-US", { day: "numeric", month: "short" })} ${time}`
      : time;
  }
  if (interval === "month")
    return date.toLocaleDateString("en-US", { month: "short", year: "numeric" });
  return date.toLocaleDateString("en-US", { day: "numeric", month: "short" });
}

function linePath(
  points: ChartPoint[],
  x: (index: number) => number,
  y: (value: number) => number,
) {
  let path = "";
  let open = false;
  points.forEach((point, index) => {
    if (point.value === null) {
      open = false;
      return;
    }
    path += `${open ? "L" : "M"}${x(index)},${y(point.value)} `;
    open = true;
  });
  return path.trim();
}

function areaPath(
  points: ChartPoint[],
  x: (index: number) => number,
  y: (value: number) => number,
  floor: number,
) {
  let path = "";
  let start: Nullable<number> = null;
  points.forEach((point, index) => {
    if (point.value === null) {
      if (start !== null) path += `L${x(index - 1)},${floor} Z `;
      start = null;
      return;
    }
    if (start === null) {
      start = index;
      path += `M${x(index)},${floor} `;
    }
    path += `L${x(index)},${y(point.value)} `;
  });
  if (start !== null && points.length > 0) path += `L${x(points.length - 1)},${floor} Z`;
  return path.trim();
}

export function SeriesChart({
  series,
  format,
  interval,
  label,
  thresholds = [],
  previous = [],
  annotations = [],
  project = "",
  editable = false,
  anomalies = [],
  anomalyMetric = null,
  activeAnomaly = null,
  comparisonLabel = "Previous period",
  onBucket,
  onAnomaly,
}: Props) {
  const queryClient = useQueryClient();
  const gradientId = useId();
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<Nullable<number>>(null);
  const [marker, setMarker] = useState<Nullable<string>>(null);
  const [removing, setRemoving] = useState(false);

  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const buckets = series[0]?.points.map((point) => point.bucket) ?? [];
  const comparing = previous.some((point) => point.value !== null && point.value > 0);
  const values = [...series, ...(comparing ? [{ label: "", points: previous }] : [])].flatMap(
    (entry) => entry.points.flatMap((point) => (point.value === null ? [] : [point.value])),
  );
  const peak = Math.max(0, ...values, ...thresholds.map((threshold) => threshold.value));
  const tickStep = niceStep(peak || 1, format);
  const top = Math.max(tickStep, Math.ceil(peak / tickStep) * tickStep);
  const plotWidth = Math.max(width - pad.left - pad.right, 0);
  const plotHeight = height - pad.top - pad.bottom;
  const step = buckets.length > 1 ? plotWidth / (buckets.length - 1) : 0;
  const ticks = Array.from(
    { length: Math.round(top / tickStep) + 1 },
    (_, index) => index * tickStep,
  );
  const labelEvery = Math.max(
    1,
    Math.ceil(buckets.length / Math.max(2, Math.floor(plotWidth / 90))),
  );

  function x(index: number) {
    return pad.left + index * step;
  }

  function y(value: number) {
    return pad.top + plotHeight - (value / top) * plotHeight;
  }

  const hovered = hover === null ? null : buckets[hover];
  const placed = placeAnnotations(annotations, buckets);
  const open = placed.find((entry) => entry.annotation.id === marker) ?? null;
  const flagged =
    anomalyMetric === null || onAnomaly === undefined
      ? []
      : placeAnomalies(anomalies, buckets, anomalyMetric);

  function markerX(entry: PlacedAnnotation) {
    return pad.left + entry.index * step;
  }

  return (
    <div ref={frame} className="relative w-full" style={{ height }}>
      {width > 0 && buckets.length > 0 ? (
        <svg
          width={width}
          height={height}
          role={onBucket ? "group" : "img"}
          aria-label={`${label} over time`}
          className="block touch-none"
          onPointerLeave={() => setHover(null)}
          onPointerMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            const index = step > 0 ? Math.round((event.clientX - box.left - pad.left) / step) : 0;
            setHover(Math.min(Math.max(index, 0), buckets.length - 1));
          }}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y(tick)}
                y2={y(tick)}
                stroke="var(--grid)"
                strokeWidth={1}
              />
              <text
                x={pad.left - 8}
                y={y(tick)}
                dy="0.32em"
                textAnchor="end"
                className="fill-muted font-mono text-[10px]"
              >
                {formatMetric(tick, format, true)}
              </text>
            </g>
          ))}
          {thresholds.map((threshold) => (
            <g key={threshold.label}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y(threshold.value)}
                y2={y(threshold.value)}
                stroke="var(--warn)"
                strokeDasharray="4 4"
                strokeWidth={1}
              />
              <text
                x={width - pad.right}
                y={y(threshold.value) - 4}
                textAnchor="end"
                className="fill-warn font-mono text-[10px]"
              >
                {threshold.label}
              </text>
            </g>
          ))}
          {buckets.map((bucket, index) =>
            index % labelEvery === 0 ? (
              <text
                key={bucket}
                x={x(index)}
                y={height - 8}
                textAnchor="middle"
                className="fill-muted font-mono text-[10px]"
              >
                {bucketLabel(bucket, interval, false)}
              </text>
            ) : null,
          )}
          <defs>
            {series.map((_, order) => (
              <linearGradient key={order} id={`${gradientId}-${order}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor={`var(--series-${order + 1})`} stopOpacity={0.22} />
                <stop offset="1" stopColor={`var(--series-${order + 1})`} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>
          {comparing ? (
            <path
              d={linePath(previous, x, y)}
              fill="none"
              stroke="var(--muted)"
              strokeWidth={1.5}
              strokeDasharray="4 4"
              strokeLinejoin="round"
              className="chart-previous"
            />
          ) : null}
          {series.map((entry, order) => (
            <g key={entry.label}>
              <path
                d={areaPath(entry.points, x, y, pad.top + plotHeight)}
                fill={`url(#${gradientId}-${order})`}
                stroke="none"
                className="chart-area"
              />
              <path
                d={linePath(entry.points, x, y)}
                fill="none"
                stroke={`var(--series-${order + 1})`}
                strokeWidth={2}
                strokeLinejoin="round"
                pathLength={1}
                className="chart-line"
              />
            </g>
          ))}
          {onBucket ? (
            <rect
              x={pad.left}
              y={pad.top}
              width={plotWidth}
              height={plotHeight}
              fill="transparent"
              role="button"
              tabIndex={0}
              className="cursor-pointer outline-none focus:fill-current/5"
              aria-label={`View visitors at ${bucketLabel(hovered ?? buckets[0] ?? "", interval, true)}. Use left and right arrows to choose a time.`}
              onFocus={() => setHover((current) => current ?? 0)}
              onBlur={() => setHover(null)}
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                  event.preventDefault();
                  setHover(
                    Math.max(
                      0,
                      Math.min(
                        buckets.length - 1,
                        (hover ?? 0) + (event.key === "ArrowRight" ? 1 : -1),
                      ),
                    ),
                  );
                } else if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  const bucket = buckets[hover ?? 0];
                  if (bucket) onBucket(bucket);
                }
              }}
              onClick={(event) => {
                const left = event.currentTarget.getBoundingClientRect().left;
                const index = step ? Math.round((event.clientX - left) / step) : 0;
                const bucket = buckets[Math.max(0, Math.min(buckets.length - 1, index))];
                if (bucket) onBucket(bucket);
              }}
            />
          ) : null}
          {placed.map((entry) => {
            const left = markerX(entry);
            const right = entry.endIndex === null ? left : pad.left + entry.endIndex * step;
            const selected = entry.annotation.id === marker;
            return (
              <g
                key={entry.annotation.id}
                className="chart-marker"
                tabIndex={0}
                role="button"
                aria-label={`Annotation: ${entry.annotation.title}`}
                onClick={(event) => {
                  event.stopPropagation();
                  setMarker(selected ? null : entry.annotation.id);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setMarker(selected ? null : entry.annotation.id);
                  }
                }}
              >
                <title>{entry.annotation.title}</title>
                {right > left ? (
                  <rect
                    x={left}
                    y={pad.top}
                    width={right - left}
                    height={plotHeight}
                    fill="var(--link)"
                    opacity={0.12}
                  />
                ) : null}
                <line
                  x1={left}
                  x2={left}
                  y1={pad.top}
                  y2={pad.top + plotHeight}
                  stroke="var(--link)"
                  strokeWidth={selected ? 2 : 1}
                />
                <rect x={left - 8} y={pad.top - 8} width={16} height={16} fill="transparent" />
                <path d={`M${left - 5},${pad.top - 9} h10 v7 l-5,4 l-5,-4 Z`} fill="var(--link)" />
              </g>
            );
          })}
          {flagged.map(({ anomaly, index }) => {
            const cx = x(index);
            const value = series[0]?.points[Math.round(index)]?.value ?? 0;
            const cy = y(value);
            const up = anomaly.direction === "up";
            const color = up ? "var(--ok)" : "var(--err)";
            const tip = up
              ? `M${cx - 5},${cy - 9} L${cx},${cy - 17} L${cx + 5},${cy - 9} Z`
              : `M${cx - 5},${cy + 9} L${cx},${cy + 17} L${cx + 5},${cy + 9} Z`;
            const selected = anomaly.id === activeAnomaly;
            return (
              <g
                key={anomaly.id}
                className="group cursor-pointer outline-none"
                style={{ color }}
                tabIndex={0}
                role="button"
                aria-label={`Unusual ${anomaly.metric} on ${anomaly.day}`}
                aria-pressed={selected}
                data-anomaly={anomaly.id}
                onClick={(event) => {
                  event.stopPropagation();
                  onAnomaly?.(anomaly);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onAnomaly?.(anomaly);
                  }
                }}
              >
                <title>{`Unusual ${anomaly.metric} on ${anomaly.day}`}</title>
                <rect x={cx - 9} y={cy - 19} width={18} height={38} fill="transparent" />
                <circle
                  cx={cx}
                  cy={cy}
                  r={selected ? 6 : 5}
                  fill={selected ? color : "var(--surface)"}
                  stroke={color}
                  strokeWidth={2}
                  className="group-hover:fill-current group-focus-visible:fill-current"
                />
                <path
                  d={tip}
                  fill={color}
                  className="opacity-70 group-hover:opacity-100 group-focus-visible:opacity-100"
                />
              </g>
            );
          })}
          {hover !== null ? (
            <g pointerEvents="none">
              <line
                x1={x(hover)}
                x2={x(hover)}
                y1={pad.top}
                y2={pad.top + plotHeight}
                stroke="var(--muted)"
                strokeDasharray="3 3"
              />
              {series.map((entry, order) => {
                const point = entry.points[hover];
                return point && point.value !== null ? (
                  <circle
                    key={entry.label}
                    cx={x(hover)}
                    cy={y(point.value)}
                    r={4}
                    fill={`var(--series-${order + 1})`}
                    stroke="var(--surface)"
                    strokeWidth={2}
                  />
                ) : null;
              })}
            </g>
          ) : null}
        </svg>
      ) : null}
      {hover !== null && hovered ? (
        <div
          className="chart-tooltip"
          style={{
            left: Math.min(x(hover) + 12, Math.max(width - 200, 0)),
            top: pad.top,
          }}
        >
          <p className="mb-1 font-mono text-[11px] text-muted">
            {bucketLabel(hovered, interval, true)}
          </p>
          {series.map((entry, order) => {
            const value = entry.points[hover]?.value ?? null;
            return (
              <p key={entry.label} className="flex items-center gap-2 text-xs">
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ background: `var(--series-${order + 1})` }}
                />
                <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                <span className="font-medium tabular-nums">
                  {value === null ? "–" : formatMetric(value, format)}
                </span>
              </p>
            );
          })}
          {comparing ? (
            <p className="flex items-center gap-2 text-xs text-muted">
              <span className="h-0 w-2 shrink-0 border-t border-dashed border-muted" />
              <span className="min-w-0 flex-1 truncate">{comparisonLabel}</span>
              <span className="tabular-nums">
                {formatMetric(previous[hover]?.value ?? 0, format)}
              </span>
            </p>
          ) : null}
        </div>
      ) : null}
      {open ? (
        <div
          className="popover absolute z-20 grid w-64 gap-2 p-3 text-xs"
          style={{
            left: Math.min(markerX(open) + 10, Math.max(width - 260, 0)),
            top: pad.top + 12,
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <span className="grid gap-0.5">
              <span className="text-sm font-medium">{open.annotation.title}</span>
              <span className="text-muted">
                {kindLabels[open.annotation.kind]} · {formatDateTime(open.annotation.date)}
                {open.annotation.endDate ? ` to ${formatDateTime(open.annotation.endDate)}` : ""}
              </span>
            </span>
            <button
              type="button"
              className="chip-remove"
              aria-label="Close"
              onClick={() => setMarker(null)}
            >
              ×
            </button>
          </div>
          {open.annotation.note ? <p className="text-muted">{open.annotation.note}</p> : null}
          {open.annotation.url ? (
            <a
              href={open.annotation.url}
              className="text-link underline"
              target="_blank"
              rel="noreferrer"
            >
              Open link
            </a>
          ) : null}
          {editable && project ? (
            <div className="flex justify-end">
              <button
                type="button"
                className="ghost-button text-err"
                disabled={removing}
                onClick={async () => {
                  setRemoving(true);
                  const result = await browserClient().annotations.remove(
                    project,
                    open.annotation.id,
                  );
                  setRemoving(false);
                  if (!result.ok) {
                    notify.error(failureMessage(result.error, "remove the annotation"));
                    return;
                  }
                  setMarker(null);
                  notify.success("Annotation removed");
                  await invalidateRoute(queryClient, "annotations");
                }}
              >
                {removing ? "Removing…" : "Remove"}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
