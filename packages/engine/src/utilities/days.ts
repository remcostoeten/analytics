import type { Day } from "@spoar/shared/semantic";

export const dayMs = 86_400_000;

/**
 * @name dayOf
 * @description The UTC date of an instant.
 *
 * @example
 * dayOf(new Date("2026-12-01T16:40:00Z")); // "2026-12-01"
 */
export function dayOf(at: Date): Day {
  return at.toISOString().slice(0, 10);
}

/**
 * @name startOfDay
 * @description The instant the UTC day of an instant starts.
 *
 * @example
 * startOfDay(new Date("2026-12-01T16:40:00Z")); // 2026-12-01T00:00:00.000Z
 */
export function startOfDay(at: Date): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
}

/**
 * @name shiftDay
 * @description The UTC date a number of days after (or, negative, before) a UTC date.
 *
 * @example
 * shiftDay("2026-12-01", -7); // "2026-11-24"
 */
export function shiftDay(day: Day, days: number): Day {
  return dayOf(new Date(Date.parse(`${day}T00:00:00.000Z`) + days * dayMs));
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
