# Spoar v2 plan

Sep 27, 2026 · @Remco

Rebuild the SDK as `@spoar/sdk@2` on a versioned contract, `POST /v2/events`, served by a new Elysia API built on one reusable engine. The API also owns reads, sign-in, OpenAPI docs, bot scoring, speed insights and error tracking. Projects stay public by default and can be made private. The Hono ingestion keeps serving `/e` for 1.x clients until they are gone.

This file is the plan. The API reference has every route with full examples.

## Decisions needed

Rows marked Settled are decided; the rest are open with a recommended default, and the whole plan assumes those defaults. Changing one mostly affects the sections named in the last column.

| # | Decision | Status | Choice | Affects |
| --- | --- | --- | --- | --- |
| 1 | Path version | Settled | `/v2`; the unversioned `/e` counts as v1. After 2.0, path and package versions move independently | REST API |
| 2 | Project visibility | Settled | Projects are `public` by default, like the dashboard today, and can be switched to `private` | Access and sign-in |
| 3 | Lint baseline | Settled | The Skriuw lint rulebook, Oxlint 1.85.0 and oxfmt 0.70.0 | Linting and formatting |
| 4 | Where the new API lives | Open, default | Elysia service in `apps/api` for ingest, reads and sign-in, on the shared engine. Fallback if the Vercel spike fails: `/v2` routes on Hono with oRPC | Architecture, Phases |
| 5 | Package name | Decided | `@spoar/sdk@2.0.0`, a new package under the Spoar scope, ESM only | SDK API shape, Build |
| 6 | What a project is | Open, default | A config row owned by you: visibility, origins, keys, retention. Not a tenant | Storage, REST API |
| 7 | Visitor-level data on public projects | Open, default | Admin-only unless a project turns on `publicVisitorData`; default off | Access and sign-in |
| 8 | Admin sign-in | Open, default | GitHub OAuth in the API through Better Auth with the `dashboard_users` allowlist and an admin-only session cookie. Reads the repo's no-cookies rule as covering tracked visitors only | Access and sign-in |
| 9 | Event names | Open, default | One `name` field with snake\_case built-ins; ingest maps them onto legacy `type` and `meta.eventName` during the transition | Envelope, Storage |
| 10 | Contract schema library | Open, default | TypeBox; the SDK imports only its types | Contract, Build |
| 11 | Indentation | Settled | Adopt Skriuw's oxfmt defaults and reformat the repo once in the phase 0 lint PR, instead of keeping tabs | Linting and formatting |
| 12 | Patch 1.x first | Settled | No. 1.x is frozen and gets no more releases; the web vitals and own-traffic fixes ship with 2.0 | Phases |
| 13 | Branching | Settled | Trunk on master: v1 in `v1/`, v2 at the root, epics squash-merge into master | Branching, Phases |
| 14 | Who runs this | Settled | Models 1 and 2: you self-host, and others can self-host their own copy. A hosted service stays a note for later | Who runs this |
| 15 | Roles and SQL access | Open, default | Better Auth organizations with owner, admin, analyst and viewer roles; SQL for owner, admin, analyst and sql-scoped tokens only, every run logged | Access and sign-in |
| 16 | Alerts | Settled | A plugin, `alerts({ channels: [mail(), webhook(), discord()] })`, in the API's `analytics.config.ts`; each channel optional, mail over our own SMTP client or Resend with no outside dependencies, credentials only in the environment; targets per project set with `sync` through `/v2/projects/:project/alerts` and the SDK's `/admin` module; a delivery queue with a configurable retry policy (default 5 attempts, exponential, 24 hours). See [alerts.md](alerts.md) | Errors, REST API, SDK API shape |
| 17 | Product scope | Settled, amended 22 November 2026 | v2 serves reach, traffic sources, app performance and, for solo developers with little traffic, how people use their apps: autocapture, actions, insights and boards, session replay and LLM observability (decisions 40 to 45). Goals, funnels, experiment statistics, feature flags, click heatmaps, surveys and data pipelines are not planned; what is already built stays. See [Product focus](#product-focus) | Product focus, Phases |
| 18 | Dev widget | Retired, 11 October 2026 | Shipped as `@spoar/devtools`, separate from `@spoar/sdk`. It was lazy-loaded after an admin bootstrap (`GET /v2/widget/session`) and rendered in a Shadow DOM with Tailwind compiled at build time, so visitors never downloaded it and the SDK size budgets stayed untouched. `@spoar/debugtools` replaced it (decision 31); the bootstrap, Shadow DOM and build-time Tailwind carry over | SDK API shape, Build |
| 20 | Read client | Settled, 7 October 2026 | `@spoar/client` is the typed client for every read and admin route: one immutable chainable scope (`period`, `between`, `traffic`, `human`, `environment`, `where`, `exclude`) ending in a method named after the route, typed by `contract` (metrics, dimensions and filters as literal unions), returning `Result` values. The dashboard and scripts use it instead of Eden Treaty; `@spoar/sdk/admin` is a shim over it | REST API, Engine and modules |
| 21 | Setup page | Retired, 10 October 2026 | Until the dashboard (E4.5) existed, the API served a setup page at `/v2/setup` for sign-in, projects and keys. Since the dashboard's admin module replaced it, `GET /v2/setup` redirects to `<DASHBOARD_ORIGIN>/dashboard/admin/projects`, or answers 404 without `DASHBOARD_ORIGIN`; projects on a fresh install come from `bun run setup` | Access and sign-in, REST API |
| 22 | Example dashboard | Settled, 8 October 2026 | An example dashboard lives in `examples/dashboard`, built on `@spoar/client` and `@spoar/sdk` with plain styling and no design opinions. It is a reference for people reading the API, not the v2 dashboard; E4.5 stays on hold for Remco's design and later reuses its seeded dataset for parity tests | REST API, Phases |
| 23 | Dashboard admin module first | Settled, 8 October 2026 | `apps/dashboard` starts on Next with the admin module only: sign-in through the API, the project list, creating a project, its settings and key rotation, and API tokens. Server components read through `@spoar/client` with the session cookie forwarded; every change is a server action. The analytics views (E4.5) still wait for Remco's design, and the setup page stays until the dashboard is deployed (decision 21) | Access and sign-in, Phases |
| 24 | Dashboard design and URL | Settled, 9 October 2026 | E4.5 follows Cloudflare's Web Analytics layout: a sidebar with a project switcher, a home page listing projects with their last 24 hours, and per project a metric rail (visitors, pageviews, sessions, bounce rate, visit duration) beside one panel with filters, a time range, a summary chart split by a dimension and top lists that filter on click. The view lives in the URL. `apps/dashboard` keeps its own Vercel project with `basePath: "/dashboard"`, and `apps/docs` rewrites `/dashboard` to it, so the dashboard and sign-in sit on the landing domain; the API's `DASHBOARD_ORIGIN` is the landing origin | Access and sign-in, Phases |
| 19 | Publishing `@spoar/contract` | Settled, 4 October 2026 | Private and never published. `@spoar/sdk` bundles it through tsdown `noExternal` and list it under `devDependencies`. It only exists to share types and validation between the SDK and the API, and a second package would mean a second install and a second version to keep in step. Replaces "published so other projects can type against the API" in Build process | Monorepo structure, Build, Branching |
| 26 | Dashboard query layer | Settled, 8 October 2026 | `@spoar/client` stays stateless: one request per call, no cache. Every scope has `key(route, ...args)`, a serialisable key of the project, the route, the sorted query and the route arguments. The dashboard caches, dedupes, polls and invalidates in client components with TanStack Query on those keys; server components keep reading through `@spoar/client` directly. A framework-free `watch()` store is not built now and can be added later on the same keys | REST API, Phases |
| 25 | Tools on the landing page | Settled, 10 October 2026 | The docs homepage carries a tools section: a read-only SQL console over this site's own project and links to the dashboard, the query page and the SQL guide. The console runs six preset aggregate queries chosen from a list, never SQL a visitor typed, because SQL stays closed to anonymous callers (Who can run SQL). The docs server holds `SPOAR_SQL_TOKEN`, a `sql` token listing the docs project, runs each preset over the showcase window and caches the answer for an hour, so visitors share one run per preset and the page is rebuilt at most once an hour (a minute until 11 November 2026, which rebuilt the landing page on nearly every visit). Without the variable the section is left out. Free-text SQL stays on the query page with the visitor's own token | REST API, Access and sign-in |
| 27 | Build-a-dashboard tutorial | Settled, 10 October 2026 | The docs carry a tutorial under `/docs/tutorial` that builds `examples/dashboard` in seven steps, from a new project and its keys to tracking with `@spoar/sdk`, reading with `@spoar/client`, filters in the URL and a live view. Each page renders the files that step changes as a diff against the step before with `@pierre/diffs`, highlighted on the server. Steps 1 to 6 are typechecked snapshot folders in `examples/dashboard/steps`, and step 7 is the example itself, so the tutorial cannot drift from the code. The read steps show this site's own project over the showcase window through the cached public reads the landing page uses; a failed read leaves the panel out | REST API, Phases |
| 28 | Changelog posts | Settled, 11 October 2026 | The docs site carries `/changelog`: hand-written posts about changes users will notice, one MDX file per post in `apps/docs/content/changelog` with a title, description, date, label (`release`, `feature`, `improvement` or `fix`), an optional hero image under `public/images` and an optional docs link. The index lists posts newest first with the date and ISO week; each post page shows the hero image, the body and links to its docs and the package changelog. `/docs/changelog` stays the complete record per package version from the changesets; posts sit on top of it and never replace it | Docs site |
| 29 | Periods end at the current hour | Settled, 11 October 2026 | Without `from` and `to`, a `period` read covers the given span ending at the start of the current UTC hour, the rule `24h` already used. Today's traffic shows in `stats`, `timeseries` and breakdowns within the hour, every caller in the same hour reads the same window, and each response echoes the resolved `range`. A `day` series therefore has a partial first and last bucket; reads that need whole calendar days pass `from` and `to`. Jobs and rollups keep working on whole UTC days. |
| 30 | Debug console | Settled, 10 October 2026 | `@spoar/debugtools` is an admin widget, first built next to `@spoar/devtools`, in the layout of Axiom's query console: a tab bar, a toolbar, a query editor, a dataset library and an agent pane. It ships as its own package with its own loader under 1 KB gzip that calls `GET /v2/widget/session` and imports the console only on a 200, renders in a Shadow DOM root, and opens from a launcher pill or Ctrl+Shift+K. Each section (tab bar, toolbar, editor, results bar, dataset library, recent queries, agent pane) can be turned off through a `sections` option; the agent pane is off by default until it has a use. Styles are Tailwind v4 compiled at build time with the `spc` prefix, as in decision 18. It runs on fixture data until a later step wires real data in. It replaces `@spoar/devtools` (decision 31) | Dev widget (18), Build, Releases |
| 31 | Debugtools replaces devtools | Settled, 11 October 2026 | `@spoar/debugtools` replaces `@spoar/devtools`. `packages/devtools`, its docs page, its e2e spec and its size budget are removed from the repo, and the playground mounts the debug console instead. The API's widget routes stay, since the debugtools loader calls `GET /v2/widget/session`. Whether to deprecate `@spoar/devtools` on npm is Remco's call | Dev widget (18), Debug console (30), Build, Releases |
| 32 | Debug console on real data | Settled, 11 October 2026 | The debug console runs SQL against the project through `@spoar/client`: the editor is editable and runs `POST /v2/projects/:project/query` over the toolbar's time range bound as `:from` and `:to`, the results bar shows the rows, the dataset library lists the views and columns from `GET /v2/query/schema`, and recent queries come from `GET /v2/queries/history` and the saved queries. On a customer site it authenticates with the `wt_` widget token from `GET /v2/widget/session` and fetches a new one before it expires; in the dashboard it sends the session cookie. Widget tokens may run SQL on their one project when `sqlEnabled` is on, since only a project admin can mint one. SQL ships first; an Axiom-style pipeline language compiled to SQL can follow behind a toggle and needs its own row. The scripted playback on fixture data stays for the docs | Who can run SQL, Debug console (30), Dev widget (18) |
| 33 | Debug console panel | Settled, 11 October 2026 | The console opens as a panel docked to the bottom of the page like a terminal, resizable by dragging its top edge. Its title bar has buttons to maximise it to the viewport, pop it out as a free-floating window that drags by its title bar and resizes from its corner, dock it back and close it. Mode, height, position and size are remembered per browser. The same panel serves customer sites and the dashboard, where it opens on every project page for that project | Debug console (30, 32), Dashboard |
| 34 | API on Cloudflare Workers | Settled, 17 October 2026 | The API also runs as a Cloudflare Worker from `apps/api/src/worker.ts` through Elysia's Cloudflare adapter, because Vercel's Hobby limits paused the team on Active CPU. Geo comes from the request's `cf` location instead of the MaxMind files, which do not fit a Worker, so events forwarded by a proxy get no location. The `live` WebSocket is off on the Worker; the long-poll and HTTP realtime routes cover it. The Vercel entry in `src/index.ts` keeps working | Where the new API lives (4), Realtime |
| 35 | Debug console gated in the SDK | Proposed, 20 October 2026 | `<Analytics debugConsole />` in `@spoar/sdk/next` replaces mounting `@spoar/debugtools` on a site, because the loader of decision 30 sent `GET /v2/widget/session` on every page view of every visitor. The prop is off by default; when set, `./next` lazily loads a gate of about 0.8 KB that adds a Ctrl+Shift+K (Cmd+Shift+K) listener and reads two storage keys, and sends nothing. The shortcut opens `GET /v2/widget/connect?origin=` in a popup on the API's own origin, where the `.remcostoeten.nl` session cookie is first party on any site, so the console works on other domains such as skriuw.com and doradb.app. The popup runs the widget bootstrap's checks for that origin and posts the `wt_` token to `window.opener` with the site origin as `targetOrigin`. The grant stays in `sessionStorage` for the tab and marks the browser in `localStorage`; only a marked browser calls `GET /v2/widget/session` on page load, and a refusal unmarks it. A new project switch `debugConsole` (off by default, migration 0036) must be on, else `403 FORBIDDEN` with that reason, so the error code enum public clients match on stays the same; `GET /v2/widget/session` checks the session cookie before any database read and its CORS lookup is skipped without the cookie. `@spoar/sdk` depends on `@spoar/debugtools` for its new `./gate` entry, which downloads only after a grant. The API is `debugConsole={{ api }}`, else the origin of an absolute `endpoint`, else the hosted API, since the `/_ra` proxy never sees the cookie. Budgets: `./next` goes from 1 KB to 1.15 KB for the lazy import, which every `<Analytics>` pays; `@spoar/debugtools/gate` gets 1.25 KB | Debug console (30, 32), SDK API shape, Build |
| 36 | Members | Settled, 13 October 2026 | The owner manages who may sign in from the dashboard (`/dashboard/admin/members`) and `/v2/members`: list, add, change role and projects, remove, and `GET /v2/members/lookup/:login`. Adding checks the login against GitHub's `GET /users/{login}` from the API (`GITHUB_TOKEN` raises the 60 an hour limit when set), refuses unknown logins and organizations, and stores GitHub's casing and numeric id on the `dashboard_users` entry together with the role (`admin`, `analyst` or `viewer`, never `owner`) and projects that apply from the first sign-in. Sign-in admits an entry only when the profile's id matches; an entry without an id takes the id of its first sign-in. Changing a role or projects updates the entry and the signed-in account; removing deletes the entry, the account and its sessions. The owner cannot be changed or removed, and only the owner may call these routes. Migration 0037 | Access and sign-in, REST API |
| 37 | Key check | Settled, 24 October 2026 | A project admin can check a project's keys from the dashboard (`GET /v2/projects/:project/keys`, `POST /v2/projects/:project/keys/check`). The public key counts as connected when the ingest log holds accepted events since it was generated, within the last 7 days. The secret key is stored only as a hash, so it is verified only when the admin pastes it into the check, compared by hash and never stored; otherwise it reads not tested. The project shows when each key was generated, the last result and when it ran, a Recheck button, and a first-check button before any check. Rotating a key stamps its generation time and clears the stored result. Migration 0038 | Access and sign-in, REST API |
| 38 | MCP server | Settled, 1 November 2026 | `POST /v2/mcp` is a stateless Model Context Protocol server over Streamable HTTP, authenticated with the same API tokens as the REST routes. Which tools a client sees follows the token's scope: every scope gets the reads, `sql` adds SQL, `admin` adds the project, origin, key and token writes and the SEO reads of decision 52. Each tool forwards to the matching route with the caller's own token, so access is judged once, by the route. There is no delete tool; removing a project stays with the owner in the dashboard. The server never reads or writes files: the `setup` prompt tells the agent which env file and proxy to write, and the secret key passes through the agent once, as it does when copied from the dashboard | REST API, Access and sign-in, Other ways to use the data |
| 39 | Console in context | Settled, 1 November 2026 | On a customer site the debug console answers questions about the page and the browser in front of the admin instead of opening on SQL. It has a **This page** tab (visitors, pageviews, bounce rate, referrers, Web Vitals and issues for the current path, with an overlay that pins click counts on `data-spoar-click` elements), a **My events** tab (each event this tab sent, accepted, rejected with its code or dropped with its reason, plus the project's recent server-side rejects), a **Count my visits** switch over the SDK's opt-out and an **Annotate** form that adds a chart annotation. `<Analytics debugConsole />` hands its client to the console as `host`, and the SDK passes the rejected event to `error` listeners as a third argument, so the core budget stays at 5 KB. The widget token may create annotations on its one project; changing and deleting them stays admin. SQL becomes an opt-in `tabs` entry, which the dashboard keeps. Replaces the SQL-first layout of decisions 30 and 32 | Debug console (30, 32, 33, 35), SDK API shape, REST API |
| 40 | Project feature switches | Settled, 22 November 2026 | Every feature from decisions 41 to 45 is off by default and switched on per project. These are project settings, not a feature-flag system. A feature's own ingest route answers 403 while it is off, so its client stops. Events of a switched-off feature in the shared batch are rejected one by one and never fail the batch. A `sendBeacon` on unload cannot read the response, so the stop applies from the next page | Storage, REST API |
| 41 | Autocapture | Settled, 22 November 2026; amended 27 December 2026 | An `autocapture()` plugin in `@spoar/sdk/plugins` records clicks and submits by default; `change`, `rage` and `dead` are opt-in per kind, with `dead` built last in the epic. It never records input values, and token-like path segments in `href` are redacted. It has its own 1.25 KB min+gzip budget, like `errors` and `speedInsights` have their own. Amended 27 December 2026: `dead` clicks are detected by a second chunk that loads only when the kind is on, budgeted on its own at 0.6 KB, and loading it raises the plugin's budget to 1.5 KB | SDK API shape, Build |
| 42 | Actions | Settled, 22 November 2026 | Named definitions over stored events, made after the fact and compiled to SQL at read time. `action` becomes a dimension and a filter, and an action can trigger an alert | Storage, REST API |
| 43 | Insights and boards | Settled, 22 November 2026 | An insight is a saved read over the existing routes, including the existing `stickiness` and `lifecycle` reads. SQL insights cannot go on a public board. Boards are ordered lists of insights, and a project can mark one as its public dashboard. Everything is computed at read time | Storage, REST API |
| 44 | LLM observability | Settled, 22 November 2026; amended 12 December 2026 | BYOK means the provider key never leaves the user's app. Spoar records telemetry of the app's own LLM calls, with no proxy or gateway. It ships as the entry `@spoar/sdk/llm`, not a separate package: `observeLlm` is middleware for the AI SDK 7 and up, the only wrapper for now. Prompts and responses are not captured. Each call is an `llm_generation` event in `events` without a table of its own, accepted only with the secret key and while `llm_enabled` is on. Ingest stores `costUsd` with the event from `packages/engine/src/llm/prices.json`, which `bun run llm-prices` refreshes from models.dev, so a later price change does not rewrite past spend, and a model without a known price has no cost. Spend is never public, also on a public project. An "ask your analytics" assistant is not part of this decision and would need its own epic | SDK API shape, Storage |
| 45 | Session replay | Settled, 22 November 2026; amended 26 November and 12 December 2026 | The entry `@spoar/sdk/replay`, not a separate package, lazy-loads `@rrweb/record`, an optional peer dependency, and records only when the app uses the plugin, the project switch `projects.replay_enabled` is on (off by default), the visitor gave consent with `consent.grant()` and neither Do Not Track nor Global Privacy Control is set. Form values are always masked; page text is masked unless `maskAllText: false`, and `data-spoar-unmask` shows a marked subtree while masking is on. URLs lose their query and hash, and links their token-like parts. Image paths keep theirs, because build hashes look like tokens, and stylesheet links are left whole. A chunk is at most 1 MB, since the first snapshot of a real page does not fit the 64 KB of a beacon. Chunks go to `POST /v2/replay/:session/:seq`, or through the proxy, with a limit per session and a daily size per project (`REPLAY_DAILY_MB`, 200 by default). Recordings go to a private R2 bucket through the Worker's `REPLAY_BUCKET` binding, with one `replay_chunks` row per chunk in Postgres; without the binding the routes answer 503 and the dashboard hides the switch. An S3-compatible adapter for other hosts is not built. The dashboard reads chunks through an authorized API route, never through signed URLs. Admins can delete one recording. `cleanup` deletes recordings under decision 46 and those of deleted projects. Replays are visitor-level data and never public | SDK API shape, Storage, REST API |
| 46 | Opt-in data retention | Settled, 22 November 2026 | Nothing is deleted automatically unless an admin turns it on per project. `projects.retention_enabled` (boolean, default false, migration 0043) is the switch, and `retention_days` stays an integer, NOT NULL, default 90. The migration is additive: when it first adds the column it turns the switch on only for projects whose `retention_days` is not 90, since an admin chose those values, and a rerun changes nothing. With the switch off a project keeps its events, sessions, speed rows, logs and alert deliveries; with it on, `cleanup` and `rollup` permanently delete that project's rows older than `retention_days`. Sending `retentionDays` alone never turns deletion on. The only other job deletions are rate limit rows, expired widget tokens and the rows of projects an admin deleted. The nightly `rollup` and `cleanup` schedule stays off until the migration is applied and `v2.ingestion` and `v2.dashboard` are deployed | Storage, REST API, Speed |
| 47 | Traffic anomalies | Settled, 6 December 2026 | The daily `rollup` job checks the previous UTC day's human, production visitors and pageviews per project against a weekday-aware median and MAD baseline, explains each anomaly by the dimension values that account for most of the change plus the change in bot share, and stores it in `traffic_anomalies`. Read like aggregate reads, dismissed and restored by admins, and sent as the opt-in `traffic.anomaly` alert event. Daily only; no hourly detection or forecasting. Design in [Traffic anomalies](#traffic-anomalies) | Storage, REST API, Alerts |
| 48 | Analytics per release | Settled, 6 December 2026 | `release` comes from the config or, in the `next` and `server` entries, from well-known build variables. `web_vitals` gets a nullable `release`. Release rows and comparisons are derived at read time from events and raw vitals. Release annotations are created automatically when a release is first seen and by a deploy hook, tagged `source: "auto"`. An opt-in `release.regression` alert compares a release with the one before it. No source maps or git provider integrations. Design in [Releases](#releases) | SDK API shape, Storage, REST API, Speed, Alerts |
| 49 | Event schema check | Retired, 6 December 2026 | The `@spoar/cli` package was removed because it was not needed; the event catalog route stays for the MCP `event_catalog` tool and the read client. Originally: a new public package `@spoar/cli` with a `spoar` binary reads the app's `EventMap` type with the app's own TypeScript and compares it with a new event catalog read route. `spoar check` reports drift by rule and severity and exits non-zero for CI. No type generation and no ingest blocking. Design in [Event schema check](#event-schema-check) | REST API, Build |
| 50 | Privacy page per project | Settled, 6 December 2026 | `projects.privacy_page`, off by default, turns on a public page and route that list facts about the project's data handling, each taken from a setting, observed data, the deployment's environment or a rule that holds for every install. Unknown facts are left out, never guessed. The page states facts and says it is not a privacy policy. Design in [Privacy page](#privacy-page) | Storage, REST API, Dashboard |
| 51 | Framework adapters | Settled, 6 December 2026 | `@spoar/sdk/vue`, `@spoar/sdk/svelte`, `@spoar/sdk/solid` and `@spoar/sdk/effect` are entries of `@spoar/sdk` with optional peer dependencies, shaped like the `react` entry, at 0.6 KB min+gzip each. No separate packages per framework. Design in [Framework adapters](#framework-adapters) | SDK API shape, Build |
| 52 | SEO section | Accepted, 12 December 2026 | Each project gets an SEO section for its admins. The site check requests the project's own public domain from the API and up to 20 pages, on demand, and stores nothing; redirects to other hosts are not followed. Search Console is read live with one read-only Google connection per API, which serves every project. The owner connects a Google account from the dashboard through Google's consent page (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`); the refresh token is stored encrypted in `google_connections`, never reaches a browser and is deleted and revoked on disconnect. `GOOGLE_SEARCH_CREDENTIALS`, a service account key or an `authorized_user` file, replaces that connection when set. Search queries are never public, also on a public project | REST API, Dashboard |
| 53 | Write tokens for deploy tools | Accepted, 16 December 2026 | API tokens get a fourth scope, `write`: everything `read` does, plus the `deploy` level (`POST /v2/projects/:project/releases`) and the `alert` level (`POST /v2/projects/:project/alerts/external`) on the projects the token lists. It never passes `admin` or SQL, so a deploy monitor such as Shiplog marks releases and reports outages on every project with one token that cannot change settings, keys or tokens. Migration `0051_add_write_scope` | Access and sign-in, REST API |
| 54 | External alerts | Accepted, 16 December 2026 | Alerts also come from outside Spoar: `POST /v2/projects/:project/alerts/external` queues an `external` alert event (`source`, `kind`, `severity`, `title`, `detail`, `url`, `key`, `occurredAt`) for the project's targets that subscribe to `external`, which none do by default, and dispatches due deliveries at once; the hourly job retries failures under the retry policy. The delivery subject is `<source>:<key>`, so a report alerts once per target, ever. This widens decision 16, whose producers were only Spoar's own signals. Webhook bodies stay `v: 1` with the new member in the `events` union; `verifyAlert` accepts it | Alerts, REST API, SDK API shape |
| 55 | Ownership transfer and audit log | Accepted, 27 December 2026 | The owner can make a member who has signed in the owner and becomes an admin of every project, in one statement, so there is always exactly one owner. Changes to members, ownership, API tokens and project keys are written to `audit_log` with the actor and the fields before and after, never a key or token value, and only the owner reads them at `GET /v2/admin/audit`. Entries are organization records: no job deletes them. Migration `0052_add_audit_log` | Access and sign-in, REST API, Storage |
| 56 | Jobs run from a Durable Object alarm | Accepted, 27 December 2026 | The account's five Cron Triggers on the free plan are taken by other Workers, so the Worker's `JobScheduler` Durable Object sets an hourly alarm at minute 7 and runs the jobs due then: `alerts` hourly, `rollup` and `cleanup` at 02:07 UTC, `crux` on Mondays at 04:07. The first request of an isolate sets the alarm when none is pending. Alerts stay hourly: a shorter interval would keep the free Neon compute awake. The class is the one exception to the no-classes rule besides React error boundaries. The build is minified (`apps/api/wrangler.config.ts`) to stay inside the startup CPU limit | Errors, Storage |
| 57 | Saved segments | Accepted, 27 December 2026 | A project stores up to 50 named filter sets, one value per dimension with `!` excluding, in `segments` (migration `0054_add_segments`). Anyone who may read the project lists them and its admins change them. A read of one project takes `segment=<name>`, which adds those filters; a filter in the query wins. Combined reads across projects take none | Storage, REST API, Dashboard |
| 58 | Insights and boards | Accepted, 27 December 2026 | Narrows decision 43. An insight stores the kind and the query parameters of the read it runs, validated with that route's parsers on save and reported as `problem` when they stop validating; a `sql` insight names a saved query. A board is up to 30 insights in order, each `half` or `full` wide. Members and tokens of the project list both; admins change them; `GET /v2/projects/:project/public-board` shows the one public board to anyone who may read the project, never a SQL insight. Migration `0055_add_insights_boards` | Storage, REST API, Dashboard |
| 59 | Share links and embeds | Accepted, 27 December 2026 | A project admin creates up to 20 share links. Each has an `sl_` token, stored as its sha256 hash in `share_links` (migration `0056_add_share_links`), that reads that one project's aggregates, private projects included, and nothing at the `detail` level or above: no visitors, sessions, events, SQL or member lists. It is rate limited like anonymous reads. `/dashboard/share/<token>` shows totals, the visitor chart and top lists without sign-in, and embeds in an iframe. Revoking stops it at once | Access and sign-in, REST API, Dashboard |
| 60 | Slack, quiet hours, resend and event webhooks | Accepted, 27 December 2026 | Widens decision 16. `slack()` is a fourth channel over Slack incoming webhooks. A target may have `quiet` hours, a UTC window in which nothing is sent and what is due waits (migration `0057_add_alert_quiet_hours`). A `failed` delivery can be queued again. Events reach a webhook through an action with the trigger `each`: one alert per matching event, at most 100 per action per run, sent by the hourly alerts job, so up to an hour late | Alerts, REST API, SDK API shape |
| 61 | Email reports and digests | Accepted, 27 December 2026 | Reports are alert events, not a separate mailer: `report.daily` over yesterday and, on Mondays, `report.weekly` over the seven days before, queued by the nightly rollup for targets that list them, on any channel. Each has visitors and pageviews with the change, visits, bounce rate and the top five pages and referrers, human production traffic, UTC days | Alerts, REST API, SDK API shape |
| 62 | LLM wrappers for the OpenAI and Anthropic clients | Accepted, 27 December 2026 | Amends decision 44. `@spoar/sdk/llm/openai` and `/llm/anthropic` wrap the official clients' `create` methods, with no dependency on them, at 1.5 and 1.25 KB budgets. Prompts and responses stay uncaptured | SDK API shape, Build |
| 63 | Replay storage on S3-compatible services | Accepted, 27 December 2026 | Amends decision 45. Without an R2 binding, `REPLAY_S3_*` variables store recordings in any S3-compatible bucket with path-style addresses, signed with Signature Version 4 in the engine, without an SDK dependency | Storage |
| 64 | Pipeline query language | Accepted, 27 December 2026 | The row decision 32 asked for. The console's SQL tab has a Pipeline mode over `events` and `pageviews` with `where`, `summarize ... by`, `project`, `order by` and `limit`, compiled in the browser to SQL over `:from` and `:to` and run through the same query route, so access, limits and history are unchanged. Unknown syntax is an error, never passed through | Debug console |
| 65 | Source maps | Accepted, 27 December 2026 | A deploy uploads each script's version 3 map for a release with the secret key, a `write` token or an admin, up to 16 MB, with `spoar sourcemaps upload` from the SDK package. Maps are gzipped in the private bucket replay uses, indexed in `source_maps` (migration `0058_add_source_maps`), and read when an issue's events are listed: in-app frames gain `original`. Frames are matched by the script's file name, so scrubbing now keeps names ending in `.js`. Without a bucket the routes answer 503. `cleanup` deletes maps under decision 46 and those of deleted projects | Errors, Storage, REST API, Build |
| 66 | Live WebSocket on the Worker | Accepted, 27 December 2026 | Amends decision 34. `GET /v2/projects/:project/live` upgrades on the Worker to one `LiveHub` Durable Object per project. The socket hibernates between messages and keeps its state as an attachment, and while anything is subscribed a 5 second alarm reads each distinct topic once from Postgres and sends what is new, so an idle project costs nothing and updates arrive within about 5 seconds. Ingest does not notify the object. Upgrades count against the read rate limit per address | Realtime |
||||||| parent of b338ef69 (feat(api): transfer ownership and keep an audit log of access changes)

One open question is not a choice between options: Elysia on Vercel. Elysia documents a Vercel integration, but runtime, cold start and MMDB bundling need a short spike in phase 1 before the API commits to it.

## Product focus

Settled on Oct 1, 2026 (decision 17) and amended on Nov 22, 2026. Analytics exists to bring more visitors to Remco's own apps and to show how far they reach, where the traffic comes from and how the apps perform. It now also shows solo developers with little traffic how people use their apps. Conversion optimization is not a goal for now.

In priority order:

1. Visitors, pages, traffic sources and realtime.
2. Bot detection.
3. Speed insights and error tracking.
4. Annotations: dated labels on the time series for releases, posts, content updates and incidents. Built in the API and the admin SDK; the v2 dashboard draws them.
5. Search Console, for search queries and impressions next to traffic.
6. Reliability, privacy and self-hosting.
7. The v2 dashboard on the v2 API, last.

All of these are built; Search Console is part of the SEO section (decision 52). Next, in order: saved segments (named filter sets reusable across reports and the public dashboard); email reports; webhooks; source maps; share links and embeds; and a Durable Object realtime hub if polling ever falls short. Each gets a decision row before work starts.

Product analytics follows as separate epics, in this order: autocapture, actions, insights and boards, LLM observability and session replay (decisions 40 to 45). The design is in [the sketch](sketch-product-analytics.md).

Not planned: goals, funnels, experiment statistics or A/B analysis, feature flags, click heatmaps, surveys and data pipelines. What already works stays and is documented as it is: the `experiments` plugin with its `experiment_exposure` event and `experiments` visitor field, the `conversion_rate` metric on `filter[event]`, and SQL over the `events` and `pageviews` views.

## Starting point

The current SDK works but has no contract, no retries and effectively only user-agent bot detection. Each row below is something v2 fixes by design, not by patching.

| Area | Today | Evidence |
| --- | --- | --- |
| API shape | 20+ free functions, each taking an `options` bag last; `trackTransaction(revenue, currency, orderId, items, options)` is positional | `packages/sdk/src/api/track.ts` |
| Event naming | Two axes: `type` (`pageview`, `event`, `click`, `error`, any string) plus `meta.eventName`; the dashboard filters on `meta->>'eventName'` in 34 places | `types/index.ts`, `apps/dashboard/src/lib/queries` |
| Typing | `meta` is an open record; no way to declare your own events and get typed props | `types/index.ts` |
| Transport | One request per event; `sendBeacon` returns true even when the server rejects, so failures are invisible; no retry beyond the `online` event | `track.ts`, `utilities/offline-queue.ts` |
| Payload | Sends `ua`, `origin`, `host` in the body although the request already carries them; the server parses the body UA, so it can be spoofed independently of the header | `track.ts`, ingestion `handlers/ingest.ts` |
| Bundle | Browser entry is 5.4 KB min+gzip, over the 5 KB budget; every observer ships whether used or not | measured from `dist/browser/index.js` |
| Bot detection | Any UA containing `Firefox/` or `Brave` returns human before other checks, so a spoofed Firefox UA always passes. The header check only runs for GET navigations, so it never fires on `POST /e`. Broad regexes like `/monitor/i`, `/rss/i`, `/bot/i` risk false positives | `ingestion/src/utilities/bot-detection.ts` |
| Bot filtering | Rollups exclude bots; the dashboard's `publicTraffic` filter does not | `utilities/rollup.ts`, `queries/filters.ts` |
| Sessions | `session_id` is unique globally, not per project | `db/schema.ts` |
| Projects | `projectId` is a free string, defaulting to the hostname; the origin allowlist is one env var for all projects | `ingest-auth.ts` |

## Architecture

One new service owns every v2 route; the pipeline code both services need moves into plain functions they import.

&#91;embedded content: v2 architecture · two services, one database\]

Where each piece lives is in the Monorepo structure section below.

## Monorepo structure

**Update, Sep 28:** Remco narrowed the v2 scope for now to the SDK, ingestion and the whole API, plus a docs site (`apps/docs`, Fumadocs) that lists every SDK method and API route, with a small SQL query page and an auth overview. The v2 dashboard (E4.5) waits for Remco's own design; when it comes, its parity tests compare each view against fixed expected values from a seeded dataset rather than running v1's queries.

**Update, Sep 27:** v1 now lives in `v1/` ([PR #23](https://github.com/remcostoeten/analytics/pull/23), on `master` since [PR #24](https://github.com/remcostoeten/analytics/pull/24)): `v1/apps/dashboard`, `v1/apps/ingestion`, `v1/packages/ingestion`, `v1/packages/sdk`, `v1/packages/typescript` and `v1/scripts/demo-db`. The tree below shows v2's folders; where it says "existing", read `v1/`. v2 never imports from `v1/`: logic is copied into the engine with its tests, and the v2 dashboard is a new `apps/dashboard`.

New code goes into the existing `apps/` and `packages/` folders, not a separate `v2/` folder, so nothing needs moving again once 1.x is gone. The SDK is rewritten in place; 2.0 publishes as `@spoar/sdk` (decision 5), while 1.x stays on npm as `@remcostoeten/analytics` and is frozen in `v1/` until v2 replaces it.

```text
analytics/
├─ apps/
│  ├─ api/                 new: v2 API on Elysia, private
│  │  ├─ src/
│  │  │  ├─ index.ts        server entry and Vercel export
│  │  │  ├─ app.ts          composes plugins and modules
│  │  │  ├─ plugins/        request-id, cors, auth, error-handler, openapi
│  │  │  └─ modules/
│  │  │     ├─ events/      route.ts, service.ts, model.ts, __tests__/
│  │  │     ├─ projects/
│  │  │     ├─ stats/
│  │  │     ├─ visitors/
│  │  │     ├─ issues/
│  │  │     ├─ tokens/
│  │  │     ├─ auth/
│  │  │     └─ admin/
│  │  └─ vercel.json
│  ├─ dashboard/           existing Next app; moves to the API in phase 4
│  └─ ingestion/           existing legacy deploy shell; removed in phase 5
├─ packages/
│  ├─ contract/            new: @spoar/contract; private, bundled into sdk
│  │  └─ src/             events.ts, errors.ts, projects.ts, stats.ts, visitors.ts, issues.ts
│  ├─ shared/              new: semantic types, Result, noop; private
│  ├─ engine/              new: @spoar/engine; private until stable
│  │  └─ src/
│  │     ├─ define.ts       defineStage, defineSignal, defineEnricher, defineDimension
│  │     ├─ pipeline.ts     the fixed stage order
│  │     ├─ stages/ signals/ enrichers/ dimensions/
│  │     ├─ ports/          EventStore, GeoLookup, RateLimiter, Hasher, Clock, Logger
│  │     ├─ adapters/       postgres, pglite, memory, maxmind
│  │     └─ db/             schema.ts and numbered SQL migrations
│  ├─ client/              @spoar/client: the typed read and admin client, a chainable scope per project
│  ├─ sdk/                 @spoar/sdk, rewritten for 2.0
│  │  └─ src/
│  │     ├─ core/           client, queue, identity, storage, consent
│  │     ├─ plugins/        pageviews, web-vitals, scroll-depth, errors, ignore-self, ...
│  │     ├─ transports/     beacon, proxy
│  │     ├─ react/  server/  proxy/
│  │     └─ internal/       shared inside the package, not exported
│  ├─ ingestion/           existing legacy pipeline; its utilities move into engine, then it is removed
│  └─ typescript/          existing shared tsconfig
├─ e2e/                    Playwright tests across SDK, API and dashboard
├─ tools/
│  └─ oxlint/              anti-slop/, house/
├─ scripts/                demo-db/, size-check.ts, openapi-diff.ts, check-boundaries.ts
├─ docs/                   inventory, roadmap, decisions/ for short decision records
├─ .github/workflows/ci.yml
├─ .oxlintrc.json  .oxfmtrc.json  lefthook.yml  .editorconfig
├─ package.json            workspaces apps/* and packages/*, catalogs
└─ AGENTS.md
```

Who may import whom, checked by `scripts/check-boundaries.ts` in CI:

| Package | May import |
| --- | --- |
| `shared` | nothing inside the repo |
| `contract` | `shared` |
| `engine` | `contract`, `shared` |
| `client` | `shared` and `contract` bundled in; types only from `contract` |
| `sdk` | `shared`, `contract` and `client` bundled in; from `contract` only types and the `limits` and `signals` constants, so no validator ships |
| `apps/api` | `engine`, `contract`, `shared` |
| `apps/dashboard` | `client`, `contract` |

Conventions for every package: `package.json`, a `tsconfig.json` extending the root `tsconfig.json`, `src/`, a README, and tests in a `__tests__/` folder next to the code they test, which is the pattern the lint overrides already match. Ingestion's current `tests/unit` and `tests/integration` move to that pattern as the code moves into `engine`. Files are kebab-case, and an `index.ts` barrel exists only where a folder has several exports.

The empty `apps/sdk-demo` folder left from the earlier cleanup gets deleted.

## Engine and modules

All logic lives in one runtime-free engine package; the API, the legacy Hono service, a backfill CLI and the tests are thin hosts around it. Every feature is a small module registered in one list, so adding bot detection rules, enrichers, report dimensions or SDK features means adding a file, not editing a pipeline.

&#91;embedded content: engine · hosts, stages, plug-in points, ports\]

Six kinds of module, one `define*` helper each:

| Kind | Where | Examples | Adding one |
| --- | --- | --- | --- |
| Stage | `engine/stages/` | parse, authorize, bot score, enrich, flags, dedupe, persist, sessions | Rare; the order is fixed in `pipeline.ts` |
| Signal | `engine/signals/` | `ua-crawler`, `asn-datacenter`, `headers-inconsistent`, `client-webdriver`, `session-velocity`, `ip-fanout` | One file plus one line in `signals/index.ts` |
| Enricher | `engine/enrichers/` | `geo`, `user-agent`, `network`, `forwarded-proxy`, `utm` | One file plus one line |
| Dimension | `engine/dimensions/` | `page`, `referrer_domain`, `country`, `browser`, `web_vital` | One file; the `breakdown` and `filter` routes pick it up with no route change |
| SDK plugin | `sdk/plugins/` | `pageviews`, `speedInsights`, `scrollDepth`, `botSignals`, `ignoreSelf`, `outboundLinks` | One file, exported from `./plugins` |
| SDK transport | `sdk/transports/` | `beacon` (direct), `proxy` (same-origin path for ad blockers) | One file |

A bot signal, the most common thing to add:

```ts
import { defineSignal } from "../define";

/**
 * @name asnDatacenter
 * @description Scores requests from hosting-provider networks, which real visitors rarely use.
 * @example
 * createEngine({ signals: [asnDatacenter] })
 */
export const asnDatacenter = defineSignal({
  name: "asn_datacenter",
  weight: 40,
  detect: (input) => HOSTING_ASNS.has(input.network.asn),
});
```

The engine, created by a host with its adapters:

```ts
const engine = createEngine({
  store: postgresStore(db),
  geo: maxmindGeo(paths),
  limiter: postgresLimiter(db),
  signals: defaultSignals,
  enrichers: defaultEnrichers,
});

const result = await engine.ingest(request);
```

An SDK plugin, using the same shape on the client:

```ts
export function ignoreSelf(): Plugin {
  return definePlugin({
    name: "ignore-self",
    setup: (client) => {
      if (readIgnoreParam()) client.storage.set("ignore", true);
      return client.beforeSend((event) => (client.storage.get("ignore") ? null : event));
    },
  });
}
```

Plugin hooks: `setup` returns a cleanup function; `beforeSend` can change or drop an event and runs in registration order; `onPage`, `onHidden` and `onConsent` react to lifecycle changes. Consent, opt-out and self-ignore are plugins too, so the core only queues and sends.

Rules that keep the modules clean:

- A module imports only `contract`, `shared` and the engine's `define` helpers, never another module. `oxlint import/no-cycle` plus a folder boundary check in CI enforce it.
- Each module is a pure function of its input and the ports it was given, so it is unit-tested alone, with a test file beside it.
- Ports are plain types (`EventStore`, `GeoLookup`, `RateLimiter`, `Hasher`, `Clock`); adapters are factory functions returning objects of functions. No classes, per the house rules.
- Every signal, enricher and dimension is listed in one `index.ts` per folder, which is also where you see and reorder everything that runs.
- The same engine re-scores history: the backfill CLI runs the bot stage over stored events after a signal changes.

The API's modules stay thin: route, model and service, where the service calls the engine. Reads work the same way: the `breakdown` service looks the dimension up in the registry and builds its SQL from the dimension's definition.

## Ok&#32;

The full method list, config options, usage in every environment, error tracking in code and the internal structure are in SDK design, which replaces the method table that used to be here. In short: `track`, `page`, `identify`, `register`, `captureError`, `captureMessage`, `scope`, `use`, `consent.*`, `optOut`/`optIn`, `reset`, `flush`, `shutdown`, `on` and `status`.

Entries:

- `.` framework-free browser core: client, pre-init queue, batching, the `beacon` transport, identity, consent, and the `pageviews` plugin. Budget 5 KB min+gzip: the first build with the full API from the SDK design tab measured 4.35 KB, and Remco raised the budget from 2.5 KB on Sep 28 rather than move methods out of the core, then to 5 KB on Sep 30 for cross-tab consent, Do Not Track, retry and body-size fixes.
- `./plugins` one export per plugin: `speedInsights`, `scrollDepth`, `engagement`, `clicks`, `outboundLinks` (including file downloads), `forms`, `errors`, `notFound`, `ignoreSelf`, `botSignals`, `experiments`. Each under 0.6 KB except `speedInsights`, which lazy-loads `web-vitals` and has a 2.5 KB budget, and `errors` at 0.7 KB, which carries breadcrumbs and scrubbing.
- `./react` `AnalyticsProvider client={analytics}`, `useAnalytics()`, `TrackClick`, `ErrorBoundary`, `useRoutePageviews` for router adapters, and `computeRoute`. Gets `"use client"`. Budget 1.5 KB.
- `./next` the Next adapter `Analytics`, which supplies `route` from `usePathname` and `useParams`. A separate entry so `./react` never imports `next/navigation`; it shares a chunk with `./react`, so both use one React context. `debugConsole` lazily loads the debug console gate (decision 35), and fills `release` from the two `NEXT_PUBLIC_*` build variables of decision 48. Gets `"use client"`. Budget 1.35 KB.
- `./server` `createServerAnalytics({ project, secret, endpoint })` with `track`, `identify`, `captureError`, batching, and `flush()`; forwards the visitor's user agent and IP from a passed request and uses `waitUntil` when the runtime has it.
- `./proxy` `createProxy({ secret, endpoint })`, a fetch-standard handler for the same-origin path, and `createPageCounter` for middleware, which counts HTML page loads as `page_request` events for the blocked-share estimate.

Build config: the browser client reads JSON from `NEXT_PUBLIC_SPOAR_CONFIG`, `PUBLIC_SPOAR_CONFIG` or `VITE_SPOAR_CONFIG`, the server client and proxy from `SPOAR_CONFIG`, each with literal `process.env` or `import.meta.env` access; explicit options win, except ones that are `undefined`.

Other options: `mode` (`auto` reads `NODE_ENV`; development logs and sends nothing unless `endpoint` is set explicitly), `debug`, `route` for adapters, and `beforeSend`. Props are limited to 25 per event, with names, keys and values up to 255 characters (2048 for `stack` and `breadcrumbs` on `error` events) and flat primitive values. The SDK cuts props to these limits, and ingest rejects an event outside them with `VALIDATION_FAILED`.

What stays: no cookies, localStorage visitor id, sessionStorage session with a 30-minute sliding window, DNT and opt-out honoured, nothing persisted without consent. Storage keys move to one `__ra` JSON key; 2.0 reads the 1.x keys once and migrates them so visitors keep their id.

## Event envelope and transport

Every request is a batch, every event has a client-made UUIDv7 id that survives retries, and the server derives anything it can see itself.

```json
{
  "v": 1,
  "sentAt": "2026-09-27T16:40:00.000Z",
  "events": [
    {
      "id": "01928c3e-7a4b-7c1d-9f00-2b7c1e5d8a11",
      "name": "pageview",
      "ts": "2026-09-27T16:39:58.412Z",
      "visitor": "8c4e...",
      "session": "f1a2...",
      "page": { "path": "/blog/x", "route": "/blog/[slug]", "referrer": "https://news.ycombinator.com/", "title": "X" },
      "props": {},
      "context": { "screen": "1440x900", "viewport": "1280x720", "tz": "Europe/Amsterdam", "lang": "nl-NL", "utm": { "source": "hn" } },
      "signals": 0
    }
  ]
}
```

- **Removed from the body**: `ua`, `origin`, `host`, `projectId`. The server takes UA and origin from headers and the project from the key, so they cannot disagree with the request.
- **`sentAt`** lets the server correct client clock skew: `ts + (receivedAt - sentAt)`. This replaces the current 2-minute and 7-day acceptance window.
- **`signals`** is a bitfield of client bot hints, described under Bot detection.
- **Batching**: events queue in memory and flush after 5 seconds, at 20 events, or on `pagehide` and `visibilitychange` to hidden. Body limit 60 KB so it fits `sendBeacon`'s 64 KB.
- **Content type**: `text/plain` with a JSON body. That is a CORS-safelisted type, so browsers skip the preflight `OPTIONS` request that `application/json` triggers cross-origin.
- **Retries**: `fetch` with `keepalive` normally, `sendBeacon` only on unload. On a network error, 429 or 5xx, retry with backoff (1 s, 4 s, 16 s, or the server's `Retry-After` capped at 16 s), then persist to the queue if consent allows. Batches waiting between retries are sent once when the page unloads. The client keeps each body under 60 KB and drops a single event over it as a 413. On 4xx, drop the batch. The same event ids are resent, so the server's unique index makes retries safe.
- **Server SDK**: `application/json` with `Authorization: Bearer sk_...`, same envelope, plus an optional `context.ua` and `context.ip` so server-side tracking can forward the original visitor's details.

## REST API

About 25 routes under `/v2` replace the 50 `?metric=` selectors and the dashboard's own auth routes. Most read views collapse into one `breakdown/:dimension` route. Every route, its access level, the query parameters and example responses are in API reference.

| Group | Routes | Who can call them |
| --- | --- | --- |
| Ingest | `POST /v2/events` | Browser with a public key from an allowed origin, or a server with a secret key |
| Aggregate reads | `stats`, `timeseries`, `breakdown/:dimension`, `paths`, `retention`, `heatmap`, `map`, `realtime` and `realtime/events` under `/v2/projects/:project` | Anyone for a public project, admin or read token for a private one |
| Visitor-level reads | `events`, `visitors`, `visitors/:visitor`, `sessions/:session/events` | Admin or read token; anyone only if the project is public and has `publicVisitorData` on |
| Project settings | `POST /v2/projects`, `PATCH /v2/projects/:project`, key rotation | Admin |
| Project list | `GET /v2/projects` | Anyone sees public projects; an admin sees all and can filter with `visibility=private` |
| Sign-in and tokens | `/v2/auth/*`, `/v2/tokens` | Public sign-in flow; token management is admin |
| Operations | `/v2/admin/metrics`, `POST /v2/admin/jobs/:job` | Admin, or the cron secret for jobs |
| Docs | `/v2/openapi`, `/v2/openapi/json`, `/v2/health` | Anyone |

Shared rules:

- Lists return `{ data, nextCursor }` with `limit` at most 100.
- Errors always return `{ error: { code, message, details? } }` with UPPER\_SNAKE codes; the full list with statuses is at the end of the API reference tab.
- A private project answers 404 to anyone without access, so its existence does not leak.
- Public aggregate reads send `Cache-Control: public, s-maxage=60` so Cloudflare absorbs repeat traffic; aggregate reads of a private project send `private, max-age=60` (`realtime` 15 seconds), and other private reads `private, no-store`. Each API instance also keeps successful aggregate answers for 60 seconds and realtime ones for 15, by path and query.
- Public reads have their own per-IP-hash rate limit, separate from ingest, counted in memory per API instance so an anonymous read does not write to the database.

The `skriuw-*` selectors and the PostHog proxy stay out of v2. Product-specific views become saved filters over `breakdown` and `events` once they are needed.

## Access and sign-in

Each kind of caller has its own credential, and only the admin needs a sign-in flow. Anonymous callers are a real, supported caller, not a fallback.

| Caller | Credential | Can do |
| --- | --- | --- |
| Anyone | none | Read public projects' aggregates, the project list, docs |
| Visitor's browser via the SDK | `X-Project-Key: pk_...` plus an Origin in the project's `allowed_origins` | Send events |
| Your server via the SDK | `Authorization: Bearer sk_...`, shown once at rotation and stored hashed | Send events, forward the visitor's UA and IP for hashing |
| You in the dashboard | Session cookie from GitHub sign-in | Everything, including private projects and settings |
| Scripts, CI, other frontends | `Authorization: Bearer at_...` API token with scope `read` or `admin` and an optional project list, stored hashed | What the scope allows |
| Vercel cron | `Authorization: Bearer CRON_SECRET` | Run rollup and cleanup |

How the dashboard signs you in:

1. **Sign in** sends the browser to the API's GitHub sign-in route under `/v2/auth`.
2. GitHub redirects back to the API. The API checks the GitHub login against the existing `dashboard_users` allowlist, stores a session, and sets an httpOnly, Secure, `SameSite=Lax` cookie scoped to `.remcostoeten.nl`, then redirects to the dashboard.
3. The dashboard's server components forward that cookie on API calls, and browser calls use `credentials: 'include'`. CORS allows credentials only for the dashboard origin; today the API reflects any origin.
4. `GET /v2/auth/session` tells the dashboard whether to show private projects, the visibility filter and admin controls. Signed out, the same dashboard renders public projects only.

So yes, sign-in needs API routes. Putting them in the API rather than the dashboard means every frontend, including a future public embed, goes through one access check. Better Auth has a documented Elysia integration (`.mount(auth.handler)`) and brings the GitHub provider and session storage, so there is no hand-written OAuth. The dashboard's current OAuth routes retire in phase 4.

The cookie needs the API and dashboard on subdomains of one site, for example `api.analytics.remcostoeten.nl` and `analytics.remcostoeten.nl`. If they ever live on different sites, the dashboard switches to an API token held server-side.

### Roles

One admin allowlist is enough for you alone, but not for letting someone else look at one project or run SQL. v2 uses Better Auth's organization plugin from the start, with a single organization for you, so roles exist without building a user system:

| Role | Scope | Can |
| --- | --- | --- |
| Owner | Organization | Everything, including members, keys, deleting projects |
| Admin | Organization or listed projects | Settings, visibility, internal-traffic marking, tokens, SQL |
| Analyst | Listed projects | All reads including visitor-level data, and SQL |
| Viewer | Listed projects | Aggregate reads only, the same as a public project shows |

API tokens get the same scopes plus one more split: `read`, `write`, `sql` and `admin`, each limited to listed projects. `write` adds marking releases and sending external alerts to `read`, for deploy tools (decision 53).

### Who can run SQL

- Only owners, admins and analysts, a token with the `sql` scope, or a debug console widget token on its one project (decision 32), and only on the projects their role lists. Never anonymous visitors, even on a public project with `publicVisitorData` on, because SQL can reach every visitor-level row.
- Each project has an `sqlEnabled` switch, on by default; off blocks SQL on it for everyone except the owner.
- Every run is logged in a `query_runs` table: who, when, which projects, the SQL, duration, rows, and whether it was blocked. Owners see all runs; everyone sees their own through `/v2/queries/history`.
- The database enforces the scope too: the API sets the caller's allowed project ids and their signature on the transaction, and the views return nothing outside a correctly signed list.

## Who runs this

The plan as written is for you running it for yourself: one deployment, one database, one organization, and projects that are yours. That leaves three possible futures, and they differ a lot in work:

| Model | What it means | Extra work |
| --- | --- | --- |
| You, self-hosted | Your sites, your Vercel and Neon, you and a few people you add | None beyond this plan |
| Others self-host their own copy | Anyone forks the repo and deploys their own API, dashboard and database; your SDK points at their endpoint | Small: a setup guide, one `.env.example`, a first-run command that creates the owner and first project, and a one-click deploy button. The SDK already takes any `endpoint` |
| Others use your hosted service | People sign up on your deployment and send their sites' data to you | Large: sign-up and email, many organizations isolated from each other, quotas and rate limits per organization, abuse protection, billing, a privacy policy and data processing agreement, backups and support. Plus the cost of storing other people's traffic |

Decided: models 1 and 2. For model 2 the plan adds a setup guide, `.env.example`, a `bun run setup` command that runs migrations and creates the owner, organization and first project, and a Vercel deploy button; that work joins epic E5.1. Organizations and roles from Better Auth, an `org_id` on `projects` and row-level security keyed on allowed project ids are built anyway, and they are what would make model 3 possible without reworking the core.

**Note for later: a hosted service (model 3).**

What could be built on top of this plan:

- Sign-up with email or GitHub, creating an organization with its first project and keys.
- An onboarding page that shows the SDK snippet and waits for the first event.
- Plans with monthly event quotas, enforced at ingest per organization, with usage shown in the dashboard.
- Billing through Stripe or Lemon Squeezy, tied to those quotas.
- Team invitations and roles, already covered by the organization plugin.
- A status page and per-organization data export and deletion.

What would need looking into first:

- Cost: storage and compute per million events on Neon and Vercel, and whether a column store such as ClickHouse or Tinybird becomes necessary at other people's volumes.
- Isolation: whether row-level security per organization is enough, or large customers need their own database or schema.
- Abuse: sign-up spam, fake ingest traffic, and public keys being reused on other sites.
- Legal: a privacy policy, a data processing agreement, where data is stored (EU), and handling deletion requests under GDPR.
- Operations: backups and restore tests, uptime monitoring, incident handling, and support.
- Rate limiting that is global rather than per serverless instance, likely Cloudflare or a Redis-backed limiter.

## OpenAPI and docs

The OpenAPI document is generated from the same TypeBox schemas that validate requests, so it cannot drift from the code.

- `@elysiajs/openapi` serves interactive docs at `/v2/openapi` and the OpenAPI 3 JSON at `/v2/openapi/json`, both public.
- Better Auth's routes are merged into the same document under an `Auth` tag, using the method the Elysia skill documents.
- Each route declares `detail.summary`, `tags` and every response status it can return, including the error envelope.
- CI exports the document on every PR, runs the api-design skill's review on it, and diffs it against the last release to flag breaking changes.
- The dashboard calls the API through `@spoar/client`, whose option and response types come from `contract`, so a breaking change fails its typecheck before it ships (decision 20).

## REST, tRPC or oRPC

Stay with REST plus OpenAPI through Elysia; neither tRPC nor oRPC adds something this project lacks.

|  | What it is | Fit here |
| --- | --- | --- |
| REST with Elysia and Eden Treaty (the plan) | Normal HTTP routes with schemas. Eden Treaty is Elysia's client: the dashboard imports the API's type and gets typed calls such as `api.v2.projects({ project }).stats.get()`, with no code generation | Plain URLs work for `sendBeacon`, curl, other languages and a public API; OpenAPI comes free; the dashboard still gets end-to-end types |
| tRPC | A TypeScript RPC library. You define procedures on the server and the client calls them as functions, using its own request format such as `/trpc/stats.get?input=...` | Types are excellent, but only for TypeScript clients in the same repo. No OpenAPI without third-party adapters, and ingest cannot use it because `sendBeacon` needs a plain POST. It would duplicate what Eden Treaty already gives |
| oRPC | A newer RPC library with the same function-call style, but contract-first and able to expose each procedure as a real HTTP route with an OpenAPI document. Runs on Hono, Elysia, Next and others | Close to what Elysia plus Eden gives. It becomes the right choice only if the Elysia spike fails and the API stays on Hono, because Hono has no Eden equivalent |

So tRPC is not worth it here, and oRPC is the fallback paired with decision 1's alternative.

## Realtime

Realtime belongs in this plan because it decides the hosting shape: serverless functions cannot hold a shared in-memory list of listeners, which is exactly why today's `/events` stream only sees traffic on its own instance.

The design keeps Postgres as the only source of truth and hides delivery behind one engine port, `RealtimeFeed`, so the delivery method can change without touching routes or the dashboard:

| Stage | How | Why |
| --- | --- | --- |
| Now (phase 4) | `GET /realtime/events?after=<cursor>` long-polls: it answers at once when newer events exist, otherwise waits up to 25 seconds, checking an index on `(project_id, received_at, id)` (migration 0023) every 5 seconds. The dashboard's live counter and the realtime panel refetch every 60 seconds while the window has focus; KPI tiles every five minutes | Works on Vercel today, needs no new service, and costs one indexed query per open long-poll every 5 seconds, which is fine for a handful of viewers |
| Now (dev widget) | `GET /v2/projects/:project/live` is a WebSocket on the same API. Vercel Functions serve WebSockets on Fluid compute (public beta since June 22, 2026); a connection is pinned to one instance and closes at the function's maximum duration. Per instance, every socket watching one project and channel shares one poller on the same cursors and indexes, and a reconnect resumes from its cursor | One connection carries events, logs, visitors and sessions; Active CPU pricing bills message handling, not idle connection time; ten viewers on an instance cost the same queries as one |
| Later, if needed | A shared hub across instances: Redis pub/sub from the Vercel Marketplace, or a Cloudflare Durable Object per project that ingest notifies after it persists a batch | Only worth it when per-instance polling gets expensive; `server.publish()` on Vercel reaches one instance only |

- **Update, Oct 4, 2026:** Remco chose WebSockets for the dev widget once Vercel shipped them. The socket uses the same rows and cursors as the HTTP routes, and the HTTP routes and server-sent events stay as the fallback.
- The response shape is the same in every stage (events with a cursor), so the dashboard does not change when delivery does.
- Server-sent events stay available on the same route for clients that prefer a stream; on Vercel they reconnect when the function's time limit ends, carrying the last cursor.
- Live data respects the same access rules: a public project's stream shows aggregate events, visitor-level fields only with `detail` access.
- Postgres `LISTEN/NOTIFY` is left out: it needs a long-lived direct connection, which neither Vercel functions nor Neon's pooled connections give.

## Other ways to use the data

The REST API is the base; these are thin layers on top of it, each a later epic unless noted:

| Layer | What it gives you | Worth it |
| --- | --- | --- |
| Webhooks | Your URL gets a signed POST on events you pick: new issue, regression, traffic spike, speed drop | Yes, later: small, and the alerting in Errors already needs most of it |
| MCP server | Claude Code, Cursor and other AI tools reach the API through `POST /v2/mcp` with an API token: the reads for every scope, SQL for `sql` tokens, and project, origin, key and token writes for `admin` tokens, so an agent can set up a site end to end. Decision 38 | Built: a thin wrapper that forwards each tool call to the matching route with the caller's token |
| Share links and embeds | A signed, read-only link or iframe for one project or one chart, even for a private project, with an expiry | Yes, later: covers "show a client their stats" without making the project public |
| Badges | An SVG like "1.2k visitors this week" for READMEs, from a public project | Optional, very small |
| Generated clients | TypeScript through Eden now; Python or Go generated from the OpenAPI document if ever needed | Only on demand |
| Scheduled exports | A nightly CSV or Parquet dump of events to S3-compatible storage such as Cloudflare R2 | Only if you want a long-term archive beyond the retention window |
| GraphQL | One flexible query endpoint | No: the breakdown route plus SQL already cover flexible querying, and it would double the surface to secure |

## Storage

Stay on Neon Postgres and the existing tables; every change is additive, so the Hono service and the current dashboard keep working throughout.

| Migration | Change | Why |
| --- | --- | --- |
| 0009 | New `projects` table: `id` slug, `name`, `visibility` (`public` or `private`, default `public`), `public_visitor_data` boolean default false, `allowed_origins text[]`, `public_key`, `secret_key_hash`, `retention_days`, timestamps | Moves `ORIGIN_ALLOWLIST` and `INGEST_SECRET` from env into per-project rows and holds the visibility switch. Existing distinct `project_id` values are seeded as public rows, matching today |
| 0010 | `events.name text`, backfilled from `COALESCE(meta->>'eventName', type)`; index `(project_id, name, ts)` | Stops the 34 `meta->>'eventName'` lookups in dashboard queries |
| 0011 | `events.bot_score smallint`, `events.bot_reasons text[]`, `sessions.bot_score smallint`; partial index on `(project_id, ts) WHERE bot_score < 50` | One scored bot model instead of a boolean, and fast human-only reads |
| 0012 | Unique index on `sessions (project_id, session_id)` next to the global one, which v1's `ON CONFLICT (session_id)` still needs; the global index is dropped with v1 in E5.1, and until then one session id cannot be stored under two projects | Session ids are only unique per project |
| 0013 | `events.schema_version smallint` default 0; v2 writes 1 | Tells legacy rows apart during the transition |
| 0014 | Better Auth's user, session and account tables, generated through its Drizzle adapter; `dashboard_users` stays as the allowlist | Admin sign-in |
| 0015 | `api_tokens`: `id`, `name`, `token_hash`, `scope` (`read` or `admin`, `sql` from 0022), `project_ids text[]` null for all, `last_used_at`, `expires_at`, timestamps | Scripts, CI and other frontends |

Later migrations: 0016 `issues` and 0017 `events.issue_id` (see Errors); 0018 `web_vitals`, 0019 `rollup_vitals` (see Speed insights); 0020 a nullable `route` column on `events`, `sessions` and `rollup_daily` so reports group by route template; 0021 `rate_limits`; 0022 `projects.org_id` and `projects.sql_enabled`, `auth_member.project_ids` for roles limited to listed projects, the `sql` token scope, and the `query_runs` log; 0023 the `(project_id, received_at, id)` index the realtime feed polls; 0024 the `query` schema with the nine console views, the `analytics_reader` role and the `query_secret` that signs a query's project ids; 0025 `saved_queries`; 0026 `issues.is_regression` and the per-minute sampling counter; 0027 `error_rules` and the mute and alert columns on `issues`; 0028 `ingest_counts`, `job_runs` and `speed_checks` behind `/v2/admin/metrics`; 0037 `dashboard_users.github_id`, `role` and `project_ids`, a unique index on `lower(github_login)` and `auth_user.github_id` for the members routes (decision 36); 0038 `projects.public_key_used_at`, `public_key_used_origin`, `secret_key_used_at` and `secret_key_used_origin`, written by ingest at most once a minute per key and shown in the dashboard and at `GET /v2/projects/{project}/key-usage`; 0039 `projects.public_key_created_at`, `secret_key_created_at` and `key_check` for the key check (decision 37); 0040 `rollup_vitals.buckets`, the daily histogram speed reads merge for ranges older than the raw window; 0042 drops the `events` indexes no query uses (`events_project_ts_idx` and `events_project_type_idx`, which `(project_id, ts, type)` covers, `path`, `is_preview` and the `meta` GIN index) to cut the work of each insert, and adds `logs (project, id)` for the log reads that page by id. 0043 adds `projects.retention_enabled` (decision 46); 0044 adds the `projects.replay_enabled` and `llm_enabled` switches, both off by default (decisions 44 and 45).

- **Idempotency**: the event `id` (UUIDv7) goes into the existing `fingerprint` column, so the unique index `events_fingerprint_uidx` rejects retries. The key lives as long as the event does, which outlives any client retry window.
- **Writes**: one multi-row `INSERT ... ON CONFLICT DO NOTHING RETURNING` per batch, then session and visitor upserts grouped per session. Today's batch handler loops one event at a time.
- **IP**: v2 keeps the daily-salted sha256 hash and never stores the raw IP, including a forwarded `context.ip` from the server SDK.
- **Rollups**: add `referrer`, `device` and `event` dimensions and a `human` flag. The daily job re-runs the last 8 days so late offline events and late bot scores land.
- **Later, not now**: monthly range partitions on `events` so retention becomes `DROP PARTITION` instead of `DELETE`. Worth doing once the table passes a few million rows.

All of this follows the repo's schema checklist: `schema.ts`, a numbered idempotent SQL file, the PGlite DDL in `tests/setup.ts`, then a manual apply to Neon. Shared id and timestamp columns come from one `baseEntity` helper as the rules require.

## Bot detection

Score every event from 0 (human) to 100 (bot) from three layers, store the score and its reasons, and filter at read time. An analytics endpoint cannot be made unforgeable, so the goal is honest classification, not blocking. Only rate-limit abuse is rejected outright.

| Layer | Signal | Starting weight | Reason code |
| --- | --- | --- | --- |
| Edge, at ingest | Known crawler UA (Googlebot, GPTBot, AhrefsBot and similar), one curated list | 100 | `ua_crawler` |
| Edge | Automation UA (curl, python-requests, HeadlessChrome, Playwright, Puppeteer) | 100 | `ua_automation` |
| Edge | `x-vercel-bot` or a Cloudflare verified-bot header, if forwarded | 100 | `edge_verified_bot` |
| Edge | ASN belongs to a hosting provider (AWS, GCP, Azure, Hetzner, OVH, DigitalOcean), from the ASN MMDB already bundled | 40 | `asn_datacenter` |
| Edge | Chromium UA without `sec-ch-ua`, or a modern browser UA without `sec-fetch-*` headers on the POST | 30 | `headers_inconsistent` |
| Edge | No `accept-language` header | 15 | `headers_missing` |
| Client, via `signals` | `navigator.webdriver` is true | 60 | `client_webdriver` |
| Client | Zero-size outer window, no languages, or a Chrome UA without `window.chrome` | 25 | `client_headless` |
| Client | No pointer, key, touch or scroll input before the event, and the page was never visible | 20 | `client_no_input` |
| Session, in the daily job | More than 30 pageviews a minute, near-identical gaps between events, or 0 ms engagement across 5+ pages | 50 | `session_velocity` |
| Session | Over 20 visitor ids from one IP hash in a day | 40 | `ip_fanout` |

- **Combining**: sum the weights, cap at 100, and treat 50 or more as bot. The weights are a starting point to tune against real traffic, not measured values.
- **Session layer** runs in the daily rollup job, raises `sessions.bot_score`, and copies it onto that session's events. That catches bots that pass every per-request check.
- **Fixes to the current code**: drop the Firefox and Brave early return that lets spoofed UAs through, run header checks on POST, and remove the broad `/bot/`, `/monitor/`, `/rss/` patterns in favour of the named list.
- **Client signals cost** an estimated 300 bytes in the core bundle and are one byte on the wire. They can be faked, which is why they only add weight and never clear an event.
- **Tests**: a Playwright run against the local API must score above 50; a real Chromium session with scripted mouse input must score below 50.

## Your own traffic

Your own visits should never count, on any device, without you having to find and toggle each visitor id. Today's exclusion is keyed on things that change: the visitor id is per browser and resets with storage, `INTERNAL_IPS` breaks when your IP changes, and `INTERNAL_IP_HASHES` stops matching after a day. Each new browser, phone or cleared storage shows up as a new top visitor until you toggle it by hand. This is inferred from `packages/ingestion/src/handlers/ingest.ts` and the dashboard filters, not from querying production.

v2 uses three layers, strongest first:

1. **Ignore this browser.** Opening any tracked page with `?spoar=ignore`, or pressing a button in the dashboard, sets a flag in that browser's storage. The SDK then sends nothing at all from that browser, on every project. `?spoar=track` undoes it. This needs doing once per browser.
2. **Signed-in admin is marked automatically.** Your dashboard session cookie is scoped to `.remcostoeten.nl`, so the browser also sends it to sites on that domain. The browser client sends without credentials, so the cookie reaches ingest through the same-origin proxy and the server client, which forward `ra.session_token` and no other cookie. When the API sees a valid admin session on an incoming event, it stores the event with `is_internal = true` and marks that visitor id internal for good. Every device you have signed in on excludes itself. This only covers sites under `remcostoeten.nl`; other domains rely on layer 1.
3. **Manual marking** stays as a fallback: `PATCH /v2/projects/:project/visitors/:visitor` with `{ isInternal: true }`.

Layer 1 drops events before they are sent. Layers 2 and 3 keep them with `is_internal = true`, so the dashboard can offer an "include my traffic" toggle. `INTERNAL_IP_HASHES` is removed.

## Web vitals accuracy

The current numbers are unreliable because of how they are measured and summarised, not because of the sites. Problems in `packages/sdk/src/observers/performance.ts` and the dashboard query:

| Metric | What 1.x does | Effect |
| --- | --- | --- |
| All | Sends once per full page load, on the first time the tab is hidden, with the path at that moment | In an SPA the landing page's vitals are credited to whichever page you left from |
| All | Dashboard shows `AVG` | One slow outlier skews the number; the standard is the 75th percentile |
| LCP | Keeps the last entry, including pages opened in a background tab and back/forward cache restores | Background tabs report LCPs of many seconds |
| INP | Duration of the last event over the browser's threshold, including events that are not interactions | Not INP; it should be the worst interaction, near the 98th percentile |
| CLS | Sums every layout shift for the whole visit | Grows with visit length; the standard takes the worst 5-second session window |
| TTFB | `responseStart - requestStart` | Leaves out redirects, DNS, TCP and TLS, so it reads low |
| All | Bot and headless traffic is included; the shared `publicTraffic` filter does not exclude bots | Lighthouse and crawler runs mix into real-user numbers |

v2 fix: measurement moves into the `speedInsights` plugin below, which wraps Google's `web-vitals` package. That package already handles background tabs, back/forward cache, prerendering, CLS session windows and INP selection. 1.x is frozen, so the fix arrives with 2.0.

## internalSpeed insights

A module that works like Vercel Speed Insights: real-user Core Web Vitals per route and device, a 0 to 100 Real Experience Score, and the page elements behind slow numbers. It is a plugin on the client, a table and rollup in storage, and four read routes. Vercel's own approach, which this copies, is summarised under Lessons from Vercel.

**Collection** (`speedInsights({ sampleRate })` plugin):

- Lazy-loads the `web-vitals` attribution build so pages that do not use the plugin pay nothing, and records LCP, INP, CLS, FCP and TTFB.
- Measures hard navigations only, as Vercel does; soft navigations are not reliably measurable in browsers yet.
- `sampleRate` from 0 to 1, decided once per page load and stored with each row. Reads count the measured samples and do not re-weight them, so keep the rate the same across a range you compare.
- Each metric carries the web-vitals `id` (for dedupe when INP or CLS updates), value rounded (CLS to 4 decimals, others to whole milliseconds), rating, route and path, navigation type, device class, connection type, and one attribution CSS selector: the LCP element, the INP target or the largest CLS shift source.
- Buffered and sent on tab hide, pagehide, route change or at 6 metrics, in one request.

**Storage**: a `web_vitals` table (project, time, metric, value, rating, route, path, device, country, connection, selector, sample rate, navigation type, session, bot score, internal and preview flags), kept until the project's `retentionDays` when an admin turned on `retentionEnabled`, and otherwise not deleted (decision 46). A daily `rollup_vitals` table with p50, p75, p90, p95, p99 and counts per project, day, route, device and metric, human traffic only.

**Score**, following Vercel's documented method:

| Metric | Good up to | Poor from | Weight in the score |
| --- | --- | --- | --- |
| LCP | 2.5 s | 4 s | 30% |
| INP | 200 ms | 500 ms | 30% |
| CLS | 0.1 | 0.25 | 25% |
| FCP | 1.8 s | 3 s | 15% |
| TTFB | 0.8 s | 1.8 s | shown, not scored |

Each metric's p75 is scored from 0 to 100 on a log-normal curve, the way Lighthouse does it. The Real Experience Score is the weighted mean; 90 to 100 is good, 50 to 89 needs improvement, under 50 is poor. Vercel does not publish its exact curve parameters, so phase 4 checks the scores against a site measured in both tools.

**Reads**, all at the `project` access level so public projects show speed publicly:

| Route | Returns |
| --- | --- |
| `GET /v2/projects/:project/speed` | Score, and per metric the chosen percentile, rating and good, needs-improvement and poor shares |
| `GET /v2/projects/:project/speed/timeseries?metric=lcp` | The metric's percentile per day |
| `GET /v2/projects/:project/speed/routes` | Every route with its score and metrics, worst first |
| `GET /v2/projects/:project/speed/elements?metric=lcp` | The selectors most often behind slow values |

All four take `device=mobile|desktop|all`, `percentile=50|75|90|95|99` (default 75) and the usual date range and filters, and hide values under 20 samples. The dashboard view mirrors Vercel's: a score ring, one card per metric with its distribution bar, a route table and a device toggle.

**What keeps the numbers trustworthy.** Each step guards against one way the current numbers go wrong:

| Step | Guard |
| --- | --- |
| Measure | Google's `web-vitals` library, not hand-written observers; it already handles background tabs, back/forward cache restores, prerendering, CLS session windows and INP selection. The page's path is captured when the page loads, not when the tab closes |
| Send | Each value carries the library's metric `id`. INP and CLS can report again as they worsen, so ingest keeps only the latest value per `id` instead of counting each report |
| Validate | Ingest rejects impossible values (negative numbers, CLS above 10, any timing above 120 s), strips the query and fragment from the path, and works out the rating from the value. `web-vitals` itself skips pages that were hidden from the start |
| Filter | Bots, headless browsers, internal traffic and localhost never reach the speed tables. Previews are stored with `is_preview` and left out by the default `environment=production`. A session found to be a bot or internal later passes that on to its speed rows. `traffic=human` is the only mode for speed |
| Aggregate | Exact percentiles with `percentile_cont` over the raw rows of the last 30 days, a read window that deletes nothing. Older days come from the daily rollup, which keeps a log-spaced histogram (2% steps) per route, device and metric next to the stored percentiles; reads merge the histograms, within about 1% of the exact value. Days rolled up before migration 0040 have no histogram and fall back to a sample-weighted mean of their percentiles. No value is shown under 20 samples, and each card says how many samples it has |
| Test | Playwright fixture pages with known behaviour (an image that paints after 2 s, a button whose handler blocks for 300 ms, a banner that shifts the layout by a known amount) must produce values within 10% of the expected ones, in CI |
| Cross-check | A weekly job compares each project's p75 with Google's Chrome UX Report for the same origin, where Google has data, and flags a gap over 25% in `/admin/metrics` |

Built so far (E4.3): ingest writes human `web_vital` events to `web_vitals`, keeping the latest value per metric id and dropping impossible values; the score and the four read routes read the raw table for the last 30 days and `rollup_vitals` for older days; `POST /v2/admin/jobs/rollup` fills `rollup_vitals`, drops raw rows only past `retentionDays` on a project with `retentionEnabled` on (decision 46) and runs the session bot signals over the previous UTC day. The `/vitals/<run>` Playwright fixture page shifts the layout at 300 ms, paints a late hero at 800 ms and has a button that blocks for 250 ms; the stored LCP, INP and CLS must land within 10% of what the browser's own observers measured on that page. `POST /v2/admin/jobs/crux`, run weekly with `CRUX_API_KEY`, compares each project's 28-day p75 of LCP, INP, CLS and FCP with the Chrome UX Report for its origin and flags a gap over 25% in `/v2/admin/metrics`. The dashboard speed view follows.

The fixture tests and the Chrome UX Report comparison are what make this sturdy over time: a regression in collection shows up as a failed test or a flagged gap, not as numbers that quietly look strange.

## Ad blockers and Brave

Send events to a path on the site's own domain and forward them server-side. Blockers stop almost nothing they cannot see as third-party tracking.

How blocking works: Brave Shields, uBlock Origin and Firefox strict tracking protection match request URLs against filter lists such as EasyPrivacy. They block known tracker domains, third-party hosts, and URL paths with words like `analytics`, `track`, `collect` or `pixel`. Brave and uBlock also follow CNAME records, so a `stats.example.com` subdomain pointing at a known tracker gets caught. The SDK is bundled from npm rather than loaded as a script tag, so the code itself is already hard to block; the request is the weak spot. Today every site sends events straight to `ingestion.remcostoeten.nl`, which is third-party on every site except `remcostoeten.nl`. How often that gets blocked is not measured yet.

v2 approach:

1. **Same-origin proxy.** The SDK sends to a relative path such as `/_ra`, configurable per site. A small handler in the site forwards the batch to `POST /v2/events`. The browser sees a first-party request to a neutral path, which filter lists have no rule for. No CNAME is involved, so there is nothing to uncloak.
2. **Proxy helpers in the SDK.** `@spoar/sdk/proxy` exports a fetch-standard handler: `export const POST = createProxy({ secret })` in a Next route, and the same function for Hono, Elysia, Astro or a Cloudflare Worker. It adds the project's secret key and the visitor's IP and user agent as forwarded headers, forwards the page's `Origin` (or the site's own origin) so localhost and preview flags work, forwards the admin session cookie and no other cookie, and refuses bodies over 60 KB.
3. **Trusted forwarding in the API.** The API only trusts forwarded IP and user-agent headers on requests that carry a valid project secret key. Without that, geo and the IP hash would describe the proxy's server instead of the visitor.
4. **Neutral names.** Default path `/_ra`, no `analytics`, `track` or `collect` in any URL, header or query parameter the browser sends.
5. **Measure it.** An optional server-side counter in the proxy helper counts HTML page requests. Comparing that with client pageviews gives an estimated blocked share per project, shown in the dashboard instead of guessed.

What stays the same: opt-out, Do Not Track and consent are still checked in the browser before anything is sent. The proxy makes delivery reliable for visitors who have not opted out; it does not track anyone who has.

Brave also randomises some fingerprinting values, such as screen size and hardware details. The bot scoring must treat those as normal browser noise, and the phase 3 test run includes Brave with standard and aggressive Shields, uBlock Origin with EasyPrivacy, Firefox strict mode and Safari.

## Errors

Three layers share one error catalog: how the engine handles errors internally, how the API and SDK show them to developers, and how the product captures and groups errors from your sites the way Sentry does.

### Inside the engine

Errors are values, not exceptions. Every stage, signal, enricher and adapter returns a `Result`, and only the host turns a failed result into an HTTP response.

```ts
type Result<Value> = { ok: true; value: Value } | { ok: false; error: EngineError };

type EngineError = {
  code: ErrorCode;
  message: string;
  details?: ErrorDetails;
  cause?: Error;
};
```

- **One catalog** in `contract/errors.ts`. Each code declares its HTTP status, whether a client may retry, a log level and a one-line docs text. `ErrorCode` is the literal union of the catalog keys, so a code that is not in the catalog does not compile.
- **A thrown exception means a bug.** The host wraps the pipeline once, turns any throw into `INTERNAL`, and logs it with its stack. Modules never catch and rethrow.
- **A `Logger` port** with `debug`, `info`, `warn` and `error`, each taking a message and typed fields. The API adapter writes one JSON line per entry, which Vercel's log view can filter. Every entry carries the request id, project and stage.
- **Request ids**: the API reads or generates `x-request-id`, returns it on every response, and includes it in every log line and error body, so one id links a user report to its logs.
- **The API monitors itself**: its own unexpected errors are captured as issues in an internal `analytics` project, using the same pipeline as your sites.

### What developers see

API errors always use the same envelope, now with a request id and a docs link:

```json
{
  "error": {
    "code": "FORBIDDEN_ORIGIN",
    "message": "Origin https://example.com is not allowed for this project",
    "details": { "origin": "https://example.com", "project": "remcostoeten.nl" },
    "requestId": "req_01J8ZB4K2M",
    "docs": "https://api.analytics.remcostoeten.nl/v2/openapi#errors/FORBIDDEN_ORIGIN"
  }
}
```

The SDK never throws into the host app and never breaks a page. Instead:

| Situation | Production | `debug: true` |
| --- | --- | --- |
| Misconfiguration, such as an empty key (`RA_NO_KEY`) | One `console.warn` per code, then silent | `console.warn` every time |
| Event dropped for consent, opt-out, Do Not Track or Global Privacy Control (`dnt`), or `beforeSend` | Silent; `on("drop")` gets the event and the reason | `console.info` `RA_DROP` with the reason |
| Events rejected inside a 202 (`rejected[]`) | Silent; `on("error")` gets `RA_INGEST_REJECTED` per event | `console.info` `RA_INGEST_REJECTED` with the code, the message and the event |
| Batch failed: a 4xx, a 413 for an event over 60 KB, or the last retry | Silent; `on("error")` gets `RA_INGEST_FAILED` | `console.info` `RA_INGEST_FAILED` with the HTTP status |
| Each event queued | Silent | `console.info` `RA_EVENT` with the event |

- All SDK console output starts with `[spoar]` and a code such as `RA_CONSENT_MISSING` or `RA_INGEST_REJECTED`, from the same catalog, so it is easy to filter in devtools.
- `client.on("error", handler)` gives apps the same errors as values, for their own logging.
- `client.status()` returns queue size, consent state, endpoint, last error and last successful send, useful when debugging a site.
- Debug mode can be switched on without a deploy by adding `?spoar=debug` to a URL, which sets a flag in that browser, and off again with `?spoar=nodebug`, which keeps the visitor id. The flag is stored even before consent, as the visitor's own choice.
- The server SDK returns `{ ok, error }` from `track` and `flush` instead of throwing.

### Error tracking as a feature

The `errors` plugin and the server SDK's `captureError` send errors as ordinary events, and the engine groups them into issues.

1. **Capture.** Browser: uncaught errors, unhandled rejections, and React boundary errors. Server: `captureError(error, { request })` in route handlers and jobs. Each carries message, type, stack, release, environment, URL and the last 20 breadcrumbs (navigations, clicks, `[spoar]` events, failed fetches).
2. **Scrub.** An enricher removes emails, tokens and long numbers from messages and URLs, and drops query strings except UTM tags. Nothing from form fields is captured.
3. **Fingerprint.** Type plus normalised message plus the top in-app stack frame, with line numbers, ids and hashes (hex, Vite's 8 character base64url and Next's hex file names) removed, and function names of 3 characters or fewer left out as minified. The same bug on a new deploy groups into the same issue. Errors from bots and localhost are stored but not grouped.
4. **Group.** An `issues` row per project and fingerprint with first seen, last seen, count, affected visitors, first and last release, and a status of `open`, `resolved` or `ignored`. A resolved issue that happens again reopens as a regression.
5. **Source maps**, in a later phase: a build step uploads maps for a release with the project secret, and the API shows original file and line in stacks. Until then, stacks show bundled locations.
6. **Sampling.** After 100 occurrences of one issue in a minute, only a count is stored, so an error loop cannot flood the database.
7. **Notify.** An email or webhook on a new issue or a regression, sent by the cron job.

New routes, detailed in the API reference tab:

| Method | Path | Access |
| --- | --- | --- |
| GET | `/v2/projects/:project/issues` | detail |
| GET | `/v2/projects/:project/issues/:issue` | detail |
| GET | `/v2/projects/:project/issues/:issue/events` | detail |
| PATCH | `/v2/projects/:project/issues/:issue` | admin |
| POST | `/v2/projects/:project/releases/:release/sourcemaps` | project secret key, later phase |

Storage: migration 0016 adds `issues` with a unique `(project_id, fingerprint)`; 0017 adds `events.issue_id`; 0026 adds `is_regression` and the per-minute counter behind sampling; 0027 adds `error_rules` and `issues.muted_until`, `mute_remaining`, `regressed_at` and `alerted_at`.

Built so far (E4.4): the `error` stage scrubs and fingerprints error events (Chrome, Edge, Firefox and Safari stacks), the store groups newly stored events into issues after insert so a retried batch never counts twice, a resolved issue reopens as a regression, and past 100 of one issue in a minute only the count is kept. Issue ids read `iss_<id>`. The issue routes, `/v2/issues`, `filter[issue]` and `/error-rules` are live: an ignore pattern drops matching errors before grouping, and a mute ignores an issue until a date or a count of further occurrences, then reopens it. `POST /v2/admin/jobs/alerts` queues new issues and regressions for each project's alert targets and sends them by mail, webhook or Discord (E4.7, `docs/v2/alerts.md`). With `INTERNAL_PROJECT_SECRET` set to a project's secret key, the API records its own `INTERNAL` errors there. Errors keep the 30-day retention of other events; issue rows stay until deleted.

## Traffic anomalies

Decision 47. Spoar notices by itself when a project's daily traffic jumps or drops, and says which referrer, campaign, country, page, release or bot change explains it. Epic #275 tracks the work.

1. **When it runs.** As the last step of the daily `rollup` job, for the previous UTC day. Detection needs a whole day of events, which is exactly what `rollup` already waits for, and adding it there leaves `.github/workflows/jobs.yml` and the job list unchanged. The step reports its rows in the same job history entry. A failure for one project is logged and the next project still runs.
2. **What is measured.** Daily `visitors` and `pageviews` per project, human traffic (the dashboard's human filter on `bot_score`) and production environment. `rollup_daily` is a v1 table the v2 engine no longer fills, so counts come from `events` through the existing aggregate reads in `packages/engine/src/reads`.
3. **Baseline.** The same weekday in each of the previous 4 weeks plus each of the previous 7 days, up to 11 values. The day 7 days back is in both sets and counts twice, which gives the weekday a little more weight. Days with no events count as zero.
   - Expected is the median of the baseline values.
   - The band is median ± k × 1.4826 × MAD with k = 3. When the MAD is zero, 10 % of the median stands in for 1.4826 × MAD, and at least 1.
   - The day is an anomaly when it falls outside the band and the absolute change from the median is at least `minChange`: 30 for visitors, 100 for pageviews. Both are settings of the step, so small sites do not get noise.
   - `score` is the distance from the median in units of 1.4826 × MAD (or its stand-in), signed by direction.
   - No detection for a day that is less than 14 days after the project's first event.
4. **Explanation.** For each dimension in `referrer_domain`, `utm_source`, `utm_campaign`, `channel`, `country`, `page`, `device`, `browser` and `release`, each value's count on the day (`after`) is compared with that value's median over the same baseline days (`before`). A value's `share` is its delta divided by the total delta of the metric. Only values that moved in the anomaly's direction are ranked. The dimension whose top 3 values together explain the largest share is kept, and its top 3 are reported as `contributors` when they explain at least 50 % of the change; otherwise the anomaly is marked `broad` and still lists that dimension's top values. Bot share before and after (the share of all traffic that the human filter removes, baseline median against the day) is stored separately: a drop in human traffic together with a rise in bot share points at scoring, not at fewer visitors.
5. **Table** `traffic_anomalies`, in a new additive migration:

   | Column | Type | Notes |
   | --- | --- | --- |
   | `id` | uuid | Ids read `anm_<uuid>` |
   | `project_id` | text | |
   | `day` | date | The UTC day checked |
   | `metric` | text | `visitors` or `pageviews` |
   | `direction` | text | `up` or `down` |
   | `observed`, `expected`, `low`, `high` | double precision | The day, the median and the band |
   | `score` | double precision | Deviation in MADs |
   | `explanation` | jsonb | `{ dimension, broad, contributors: [{ value, before, after, share }] }` |
   | `bot_share_before`, `bot_share_after` | double precision | 0 to 1 |
   | `status` | text | `open` or `dismissed`, default `open` |
   | `dismissed_at` | timestamptz | Null while open |
   | `created_at` | timestamptz | |

   Unique on `(project_id, day, metric)`. A rerun for the same day updates the numbers and the explanation and keeps `status` and `dismissed_at`. A rerun that no longer finds an anomaly leaves an existing row alone.
6. **Routes.** `GET /v2/projects/:project/anomalies?period=90d&status=open` lists anomalies newest day first, paged, with the same access as the aggregate reads, because contributors are aggregate values like a top list. `status` is `open`, `dismissed` or `all`, default `open`. `POST /v2/projects/:project/anomalies/:anomaly/dismiss` and `POST .../restore` need `admin` and answer the changed row.
7. **Alert.** `traffic.anomaly`, opt-in: it is not in the default events, so a target only gets it when its `on` lists it. One event per new row, never again when a rerun updates the row, carrying the metric, the day, observed against expected, and the explanation. The engine queues it like `speed.drop` in `packages/engine/src/alerts/queue-speed.ts`.
8. **Retention.** Rows are deleted past `retention_days` only when `retentionEnabled` is on for the project (decision 46). Deleting a project removes its rows.
9. **Cost.** Each project with events in the 28 days before the checked day is checked; others are skipped without a query. Per project the step runs at most one grouped query per dimension, each returning both metrics per day over the 29 days from the oldest baseline day to the checked day, plus one query for the totals and bot share: at most 10 queries, all on `(project_id, ts)`. Values per dimension are limited to the 50 with the most traffic on the day or in the baseline. The explanation queries only run for a project and metric that has an anomaly.

Charts draw open anomalies as markers next to annotations, and the dashboard shows the explanation in a panel. Hourly or realtime detection, forecasting and goals are out of scope (decision 17).

## Releases

Decision 48. Speed, errors and traffic per deploy, a release marker on every chart without manual work, and an alert when a release makes things worse. Epic #266 tracks the work.

1. **Where release comes from.** `AnalyticsConfig.release` wins. Without it, the SDK's `next` and `server` entries read, in this order: `NEXT_PUBLIC_SPOAR_RELEASE`, `SPOAR_RELEASE`, `NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA`, `VERCEL_GIT_COMMIT_SHA`, `CF_PAGES_COMMIT_SHA`, `WORKERS_CI_COMMIT_SHA`, `GITHUB_SHA`. Each is read with a literal `process.env.NAME` access so bundlers inline it. A 40-character hex SHA is shortened to its first 7 characters; any other value is used as it is. The core browser entry has no environment and reads nothing; the docs show Vite and other bundlers passing `import.meta.env` values to `release`.
2. **Storage.** `web_vitals.release text` (nullable), with an index on `(project_id, release, ts)`, in a new additive migration. The `speedInsights` payload carries the client's release and ingest stores it. `rollup_vitals` does not change. Per release speed therefore reads raw vitals only, which cover the 30-day raw read window of `packages/engine/src/speed/retention.ts`: a release older than that shows traffic and errors but no speed numbers. Speed reads take a `release` filter.
3. **What a release row is.** Derived at read time from events in production with human traffic, like the dashboard defaults: `name`, `firstSeen`, `lastSeen`, `visitors`, `sessions`, `pageviews`, `errors` (events named `error`, as the `errors` plugin sends them), `errorRate` (errors per 1,000 pageviews), `newIssues` (issues with `first_release = name`), and the Real Experience Score and p75 per vital from `packages/engine/src/speed/score.ts`. `GET /v2/projects/:project/releases` lists them newest `firstSeen` first, within the read range (default `90d`), paged.
4. **Compare.** `GET /v2/projects/:project/releases/compare?base=<name>&head=<name>` answers every metric of a release row as `{ base, head, delta, deltaPercent }`, plus `samples` per side for each vital. A vital with fewer than 20 samples on either side (the `minSamples` of `queue-speed.ts`) answers `null` instead of a number, and so does the score built from it. `deltaPercent` is `null` when `base` is zero.
5. **Automatic annotations.** A new column `annotations.source`, `manual` or `auto`, default `manual`. The daily `rollup` job creates one annotation per release it sees for the first time: `kind: "release"`, `source: "auto"`, title `Release <name>`, date the release's `firstSeen`. The rollup, not the hourly `alerts` job, because `alerts` only runs when `alerts()` is configured and markers should not depend on that; a marker can appear up to a day late, but its date is the first sighting, so the chart is right once it exists, and the deploy hook below covers anyone who wants it at once. A unique partial index on `(project_id, title) WHERE source = 'auto' AND kind = 'release'` keeps reruns idempotent. A manual release annotation with the same title suppresses the automatic one.
6. **Deploy hook.** `POST /v2/projects/:project/releases` with `{ release, date?, url?, note? }`, authorised by the project's secret key (`Bearer sk_...`) or a token with `admin` scope, creates the release annotation with `source: "auto"` before the first event arrives. `date` defaults to now. A later first sighting finds the annotation by title and adds no second one. Calling the hook twice for one release answers the existing annotation.
7. **Alert.** `release.regression`, opt-in like `speed.drop`. Once a release has been live for 24 hours or has 500 pageviews, whichever comes first, it is compared with the previous release (the one with the latest `firstSeen` before it). It fires once per release when the Real Experience Score fell by at least 10 points, the error rate at least doubled with at least 10 errors, or at least 3 new issues appeared. The thresholds are settings in `alerts({ releaseRegression })`. The check runs in the `rollup` job next to the speed drop check.
8. **Access.** The list and compare routes use the access level of the aggregate reads (`project`). The deploy hook is `admin`, or the project's secret key.

The dashboard gets a Releases view. Source maps, git provider integrations beyond the plain HTTP hook, and percentage rollouts (decision 17) are out of scope.

## Event schema check

Retired, 6 December 2026. The `@spoar/cli` package was removed because it was not needed. The event catalog route `GET /v2/projects/:project/events/catalog` stays for the MCP `event_catalog` tool and `scope.eventCatalog()` in `@spoar/client`. The design below is kept for reference.

Decision 49. Apps already declare their events as a typed `EventMap`. `spoar check` compares that type with the events a project really receives and fails CI on drift. Epic #282 tracks the work.

1. **Package.** A new public package `@spoar/cli` in `packages/cli` with one binary, `spoar`. ESM, runs on Node 22 and later and on Bun. It depends on `@spoar/client` and takes `typescript` as a peer dependency, so the type is read with the app's own compiler, the way the app compiles it. Arguments are parsed with `parseArgs` from `node:util`; no argument-parsing library. The declared events are extracted with the TypeScript compiler API from the named type in the events file.
2. **Configuration.** Flags win, then `spoar.json` in the working directory, then the environment.

   | Flag | `spoar.json` key | Environment | Default |
   | --- | --- | --- | --- |
   | `--project` | `project` | `SPOAR_PROJECT` | none, required |
   | `--api` | `api` | `SPOAR_API` | `https://api.analytics.remcostoeten.nl`; self-hosters set their own |
   | none | none | `SPOAR_TOKEN` | a read-scoped `at_live_` token. Never a flag, so it does not land in shell history |
   | `--events <file>` | `events` | none | `src/events.ts` |
   | `--type <name>` | `type` | none | `Events` |
   | `--tsconfig` | `tsconfig` | none | the nearest `tsconfig.json` |
   | `--period` | `period` | none | `30d` |
   | `--fail-on error\|warn` | `failOn` | none | `error` |
   | `--json` | none | none | off |
3. **Catalog route.** `GET /v2/projects/:project/events/catalog?period=30d&builtin=false`, access `project`. Per custom event: `name`, `count`, `firstSeen`, `lastSeen`, and per prop `key`, `types` (counts of `string`, `number`, `boolean`, `null`, `object` and `array`) and `samples`. `samples` holds up to 5 distinct string values and is only filled for callers with an API token of `read` or `admin` scope, never on public access, because values can hold personal data. Events the SDK generates (`pageview`, web vitals, `error`, autocapture and the other plugin names) are left out unless `builtin=true`. Scans are capped at 100,000 rows like `packages/engine/src/adapters/drizzle-discovery.ts`, and the response says `truncated: true` when the cap was hit.
4. **Rules and severities.**

   | Rule | Severity | Finding |
   | --- | --- | --- |
   | `undeclared-event` | error | Received but not in the type |
   | `prop-type` | error | A prop received with a type the declaration does not allow |
   | `prop-value` | error | A string sample outside a declared literal union |
   | `undeclared-prop` | warn | A prop received that the type does not declare |
   | `missing-prop` | warn | A required prop missing on some events: the prop's type counts add up to less than the event's `count`. Skipped when the catalog is `truncated` |
   | `unseen-event` | warn | Declared but not received in the period, often a new event not yet deployed |
5. **Exit codes.** `0` when nothing is at or above `--fail-on`, `1` when something is, `2` for a configuration, auth or network error.
6. **Output.** A table grouped by event with one line per finding, then a summary of counts per severity. `--json` prints `{ findings: [{ rule, severity, event, prop, message }], summary }` for tooling.

Generating types from the catalog (a later `spoar pull`), blocking events at ingest by schema, and languages other than TypeScript are out of scope.

## Privacy page

Decision 50. A site that uses Spoar can link one page from its privacy policy that states, from the project's real settings and data, what is collected, what is not, how long it is kept and where it runs. Epic #289 tracks the work.

1. **Switch.** `projects.privacy_page boolean NOT NULL DEFAULT false`, in a new additive migration, set through `PATCH /v2/projects/:project` as `privacyPage`. Off: the route and the page answer 404. On: both are public, also for a private project, because they show no analytics data.
2. **Facts.** A list of `{ id, group, statement, source }`. `source` is `setting`, `observed`, `deployment` or `always`. `group` is one of Collected, Not collected, Storage and retention, Where it runs, and Your choices. Every statement must be true for this install; when the code cannot know something, the fact is left out rather than guessed. The statements below were checked against the SDK and engine:
   - always: "No cookies are set to recognise you." The SDK keeps a random visitor id in `localStorage` and a session id in `sessionStorage` that ends after 30 minutes without activity, and writes neither while tracking is not allowed. The page says that plainly, so it never claims that no browser storage is used.
   - always: "Your IP address is used to look up an approximate location and to make a hash with a salt that changes every day. The address itself is never stored, and the hash cannot link visits across days." This matches `packages/engine/src/utilities/ip-hash.ts`.
   - Do Not Track and Global Privacy Control are not an `always` fact. The SDK honours them by default, but a site can set `privacySignals: "ignore"`, which the API cannot see, so the statement is left out until the project has a setting the site owner confirms.
   - setting: retention. "Data is deleted after N days" only when `retention_enabled` is on; otherwise "Data is kept until the site owner deletes it".
   - setting: session replay and LLM telemetry on or off; with replay on, its masking defaults (inputs and all page text masked).
   - observed, from the last 30 days of events: error tracking, speed insights, autocapture, outbound links and forms, each stated only when such events arrived.
   - deployment: hosting, database region and processors, and a contact, from new optional environment variables on the API: `SPOAR_PRIVACY_HOSTING`, `SPOAR_PRIVACY_DATABASE` and `SPOAR_PRIVACY_CONTACT`. Unset means the fact is left out; nothing about Cloudflare or Neon is hardcoded.
3. **Route.** `GET /v2/projects/:project/privacy`, public while the switch is on, answers `{ project: { name, domain }, generatedAt, facts }`; `?format=md` answers the same facts as Markdown. Answers are cached for 1 hour.
4. **Page.** `/dashboard/privacy/<project>`, outside the signed-in console: a static shell with the facts grouped, a "Copy as Markdown" button, print styles, and the footer "Generated by Spoar from this site's settings. This is not a privacy policy." The switch sits in the admin project settings.
5. **No tracking on the page.** The page does not load the Spoar SDK.

Legal advice, a full privacy policy and translations are out of scope; the data shape leaves room for translations later.

## Framework adapters

Decision 51. Outside React and Next every app writes the same glue: create the client once, share it, report framework errors and set `route`. Small official entries remove that glue. Epic #294 tracks the work, and the docs page that says "There is no Vue adapter" changes on purpose.

1. **Entries.** `./vue`, `./svelte`, `./solid` and `./effect` in `packages/sdk/package.json` `exports` and `publishConfig.exports`, built by `packages/sdk/tsdown.config.ts` with the framework packages external. Peer dependencies `vue >=3.4`, `svelte >=5`, `solid-js >=1.8` and `effect >=3.10`, each marked optional in `peerDependenciesMeta`.
2. **Shared shape**, mirroring `packages/sdk/src/react`:
   - One client per app, created from the same config as `createAnalytics`.
   - A way to read it in components: `useAnalytics` or the framework's equivalent (a Vue plugin with `inject`, a Svelte context, a Solid context). Outside a provider it returns the noop client from `react/noop-client.ts` instead of throwing.
   - Framework error reporting (Vue's `app.config.errorHandler`, Svelte and Solid error boundaries) forwarded to the `errors` plugin.
   - `route` set from the router's route pattern where the framework has one, with the same rules as `computeRoute` in `react/route.ts`, so the `pageviews` plugin steps aside as it does for the `next` entry.
3. **Budgets.** 0.6 KB min+gzip per entry, each bundled alone, added to `scripts/size-check.ts` and to the `bun run size` row in `AGENTS.md`.
4. **Effect.** A service and Layers instead of components, with tracking as effects that never fail the program. `./effect` is for Effect 3 and `./effect/v4` for Effect 4, under the peer range `^3.10.0 || ^4.0.0`.

Angular, Qwik and other frameworks wait until someone asks. Separate npm packages per framework are out of scope.

## Lessons from Vercel

Vercel's `@vercel/analytics` and `@vercel/speed-insights` are thin npm loaders for a remote collector script of about 2 KB gzip. Most of what they do fits this plan; these points change it.

| Vercel does | v2 takes from it |
| --- | --- |
| A `window.va` stub queues calls made before the script loads, then replays them | The client queues calls made before init or before consent, and replays them instead of dropping them |
| Sends `route` (`/blog/[slug]`) next to the full URL; each framework adapter computes it with `computeRoute(pathname, params)` or SvelteKit's `route.id` | A nullable `route` on events and rollups, a `computeRoute` helper in `./react`, and a Next adapter in `./next`. Reports group by route, so `/blog/*` pages add up |
| A `null` route means "router not ready", and the adapter turns off history patching once it supplies routes | The `pageviews` plugin steps aside when an adapter provides routes, so no double pageviews |
| `beforeSend(event) => event \| null` is the one redaction and drop hook, and debug mode logs the before and after | Same hook as the first plugin hook, with the diff in `[spoar]` debug output |
| `mode` defaults from `NODE_ENV`; in development nothing is sent and payloads are logged instead | Same: development sends nothing unless an endpoint is set explicitly, instead of storing localhost rows and flagging them afterwards |
| Event names, keys and values capped at 255 characters, flat primitive values only; dev throws, production strips | Same limits in the SDK and the contract schema, plus at most 25 props per event; today `meta` is an unbounded record |
| Script and intake on same-origin paths, and in v2 a per-build random path so blocklists cannot target it | The proxy path is configurable per site; the default `/_ra` is a starting point, not a fixed address |
| Server `track` forwards the visitor's user agent and IP so the event joins the browser session, and uses `waitUntil` | `createServerAnalytics` accepts the request, forwards both, and uses `waitUntil` when available |
| Build-time config from one JSON env var read with literal `process.env.X` access | Same, which fixes the "env inlining is unreliable" gotcha in the current SDK |
| Vitals sent as a `text/plain` body with `keepalive`, one request per flush, with a client-side exit for `navigator.webdriver` and Headless user agents | Already in the plan; the bot exit becomes part of the `botSignals` plugin as a pre-filter, with server scoring as the backstop |
| One build entry per framework with framework packages external | The `./react`, `./next`, `./server`, `./proxy` and `./plugins` entries follow the same pattern |

Where v2 deliberately differs: Vercel identifies visitors by a server-side request hash that resets daily and keeps no visitor across days, while v2 keeps a localStorage visitor id so returning visitors and retention work. Vercel also sends each analytics event as its own request; v2 batches.

Sources: the [vercel/analytics](https://github.com/vercel/analytics) and [vercel/speed-insights](https://github.com/vercel/speed-insights) repositories, the collector scripts they load, and Vercel's docs on [speed metrics](https://vercel.com/docs/speed-insights/metrics), [custom events](https://vercel.com/docs/analytics/custom-events) and [analytics privacy](https://vercel.com/docs/analytics/privacy-policy).

## Code rules and tooling

The generic-program-rules skill governs all v2 code; where the Elysia skill disagrees, the rules and `AGENTS.md` win.

| Source | What it means for v2 |
| --- | --- |
| generic-program-rules | `function` declarations, arrow callbacks, `type` only, no classes, no comments beyond the three allowed kinds, JSDoc with `@name`, `@description`, `@example` on every exported SDK and contract function |
| generic-program-rules | Semantic types in one `semantic.ts`: `ProjectID`, `VisitorID`, `SessionID`, `EventID`, `Timestamp`. Finite sets as literal unions (`BotReason`, `Dimension`, `ErrorCode`). `Nullable<T>` for present-but-empty |
| generic-program-rules | Oxlint with the anti-slop rule set and `func-style: declaration`, oxfmt. No object-bag parameters inside the codebase; the public factory's single options object is the documented exception |
| elysiajs skill | Feature modules with route, service and model files; `Elysia.models()` with a namespace prefix; `status()` for errors; method chaining for types. Its "prefer class for services" advice is overridden by the no-classes rule |
| api-and-interface-design skill | Contract first, one error shape, validation only at the boundary, additive changes only after 2.0, idempotency by a unique constraint rather than check-then-insert |
| api-design skill | Generate the OpenAPI document from Elysia's schema plugin and run the skill's agent-readiness and OWASP review on it before phase 4 ships |
| auth-review skill | Run it on the v2 API before the dashboard switches over, focused on the public, project and detail access levels, private projects returning 404, and the session cookie |

Budgets enforced in CI, not just written down: SDK core 5 KB and each plugin 0.6 KB min+gzip via a size check script, and ingest p95 under 100 ms in a load test run before each ingest release.

## Linting and formatting

The repo runs Oxlint and oxfmt in CI, but almost none of the house rules are enforced today. v2 fixes that before any new code lands.

| Today | Evidence |
| --- | --- |
| Oxlint pinned at 0.10.0; the current release is 1.85.0 | root `package.json` catalog, `npm view oxlint version` |
| No `.oxlintrc.json`, so only Oxlint's default correctness rules run; `func-style`, the anti-slop rules and type rules are not checked | repo root |
| oxfmt pinned at 0.45.0, current is 0.70.0, with no config file; style comes from `.editorconfig` (tabs, width 4) | root `package.json`, `.editorconfig` |
| No pre-commit hook; problems surface only in CI | `.github/workflows/ci.yml` |

v2 adopts the [Skriuw lint rulebook](https://claude.ai/artifact/JMt59NUXkw7kfSRLHxWW1x) (Oxlint 1.85.0, oxfmt 0.70.0) as the baseline, so both repos lint the same way. Changes for this repo:

- **Copied as is**: the `plugins` list, `categories.correctness: error`, every rule in its `rules` block (`func-style` with `allowTypeAnnotation`, `prefer-arrow-callback` with `allowNamedFunctions`, `no-empty`, `no-var`, `prefer-const`, `eqeqeq: smart`, the `typescript/*`, `import/no-duplicates` and `react/*` rules), the seven anti-slop rules, and the React and jsx-a11y rules it turns off.
- **House plugin**: Skriuw's `skriuw` plugin becomes `tools/oxlint/house` here with the same two rules, `house/no-silent-catch` and `house/local-type-name` on `*.tsx`. `no-silent-catch` points at `noop()`, which moves from `packages/sdk/src/utilities/noop.ts` into a shared package so the SDK, API and dashboard use one copy.
- **Overrides**: keep the tests override (`**/__tests__/**`, `*.test.*`, `*.spec.*`); drop the Storybook and `apps/workspace` overrides, which have no counterpart here.
- **Ignore patterns**: `**/node_modules/**`, `**/dist/**`, `**/.next/**`, `**/*.d.ts`, `tools/oxlint/anti-slop/**`, and `packages/ingestion/src/db/migrations/**`.
- **Added on top**: `import/no-cycle`, and `no-floating-promises` through Oxlint's type-aware mode if 1.85.0 supports it. A dropped promise in the server SDK's `flush()` loses events silently.
- **oxfmt**: Skriuw's `.oxfmtrc.json` with `printWidth: 100` and the same ignore list shape. This repo currently uses tabs from `.editorconfig`; matching Skriuw's default indentation reformats every file once. I recommend doing that in the same phase 0 PR so both repos read the same.
- **Scripts**, renamed to match Skriuw: `lint`, `lint:fix`, `format`, `format:check`, and a `check` script that runs typecheck, lint, format check and tests.
- **Pre-commit** with lefthook: `format` and `lint` on staged files only.
- **CI** keeps the existing job and adds the SDK size check and the OpenAPI diff.

Order: bump both tools and add the configs in their own PR, fix what the stricter rules flag in the existing code, then start v2 on a clean baseline. Phase 0 includes this.

**Underscore prefixes.** No `_`-prefixed functions or variables to mean private. A function is private by not being exported, and a package is private by not being in its `exports` map; code that must be shared inside a package but not published lives in an `internal/` folder that the export map leaves out. The only allowed `_` is an intentionally unused parameter or destructured value, such as `(_, index) =>`, set as `no-unused-vars` `argsIgnorePattern: "^_"`. The dashboard's unused `_geist` and `_geistMono` font consts in `apps/dashboard/src/app/layout.tsx` get removed or used.

## Build process

Only the published packages, `@spoar/sdk`, `@spoar/client` and `@spoar/debugtools`, need a build step; internal packages are imported from source, which removes today's "rebuild packages or apps see stale code" problem.

| Target | Tool | Output |
| --- | --- | --- |
| `packages/sdk` | tsdown (0.23.0, the Rolldown-based successor to tsup 8.5.1 that the repo uses today) | ESM only, one file per entry (`.`, `./plugins`, `./react`, `./next`, `./server`, `./proxy`), `.d.ts` per entry, minified, source maps; `"use client"` banner on `./react` and `./next` |
| `packages/contract` | tsdown | Private (decision 19). The SDK build bundles it from source through tsdown `noExternal`, so the SDK does not depend on it on npm |
| `packages/shared`, `packages/engine` | none | `exports` point at `src/*.ts`; Bun, the API bundler and TypeScript read them directly |
| `apps/api` | `bun build` into Vercel's Build Output API, the approach `apps/ingestion/scripts/build.ts` already uses | One bundled function plus the two MMDB files; the Elysia spike decides the Bun or Node runtime |
| `apps/dashboard` | `next build` | Unchanged |

- **ESM only for SDK 2.0.** Every current bundler and Node 22+ load ESM, and dropping the CJS copy halves the package. It is a major version anyway.
- **Task order**: `bun run --filter` already runs workspace scripts in dependency order. Turborepo is only worth adding if CI time becomes a problem, for its caching.
- **Size check**: `scripts/size-check.ts` gzips each SDK entry after build and fails CI above the budgets: core 5 KB, `./react` 1.5 KB, `./next` 1.35 KB, each plugin 0.6 KB, `speedInsights` 2.5 KB, `errors` 0.7 KB, `autocapture` 1.25 KB. Each plugin is bundled alone, the way an app that imports only that plugin pays for it.
- **Releases**: Changesets with stable versions only, published to the `latest` tag; pre mode was exited in October 2026 and the `next` tag retired. Each PR that changes `@spoar/sdk`, `@spoar/client` or `@spoar/debugtools` adds a changeset. On every push to `master`, `.github/workflows/release.yml` first runs `bun run release` (`scripts/publish.ts`), then `changeset version`, and pushes any version changes to the `changeset-release/master` branch behind one version PR. Merging that PR puts the new versions on `master`, and the push publishes them. Publishing on every push makes a failed release self-healing: once the cause is fixed, the next push publishes whatever `master` holds that npm does not. Each public package is packed with `bun pm pack` after `publishConfig.exports` is copied into `exports` and `devDependencies` are dropped, then published with `npm publish --provenance --tag latest` through npm trusted publishing (OIDC, npm 11, `id-token: write`). Prerelease versions and versions already on npm are skipped, a failed package does not stop the others, and each published one prints a `New tag:` line that becomes a git tag and a GitHub release. A manual `workflow_dispatch` run with `dry-run` packs without publishing. The build steps set `NODE_OPTIONS=--max-old-space-size=6144`, because bundling contract makes the declaration build need more than 4 GB. Until Remco enables "Allow GitHub Actions to create and approve pull requests", the version PR is opened by hand from `changeset-release/master`.
- **Migrations**: `scripts/migrate.ts` applies the numbered SQL files in order and records them in a `schema_migrations` table. It is run by hand against Neon, never on deploy, which keeps the repo rule of applying migrations manually while removing the copy-paste step.
- **Deploys**: Vercel builds `apps/api` and `apps/dashboard` per PR as previews and on `master` as production. The legacy `apps/ingestion` project stays as it is until phase 5.

## Branching

**Update, Sep 27:** the `v2` integration branch is gone. v1 was moved into `v1/` and merged into `master` ([PR #24](https://github.com/remcostoeten/analytics/pull/24)), so v1 and v2 now live side by side on one trunk.

1. `master` is the trunk. Every epic branches from `master` as `feature/*`, `fix/*` or `chore/*` and squash-merges back with green checks.
2. v1 keeps serving production from `master`: the Vercel projects `ingestion` and `analytics` build from `v1/apps/ingestion` and `v1/apps/dashboard`. Their ignored build step should skip builds when nothing under `v1/` changed.
3. v2 code never imports from `v1/`, so v2 epics cannot break production.
4. `apps/api` deploys from `master` as the Cloudflare Worker `spoar-api` on `api.analytics.remcostoeten.nl` (decision 34); the v2 `apps/dashboard` gets its own project on `master` once it is built.
5. The `@spoar` packages publish stable versions to the npm `latest` tag only. The `2.0.0-next.*` prereleases went out under `next` until October 2026, when Remco retired that tag and 2.0.0 became the first stable SDK release. 1.x lives on npm as `@remcostoeten/analytics`.
6. When v2 replaces v1 in production, `v1/` is deleted in one pull request.

## Test process

Every layer runs on `bun test` except browser end-to-end tests, which use Playwright, already installed in the dashboard. The engine's ports make most tests fast and database-free.

| Layer | What | How | Runs |
| --- | --- | --- | --- |
| Unit | Each signal, enricher, dimension, stage, SDK plugin and transport | Plain inputs through the module, table-driven; memory adapters and a fixed `Clock` and `Hasher` for determinism; happy-dom for SDK code that touches the DOM | Every push |
| Contract | SDK payloads against API schemas | Shared fixtures in `packages/contract/fixtures`: the SDK tests assert it produces them, the API tests assert it accepts them, so the two cannot drift | Every push |
| Integration | Engine against a real database; every API route and access level | PGlite running the same migration files as Neon, instead of today's hand-copied DDL in `tests/setup.ts`; routes called in-process with `app.handle(new Request(...))` through the Eden client | Every push |
| End to end | SDK in a real browser against the local API, and the dashboard | Playwright with Chromium: fixture pages load the built SDK, then assert stored events for pageviews, SPA navigation, send on tab hide, consent, ignore-self, the proxy transport and web vitals. Dashboard: public and private projects, signed in and out | Every PR |
| Bot detection | Scoring against real automation | A headless Playwright run must score 50 or more; a headed run with scripted input must score under 50 | Every PR |
| Parity | Old and new behaving the same | Phase 2: the same fixture events through `/e` and `/v2/events` give equal rows. Phase 4: each migrated dashboard view matches the old query | At those gates |
| Load | Ingest latency | k6 against a preview deploy; fails above 100 ms p95 | Before each ingest release, manual trigger |
| Manual | Blockers and browsers | Brave standard and aggressive, uBlock Origin, Firefox strict, Safari | Before each SDK release |

- **No module mocking**, per the anti-slop rule. Tests swap behaviour by passing memory adapters through ports, which the engine design exists to allow.
- **Coverage**: `bun test --coverage` with a floor of 90% lines for `engine` and `contract` and 85% for the SDK core, checked in CI. Plugins and routes are covered by the table-driven and integration layers rather than a separate number.
- **Placement**: unit and integration tests in `__tests__/` next to the code; end-to-end tests in a top-level `e2e/` workspace, since they span SDK, API and dashboard.
- **CI jobs**: one fast job on every push (lint, format, typecheck, unit, contract, integration, size check, OpenAPI diff, boundaries) and one Playwright job on pull requests. Load tests run from a manual workflow.

## Phases

The SDK is phase 3 because it needs a contract to type against and an endpoint to send to; phases 0 to 2 build exactly those and nothing more.

&#91;embedded content: roadmap · 6 phases, 5 gates\]

Each gate is a check that must pass before the next phase starts. Phase 4 can start in parallel with phase 3 once phase 2's gate passes. Phases 0 to 4 are built and run from `master`; phase 5, retiring 1.x, waits until its traffic is gone.

**Note:** analytics was removed from [remcostoeten/remcostoeten.nl](https://github.com/remcostoeten/remcostoeten.nl) together with the analytics manager, so that site sends no events right now. Reinstall it there, on SDK 2.0 once phase 3 ships or on 1.x in the meantime.
