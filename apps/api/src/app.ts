import type {
  ActionStore,
  AnnotationStore,
  Engine,
  InsightStore,
  Logger,
  OpsStore,
} from "@spoar/engine";
import type { Nullable } from "@spoar/shared/semantic";
import { Elysia } from "elysia";
import type { ElysiaAdapter } from "elysia";

import { resolveCaller } from "./access/caller";
import { isSignedInAdmin } from "./access/rules";
import type { AccessDeps } from "./access/types";
import { adminModule } from "./modules/admin/route";
import { alertsModule } from "./modules/alerts/route";
import { actionsModule } from "./modules/actions/route";
import { shareModule } from "./modules/share/route";
import { insightsModule } from "./modules/insights/route";
import { segmentsModule } from "./modules/segments/route";
import { annotationsModule } from "./modules/annotations/route";
import { anomaliesModule } from "./modules/anomalies/route";
import type { AnomaliesDeps } from "./modules/anomalies/service";
import type { AlertsDeps } from "./modules/alerts/service";
import type { CruxOptions } from "./modules/jobs/crux";
import { authModule } from "./modules/auth/route";
import { combinedModule } from "./modules/combined/route";
import { detailsModule } from "./modules/details/route";
import { eventsModule } from "./modules/events/route";
import { healthModule } from "./modules/health/route";
import { issuesModule } from "./modules/issues/route";
import { sourceMapsModule } from "./modules/source-maps/route";
import type { SourceMapDeps } from "./modules/source-maps/service";
import { jobsModule } from "./modules/jobs/route";
import { releasesModule } from "./modules/releases/route";
import { landingModule } from "./modules/landing/route";
import { privacyModule } from "./modules/privacy/route";
import type { PrivacyOptions } from "./modules/privacy/service";
import { projectsModule } from "./modules/projects/route";
import { queryModule } from "./modules/query/route";
import type { QueryOptions } from "./modules/query/service";
import { readsModule } from "./modules/reads/route";
import { replayModule } from "./modules/replay/route";
import type { ReplayDeps } from "./modules/replay/route";
import { seoModule } from "./modules/seo/route";
import type { SeoDeps } from "./modules/seo/service";
import { setupModule } from "./modules/setup/route";
import { speedModule } from "./modules/speed/route";
import type { ReadsOptions } from "./modules/reads/guard";
import type { HistorySource } from "./modules/landing/service";
import { tokensModule } from "./modules/tokens/route";
import { liveBackend, liveModule } from "./modules/live/route";
import type { LiveBackend, LiveOptions } from "./modules/live/route";
import { llmModule } from "./modules/llm/route";
import { logsModule } from "./modules/logs/route";
import { mcpModule } from "./modules/mcp/route";
import type { GithubDirectory } from "./modules/members/github";
import { membersModule } from "./modules/members/route";
import { widgetModule } from "./modules/widget/route";
import { hasSessionCookie, projectForOrigin } from "./modules/widget/service";
import type { WidgetDeps } from "./modules/widget/service";
import { cors } from "./plugins/cors";
import { internalCapture } from "./plugins/capture";
import { apiTags, docs } from "./plugins/docs";
import { errorHandler } from "./plugins/error-handler";
import { requestId } from "./plugins/request-id";
import type { GeoStatus } from "./geo";

const version = "2.0.0-next";

