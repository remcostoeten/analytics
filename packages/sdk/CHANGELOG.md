# @spoar/sdk

## 2.8.1

### Patch Changes

- f8d34dc: `projects.update` accepts `domain`, so a project can follow a site that moved.

## 2.8.0

### Minor Changes

- b79bc80: `insights` and `boards` in the client and `createAdmin` store saved reads and boards per project, and `boards.published(project)` reads the public board.
- 36919f1: Saved segments: `segments` in the client and `createAdmin` stores named filter sets per project, and `segment(name)` on a scope reads with one.
- 4f8ac83: `actions` in the client and `createAdmin` defines named actions over stored events, previews what their matchers hit, and reads filter and break down on them with the `action` dimension. Alert targets can subscribe to `action.triggered`.
- 6daffc7: Alert targets can subscribe to `report.daily` and `report.weekly`, which carry the visitors, pageviews, visits, bounce rate, top pages and top referrers of yesterday or the last seven days.
- 046fff1: `autocapture({ kinds: ["click", "submit", "dead"] })` records clicks that change nothing: no DOM change, resource load, navigation, scroll or focus move within a second.
- 1e12ed8: Alert targets can be on Slack (`slack({ url })`) and take `quiet` hours in UTC, `alerts.resend(project, delivery)` queues a failed delivery again, and an action trigger `{ mode: "each" }` alerts on every match.
- c5850f9: `npx @spoar/sdk sourcemaps upload --dir <build>` uploads a release's source maps, so error stacks in the dashboard show the original file, line and function.
- c71d9e6: `createAdmin` from `@spoar/sdk/admin` has `projects` (list, get, create, update, rotate and check keys) and `tokens` (list, create, revoke), so scripts no longer call those routes by hand.
- f172496: `observeOpenAI` from `@spoar/sdk/llm/openai` and `observeAnthropic` from `@spoar/sdk/llm/anthropic` record the calls of the official clients, without the AI SDK.

### Patch Changes

- f172496: `flush()` on the server client now waits for events that are already being sent, instead of returning while they are still on the way.
- deef371: The SQL console has a Pipeline mode: `events | where name == "signup" | summarize count() by path` compiles to SQL.
- Updated dependencies [deef371]
  - @spoar/debugtools@0.4.0

## 2.7.0

### Minor Changes

- a3f3913: Support Effect 4. Import from `@spoar/sdk/effect/v4`, `@spoar/sdk/effect/v4/server` and `@spoar/sdk/effect/v4/http`. The existing `@spoar/sdk/effect` entries stay on Effect 3.

## 2.6.2

### Patch Changes

- 0408b39: Compare traffic with last year and request grouped chart points or ranked changes in a breakdown.

## 2.6.1

### Patch Changes

- 53458a0: The browser and server `track` signatures now share one `EventArgs` type, so both decide in the same way which props an event takes. Accepted arguments are unchanged. The types used in public signatures are now exported: `EventArgs`, `Envelope`, `Handlers`, `Hooks`, `Listener` and `SendResult` from `@spoar/sdk`, `ServerArgs`, `Handler` and `VisitorDetails` from `@spoar/sdk/server`, and `AdminStickinessOptions`, `Dimension`, `Metric`, `ExternalAlertInput`, `MailOptions` and `UrlOptions` from `@spoar/sdk/admin`.
- Updated dependencies [53458a0]
  - @spoar/debugtools@0.3.1

## 2.6.0

### Minor Changes

- 99ca492: `verifyAlert` and `alertRoute` accept the new `external` alert event, which tools outside Spoar send through `POST /v2/projects/:project/alerts/external`.

## 2.5.0

### Minor Changes

- 5fcbb31: Add `@spoar/sdk/llm` with `observeLlm()`, AI SDK middleware that records the tokens, cost, duration and failures of your app's model calls without sending prompts, answers or the provider key. The read client gets `llm()` on a project scope, with the cost per day, model and feature.
- 00e52e3: Add `@spoar/sdk/replay` with the `replay()` plugin, which records visits after consent with form values and page text masked, and let `createProxy` pass recordings on. It needs `@rrweb/record` and a project with session replay on. The read client gets `replays()`, `replay()`, `replayEvents()` and `deleteReplay()` on a project scope.

