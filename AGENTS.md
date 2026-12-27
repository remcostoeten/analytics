# AGENTS.md

Spoar is self-hosted, privacy-first web analytics, owned and designed by Remco. A typed browser and server SDK sends events to one Elysia API, which validates, enriches, scores and stores them in Postgres through a reusable engine, and serves every read, admin and sign-in route. A Next dashboard and a Fumadocs docs site read through a typed client.

This file is the map. Task recipes live in the repo skills listed under [Skills](#skills); load the matching one before you start.

## Status

- **v2 is the product and lives at the repo root on `master`.** Production runs it:
  - The API is the Cloudflare Worker `spoar-api` on `api.analytics.remcostoeten.nl` (decision 34).
  - The docs and landing site is the Vercel project `v2.analytics-docs` on `docs.analytics.remcostoeten.nl`.
  - The dashboard is the Vercel project `v2.dashboard`, served at `/dashboard` on the landing domain through a rewrite in `apps/docs` (decision 24). It also runs as the Cloudflare Worker `spoar-dashboard` on `inventory.remcostoeten.nl/dashboard`, built with vinext from `apps/dashboard/cloudflare.config.ts`.
  - `@spoar/sdk`, `@spoar/client` and `@spoar/debugtools` publish stable versions to npm under `latest`.
- **v1 lives in `v1/` and is frozen.** It still serves 1.x clients: the Hono ingestion on `/e`, the old Next dashboard, SDK 1.x (`@remcostoeten/analytics`) and the demo database. No features; fixes only when Remco asks. Its guide is `v1/AGENTS.md`.
- v2 code never imports from `v1/`. Reused v1 logic is copied into the engine with its tests.

## The plan

The plan lives in [`docs/v2/`](docs/v2/README.md). The decisions table in `docs/v2/plan.md` is binding: if a task conflicts with a row, stop and ask Remco. Rows are not in numeric order (19 sits after 24, 26 before 25). Decision 35 is still Proposed.

| File | Covers |
| --- | --- |
| `docs/v2/plan.md` | Decisions 1 to 52, architecture, product focus and phases. The body below the table is context and partly stale; the table wins |
| `docs/v2/api-reference.md` | Every route with examples |
| `docs/v2/sdk-design.md` | SDK API shape and internals (its file list is partly stale; the code wins) |
| `docs/v2/schemas-and-types.md` | Semantic, wire and domain types, tables |
| `docs/v2/sql-reference.md` | The views the SQL console exposes |
| `docs/v2/alerts.md` | Alerts (decision 16) |
| `docs/v2/sketch-product-analytics.md` | Autocapture, actions, insights, LLM observability, replay (decisions 40 to 45) |
| `docs/v2/bot-readiness.md` | How the bot score is validated |
| `docs/v2/deploy.md` | Neon, GitHub OAuth, Worker, Vercel, jobs and npm setup |
| `docs/decisions/` | Records 0001 to 0017 only; rows 18 to 46 have no record |
| `docs/release-checklist.md` | Manual browser and blocker matrix for SDK releases |

Product priorities (decision 17): visitors, pages, sources and realtime; bot detection; speed and errors; annotations; Search Console (the SEO section, decision 52); reliability, privacy and self-hosting. Goals, funnels, experiment statistics, feature flags, click heatmaps, surveys and data pipelines are not planned. New features from decisions 40 to 45 are off by default per project.

## How it fits together

```text
browser / server app
  @spoar/sdk ──POST /v2/events──► (optional same-origin /_ra proxy, createProxy)
                                          │
                                          ▼
                     apps/api (Elysia: Worker in prod, Bun in dev, Vercel entry kept)
                       access macro ─► module route.ts ─► service.ts
                                          │
                                          ▼
                     packages/engine: pipeline, stages, enrichers, signals,
                       dimensions, reads, query, jobs, alerts, ports and adapters
                                          │
                                          ▼
                     Postgres (Neon through Hyperdrive or HTTP in prod, PGlite in tests, Docker locally)
                                          ▲
  apps/dashboard, apps/docs, examples, scripts, MCP clients
     └─ @spoar/client (typed reads and admin, Result values) ──GET/POST /v2/...
```

### Workspaces

| Path | Package | What it is |
| --- | --- | --- |
| `packages/shared` | private | `semantic` types, `result` (`ok`, `err`, `Result`), `noop`, `http` (`request`, returning `Result`), `records`, `crawlers`, `console` grant storage. No root export; import subpaths |
| `packages/contract` | private, bundled | TypeBox schemas and types for every wire shape, the error catalog (13 codes), `limits`, `signals`, fixtures. Never published (decision 19) |
| `packages/engine` | private | Ingest pipeline, enrichers, bot signals, dimensions, reads, SQL console, jobs, alerts, ports, memory, PGlite and Drizzle adapters, hand-written SQL migrations. Consumed as source |
| `packages/client` | `@spoar/client` | Typed, stateless read and admin client: one immutable chainable scope per project, a method per route, `key()` for query caches (decisions 20, 26) |
| `packages/sdk` | `@spoar/sdk` | Browser core, plugins, `react`, `next`, `vue`, `svelte`, `svelte-kit`, `solid`, `solid-router`, `effect`, `server`, `proxy`, `admin` entries. Tight gzip budgets |
| `packages/debugtools` | `@spoar/debugtools` | Admin debug console in a Shadow DOM: loaders, `gate`, This page, My events and opt-in SQL tabs (decisions 30 to 39) |
| `apps/api` | private | The Elysia API. `src/worker.ts` (production Worker), `src/server.ts` (local Bun on 3100), `src/index.ts` (Vercel entry) all go through `src/build.ts` and `src/app.ts` |
| `apps/dashboard` | private | Next 16 under `basePath` `/dashboard`, port 3300 |
| `apps/docs` | private | Fumadocs site, landing page, changelog, query page, `/dashboard` rewrite, port 3200 |
| `examples/dashboard` | private | Plain reference dashboard on the client; its `steps/` feed the docs tutorial (decisions 22, 27). Port 3301 |
| `e2e` | private | Playwright against the built SDK, the API on PGlite, the proxy and a production dashboard build; `parity/` runs under `bun test` |
| `scripts` | private | Repo scripts, see [Commands](#commands) |
| `tools/oxlint` | private | Vendored `anti-slop` plugin (never edit) and the `house` plugin with tests |

### Import boundaries

`bun run boundaries` (`scripts/check-boundaries.ts`) enforces this graph and fails any import into `v1/` or any relative import that leaves its workspace:

```text
shared     -> nothing
contract   -> shared
engine     -> contract, shared
client     -> shared, contract
debugtools -> shared, contract, client
sdk        -> shared, contract, client, debugtools
api        -> engine, contract, shared
dashboard  -> client, contract, debugtools, shared
docs       -> sdk, debugtools, client, contract, shared
examples/* -> sdk, debugtools, client, contract
```

The SDK may only use contract types plus the `@spoar/contract/limits` and `@spoar/contract/signals` constants, so no validator ships to browsers. `scripts/` and `e2e/` are not checked. debugtools cannot import the SDK, so `ConsoleHost` in `packages/debugtools/src/host.ts` mirrors part of the SDK's `Analytics` type by hand.

### API

- `createApp` in `apps/api/src/app.ts` mounts, under `/v2`: request id, CORS, error handler, OpenAPI docs (`/v2/openapi`, JSON at `/v2/openapi/json`), then one module per area in `src/modules/<area>/` (`route.ts` plus `service.ts`). Optional modules (members, alerts, widget, live) become `x-off` stubs when their dependency is missing. MCP (`POST /v2/mcp`, decision 38) forwards each tool to the matching REST route with the caller's credentials.
- `src/build.ts` is the only place environment variables become dependencies. It refuses to start without `DATABASE_URL`, and in production without a strong `IP_HASH_SECRET` and a 32-character `BETTER_AUTH_SECRET`. `DASHBOARD_ORIGIN` may be comma separated: the first is primary, the rest are aliases.
- Access: routes declare `access: "<level>"` through the macro in `src/plugins/access.ts`; routes under `/projects/:project` use `projectAccess: "<level>"` instead, which resolves the project (missing answers `NOT_FOUND`) and hands handlers a non-null project record. `resolveCaller` (`src/access/caller.ts`) checks a bearer `at_` API token or `wt_` widget token (sha256 lookup; an unknown token is `UNAUTHORIZED`, never anonymous), then the Better Auth session cookie, then anonymous. Levels and rules are in `src/access/decide.ts` and `rules.ts`. A private project the caller cannot read answers `NOT_FOUND`. Some routes are `public` at the macro and authorize in the service (SQL, combined reads, MCP).
- Sign-in is GitHub OAuth through Better Auth (`src/auth/better-auth.ts`) with the `dashboard_users` allowlist, one organization, roles owner, admin, analyst, viewer, and the cookie `__Secure-ra.session_token`. Members are managed by the owner only (decision 36).
- Ingest (`POST /v2/events`) is authorized by the engine: `pk_live_` public key from an allowed origin, or `Bearer sk_live_` from a server or the proxy. Body up to 60 KB and 50 events.
- Jobs: `POST /v2/admin/jobs/{rollup,cleanup,alerts,crux,anomalies}` behind `CRON_SECRET`. On the Worker, the hourly alarm of the `JobScheduler` Durable Object in `src/worker.ts` calls them on the times in `src/schedules.ts`; `.github/workflows/jobs.yml` only runs one by hand. Deletion happens only for projects with `retention_enabled` (decision 46).
- On the Worker the `live` WebSocket runs in the `LiveHub` Durable Object, one per project, on a 5 second alarm (`modules/live/relay.ts`, decision 66); other runtimes use Elysia's `ws` with the in-memory hub. Geo comes from `request.cf` on the Worker and from MaxMind files elsewhere.

### Engine

- Ingest (`packages/engine/src/pipeline.ts`): authorize and rate-limit, then per event `parseEvent`, `createDraft` and the stages `enrich`, `bot-score`, `flags`, `error` in order; the first `err` rejects that event by index. Then dedupe, one insert, session upsert and log lines with `RA_INGEST_*` codes.
- Enrichers: forwarded proxy, IP hash (raw IPs are never stored), geo, network, user agent, UTM.
- Bot signals live in `src/signals/`, are summed and capped at 100 in `stages/bot-score.ts`, and their names must be members of `BotReason` in `packages/contract/src/enums.ts`. Session-level signals run in jobs.
- Dimensions (`src/dimensions/`, 35 built-ins plus `prop:`, `trait:`, `group:`) compile to SQL over `events e` with `sessions s` and `visitors v` joins. The built-in names come from `builtInDimensions` in `packages/contract/src/stats.ts`; the engine's registry must cover every name, and the client derives `BuiltInDimension` from the same list.
- Ports in `src/ports/`, adapters in `src/adapters/`: memory adapters cover the pipeline ports; every read, admin and access store is Drizzle only and is tested on PGlite.
- Migrations are hand-written `src/db/migrations/NNNN_snake_name.sql` (latest `0058`), checksummed in `schema_migrations`, with `src/db/schema.ts` kept in step by a test. Never edit an applied migration.

### Dashboard

- Analytics pages are static shells: a sync `page.tsx` with `metadata` rendering a `"use client"` view from `src/modules/analytics/components/`. Views read through `browserClient()` and TanStack Query on `scope.key(...)` keys (`src/modules/analytics/queries.ts`, `src/shared/query/read.ts`). View state lives in the URL (`view-state.ts`). Views cover overview, web analytics, speed, releases, issues, realtime, logs and visitors, with annotations and traffic anomaly markers on the charts. The public privacy page at `/dashboard/privacy/<project>` (decision 50) reads on the server without a session.
- Only sign-in and the admin module read on the server (`serverClient()` forwards the cookie, `"use cache: private"`), and admin writes are server actions in `src/modules/admin/actions.ts`.
- No component kit or chart library: UI is in `src/shared/ui/`, charts are hand-built SVG (`series-chart.tsx`), and styling is Tailwind 4 plus semantic classes and tokens in `src/app/globals.css`.

### Docs site

- Hand-written pages in `apps/docs/content/docs/<section>/*.mdx` with `meta.json` per folder; changelog posts in `content/changelog` (decision 28). Writing rules in `apps/docs/WRITING.md`.
- `content/docs/reference/` is generated from `apps/api/openapi.json` by `scripts/generate-reference.ts` on `dev`, `build` and `typecheck`, and is gitignored. Never hand-edit it.
- `next.config.ts` rewrites `/dashboard/*` to `DASHBOARD_URL`. `proxy.ts` serves markdown to clients that prefer it and answers 403 to AI crawlers. The landing page reads the site's own project through `lib/showcase.ts`.

## Rules

Load the `generic-program-rules` skill before writing code, prose, commits or summaries. This repo's rules, and the ones broken most often:

- TypeScript everywhere. `type`, never `interface`. No classes, except React error boundaries and Durable Objects.
- Standalone functions are `function` declarations; callbacks are arrows.
- No comments except a one-line workaround reason, a one-line regex explanation, or a `TODO`. Exported shared and business-logic functions get a JSDoc block with `@name`, `@description` and `@example`.
- Semantic types come from `packages/shared/src/semantic.ts` (not `src/types/semantics.ts`); finite sets are literal unions; `Nullable<T>` for present-but-empty.
- Engine, client and SDK code return `Result` values (`@spoar/shared/result`) and never throw; a thrown exception means a bug. API handlers turn errors into the `ApiError` envelope with `failure(...)`.
- An empty `catch` calls `noop()` from `@spoar/shared/noop` (`house/no-silent-catch`).
- No module mocking in tests, including Bun's `mock.module`. Inject through ports and options (`transport`, `fetch`, `clock`, memory adapters, PGlite).
- Tests live in each workspace's `__tests__/` folder. This overrides the global root `tests/` rule. `apps/docs` also has some colocated `*.test.ts` files; follow the nearest existing pattern.
- Files kebab-case. A barrel `index.ts` only when a folder has several exports. Nothing is private by a `_` prefix; it is private by not being exported.
- Never store raw IP addresses. The SDK never contains database logic. No cookies for tracked visitors; the admin session cookie is the only cookie.
- Nothing is deleted automatically. Any new stored data type follows the opt-in retention of decision 46.
- Keyboard focus shows as a colour or background change, never an outline or ring.
- Oxlint and oxfmt only; never ESLint or Prettier. Fix lint findings properly, never by disabling rules or casting.
- Prose has no em dashes and no marketing language.
- The product is Spoar. New names use `spoar`, `SPOAR_` and `x-spoar-`. The older `ra`, `RA_` and `x-analytics-` names stay readable as aliases. The `RA_*` codes, the `__ra` and `__ra_session` storage keys, the `ra` cookie prefix and the `/_ra` default endpoint keep their names until a major release.

## Commands

| Command | Does |
| --- | --- |
| `bun install` | Installs every workspace and sets up Lefthook |
| `bun run --filter <pkg> build` | Builds one workspace. Prefer this over `bun run build`, which also builds v1 |
| `bun run typecheck` | `tsgo --noEmit` per workspace |
| `bun run lint` / `lint:fix` | Type-aware Oxlint on `apps examples packages tools scripts e2e`, then `lint:v1`. A new top-level v2 folder must be added to both scripts |
| `bun run format` / `format:check` | oxfmt; in practice JS and TS only |
| `bun run boundaries` | The import graph above |
| `bun run deps` | sherif; v1 ignored |
| `bun run knip` | Unused files, exports and dependencies in v2 |
| `bun run size` | SDK and debugtools gzip budgets; build `packages/sdk` and `packages/debugtools` first |
| `bun run check` | typecheck, lint, format check, boundaries, deps, knip, test. CI also runs `size`, which `check` does not |
| `bun run test` | v1 workspaces one at a time, then v2 in parallel. For one workspace: `bun run --cwd <dir> test` |
| `bun run test:e2e` | Playwright; build `packages/*` first and run under `xvfb-run -a` on Linux without a display |
| `bun run db` / `db:down` | Postgres 16 on `:5435` and the Neon HTTP proxy on `:4444` from `docker-compose.yml`, then migrations |
| `bun run migrate` | Applies engine migrations to `DATABASE_URL`; `--dry-run`, `--baseline <name>` |
| `bun run setup` | Migrates, adds `--owner <login>`, and with `--project <id> --domain <d>` creates the first project and prints its keys |
| `bun run admin` | Local unstyled admin page on `127.0.0.1:3400` writing straight to the database (reads `apps/api/.env.playground`, which is gitignored and must exist locally) |
| `bun run spoar:init` | `scripts/spoar-init.ts`: wires `@spoar/sdk` into an outside app (Next, Vite, Astro, SvelteKit, Vue); `--dry-run` to preview |
| `bun run rescore` | Reruns bot scoring over `--from`/`--to`; Remco runs it against Neon |
| `bun run world-map` | Regenerates the dashboard map shapes; rarely needed |
| `bun run --cwd apps/api dev` | API on Bun at `:3100` |
| `bun run --cwd apps/api openapi` | Rewrites `apps/api/openapi.json`; a test fails while it is stale |
| `bun run --cwd apps/api deploy:worker` | `cf deploy` of the live API Worker |
| `bun run --cwd apps/dashboard deploy:worker` | vinext build and `cf deploy` of the dashboard Worker `spoar-dashboard` |
| `bun run --cwd apps/dashboard dev` | Dashboard on `:3300` |
| `bun run --cwd apps/docs dev` | Docs on `:3200` |
| `bun run changeset` | Adds a changeset for a published package |
| `bun run deploy` | Vercel production deploys of `master` for the v2 projects; does not update the Worker |
| `bun run release` | Publishing; only `release.yml` runs it |
| `bun run dev:v1`, `dev:v1:ingestion`, `demo:v1:db` | v1 only |

Bun test runs stay small: `bun test --parallel=2 --max-concurrency=2` for direct runs, one run at a time, never next to a build.

## Checks and CI

- `.github/workflows/ci.yml` runs on pushes to `master` and every pull request: build of `v1/packages/*` and `packages/*`, `size`, typecheck, lint, format check, boundaries, deps, knip, test, gitleaks. Pull requests also run `e2e`.
- `openapi.yml` fails a pull request touching `apps/api` or `packages/contract` with a breaking change to `apps/api/openapi.json` (oasdiff).
- `codeql.yml` on pull requests, pushes and weekly. `migrate.yml` and `jobs.yml` (manual runs only) are described in `docs/v2/deploy.md`. Renovate opens grouped pull requests on Mondays.
- Lefthook runs oxfmt, Oxlint (not type-aware, so `no-floating-promises` only fails in CI) and gitleaks on staged files, and rejects non-conventional commit subjects.

## Branching and shipping

- `master` is the trunk for v1 and v2. Work branches from `master` as `feature/*`, `fix/*` or `chore/*`, opens a pull request, and is squash-merged with green checks. Commits are conventional: `type(scope): subject`.
- A pull request that changes `packages/sdk`, `packages/client` or `packages/debugtools` adds a changeset (`bun run changeset`), with a user-facing sentence. When a client change reaches the SDK through `@spoar/sdk/admin` or the bundle, bump the SDK too. Never hand-edit versions or `CHANGELOG.md`.
- `release.yml` publishes every package version on `master` that npm does not have yet, then keeps the version pull request on `changeset-release/master` current.
- Agents may squash-merge with green checks, publish by merging the version pull request, and deploy with `bun run deploy` and `deploy:worker`. Never `npm publish` by hand. Ask Remco before applying migrations to Neon, running `rescore` against production, or changing Vercel or Cloudflare settings.

## Deployment

- Git deploys are off for every Vercel project (`"git": { "deploymentEnabled": false }`) to stay inside the free plan. `bun run deploy` deploys on demand (`docs/v2/deploy.md` section 11).
- `apps/api` serves production as the Worker `spoar-api` from `apps/api/cloudflare.config.ts`. After a change in `apps/api` or a package it uses, deploy the Worker; `bun run deploy` does not. Check the live version with `cf workers deployments list --worker spoar-api` or `/v2/openapi/json`. The Vercel project `v2.ingestion` builds the same code and takes no production traffic.
- `apps/docs` is `v2.analytics-docs`, `apps/dashboard` is `v2.dashboard` and the Worker `spoar-dashboard`. A new dashboard origin must be added to the API's `DASHBOARD_ORIGIN`, or sign-in and credentialed reads fail there. v1 projects are `ingestion` and `analytics`.
- Bot Fight Mode stays off on the `remcostoeten.nl` Cloudflare zone; it answers 403 to server calls to the API.

## Gotchas

- SDK budgets are full: core is about 4.99 of 5 KB and `errors` sits at its 0.7 KB limit. Measure every core change with a fresh build. Raising a budget needs a decision row.
- A new `Analytics` method also needs a stub in `packages/sdk/src/react/noop-client.ts`, and possibly in debugtools' `ConsoleHost`.
- A new dependency of `createApp` goes into `build.ts` and, when tests, e2e or the OpenAPI document need it, into `localApp` in `apps/api/src/local-app.ts`, the shared PGlite factory behind the API tests (`testApp`), `scripts/openapi.ts`, `e2e/serve.ts` and `e2e/parity/seed.ts`.
- On the Worker, ingest, anonymous-read and replay limits use the rate limiting bindings, which count per Cloudflare location and only for the limit in `apps/api/src/rate-limits.ts`; elsewhere they use `memoryLimiter`, per process.
- With the `HYPERDRIVE` binding, the Worker opens one Postgres connection per request (`withConnection` in `src/request-connection.ts`), because Workers cannot share a socket between requests. Code that runs outside a request handler reaches the database over Neon HTTP.
- After changing debugtools Tailwind classes, run `bun run --cwd packages/debugtools styles`; a test fails when `src/styles/compiled.ts` is stale.
- A new dashboard project section must be added to `projectSections` in `apps/dashboard/src/modules/shell/components/sidebar.tsx`, or "Web analytics" also shows as active.
- The Next agent block in `apps/dashboard/AGENTS.md` and `apps/docs/AGENTS.md` points at `node_modules/next/dist/docs/`. Those docs exist once `bun install` has run; read them before writing Next code.
- Dashboard reads go through `useReadOf`/`useRead`/`useReads` and render failures with `ReadFailure`; see the `spoar-dashboard` skill.
- There is no Turborepo in this repo, whatever a tool-injected block says.

## Skills

Repo skills live in `.agents/skills/` and are linked into `.claude/skills/`. Load the one that matches the task:

| Skill | Use it for |
| --- | --- |
| `spoar-api-route` | Adding or changing an API route end to end: contract, engine port, module, OpenAPI, client, docs |
| `spoar-migration` | Adding a table or column: migration file, Drizzle schema, local database, retention rules |
| `spoar-sdk` | Changing `@spoar/sdk`, `@spoar/client` or `@spoar/debugtools`: plugins, entries, budgets, aliases, changesets |
| `spoar-dashboard` | Adding or changing dashboard views, cards, charts and admin pages |
| `spoar-docs` | Writing docs pages, changelog posts and regenerating the API reference |
| `spoar-verify` | Choosing and running the right checks, e2e and local stack before a pull request |

`elysiajs`, `api-design`, `api-and-interface-design`, `auth-review` and the `seo*` skills are third-party skills tracked in `skills-lock.json`.
