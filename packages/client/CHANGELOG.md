# @spoar/client

## 2.5.1

### Patch Changes

- f8d34dc: `projects.update` accepts `domain`, so a project can follow a site that moved.

## 2.5.0

### Minor Changes

- b79bc80: `insights` and `boards` in the client and `createAdmin` store saved reads and boards per project, and `boards.published(project)` reads the public board.
- 36919f1: Saved segments: `segments` in the client and `createAdmin` stores named filter sets per project, and `segment(name)` on a scope reads with one.
- aff4259: `members.transferOwnership(login)` hands the organization to a signed-in member, and `audit.list()` reads who changed members, API tokens and project keys.
- c28396a: `@spoar/client/react` adds `useClientRead`, which gives any client read, admin reads included, as React state with `refresh`.
- 4f8ac83: `actions` in the client and `createAdmin` defines named actions over stored events, previews what their matchers hit, and reads filter and break down on them with the `action` dimension. Alert targets can subscribe to `action.triggered`.
- 6daffc7: Alert targets can subscribe to `report.daily` and `report.weekly`, which carry the visitors, pageviews, visits, bounce rate, top pages and top referrers of yesterday or the last seven days.
- 3af8a4e: `shares` creates and revokes share links, and a client with an `sl_` token reads that project's aggregate numbers; `shares.current()` names the project.
- 1e12ed8: Alert targets can be on Slack (`slack({ url })`) and take `quiet` hours in UTC, `alerts.resend(project, delivery)` queues a failed delivery again, and an action trigger `{ mode: "each" }` alerts on every match.
- 4421c4f: `replays()` filters by sessions, page, country, errors and minimum length.

## 2.4.3

### Patch Changes

- 0408b39: Compare traffic with last year and request grouped chart points or ranked changes in a breakdown.

## 2.4.2

### Patch Changes

- 025d314: Export the `CalendarDate` type, the `YYYY-MM-DD` form an annotation date accepts.
- 025d314: Read option types such as `PathsOptions`, `HeatmapOptions` and `PropKeysOptions` now come from the API's own query schemas, so they cannot drift from what the API accepts; their shapes are unchanged.

## 2.4.1

### Patch Changes

- 8fa038a: `BuiltInMetric` and `BuiltInDimension` now come from the same lists the API checks, so the client types always match the metrics and dimensions the API accepts. The accepted names are unchanged.
- 53458a0: Option types such as `Page`, `ScopeState`, `TimeseriesOptions`, `ExternalAlertInput` and `ReleaseMark` now come from the API contract, with the same shapes as before. `LogsOptions` and the new `AsDownload` helper type are exported.

## 2.4.0

### Minor Changes

- 99ca492: Add `alerts.send(project, alert)` for external alerts from deploy tools, and the `write` token scope, which marks releases and sends external alerts on the projects it lists.
- 0447c4c: Add `google` for the owner: `status()` says whether a Google account is connected for Search Console, `connect({ returnTo })` answers the address of Google's consent page, and `disconnect()` removes the account.

## 2.3.0

### Minor Changes

- 5fcbb31: Add `@spoar/sdk/llm` with `observeLlm()`, AI SDK middleware that records the tokens, cost, duration and failures of your app's model calls without sending prompts, answers or the provider key. The read client gets `llm()` on a project scope, with the cost per day, model and feature.
- 00e52e3: Add `@spoar/sdk/replay` with the `replay()` plugin, which records visits after consent with form values and page text masked, and let `createProxy` pass recordings on. It needs `@rrweb/record` and a project with session replay on. The read client gets `replays()`, `replay()`, `replayEvents()` and `deleteReplay()` on a project scope.

## 2.2.0

### Minor Changes

- f3ee679: Add `privacy()` to the project scope. It reads `GET /v2/projects/:project/privacy`, the public facts about how a project handles visitor data, and answers `NOT_FOUND` while the project's `privacyPage` switch is off. Project settings now include `privacyPage`.
- 5b90fe5: Add three reads for project admins to the project scope: `seo()`, a live check of the site against search best practices, `searchConsole()`, the Google Search Console numbers in the scope's range, and `searchIndex()`, whether Google has the most visited pages in its index.
- 5527cd0: Add `eventCatalog` to the project scope for the new `GET /v2/projects/:project/events/catalog` route: every custom event of the period with its count, first and last seen, and the value types of its props. `builtin: true` adds the events the SDK sends on its own, and `read` or `admin` tokens also get up to five string samples per prop.
- 780f9ab: Add `eventNames` and `propKeys` to the project scope for the new discovery routes, an `interval` option on `stickiness`, and `stickiness` on the admin client.
- 8dbfaa1: Projects gain `retentionEnabled`, a boolean that is off by default. Automatic deletion runs only when it is on, past `retentionDays`. Sending `retentionDays` alone never turns deletion on, and its type and default of 90 are unchanged.
- 019ae2a: Projects gain `replayEnabled` and `llmEnabled`, both off by default. They turn on session replay and LLM observability per project and are set with `PATCH /v2/projects/:project`.
- 820ad3b: `releases.mark(project, { release, date, url, note })` calls the new deploy hook, which marks a release with an automatic annotation before its first event arrives. Annotations carry a read-only `source`, `manual` or `auto`.
- e8c7962: Add `releases()` and `compareReleases({ base, head })` to the project scope for the new release list and compare routes.
- ea57d14: Add the opt-in `release.regression` alert event. `alertRoute` and `verifyAlert` read it from webhook bodies, and alert targets can subscribe to it.
- af6d87b: The speed reads take a `release` option that keeps the samples of one release.
- 0a1a186: Adds `scope.anomalies({ status })`, which lists a project's traffic anomalies in the scope's range, newest day first, and `admin.anomalies.dismiss(project, id)` and `admin.anomalies.restore(project, id)`. `system.runJob` accepts the new `anomalies` job.
- fb4746b: Add the opt-in `traffic.anomaly` alert event. `alertRoute` and `verifyAlert` read it from webhook bodies, and alert targets can subscribe to it.

