import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";

import { engineError } from "../errors";
import type { EngineError } from "../errors";
import type { ReleaseSpan } from "../ports/releases";

function byFirstSeen(left: ReleaseSpan, right: ReleaseSpan) {
  return (
    left.firstSeen.getTime() - right.firstSeen.getTime() || left.name.localeCompare(right.name)
  );
}

function missing(message: string): Result<never, EngineError> {
  return err(engineError("NOT_FOUND", message));
}

/**
 * @name releasePair
 * @description Picks the two releases a comparison covers from the releases seen in the range.
 * Without `head` it takes the newest `firstSeen`; without `base`, the release first seen just
 * before `head`. An unknown name, an empty range or a `head` with nothing before it is
 * `NOT_FOUND`.
 *
 * @example
 * releasePair(sightings, null, "v1.2.0"); // ok({ base: "v1.1.0", head: "v1.2.0" })
 */
export function releasePair(
  sightings: ReleaseSpan[],
  base: Nullable<string>,
  head: Nullable<string>,
): Result<{ base: string; head: string }, EngineError> {
  const ordered = [...sightings].sort(byFirstSeen);
  const headIndex =
    head === null ? ordered.length - 1 : ordered.findIndex((sighting) => sighting.name === head);
  const headSighting = ordered[headIndex];
  if (!headSighting) {
    return missing(head === null ? "No release seen in the range" : `Unknown release ${head}`);
  }
  if (base !== null) {
    if (!ordered.some((sighting) => sighting.name === base)) {
      return missing(`Unknown release ${base}`);
    }
    return ok({ base, head: headSighting.name });
  }
  const before = ordered[headIndex - 1];
  if (!before) return missing(`No release seen before ${headSighting.name}`);
  return ok({ base: before.name, head: headSighting.name });
}
