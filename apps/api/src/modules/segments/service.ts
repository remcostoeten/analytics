import type { CreateSegment, Segment, SegmentFilters, UpdateSegment } from "@spoar/contract";
import { engineError, findDimension, invalid } from "@spoar/engine";
import type { EngineError, EngineReply, SegmentRecord, SegmentStore } from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { ProjectID } from "@spoar/shared/semantic";

const maxSegments = 50;

function segmentShape(record: SegmentRecord): Segment {
  return {
    id: record.id,
    name: record.name,
    filters: record.filters,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function checkDimensions(filters: SegmentFilters): Result<null, EngineError> {
  const unknown = Object.keys(filters).find((name) => !findDimension(name));
  return unknown === undefined
    ? ok(null)
    : invalid(`Unknown filter dimension ${unknown}`, `/filters/${unknown}`);
}

function taken(name: string) {
  return err(engineError("CONFLICT", `A segment named ${name} already exists in this project`));
}

function missing(id: string) {
  return err(engineError("NOT_FOUND", `No segment ${id} in this project`));
}

/**
 * @name expandSegment
 * @description Turns `segment=<name>` in a read's query into the segment's `filter[...]`
 * parameters; a filter given in the query wins over the segment's. An unknown name is
 * `NOT_FOUND`. Without `segment`, the parameters are answered as they came.
 *
 * @example
 * await expandSegment(store, "skriuw", new URLSearchParams("segment=dutch&period=7d"));
 */
export async function expandSegment(
  store: SegmentStore,
  project: ProjectID,
  params: URLSearchParams,
): EngineReply<URLSearchParams> {
  const name = params.get("segment");
  if (name === null) return ok(params);
  const found = await store.byName(project, name);
  if (!found.ok) return found;
  if (!found.value) return err(engineError("NOT_FOUND", `No segment ${name} in this project`));
  const expanded = new URLSearchParams(params);
  expanded.delete("segment");
  for (const [dimension, value] of Object.entries(found.value.filters)) {
    const key = `filter[${dimension}]`;
    if (!expanded.has(key)) expanded.set(key, value);
  }
  return ok(expanded);
}

/**
 * @name listSegments
 * @description A project's saved filter sets by name, in one page.
 *
 * @example
 * await listSegments(store, "skriuw");
 */
export async function listSegments(
  store: SegmentStore,
  project: ProjectID,
): EngineReply<Segment[]> {
  const listed = await store.list(project);
  return listed.ok ? ok(listed.value.map(segmentShape)) : listed;
}

/**
 * @name createSegment
 * @description Saves a filter set. An unknown dimension is `VALIDATION_FAILED` and a name in use
 * `CONFLICT`; a project holds at most 50.
 *
 * @example
 * await createSegment(store, "skriuw", { name: "dutch", filters: { country: "NL" } });
 */
export async function createSegment(
  store: SegmentStore,
  project: ProjectID,
  body: CreateSegment,
): EngineReply<Segment> {
  const known = checkDimensions(body.filters);
  if (!known.ok) return known;
  const listed = await store.list(project);
  if (!listed.ok) return listed;
  if (listed.value.length >= maxSegments) {
    return invalid(`A project holds at most ${maxSegments} segments`);
  }
  const created = await store.create(project, body);
  if (!created.ok) return created;
  return created.value ? ok(segmentShape(created.value)) : taken(body.name);
}

/**
 * @name updateSegment
 * @description Changes the fields sent. `NOT_FOUND` for an unknown id and `CONFLICT` for a name
 * another segment holds.
 *
 * @example
 * await updateSegment(store, "skriuw", "seg_...", { filters: { country: "BE" } });
 */
export async function updateSegment(
  store: SegmentStore,
  project: ProjectID,
  id: string,
  body: UpdateSegment,
): EngineReply<Segment> {
  const known = checkDimensions(body.filters ?? {});
  if (!known.ok) return known;
  if (body.name !== undefined) {
    const holder = await store.byName(project, body.name);
    if (!holder.ok) return holder;
    if (holder.value && holder.value.id !== id) return taken(body.name);
  }
  const updated = await store.update(project, id, body);
  if (!updated.ok) return updated;
  return updated.value ? ok(segmentShape(updated.value)) : missing(id);
}

/**
 * @name deleteSegment
 * @description Removes one segment; `NOT_FOUND` when the project has none with this id.
 *
 * @example
 * await deleteSegment(store, "skriuw", "seg_...");
 */
export async function deleteSegment(
  store: SegmentStore,
  project: ProjectID,
  id: string,
): EngineReply<null> {
  const removed = await store.remove(project, id);
  if (!removed.ok) return removed;
  return removed.value ? ok(null) : missing(id);
}