## 2.4.0

### Minor Changes

- 5527cd0: Add `eventCatalog` to the project scope for the new `GET /v2/projects/:project/events/catalog` route: every custom event of the period with its count, first and last seen, and the value types of its props. `builtin: true` adds the events the SDK sends on its own, and `read` or `admin` tokens also get up to five string samples per prop.
- 780f9ab: Add `eventNames` and `propKeys` to the project scope for the new discovery routes, an `interval` option on `stickiness`, and `stickiness` on the admin client.
- 8dbfaa1: Projects gain `retentionEnabled`, a boolean that is off by default. Automatic deletion runs only when it is on, past `retentionDays`. Sending `retentionDays` alone never turns deletion on, and its type and default of 90 are unchanged.
- 019ae2a: Projects gain `replayEnabled` and `llmEnabled`, both off by default. They turn on session replay and LLM observability per project and are set with `PATCH /v2/projects/:project`.
- ed061bc: Fill `release` from build variables when the app does not set it. `<Analytics />` from `@spoar/sdk/next` reads `NEXT_PUBLIC_SPOAR_RELEASE` or `NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA`, and `createServerAnalytics` reads the full list of decision 48, ending with `GITHUB_SHA`. A 40-character commit SHA is shortened to 7 characters. An explicit `release` and the config variable still win.
- 820ad3b: `releases.mark(project, { release, date, url, note })` calls the new deploy hook, which marks a release with an automatic annotation before its first event arrives. Annotations carry a read-only `source`, `manual` or `auto`.
- ea57d14: Add the opt-in `release.regression` alert event. `alertRoute` and `verifyAlert` read it from webhook bodies, and alert targets can subscribe to it.
- ee8c4bc: Add the `autocapture()` plugin. It sends one `autocapture` event for clicks and form submits, with opt-in `change` and `rage` kinds, and never records input values.
- 533e563: Add framework adapters as entries of `@spoar/sdk`: `./vue` (a Vue plugin, `useAnalytics` and `trackRouter`), `./svelte` and `./svelte/kit` (Svelte context, an error hook and SvelteKit navigation), `./solid` and `./solid/router` (a provider, `useAnalytics`, `useReportError` and `useRoutePageviews`), and `./effect`, `./effect/server` and `./effect/platform` (an `Analytics` service with browser and server layers, `reportDefects` and a proxy route handler). Each framework is an optional peer dependency.
- fb4746b: Add the opt-in `traffic.anomaly` alert event. `alertRoute` and `verifyAlert` read it from webhook bodies, and alert targets can subscribe to it.

### Patch Changes

- 1b9844f: In `@spoar/client` and `@spoar/sdk/admin`, an error answer without an error body now maps to the general code for its status: 403 reads as `FORBIDDEN` instead of `FORBIDDEN_ORIGIN`, and a 502 or 504 from a proxy in front of the API reads as `UNAVAILABLE` instead of `BAD_RESPONSE`.

## 2.3.0

### Minor Changes

- 0493f47: The debug console opens on the page you are looking at. **This page** shows the current path's visitors, pageviews, bounce rate, referrers, Web Vitals and issues, and can pin click counts on elements marked with `data-spoar-click`. **My events** lists every event this tab sent, with whether the API accepted it, rejected it or the SDK dropped it. **Count my visits** opts this browser out of tracking, and **Annotate** adds a chart annotation for a release or a post. SQL moves behind the new `tabs` option. `<Analytics debugConsole />` hands its client to the console, and `error` listeners receive the rejected event as a third argument.
- ab6a642: Reads the Spoar names next to the old `ra` ones: `NEXT_PUBLIC_SPOAR_CONFIG`, `PUBLIC_SPOAR_CONFIG`, `VITE_SPOAR_CONFIG` and `SPOAR_CONFIG`, the `?spoar=` URL flags, `data-spoar-click` and `data-spoar-prop-*`, `<meta name="spoar-not-found">`, and `x-spoar-signature` and `x-spoar-timestamp` in `verifyAlert`. The old names keep working, and the Spoar names win when both are set. Console lines start with `[spoar]`. A 1.x session id in `sessionStorage` is no longer carried over; the 1.x visitor id still is.

