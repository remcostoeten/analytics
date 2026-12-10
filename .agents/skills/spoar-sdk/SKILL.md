---
name: spoar-sdk
description: Change the published Spoar packages @spoar/sdk, @spoar/client or @spoar/debugtools, including SDK plugins, the browser core, the react, next, server, proxy and admin entries, gzip size budgets, the spoar and ra naming aliases, debugtools styles and changesets. Use for any edit under packages/sdk, packages/client or packages/debugtools, and before adding a plugin, entry or public option.
---

# Change the SDK, client or debug console

These three packages publish to npm. Every change needs a changeset, keeps old names working, and stays inside its size budget.

## Package map

- `packages/sdk/src/core/client.ts`: `createAnalytics`, one closure factory holding config, consent, opt-out, identity and the send path (`limitProps`, `buildEvent`, plugin `beforeSend` chain, `config.beforeSend`, hold while waiting for start or consent, `queue.add`).
- `core/queue.ts`: batches of 20 or 5 s, 60 KB bodies, retries on network, 429 and 5xx at 1, 4, 16 s, persists after the last retry. `transports/beacon.ts`: `fetch` with `keepalive` and a `text/plain` body, `sendBeacon` on unload.
- `core/storage.ts`: one localStorage key `__ra`; session in sessionStorage `__ra_session`. No cookies.
- `core/plugin-host.ts`: `definePlugin({ name, setup(client) => cleanup })`. Hooks: `beforeSend`, `onPage`, `onHidden`, `onConsent`.
- `src/plugins/*.ts`, barrel `plugins/index.ts`. `react/`, `next/`, `server/`, `proxy/`, `admin/` are the other entries.
- `packages/client/src`: `create-client.ts`, `scope.ts`, `reads/*.ts`, `admin/*.ts`, `send.ts`, `types.ts`.
- `packages/debugtools/src`: `loader/`, `gate/`, `widget/`, `page/`, `events/`, `live/`, `actions/`, `panel/`, `source.ts`, `host.ts`, `styles/`.

## Size budgets

`scripts/size-check.ts` gzips the built entries. Budgets: core 5 KB, `react` 1.5 KB, `next` 1.15 KB, each plugin 0.6 KB, except `autocapture` 1.25, `speed-insights` 2.5 and `errors` 0.7; debugtools loaders 1 KB each and `gate` 1.25 KB.

The core is at about 4.99 KB and `errors` at its limit. Before and after a change:

```bash
bun run --filter @spoar/debugtools build && bun run --filter @spoar/sdk build && bun run size
```

Ways the code stays small, which new code follows: short internal names, plain string codes instead of enums, features in plugins instead of the core, lazy `import()` for anything optional, `AbortController` signals for listener cleanup, reusing existing hooks (decision 39 passed the rejected event as a third argument to `error` listeners rather than adding API). Raising a budget needs a decision row in `docs/v2/plan.md` and an edit to `pluginExceptions`, which `scripts/__tests__/size-check.test.ts` covers.

## Add a plugin

1. `packages/sdk/src/plugins/<name>.ts` exporting a factory that returns `definePlugin(...)`. Start `setup` with `if (typeof window === "undefined") return noop;`.
2. Plugins never import each other; the core imports no plugin except `pageviews`.
3. Inject anything time, randomness or network related through options (`random`, `schedule`, `load`) so tests need no mocking.
4. Export it from `plugins/index.ts`. It gets a 0.6 KB budget automatically.
5. Respect privacy: never read input values, honour `data-spoar-ignore` and `data-spoar-mask`, redact token-like path segments.
6. A feature from decisions 40 to 45 is off per project on the server too; the client stops when its route answers 403.
7. Tests in `packages/sdk/__tests__/plugins.test.ts` or a new file, using `client()`, `sent()` and `fresh()` from `__tests__/helpers.ts`; the recorder checks every envelope against the contract.
8. Document it in `apps/docs/content/docs/plugins/` and the plugin list in `docs/v2/sdk-design.md`.

## Add a core method or public option

- A new `Analytics` method needs a stub in `src/react/noop-client.ts`; check whether `ConsoleHost` in `packages/debugtools/src/host.ts` should mirror it.
- Every option must also be readable from the JSON config (`SPOAR_CONFIG`, `NEXT_PUBLIC_SPOAR_CONFIG`, `VITE_SPOAR_CONFIG`, `PUBLIC_SPOAR_CONFIG` and the `RA_` names) in `core/config.ts`. Env reads stay literal `process.env.X` inside `readEnv(() => ...)` so bundlers inline them.
- Server methods resolve to `{ ok, error }` and never throw.

## Add an entry point

Edit four places: `exports` and `publishConfig.exports` in `package.json`, a tsdown config entry, the boundary graph in `scripts/check-boundaries.ts` if imports change, and a budget in `scripts/size-check.ts` for any browser entry. `react` and `next` build together with a `"use client"` banner so they share one context.

## Naming

New public names use `spoar`: `?spoar=`, `data-spoar-*`, `SPOAR_*`, `x-spoar-*`, `[spoar]` log prefix. The `ra` names keep working as aliases, and the spoar name wins when both are set. Never rename `__ra`, `__ra_session`, `/_ra`, the `RA_*` codes or `ra.session_token` before a major release.

## Client

The client is stateless: one request per call, no cache, `Result` values, never throws (decisions 20, 26). Adding a method for a route is step 6 of the `spoar-api-route` skill. Keep the JSDoc lists of terminals current.

## Debugtools

- It renders in an open Shadow DOM under `<spoar-debugtools>` with Tailwind v4 compiled at build time with the `spc` prefix. After changing classes: `bun run --cwd packages/debugtools styles` and commit `src/styles/compiled.ts`; `__tests__/styles.test.ts` fails when it is stale.
- The loader sends `GET /v2/widget/session` only after a grant; the SDK's `next` entry lazy-loads `@spoar/debugtools/gate` only after Ctrl/Cmd+Shift+K (decision 35). Never add a request that runs for every visitor.
- Tests preload happy-dom through `bunfig.toml`.

## Changeset

```bash
bun run changeset
```

Pick the package and bump, then write one or two user-facing sentences; they land verbatim in `CHANGELOG.md`. Bump `@spoar/sdk` too when it bundles a changed client or debugtools behaviour. Never edit versions or changelogs by hand; the version pull request does that.

## Verify

```bash
bun run --cwd packages/sdk test
bun run --cwd packages/client test
bun run --cwd packages/debugtools test
bun run size
bun run typecheck && bun run lint && bun run boundaries && bun run knip
```

Transport, consent or proxy changes also run e2e (`spoar-verify` skill) and, before a release, `docs/release-checklist.md`.
