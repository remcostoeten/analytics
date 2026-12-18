import type { TargetSpec } from "../ports/alerts";

/**
 * @name sameSpec
 * @description Whether two alert targets have the same channel, state, events and settings, so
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
    JSON.stringify(a.settings) === JSON.stringify(b.settings)
  );
}