### Patch Changes

- e11396f: Depend on `@spoar/debugtools` `^0.2.0`. 2.2.0 pinned 0.1.0, which has no `./gate` entry, so a Next build that loads `<Analytics>` from `@spoar/sdk/next` could not resolve the debug console gate.
- Updated dependencies [0493f47]
  - @spoar/debugtools@0.3.0

## 2.2.0

### Minor Changes

- a53103b: Add `debugConsole` to `<Analytics>` from `@spoar/sdk/next`. When set, it lazily loads a small gate that opens the debug console from `@spoar/debugtools` for project admins on Ctrl+Shift+K, through a popup on the API, on any domain. Visitors send no request for it. Pass `debugConsole={{ api }}` for a self-hosted API. `@spoar/debugtools` is now a dependency.

### Patch Changes

- Updated dependencies [c8d6421]
- Updated dependencies [a53103b]
- Updated dependencies [3b7eddf]
  - @spoar/debugtools@0.2.0

## 2.1.0

### Minor Changes

- bd74ebe: New `privacySignals` option. `"ignore"` keeps sending when the browser has Do Not Track or Global Privacy Control on; the default `"respect"` drops those events as before. Brave turns Global Privacy Control on by default, so its visitors were never counted.

### Patch Changes

- beee5bb: The pageviews plugin counts a page restored from the back/forward cache again, and waits until a prerendered page is opened before counting it.

## 2.0.0

### Major Changes

- 433591a: SDK 2.0: an ESM-only rewrite with a typed browser client, plugins, and new `./react`, `./next`, `./server` and `./proxy` entries. The browser client batches events, keeps visitors without cookies, honours consent and opt-out, and reads its options from `NEXT_PUBLIC_RA_CONFIG`, `PUBLIC_RA_CONFIG` or `VITE_RA_CONFIG`. `./react` adds `AnalyticsProvider`, `useAnalytics`, `TrackClick`, `ErrorBoundary`, `useRoutePageviews` and `computeRoute`; `./next` adds the `Analytics` route adapter; `./server` adds `createServerAnalytics`, which forwards the visitor's IP and user agent and uses `waitUntil`; `./proxy` adds `createProxy` and `createPageCounter` for a same-origin ingest path.

### Minor Changes

- 07effe4: Alerts: a new `./admin` entry with `createAdmin`, whose `alerts` methods (`sync`, `list`, `set`, `remove`, `test`, `rotate`, `deliveries`, `status`) manage a project's alert targets and whose `stats`, `timeseries`, `breakdown`, `lifecycle` and `issues` methods call the read routes, each answering a `Result` that never throws; and the `mail`, `webhook` and `discord` target builders, typed so that an empty or malformed address list, a non-`https://` URL, an unknown event or two targets with the same name is a type error. `./server` adds `alertRoute`, a route handler that checks the signature and timestamp of an alert webhook and runs one typed handler per event, and `verifyAlert`, the same check without the routing.
- b892d01: Annotations: `admin.annotations` in `./admin` with `list`, `create`, `update` and `remove` over `/v2/projects/:project/annotations`. Dates are a `Date`, a calendar date or an ISO 8601 timestamp; a malformed date, a non-http(s) URL, an unknown `kind` or an empty update is a type error.
- 5759d5a: Group analytics. The contract adds `WireGroups` (up to 5 `type: id` pairs), an optional `groups` field on `WireEvent`, `groups` on `EventRow` and the built-in `group` event. The SDK adds the `groups<Groups>()` plugin with typed `set(type, id, traits?)` and `leave(type)`, `group()` and a `groups` request option on the server client, and the `GroupMap`, `GroupType` and `GroupTraits` types.
- f385d23: Alerts gain the opt-in `speed.drop` event: `AlertEventName` adds it, `IssueAlertName` holds the issue events, and `AlertEvent` is the union of `IssueAlert` and the new `SpeedAlert`. `alertRoute` and `verifyAlert` accept it, with `event.speed` typed in its handler.

