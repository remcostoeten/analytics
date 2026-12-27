# Sketch: autocapture, actions, insights, replay and LLM observability

22 November 2026. The scope and the choices below are settled in decisions 17 and 40 to 45 in [plan.md](plan.md), which win if this sketch disagrees. Details not named there can still change per epic.

The audience is solo developers whose apps get little traffic. That sets three constraints for everything below:

- Every feature is off by default and switched on per project. No feature flags; opt-in settings instead.
- Low volume means most things can be computed at read time. No materialized pipelines until a project actually needs one.
- The core SDK stays under 5 KB. Anything heavy is a separate entry point or package that loads only when used.

Left out on purpose: funnels, A/B statistics, feature flags and data pipelines. At a few hundred visitors a week a funnel or an experiment never reaches a useful sample, and there is nothing to pipe.

## What already exists

Several pieces of "rich product analytics" are already built, so the gap is smaller than the PostHog comparison suggests.

| Piece | Where |
| --- | --- |
| Breakdowns on any prop, trait or group | `breakdown/:dimension` with `prop:<key>`, `trait:<key>`, `group:<type>` |
| Filters on the same | `filter[prop:plan]=pro` and friends |
| Paths and retention | `paths`, `retention` reads |
| Group analytics | `groups()` plugin, `group:<type>` dimension |
| Explicit click and form tracking | `clicks()`, `forms()`, `outboundLinks()` plugins |
| Session trails | `sessions/:session/events` |
| Saved SQL | `saved_queries` (0025) and the SQL console |

## Packaging

No extra packages (amended 12 December 2026). Replay and LLM observability are entries of `@spoar/sdk`, like the framework adapters of decision 51, with `rrweb` and `ai` as optional peer dependencies. An app that does not import an entry does not bundle it or install its dependency.

| Feature | Ships as | Why |
| --- | --- | --- |
| Autocapture | `autocapture()` in `@spoar/sdk/plugins` | Small, no dependencies, its own 1.5 KB budget |
| Actions | Server side only | Definitions over stored events; no client code |
| Insights | API and dashboard only | Saved reads over the existing routes |
| Session replay | `@spoar/sdk/replay` | rrweb is large; the recorder lazy-loads like `speedInsights` loads `web-vitals` |
| LLM observability | `@spoar/sdk/llm` | Server-only middleware for the AI SDK |

`@spoar/sdk/replay` is a browser plugin on the existing client, so it reads consent, opt-out and `ignoreSelf` from it, and uploads over its own route. `@spoar/llm` is a server wrapper around `createServerAnalytics` and is not a browser plugin.

```ts
import { createAnalytics } from "@spoar/sdk";
import { autocapture } from "@spoar/sdk/plugins";
import { replay } from "@spoar/sdk/replay";

createAnalytics({ ...config, plugins: [autocapture(), replay({ sampleRate: 1 })] });
```

## Autocapture

A plugin that records interactions without `data-spoar-*` attributes.

- **What it records**: by default, clicks on interactive elements (`a`, `button`, `[role=button]`, `input[type=submit]`, `summary`, `label`) and form submits. Input changes, rage clicks and dead clicks are opt-in per kind. One event name, `autocapture`, with `kind` set to `click`, `submit`, `change`, `rage` or `dead`.
- **Props**: `selector` (a short stable CSS path, preferring `id`, `data-testid` and `name` over nth-child), `tag`, `text` (trimmed visible text, at most 64 characters), `href` (path only, query stripped, token-like segments replaced with `:redacted`) and `route`.
- **Never recorded**: input values, anything inside `[data-spoar-ignore]`, password fields, fields with `autocomplete` set to `email`, `tel`, `cc-*` or similar, `contenteditable` regions, and the `text` of anything inside `[data-spoar-mask]`.
- **Rage clicks**, opt-in: three or more clicks within one second inside a 30 px radius send `kind: "rage"`. For a small app this is the most useful signal autocapture gives: a button that does not work.
- **Dead clicks**, opt-in and built last in this epic: a click followed by no DOM mutation, navigation or network request within one second. Needs a `MutationObserver`, so it sits behind an option.
- **Interplay**: an element with `data-spoar-click` keeps sending `click` through the `clicks()` plugin, and autocapture skips it so nothing counts twice.
- **Budget**: under 1.5 KB, plus 0.6 KB for the dead click chunk.

