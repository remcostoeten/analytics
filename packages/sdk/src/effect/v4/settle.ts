import type { Nullable } from "@spoar/shared/semantic";
import { Effect } from "effect-v4";

/**
 * @name settle
 * @description Runs an SDK call as an Effect 4 effect that never fails: a returned problem, a
 * rejection or a defect is logged with `Effect.logWarning` and swallowed, so analytics never
 * breaks the program.
 *
 * @example
 * settle("flush", async () => ((await client.flush()).ok ? null : "the flush failed"));
 */
export function settle(label: string, run: () => Promise<Nullable<string>>): Effect.Effect<void> {
  return Effect.tryPromise(run).pipe(
    Effect.flatMap((problem) =>
      problem === null ? Effect.void : Effect.logWarning(`[spoar] ${label}: ${problem}`),
    ),
    Effect.catchCause((cause) => Effect.logWarning(`[spoar] ${label} failed`, cause)),
  );
}
