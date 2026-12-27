import {
  createEngine,
  defaultEnrichers,
  defaultSignals,
  defaultStages,
  ipSecretProblem,
} from "@spoar/engine";
import type { RateLimiter, ReplayBucket } from "@spoar/engine";
import {
  neonConnection,
  postgresAccess,
  postgresAdapters,
  routeLocalNeon,
} from "@spoar/engine/adapters/postgres";
import type { Connection } from "@spoar/engine/adapters/postgres";
import { memoryLimiter } from "@spoar/engine/adapters/memory";
import { jsonLogger, systemClock, webCryptoHasher } from "@spoar/engine/adapters/system";

import { s3Bucket } from "@spoar/engine/adapters/s3-bucket";
import { apiLinks } from "@spoar/engine/alerts";
import { findPlugin } from "@spoar/engine/config";

import config from "../analytics.config";
import { cachedMembers } from "./access/cached-members";
import { cachedProjects } from "./access/cached-projects";
import { cachedIngestProjects } from "./access/cached-ingest-projects";
import { throttledTokens } from "./access/throttled-tokens";
import { createApp } from "./app";
import { accessCacheSeconds, betterAuthSessions, createAuth } from "./auth/better-auth";
import { githubDirectory } from "./modules/members/github";
import { googleConnection } from "./modules/seo/google-connection";
import { readGoogleCredentials } from "./modules/seo/google-token";
import { privacyDeployment } from "./modules/privacy/service";
import type { ElysiaAdapter } from "elysia";

import type { GeoSource } from "./geo";
import type { LiveBackend } from "./modules/live/route";
import { rateLimits } from "./rate-limits";
import type { LimitName } from "./rate-limits";

export type Host = {
  geo: GeoSource;
  adapter?: ElysiaAdapter;
  liveSocket: boolean;
  onLive?: (backend: LiveBackend) => void;
  commit: string | null;
  replayBucket?: ReplayBucket | null;
  connect?: (url: string) => Connection;
  limiter?: (name: LimitName, fallback: RateLimiter) => RateLimiter;
};

function googleCredentials(text: string | undefined) {
  if (!text) return null;
  const credentials = readGoogleCredentials(text);
  if (!credentials) {
    console.warn("[api] GOOGLE_SEARCH_CREDENTIALS is not a Google credentials file; ignoring it.");
  }
  return credentials;
}

function googleClient(id: string | undefined, secret: string | undefined) {
  return id && secret ? { id, secret } : null;
}

// An S3-compatible bucket for recordings, for hosts without an R2 binding.
function s3FromEnv() {
  const { REPLAY_S3_ENDPOINT, REPLAY_S3_BUCKET, REPLAY_S3_REGION } = process.env;
  const { REPLAY_S3_ACCESS_KEY_ID, REPLAY_S3_SECRET_ACCESS_KEY } = process.env;
  if (!REPLAY_S3_ENDPOINT || !REPLAY_S3_BUCKET) return null;
  if (!REPLAY_S3_ACCESS_KEY_ID || !REPLAY_S3_SECRET_ACCESS_KEY) return null;
  return s3Bucket({
    endpoint: REPLAY_S3_ENDPOINT,
    bucket: REPLAY_S3_BUCKET,
    region: REPLAY_S3_REGION || "auto",
    accessKeyId: REPLAY_S3_ACCESS_KEY_ID,
    secretAccessKey: REPLAY_S3_SECRET_ACCESS_KEY,
  });
}

function logger(requestId: string) {
  return jsonLogger((line) => console.log(line), { requestId });
}

/**
 * @name dashboardOrigins
 * @description Splits `DASHBOARD_ORIGIN` on commas. The first origin is the one links and
 * redirects point to; every origin may call the API with the session cookie.
 *
 * @example
 * dashboardOrigins("https://docs.example.com, https://dashboard.example.com");
 */
