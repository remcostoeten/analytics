import {
  ConnectSearchConsole,
  ProjectParams,
  RangeQuery,
  SearchConnection,
  SearchConsole,
  SearchConsoleSignIn,
  SearchIndex,
  SeoAudit,
} from "@spoar/contract";
import { engineError } from "@spoar/engine";
import type { EngineError, ProjectRecord, ReadStore } from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable, UserID } from "@spoar/shared/semantic";
import { Elysia, t } from "elysia";

import { isOwner } from "../../access/rules";
import type { AccessDeps, Caller } from "../../access/types";
import { access } from "../../plugins/access";
import { errorResponses } from "../../plugins/error-responses";
import { readGate } from "../reads/guard";
import type { ReadsOptions, Set } from "../reads/guard";
import type { GoogleConnection } from "./google-connection";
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
 * per page at `search-console/index`. `/v2/search-console` is for the owner: which Google account
 * is connected, connecting one through Google's consent page and disconnecting it. Without `seo`
 * the routes answer `UNAVAILABLE`.
 *
 * @example
 * app.use(seoModule(access, reads, { send: fetch, clock, google }, docsBase));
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

  function owned(
    caller: Caller,
  ): Result<{ google: GoogleConnection; userId: UserID }, EngineError> {
    if (caller.kind !== "user" || !isOwner(caller)) {
      return err(engineError("FORBIDDEN", "Connecting Search Console needs the owner"));
    }
    if (!seo) return err(engineError("UNAVAILABLE", "Search Console is not set"));
    return ok({ google: seo.google, userId: caller.signedIn.userId });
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
    })
    .get(
      "/search-console",
      async ({ caller, set }) => {
        set.headers["cache-control"] = "private, no-store";
        const owner = owned(caller);
        if (!owner.ok) return gate.reject(owner.error, set);
        const status = await owner.value.google.status();
        return status.ok ? { data: status.value } : gate.reject(status.error, set);
      },
      {
        access: "admin",
        response: { 200: SearchConnection, ...errorResponses },
        detail: {
          summary: "Search Console connection",
          description:
            "Owner only. Whether the API reads Search Console with a connected Google account or with credentials from its environment, and whether an account can be connected. One connection serves every project.",
          tags,
        },
      },
    )
    .post(
      "/search-console/connect",
      async ({ body, caller, set }) => {
        set.headers["cache-control"] = "private, no-store";
        const owner = owned(caller);
        if (!owner.ok) return gate.reject(owner.error, set);
        const url = await owner.value.google.start(owner.value.userId, body.returnTo);
        return url.ok ? { data: { url: url.value } } : gate.reject(url.error, set);
      },
      {
        access: "admin",
        body: ConnectSearchConsole,
        response: { 200: SearchConsoleSignIn, ...errorResponses },
        detail: {
          summary: "Connect a Google account",
          description:
            "Owner only, signed in. Answers the address of Google's consent page for read-only access to Search Console. Google sends the browser back to the API, which stores the encrypted refresh token and redirects to `returnTo`. A new account replaces the one before.",
          tags,
        },
      },
    )
    .get(
      "/search-console/callback",
      async ({ caller, request, set }) => {
        set.headers["cache-control"] = "private, no-store";
        set.headers["referrer-policy"] = "no-referrer";
        if (!seo) {
          return gate.reject(engineError("UNAVAILABLE", "Search Console is not set"), set);
        }
        const userId = caller.kind === "user" && isOwner(caller) ? caller.signedIn.userId : null;
        const done = await seo.google.finish(userId, new URL(request.url).searchParams);
        if (!done.ok) return gate.reject(done.error, set);
        set.status = 302;
        set.headers.location = done.value;
      },
      { access: "public", detail: { hide: true } },
    )
    .delete(
      "/search-console",
      async ({ caller, set, status }) => {
        const owner = owned(caller);
        if (!owner.ok) return gate.reject(owner.error, set);
        const removed = await owner.value.google.disconnect();
        return removed.ok ? status(204, undefined) : gate.reject(removed.error, set);
      },
      {
        access: "admin",
        response: { 204: t.Void(), ...errorResponses },
        detail: {
          summary: "Disconnect the Google account",
          description:
            "Owner only. Deletes the stored token and revokes it at Google. Credentials from the API's environment stay in use.",
          tags,
        },
      },
    );
}
