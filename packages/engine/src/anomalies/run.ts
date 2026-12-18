import { AnomalyDimension, anomalyMetrics, valuesOf } from "@spoar/contract";
import type { AnomalyMetric, TrafficAnomaly } from "@spoar/contract";
import { ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Day, ProjectID } from "@spoar/shared/semantic";

import type { EngineError } from "../errors";
import type { AnomalySource, DayTotals, ValueCounts } from "../ports/anomalies";
import { shiftDay } from "../utilities/days";
import { median } from "../utilities/median";
import { baselineDays, detectAnomaly } from "./detect";
import { explainAnomaly } from "./explain";
import type { Detection } from "./detect";
import type { DimensionShifts, Explanation } from "./explain";

export type Anomaly = Omit<
  TrafficAnomaly,
  "id" | "project" | "status" | "dismissedAt" | "createdAt"
>;

export type AnomalyOptions = { minChange: { [Metric in AnomalyMetric]: number } };

export { anomalyMetrics };

export const anomalyDimensions = valuesOf(AnomalyDimension);

export const defaultAnomalyOptions: AnomalyOptions = {
  minChange: { visitors: 30, pageviews: 100 },
};

const historyDays = 28;

type Fired = { metric: AnomalyMetric; detection: Detection; baseline: Day[] };

function shiftsFor(
  rows: { value: string; day: Day; count: number }[],
  dimension: AnomalyDimension,
  day: Day,
  baseline: Day[],
): DimensionShifts {
  const byValue = new Map<string, Map<Day, number>>();
  for (const row of rows) {
    const days = byValue.get(row.value) ?? new Map<Day, number>();
    days.set(row.day, row.count);
    byValue.set(row.value, days);
  }
  return {
    dimension,
    values: [...byValue].map(([value, days]) => ({
      value,
      before: median(baseline.map((past) => days.get(past) ?? 0)),
      after: days.get(day) ?? 0,
    })),
  };
}

type Breakdown = { dimension: AnomalyDimension; rows: ValueCounts[] };

async function breakdowns(
  source: AnomalySource,
  project: ProjectID,
  days: Day[],
): Promise<Result<Breakdown[], EngineError>> {
  const found: Breakdown[] = [];
  for (const dimension of anomalyDimensions) {
    const counts = await source.breakdown(project, dimension, days);
    if (!counts.ok) return counts;
    found.push({ dimension, rows: counts.value });
  }
  return ok(found);
}

function explain(found: Breakdown[], one: Fired, day: Day): Explanation {
  const shifts = found.map((breakdown) =>
    shiftsFor(
      breakdown.rows.map((row) => ({ value: row.value, day: row.day, count: row[one.metric] })),
      breakdown.dimension,
      day,
      one.baseline,
    ),
  );
  return explainAnomaly(shifts, one.detection.observed - one.detection.expected);
}

function botShares(totals: DayTotals[], day: Day, baseline: Day[]) {
  const shares = new Map(totals.map((point) => [point.day, point.botShare]));
  return {
    botShareBefore: median(baseline.map((past) => shares.get(past) ?? 0)),
    botShareAfter: shares.get(day) ?? 0,
  };
}

/**
 * @name findAnomalies
 * @description Checks a project's human, production visitors and pageviews on one UTC day against
 * the 28 days before it (decision 47) and returns an explained `Anomaly` for each metric that
 * fired: the dimension values behind the change, and the bot share as the baseline median against
 * the day. The breakdowns only run when a metric fired, one per dimension for both metrics.
 *
 * @example
 * const found = await findAnomalies(source, "remcostoeten.nl", "2026-12-05");
 * if (found.ok) found.value; // [{ metric: "visitors", direction: "up", explanation: { ... } }]
 */
export async function findAnomalies(
  source: AnomalySource,
  project: ProjectID,
  day: Day,
  options: AnomalyOptions = defaultAnomalyOptions,
): Promise<Result<Anomaly[], EngineError>> {
  const totals = await source.dailySeries(project, shiftDay(day, -historyDays), day);
  if (!totals.ok) return totals;
  const fired = anomalyMetrics.flatMap((metric): Fired[] => {
    const series = new Map(totals.value.map((point) => [point.day, point[metric]]));
    const detection = detectAnomaly(series, day, { minChange: options.minChange[metric] });
    return detection ? [{ metric, detection, baseline: baselineDays(series, day) }] : [];
  });
  if (fired.length === 0) return ok([]);
  const days = [...new Set([...fired.flatMap((one) => one.baseline), day])];
  const found = await breakdowns(source, project, days);
  if (!found.ok) return found;
  return ok(
    fired.map((one) => ({
      ...one.detection,
      day,
      metric: one.metric,
      explanation: explain(found.value, one, day),
      ...botShares(totals.value, day, one.baseline),
    })),
  );
}
