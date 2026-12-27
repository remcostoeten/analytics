# Build-out of the unbuilt features

On 27 December 2026 Remco asked for every promised or planned feature that had not shipped to be built in one run. This file is the checklist for that run. Tick a line in the pull request that finishes it.

Rules for the run: one pull request per line or small group, squash-merged with green checks. Additive Neon migrations (dry run first) and Cloudflare changes are cleared. Nothing deletes existing data. An item without a decision row in [plan.md](plan.md) gets one in the pull request that builds it, starting at 55. Migrations in this run start at 0052.

Still not planned: goals, funnels, experiment statistics, feature flags, click heatmaps, surveys, data pipelines and capture of LLM prompts or responses.

## Claims and production

- [x] Error tracking copy on the landing page, README status, framework table in the docs index, Preact guide
- [x] Session replay on the hosted API: private R2 bucket, `REPLAY_BUCKET` binding, migration 0049 applied
- [x] The hosted API records its own errors: `INTERNAL_PROJECT_SECRET`
- [x] Mail alerts on the hosted API: Resend with `RESEND_API_KEY` and `MAIL_FROM`
- [x] Alert job: runs every hour from a Durable Object alarm (decision 56). #78 stays open for the 10 minute interval, which the free Neon compute hours do not cover

## Issues

- [x] Autocapture: dead clicks (#218), autocapture in the dashboard (#219), close the epic (#215)
- [x] Projects and API tokens in `@spoar/sdk/admin` (#88)
- [x] Owner transfer and audit log (#86)
- [x] Actions: table, routes and admin SDK (#221)
- [x] Actions: matchers compiled to SQL, `action` dimension and filter (#222)
- [x] Actions: dashboard (#223)
- [x] Actions: alert trigger (#224)
- [x] Insights and boards: tables and routes (#229)
- [x] Insight builder (#230)
- [x] Boards and the public board (#231)

## Planned in the docs

- [x] Saved segments: named filter sets per project, usable in reads, insights and the public board
- [x] Share links: a revocable read link to one project's aggregate dashboard
- [x] Embeds: a shared view that renders inside an iframe
- [x] Alerts: Slack channel, quiet hours per target, resend of a failed delivery
- [x] Event webhooks: deliver chosen events to a project's targets
- [x] Email reports and daily digests per target
- [x] React hooks over the admin client's reads
- [x] Source maps: upload route, upload CLI in `@spoar/sdk`, original file and line in issues
- [x] Replay: list filters, a link from an issue to its recording
- [x] Replay storage on S3-compatible services for hosts other than Cloudflare
- [x] LLM wrappers for the OpenAI and Anthropic clients
- [x] Debug console: a pipeline query language compiled to SQL behind a toggle
- [x] Realtime hub on a Durable Object
