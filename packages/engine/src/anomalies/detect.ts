import type { AnomalyDirection, TrafficAnomaly } from "@spoar/contract";
import type { Day, Nullable } from "@spoar/shared/semantic";

import { shiftDay } from "../utilities/days";
import { median } from "../utilities/median";

export type { AnomalyDirection };

export type Detection = Pick<
  TrafficAnomaly,
  "observed" | "expected" | "low" | "high" | "score" | "direction"
>;

export type DetectOptions = { minChange: number };

export type DailyValues = ReadonlyMap<Day, number>;

const bandWidth = 3;
const madScale = 1.4826;
const madFallback = 0.1;
const minimumScale = 1;
const warmUpDays = 14;
const baselineOffsets = [1, 2, 3, 4, 5, 6, 7, 7, 14, 21, 28];

function firstDay(series: DailyValues): Nullable<Day> {
  const days = [...series].filter(([, value]) => value > 0).map(([day]) => day);
  return days.length === 0 ? null : (days.sort()[0] ?? null);
}

/**
 * @name baselineDays
 * @description The days a UTC date is compared with: the same weekday in the previous 4 weeks and
 * the previous 7 days, so the day a week back counts twice, up to 11 values. Days before the first
 * day with data are left out. Empty while the series is in its 14 day warm-up.
 *
 * @example
 * baselineDays(series, "2026-12-05"); // ["2026-12-04", ..., "2026-11-07"]
 */
export function baselineDays(series: DailyValues, day: Day): Day[] {
  const first = firstDay(series);
  if (!first || shiftDay(first, warmUpDays) > day) return [];
  return baselineOffsets.map((offset) => shiftDay(day, -offset)).filter((past) => past >= first);
}

/**
 * @name detectAnomaly
 * @description Compares one day's value with its baseline (decision 47): the expected value is the
 * baseline median and the band is the median plus or minus 3 × 1.4826 × MAD; when the MAD is zero,
 * 10 % of the median, and at least 1, stands in for 1.4826 × MAD. Fires when the day is outside the
 * band and the absolute change is at least `minChange`. Missing days count as zero, and nothing
 * fires less than 14 days after the first day with data. `score` is the signed change in units of
 * 1.4826 × MAD or its stand-in.
 *
 * @example
 * detectAnomaly(new Map([["2026-12-01", 120]]), "2026-12-05", { minChange: 30 }); // null
 */
export function detectAnomaly(
  series: DailyValues,
  day: Day,
  options: DetectOptions,
): Nullable<Detection> {
  const days = baselineDays(series, day);
  if (days.length === 0) return null;
  const values = days.map((past) => series.get(past) ?? 0);
  const expected = median(values);
  const mad = median(values.map((value) => Math.abs(value - expected)));
  const scale = mad === 0 ? Math.max(expected * madFallback, minimumScale) : madScale * mad;
  const low = expected - bandWidth * scale;
  const high = expected + bandWidth * scale;
  const observed = series.get(day) ?? 0;
  const change = observed - expected;
  if (observed >= low && observed <= high) return null;
  if (Math.abs(change) < options.minChange) return null;
  return {
    observed,
    expected,
    low,
    high,
    score: change / scale,
    direction: change > 0 ? "up" : "down",
  };
}