### Patch Changes

- e9d010d: First stable release. Every version now publishes to the npm `latest` tag and the `next` tag is retired, so a plain `npm install` gets the current release.
- a49f86d: Hash routers (`#/path`) now report the path inside the hash instead of `/`, in pageviews and in the `engagement`, `scrollDepth` and `speedInsights` plugins. `computeRoute` turns the splat params of React Router (`*`) and TanStack Router (`_splat`) into `[...splat]` instead of falling back to the raw path. The Next adapter also sends a pageview when only the query string changes, as the default `pageviews` plugin already did.
- 73de052: Browser client fixes. Do Not Track and Global Privacy Control are honoured: events are dropped with the reason `dnt` and nothing is stored. `__ra` is not written until consent allows it, except the visitor's own consent, opt-out and debug choices; the 1.x keys are read at once but moved and removed only once allowed. Every write re-reads `__ra` and changes only its own fields, and a `storage` listener picks up consent and opt-out changes from other tabs, so a revoke in one tab stops the others at once and is not overwritten. Batches stay under the 60 KB body limit, and a single event over it is dropped as a 413. A `Retry-After` header is honoured, capped at 16 seconds. Batches waiting between retries are sent when the page unloads. Events rejected inside a 202 are reported through `on("error")` as `RA_INGEST_REJECTED` and logged in debug mode. `?ra=nodebug` turns debug output off again. An empty `key` leaves the `key` query parameter out. `reset()` clears the route. The `notFound` plugin reports each page once instead of twice on the first load.
- 73de052: `createProxy` forwards the page's `Origin` (the site's own origin when the browser sent none) and the admin session cookie `ra.session_token`, plain or `__Secure-` prefixed, and no other cookie, so proxied events get their host, localhost and preview flags, and a signed-in admin's events are internal. It refuses bodies over 60 KB, the API's own limit. `createServerAnalytics` forwards the site's origin and the admin session cookie from a passed `request` or `headers`, takes an `origin` option on the client or per call for events sent without a request, sends events for different origins or sessions in separate requests, and exports `serverVisitor`, the id of events sent without a visitor or session.
- 1dd8040: Declare `@types/react` as an optional peer dependency, so the `./react` and `./next` declarations resolve to the app's own React types under isolated installs. Without it, a workspace with more than one `@types/react` version typed the provider's `children` with whichever copy was hoisted, and `<AnalyticsProvider>` failed to typecheck in apps on the other version.
- 2649b4b: The contract adds a `./limits` entry with `maxEventsPerBatch`, `maxBodyBytes`, `maxGroups`, `maxGroupId` and `groupTypePattern`, still re-exported from the root. The SDK reads its group limits, server batch size and proxy body limit from it, so the proxy now refuses bodies over 60 KB, the same limit as `POST /v2/events`, instead of 64 KB.
- e37cc23: Publish under the `@spoar` scope. The `errors` plugin trims its breadcrumbs with one `splice`, keeping it under its 0.7 KB budget.
- 2cd492f: Add `@spoar/client`, the typed read and admin client for the v2 API. `createClient` returns the combined scope over every project; `project(id)` and the names in `projects` are scopes over one project. Scopes chain with `period`, `between`, `traffic`, `human`, `environment`, `where` and `exclude`, and end in one method per read route: `stats`, `timeseries`, `breakdown`, `realtime`, `realtimeEvents`, `liveEvents`, `paths`, `retention`, `lifecycle`, `stickiness`, `heatmap`, `map`, the speed routes, issues, events, visitors, sessions, people, SQL and the CSV and SQL downloads. Metrics, dimensions, filters and project ids are literal types. The `projects`, `tokens`, `alerts`, `annotations`, `sql` and `system` namespaces hold the admin routes.
  
  `@spoar/sdk/admin` now wraps `@spoar/client`. Its read options are typed by the client: `timeseries` takes a `Metric`, `breakdown` takes a `Dimension` and `metrics` as an array instead of a comma-separated string, and `filter` keys are dimensions.
