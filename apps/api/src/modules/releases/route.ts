import { AnnotationResponse, MarkRelease, ProjectParams } from "@spoar/contract";
import type { AnnotationStore } from "@spoar/engine";
import { Elysia } from "elysia";

import type { AccessDeps } from "../../access/types";
import { access } from "../../plugins/access";
import { failure } from "../../plugins/error-handler";
import { errorResponses } from "../../plugins/error-responses";
import { markDeploy } from "./service";

const tags = ["Releases"];

/**
 * @name releasesModule
 * @description Releases under `/v2/projects/:project/releases`: the deploy hook, which marks a
 * release with an automatic release annotation before its first event arrives. It takes the
 * project's secret key (`Bearer sk_...`) or a project admin, and answers 201 with the new
 * annotation or 200 with the one that already exists.
 *
 * @example
 * app.use(releasesModule(deps, store, clock, docsBase));
 */
export function releasesModule(
  deps: AccessDeps,
  store: AnnotationStore,
  clock: () => Date,
  docsBase: string,
) {
  return new Elysia({ name: "releases" }).use(access(deps, docsBase)).post(
    "/projects/:project/releases",
    async ({ project, body, set }) => {
      if (!project) throw new Error("The deploy level resolves a project");
      const marked = await markDeploy(store, project.id, body, clock());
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
