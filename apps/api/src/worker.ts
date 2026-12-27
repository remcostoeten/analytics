import { env } from "cloudflare:workers";

import type { JobName, RateLimiter } from "@spoar/engine";
import { neonConnection, tcpConnection } from "@spoar/engine/adapters/postgres";
import { r2Bucket } from "@spoar/engine/adapters/replay-bucket";
import { CloudflareAdapter } from "elysia/adapter/cloudflare-worker";

import { bindingLimiter } from "./binding-limiter";
import { buildApi } from "./build";
import { cloudflareGeo, withCloudflareGeo } from "./cloudflare-geo";
import { compileRoutes } from "./compile";
import type { CloudflareLocation } from "./cloudflare-geo";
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

const app = compileRoutes(
  buildApi({
    geo: cloudflareGeo(),
    adapter: CloudflareAdapter,
    liveSocket: false,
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

let armed = false;

export default {
  fetch(request: Props, _env: unknown, context: { waitUntil: (work: Promise<Response>) => void }) {
    if (!armed && env.SCHEDULER) {
      armed = true;
      context.waitUntil(env.SCHEDULER.getByName("jobs").fetch("https://scheduler/arm"));
    }
    return withConnection(connection(), () =>
      withCloudflareGeo(request.headers.get("cf-connecting-ip"), request.cf ?? null, () =>
        app.fetch(request),
      ),
    );
  },
};