- 66ca388: `speedInsights` asks web-vitals for every LCP, INP and CLS change and keeps the latest value per metric id, so those values are sent even when a page unloads without a visibility change.
- 6dc1629: `./admin` maps the new `AUTH_REQUIRED`, `ORIGIN_NOT_ALLOWED` and `WIDGET_REPORTS_DISABLED` error codes to their statuses.

## 2.0.0-next.3

### Patch Changes

- 1dd8040: Declare `@types/react` as an optional peer dependency, so the `./react` and `./next` declarations resolve to the app's own React types under isolated installs. Without it, a workspace with more than one `@types/react` version typed the provider's `children` with whichever copy was hoisted, and `<AnalyticsProvider>` failed to typecheck in apps on the other version.

## 2.0.0-next.2

### Patch Changes

- 2cd492f: Add `@spoar/client`, the typed read and admin client for the v2 API. `createClient` returns the combined scope over every project; `project(id)` and the names in `projects` are scopes over one project. Scopes chain with `period`, `between`, `traffic`, `human`, `environment`, `where` and `exclude`, and end in one method per read route: `stats`, `timeseries`, `breakdown`, `realtime`, `realtimeEvents`, `liveEvents`, `paths`, `retention`, `lifecycle`, `stickiness`, `heatmap`, `map`, the speed routes, issues, events, visitors, sessions, people, SQL and the CSV and SQL downloads. Metrics, dimensions, filters and project ids are literal types. The `projects`, `tokens`, `alerts`, `annotations`, `sql` and `system` namespaces hold the admin routes.
  
  `@spoar/sdk/admin` now wraps `@spoar/client`. Its read options are typed by the client: `timeseries` takes a `Metric`, `breakdown` takes a `Dimension` and `metrics` as an array instead of a comma-separated string, and `filter` keys are dimensions.

## 2.0.0-next.1

### Major Changes

- 433591a: SDK 2.0: an ESM-only rewrite with a typed browser client, plugins, and new `./react`, `./next`, `./server` and `./proxy` entries. The browser client batches events, keeps visitors without cookies, honours consent and opt-out, and reads its options from `NEXT_PUBLIC_RA_CONFIG`, `PUBLIC_RA_CONFIG` or `VITE_RA_CONFIG`. `./react` adds `AnalyticsProvider`, `useAnalytics`, `TrackClick`, `ErrorBoundary`, `useRoutePageviews` and `computeRoute`; `./next` adds the `Analytics` route adapter; `./server` adds `createServerAnalytics`, which forwards the visitor's IP and user agent and uses `waitUntil`; `./proxy` adds `createProxy` and `createPageCounter` for a same-origin ingest path.

### Minor Changes

