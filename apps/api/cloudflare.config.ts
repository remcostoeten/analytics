import { execFileSync } from "node:child_process";

import { bindings, defineConfig, exports } from "cf/config";

import { rateLimits } from "./src/rate-limits.ts";

const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const hyperdrive = process.env.SPOAR_HYPERDRIVE_ID;

export default defineConfig({
  worker: {
    name: "spoar-api",
    compatibilityDate: "2026-09-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "src/worker.ts",
    observability: { enabled: true },
    domains: ["api.analytics.remcostoeten.nl"],
    exports: {
      JobScheduler: exports.durableObject({ storage: "sqlite" }),
      LiveHub: exports.durableObject({ storage: "sqlite" }),
    },
    env: {
      SCHEDULER: bindings.durableObject({ worker: "spoar-api", exportName: "JobScheduler" }),
      LIVE: bindings.durableObject({ worker: "spoar-api", exportName: "LiveHub" }),
      NODE_ENV: bindings.text("production"),
      COMMIT_SHA: bindings.text(commit),
      API_URL: bindings.secret(),
      AUTH_COOKIE_DOMAIN: bindings.secret(),
      BETTER_AUTH_SECRET: bindings.secret(),
      CRON_SECRET: bindings.secret(),
      DASHBOARD_ORIGIN: bindings.secret(),
      DATABASE_URL: bindings.secret(),
      GITHUB_CLIENT_ID: bindings.secret(),
      GITHUB_CLIENT_SECRET: bindings.secret(),
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      IP_HASH_SECRET: bindings.secret(),
      SPOAR_PRIVACY_HOSTING: bindings.text("Cloudflare Workers"),
      SPOAR_PRIVACY_DATABASE: bindings.text("Neon Postgres"),
      HYPERDRIVE: hyperdrive ? bindings.hyperdrive({ id: hyperdrive }) : null,
      REPLAY_BUCKET: bindings.r2({ name: "spoar-replays" }),
      INGEST_LIMIT: bindings.rateLimit({ namespace: "7301", simple: rateLimits.ingest }),
      READ_LIMIT: bindings.rateLimit({ namespace: "7302", simple: rateLimits.reads }),
      REPLAY_LIMIT: bindings.rateLimit({ namespace: "7303", simple: rateLimits.replay }),
    },
  },
});
