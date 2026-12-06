import type { Nullable } from "@spoar/shared/semantic";

import type { AnomalyDimension } from "../ports/anomalies";

export type ValueShift = { value: string; before: number; after: number };

export type DimensionShifts = { dimension: AnomalyDimension; values: ValueShift[] };

export type Contributor = ValueShift & { share: number };

export type Explanation = {
  dimension: Nullable<AnomalyDimension>;
  broad: boolean;
  contributors: Contributor[];
};

const topCount = 3;
const explainedShare = 0.5;

function topContributors(shifts: DimensionShifts, totalDelta: number): Contributor[] {
  return shifts.values
    .map((shift) => ({ ...shift, share: (shift.after - shift.before) / totalDelta }))
    .filter((contributor) => contributor.share > 0)
    .sort((left, right) => right.share - left.share || left.value.localeCompare(right.value))
    .slice(0, topCount);
}

function explained(contributors: Contributor[]) {
  return contributors.reduce((sum, contributor) => sum + contributor.share, 0);
}

/**
 * @name explainAnomaly
 * @description Explains a change of `totalDelta` (decision 47): per dimension, each value's
 * contribution is its change from the baseline median divided by the total change, and only values
 * that moved in the anomaly's direction rank. The dimension whose top 3 values explain the largest
 * share wins and its top 3 are the contributors; when they explain less than 50 % the anomaly is
 * `broad`.
 *
 * @example
 * explainAnomaly([{ dimension: "referrer_domain", values: [{ value: "news.ycombinator.com", before: 2, after: 400 }] }], 410);
 */
export function explainAnomaly(breakdowns: DimensionShifts[], totalDelta: number): Explanation {
  if (totalDelta === 0) return { dimension: null, broad: true, contributors: [] };
  const ranked = breakdowns
    .map((shifts) => ({
      dimension: shifts.dimension,
      contributors: topContributors(shifts, totalDelta),
    }))
    .sort((left, right) => explained(right.contributors) - explained(left.contributors));
  const [best] = ranked;
  if (!best) return { dimension: null, broad: true, contributors: [] };
  return {
    dimension: best.dimension,
    broad: explained(best.contributors) < explainedShare,
    contributors: best.contributors,
  };
}
