import type { Day } from "@spoar/shared/semantic";

const dayMs = 86_400_000;

/**
 * @name shiftDay
 * @description The UTC date a number of days after (or, negative, before) a UTC date.
 *
 * @example
 * shiftDay("2026-12-01", -7); // "2026-11-24"
 */
export function shiftDay(day: Day, days: number): Day {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + days * dayMs).toISOString().slice(0, 10);
}

/**
 * @name dayStart
 * @description The instant a UTC date starts.
 *
 * @example
 * dayStart("2026-12-01"); // 2026-12-01T00:00:00.000Z
 */
export function dayStart(day: Day): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

/**
 * @name median
 * @description The median of a list of numbers, zero for an empty list.
 *
 * @example
 * median([3, 1, 2]); // 2
 */
export function median(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return 0;
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}
