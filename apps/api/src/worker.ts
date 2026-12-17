import { env } from "cloudflare:workers";

import type { JobName, RateLimiter } from "@spoar/engine";
import { neonConnection, tcpConnection } from "@spoar/engine/adapters/postgres";
import { r2Bucket } from "@spoar/engine/adapters/replay-bucket";
import { CloudflareAdapter } from "elysia/adapter/cloudflare-worker";

import { bindingLimiter } from "./binding-limiter";
import { buildApi } from "./build";
import { cloudflareGeo, withCloudflareGeo } from "./cloudflare-geo";
import type { CloudflareLocation } from "./cloudflare-geo";
import { rateLimits } from "./rate-limits";
import type { LimitName } from "./rate-limits";
import { requestScoped, withConnection } from "./request-connection";
import { runSchedule } from "./schedules";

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

const app = buildApi({
  geo: cloudflareGeo(),
  adapter: CloudflareAdapter,
  liveSocket: false,
  replayBucket: env.REPLAY_BUCKET ? r2Bucket(env.REPLAY_BUCKET) : null,
  commit: process.env.WORKERS_CI_COMMIT_SHA || process.env.COMMIT_SHA || null,
  connect: (url) => requestScoped(neonConnection(url)),
  limiter,
}).compile();

function jobRequest(job: JobName) {
  const base = (process.env.API_URL || "https://api.internal").replace(/\/+$/, "");
  return new Request(`${base}/v2/admin/jobs/${job}`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.CRON_SECRET ?? ""}` },
  });
}

export default {
  fetch(request: Props) {
    return withConnection(connection(), () =>
      withCloudflareGeo(request.headers.get("cf-connecting-ip"), request.cf ?? null, () =>
        app.fetch(request),
      ),
    );
  },
  async scheduled(controller: { cron: string }) {
    const run = await withConnection(connection(), () =>
      runSchedule(controller.cron, (job) => app.fetch(jobRequest(job))),
    );
    for (const job of run.runs)
      console.log(`[jobs] ${job.job} answered ${job.status}: ${job.body}`);
    if (!run.ok) throw new Error(`Scheduled jobs for "${controller.cron}" did not all finish`);
  },
};
