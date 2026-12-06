import {
  AnnotationResponse,
  MarkRelease,
  ProjectParams,
  ReleaseCompareQuery,
  ReleaseComparison,
  ReleaseList,
} from "@spoar/contract";
import type { AnnotationStore, EngineError, ProjectRecord, ReleaseStore } from "@spoar/engine";
import type { Result } from "@spoar/shared/result";
import { Elysia } from "elysia";

import type { AccessDeps, Caller } from "../../access/types";
import { access } from "../../plugins/access";
import { failure } from "../../plugins/error-handler";
import { errorResponses } from "../../plugins/error-responses";
import { readGate } from "../reads/guard";
import type { ReadsOptions, Set } from "../reads/guard";
import { releasesQuery } from "../reads/query";
import { markDeploy, readReleasesScope, releaseComparison, releaseList } from "./service";
import type { ReleasesScoped } from "./service";

const tags = ["Releases"];
const readResponses = { ...errorResponses, 429: errorResponses[400] };

type Route = { request: Request; caller: Caller; project: ProjectRecord | null; set: Set };

type Read<Value> = (
  store: ReleaseStore,
  scoped: ReleasesScoped,
  params: URLSearchParams,
) => Promise<Result<Value, EngineError>>;

function releaseReads(
  deps: AccessDeps,
  options: ReadsOptions,
  store: ReleaseStore,
  docsBase: string,
) {
  const gate = readGate(options, docsBase);

  function answer<Value>(read: Read<Value>) {
    return ({ request, caller, project, set }: Route) =>
      gate.answer(request, caller, project, set, "aggregate", async (params, id) => {
        const scoped = readReleasesScope(params, id, options.clock());
        return scoped.ok ? read(store, scoped.value, params) : scoped;
      });
  }

  return new Elysia({ name: "release-reads" })
    .use(access(deps, docsBase))
    .get("/projects/:project/releases", answer(releaseList), {
      params: ProjectParams,
      query: releasesQuery,
      access: "project",
      response: { 200: ReleaseList, ...readResponses },
      detail: {
        summary: "List releases",
        description:
          "The releases seen in the range (default `90d`), newest `firstSeen` first, from the `release` the SDK sends, over human production traffic: visitors, sessions, pageviews, events named `error`, errors per 1,000 pageviews, issues first seen in the release, and the p75 per web vital with the Real Experience Score from raw samples, so speed covers the last 30 days only. Vitals under 20 samples are null. Events without a release count in no release.",
        tags,
      },
    })
    .get("/projects/:project/releases/compare", answer(releaseComparison), {
      params: ProjectParams,
      query: ReleaseCompareQuery,
      access: "project",
      response: { 200: ReleaseComparison, ...readResponses },
      detail: {
        summary: "Compare two releases",
        description:
          "Every metric of a release row for `head` (default the newest release) against `base` (default the release first seen just before `head`) as `base`, `head`, `delta` and `deltaPercent`. A vital with under 20 samples on either side is null, and the score is built from the other vitals. An unknown release, or no release before `head`, answers 404 `NOT_FOUND`.",
        tags,
      },
    });
}

/**
 * @name releasesModule
 * @description Releases under `/v2/projects/:project/releases`. The deploy hook marks a release
 * with an automatic release annotation before its first event arrives; it takes the project's
 * secret key (`Bearer sk_...`) or a project admin, and answers 201 with the new annotation or
 * 200 with the one that already exists. With `reads.releases`, the list and compare reads at the
 * `project` level, like the aggregate reads, over human production traffic.
 *
 * @example
 * app.use(releasesModule(deps, reads, annotations, clock, docsBase));
 */
export function releasesModule(
  deps: AccessDeps,
  reads: ReadsOptions,
  annotations: AnnotationStore,
  clock: () => Date,
  docsBase: string,
) {
  return new Elysia({ name: "releases" })
    .use(access(deps, docsBase))
    .use(
      reads.releases
        ? releaseReads(deps, reads, reads.releases, docsBase)
        : new Elysia({ name: "release-reads-off" }),
    )
    .post(
      "/projects/:project/releases",
      async ({ project, body, set }) => {
        if (!project) throw new Error("The deploy level resolves a project");
        const marked = await markDeploy(annotations, project.id, body, clock());
        if (!marked.ok) {
          const failed = failure(marked.error, set.headers, docsBase);
          set.status = failed.status;
          return failed.body;
        }
        set.status = marked.value.created ? 201 : 200;
        return marked.value.response;
      },
      {
        params: ProjectParams,
        access: "deploy",
        body: MarkRelease,
        response: { 200: AnnotationResponse, 201: AnnotationResponse, ...errorResponses },
        detail: {
          summary: "Mark a release",
          description:
            "The deploy hook. Adds a `release` annotation titled `Release <release>` with `source: auto`, dated `date` or now, so the release shows on the charts before its first event arrives. When a release annotation with that title exists, manual or automatic, it answers that one with 200 and adds nothing; the first sighting in the rollup job then adds no second one. Send the project's secret key (`Authorization: Bearer sk_...`) or call it as a project admin; a public key is refused.",
          tags,
        },
      },
    );
}