export type AppOptions = {
  engine: (logger: Logger) => Engine;
  logger: (requestId: string) => Logger;
  clock: () => Date;
  dashboardOrigin: Nullable<string>;
  dashboardAliases?: string[];
  docsBase: string;
  geo: GeoStatus;
  access: AccessDeps;
  reads: ReadsOptions;
  query: QueryOptions;
  annotations: AnnotationStore;
  actions?: Nullable<ActionStore>;
  insights?: Nullable<InsightStore>;
  anomalies?: Nullable<AnomaliesDeps>;
  authHandler: Nullable<(request: Request) => Promise<Response>>;
  ops?: Nullable<OpsStore>;
  alerts?: Nullable<AlertsDeps>;
  github?: Nullable<GithubDirectory>;
  crux?: Nullable<CruxOptions>;
  internalSecret?: Nullable<string>;
  history?: Nullable<HistorySource>;
  ping?: Nullable<() => Promise<unknown>>;
  commit?: Nullable<string>;
  widget?: Nullable<WidgetDeps>;
  privacy?: Nullable<PrivacyOptions>;
  seo?: Nullable<SeoDeps>;
  replay?: Nullable<ReplayDeps>;
  sourceMaps?: Nullable<SourceMapDeps>;
  live?: LiveOptions;
  adapter?: ElysiaAdapter;
  liveSocket?: boolean;
  onLive?: (backend: LiveBackend) => void;
};

const defaultLive: LiveOptions = { snapshotMs: 5_000, retryMs: 2_000, authMs: 10_000 };

async function signedInAdmin(headers: Headers, access: AccessDeps) {
  if (!headers.get("cookie")) return false;
  const caller = await resolveCaller(headers, access);
  return caller.ok && isSignedInAdmin(caller.value);
}

/**
 * @name createApp
 * @description Builds the v2 API under `/v2`, with the landing page at `/` and `/v2`: request ids, CORS, the error envelope, OpenAPI docs,
 * health, ingest, sign-in, projects, the retired setup page's redirect, tokens, the reads, annotations, traffic anomalies, the SEO reads, the releases (the deploy hook, and the release reads when `reads.releases` is set), the SQL console, the MCP server at `/v2/mcp`, with
 * `alerts` the alert routes, and with `widget` the dev widget's bootstrap, active visitors and
 * sessions, overview, log and the `live` WebSocket, and with `privacy` the public privacy page. The engine is created per request so its
 * log lines carry the request id. Events sent with a signed-in admin's session cookie are
 * internal.
 * With `internalSecret`, the API's own `INTERNAL` errors go to the project with that secret key.
 *
 * @example
 * const app = createApp({ engine, logger, clock: () => new Date(), dashboardOrigin: null, docsBase, geo, access, authHandler: null });
 * const response = await app.handle(new Request("http://localhost/v2/health"));
 */