export function dashboardOrigins(value: string | undefined) {
  return (value ?? "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

/**
 * @name buildApi
 * @description Wires the API from environment variables for one host. The host supplies what
 * differs between runtimes: the geo source, the Elysia adapter, whether the `live` WebSocket is
 * served, the deployed commit, and optionally how the database is reached and which limiters
 * replace the in-memory ones.
 *
 * @example
 * export default buildApi({ geo, liveSocket: true, commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null });
 */
export function buildApi(host: Host) {
  const production =
    process.env.VERCEL_ENV === "production" || process.env.NODE_ENV === "production";
  const ipSecret = process.env.IP_HASH_SECRET ?? "";
  const problem = ipSecretProblem(ipSecret);
  // Without a strong secret the stored IP hashes could be reversed, so production refuses to start.
  if (problem && production)
    throw new Error(`Refusing to start: ${problem}. Generate one with: openssl rand -hex 32`);
  if (problem) console.warn(`[api] ${problem}; using an insecure development secret.`);

  const clock = systemClock();
  const apiUrl = process.env.API_URL ?? `http://localhost:${process.env.PORT ?? 3100}`;
  const alertsPlugin = findPlugin(config, "alerts");
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("Refusing to start: DATABASE_URL is not set.");
  routeLocalNeon(process.env.NEON_LOCAL_PROXY);
  const connection = host.connect ? host.connect(databaseUrl) : neonConnection(databaseUrl);
  const adapters = postgresAdapters(connection, clock);
  const stores = postgresAccess(connection);
  function limiter(name: LimitName) {
    const memory = memoryLimiter(clock);
    return host.limiter ? host.limiter(name, memory) : memory;
  }
  const hasher = webCryptoHasher();
  const authSecret = process.env.BETTER_AUTH_SECRET ?? "";
  // Sessions signed with a guessable secret could be forged, so production refuses to start.
  if (production && authSecret.length < 32)
    throw new Error("Refusing to start: BETTER_AUTH_SECRET must be at least 32 characters.");
  const [dashboardOrigin = null, ...dashboardAliases] = dashboardOrigins(
    process.env.DASHBOARD_ORIGIN,
  );
  const signingSecret = authSecret || "insecure-development-auth-secret-change-me";
  const trustedOrigins = dashboardOrigin ? [dashboardOrigin, ...dashboardAliases] : [];
  const auth = createAuth({
    db: stores.db,
    members: stores.members,
    secret: signingSecret,
    baseURL: apiUrl,
    github: {
      clientId: process.env.GITHUB_CLIENT_ID ?? "",
      clientSecret: process.env.GITHUB_CLIENT_SECRET ?? "",
    },
    cookieDomain: process.env.AUTH_COOKIE_DOMAIN || null,
    trustedOrigins,
    secure: production,
  });
  const members = cachedMembers(stores.members, () => clock.now(), accessCacheSeconds * 1000);
  const ingestProjects = cachedIngestProjects(adapters.projects, () => clock.now(), 60_000);
  const ingestLimiter = limiter("ingest");
  const projects = cachedProjects(stores.projects, () => clock.now(), accessCacheSeconds * 1000);
  const settings = {
    ipSecret: problem ? "insecure-development-secret-change-me" : ipSecret,
    rateLimit: {
      limit: Number(process.env.INGEST_RATE_LIMIT ?? rateLimits.ingest.limit),
      windowSeconds: rateLimits.ingest.period,
    },
  };

  const replayBucket = host.replayBucket ?? s3FromEnv();

  const sourceMaps = replayBucket ? { index: stores.sourceMaps, bucket: replayBucket } : null;

  return createApp({
    engine: (log) =>
      createEngine(
        {
          ...adapters,
          projects: ingestProjects,
          limiter: ingestLimiter,
          geo: host.geo.lookup,
          hasher,
          clock,
          logger: log,
          logs: stores.logs,
        },
        {
          stages: defaultStages,
          signals: defaultSignals,
          enrichers: defaultEnrichers,
          dimensions: [],
        },
        settings,
      ),
    logger,
    clock: () => clock.now(),
    dashboardOrigin,
    dashboardAliases,
    docsBase: process.env.DOCS_BASE ?? "https://api.analytics.remcostoeten.nl/v2/openapi",
    geo: {
      city: host.geo.city,
      asn: host.geo.asn,
      get loadMs() {
        return host.geo.loadMs;
      },
    },
    access: {
      projects,
      tokens: throttledTokens(stores.tokens, accessCacheSeconds * 1000),
      members,
      audit: stores.audit,
      shares: stores.shares,
      sessions: betterAuthSessions(auth, members),
      hasher,
      clock: () => clock.now(),
      cronSecret: process.env.CRON_SECRET || null,
    },
    reads: {
      store: stores.reads,
      details: stores.details,
      feed: stores.feed,
      speed: stores.speed,
      releases: stores.releases,
      llm: stores.llm,
      segments: stores.segments,
      issues: stores.issues,
      live: { waitMs: 25_000, streamMs: 55_000 },
      limiter: limiter("reads"),
      hasher,
      ipSecret: settings.ipSecret,
      publicLimit: Number(process.env.PUBLIC_READ_LIMIT ?? rateLimits.reads.limit),
      clock: () => clock.now(),
      memo: { aggregateMs: 60_000, liveMs: 15_000 },
    },
    query: {
      runner: stores.queries,
      log: stores.queryLog,
      saved: stores.savedQueries,
      limiter: adapters.limiter,
      perMinute: Number(process.env.QUERY_LIMIT ?? 30),
    },
    annotations: stores.annotations,
    actions: stores.actions,
    insights: stores.insights,
    anomalies: { store: stores.anomalies, source: stores.anomalySource },
    authHandler: auth.handler,
    alerts: alertsPlugin
      ? { plugin: alertsPlugin, store: stores.alerts, links: apiLinks(apiUrl) }
      : null,
    internalSecret: process.env.INTERNAL_PROJECT_SECRET || null,
    ops: stores.ops,
    crux: process.env.CRUX_API_KEY ? { key: process.env.CRUX_API_KEY, send: fetch } : null,
    widget: {
      store: stores.widget,
      logs: stores.logs,
      keys: ingestProjects,
      limiter: adapters.limiter,
      reportsPerMinute: Number(process.env.CLIENT_REPORT_LIMIT ?? 60),
    },
    privacy: {
      store: stores.privacy,
      deployment: privacyDeployment(process.env),
      clock: () => clock.now(),
    },
    seo: {
      send: fetch,
      clock: () => clock.now(),
      google: googleConnection({
        credentials: googleCredentials(process.env.GOOGLE_SEARCH_CREDENTIALS),
        client: googleClient(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET),
        store: stores.google,
        secret: signingSecret,
        callbackUrl: `${apiUrl.replace(/\/+$/, "")}/v2/search-console/callback`,
        origins: trustedOrigins,
        send: fetch,
        clock: () => clock.now(),
      }),
    },
    sourceMaps,
    replay: replayBucket
      ? {
          bucket: replayBucket,
          index: stores.replays,
          projects: ingestProjects,
          hasher,
          limiter: limiter("replay"),
          clock,
          limits: {
            perMinute: Number(process.env.REPLAY_RATE_LIMIT ?? rateLimits.replay.limit),
            dailyBytes: Number(process.env.REPLAY_DAILY_MB ?? 200) * 1024 * 1024,
          },
        }
      : null,
    github: githubDirectory({ send: fetch, token: process.env.GITHUB_TOKEN || null }),
    history: {
      repo: "remcostoeten/analytics",
      send: fetch,
      token: process.env.GITHUB_TOKEN || null,
    },
    ping: () => connection.transact([{ text: "SELECT 1", params: [] }]),
    commit: host.commit,
    adapter: host.adapter,
    liveSocket: host.liveSocket,
    onLive: host.onLive,
  });
}
