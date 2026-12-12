import { ProjectParams, RangeQuery, SearchConsole, SearchIndex, SeoAudit } from "@spoar/contract";
import { engineError } from "@spoar/engine";
import type { EngineError, ProjectRecord, ReadStore } from "@spoar/engine";
import { err } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";
import { Elysia } from "elysia";

import type { AccessDeps, Caller } from "../../access/types";
import { access } from "../../plugins/access";
import { errorResponses } from "../../plugins/error-responses";
import { readGate } from "../reads/guard";
import type { ReadsOptions, Set } from "../reads/guard";
import { readAudit, readSearchConsole, readSearchIndex } from "./service";
import type { SeoDeps } from "./service";

const tags = ["SEO"];
const responses = { ...errorResponses, 429: errorResponses[400] };

type Route = { request: Request; caller: Caller; project: Nullable<ProjectRecord>; set: Set };

type Read<Value> = (
  deps: SeoDeps,
  store: ReadStore,
  project: ProjectRecord,
  params: URLSearchParams,
) => Promise<Result<Value, EngineError>>;

/**
 * @name seoModule
 * @description The SEO reads of decision 52 under `/v2/projects/:project`, for project admins: the
 * live site check at `seo`, the Search Console numbers at `search-console` and the index status
 * per page at `search-console/index`. Without `seo` the routes answer `UNAVAILABLE`.
 *
 * @example
 * app.use(seoModule(access, reads, { send: fetch, clock, google: null }, docsBase));
 */
export function seoModule(
  deps: AccessDeps,
  options: ReadsOptions,
  seo: Nullable<SeoDeps>,
  docsBase: string,
) {
  const gate = readGate(options, docsBase);

  function answer<Value>(read: Read<Value>) {
    return ({ request, caller, project, set }: Route) =>
      gate.answer(request, caller, project, set, "private", async (params) => {
        if (!seo || !project) return err(engineError("UNAVAILABLE", "The site check is not set"));
        return read(seo, options.store, project, params);
      });
  }

  return new Elysia({ name: "seo" })
    .use(access(deps, docsBase))
    .get("/projects/:project/seo", answer(readAudit), {
      params: ProjectParams,
      access: "admin",
      response: { 200: SeoAudit, ...responses },
      detail: {
        summary: "Site check",
        description:
          "Requests the project's home page, `robots.txt`, sitemap and up to 20 pages, and checks them against search and web best practices. The most visited pages of the last 30 days come first, then pages from the sitemap. It runs on every call, takes a few seconds and stores nothing.",
        tags,
      },
    })
    .get(
      "/projects/:project/search-console",
      answer((found, _, project, params) => readSearchConsole(found, project, params)),
      {
        params: ProjectParams,
        query: RangeQuery,
        access: "admin",
        response: { 200: SearchConsole, ...responses },
        detail: {
          summary: "Search Console numbers",
          description:
            "Clicks, impressions, click-through rate and position from Google Search Console, in total, per day and per query, page, country and device, with the submitted sitemaps. The period ends three days ago, because Google publishes its numbers late. `state` says whether the API has Google credentials and a property for the project's domain.",
          tags,
        },
      },
    )
    .get("/projects/:project/search-console/index", answer(readSearchIndex), {
      params: ProjectParams,
      access: "admin",
      response: { 200: SearchIndex, ...responses },
      detail: {
        summary: "Index status per page",
        description:
          "Google's URL inspection of the home page and the most visited pages, up to 10: whether each is indexed, when it was last crawled and which canonical Google chose.",
        tags,
      },
    });
}
