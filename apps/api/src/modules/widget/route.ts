import {
  ActiveVisitors,
  ActiveVisitorsQuery,
  errorCatalog,
  LiveSessions,
  Overview,
  ProjectParams,
  WidgetSession,
} from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";
import { Elysia } from "elysia";

import type { AccessDeps } from "../../access/types";
import { access } from "../../plugins/access";
import { replyWith } from "../../plugins/error-handler";
import { errorResponses, readResponses } from "../../plugins/error-responses";
import { readGate } from "../reads/guard";
import type { ReadsOptions } from "../reads/guard";
import { connectHeaders, connectPage } from "./connect-page";
import { activeVisitors, liveSessions, originOf, overviewCache, startWidget } from "./service";
import type { WidgetDeps } from "./service";

const tags = ["Dev widget"];

/**
 * @name widgetModule
 * @description The dev widget's routes: `GET /v2/widget/session`, the bootstrap called with the
 * admin session cookie from the customer site, which answers a 15-minute widget token;
 * `GET /v2/widget/connect`, the same bootstrap as a popup page on the API's own origin, which
 * posts the token back to a site on any domain; the visitors and sessions active in the last five
 * minutes at the `detail` level; and the project overview at the `project` level, composed from
 * the existing reads and cached for 10 seconds per project.
 *
 * @example
 * app.use(widgetModule(deps, reads, widget, docsBase, dashboardOrigin));
 */
export function widgetModule(
  deps: AccessDeps,
  reads: ReadsOptions,
  widget: WidgetDeps,
  docsBase: string,
  dashboardOrigin: Nullable<string>,
) {
  const gate = readGate(reads, docsBase);
  const reply = replyWith(docsBase);
  const overview = overviewCache(
    {
      reads: reads.store,
      speed: reads.speed,
      issues: reads.issues,
      logs: widget.logs,
      widget: widget.store,
    },
    reads.clock,
  );

  return new Elysia({ name: "widget" })
    .use(access(deps, docsBase))
    .get(
      "/widget/session",
      async ({ request, set }) => {
        set.headers["cache-control"] = "private, no-store";
        const started = await startWidget(
          deps,
          widget,
          request.headers.get("origin"),
          request.headers,
        );
        return reply(started, set);
      },
      {
        response: { 200: WidgetSession, ...errorResponses },
        detail: {
          summary: "Start the dev widget",
          security: [{ session: [] }],
          description:
            "Called from the customer site with `credentials: include`. The project is the one whose `allowedOrigins` lists the `Origin` header and whose `debugConsole` switch is on; the caller needs the admin session cookie and admin rights on that project. Answers a widget token (`wt_`, 15 minutes, `sql` scope, this project only) for the other widget reads and for SQL on this project while `sqlEnabled` is on, so the cookie is never sent again. Call it again to refresh. CORS allows credentials on this route for any origin a project lists.",
          tags,
        },
      },
    )
    .get(
      "/widget/connect",
      async ({ query, request }) => {
        const nonce = crypto.randomUUID();
        const origin = originOf(query.origin);
        const started = origin ? await startWidget(deps, widget, origin, request.headers) : null;
        if (origin && started?.ok) {
          const html = connectPage({ kind: "granted", origin, session: started.value }, nonce);
          return new Response(html, { status: 200, headers: connectHeaders(nonce) });
        }
        const error = started && !started.ok ? started.error : null;
        const signIn =
          error?.code === "AUTH_REQUIRED" && dashboardOrigin
            ? `${dashboardOrigin}/dashboard/sign-in`
            : null;
        const html = connectPage(
          {
            kind: "refused",
            message: error?.message ?? "The link has no valid site origin",
            signIn,
          },
          nonce,
        );
        const status = error ? errorCatalog[error.code].status : 400;
        return new Response(html, { status, headers: connectHeaders(nonce) });
      },
      { detail: { hide: true } },
    )
    .get(
      "/projects/:project/realtime/visitors",
      ({ request, caller, project, set }) =>
        gate.answer(request, caller, project, set, "live-private", (params, id) =>
          activeVisitors(widget.store, id, params, reads.clock()),
        ),
      {
        params: ProjectParams,
        query: ActiveVisitorsQuery,
        projectAccess: "detail",
        response: { 200: ActiveVisitors, ...readResponses },
        detail: {
          summary: "Active visitors",
          description:
            "One row per visitor seen in the last five minutes, newest activity first: their session, latest pageview, referrer, place, device, pages and duration this session, bot score, and whether they are identified (never the user id). `limit` from 1 to 200, default 50.",
          tags,
        },
      },
    )
    .get(
      "/projects/:project/realtime/sessions",
      ({ request, caller, project, set }) =>
        gate.answer(request, caller, project, set, "live-private", (params, id) =>
          liveSessions(widget.store, id, params, reads.clock()),
        ),
      {
        params: ProjectParams,
        query: ActiveVisitorsQuery,
        projectAccess: "detail",
        response: { 200: LiveSessions, ...readResponses },
        detail: {
          summary: "Live sessions",
          description:
            "One row per session with an event in the last five minutes, most recently active first: the visitor, the last 20 pages in order, pageviews, events, duration, referrer, place, device, the highest bot score and `signal`: `bot` from 50, `suspect` from 25, `engaged` from three pageviews or a minute, else `human`. `limit` from 1 to 200, default 50.",
          tags,
        },
      },
    )
    .get(
      "/projects/:project/overview",
      ({ request, caller, project, set }) =>
        gate.answer(request, caller, project, set, "private", (_, id) => overview(id)),
      {
        params: ProjectParams,
        projectAccess: "project",
        response: { 200: Overview, ...readResponses },
        detail: {
          summary: "Overview",
          description:
            "The widget's status numbers in one answer: visitors online, pageviews per minute for the last ten minutes, today's totals, the last day's ingest and bot numbers, p75 speed over seven days, errors, today's top pages, referrers and countries, and the newest release. Cached for 10 seconds per project.",
          tags,
        },
      },
    );
}