export function createApp(options: AppOptions) {
  const ops = options.ops ?? null;
  const anomalies = options.anomalies ?? null;
  const widget = options.widget ?? null;
  const reads = widget ? { ...options.reads, widget: widget.store } : options.reads;
  if (widget) {
    options.onLive?.(liveBackend(options.access, reads, widget, options.live ?? defaultLive));
  }
  async function widgetOrigin(origin: string, headers: Headers) {
    if (!hasSessionCookie(headers)) return false;
    const found = await projectForOrigin(options.access, origin);
    return found.ok && found.value !== null;
  }
  const api = new Elysia({ prefix: "/v2", adapter: options.adapter })
    .use(requestId())
    .use(
      cors({
        dashboardOrigin: options.dashboardOrigin,
        dashboardAliases: options.dashboardAliases,
        widgetOrigin: widget ? widgetOrigin : undefined,
      }),
    )
    .use(
      errorHandler({
        docsBase: options.docsBase,
        logger: options.logger,
        capture: options.internalSecret
          ? internalCapture({
              engine: options.engine,
              logger: options.logger,
              secretKey: options.internalSecret,
              clock: options.clock,
            })
          : undefined,
      }),
    )
    .use(docs(version))
    .use(
      healthModule({
        version,
        clock: options.clock,
        geo: options.geo,
        replay: Boolean(options.replay),
      }),
    )
    .use(
      eventsModule({
        engine: options.engine,
        logger: options.logger,
        clock: options.clock,
        docsBase: options.docsBase,
        isAdmin: (headers) => signedInAdmin(headers, options.access),
        count: ops ? (at, count) => ops.countIngest(at, count) : undefined,
      }),
    )
    .use(
      authModule({
        deps: options.access,
        docsBase: options.docsBase,
        handler: options.authHandler,
      }),
    )
    .use(projectsModule(options.access, options.docsBase, widget?.logs ?? null))
    .use(
      options.privacy
        ? privacyModule(options.access, options.privacy, options.docsBase)
        : new Elysia({ name: "privacy-off" }),
    )
    .use(setupModule(options.dashboardOrigin, options.docsBase))
    .use(tokensModule(options.access, options.docsBase))
    .use(shareModule(options.access, options.docsBase))
    .use(
      options.github
        ? membersModule(options.access, options.github, options.docsBase)
        : new Elysia({ name: "members-off" }),
    )
    .use(readsModule(options.access, reads, options.docsBase))
    .use(speedModule(options.access, options.reads, options.docsBase))
    .use(issuesModule(options.access, options.reads, options.docsBase, options.sourceMaps ?? null))
    .use(
      sourceMapsModule(options.access, options.sourceMaps ?? null, options.clock, options.docsBase),
    )
    .use(detailsModule(options.access, options.reads, options.docsBase))
    .use(combinedModule(options.access, options.reads, options.docsBase))
    .use(annotationsModule(options.access, options.reads, options.annotations, options.docsBase))
    .use(
      options.actions
        ? actionsModule(options.access, options.actions, options.clock, options.docsBase)
        : new Elysia({ name: "actions-off" }),
    )
    .use(
      options.reads.segments
        ? segmentsModule(options.access, options.reads.segments, options.docsBase)
        : new Elysia({ name: "segments-off" }),
    )
    .use(
      options.insights
        ? insightsModule(
            options.access,
            { store: options.insights, saved: options.query?.saved ?? null, clock: options.clock },
            options.docsBase,
          )
        : new Elysia({ name: "insights-off" }),
    )
    .use(
      releasesModule(
        options.access,
        options.reads,
        options.annotations,
        options.clock,
        options.docsBase,
      ),
    )
    .use(
      options.reads.llm
        ? llmModule(options.access, options.reads, options.reads.llm, options.docsBase)
        : new Elysia({ name: "llm-off" }),
    )
    .use(replayModule(options.access, options.reads, options.replay ?? null, options.docsBase))
    .use(anomaliesModule(options.access, options.reads, anomalies, options.docsBase))
    .use(seoModule(options.access, options.reads, options.seo ?? null, options.docsBase))
    .use(queryModule(options.access, options.query, options.docsBase))
    .use(
      jobsModule(
        options.access,
        {
          speed: options.reads.speed,
          issues: options.reads.issues,
          ops,
          alerts: options.alerts ?? null,
          crux: options.crux ?? null,
          clock: options.clock,
          logs: widget?.logs ?? null,
          annotations: options.annotations,
          actions: options.actions ?? null,
          reads: options.reads.store,
          releases: options.reads.releases ?? null,
          anomalies,
          replay: options.replay ?? null,
          sourceMaps: options.sourceMaps ?? null,
        },
        options.docsBase,
      ),
    )
    .use(adminModule(options.access, { ops, clock: options.clock }, options.docsBase))
    .use(
      options.alerts
        ? alertsModule(options.access, options.alerts, options.clock, options.docsBase)
        : new Elysia({ name: "alerts-off" }),
    )
    .use(
      widget
        ? widgetModule(options.access, reads, widget, options.docsBase, options.dashboardOrigin)
        : new Elysia({ name: "widget-off" }),
    )
    .use(
      widget
        ? logsModule(options.access, reads, widget, options.docsBase)
        : new Elysia({ name: "logs-off" }),
    )
    .use(
      widget && options.liveSocket !== false
        ? liveModule(options.access, reads, widget, options.live ?? defaultLive)
        : new Elysia({ name: "live-off" }),
    );
  return new Elysia({ adapter: options.adapter })
    .use(
      landingModule({
        version,
        clock: options.clock,
        tags: apiTags,
        routes: () => api.routes,
        geo: options.geo,
        history: options.history ?? null,
        ping: options.ping ?? null,
        commit: options.commit ?? null,
      }),
    )
    .use(api)
    .use(mcpModule(options.access, (request) => api.handle(request), options.docsBase, version));
}
