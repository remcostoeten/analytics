/**
 * @name round
 * @description Rounds a number to a fixed count of decimals.
 *
 * @example
 * round(0.12345, 3); // 0.123
 */
export function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
