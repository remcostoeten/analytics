import { env } from "cloudflare:workers";

import type { JobName, RateLimiter } from "@spoar/engine";
import { neonConnection, tcpConnection } from "@spoar/engine/adapters/postgres";
import { r2Bucket } from "@spoar/engine/adapters/replay-bucket";
import type { Nullable } from "@spoar/shared/semantic";
import { CloudflareAdapter } from "elysia/adapter/cloudflare-worker";

import { bindingLimiter } from "./binding-limiter";
import { buildApi } from "./build";
import { cloudflareGeo, withCloudflareGeo } from "./cloudflare-geo";
import { compileRoutes } from "./compile";
import type { CloudflareLocation } from "./cloudflare-geo";
import { createRelay } from "./modules/live/relay";
import type { RelaySocket } from "./modules/live/relay";
import type { LiveBackend } from "./modules/live/route";
import { rateLimits } from "./rate-limits";
import type { LimitName } from "./rate-limits";
import { requestScoped, withConnection } from "./request-connection";
import { armAlarm, nextTick, runSchedule } from "./schedules";
import type { AlarmStorage } from "./schedules";

type Props = Request & { cf?: CloudflareLocation };

const limitBindings = {
  ingest: env.INGEST_LIMIT,
  reads: env.READ_LIMIT,
  replay: env.REPLAY_LIMIT,
};

function limiter(name: LimitName, fallback: RateLimiter) {
  const binding = limitBindings[name];
  return binding ? bindingLimiter(binding, rateLimits[name], fallback) : fallback;
}

function connection() {
  return env.HYPERDRIVE ? tcpConnection(env.HYPERDRIVE.connectionString) : null;
}

let liveBackend: Nullable<LiveBackend> = null;

const app = compileRoutes(
  buildApi({
    geo: cloudflareGeo(),
    adapter: CloudflareAdapter,
    liveSocket: false,
    onLive: (backend) => {
      liveBackend = backend;
    },
    replayBucket: env.REPLAY_BUCKET ? r2Bucket(env.REPLAY_BUCKET) : null,
    commit: process.env.WORKERS_CI_COMMIT_SHA || process.env.COMMIT_SHA || null,
    connect: (url) => requestScoped(neonConnection(url)),
    limiter,
  }),
);

function jobRequest(job: JobName) {
  const base = (process.env.API_URL || "https://api.internal").replace(/\/+$/, "");
  return new Request(`${base}/v2/admin/jobs/${job}`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? ""}` },
  });
}

async function runDueJobs(time: Date) {
  const run = await withConnection(connection(), () =>
    runSchedule(time, (job) => app.fetch(jobRequest(job))),
  );
  for (const job of run.runs) console.log(`[jobs] ${job.job} answered ${job.status}: ${job.body}`);
  if (!run.ok) console.error(`[jobs] the jobs at ${time.toISOString()} did not all finish`);
}

// A Durable Object must be a class; its hourly alarm replaces Cron Triggers, limited to five per account.
export class JobScheduler {
  storage: AlarmStorage;

  constructor(context: { storage: AlarmStorage }) {
    this.storage = context.storage;
  }

  async fetch() {
    await armAlarm(this.storage, new Date());
    return new Response(null, { status: 204 });
  }

  async alarm() {
    const time = new Date();
    await this.storage.setAlarm(nextTick(time).getTime());
    await runDueJobs(time);
  }
}

const livePath = /^\/v2\/projects\/([^/]{1,128})\/live$/; // the live WebSocket of one project

function liveProject(request: Request) {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return null;
  const name = livePath.exec(new URL(request.url).pathname)?.[1];
  return name ? decodeURIComponent(name) : null;
}

const liveTickMs = 5_000;

type LiveContext = {
  storage: AlarmStorage & { getAlarm: () => Promise<number | null> };
  acceptWebSocket: (socket: RelaySocket) => void;
  getWebSockets: () => RelaySocket[];
};

// A Durable Object must be a class; hibernation keeps an idle live socket free of duration charges.
export class LiveHub {
  context: LiveContext;
  relay = liveBackend ? createRelay(liveBackend) : null;

  constructor(context: LiveContext) {
    this.context = context;
  }

  async wake() {
    if ((await this.context.storage.getAlarm()) === null) {
      await this.context.storage.setAlarm(Date.now() + liveTickMs);
    }
  }

  async fetch(request: Request) {
    const project = liveProject(request);
    if (!this.relay || !project) return new Response(null, { status: 404 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.context.acceptWebSocket(server);
    this.relay.open(server, project);
    await this.wake();
    const upgrade: ResponseInit & { webSocket: object } = { status: 101, webSocket: client };
    return new Response(null, upgrade);
  }

  async webSocketMessage(socket: RelaySocket, message: string | ArrayBuffer) {
    await this.relay?.receive(socket, typeof message === "string" ? message : "");
    await this.wake();
  }

  async alarm() {
    if (await this.relay?.tick(this.context.getWebSockets())) {
      await this.context.storage.setAlarm(Date.now() + liveTickMs);
    }
  }
}

async function connectLive(request: Request, project: string) {
  if (!env.LIVE) return new Response(null, { status: 404 });
  const address = request.headers.get("cf-connecting-ip") ?? "unknown";
  const allowed = await env.READ_LIMIT?.limit({ key: `live:${address}` });
  if (allowed && !allowed.success) return new Response(null, { status: 429 });
  return env.LIVE.getByName(project).fetch(request);
}

let armed = false;

export default {
  fetch(request: Props, _env: unknown, context: { waitUntil: (work: Promise<Response>) => void }) {
    if (!armed && env.SCHEDULER) {
      armed = true;
      context.waitUntil(env.SCHEDULER.getByName("jobs").fetch("https://scheduler/arm"));
    }
    const project = liveProject(request);
    if (project) return connectLive(request, project);
    return withConnection(connection(), () =>
      withCloudflareGeo(request.headers.get("cf-connecting-ip"), request.cf ?? null, () =>
        app.fetch(request),
      ),
    );
  },
};