Storage is the existing `events` table. The `(project_id, name, ts)` index already covers it.

## Actions

Named definitions over stored events, made after the fact. They are what turns autocapture into something readable: "Clicked upgrade" instead of `button.cta > span`.

```ts
type ActionMatcher =
  | { event: string; props?: { [key: string]: PropValue } }
  | { autocapture: { selector?: string; text?: string; href?: string } }
  | { pageview: { path: string } };

type Action = Entity & {
  projectId: ProjectID;
  name: string;
  matchers: ActionMatcher[];
};
```

- **Matching**: any matcher hits. Prop values compare by JSON type, so `1` does not match `"1"`. `path`, `href` and `text` accept a glob, `selector` matches exactly or as a suffix. Matchers compile to a SQL `WHERE` clause at read time; at this traffic there is no reason to materialize.
- **Reads**: `action` becomes a dimension and a filter, so `filter[action]=upgrade-click`, `breakdown/action` and `timeseries?filter[action]=...` work with no new routes.
- **Routes**: `GET`, `POST`, `PATCH` and `DELETE` on `/v2/projects/:project/actions`, plus `actions` in the admin SDK.
- **Dashboard**: "Create action from this" on any autocapture row in the event log, and later from a click in the replay player.
- **Alerts**: an action can be an alert trigger ("first signup today"). Fits the existing alerts queue.
- **Storage**: one `actions` table with `matchers jsonb`.

## Insights

The query engine is already there. What is missing is a way to build a read in the dashboard, save it and put several on a board.

- **An insight is a saved read**: `kind` (`trend`, `breakdown`, `paths`, `retention`, `stickiness`, `lifecycle` or `sql`), the same query parameters the REST route takes stored as JSON, a chart type and a name. Running an insight calls the route it names, so access rules and caching come for free. An insight of kind `sql` cannot go on a public board, because anonymous viewers have no SQL access.
- **Boards**: an ordered list of insights with sizes. A project can mark a board as its public dashboard.
- **Builder**: pick a metric, an event or action, filters and an optional breakdown. Autocomplete needs `GET /v2/projects/:project/events/names` and `GET /v2/projects/:project/props/keys`, which follow the project's read access and list distinct names and keys from the last 30 days.
- **Two existing reads** to reuse:
  - `stickiness`: how many days in a week or month each visitor was active, as a histogram.
  - `lifecycle`: per interval, visitors who are new, returning, resurrected or gone dormant. The `visit_number` and `days_since_previous_visit` dimensions already do most of the work.
- **Saved segments**, already the next item on the plan after Search Console, slot in here: an insight can reference a segment instead of repeating its filters.
- **Storage**: `insights` and `boards` tables. `saved_queries` stays for SQL and an insight of kind `sql` points to one.

## Session replay

Built as described in decision 45 and the [session replay guide](../../apps/docs/content/docs/guides/session-replay.mdx). Left out of the first version: an S3-compatible bucket adapter, filters on the replay list, counts of errors and rage clicks per recording, and links to a recording from an issue.

## LLM observability

Built as described in decision 44 and the [AI costs guide](../../apps/docs/content/docs/guides/ai-costs.mdx). Left out of the first version: storing prompts and responses, wrappers for the OpenAI and Anthropic clients, a trace view and cost per visitor.

## Order

1. **Autocapture**. Small, and everything after it uses its events.
2. **Actions**. Makes autocapture readable and reuses the read routes.
3. **Insights and boards**. Mostly dashboard work on routes that exist.
4. **LLM observability**. Server-only and reuses the server SDK; the price table is the only new upkeep.
5. **Session replay**. New ingest route, object storage, retention job and player. Worth starting with a spike on chunk sizes and R2 cost per thousand sessions. The rrweb 2.2.2 recorder is about 23 KB gzipped and loads only once recording starts.

## Not in this scope

An "ask your analytics" assistant on your own LLM key is a different feature from observing your app's LLM calls. It is not part of the LLM observability epic and would need its own epic and decision row.
