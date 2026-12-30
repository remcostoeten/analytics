# apps/dashboard

The v2 dashboard on Next, laid out after Cloudflare's Web Analytics. It is served under the base path `/dashboard`, and the landing site in `apps/docs` rewrites `/dashboard` to it, so it opens at `https://docs.analytics.remcostoeten.nl/dashboard`.

| Route | Shows |
| --- | --- |
| `/sign-in` | GitHub sign-in through the API, in the landing page's style |
| `/` | Every project you can read, with pageviews and visitors over the last 24 hours |
| `/projects/:id`, `/projects/:id/:metric` | Web analytics for one project: a Core Web Vitals card and the metric rail (refreshed every five minutes), filters, time range, summary chart with annotations and per-series totals, a country map with the top countries, and sources. Visitors sit at the project root; the other metrics are `pageviews`, `visits` (sessions), `bounce-rate` and `duration` |
| `/projects/:id/speed/:vital` | Core Web Vitals per metric and percentile: the vitals rail, thresholds on the chart, routes and slow elements that filter on click |
| `/projects/:id/llm` | What the app's AI calls cost, per day, feature and model, with their duration and failures; in the sidebar for admins while the project records them |
| `/projects/:id/issues`, `/projects/:id/issues/:issue` | Grouped errors by status, and one issue with its events, stacks and breadcrumbs; admins resolve, ignore and reopen |
| `/projects/:id/overview` | Traffic overview in Cloudflare's layout: KPI tiles with sparklines and change, page views over time, a device donut, top countries, the human, bot and internal split, and top paths, hosts, referrers, browsers, operating systems and channels |
| `/projects/:id/realtime` | Visitors now, live events, active visitors and sessions, polled every five seconds through TanStack Query with a visible countdown |
| `/projects/:id/logs[/human\|bots\|internal]` | The raw event log: page views by outcome over time, a field sidebar with the top values per field as filters, and 50 events per page that expand to every field, with links to the session and visitor. Defaults to all traffic; needs sign-in |
| `/projects/:id/visitors`, `/projects/:id/visitors/:visitor` | The visitor list in the range, and one visitor with their facts and visits |
| `/projects/:id/recordings` | Every recording of the project, newest first, with its visitor and length; in the sidebar for signed-in members unless replay is known to be off |
| `/projects/:id/sessions/:session` | One session: a summary of what happened, the recording when there is one, and an ordered timeline of pageviews and events that jumps through the recording |
| `/projects/:id/seo`, `/projects/:id/seo/search` | For admins: the live site check with what to fix per page, and Search Console clicks, queries, pages, sitemaps and index status. The owner connects the Google account there |
| `/admin/projects`, `/admin/tokens` | Projects, their settings and keys, and API tokens, for the owner and admins |

Signed out, the home page and the aggregate views (web analytics, speed, realtime's counts and feed) show public projects only; issues, logs, visitors, session trails and the live visitor rows need sign-in, and the status and annotation controls need an admin. The view lives in the URL: `period`, `bots=include`, `split` for the chart, `items` (5, 10 or 15) for the source lists, `percentile` for speed, `status` for issues, and one parameter per filter such as `country=NL`, `route=/blog/[slug]` or `page=!/admin`. The `device` filter doubles as the speed view's device.

| Command | Does |
| --- | --- |
| `bun run dev` | Serves on port 3300, at `http://localhost:3300/dashboard` |
| `bun run build` | `next build` |
| `bun run test` | Tests for the view state, formatting, speed thresholds, issue helpers, trails, annotation placement, form helpers and cookie forwarding; `e2e/parity` holds the parity suite against a seeded API |

| Variable | Default | Does |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `https://api.analytics.remcostoeten.nl` | The API it reads from and signs in through |
| `NEXT_PUBLIC_SITE_URL` | `https://docs.analytics.remcostoeten.nl` | The landing and docs site it links back to |

The API must list the origin the browser sees as `DASHBOARD_ORIGIN`, or sign-in and the session cookie are refused: the landing origin in production, and `http://localhost:3300` when the app runs alone, set in `apps/api/.env.playground` next to the GitHub client id and secret. To try the rewrite locally, run `apps/docs` with `DASHBOARD_URL=http://localhost:3300` and set `DASHBOARD_ORIGIN=http://localhost:3200`.

The admin pages are server components that forward the browser's session cookie to the API through `@spoar/client`. Everything else, the sidebar and top bar included, is a client component on a static page, so opening or prefetching an analytics page runs no function. Client components read through the same client with `credentials: "include"` (`src/shared/api/browser-client.ts`) under TanStack Query, keyed by `scope.key(route, ...args)` (decision 26): the metric rail refetches its stats and sparklines every five minutes, since a period ends on the hour and the numbers do not change in between, the realtime panel polls its four reads every 60 seconds, and the live badge in the project header refetches the five-minute visitor count every 60 seconds (`livePolling` in `src/shared/query/read.ts`) and shares the cache entry with the realtime page. Polling pauses while the tab is hidden or the window does not have focus (`src/shared/query/focus.ts`). Every change goes through a server action in `src/modules/admin/actions.ts` or `src/modules/analytics/actions.ts`.