- 07effe4: Alerts: a new `./admin` entry with `createAdmin`, whose `alerts` methods (`sync`, `list`, `set`, `remove`, `test`, `rotate`, `deliveries`, `status`) manage a project's alert targets and whose `stats`, `timeseries`, `breakdown`, `lifecycle` and `issues` methods call the read routes, each answering a `Result` that never throws; and the `mail`, `webhook` and `discord` target builders, typed so that an empty or malformed address list, a non-`https://` URL, an unknown event or two targets with the same name is a type error. `./server` adds `alertRoute`, a route handler that checks the signature and timestamp of an alert webhook and runs one typed handler per event, and `verifyAlert`, the same check without the routing.
- b892d01: Annotations: `admin.annotations` in `./admin` with `list`, `create`, `update` and `remove` over `/v2/projects/:project/annotations`. Dates are a `Date`, a calendar date or an ISO 8601 timestamp; a malformed date, a non-http(s) URL, an unknown `kind` or an empty update is a type error.
- 5759d5a: Group analytics. The contract adds `WireGroups` (up to 5 `type: id` pairs), an optional `groups` field on `WireEvent`, `groups` on `EventRow` and the built-in `group` event. The SDK adds the `groups<Groups>()` plugin with typed `set(type, id, traits?)` and `leave(type)`, `group()` and a `groups` request option on the server client, and the `GroupMap`, `GroupType` and `GroupTraits` types.
- f385d23: Alerts gain the opt-in `speed.drop` event: `AlertEventName` adds it, `IssueAlertName` holds the issue events, and `AlertEvent` is the union of `IssueAlert` and the new `SpeedAlert`. `alertRoute` and `verifyAlert` accept it, with `event.speed` typed in its handler.

### Patch Changes

- a49f86d: Hash routers (`#/path`) now report the path inside the hash instead of `/`, in pageviews and in the `engagement`, `scrollDepth` and `speedInsights` plugins. `computeRoute` turns the splat params of React Router (`*`) and TanStack Router (`_splat`) into `[...splat]` instead of falling back to the raw path. The Next adapter also sends a pageview when only the query string changes, as the default `pageviews` plugin already did.
- 73de052: Browser client fixes. Do Not Track and Global Privacy Control are honoured: events are dropped with the reason `dnt` and nothing is stored. `__ra` is not written until consent allows it, except the visitor's own consent, opt-out and debug choices; the 1.x keys are read at once but moved and removed only once allowed. Every write re-reads `__ra` and changes only its own fields, and a `storage` listener picks up consent and opt-out changes from other tabs, so a revoke in one tab stops the others at once and is not overwritten. Batches stay under the 60 KB body limit, and a single event over it is dropped as a 413. A `Retry-After` header is honoured, capped at 16 seconds. Batches waiting between retries are sent when the page unloads. Events rejected inside a 202 are reported through `on("error")` as `RA_INGEST_REJECTED` and logged in debug mode. `?ra=nodebug` turns debug output off again. An empty `key` leaves the `key` query parameter out. `reset()` clears the route. The `notFound` plugin reports each page once instead of twice on the first load.
- 73de052: `createProxy` forwards the page's `Origin` (the site's own origin when the browser sent none) and the admin session cookie `ra.session_token`, plain or `__Secure-` prefixed, and no other cookie, so proxied events get their host, localhost and preview flags, and a signed-in admin's events are internal. It refuses bodies over 60 KB, the API's own limit. `createServerAnalytics` forwards the site's origin and the admin session cookie from a passed `request` or `headers`, takes an `origin` option on the client or per call for events sent without a request, sends events for different origins or sessions in separate requests, and exports `serverVisitor`, the id of events sent without a visitor or session.
- 2649b4b: The contract adds a `./limits` entry with `maxEventsPerBatch`, `maxBodyBytes`, `maxGroups`, `maxGroupId` and `groupTypePattern`, still re-exported from the root. The SDK reads its group limits, server batch size and proxy body limit from it, so the proxy now refuses bodies over 60 KB, the same limit as `POST /v2/events`, instead of 64 KB.
- e37cc23: Publish under the `@spoar` scope. The `errors` plugin trims its breadcrumbs with one `splice`, keeping it under its 0.7 KB budget.
- 66ca388: `speedInsights` asks web-vitals for every LCP, INP and CLS change and keeps the latest value per metric id, so those values are sent even when a page unloads without a visibility change.
- 6dc1629: `./admin` maps the new `AUTH_REQUIRED`, `ORIGIN_NOT_ALLOWED` and `WIDGET_REPORTS_DISABLED` error codes to their statuses.
