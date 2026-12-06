import type { AnnotationResponse, MarkRelease } from "@spoar/contract";
import { markRelease } from "@spoar/engine";
import type { AnnotationStore, EngineError } from "@spoar/engine";
import { ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { ProjectID } from "@spoar/shared/semantic";

import { annotationShape } from "../annotations/service";

/**
 * @name markDeploy
 * @description The deploy hook: marks `release` with an automatic release annotation dated `date`
 * (now by default). `created` is false when a release annotation with that title already exists,
 * and the existing one is answered unchanged.
 *
 * @example
 * await markDeploy(store, "docs", { release: "v1.2.0" }, new Date());
 */
export async function markDeploy(
  store: AnnotationStore,
  project: ProjectID,
  body: MarkRelease,
  now: Date,
): Promise<Result<{ response: AnnotationResponse; created: boolean }, EngineError>> {
  const marked = await markRelease(store, project, {
    release: body.release.trim(),
    date: body.date === undefined ? now : new Date(body.date),
    url: body.url ?? null,
    note: body.note ?? null,
  });
  if (!marked.ok) return marked;
  return ok({
    response: { data: annotationShape(marked.value.annotation) },
    created: marked.value.created,
  });
}