### Patch Changes

- 1b9844f: In `@spoar/client` and `@spoar/sdk/admin`, an error answer without an error body now maps to the general code for its status: 403 reads as `FORBIDDEN` instead of `FORBIDDEN_ORIGIN`, and a 502 or 504 from a proxy in front of the API reads as `UNAVAILABLE` instead of `BAD_RESPONSE`.

## 2.1.0

### Minor Changes

- 1fa7840: Adds `projects.keyStatus` and `projects.checkKeys`: when a project's keys were generated and the last check, and a check that reports whether events were accepted with the current public key and, given a secret key, whether it matches the stored hash.
- 5770d89: Adds `members` to the admin namespaces: list the GitHub logins that may sign in, look a login up on GitHub, add one with a role and projects, change it and remove it. Owner only.

## 2.0.1

### Patch Changes

- 5b0507e: The `period` description now says a period ends at the start of the current UTC hour, matching the API, so today's traffic is included without `from` and `to`.

## 2.0.0

### Minor Changes

- b5c6add: `projects.remove(id)` deletes a project through the new owner-only `DELETE /v2/projects/:project`, and a project scope gains `liveVisitors({ everyMs, limit, signal })`, an async iterable that reads `realtime/visitors` on an interval until the signal aborts or a call fails.
- f626396: Every scope has `key(route, ...args)`, and `scopeKey` is exported: a serialisable key holding the project, the route, the scope's query sorted by name and the route's arguments, so a cache such as TanStack Query can dedupe and invalidate reads.

### Patch Changes

- c39bdbe: Export the `Period`, `TrafficFilter`, `StatsResponse`, `TimeseriesPoint`, `BreakdownRow` and `LiveEvent` types, so apps can type read results without the private `@spoar/contract` package.
- e9d010d: First stable release. Every version now publishes to the npm `latest` tag and the `next` tag is retired, so a plain `npm install` gets the current release.
- 2cd492f: Add `@spoar/client`, the typed read and admin client for the v2 API. `createClient` returns the combined scope over every project; `project(id)` and the names in `projects` are scopes over one project. Scopes chain with `period`, `between`, `traffic`, `human`, `environment`, `where` and `exclude`, and end in one method per read route: `stats`, `timeseries`, `breakdown`, `realtime`, `realtimeEvents`, `liveEvents`, `paths`, `retention`, `lifecycle`, `stickiness`, `heatmap`, `map`, the speed routes, issues, events, visitors, sessions, people, SQL and the CSV and SQL downloads. Metrics, dimensions, filters and project ids are literal types. The `projects`, `tokens`, `alerts`, `annotations`, `sql` and `system` namespaces hold the admin routes.
  
  `@spoar/sdk/admin` now wraps `@spoar/client`. Its read options are typed by the client: `timeseries` takes a `Metric`, `breakdown` takes a `Dimension` and `metrics` as an array instead of a comma-separated string, and `filter` keys are dimensions.

## 2.0.0-next.2

### Minor Changes

- b5c6add: `projects.remove(id)` deletes a project through the new owner-only `DELETE /v2/projects/:project`, and a project scope gains `liveVisitors({ everyMs, limit, signal })`, an async iterable that reads `realtime/visitors` on an interval until the signal aborts or a call fails.
- f626396: Every scope has `key(route, ...args)`, and `scopeKey` is exported: a serialisable key holding the project, the route, the scope's query sorted by name and the route's arguments, so a cache such as TanStack Query can dedupe and invalidate reads.

## 2.0.0-next.1

### Patch Changes

- 2cd492f: Add `@spoar/client`, the typed read and admin client for the v2 API. `createClient` returns the combined scope over every project; `project(id)` and the names in `projects` are scopes over one project. Scopes chain with `period`, `between`, `traffic`, `human`, `environment`, `where` and `exclude`, and end in one method per read route: `stats`, `timeseries`, `breakdown`, `realtime`, `realtimeEvents`, `liveEvents`, `paths`, `retention`, `lifecycle`, `stickiness`, `heatmap`, `map`, the speed routes, issues, events, visitors, sessions, people, SQL and the CSV and SQL downloads. Metrics, dimensions, filters and project ids are literal types. The `projects`, `tokens`, `alerts`, `annotations`, `sql` and `system` namespaces hold the admin routes.
  
  `@spoar/sdk/admin` now wraps `@spoar/client`. Its read options are typed by the client: `timeseries` takes a `Metric`, `breakdown` takes a `Dimension` and `metrics` as an array instead of a comma-separated string, and `filter` keys are dimensions.
