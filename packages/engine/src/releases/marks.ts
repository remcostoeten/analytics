import { err, ok } from "@spoar/shared/result";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import { engineError } from "../errors";
import type { EngineReply } from "../errors";
import type { AnnotationRecord, AnnotationStore } from "../ports/annotations";
import { releaseTitle } from "./title";

export type ReleaseMark = {
  release: string;
  date: Date;
  url: Nullable<string>;
  note: Nullable<string>;
};

/**
 * @name markRelease
 * @description Marks one release of a project with an automatic `release` annotation titled
 * `Release <name>`. When a release annotation with that title already exists, manual or
 * automatic, it answers that one with `created: false` and adds nothing.
 *
 * @example
 * await markRelease(store, "docs", { release: "v1.2.0", date: new Date(), url: null, note: null });
 */
export async function markRelease(
  store: AnnotationStore,
  project: ProjectID,
  mark: ReleaseMark,
): EngineReply<{ annotation: AnnotationRecord; created: boolean }> {
  const title = releaseTitle(mark.release);
  const existing = await store.findRelease(project, title);
  if (!existing.ok) return existing;
  if (existing.value) return ok({ annotation: existing.value, created: false });
  const created = await store.createAuto(project, {
    title,
    date: mark.date,
    endDate: null,
    kind: "release",
    note: mark.note,
    url: mark.url,
  });
  if (!created.ok) return created;
  if (created.value) return ok({ annotation: created.value, created: true });
  const raced = await store.findRelease(project, title);
  if (!raced.ok) return raced;
  if (!raced.value) {
    return err(
      engineError("UNAVAILABLE", `The release annotation ${title} vanished after a conflict`),
    );
  }
  return ok({ annotation: raced.value, created: false });
}

/**
 * @name markNewReleases
 * @description Gives every release seen on production human events in `[from, to)` that has no
 * release annotation yet an automatic one, dated at its first sighting. A manual annotation with
 * the same title suppresses it, and overlapping runs are safe because the insert skips titles the
 * unique index already holds. Answers how many annotations it added.
 *
 * @example
 * await markNewReleases(store, from, now); // 2
 */
export async function markNewReleases(
  store: AnnotationStore,
  from: Date,
  to: Date,
): EngineReply<number> {
  const sightings = await store.releaseSightings(from, to);
  if (!sightings.ok) return sightings;
  let added = 0;
  for (const sighting of sightings.value) {
    const created = await store.createAuto(sighting.projectId, {
      title: releaseTitle(sighting.release),
      date: sighting.firstSeen,
      endDate: null,
      kind: "release",
      note: null,
      url: null,
    });
    if (!created.ok) return created;
    if (created.value) added += 1;
  }
  return ok(added);
}
