<h1 align="center">Spoar</h1>

Self-hosted, privacy-first web analytics: a browser and server SDK, an API for ingest and reads, and a dashboard, on your own Postgres.

The API runs on [api.analytics.remcostoeten.nl](https://api.analytics.remcostoeten.nl), its docs on [docs.analytics.remcostoeten.nl](https://docs.analytics.remcostoeten.nl) and the dashboard under [/dashboard](https://docs.analytics.remcostoeten.nl/dashboard) on the docs domain. The frozen 1.x code, which still serves 1.x clients, lives in [`v1/`](v1/README.md).

- [`@spoar/sdk`](https://www.npmjs.com/package/@spoar/sdk) tracks pageviews, events, errors and speed from the browser and the server, with React and Next entries and a first-party proxy.
- [`@spoar/debugtools`](packages/debugtools) is a debug console for admins on their own site, with the numbers for the page in front of you, the events your tab sent and an opt-in SQL editor. Visitors never download it.

## Install

```bash
npm install @spoar/sdk
```

## Self-host

```bash
bun install
DATABASE_URL=postgres://... bun run setup --owner your-github-login --project my-site --domain example.com
```

This migrates the database, allows your GitHub login to sign in and creates the first project with its keys. The [self-hosting guide](apps/docs/content/docs/guides/self-host.mdx) covers the environment in [`apps/api/.env.example`](apps/api/.env.example), deploying the API and scheduling the jobs.

## Development

Requires Bun 1.3.

```bash
bun install          # install every workspace
bun run test         # run all tests
bun run typecheck    # typecheck every workspace
bun run dev:v1       # start the v1 dashboard
```

How the repo is organised and how work is done is in [AGENTS.md](AGENTS.md).

<br/>

xxx,<br/>
[Remco Stoeten](https://remcostoeten.com)<br/>
<small>MIT</small>
