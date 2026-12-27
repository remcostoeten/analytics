import type { QuietHours } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import type { TargetSpec } from "../ports/alerts";

/**
 * @name sameSpec
 * @description Whether two alert targets have the same channel, state, events, settings and quiet
 * hours, so
 * saving one over the other changes nothing.
 *
 * @example
 * sameSpec(saved, incoming);
 */
export function sameSpec(a: TargetSpec, b: TargetSpec) {
  return (
    a.channel === b.channel &&
    a.enabled === b.enabled &&
    JSON.stringify([...a.on].sort()) === JSON.stringify([...b.on].sort()) &&
    JSON.stringify(a.settings) === JSON.stringify(b.settings) &&
    a.quiet?.from === b.quiet?.from &&
    a.quiet?.to === b.quiet?.to
  );
}

/**
 * @name isQuiet
 * @description Whether `time`, in UTC, falls inside the quiet hours; a window whose `to` is
 * before its `from` runs past midnight.
 *
 * @example
 * isQuiet({ from: "22:00", to: "07:00" }, new Date("2026-12-27T23:00:00Z")); // true
 */
export function isQuiet(quiet: Nullable<QuietHours> | undefined, time: Date) {
  if (!quiet) return false;
  const clock = time.toISOString().slice(11, 16);
  const after = clock >= quiet.from;
  const before = clock < quiet.to;
  return quiet.from <= quiet.to ? after && before : after || before;
}
