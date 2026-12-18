export const dayMs = 24 * 60 * 60 * 1000;

/**
 * @name isoDay
 * @description The UTC calendar day of a moment, written as `YYYY-MM-DD`.
 *
 * @example
 * isoDay(new Date("2026-03-02T23:30:00Z")); // "2026-03-02"
 */
export function isoDay(at: Date | number): string {
  return new Date(at).toISOString().slice(0, 10);
}
